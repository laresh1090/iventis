# 23. Ivy's insight engine: our maths, from the organiser's own history

**Goal:** the first part of Ivy, the AI planner (Phase 4). Before any AI model is involved, Iventis works out from the organiser's **own past events** the things a general AI chat can't know:

| Insight | The question it answers | Shown |
|---|---|---|
| **True headcount** | Of my 412 sign-ups, how many will actually walk in? What do I order food and chairs for? | event page |
| **Pace check** | Am I ahead of or behind my last event of this kind at this point? Where will I finish? | event page |
| **Door plan** | When does the rush come? How many people on the door, until when? When should the first talk start? | event page |
| **Guest radar** | Which of my regulars haven't signed up yet? Who signed up and probably won't come? | event page |
| **Ticket coach** | Which tiers sold out too fast or barely sold? What does Paystack take? Does payday help my sales? | event page |
| **Local notes** | Is the date a public holiday (Eid included, as expected until declared), a long weekend, in rainy season, near payday, a Friday evening in Lagos traffic? | event page |
| **Channel truth** | Which channels bring people who actually **come**, not just sign up? | Analytics page |

What the organiser sees on an upcoming event's page, under the numbers at the top, is a new section **"Ivy's read on this event"**:

- a dark card: "**301–325** of your 412 sign-ups will likely walk in (about 312). **Plan food and seats for 325, not 412.** At Lagos Tech Mixer, 32% of sign-ups didn't come.";
- "**Ahead** · 412 sign-ups, 16 days to go. Product Breakfast had 108 at this point and finished on 196. **Full**: at this pace all 500 places go";
- "**08:58–09:38**: 70% of guests arrive in this stretch", a small bar chart of arrivals, "Put **2 people** on the door until 09:30, then 1 is enough. Guests are usually 18 minutes late: start the first talk at **09:20**";
- "**85** regulars not signed up yet", "**7** may not come: signed up before and never came";
- "**Early bird** (₦8,000) at Product Breakfast sold all 60 places in 30 hours. Demand was there for a higher price or more places."

Under every number, "**Based on your last 6 events (1,218 guests)**" opens to the list of events and what happened at each. That is how the organiser can check Ivy instead of trusting it.

**The rule behind all of it (D-66, D-75): our maths, AI's words.** Every number is computed by plain TypeScript from the database, with its receipts. No AI model is called in this guide. Later guides let the AI *explain* these numbers, but it never changes or invents one. This also means these insights cost nothing to run, so every workspace gets them free (D-65's free plan only counts AI calls).

**How it works, in one picture:**

```
event page (server component)                     Analytics page
  eventInsights(ctx, eventId)                       workspaceInsights(ctx)
        │                                                  │
        ▼                                                  ▼
services/insights.ts  loadHistory(): the workspace's events of the last 2 years (≤ 40),
                      each with its ticket types, every registration (+ its ticket's price)
                      and its page visits   ──▶  HistoryEvent[]   (plain objects, no database)
        │
        ▼
insights/  (pure functions: history in, numbers + receipts out; `now` is passed in)
  headcount.ts  pace.ts  door.ts  radar.ts  tickets.ts  calendar.ts  channels.ts
        │
        ▼
JSON (schemas/insights.ts)  ──▶  components/app/ivy-insights.tsx, ivy-noticed.tsx
also as an API: GET /api/v1/events/{id}/insights, GET /api/v1/insights
```

**Why the insight functions take plain objects and `now`.** They never touch the database or the clock. So the tests build a made-up history where the right answer is known ("free guests came 60% of the time, paid guests 90%") and check the function finds it. The service is the only part that reads the database.

**Time:** two days.

**Before you start:** guides 07 (events), 08 (guests), 10 (check-in), 13 (event pages and visits), 14 (Paystack fees) and 17 (guests read back from platforms, with their source) are done. The demo data from guide 06 is loaded.

**Decisions:** D-75 (new): how each insight is computed, how much history each needs, and that insights are free for everyone. It answers the first open question in [research/02-ivy-uniqueness.md](../research/02-ivy-uniqueness.md) §6 the way that brief proposed.

---

## Part A: the history and the shared helpers

### A1. What the insights read

Create the folder `backend/src/insights/`. Its first file says what one past event looks like to the insights, and holds the small statistics every insight shares.

Words used everywhere in this guide:

- **Sign-up**: a registration that didn't come in at the door. Walk-ins (`source = "walk_in"`) never signed up, so they don't count as sign-ups, but they do count as arrivals for the Door plan.
- **Holds a place**: signed up and not cancelled (today's `status` is `registered`).
- **Came**: scanned in at the door (`checkedInAt` is set).
- **Show-up rate**: came ÷ held a place.
- **Channel**: where a sign-up came from. A guest who registered on the event page after following the Eventbrite listing's link has `source = "page"` and `channel = "eventbrite"` (guide 13). Channel truth counts that guest **for Eventbrite**, like a guest read back from Eventbrite itself (guide 17). That is the whole point: the organiser wants to know what Eventbrite brought, wherever the person finished signing up.
- **A door record**: a past event that is over, in person or hybrid (online events have no door), with at least 10 sign-ups still holding a place, and at least one scan at the door. Only these events say anything about show-up and arrival times. An event where nobody used the scanner would look like "0% came", which is false, so it is left out.

```ts
// backend/src/insights/history.ts
/**
 * The history Ivy's insights are computed from, and the small statistics they
 * share. Pure code: no database, no clock (the caller passes `now`), so every
 * insight can be tested with a made-up history (tests/insights.test.ts).
 *
 * services/insights.ts loads a workspace's events into these shapes.
 *
 * The rule behind every insight (D-66, D-75): our code computes every number
 * from the organiser's own history and says what it was based on (the
 * "receipts"); an AI model may later put it into words, never change it.
 */

export const DAY = 86_400_000;
export const MINUTE = 60_000;

/** One person's place at one event, as the insights need it. */
export type HistoryGuest = {
  contactId: string;
  registeredAt: Date;
  /** Today's status: a guest who cancelled keeps the row with "cancelled". */
  status: "registered" | "cancelled";
  cancelledAt: Date | null;
  checkedInAt: Date | null;
  /** Who scanned them in (a team member's user id), for the door's speed. */
  checkedInBy: string | null;
  ticketTypeId: string | null;
  /** The price of their ticket type, smallest unit; 0 = free (or no ticket). */
  priceMinor: number;
  /** registrations.source: page | eventbrite | luma | manual | import | walk_in | ... */
  source: string;
  /** registrations.channel: the ?src= of the link a "page" guest came by. */
  channel: string | null;
};

export type HistoryTicket = {
  id: string;
  name: string;
  priceMinor: number;
  capacity: number | null;
  salesStart: Date | null;
  salesEnd: Date | null;
  hidden: boolean;
};

export type HistoryEvent = {
  id: string;
  title: string;
  category: string | null;
  format: string; // in_person | online | hybrid
  status: string; // draft | published | archived
  startsAt: Date | null;
  endsAt: Date | null;
  timezone: string;
  currency: string;
  absorbFees: boolean;
  publishedAt: Date | null;
  tickets: HistoryTicket[];
  guests: HistoryGuest[];
  /** Page visits per UTC day and channel ("" = direct). */
  views: { day: string; channel: string; views: number }[];
};

/** "Based on …": the events an insight used, so the organiser can check it. */
export type Basis = {
  events: { id: string; title: string; startsAt: string; guests: number; came: number }[];
  guests: number;
};

/** What an insight returns when the history is too thin to say anything honest. */
export type NotEnough = { status: "not_enough"; have: number; need: number; reason: string };
/** What an insight returns when it doesn't apply to this event (online, ended, no date). */
export type NotApplicable = { status: "not_applicable"; reason: string };

// ------------------------------------------------------------ who counts

/** Walk-ins never signed up, so they don't count as sign-ups (they do count as arrivals at the door). */
export const signedUp = (g: HistoryGuest) => g.source !== "walk_in";

/** Still holds a place today (signed up, not cancelled). */
export const holdsPlace = (g: HistoryGuest) => signedUp(g) && g.status === "registered";

/** A guest who came: scanned in at the door. */
export const came = (g: HistoryGuest) => g.checkedInAt !== null;

/** When an event is over: its end, or 4 hours after the start when it has no end. */
export function endOf(e: Pick<HistoryEvent, "startsAt" | "endsAt">): Date | null {
  if (e.endsAt) return e.endsAt;
  return e.startsAt ? new Date(e.startsAt.getTime() + 4 * 60 * MINUTE) : null;
}

export function hasEnded(e: Pick<HistoryEvent, "startsAt" | "endsAt">, now: Date): boolean {
  const end = endOf(e);
  return end !== null && end.getTime() <= now.getTime();
}

/**
 * The channel a sign-up came by, the way Channel truth groups them: a guest on
 * the event page who followed the Eventbrite listing's link (?src=eventbrite)
 * counts for Eventbrite, like one read back from Eventbrite itself.
 */
export function channelOf(g: Pick<HistoryGuest, "source" | "channel">): string {
  if (g.source === "page") return g.channel || "page";
  return g.source;
}

/** Fewest sign-ups an event needs before its show-up rate means anything. */
export const MIN_EVENT_GUESTS = 10;
/** How many past events the insights look at, most recent first. */
export const HISTORY_EVENTS = 12;

/**
 * Past events with a door record: over, in person (or hybrid), at least 10
 * sign-ups who still hold a place, and at least one scan at the door. These
 * are the events show-up rates and arrival times come from. Most recent first.
 */
export function doorHistory(events: HistoryEvent[], now: Date, excludeId?: string): HistoryEvent[] {
  return events
    .filter((e) => e.id !== excludeId && e.startsAt && e.status !== "draft" && e.format !== "online" && hasEnded(e, now))
    .filter((e) => e.guests.filter(holdsPlace).length >= MIN_EVENT_GUESTS && e.guests.some(came))
    .sort((a, b) => b.startsAt!.getTime() - a.startsAt!.getTime())
    .slice(0, HISTORY_EVENTS);
}

export function basisOf(events: HistoryEvent[]): Basis {
  const rows = events.map((e) => {
    const signed = e.guests.filter(holdsPlace);
    return { id: e.id, title: e.title, startsAt: e.startsAt!.toISOString(), guests: signed.length, came: signed.filter(came).length };
  });
  return { events: rows, guests: rows.reduce((s, r) => s + r.guests, 0) };
}

// ------------------------------------------------------------ statistics

export function sum(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0);
}

/** The value below which a share `q` (0..1) of `xs` falls, interpolating between neighbours. */
export function quantile(xs: number[], q: number): number {
  if (xs.length === 0) return Number.NaN;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

export const median = (xs: number[]) => quantile(xs, 0.5);

/** A share as a percentage with one decimal (0.4567 → 45.7). */
export const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

/** Round to the nearest `step` (5 → 13 becomes 15). */
export const roundTo = (n: number, step: number) => Math.round(n / step) * step;
```

Things to notice:

- `endOf` gives an event without an end time 4 hours. Otherwise an event with only a start would never be "over".
- `doorHistory` keeps at most the **12 most recent** events. Older events describe an audience that may have moved on.
- `quantile` interpolates between neighbours. `quantile([1, 2, 3, 4], 0.5)` is 2.5, the usual median.
- `pct(1, 3)` is `33.3`: percentages keep one decimal everywhere, and the UI rounds where it wants whole numbers.

---

## Part B: the insights, one file each

Each insight returns one of:

- `{ status: "ready", ...numbers, basis }`: the answer, and what it was based on;
- `{ status: "not_enough", have, need, reason }`: the history is too thin to say anything honest ("After 1 more event, Ivy can…");
- `{ status: "not_applicable", reason }`: it doesn't apply to this event (online, no date, already over).

An insight **never** returns a made-up default when it lacks history. A forecast from two events would look exactly as confident as one from twelve, and it isn't.

### B1. True headcount: `headcount.ts`

The question: of the people signed up for an upcoming event, how many will actually come?

The simple answer, "your guests usually come 74% of the time, so 74% of 412", ignores two things everyone who runs events knows. **People who paid come more** than people with a free ticket. **People who signed up weeks ago forget** more than people who signed up this week. So each guest is put in one of four groups, and each group gets its own rate from the history:

| Group | Example rate in the demo data |
|---|---|
| Free ticket, signed up 7+ days before | 67% |
| Free ticket, signed up in the last week | 72% |
| Paid ticket, signed up 7+ days before | 76% |
| Paid ticket, signed up in the last week | 83% |

**Small groups are pulled towards the overall rate.** If the history has only 3 paid guests and all 3 came, "paid = 100%" would be silly. So a group's rate is worked out as if it had 20 extra guests at the overall rate:

```
group rate = (came in group + 20 × overall rate) ÷ (guests in group + 20)
```

With 3 paid guests who all came and an overall rate of 70%: (3 + 14) ÷ 23 = 74%, not 100%. With 400 paid guests the 20 extra barely matter. This is called *shrinkage*. It is the standard way to keep small samples honest.

**The expected number** is the sum, over today's guests, of their group's rate. 100 free guests at 60% and 50 paid guests at 88% give 60 + 44 = 104.

**The range** says how far off this method usually is for *this organiser*:

1. Each past event is forecast from **the other** past events (leave one out), exactly as an upcoming one would be.
2. For each, `actual ÷ forecast` is worked out. 1.05 means 5% more people came than forecast.
3. The low end of the range is the forecast × the 20th percentile of those ratios; the high end × the 80th percentile.
4. The range is widened to at least what chance alone gives. Each guest either comes or not, so even a perfect rate has spread: the standard deviation of the total is √(Σ p × (1 − p)), and ±1.28 of those covers 80% of a normal curve.

Roughly 6 times in 10 the real number lands inside the range. **"Plan for"** is the top of the range: running a few meals short is worse than a few left over.

**It needs 3 past events with a door record.** Two events can't show how much a forecast wobbles.

```ts
// backend/src/insights/headcount.ts
/**
 * True headcount (research/02 §3.1): of the people signed up for an upcoming
 * event, how many will actually walk in. A range, from the organiser's own
 * past events, so they order food, chairs and drinks for the people who come.
 *
 * How it is worked out (D-75):
 *
 * 1. Each guest belongs to a group: free or paid ticket, and early (signed up
 *    7 days or more before the start) or late. People who pay, and people who
 *    sign up close to the date, come more often; the history decides by how much.
 * 2. Each group's show-up rate comes from the last past events with a door
 *    record (history.ts doorHistory). A group with few people is pulled towards
 *    the overall rate (as if it had 20 more guests at the overall rate), so
 *    3 paid guests who all came don't make "paid = 100%".
 * 3. The expected number is the sum of each current guest's group rate.
 * 4. The range: each past event is forecast from the others, and compared with
 *    what really happened. The forecast is multiplied by the 20th and 80th
 *    percentiles of those "actual ÷ forecast" ratios, and widened to at least
 *    the spread chance alone gives (±1.28 standard deviations of a sum of
 *    yes/no outcomes). About 6 times in 10 the real number lands inside.
 * 5. "Plan for" is the top of the range, rounded up: the number to order for.
 */
import {
  DAY,
  basisOf,
  came,
  doorHistory,
  hasEnded,
  holdsPlace,
  pct,
  quantile,
  sum,
  type Basis,
  type HistoryEvent,
  type HistoryGuest,
  type NotApplicable,
  type NotEnough,
} from "./history.ts";

/** Past events with a door record needed before Ivy forecasts a headcount. */
export const HEADCOUNT_MIN_EVENTS = 3;
const EARLY_DAYS = 7;
/** How many "overall rate" guests a group's rate is blended with (step 2). */
const SHRINK = 20;
const Z80 = 1.2816; // 80% of a normal distribution lies below this many standard deviations

export const SEGMENTS = ["free_early", "free_late", "paid_early", "paid_late"] as const;
export type Segment = (typeof SEGMENTS)[number];

export const SEGMENT_LABEL: Record<Segment, string> = {
  free_early: "Free tickets, signed up a week or more ahead",
  free_late: "Free tickets, signed up in the last week",
  paid_early: "Paid tickets, signed up a week or more ahead",
  paid_late: "Paid tickets, signed up in the last week",
};

export type Headcount =
  | {
      status: "ready";
      registered: number;
      expected: number;
      low: number;
      high: number;
      /** What to order for: the top of the range. */
      planFor: number;
      /** expected ÷ registered, in % */
      showRate: number;
      segments: { segment: Segment; label: string; guests: number; showRate: number }[];
      /** The most recent past event, for "Last time 41% didn't come". */
      lastEvent: { id: string; title: string; showRate: number } | null;
      basis: Basis;
    }
  | NotEnough
  | NotApplicable;

export function segmentOf(g: Pick<HistoryGuest, "priceMinor" | "registeredAt">, startsAt: Date): Segment {
  const early = startsAt.getTime() - g.registeredAt.getTime() >= EARLY_DAYS * DAY;
  return `${g.priceMinor > 0 ? "paid" : "free"}_${early ? "early" : "late"}` as Segment;
}

type Rates = { overall: number; bySegment: Record<Segment, number> };

/** Show-up rate per group over some past events (steps 1 and 2). */
export function showRates(past: HistoryEvent[]): Rates {
  const n = { free_early: 0, free_late: 0, paid_early: 0, paid_late: 0 };
  const c = { ...n };
  for (const e of past) {
    for (const g of e.guests.filter(holdsPlace)) {
      const s = segmentOf(g, e.startsAt!);
      n[s]++;
      if (came(g)) c[s]++;
    }
  }
  const total = sum(Object.values(n));
  const overall = total ? sum(Object.values(c)) / total : 0;
  const bySegment = Object.fromEntries(SEGMENTS.map((s) => [s, (c[s] + SHRINK * overall) / (n[s] + SHRINK)])) as Record<Segment, number>;
  return { overall, bySegment };
}

/** Expected arrivals and the chance-alone spread for some guests (step 3). */
function forecast(guests: HistoryGuest[], startsAt: Date, rates: Rates) {
  const ps = guests.map((g) => rates.bySegment[segmentOf(g, startsAt)]);
  return { expected: sum(ps), sd: Math.sqrt(sum(ps.map((p) => p * (1 - p)))) };
}

export function trueHeadcount(event: HistoryEvent, all: HistoryEvent[], now: Date): Headcount {
  if (!event.startsAt) return { status: "not_applicable", reason: "Set the event's date first." };
  if (event.format === "online") return { status: "not_applicable", reason: "Online events have no door to count people at." };
  if (hasEnded(event, now)) return { status: "not_applicable", reason: "This event is over." };

  const past = doorHistory(all, now, event.id);
  if (past.length < HEADCOUNT_MIN_EVENTS) {
    return {
      status: "not_enough",
      have: past.length,
      need: HEADCOUNT_MIN_EVENTS,
      reason: "Ivy forecasts turnout from past in-person events where guests were checked in at the door.",
    };
  }

  const guests = event.guests.filter(holdsPlace);
  const rates = showRates(past);
  const { expected, sd } = forecast(guests, event.startsAt, rates);

  // Step 4: how far off this method was on each past event, forecast from the others.
  const ratios = past
    .map((e, i) => {
      const others = past.filter((_, j) => j !== i);
      const own = e.guests.filter(holdsPlace);
      const f = forecast(own, e.startsAt!, showRates(others)).expected;
      return f > 0 ? own.filter(came).length / f : Number.NaN;
    })
    .filter((r) => Number.isFinite(r));
  const lowRatio = ratios.length ? quantile(ratios, 0.2) : 1;
  const highRatio = ratios.length ? quantile(ratios, 0.8) : 1;
  const clamp = (n: number) => Math.max(0, Math.min(guests.length, n));
  const low = clamp(Math.floor(Math.min(expected * lowRatio, expected - Z80 * sd)));
  const high = clamp(Math.ceil(Math.max(expected * highRatio, expected + Z80 * sd)));
  const rounded = clamp(Math.round(expected));

  const counts = new Map<Segment, number>();
  for (const g of guests) counts.set(segmentOf(g, event.startsAt), (counts.get(segmentOf(g, event.startsAt)) ?? 0) + 1);
  const last = past[0]!;
  const lastSigned = last.guests.filter(holdsPlace);

  return {
    status: "ready",
    registered: guests.length,
    expected: rounded,
    low: Math.min(low, rounded),
    high: Math.max(high, rounded),
    planFor: Math.max(high, rounded),
    showRate: pct(rounded, guests.length),
    segments: SEGMENTS.filter((s) => counts.has(s)).map((s) => ({
      segment: s,
      label: SEGMENT_LABEL[s],
      guests: counts.get(s)!,
      showRate: pct(rates.bySegment[s], 1),
    })),
    lastEvent: { id: last.id, title: last.title, showRate: pct(lastSigned.filter(came).length, lastSigned.length) },
    basis: basisOf(past),
  };
}
```

### B2. Pace check: `pace.ts`

The question: with N days to go, am I ahead of or behind my past events, and where will sign-ups finish?

1. **Sign-ups at a moment** = people who had signed up by then and hadn't cancelled by then. Someone who cancelled the day before the event still counts 10 days out, because 10 days out they were signed up. (`signupsAt`.)
2. **Comparable events**: past events (not drafts) with at least 10 sign-ups at their start. The same kind (category) when there are at least 2 of those, otherwise any. The 6 most recent.
3. For each comparable: **the share of its final sign-ups it already had this many days out.** If the last meetup had 50 of its final 100 ten days out, its share is 0.5.
4. **Projected finish** = today's sign-ups ÷ the middle share. 30 today ÷ 0.5 = 60. The range uses the largest and smallest share. Never more than the event's capacity.
5. **Ahead / behind**: today's sign-ups against **one** comparable event's at the same point, ±15%. Which one: the latest of the **same series** when there is one. A series is the title without numbers, "#" or the part after a colon (`seriesOf`). "Design Meetup #14" is compared with "Design Meetup #13", not with a 300-guest mixer that happened more recently. Otherwise the latest of the same kind, else the latest.
6. Alongside: the event page's sign-up rate (sign-ups on the page ÷ visits, when there are at least 50 visits) next to the compared event's at the same point, and **the facts that differ**: entry price, day of the week, start time. Ivy lists them. It does **not** say which one caused the difference: that would be a guess, and guesses are the AI's job later, clearly worded as such.

When the past events had almost nobody signed up this far ahead (an event 60 days away, when sign-ups usually start 4 weeks out), the answer is `too_early`, not a projection divided by zero.

It needs 2 comparable events: comparing with one other event is already useful ("Supper Club had 30 at this point").

```ts
// backend/src/insights/pace.ts
/**
 * Pace check (research/02 §3.2): are sign-ups ahead of or behind the
 * organiser's past events at the same number of days before the start, and
 * where will they finish at this pace.
 *
 * How it is worked out (D-75):
 *
 * - "Sign-ups at a moment" = people who had signed up by then and hadn't
 *   cancelled by then (a later cancellation still counts at that moment).
 * - Comparable events: past events (not drafts) with at least 10 sign-ups at
 *   their start, of the same kind (category) when there are 2 or more of
 *   those, otherwise any kind. The 6 most recent.
 * - For each, the share of its final sign-ups it already had this many days
 *   out. The finish = today's sign-ups ÷ the middle share; the range uses
 *   the largest and smallest share.
 * - "Behind" / "ahead": against one comparable event at the same point, 15%
 *   or more either way, otherwise "on track". That event is the latest of the
 *   same series when there is one (same title without numbers or the part
 *   after a colon: "Design Meetup #13" for "Design Meetup #14"), else the
 *   latest of the same kind, else the latest.
 * - Alongside: the page's sign-up rate (sign-ups on the page ÷ visits) next to
 *   that event's, and the facts that differ (price, day, start time). Ivy
 *   lists them; it doesn't claim which one is the cause.
 */
import { utcToLocal } from "../shared/time.ts";
import {
  DAY,
  MIN_EVENT_GUESTS,
  hasEnded,
  median,
  pct,
  signedUp,
  sum,
  type HistoryEvent,
  type HistoryGuest,
  type NotApplicable,
  type NotEnough,
} from "./history.ts";

export const PACE_MIN_EVENTS = 2;
const COMPARE = 6;
const BAND = 0.15;
/** Fewest page visits for the page's sign-up rate to be worth comparing. */
const MIN_VISITS = 50;

export type PaceDifference = { what: "price" | "day" | "time"; now: string; then: string };

export type Pace =
  | {
      status: "ready";
      daysLeft: number;
      signups: number;
      verdict: "behind" | "on_track" | "ahead";
      /** The most recent comparable event, at the same number of days out. */
      compared: { id: string; title: string; atThisPoint: number; final: number; changePct: number };
      projected: number;
      projectedLow: number;
      projectedHigh: number;
      capacity: number | null;
      page: { visits: number; signups: number; rate: number; comparedRate: number | null } | null;
      differences: PaceDifference[];
      basis: { events: { id: string; title: string; startsAt: string; atThisPoint: number; final: number }[] };
    }
  | NotEnough
  | NotApplicable
  | { status: "too_early"; daysLeft: number; reason: string };

/** People who had signed up by `at` and not cancelled by then. */
export function signupsAt(guests: HistoryGuest[], at: Date): number {
  const t = at.getTime();
  return guests.filter(
    (g) => signedUp(g) && g.registeredAt.getTime() <= t && (g.status === "registered" || (g.cancelledAt !== null && g.cancelledAt.getTime() > t)),
  ).length;
}

const fromPage = (g: HistoryGuest) => g.source === "page";

/** A title without numbers, "#", years or the part after a colon: the name of a series. */
export function seriesOf(title: string): string {
  return title
    .split(":")[0]!
    .toLowerCase()
    .replace(/#?\d+/g, " ")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Page visits up to and including the UTC day of `until`. */
function visitsUntil(e: HistoryEvent, until: Date): number {
  const last = until.toISOString().slice(0, 10);
  return sum(e.views.filter((v) => v.day <= last).map((v) => v.views));
}

const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function localFacts(e: HistoryEvent) {
  const local = utcToLocal(e.startsAt!, e.timezone); // "YYYY-MM-DDTHH:mm"
  const [y, m, d] = local.slice(0, 10).split("-").map(Number) as [number, number, number];
  return { day: WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]!, time: local.slice(11, 16) };
}

const SYMBOL: Record<string, string> = { NGN: "₦", GHS: "GH₵", KES: "KSh ", ZAR: "R", USD: "$", GBP: "£", EUR: "€" };

/** The cheapest ticket a guest could buy on the page, as words ("Free", "₦15,000"). */
function entryPrice(e: HistoryEvent): string {
  const visible = e.tickets.filter((t) => !t.hidden);
  if (visible.length === 0) return "No tickets";
  const min = Math.min(...visible.map((t) => t.priceMinor));
  if (min === 0) return "Free";
  return `${SYMBOL[e.currency] ?? `${e.currency} `}${(min / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

export function paceCheck(event: HistoryEvent, all: HistoryEvent[], now: Date): Pace {
  if (!event.startsAt) return { status: "not_applicable", reason: "Set the event's date first." };
  const daysLeft = (event.startsAt.getTime() - now.getTime()) / DAY;
  if (daysLeft <= 0) return { status: "not_applicable", reason: "Sign-ups are over: the event has started." };

  const past = all
    .filter((e) => e.id !== event.id && e.startsAt && e.status !== "draft" && hasEnded(e, now))
    .filter((e) => signupsAt(e.guests, e.startsAt!) >= MIN_EVENT_GUESTS)
    .sort((a, b) => b.startsAt!.getTime() - a.startsAt!.getTime());
  const sameKind = event.category ? past.filter((e) => e.category === event.category) : [];
  const comparable = (sameKind.length >= PACE_MIN_EVENTS ? sameKind : past).slice(0, COMPARE);
  if (comparable.length < PACE_MIN_EVENTS) {
    return { status: "not_enough", have: comparable.length, need: PACE_MIN_EVENTS, reason: "Ivy compares sign-ups with your past events at the same point." };
  }

  const rows = comparable.map((e) => {
    const point = new Date(e.startsAt!.getTime() - daysLeft * DAY);
    return { e, atThisPoint: signupsAt(e.guests, point), final: signupsAt(e.guests, e.startsAt!), point };
  });
  const shares = rows.map((r) => r.atThisPoint / r.final).filter((s) => s > 0);
  if (shares.length < PACE_MIN_EVENTS) {
    return {
      status: "too_early",
      daysLeft: Math.floor(daysLeft),
      reason: "Your past events had almost no sign-ups this far ahead, so there is nothing to compare yet.",
    };
  }

  const signups = signupsAt(event.guests, now);
  const mid = median(shares);
  // rows are most recent first, so find() gives the latest of each.
  const closest =
    rows.find((r) => seriesOf(r.e.title) !== "" && seriesOf(r.e.title) === seriesOf(event.title)) ??
    rows.find((r) => event.category !== null && r.e.category === event.category) ??
    rows[0]!;
  const changePct = closest.atThisPoint > 0 ? pct(signups - closest.atThisPoint, closest.atThisPoint) : signups > 0 ? 100 : 0;
  const verdict = changePct <= -BAND * 100 ? "behind" : changePct >= BAND * 100 ? "ahead" : "on_track";

  const visible = event.tickets.filter((t) => !t.hidden);
  const capacity = visible.length > 0 && visible.every((t) => t.capacity !== null) ? sum(visible.map((t) => t.capacity!)) : null;
  const cap = (n: number) => (capacity === null ? n : Math.min(capacity, n));

  const visits = visitsUntil(event, now);
  const pageSignups = event.guests.filter((g) => fromPage(g) && g.registeredAt.getTime() <= now.getTime() && g.status === "registered").length;
  const thenVisits = visitsUntil(closest.e, closest.point);
  const thenSignups = closest.e.guests.filter((g) => fromPage(g) && g.registeredAt.getTime() <= closest.point.getTime()).length;
  const page =
    visits >= MIN_VISITS
      ? { visits, signups: pageSignups, rate: pct(pageSignups, visits), comparedRate: thenVisits >= MIN_VISITS ? pct(thenSignups, thenVisits) : null }
      : null;

  const differences: PaceDifference[] = [];
  const [nowPrice, thenPrice] = [entryPrice(event), entryPrice(closest.e)];
  if (nowPrice !== thenPrice) differences.push({ what: "price", now: nowPrice, then: thenPrice });
  const [a, b] = [localFacts(event), localFacts(closest.e)];
  if (a.day !== b.day) differences.push({ what: "day", now: a.day, then: b.day });
  if (a.time !== b.time) differences.push({ what: "time", now: a.time, then: b.time });

  return {
    status: "ready",
    daysLeft: Math.floor(daysLeft),
    signups,
    verdict,
    compared: { id: closest.e.id, title: closest.e.title, atThisPoint: closest.atThisPoint, final: closest.final, changePct },
    projected: cap(Math.round(signups / mid)),
    projectedLow: cap(Math.round(signups / Math.max(...shares))),
    projectedHigh: cap(Math.round(signups / Math.min(...shares))),
    capacity,
    page,
    differences,
    basis: {
      events: rows.map((r) => ({ id: r.e.id, title: r.e.title, startsAt: r.e.startsAt!.toISOString(), atThisPoint: r.atThisPoint, final: r.final })),
    },
  };
}
```

### B3. Channel truth: `channels.ts`

The question: which channel brings people who actually come?

Over the past events with a door record, every sign-up who still held a place is counted under its channel, and those scanned in as "came". For each channel: sign-ups, came, its share of all sign-ups, its share of everyone who came, and its show-up rate. Walk-ins are left out.

Two findings are named:

- **best**: the channel with the highest show-up rate, among channels with 20 or more sign-ups. A channel with 5 sign-ups who all came is marked `small` and never named best: 5 people prove nothing.
- **leaky**: the channel whose share of the people who came falls furthest below its share of sign-ups, by at least 3 points. "Eventbrite brought 31% of your sign-ups but only 24% of the people who came."

No platform can tell an organiser this about the others. Only the place that holds every channel's sign-ups and the door scanner can. It needs 30 guests from events with a door record.

```ts
// backend/src/insights/channels.ts
/**
 * Channel truth (research/02 §3.3): which channels bring people who actually
 * come, not only people who sign up. No platform can tell an organiser this
 * about the others; Iventis can, because it holds every channel's sign-ups
 * (tracked links and guests read back from platforms) and the door scanner.
 *
 * How it is worked out (D-75): over the past events with a door record
 * (history.ts doorHistory), every sign-up who still held a place is counted
 * under its channel (history.ts channelOf), and those scanned in as "came".
 * Walk-ins are left out (they never signed up). A channel with fewer than 20
 * sign-ups is marked `small`: its rate can swing a lot on a few people, and
 * Ivy never names it as the best or the worst.
 */
import { basisOf, came, channelOf, doorHistory, holdsPlace, pct, type Basis, type HistoryEvent, type NotEnough } from "./history.ts";

export const CHANNELS_MIN_GUESTS = 30;
const SMALL = 20;

export type ChannelRow = {
  channel: string;
  signups: number;
  came: number;
  /** Share of all sign-ups / of all who came, in % */
  signupShare: number;
  cameShare: number;
  showRate: number;
  small: boolean;
};

export type ChannelTruth =
  | {
      status: "ready";
      channels: ChannelRow[];
      overallShowRate: number;
      /** Highest show-up rate among channels that aren't small. */
      best: string | null;
      /** The channel whose share of people who came falls furthest below its share of sign-ups. */
      leaky: { channel: string; signupShare: number; cameShare: number } | null;
      basis: Basis;
    }
  | NotEnough;

export function channelTruth(all: HistoryEvent[], now: Date): ChannelTruth {
  const past = doorHistory(all, now);
  const guests = past.flatMap((e) => e.guests.filter(holdsPlace));
  if (past.length === 0 || guests.length < CHANNELS_MIN_GUESTS) {
    return {
      status: "not_enough",
      have: guests.length,
      need: CHANNELS_MIN_GUESTS,
      reason: "Ivy needs past in-person events with at least 30 guests checked in at the door to compare channels.",
    };
  }
  const byChannel = new Map<string, { signups: number; came: number }>();
  for (const g of guests) {
    const row = byChannel.get(channelOf(g)) ?? { signups: 0, came: 0 };
    row.signups++;
    if (came(g)) row.came++;
    byChannel.set(channelOf(g), row);
  }
  const totalCame = guests.filter(came).length;
  const channels: ChannelRow[] = [...byChannel.entries()]
    .map(([channel, r]) => ({
      channel,
      signups: r.signups,
      came: r.came,
      signupShare: pct(r.signups, guests.length),
      cameShare: pct(r.came, totalCame),
      showRate: pct(r.came, r.signups),
      small: r.signups < SMALL,
    }))
    .sort((a, b) => b.signups - a.signups || a.channel.localeCompare(b.channel));

  const solid = channels.filter((c) => !c.small);
  const best = solid.length >= 2 ? [...solid].sort((a, b) => b.showRate - a.showRate)[0]!.channel : null;
  const gaps = solid.map((c) => ({ channel: c.channel, signupShare: c.signupShare, cameShare: c.cameShare, gap: c.signupShare - c.cameShare }));
  const worst = gaps.sort((a, b) => b.gap - a.gap)[0];
  // Only worth saying when the channel loses at least 3 points of share between sign-up and the door.
  const leaky = solid.length >= 2 && worst && worst.gap >= 3 ? { channel: worst.channel, signupShare: worst.signupShare, cameShare: worst.cameShare } : null;

  return { status: "ready", channels, overallShowRate: pct(totalCame, guests.length), best, leaky, basis: basisOf(past) };
}
```

### B4. Door plan: `door.ts`

The question: when do people arrive, and how many people does the door need?

1. **Arrivals**: every check-in at past events with a door record (walk-ins included, they queue too), as minutes after the start. Anything more than 3 hours early or 6 hours late is dropped as a mistake (a phone with a wrong clock).
2. **The rush**: the shortest stretch of time that holds 70% of arrivals. Sort the minutes, slide a window over 70% of them, keep the narrowest.
3. **Lateness**: the median arrival. When it is 15 minutes or more, Ivy suggests starting the first talk that much after the doors, rounded to 5 minutes.
4. **The door's speed**: the most check-ins **one team member** did in any 10 minutes at a past event, per minute (only people with 20+ check-ins that night). It is a speed the organiser's own door has actually managed. Real queues rarely push a scanner to its limit, so this is cautious. With no such record (no scans by named people), 4 a minute is assumed **and the card says so**.
5. **The plan**: the expected arrivals (True headcount's number, or sign-ups × the past show-up rate when there's no headcount) are spread over 10-minute slots in the same pattern as past arrivals. Each slot needs arrivals ÷ (speed × 10) people at the door, at least 1. Ivy reports the most people needed, and from when one is enough.

It needs 2 past events and 30 arrivals.

```ts
// backend/src/insights/door.ts
/**
 * Door plan (research/02 §3.4): when the rush comes and how many people the
 * door needs, from the arrival times of the organiser's past events.
 *
 * How it is worked out (D-75):
 *
 * - Arrivals: every check-in at past events with a door record (walk-ins
 *   included, they queue too), as minutes after the start. Arrivals more than
 *   3 hours early or 6 hours late are dropped as mistakes.
 * - The rush: the shortest stretch of time holding 70% of arrivals.
 * - Lateness: the middle arrival (median minutes after the start).
 * - Speed of one person at the door: the most check-ins one team member did
 *   in any 10 minutes at a past event (only people with 20 or more check-ins
 *   that night), per minute. It is the speed the door has actually managed.
 *   With no such record, 4 a minute is assumed, and said so (`assumed`).
 * - The plan: the expected arrivals (True headcount when there is one) are
 *   spread over 10-minute slots in the same pattern; each slot needs
 *   arrivals ÷ (speed × 10) people at the door, at least 1.
 */
import { utcToLocal } from "../shared/time.ts";
import {
  MINUTE,
  basisOf,
  came,
  doorHistory,
  hasEnded,
  holdsPlace,
  median,
  quantile,
  roundTo,
  type Basis,
  type HistoryEvent,
  type NotApplicable,
  type NotEnough,
} from "./history.ts";

export const DOOR_MIN_EVENTS = 2;
export const DOOR_MIN_ARRIVALS = 30;
const RUSH_SHARE = 0.7;
const SLOT = 10; // minutes
const MIN_SCANS_FOR_SPEED = 20;
export const ASSUMED_PER_MINUTE = 4;

export type DoorPlan =
  | {
      status: "ready";
      expectedArrivals: number;
      /** The stretch holding 70% of arrivals, as local times "18:10" and minutes after the start. */
      rush: { from: string; to: string; fromMinutes: number; toMinutes: number; share: number };
      /** Median minutes after the start (negative = before). */
      medianLateMinutes: number;
      perMinute: number;
      assumed: boolean;
      peakStaff: number;
      /** When the door can go down to one person (local time), or null when one is enough all along. */
      oneEnoughFrom: string | null;
      /** A suggested start for the first talk, when guests are usually 15+ minutes late. */
      startFirstTalkAt: string | null;
      slots: { at: string; minutes: number; arrivals: number; staff: number }[];
      basis: Basis & { arrivals: number };
    }
  | NotEnough
  | NotApplicable;

/** The most check-ins in any `windowMs` by one person, per minute, over people with enough check-ins. */
export function doorSpeed(past: HistoryEvent[]): number | null {
  let best: number | null = null;
  for (const e of past) {
    const byPerson = new Map<string, number[]>();
    for (const g of e.guests) {
      if (!g.checkedInAt || !g.checkedInBy) continue;
      byPerson.set(g.checkedInBy, [...(byPerson.get(g.checkedInBy) ?? []), g.checkedInAt.getTime()]);
    }
    for (const times of byPerson.values()) {
      if (times.length < MIN_SCANS_FOR_SPEED) continue;
      times.sort((a, b) => a - b);
      let most = 0;
      for (let i = 0, j = 0; j < times.length; j++) {
        while (times[j]! - times[i]! >= SLOT * MINUTE) i++;
        most = Math.max(most, j - i + 1);
      }
      const rate = most / SLOT;
      best = best === null ? rate : Math.max(best, rate);
    }
  }
  return best;
}

export function doorPlan(event: HistoryEvent, all: HistoryEvent[], now: Date, expected: number | null): DoorPlan {
  if (!event.startsAt) return { status: "not_applicable", reason: "Set the event's date first." };
  if (event.format === "online") return { status: "not_applicable", reason: "Online events have no door." };
  if (hasEnded(event, now)) return { status: "not_applicable", reason: "This event is over." };

  const past = doorHistory(all, now, event.id);
  const offsets = past
    .flatMap((e) => e.guests.filter(came).map((g) => (g.checkedInAt!.getTime() - e.startsAt!.getTime()) / MINUTE))
    .filter((m) => m >= -180 && m <= 360)
    .sort((a, b) => a - b);
  if (past.length < DOOR_MIN_EVENTS || offsets.length < DOOR_MIN_ARRIVALS) {
    return {
      status: "not_enough",
      have: past.length,
      need: DOOR_MIN_EVENTS,
      reason: "Ivy plans the door from the check-in times of past in-person events.",
    };
  }

  // The rush: the shortest stretch holding 70% of arrivals.
  const k = Math.ceil(offsets.length * RUSH_SHARE);
  let from = offsets[0]!;
  let to = offsets[k - 1]!;
  for (let i = 0; i + k - 1 < offsets.length; i++) {
    if (offsets[i + k - 1]! - offsets[i]! < to - from) [from, to] = [offsets[i]!, offsets[i + k - 1]!];
  }

  const measured = doorSpeed(past);
  const perMinute = measured ?? ASSUMED_PER_MINUTE;

  // How many will come: True headcount's number, else this event's guests × the past show-up rate.
  const signed = past.flatMap((e) => e.guests.filter(holdsPlace));
  const pastRate = signed.filter(came).length / signed.length;
  const arrivals = Math.max(0, Math.round(expected ?? event.guests.filter(holdsPlace).length * pastRate));

  // Slots from the 5th to the 95th percentile of arrival times.
  const first = Math.floor(quantile(offsets, 0.05) / SLOT) * SLOT;
  const last = Math.ceil(quantile(offsets, 0.95) / SLOT) * SLOT;
  const at = (minutes: number) => utcToLocal(new Date(event.startsAt!.getTime() + minutes * MINUTE), event.timezone).slice(11, 16);
  const slots: { at: string; minutes: number; arrivals: number; staff: number }[] = [];
  for (let m = first; m < last; m += SLOT) {
    const share = offsets.filter((o) => o >= m && o < m + SLOT).length / offsets.length;
    const n = Math.round(arrivals * share);
    slots.push({ at: at(m), minutes: m, arrivals: n, staff: Math.max(1, Math.ceil(n / (perMinute * SLOT))) });
  }
  const peakStaff = Math.max(1, ...slots.map((s) => s.staff));
  const lastBusy = [...slots].reverse().find((s) => s.staff >= 2);
  const lateBy = median(offsets);

  return {
    status: "ready",
    expectedArrivals: arrivals,
    rush: { from: at(from), to: at(to), fromMinutes: Math.round(from), toMinutes: Math.round(to), share: RUSH_SHARE * 100 },
    medianLateMinutes: Math.round(lateBy),
    perMinute: Math.round(perMinute * 10) / 10,
    assumed: measured === null,
    peakStaff,
    oneEnoughFrom: lastBusy ? at(lastBusy.minutes + SLOT) : null,
    startFirstTalkAt: lateBy >= 15 ? at(roundTo(lateBy, 5)) : null,
    slots,
    basis: { ...basisOf(past), arrivals: offsets.length },
  };
}
```

### B5. Guest radar: `radar.ts`

The question: who should I invite, and who on my list probably won't come?

From the past events with a door record:

| Group | Who | What to do |
|---|---|---|
| **Regulars** | came to 2 or more past events, not signed up for this one | invite them first |
| **Gone quiet** | regulars who missed the last 3 events (needs 4 past events) | a personal "we miss you" |
| **Came to one like this** | came once, to a past event of the same kind as this one | invite them |
| **May not come** | signed up for this event, signed up for 2+ past events and **never** came | a "still coming?" note, not a second ticket |

People who unsubscribed are never suggested for an invite. They can still appear under "may not come", which is about a place they already took. Each group returns its count and the first 25 people, regulars sorted by how often they came, then by how recently.

The radar shows names and emails, so it is only computed when the caller may read contacts. Door staff get every other insight.

```ts
// backend/src/insights/radar.ts
/**
 * Guest radar (research/02 §3.5): who to invite to this event from the
 * organiser's own contacts, and who on the list may not come.
 *
 * The groups (D-75), from past events with a door record (history.ts):
 *
 *   regulars  came to 2 or more past events, not signed up for this one yet
 *   quiet     regulars who missed the last 3 events (needs 4 past events)
 *   similar   came once, to a past event of the same kind (category) as this one
 *   doubtful  signed up for this event, signed up for 2+ past events and never came:
 *             send them a "still coming?" note, not a second ticket
 *
 * Contacts who unsubscribed are never suggested for an invite (they stay in
 * "doubtful", which is about a place already taken).
 */
import { came, doorHistory, hasEnded, holdsPlace, type HistoryEvent, type NotApplicable, type NotEnough } from "./history.ts";

export const RADAR_MIN_EVENTS = 2;
const QUIET_AFTER = 3;
const LIST = 25;

export type RadarPerson = { contactId: string; name: string; email: string; came: number; signedUp: number; lastCameAt: string | null };
export type RadarGroup = { count: number; people: RadarPerson[] };

export type GuestRadar =
  | { status: "ready"; regulars: RadarGroup; quiet: RadarGroup | null; similar: RadarGroup | null; doubtful: RadarGroup; events: number }
  | NotEnough
  | NotApplicable;

export type Contact = { name: string; email: string; unsubscribed: boolean };

export function guestRadar(event: HistoryEvent, all: HistoryEvent[], contacts: Map<string, Contact>, now: Date): GuestRadar {
  if (hasEnded(event, now)) return { status: "not_applicable", reason: "This event is over." };
  const past = doorHistory(all, now, event.id);
  if (past.length < RADAR_MIN_EVENTS) {
    return { status: "not_enough", have: past.length, need: RADAR_MIN_EVENTS, reason: "Ivy finds regulars from past events where guests were checked in." };
  }

  type Record = { came: number; signedUp: number; lastCame: Date | null; kinds: Set<string> };
  const record = new Map<string, Record>();
  for (const e of past) {
    for (const g of e.guests.filter(holdsPlace)) {
      const r = record.get(g.contactId) ?? { came: 0, signedUp: 0, lastCame: null, kinds: new Set<string>() };
      r.signedUp++;
      if (came(g)) {
        r.came++;
        if (!r.lastCame || e.startsAt! > r.lastCame) r.lastCame = e.startsAt!;
        if (e.category) r.kinds.add(e.category);
      }
      record.set(g.contactId, r);
    }
  }

  const coming = new Set(event.guests.filter(holdsPlace).map((g) => g.contactId));
  const person = (id: string, r: Record): RadarPerson | null => {
    const c = contacts.get(id);
    return c ? { contactId: id, name: c.name, email: c.email, came: r.came, signedUp: r.signedUp, lastCameAt: r.lastCame?.toISOString() ?? null } : null;
  };
  const group = (ids: [string, Record][]): RadarGroup => {
    const people = ids
      .sort(([, a], [, b]) => b.came - a.came || (b.lastCame?.getTime() ?? 0) - (a.lastCame?.getTime() ?? 0))
      .map(([id, r]) => person(id, r))
      .filter((p): p is RadarPerson => p !== null);
    return { count: people.length, people: people.slice(0, LIST) };
  };
  const invitable = ([id]: [string, Record]) => !coming.has(id) && contacts.get(id)?.unsubscribed === false;

  const entries = [...record.entries()];
  const regulars = entries.filter(([, r]) => r.came >= 2).filter(invitable);
  // "Missed the last 3": their last arrival is before the 3rd most recent past event.
  const cutoff = past.length > QUIET_AFTER ? past[QUIET_AFTER - 1]!.startsAt! : null;
  const quiet = cutoff ? regulars.filter(([, r]) => r.lastCame !== null && r.lastCame < cutoff) : null;
  const similar = event.category
    ? entries.filter(([, r]) => r.came === 1 && r.kinds.has(event.category!)).filter(invitable)
    : null;
  const doubtful = entries.filter(([id, r]) => coming.has(id) && r.signedUp >= 2 && r.came === 0);

  return {
    status: "ready",
    regulars: group(regulars),
    quiet: quiet ? group(quiet) : null,
    similar: similar ? group(similar) : null,
    doubtful: group(doubtful),
    events: past.length,
  };
}
```

### B6. Ticket coach: `tickets.ts`

The question: what do my own ticket sales say about my prices?

- **Sold out fast**: a tier with a capacity whose last place went within 48 hours of going on sale (its sales start, else when the event was published). This event or a past one. Demand was there for a higher price or more places.
- **Barely sold**: a past tier that sold under a quarter of its places: too dear, or one tier too many.
- **Paystack's fee** (NGN only), for each paid tier of this event, using the same `paystackFee` / `feeForGuest` as checkout (guide 14): what the guest pays when the fee is passed on, or what the organiser receives when they absorb it.
- **Payday**: Nigerian salaries usually land around the 25th. With 100+ paid sign-ups in the history, Ivy measures the share of them that happened between the 25th and the 3rd, against the share of days that window covers (9 of about 30). A **lift** of 1.5 means 1.5 times as many sales in that window as an even spread would give. The card only tells the organiser to push sales on the next 25th when their own data shows a lift (1.2 or more), or when there isn't enough data yet. When their sales don't rise on payday, it says so instead of repeating the general advice.

```ts
// backend/src/insights/tickets.ts
/**
 * Ticket coach (research/02 §3.7): what the organiser's own ticket sales say
 * about prices and tiers, plus what Paystack takes and when salaries land.
 *
 * Findings (D-75), from past events (not drafts, over) and this event:
 *
 *   sold_fast  a tier with a capacity sold out within 48 hours of going on
 *              sale (sales start, else when the event was published):
 *              demand was there for a higher price or more places
 *   slow       a past tier sold under a quarter of its places: too dear, or
 *              one tier too many
 *
 * Fees (NGN only, Paystack's local pricing in shared/paystack-fee.ts): for
 * each paid tier of this event, the fee and who pays it, and the guest's total.
 *
 * Payday: the share of the organiser's paid sign-ups that came between the
 * 25th and the 3rd, against the share of days that window covers (9 of ~30).
 * Shown only with 100 or more paid sign-ups behind it.
 */
import { feeForGuest, paystackFee } from "../shared/paystack-fee.ts";
import { utcToLocal } from "../shared/time.ts";
import { DAY, hasEnded, holdsPlace, pct, type HistoryEvent, type HistoryTicket } from "./history.ts";

const FAST_HOURS = 48;
const SLOW_SHARE = 0.25;
const PAYDAY_MIN = 100;
/** Days 25..31 and 1..3: 9 days in a 30-day month. */
const PAYDAY_DAYS_SHARE = 9 / 30.44;

export type TierFinding = {
  kind: "sold_fast" | "slow";
  eventId: string;
  eventTitle: string;
  thisEvent: boolean;
  tier: string;
  priceMinor: number;
  currency: string;
  capacity: number;
  sold: number;
  /** sold_fast: hours from going on sale to the last place */
  hours: number | null;
};

export type TierFee = { tier: string; priceMinor: number; feeMinor: number; whoPays: "guest" | "organiser"; guestPaysMinor: number; organiserGetsMinor: number };

export type TicketCoach = {
  status: "ready";
  findings: TierFinding[];
  fees: TierFee[];
  currency: string;
  /** Share of paid sign-ups between the 25th and the 3rd, and how many times what an even spread would give. */
  payday: { share: number; lift: number; paidSignups: number } | null;
  /** The next 25th (local date) before the event, when it has paid tickets: a good day to push sales. */
  nextPayday: string | null;
  pastEvents: number;
};

function onSale(t: HistoryTicket, e: HistoryEvent): Date | null {
  return t.salesStart ?? e.publishedAt;
}

/** When the last place of a tier went: the capacity-th sign-up that still holds its place. */
function soldOutAt(t: HistoryTicket, e: HistoryEvent): Date | null {
  if (t.capacity === null || t.capacity <= 0) return null;
  const sales = e.guests
    .filter((g) => holdsPlace(g) && g.ticketTypeId === t.id)
    .map((g) => g.registeredAt.getTime())
    .sort((a, b) => a - b);
  return sales.length >= t.capacity ? new Date(sales[t.capacity - 1]!) : null;
}

export function ticketCoach(event: HistoryEvent, all: HistoryEvent[], now: Date): TicketCoach {
  const past = all.filter((e) => e.id !== event.id && e.status !== "draft" && hasEnded(e, now));
  const findings: TierFinding[] = [];

  for (const e of [event, ...past]) {
    const thisEvent = e.id === event.id;
    for (const t of e.tickets) {
      if (t.hidden || t.capacity === null) continue;
      const sold = e.guests.filter((g) => holdsPlace(g) && g.ticketTypeId === t.id).length;
      const base = { eventId: e.id, eventTitle: e.title, thisEvent, tier: t.name, priceMinor: t.priceMinor, currency: e.currency, capacity: t.capacity, sold };
      const start = onSale(t, e);
      const out = soldOutAt(t, e);
      if (start && out) {
        const hours = Math.max(0, (out.getTime() - start.getTime()) / 3_600_000);
        if (hours <= FAST_HOURS) findings.push({ ...base, kind: "sold_fast", hours: Math.round(hours) });
      } else if (!thisEvent && sold < t.capacity * SLOW_SHARE) {
        findings.push({ ...base, kind: "slow", hours: null });
      }
    }
  }

  const fees: TierFee[] =
    event.currency === "NGN"
      ? event.tickets
          .filter((t) => t.priceMinor > 0)
          .map((t) => {
            const guestFee = feeForGuest(t.priceMinor, event.currency, event.absorbFees);
            const whoPays = event.absorbFees ? "organiser" : "guest";
            const feeMinor = whoPays === "guest" ? guestFee : paystackFee(t.priceMinor);
            return {
              tier: t.name,
              priceMinor: t.priceMinor,
              feeMinor,
              whoPays,
              guestPaysMinor: t.priceMinor + guestFee,
              organiserGetsMinor: whoPays === "guest" ? t.priceMinor : t.priceMinor - feeMinor,
            } satisfies TierFee;
          })
      : [];

  // Payday, over every paid sign-up the organiser has had (past events and this one so far).
  const paid = [event, ...past].flatMap((e) =>
    e.guests.filter((g) => holdsPlace(g) && g.priceMinor > 0 && g.registeredAt.getTime() <= now.getTime()).map((g) => ({ g, tz: e.timezone })),
  );
  let payday: TicketCoach["payday"] = null;
  if (paid.length >= PAYDAY_MIN) {
    const inWindow = paid.filter(({ g, tz }) => {
      const dom = Number(utcToLocal(g.registeredAt, tz).slice(8, 10));
      return dom >= 25 || dom <= 3;
    }).length;
    const share = inWindow / paid.length;
    payday = { share: pct(inWindow, paid.length), lift: Math.round((share / PAYDAY_DAYS_SHARE) * 10) / 10, paidSignups: paid.length };
  }

  findings.sort((a, b) => Number(b.thisEvent) - Number(a.thisEvent) || (a.kind === b.kind ? 0 : a.kind === "sold_fast" ? -1 : 1));
  const sells = event.tickets.some((t) => t.priceMinor > 0 && !t.hidden) && !hasEnded(event, now);
  return {
    status: "ready",
    findings: findings.slice(0, 8),
    fees,
    currency: event.currency,
    payday,
    nextPayday: sells ? nextPayday(event, now) : null,
    pastEvents: past.length,
  };
}

/** The next payday window (the 25th, local) after `now` and before the event, for "open sales on the 25th". */
export function nextPayday(event: HistoryEvent, now: Date): string | null {
  if (!event.startsAt) return null;
  for (let t = now.getTime(); t < event.startsAt.getTime(); t += DAY) {
    const local = utcToLocal(new Date(t), event.timezone).slice(0, 10);
    if (local.endsWith("-25")) return local;
  }
  return null;
}
```

### B7. Local notes on the date: `calendar.ts`

Facts about the event's date that an organiser in Nigeria should keep in mind (events in the `Africa/Lagos` time zone only). Each is a **fact about the date**, never a number about the organiser: Ivy doesn't claim "rain costs you 12%" without data.

- **Public holidays**: New Year's Day, Workers' Day, Democracy Day (12 June), Independence Day, Christmas, Boxing Day, and Good Friday and Easter Monday, computed from Easter with the standard (Gregorian "anonymous") algorithm.
- **Moon holidays** (added 2026-12-26, D-80): Eid al-Fitr and Eid al-Adha (two days each: the Eid and the day after, named "… holiday") and Eid-el-Maulud (one day). They follow the moon sighting and the Federal Government declares them only a few days before, so they cannot be computed. The table `MOON_HOLIDAYS` lists each year's **expected** date from the astronomical calendar, 2025 to 2030, with `confirmed: false`. While a date is not confirmed:
  - on the expected day(s) the note says "Eid al-Fitr **is expected to be** a public holiday" and adds that the date follows the moon sighting;
  - on the day before and the day after (the moon is often sighted a day early or late) the note says "Eid al-Fitr **may fall on this date**" and gives the expected day, e.g. "Tue 9 March";
  - a long-weekend note caused by it says "(Eid al-Fitr, expected on 2027-03-09)".
  When the government declares the date, the team corrects `date` and sets `confirmed: true`: the note then says "is a public holiday" and the day-either-side warning stops. See "Updating the Eid table each year" below.
- **Long weekend**: a holiday within three days of a Friday-to-Monday event.
- **Rainy season**: April to October, in-person events.
- **Close to payday**: the 25th to the 3rd.
- **December**: the busiest month for events in Lagos.
- **Friday evening traffic**: in-person events starting 16:00–20:59 on a Friday.

#### Updating the Eid table each year

`MOON_HOLIDAYS` is the one part of the insight engine that needs a person once or twice a year. Nothing breaks if it is not updated: an event in a year with no rows simply gets no Eid notes.

1. **Each January, add the year after the last one in the table** (the table must always reach at least a year ahead, because organisers plan months out). Take the expected dates from the Umm al-Qura (astronomical) calendar: 1 Shawwal for Eid al-Fitr, 10 Dhu al-Hijjah for Eid al-Adha, 12 Rabi' al-Awwal for Eid-el-Maulud. Add three rows with `confirmed: false`, keeping the table in date order:
   ```ts
   { name: "Eid al-Fitr", date: "2031-01-24", days: 2, confirmed: false },
   ```
   (The example date is only an illustration; look up the real one.)
2. **When the Federal Government declares a holiday** (usually announced by the Ministry of Interior 2–5 days before), find that row, set `date` to the declared first day and `confirmed: true`. If the government declares extra days (for example the Monday and Tuesday when Eid falls on a Sunday), keep `date` as the Eid day and set `days` to cover them, at most `2` in the type: if it ever declares three, widen the type to `1 | 2 | 3`.
3. Run `npx vitest run tests/insights.test.ts -t "Local notes"` in `backend/`. The test turns one 2027 row to confirmed for a moment and back, so it keeps passing whatever you change, as long as the 2027 Eid al-Fitr and Eid-el-Maulud rows stay as they are until 2027 is declared; when you confirm 2027 dates, update the dates in that test too.
4. Commit and deploy. There is no database change: the table lives in code, so every server picks it up on the next deploy.

```ts
// backend/src/insights/calendar.ts
/**
 * Local knowledge Ivy applies without being asked (research/02 §1, column E):
 * notes about an event's date for organisers in Nigeria (events whose time
 * zone is Africa/Lagos). Each note is a fact about the date, not a number
 * about the organiser: Ivy never makes up a turnout effect for it.
 *
 * Public holidays: the fixed-date ones and Easter (Good Friday, Easter
 * Monday), which can be computed, and the three that follow the moon (Eid
 * al-Fitr, Eid al-Adha, Eid-el-Maulud). Those are declared by the Federal
 * Government a few days before, so MOON_HOLIDAYS lists each year's expected
 * date (the astronomical calendar) and the team sets confirmed: true, with the
 * declared date, once the government announces it. Until then Ivy says
 * "expected" and also warns about the day on either side.
 */
import { utcToLocal } from "../shared/time.ts";
import type { HistoryEvent } from "./history.ts";

export type LocalNote = {
  kind: "holiday" | "long_weekend" | "rainy_season" | "payday" | "december" | "friday_traffic";
  title: string;
  detail: string;
};

const NIGERIA = new Set(["Africa/Lagos"]);

const FIXED: Record<string, string> = {
  "01-01": "New Year's Day",
  "05-01": "Workers' Day",
  "06-12": "Democracy Day",
  "10-01": "Independence Day",
  "12-25": "Christmas Day",
  "12-26": "Boxing Day",
};

/** Easter Sunday of a year (the Gregorian "anonymous" algorithm), as "MM-DD". */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * The moon holidays, by expected date ("YYYY-MM-DD", the first day). Eid
 * al-Fitr and Eid al-Adha are two-day holidays, Eid-el-Maulud one day. Update
 * once a year: add the next year's expected dates in January, and when the
 * government declares a date, correct it and set confirmed: true.
 */
export type MoonHoliday = { name: string; date: string; days: 1 | 2; confirmed: boolean };

export const MOON_HOLIDAYS: MoonHoliday[] = [
  { name: "Eid al-Fitr", date: "2025-03-30", days: 2, confirmed: false },
  { name: "Eid al-Adha", date: "2025-06-06", days: 2, confirmed: false },
  { name: "Eid-el-Maulud", date: "2025-09-04", days: 1, confirmed: false },
  { name: "Eid al-Fitr", date: "2026-03-20", days: 2, confirmed: false },
  { name: "Eid al-Adha", date: "2026-05-27", days: 2, confirmed: false },
  { name: "Eid-el-Maulud", date: "2026-08-25", days: 1, confirmed: false },
  { name: "Eid al-Fitr", date: "2027-03-09", days: 2, confirmed: false },
  { name: "Eid al-Adha", date: "2027-05-16", days: 2, confirmed: false },
  { name: "Eid-el-Maulud", date: "2027-08-15", days: 1, confirmed: false },
  { name: "Eid al-Fitr", date: "2028-02-26", days: 2, confirmed: false },
  { name: "Eid al-Adha", date: "2028-05-05", days: 2, confirmed: false },
  { name: "Eid-el-Maulud", date: "2028-08-03", days: 1, confirmed: false },
  { name: "Eid al-Fitr", date: "2029-02-14", days: 2, confirmed: false },
  { name: "Eid al-Adha", date: "2029-04-24", days: 2, confirmed: false },
  { name: "Eid-el-Maulud", date: "2029-07-24", days: 1, confirmed: false },
  { name: "Eid al-Fitr", date: "2030-02-04", days: 2, confirmed: false },
  { name: "Eid al-Adha", date: "2030-04-13", days: 2, confirmed: false },
  { name: "Eid-el-Maulud", date: "2030-07-13", days: 1, confirmed: false },
];

/** A holiday on a date: its name, and for a moon holiday not yet declared, the expected date. */
export type Holiday = { name: string; expected?: string };

const shift = (ymd: string, days: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const dayLabel = (ymd: string) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" });

/** Nigerian public holidays of a year: "YYYY-MM-DD" → the holiday. */
export function nigerianHolidays(year: number): Map<string, Holiday> {
  const out = new Map<string, Holiday>();
  for (const [md, name] of Object.entries(FIXED)) out.set(`${year}-${md}`, { name });
  const easter = `${year}-${easterSunday(year)}`;
  out.set(shift(easter, -2), { name: "Good Friday" });
  out.set(shift(easter, 1), { name: "Easter Monday" });
  for (const m of MOON_HOLIDAYS) {
    if (Number(m.date.slice(0, 4)) !== year) continue;
    for (let d = 0; d < m.days; d++) {
      const name = d === 0 ? m.name : `${m.name} holiday`;
      out.set(shift(m.date, d), m.confirmed ? { name } : { name, expected: m.date });
    }
  }
  return out;
}

/**
 * A moon holiday not yet declared that could move onto this date: the moon is
 * often sighted a day earlier or later than the astronomical calendar says.
 */
function possibleMoonHoliday(date: string): MoonHoliday | undefined {
  return MOON_HOLIDAYS.find((m) => !m.confirmed && (date === shift(m.date, -1) || date === shift(m.date, m.days)));
}

const MOON_DETAIL = "The date follows the moon sighting and the Federal Government confirms it a few days before, so check again nearer the time.";

export function localNotes(event: Pick<HistoryEvent, "startsAt" | "timezone" | "format">): LocalNote[] {
  if (!event.startsAt || !NIGERIA.has(event.timezone)) return [];
  const local = utcToLocal(event.startsAt, event.timezone);
  const date = local.slice(0, 10);
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const dom = Number(date.slice(8, 10));
  const hour = Number(local.slice(11, 13));
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const inPerson = event.format !== "online";
  const holidays = new Map([...nigerianHolidays(year - 1), ...nigerianHolidays(year), ...nigerianHolidays(year + 1)]);
  const notes: LocalNote[] = [];

  const today = holidays.get(date);
  const maybe = today ? undefined : possibleMoonHoliday(date);
  const HOLIDAY_DETAIL = "Many guests travel or stay with family; offices are shut, so daytime events are easier to reach, evening ones compete with family plans.";
  if (today) {
    notes.push(
      today.expected
        ? { kind: "holiday", title: `${today.name} is expected to be a public holiday`, detail: `${HOLIDAY_DETAIL} ${MOON_DETAIL}` }
        : { kind: "holiday", title: `${today.name} is a public holiday`, detail: HOLIDAY_DETAIL },
    );
  } else if (maybe) {
    notes.push({ kind: "holiday", title: `${maybe.name} may fall on this date`, detail: `It is expected on ${dayLabel(maybe.date)}, but ${MOON_DETAIL.charAt(0).toLowerCase()}${MOON_DETAIL.slice(1)}` });
  } else {
    // A holiday on the Friday before or the Monday after makes a long weekend.
    const near = [-3, -2, -1, 1, 2, 3].map((d) => [shift(date, d), holidays.get(shift(date, d))] as const).find(([, h]) => h);
    if (near && near[1] && (weekday === 5 || weekday === 6 || weekday === 0 || weekday === 1)) {
      const h = near[1];
      notes.push({
        kind: "long_weekend",
        title: `Long weekend (${h.name}${h.expected ? ", expected" : ""} on ${near[0]})`,
        detail: `People leave town on long weekends. Send the reminder earlier than usual and expect more late cancellations.${h.expected ? ` ${MOON_DETAIL}` : ""}`,
      });
    }
  }
  if (inPerson && month >= 4 && month <= 10) {
    notes.push({ kind: "rainy_season", title: "Rainy season in Lagos", detail: "A downpour before the start delays arrivals and keeps some people home. Have cover for the queue and tell guests about parking." });
  }
  if (dom >= 25 || dom <= 3) {
    notes.push({ kind: "payday", title: "Close to payday", detail: "Salaries in Nigeria usually land around the 25th, so paid tickets are easier to sell in the days just after." });
  }
  if (month === 12) {
    notes.push({ kind: "december", title: "December in Lagos", detail: "The busiest month for events (\"Detty December\"): venues, vendors and guests' evenings fill up early. Book early and announce early." });
  }
  if (inPerson && weekday === 5 && hour >= 16 && hour <= 20) {
    notes.push({ kind: "friday_traffic", title: "Friday evening traffic", detail: "Friday evening is the heaviest traffic of the week in Lagos. Expect guests to arrive later than on other days." });
  }
  return notes;
}
```

### B8. All of them for one event: `index.ts`

`insightsForEvent` runs them in order. True headcount comes first because the Door plan uses its expected number.

```ts
// backend/src/insights/index.ts
/**
 * Ivy's insight engine (research/02 §5, D-75): plain functions that turn the
 * organiser's own history into numbers with receipts. No AI and no database
 * here: services/insights.ts loads the history, these compute.
 *
 *   headcount.ts  True headcount: how many of the sign-ups will come
 *   pace.ts       Pace check: sign-ups against past events at the same point
 *   door.ts       Door plan: when the rush comes, how many people on the door
 *   radar.ts      Guest radar: who to invite, who may not come
 *   tickets.ts    Ticket coach: tiers that sold too fast or too slowly, fees, payday
 *   channels.ts   Channel truth: which channels bring people who come (workspace-wide)
 *   calendar.ts   Local notes on the date (holidays, rain, payday, traffic)
 */
import { channelTruth } from "./channels.ts";
import { localNotes } from "./calendar.ts";
import { doorPlan } from "./door.ts";
import { trueHeadcount } from "./headcount.ts";
import type { HistoryEvent } from "./history.ts";
import { paceCheck } from "./pace.ts";
import { guestRadar, type Contact } from "./radar.ts";
import { ticketCoach } from "./tickets.ts";

export * from "./history.ts";
export { channelTruth, localNotes, doorPlan, trueHeadcount, paceCheck, guestRadar, ticketCoach };
export type { Contact };

/**
 * Every insight for one event. `all` is the workspace's history (it may
 * include `event`; each insight leaves it out where it should). `contacts`
 * is null when the caller may not see contacts: Guest radar is then left out.
 */
export function insightsForEvent(event: HistoryEvent, all: HistoryEvent[], contacts: Map<string, Contact> | null, now: Date) {
  const headcount = trueHeadcount(event, all, now);
  return {
    headcount,
    pace: paceCheck(event, all, now),
    door: doorPlan(event, all, now, headcount.status === "ready" ? headcount.expected : null),
    radar: contacts ? guestRadar(event, all, contacts, now) : null,
    tickets: ticketCoach(event, all, now),
    notes: localNotes(event),
  };
}
```

---

## Part C: the API

### C1. The response shapes

`backend/src/schemas/insights.ts`. Every insight is a `z.discriminatedUnion("status", …)`, so the API description (and TypeScript) shows exactly what comes back in each state.

```ts
// backend/src/schemas/insights.ts
/**
 * What the insight endpoints return (backend/src/insights, D-75). Every
 * insight is one of: "ready" with its numbers and what they were based on,
 * "not_enough" history (with how many events it has and needs), or
 * "not_applicable" to this event (online, over, no date).
 */
import { z } from "zod";

const notEnough = z.object({
  status: z.literal("not_enough"),
  have: z.number().int(),
  need: z.number().int(),
  reason: z.string(),
});
const notApplicable = z.object({ status: z.literal("not_applicable"), reason: z.string() });

const basisEvent = z.object({ id: z.string(), title: z.string(), startsAt: z.iso.datetime(), guests: z.number().int(), came: z.number().int() });
const basis = z.object({ events: z.array(basisEvent), guests: z.number().int() }).describe("The past events the numbers come from.");

export const headcountSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    registered: z.number().int(),
    expected: z.number().int(),
    low: z.number().int(),
    high: z.number().int(),
    planFor: z.number().int().describe("The top of the range: what to order food, chairs and drinks for."),
    showRate: z.number().describe("expected ÷ registered, in %"),
    segments: z.array(
      z.object({
        segment: z.enum(["free_early", "free_late", "paid_early", "paid_late"]),
        label: z.string(),
        guests: z.number().int(),
        showRate: z.number(),
      }),
    ),
    lastEvent: z.object({ id: z.string(), title: z.string(), showRate: z.number() }).nullable(),
    basis,
  }),
  notEnough,
  notApplicable,
]);

export const paceSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    daysLeft: z.number().int(),
    signups: z.number().int(),
    verdict: z.enum(["behind", "on_track", "ahead"]),
    compared: z.object({ id: z.string(), title: z.string(), atThisPoint: z.number().int(), final: z.number().int(), changePct: z.number() }),
    projected: z.number().int(),
    projectedLow: z.number().int(),
    projectedHigh: z.number().int(),
    capacity: z.number().int().nullable(),
    page: z
      .object({ visits: z.number().int(), signups: z.number().int(), rate: z.number(), comparedRate: z.number().nullable() })
      .nullable(),
    differences: z.array(z.object({ what: z.enum(["price", "day", "time"]), now: z.string(), then: z.string() })),
    basis: z.object({
      events: z.array(z.object({ id: z.string(), title: z.string(), startsAt: z.iso.datetime(), atThisPoint: z.number().int(), final: z.number().int() })),
    }),
  }),
  notEnough,
  notApplicable,
  z.object({ status: z.literal("too_early"), daysLeft: z.number().int(), reason: z.string() }),
]);

export const doorPlanSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    expectedArrivals: z.number().int(),
    rush: z.object({ from: z.string(), to: z.string(), fromMinutes: z.number().int(), toMinutes: z.number().int(), share: z.number() }),
    medianLateMinutes: z.number().int(),
    perMinute: z.number().describe("Check-ins one person at the door manages per minute."),
    assumed: z.boolean().describe("True when no past event showed the door's speed, so 4 a minute is assumed."),
    peakStaff: z.number().int(),
    oneEnoughFrom: z.string().nullable(),
    startFirstTalkAt: z.string().nullable(),
    slots: z.array(z.object({ at: z.string(), minutes: z.number().int(), arrivals: z.number().int(), staff: z.number().int() })),
    basis: basis.extend({ arrivals: z.number().int() }),
  }),
  notEnough,
  notApplicable,
]);

const radarPerson = z.object({
  contactId: z.string(),
  name: z.string(),
  email: z.string(),
  came: z.number().int(),
  signedUp: z.number().int(),
  lastCameAt: z.iso.datetime().nullable(),
});
const radarGroup = z.object({ count: z.number().int(), people: z.array(radarPerson).describe("The first 25.") });

export const radarSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    regulars: radarGroup,
    quiet: radarGroup.nullable(),
    similar: radarGroup.nullable(),
    doubtful: radarGroup,
    events: z.number().int(),
  }),
  notEnough,
  notApplicable,
]);

export const ticketCoachSchema = z.object({
  status: z.literal("ready"),
  findings: z.array(
    z.object({
      kind: z.enum(["sold_fast", "slow"]),
      eventId: z.string(),
      eventTitle: z.string(),
      thisEvent: z.boolean(),
      tier: z.string(),
      priceMinor: z.number().int(),
      currency: z.string(),
      capacity: z.number().int(),
      sold: z.number().int(),
      hours: z.number().int().nullable(),
    }),
  ),
  fees: z.array(
    z.object({
      tier: z.string(),
      priceMinor: z.number().int(),
      feeMinor: z.number().int(),
      whoPays: z.enum(["guest", "organiser"]),
      guestPaysMinor: z.number().int(),
      organiserGetsMinor: z.number().int(),
    }),
  ),
  currency: z.string(),
  payday: z.object({ share: z.number(), lift: z.number(), paidSignups: z.number().int() }).nullable(),
  nextPayday: z.iso.date().nullable(),
  pastEvents: z.number().int(),
});

export const localNoteSchema = z.object({
  kind: z.enum(["holiday", "long_weekend", "rainy_season", "payday", "december", "friday_traffic"]),
  title: z.string(),
  detail: z.string(),
});

export const eventInsightsSchema = z.object({
  computedAt: z.iso.datetime(),
  headcount: headcountSchema,
  pace: paceSchema,
  door: doorPlanSchema,
  radar: radarSchema.nullable().describe("Null when the caller may not see contacts."),
  tickets: ticketCoachSchema,
  notes: z.array(localNoteSchema),
});
export type EventInsightsDto = z.infer<typeof eventInsightsSchema>;

export const channelTruthSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    channels: z.array(
      z.object({
        channel: z.string().describe("page, eventbrite, luma, manual, import, … (a page visit by ?src=eventbrite counts for eventbrite)"),
        signups: z.number().int(),
        came: z.number().int(),
        signupShare: z.number(),
        cameShare: z.number(),
        showRate: z.number(),
        small: z.boolean(),
      }),
    ),
    overallShowRate: z.number(),
    best: z.string().nullable(),
    leaky: z.object({ channel: z.string(), signupShare: z.number(), cameShare: z.number() }).nullable(),
    basis,
  }),
  notEnough,
]);

export const workspaceInsightsSchema = z.object({
  computedAt: z.iso.datetime(),
  channels: channelTruthSchema,
});
export type WorkspaceInsightsDto = z.infer<typeof workspaceInsightsSchema>;
```

### C2. Loading the history: `services/insights.ts`

- It loads the workspace's events that aren't drafts and started in the last two years, **at most 40**, plus the event being looked at (which may be a draft).
- For those events it makes **three queries**: ticket types; registrations joined to their ticket type's price; page visits.
- It groups them by event, in plain objects.
- Nothing is stored. Insights are computed on each request, so they are never out of date. Two years of a busy workspace is a few thousand rows. If that ever grows, cache per event for a few minutes; don't store the numbers.

`findEventRow` (guide 07) checks the event belongs to the caller's workspace and gives 404 otherwise, so another workspace's event can't be looked at.

```ts
// backend/src/services/insights.ts
/**
 * Loads a workspace's history for Ivy's insight engine (backend/src/insights)
 * and runs it. GET /events/{id}/insights and GET /insights.
 *
 * What is loaded: the event asked about, plus the workspace's events (not
 * drafts) that started within the last two years, at most 40, most recent
 * first. For each: its ticket types, every registration (with the price of
 * its ticket type) and its page visits. Insights then pick what they need
 * (history.ts doorHistory etc.).
 *
 * Contacts (names and emails for Guest radar) are only loaded when the caller
 * may read contacts; door staff get every insight except the radar.
 *
 * Nothing is stored: insights are computed on each request from the live
 * data, so they are never out of date. Two years of a busy workspace is a few
 * thousand rows; if it grows past that, cache per event for a few minutes.
 */
import { and, desc, eq, gte, inArray, ne, or } from "drizzle-orm";
import { db } from "../db/client.ts";
import { contacts, events, pageViews, registrations, ticketTypes } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { can } from "../auth/permissions.ts";
import { channelTruth, insightsForEvent, type Contact, type HistoryEvent, type HistoryGuest } from "../insights/index.ts";
import type { EventInsightsDto, WorkspaceInsightsDto } from "../schemas/insights.ts";
import { findEventRow } from "./events.ts";

const HISTORY_YEARS = 2;
const HISTORY_LIMIT = 40;

/** The workspace's history as the insight engine wants it, plus `extra` event ids (e.g. a draft being looked at). */
export async function loadHistory(workspaceId: string, now: Date, extra: string[] = []): Promise<HistoryEvent[]> {
  const since = new Date(now.getTime() - HISTORY_YEARS * 365 * 86_400_000);
  const rows = await db
    .select()
    .from(events)
    .where(
      and(
        eq(events.workspaceId, workspaceId),
        or(and(ne(events.status, "draft"), gte(events.startsAt, since)), extra.length ? inArray(events.id, extra) : undefined),
      ),
    )
    .orderBy(desc(events.startsAt))
    .limit(HISTORY_LIMIT + extra.length);
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);

  const [tickets, guests, views] = await Promise.all([
    db.select().from(ticketTypes).where(inArray(ticketTypes.eventId, ids)),
    db
      .select({
        eventId: registrations.eventId,
        contactId: registrations.contactId,
        registeredAt: registrations.createdAt,
        status: registrations.status,
        cancelledAt: registrations.cancelledAt,
        checkedInAt: registrations.checkedInAt,
        checkedInBy: registrations.checkedInBy,
        ticketTypeId: registrations.ticketTypeId,
        priceMinor: ticketTypes.priceMinor,
        source: registrations.source,
        channel: registrations.channel,
      })
      .from(registrations)
      .leftJoin(ticketTypes, eq(ticketTypes.id, registrations.ticketTypeId))
      .where(inArray(registrations.eventId, ids)),
    db
      .select({ eventId: pageViews.eventId, day: pageViews.day, channel: pageViews.channel, views: pageViews.views })
      .from(pageViews)
      .where(inArray(pageViews.eventId, ids)),
  ]);

  const group = <T extends { eventId: string }>(list: T[]) => {
    const m = new Map<string, T[]>();
    for (const x of list) m.set(x.eventId, [...(m.get(x.eventId) ?? []), x]);
    return m;
  };
  const ticketsBy = group(tickets);
  const guestsBy = group(guests);
  const viewsBy = group(views);

  return rows.map((e) => ({
    id: e.id,
    title: e.title,
    category: e.category,
    format: e.format,
    status: e.status,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    timezone: e.timezone,
    currency: e.currency,
    absorbFees: e.absorbFees,
    publishedAt: e.publishedAt,
    tickets: (ticketsBy.get(e.id) ?? []).map((t) => ({
      id: t.id,
      name: t.name,
      priceMinor: t.priceMinor,
      capacity: t.capacity,
      salesStart: t.salesStart,
      salesEnd: t.salesEnd,
      hidden: t.hidden,
    })),
    guests: (guestsBy.get(e.id) ?? []).map(
      (g): HistoryGuest => ({
        contactId: g.contactId,
        registeredAt: g.registeredAt,
        status: g.status === "cancelled" ? "cancelled" : "registered",
        cancelledAt: g.cancelledAt,
        checkedInAt: g.checkedInAt,
        checkedInBy: g.checkedInBy,
        ticketTypeId: g.ticketTypeId,
        priceMinor: g.priceMinor ?? 0,
        source: g.source,
        channel: g.channel,
      }),
    ),
    views: (viewsBy.get(e.id) ?? []).map((v) => ({ day: v.day, channel: v.channel, views: v.views })),
  }));
}

async function loadContacts(workspaceId: string, ids: string[]): Promise<Map<string, Contact>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: contacts.id, name: contacts.name, email: contacts.email, unsubscribedAt: contacts.unsubscribedAt })
    .from(contacts)
    .where(and(eq(contacts.workspaceId, workspaceId), inArray(contacts.id, ids)));
  return new Map(rows.map((c) => [c.id, { name: c.name, email: c.email, unsubscribed: c.unsubscribedAt !== null }]));
}

/** GET /events/{id}/insights */
export async function eventInsights(ctx: WorkspaceContext, idOrSlug: string, now = new Date()): Promise<EventInsightsDto> {
  const row = await findEventRow(ctx, idOrSlug);
  const all = await loadHistory(ctx.workspace.id, now, [row.id]);
  const event = all.find((e) => e.id === row.id)!;
  const people = can(ctx.workspace.roles, { contact: ["read"] })
    ? await loadContacts(ctx.workspace.id, [...new Set(all.flatMap((e) => e.guests.map((g) => g.contactId)))])
    : null;
  return { computedAt: now.toISOString(), ...insightsForEvent(event, all, people, now) };
}

/** GET /insights: the workspace-wide ones (Channel truth). */
export async function workspaceInsights(ctx: WorkspaceContext, now = new Date()): Promise<WorkspaceInsightsDto> {
  const all = await loadHistory(ctx.workspace.id, now);
  return { computedAt: now.toISOString(), channels: channelTruth(all, now) };
}
```

### C3. Endpoints and routes

`backend/src/api/endpoints/insights.ts`:

```ts
// backend/src/api/endpoints/insights.ts
import { eventParamsSchema } from "../../schemas/event.ts";
import { eventInsightsSchema, workspaceInsightsSchema } from "../../schemas/insights.ts";
import { defineEndpoint } from "../endpoint.ts";

export const getEventInsights = defineEndpoint({
  id: "insights.event",
  method: "GET",
  path: "/events/{id}/insights",
  summary: "Ivy's numbers for one event",
  description:
    "True headcount (how many of the sign-ups will come), Pace check (sign-ups against past events at the same point), " +
    "Door plan (when the rush comes and how many people the door needs), Guest radar (who to invite, who may not come; " +
    "left out without permission to read contacts), Ticket coach (tiers that sold too fast or too slowly, Paystack's fee, payday) " +
    "and local notes on the date. Computed by Iventis's own code from this workspace's past events, with what each number is based on; " +
    "no AI model is involved. An insight without enough history says how many events it has and needs.",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["read"], guest: ["read"] },
  params: eventParamsSchema,
  response: eventInsightsSchema,
});

export const getWorkspaceInsights = defineEndpoint({
  id: "insights.workspace",
  method: "GET",
  path: "/insights",
  summary: "Ivy's numbers across the workspace",
  description:
    "Channel truth: for each channel (event page, each platform, added by hand, imported), how many signed up, how many came, " +
    "and each channel's share of both, over this workspace's past in-person events with check-ins.",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["read"], guest: ["read"] },
  response: workspaceInsightsSchema,
});
```

Register both in `backend/src/api/endpoints/index.ts`. Import them under the `sync` import, and add them to the `endpoints` object after `packCheckReport`:

```ts
import { getEventInsights, getWorkspaceInsights } from "./insights.ts";
// ...
  packCheckReport,
  getEventInsights,
  getWorkspaceInsights,
```

The routes, as for every endpoint (guide 05), are one line each:

```ts
// frontend/src/app/api/v1/events/[id]/insights/route.ts
/** GET /api/v1/events/{id}/insights: Ivy's numbers for one event (backend/src/insights). */
import { endpoints, handle } from "@iventis/backend/api";
import { eventInsights } from "@iventis/backend/services/insights";

export const GET = handle(endpoints.getEventInsights, ({ ctx, params }) => eventInsights(ctx, params.id));
```

```ts
// frontend/src/app/api/v1/insights/route.ts
/** GET /api/v1/insights: Ivy's workspace-wide numbers (Channel truth). */
import { endpoints, handle } from "@iventis/backend/api";
import { workspaceInsights } from "@iventis/backend/services/insights";

export const GET = handle(endpoints.getWorkspaceInsights, ({ ctx }) => workspaceInsights(ctx));
```

Both need `event: read` and `guest: read`. Every role has those (door staff too), so door staff see the forecasts, which helps them plan the door, but not the radar.

---

## Part D: tests

`backend/tests/insights.test.ts`. The top half builds made-up histories with two helpers:

- `guests(startsAt, { n, came, price, source, channel, daysBefore, arrive, by, contact, ticketTypeId, cancelled })` makes `n` guests, of whom `came` were scanned in;
- `event(id, startsAt, { … })` makes an event.

Then each insight is checked against an answer worked out by hand. The comments in the test explain each expected number (for example, why the rush is 17:48–18:29: 70% of 120 arrivals is 84, which is the 80 of the rush plus the 4 latest early ones). The bottom half creates three past meetups through the real API, sets their dates and check-ins with SQL, and calls the endpoints as an organiser, as door staff (no radar) and as another workspace (404).

```ts
// backend/tests/insights.test.ts
/**
 * Ivy's insight engine (backend/src/insights): each insight on a made-up
 * history where the right answer is known, then the two endpoints end to end
 * (who sees what, and an event from another workspace).
 */
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import {
  DAY,
  MINUTE,
  channelTruth,
  doorPlan,
  guestRadar,
  localNotes,
  paceCheck,
  ticketCoach,
  trueHeadcount,
  type Contact,
  type HistoryEvent,
  type HistoryGuest,
} from "../src/insights/index.ts";
import { easterSunday, MOON_HOLIDAYS, nigerianHolidays } from "../src/insights/calendar.ts";
import { seriesOf } from "../src/insights/pace.ts";
import { feeForGuest } from "../src/shared/paystack-fee.ts";
import * as events from "../src/services/events.ts";
import * as guestsService from "../src/services/guests.ts";
import * as insights from "../src/services/insights.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

// ------------------------------------------------------------ a made-up history

const NOW = new Date("2026-12-23T12:00:00Z");
const at = (daysFromNow: number, hour = 18) => new Date(Date.UTC(2026, 11, 23 + daysFromNow, hour - 1)); // Lagos = UTC+1

let seq = 0;
type GuestSpec = {
  n: number;
  came?: number; // how many of the n were checked in
  price?: number;
  source?: string;
  channel?: string | null;
  daysBefore?: number; // signed up this many days before the start
  arrive?: (i: number) => number; // minutes after the start
  by?: string | null;
  contact?: (i: number) => string;
  ticketTypeId?: string | null;
  cancelled?: number; // how many of the n cancelled (taken from the end)
};

function guests(startsAt: Date, spec: GuestSpec): HistoryGuest[] {
  return Array.from({ length: spec.n }, (_, i) => {
    const cancelled = i >= spec.n - (spec.cancelled ?? 0);
    const cameIn = !cancelled && i < (spec.came ?? 0);
    return {
      contactId: spec.contact ? spec.contact(i) : `con_${++seq}`,
      registeredAt: new Date(startsAt.getTime() - (spec.daysBefore ?? 10) * DAY),
      status: cancelled ? "cancelled" : "registered",
      cancelledAt: cancelled ? new Date(startsAt.getTime() - DAY) : null,
      checkedInAt: cameIn ? new Date(startsAt.getTime() + (spec.arrive ? spec.arrive(i) : 20) * MINUTE) : null,
      checkedInBy: cameIn ? (spec.by === undefined ? "usr_door" : spec.by) : null,
      ticketTypeId: spec.ticketTypeId ?? null,
      priceMinor: spec.price ?? 0,
      source: spec.source ?? "manual",
      channel: spec.channel ?? null,
    } satisfies HistoryGuest;
  });
}

function event(id: string, startsAt: Date | null, over: Partial<HistoryEvent> = {}): HistoryEvent {
  return {
    id,
    title: id,
    category: "meetup",
    format: "in_person",
    status: "published",
    startsAt,
    endsAt: startsAt ? new Date(startsAt.getTime() + 3 * 3_600_000) : null,
    timezone: "Africa/Lagos",
    currency: "NGN",
    absorbFees: false,
    publishedAt: startsAt ? new Date(startsAt.getTime() - 30 * DAY) : null,
    tickets: [],
    guests: [],
    views: [],
    ...over,
  };
}

/** A past event where free guests came 60% of the time and paid guests 90%. */
function pastMeetup(id: string, daysAgo: number): HistoryEvent {
  const start = at(-daysAgo);
  return event(id, start, {
    guests: [...guests(start, { n: 50, came: 30 }), ...guests(start, { n: 20, came: 18, price: 500_000 })],
  });
}

// ------------------------------------------------------------ True headcount

describe("True headcount", () => {
  const upcoming = () => {
    const start = at(14);
    return event("evt_next", start, { guests: [...guests(start, { n: 100 }), ...guests(start, { n: 50, price: 500_000 })] });
  };

  it("waits for three past events with a door record", () => {
    const two = [pastMeetup("a", 30), pastMeetup("b", 60)];
    expect(trueHeadcount(upcoming(), two, NOW)).toMatchObject({ status: "not_enough", have: 2, need: 3 });
    // An online event, or one with too few guests or nobody scanned, doesn't count.
    const online = { ...pastMeetup("c", 90), format: "online" };
    const tiny = event("d", at(-100), { guests: guests(at(-100), { n: 5, came: 5 }) });
    const noScans = event("e", at(-110), { guests: guests(at(-110), { n: 40 }) });
    expect(trueHeadcount(upcoming(), [...two, online, tiny, noScans], NOW)).toMatchObject({ status: "not_enough", have: 2 });
  });

  it("forecasts from each group's own show-up rate, with a range and what to plan for", () => {
    const past = [pastMeetup("a", 30), pastMeetup("b", 60), pastMeetup("c", 90)];
    const h = trueHeadcount(upcoming(), past, NOW);
    if (h.status !== "ready") throw new Error(h.status);
    // 100 free at ~60% + 50 paid at ~88% (pulled a little towards the overall 68.6%)
    expect(h.registered).toBe(150);
    expect(h.expected).toBeGreaterThanOrEqual(100);
    expect(h.expected).toBeLessThanOrEqual(106);
    expect(h.low).toBeLessThan(h.expected);
    expect(h.high).toBeGreaterThan(h.expected);
    expect(h.planFor).toBe(h.high);
    expect(h.segments.map((s) => s.segment)).toEqual(["free_early", "paid_early"]);
    expect(h.segments[0]!.showRate).toBeCloseTo(60.6, 0);
    expect(h.lastEvent).toEqual({ id: "a", title: "a", showRate: 68.6 });
    expect(h.basis).toMatchObject({ guests: 210, events: [{ id: "a", guests: 70, came: 48 }, { id: "b" }, { id: "c" }] });
  });

  it("leaves out walk-ins and cancelled places, and doesn't apply online, undated or over", () => {
    const start = at(14);
    const e = event("evt_next", start, {
      guests: [...guests(start, { n: 10, cancelled: 4 }), ...guests(start, { n: 3, source: "walk_in" })],
    });
    const past = [pastMeetup("a", 30), pastMeetup("b", 60), pastMeetup("c", 90)];
    expect(trueHeadcount(e, past, NOW)).toMatchObject({ status: "ready", registered: 6 });
    expect(trueHeadcount({ ...e, format: "online" }, past, NOW).status).toBe("not_applicable");
    expect(trueHeadcount({ ...e, startsAt: null }, past, NOW).status).toBe("not_applicable");
    expect(trueHeadcount(pastMeetup("a", 30), past, NOW).status).toBe("not_applicable");
  });
});

// ------------------------------------------------------------ Pace check

describe("Pace check", () => {
  /** 100 sign-ups: half 20 days out, half 5 days out. */
  const past = (id: string, daysAgo: number, category = "meetup") => {
    const start = at(-daysAgo);
    return event(id, start, {
      category,
      guests: [...guests(start, { n: 50, daysBefore: 20 }), ...guests(start, { n: 50, daysBefore: 5 })],
    });
  };

  it("compares with past events at the same point and projects the finish", () => {
    const start = at(10); // 10 days out: past events had 50 of their 100 by now
    const e = event("evt_next", start, { guests: guests(start, { n: 30, daysBefore: 12 }) });
    const p = paceCheck(e, [past("a", 30), past("b", 60), past("x", 40, "conference")], NOW);
    if (p.status !== "ready") throw new Error(p.status);
    expect(p).toMatchObject({ daysLeft: 10, signups: 30, verdict: "behind", projected: 60, projectedLow: 60, projectedHigh: 60 });
    expect(p.compared).toEqual({ id: "a", title: "a", atThisPoint: 50, final: 100, changePct: -40 });
    // Same kind (meetup) only, since there are two of them
    expect(p.basis.events.map((b) => b.id)).toEqual(["a", "b"]);
  });

  it("counts a guest who cancelled later as signed up at that point, and caps the finish at capacity", () => {
    const start = at(10);
    const e = event("evt_next", start, {
      guests: guests(start, { n: 80, daysBefore: 12 }),
      tickets: [{ id: "t", name: "General", priceMinor: 0, capacity: 120, salesStart: null, salesEnd: null, hidden: false }],
    });
    const a = past("a", 30);
    a.guests.push(...guests(a.startsAt!, { n: 10, daysBefore: 25, cancelled: 10 })); // cancelled the day before: counted 10 days out
    const p = paceCheck(e, [a, past("b", 60)], NOW);
    if (p.status !== "ready") throw new Error(p.status);
    expect(p.compared.atThisPoint).toBe(60);
    expect(p.verdict).toBe("ahead");
    expect(p.projected).toBe(120); // 80 / 0.5 = 160, capped at the 120 places
    expect(p.capacity).toBe(120);
  });

  it("compares with the latest of the same series before the latest of the same kind", () => {
    expect(seriesOf("Design Meetup #14")).toBe("design meetup");
    expect(seriesOf("Founders Supper Club: Harmattan Edition")).toBe("founders supper club");
    expect(seriesOf("Lagos Product Summit 2026")).toBe("lagos product summit");
    const start = at(10);
    const e = event("evt_next", start, { title: "Design Meetup #14", guests: guests(start, { n: 30, daysBefore: 12 }) });
    const mixer = { ...past("mixer", 20), title: "Lagos Tech Mixer" };
    const older = { ...past("dm13", 50), title: "Design Meetup #13" };
    const p = paceCheck(e, [mixer, older], NOW);
    if (p.status !== "ready") throw new Error(p.status);
    expect(p.compared.title).toBe("Design Meetup #13");
  });

  it("is too early when past events had nobody this far out, and lists what differs", () => {
    const far = event("evt_far", at(60), { guests: [] });
    expect(paceCheck(far, [past("a", 30), past("b", 60)], NOW).status).toBe("too_early");
    const start = at(10, 19);
    const paid = event("evt_next", start, {
      guests: guests(start, { n: 50, daysBefore: 12 }),
      tickets: [{ id: "t", name: "Seat", priceMinor: 1_500_000, capacity: null, salesStart: null, salesEnd: null, hidden: false }],
    });
    const p = paceCheck(paid, [past("a", 30), past("b", 60)], NOW);
    if (p.status !== "ready") throw new Error(p.status);
    expect(p.differences).toEqual(
      expect.arrayContaining([
        { what: "price", now: "₦15,000", then: "No tickets" },
        { what: "time", now: "19:00", then: "18:00" },
      ]),
    );
  });
});

// ------------------------------------------------------------ Channel truth

describe("Channel truth", () => {
  it("shows which channels bring people who come", () => {
    const start = at(-20);
    const e = event("a", start, {
      guests: [
        ...guests(start, { n: 100, came: 45, source: "eventbrite" }),
        ...guests(start, { n: 20, came: 15, source: "page", channel: "eventbrite" }), // the Eventbrite listing's link
        ...guests(start, { n: 100, came: 90, source: "page" }),
        ...guests(start, { n: 5, came: 5, source: "luma" }),
        ...guests(start, { n: 7, came: 7, source: "walk_in" }),
      ],
    });
    const c = channelTruth([e], NOW);
    if (c.status !== "ready") throw new Error(c.status);
    expect(c.channels).toEqual([
      { channel: "eventbrite", signups: 120, came: 60, signupShare: 53.3, cameShare: 38.7, showRate: 50, small: false },
      { channel: "page", signups: 100, came: 90, signupShare: 44.4, cameShare: 58.1, showRate: 90, small: false },
      { channel: "luma", signups: 5, came: 5, signupShare: 2.2, cameShare: 3.2, showRate: 100, small: true },
    ]);
    expect(c.best).toBe("page"); // luma is 100% but too small to name
    expect(c.leaky).toEqual({ channel: "eventbrite", signupShare: 53.3, cameShare: 38.7 });
    expect(c.overallShowRate).toBe(68.9);
  });

  it("needs 30 guests from events with a door record", () => {
    const start = at(-20);
    expect(channelTruth([event("a", start, { guests: guests(start, { n: 20, came: 10 }) })], NOW)).toMatchObject({ status: "not_enough", have: 20 });
  });
});

// ------------------------------------------------------------ Door plan

describe("Door plan", () => {
  /** 60 arrivals: 10 early (-20..-11 min), 40 in a rush (+10..+29), 10 late (+60..+69). */
  const arrive = (i: number) => (i < 10 ? -20 + i : i < 50 ? 10 + ((i - 10) % 20) : 60 + (i - 50));
  const past = (id: string, daysAgo: number, by: string | null = "usr_door") => {
    const start = at(-daysAgo);
    return event(id, start, { guests: guests(start, { n: 70, came: 60, arrive, by }) });
  };

  it("finds the rush, the lateness and the door's own speed", () => {
    const start = at(7);
    const e = event("evt_next", start, { guests: guests(start, { n: 200 }) });
    const d = doorPlan(e, [past("a", 30), past("b", 60)], NOW, 180);
    if (d.status !== "ready") throw new Error(d.status);
    expect(d.expectedArrivals).toBe(180);
    // 70% of 120 = 84 arrivals: the 80 of the rush plus the 4 latest of the early ones
    expect(d.rush).toMatchObject({ from: "17:48", to: "18:29", share: 70 });
    expect(d.medianLateMinutes).toBe(20);
    // One person scanned 40 people within 10-29 minutes: at most 20 in any 10 minutes, 2 a minute.
    expect(d).toMatchObject({ perMinute: 2, assumed: false, startFirstTalkAt: "18:20" });
    // 180 × 40/120 = 60 arrivals in each rush slot of 10 minutes, 20 per person → 3 people;
    // the late slot (19:00-19:10) still has 30, so one person is enough from 19:10.
    expect(d.peakStaff).toBe(3);
    expect(d.oneEnoughFrom).toBe("19:10");
    expect(d.basis.arrivals).toBe(120);
  });

  it("assumes 4 a minute when nobody's speed is on record, and uses past turnout without a headcount", () => {
    const start = at(7);
    const e = event("evt_next", start, { guests: guests(start, { n: 70 }) });
    const d = doorPlan(e, [past("a", 30, null), past("b", 60, null)], NOW, null);
    if (d.status !== "ready") throw new Error(d.status);
    expect(d).toMatchObject({ assumed: true, perMinute: 4, expectedArrivals: 60 });
    expect(doorPlan(e, [past("a", 30)], NOW, null).status).toBe("not_enough");
  });
});

// ------------------------------------------------------------ Guest radar

describe("Guest radar", () => {
  it("finds regulars, quiet regulars, similar guests and doubtful sign-ups", () => {
    const contacts = new Map<string, Contact>(
      ["reg", "quiet", "similar", "doubtful", "unsub", "coming"].map((id) => [id, { name: id, email: `${id}@x.test`, unsubscribed: id === "unsub" }]),
    );
    const make = (id: string, daysAgo: number, people: { contact: string; came: boolean }[], category = "meetup") => {
      const start = at(-daysAgo);
      const filler = guests(start, { n: 12, came: 6 });
      const named = people.map((p) => guests(start, { n: 1, came: p.came ? 1 : 0, contact: () => p.contact })[0]!);
      return event(id, start, { category, guests: [...filler, ...named] });
    };
    const past = [
      make("e1", 10, [{ contact: "reg", came: true }, { contact: "doubtful", came: false }, { contact: "unsub", came: true }]),
      make("e2", 20, [{ contact: "reg", came: true }, { contact: "doubtful", came: false }, { contact: "unsub", came: true }, { contact: "coming", came: true }]),
      make("e3", 30, [{ contact: "similar", came: true }, { contact: "coming", came: true }]),
      make("e4", 40, [{ contact: "quiet", came: true }]),
      make("e5", 50, [{ contact: "quiet", came: true }], "party"),
    ];
    const start = at(14);
    const e = event("evt_next", start, {
      guests: [guests(start, { n: 1, contact: () => "doubtful" })[0]!, guests(start, { n: 1, contact: () => "coming" })[0]!],
    });
    const r = guestRadar(e, past, contacts, NOW);
    if (r.status !== "ready") throw new Error(r.status);
    expect(r.regulars.people.map((p) => p.contactId)).toEqual(["reg", "quiet"]); // not unsub, not coming
    expect(r.regulars.people[0]).toMatchObject({ came: 2, signedUp: 2, email: "reg@x.test" });
    expect(r.quiet?.people.map((p) => p.contactId)).toEqual(["quiet"]);
    expect(r.similar?.people.map((p) => p.contactId)).toEqual(["similar"]);
    expect(r.doubtful.people.map((p) => p.contactId)).toEqual(["doubtful"]);
    expect(r.events).toBe(5);
  });
});

// ------------------------------------------------------------ Ticket coach

describe("Ticket coach", () => {
  it("spots tiers that sold out fast or barely sold, Paystack's fee and payday", () => {
    const start = at(-30);
    const fast = { id: "t_fast", name: "Early bird", priceMinor: 1_000_000, capacity: 10, salesStart: new Date(start.getTime() - 20 * DAY), salesEnd: null, hidden: false };
    const slow = { id: "t_slow", name: "VIP", priceMinor: 6_000_000, capacity: 100, salesStart: null, salesEnd: null, hidden: false };
    const past = event("a", start, {
      tickets: [fast, slow],
      guests: [
        ...guests(start, { n: 10, price: fast.priceMinor, ticketTypeId: fast.id, daysBefore: 19.2 }), // sold out ~19h after opening
        ...guests(start, { n: 10, price: slow.priceMinor, ticketTypeId: slow.id }),
      ],
    });
    const next = event("evt_next", at(20), {
      tickets: [{ id: "t_std", name: "Standard", priceMinor: 2_500_000, capacity: 300, salesStart: null, salesEnd: null, hidden: false }],
    });
    const c = ticketCoach(next, [past], NOW);
    expect(c.findings).toEqual([
      expect.objectContaining({ kind: "sold_fast", eventId: "a", tier: "Early bird", hours: 19, sold: 10, capacity: 10 }),
      expect.objectContaining({ kind: "slow", tier: "VIP", sold: 10, capacity: 100 }),
    ]);
    expect(c.fees).toEqual([
      {
        tier: "Standard",
        priceMinor: 2_500_000,
        feeMinor: feeForGuest(2_500_000, "NGN", false),
        whoPays: "guest",
        guestPaysMinor: 2_500_000 + feeForGuest(2_500_000, "NGN", false),
        organiserGetsMinor: 2_500_000,
      },
    ]);
    expect(c.payday).toBeNull(); // only 20 paid sign-ups
    expect(c.nextPayday).toBe("2026-12-25");
  });
});

// ------------------------------------------------------------ Local notes

describe("Local notes", () => {
  it("knows Easter and Nigeria's public holidays, rain, payday, December and Friday traffic", () => {
    expect(easterSunday(2026)).toBe("04-05");
    expect(easterSunday(2027)).toBe("03-28");
    const kinds = (iso: string, format = "in_person", timezone = "Africa/Lagos") =>
      localNotes({ startsAt: new Date(iso), timezone, format }).map((n) => n.kind);
    // Friday 1 October 2027, 18:00 in Lagos: Independence Day, rainy season, the 1st (payday), Friday traffic
    expect(kinds("2027-10-01T17:00:00Z")).toEqual(["holiday", "rainy_season", "payday", "friday_traffic"]);
    // Saturday 27 March 2027: the day after Good Friday (26 March), a long weekend
    expect(kinds("2027-03-27T10:00:00Z")).toEqual(["long_weekend", "payday"]);
    expect(kinds("2026-12-26T17:00:00Z")).toEqual(["holiday", "payday", "december"]);
    expect(kinds("2027-07-14T17:00:00Z", "online")).toEqual([]);
    expect(kinds("2027-10-01T17:00:00Z", "in_person", "Europe/London")).toEqual([]);
  });

  it("knows the Eid holidays: expected until declared, with the day either side", () => {
    const notes = (iso: string) => localNotes({ startsAt: new Date(iso), timezone: "Africa/Lagos", format: "online" });
    // Eid al-Fitr 2027 is expected on Tuesday 9 March, a two-day holiday
    expect(nigerianHolidays(2027).get("2027-03-09")).toEqual({ name: "Eid al-Fitr", expected: "2027-03-09" });
    expect(nigerianHolidays(2027).get("2027-03-10")).toEqual({ name: "Eid al-Fitr holiday", expected: "2027-03-09" });
    const day = notes("2027-03-09T17:00:00Z");
    expect(day.map((n) => n.title)).toEqual(["Eid al-Fitr is expected to be a public holiday"]);
    expect(day[0]!.detail).toContain("moon sighting");
    // the moon can be sighted a day early or late: Monday 8 March and Thursday 11 March
    expect(notes("2027-03-08T17:00:00Z").map((n) => n.title)).toEqual(["Eid al-Fitr may fall on this date"]);
    expect(notes("2027-03-08T17:00:00Z")[0]!.detail).toContain("Tue 9 March");
    expect(notes("2027-03-11T17:00:00Z").map((n) => n.title)).toEqual(["Eid al-Fitr may fall on this date"]);
    // Friday 12 March, three days after Eid: a long weekend, still marked expected
    expect(notes("2027-03-12T17:00:00Z").map((n) => n.title)).toEqual(["Long weekend (Eid al-Fitr, expected on 2027-03-09)"]);
    expect(notes("2027-03-15T17:00:00Z")).toEqual([]);
    // Eid-el-Maulud 2027 is expected on Sunday 15 August, one day
    expect(notes("2027-08-13T17:00:00Z").map((n) => n.title)).toEqual(["Long weekend (Eid-el-Maulud, expected on 2027-08-15)"]);
    expect(notes("2027-08-16T17:00:00Z").map((n) => n.title)).toEqual(["Eid-el-Maulud may fall on this date"]);
    expect(notes("2027-08-17T17:00:00Z")).toEqual([]);
    // once declared, Ivy states it plainly and drops the day-either-side warning
    const m = MOON_HOLIDAYS.find((h) => h.date === "2027-03-09")!;
    m.confirmed = true;
    try {
      expect(notes("2027-03-09T17:00:00Z").map((n) => n.title)).toEqual(["Eid al-Fitr is a public holiday"]);
      expect(notes("2027-03-08T17:00:00Z").map((n) => n.title)).toEqual(["Long weekend (Eid al-Fitr on 2027-03-09)"]);
    } finally {
      m.confirmed = false;
    }
  });
});

// ------------------------------------------------------------ the endpoints

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const call = (route: Route, params: Record<string, string>, cookie: string) =>
  route(request("/x", { cookie }), { params: Promise.resolve(params) }).then(async (res) => ({ status: res.status, body: await res.json() }));

const routes = {
  event: handle(endpoints.getEventInsights, ({ ctx, params }) => insights.eventInsights(ctx, params.id)),
  workspace: handle(endpoints.getWorkspaceInsights, ({ ctx }) => insights.workspaceInsights(ctx)),
  create: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  add: handle(endpoints.addGuest, ({ ctx, params, body }) => guestsService.addGuest(ctx, params.id, body)),
};

describe("the insight endpoints", () => {
  let organiser: string;
  let door: string;
  let outsider: string;
  let next: string;

  beforeAll(async () => {
    await resetDatabase();
    const o = await signUp("Ivy Organiser", "ivy@insights.test");
    const ws = await createWorkspace(o.cookie, "Ivy Events", "ivy-insights");
    organiser = o.cookie;
    const d = await signUp("Door Person", "door@insights.test");
    await addMember(ws, d.id, "door_staff");
    door = await signIn("door@insights.test");
    const x = await signUp("Other Organiser", "other@insights.test");
    await createWorkspace(x.cookie, "Other Events", "other-insights");
    outsider = x.cookie;

    const post = (route: Route, params: Record<string, string>, body?: unknown) =>
      route(request("/x", { method: "POST", cookie: organiser, body }), { params: Promise.resolve(params) }).then((r) => r.json());
    const make = async (title: string, startsLocal: string, n: number) => {
      const e = await post(routes.create, {}, {
        title,
        category: "meetup",
        format: "in_person",
        summary: "Talks and people.",
        description: "Talks, demos and good conversation.",
        timezone: "Africa/Lagos",
        venueName: "CcHub",
        city: "Lagos",
        startsLocal,
        tickets: [{ name: "General", priceMinor: 0, capacity: 300 }],
      });
      await post(routes.publish, { id: e.id });
      for (let i = 0; i < n; i++) await post(routes.add, { id: e.id }, { email: `g${i}@insights.test`, name: `Guest ${i}`, source: i % 3 ? "manual" : "eventbrite" });
      return e.id as string;
    };
    // Three past meetups (dates in the past are allowed for setup; times are set below).
    const pastIds = [await make("Meetup #1", "2026-09-10T18:00", 30), await make("Meetup #2", "2026-10-10T18:00", 30), await make("Meetup #3", "2026-11-10T18:00", 30)];
    next = await make("Meetup #4", "2030-01-10T18:00", 12);
    for (const id of pastIds) {
      await db.execute(sql`update registrations r set created_at = e.starts_at - interval '9 days' from events e where e.id = r.event_id and r.event_id = ${id}`);
      // Two in three came, 25 minutes after the start, scanned by the organiser
      await db.execute(sql`
        update registrations r set checked_in_at = e.starts_at + interval '25 minutes', checked_in_by = (select id from "user" where email = 'ivy@insights.test')
        from events e where e.id = r.event_id and r.event_id = ${id} and abs(hashtext(r.id)) % 3 <> 0`);
    }
  });

  it("gives an organiser every insight for an event, with receipts", async () => {
    const { status, body } = await call(routes.event, { id: next }, organiser);
    expect(status).toBe(200);
    expect(body.headcount).toMatchObject({ status: "ready", registered: 12 });
    expect(body.headcount.basis.events).toHaveLength(3);
    expect(body.door).toMatchObject({ status: "ready", medianLateMinutes: 25 });
    expect(body.radar.status).toBe("ready");
    expect(body.radar.doubtful.count).toBeGreaterThanOrEqual(0);
    expect(body.pace.status).toBe("too_early"); // 2030 is years away
    expect(body.tickets).toMatchObject({ status: "ready", fees: [], pastEvents: 3 });
    expect(body.notes).toEqual([]); // 10 January 2030, a Thursday: nothing to say
  });

  it("gives door staff everything but the radar, and other workspaces nothing", async () => {
    const d = await call(routes.event, { id: next }, door);
    expect(d.status).toBe(200);
    expect(d.body.radar).toBeNull();
    expect((await call(routes.event, { id: next }, outsider)).status).toBe(404);
  });

  it("works out Channel truth across the workspace", async () => {
    const { status, body } = await call(routes.workspace, {}, organiser);
    expect(status).toBe(200);
    expect(body.channels.status).toBe("ready");
    expect(body.channels.channels.map((c: { channel: string }) => c.channel).sort()).toEqual(["eventbrite", "manual"]);
    expect(body.channels.basis.guests).toBe(90);
    expect((await call(routes.workspace, {}, outsider)).body.channels.status).toBe("not_enough");
  });
});
```

Run:

```bash
cd backend
npx vitest run tests/insights.test.ts
```

Expected: `Tests  17 passed (17)`. Then the whole suite (`npx vitest run`), and `npx tsc --noEmit`.

---

## Part E: demo data with a history

Ivy is only as good as the history behind it. The demo workspace had two past events, both with a fixed share of guests checked in. That isn't enough for a forecast, and every channel came out the same. `backend/scripts/seed.ts` now adds:

**Four older past events**, after "Lagos Tech Mixer" in `DEMO_EVENTS`:

- "Design Meetup #13" (37 days ago) and "Design Meetup #12" (72 days ago): the same series as the upcoming "Design Meetup #14", so Pace check compares them;
- "Founders Supper Club: Harmattan Edition" (63 days ago): the same series as the upcoming supper club;
- "Product Breakfast: Pricing in Naira" (95 days ago, three paid tiers), whose early bird sells out within a day (Ticket coach).

```ts
// backend/scripts/seed.ts (part)
  // Older past events: the history Ivy's insights learn from (guide 23).
  {
    ...BASE,
    publish: true,
    title: "Design Meetup #13",
    category: "meetup",
    format: "in_person",
    summary: "Show-and-tell from designers shipping real products in Lagos.",
    description: "Three short talks, portfolio reviews and plenty of time to meet people.",
    tags: ["design", "community"],
    startsLocal: day(-37, "18:30"),
    endsLocal: day(-37, "21:00"),
    venueName: "CcHub",
    city: "Yaba",
    cover: "library:meetup-audience",
    platforms: ["eventbrite", "meetup"],
    tickets: [{ name: "General", priceMinor: 0, capacity: 150 }],
  },
  {
    ...BASE,
    publish: true,
    title: "Founders Supper Club: Harmattan Edition",
    category: "party",
    format: "in_person",
    summary: "An intimate dinner for founders. Good food, honest conversations.",
    description: "Seated dinner for 40 founders, with a short fireside chat.",
    tags: ["founders"],
    startsLocal: day(-63, "19:00"),
    endsLocal: day(-63, "22:00"),
    venueName: "The Wheatbaker",
    city: "Ikoyi",
    cover: "library:dinner-social",
    platforms: ["luma"],
    tickets: [{ name: "Dinner seat", priceMinor: naira(40_000), capacity: 40 }],
  },
  {
    ...BASE,
    publish: true,
    title: "Design Meetup #12",
    category: "meetup",
    format: "in_person",
    summary: "Show-and-tell from designers shipping real products in Lagos.",
    description: "Three short talks, portfolio reviews and plenty of time to meet people.",
    tags: ["design", "community"],
    startsLocal: day(-72, "18:30"),
    endsLocal: day(-72, "21:00"),
    venueName: "CcHub",
    city: "Yaba",
    cover: "library:meetup-audience",
    platforms: ["eventbrite", "meetup"],
    tickets: [{ name: "General", priceMinor: 0, capacity: 150 }],
  },
  {
    ...BASE,
    publish: true,
    title: "Product Breakfast: Pricing in Naira",
    category: "conference",
    format: "in_person",
    summary: "A morning on pricing products for Nigerian customers.",
    description: "Two talks and a panel on pricing, discounts and inflation, with breakfast.",
    tags: ["product", "pricing"],
    startsLocal: day(-95, "08:30"),
    endsLocal: day(-95, "12:00"),
    venueName: "Radisson Blu",
    address: "38/40 Isaac John St",
    city: "Ikeja GRA",
    cover: "library:keynote-screen",
    platforms: ["eventbrite", "luma"],
    tickets: [
      // Early bird sold out within a day of opening (Ivy's Ticket coach spots it).
      { name: "Early bird", priceMinor: naira(8_000), capacity: 60, salesStartLocal: day(-125, "09:00") },
      { name: "Standard", priceMinor: naira(15_000), capacity: 200 },
      { name: "VIP", priceMinor: naira(40_000), capacity: 40 },
    ],
  },
```

**Their guests.** The pool offsets overlap the events above, so the same people come again and again: these are Ivy's regulars.

```ts
// backend/scripts/seed.ts (part)
  // Older past events. Offsets overlap the events above, so some people come again and again (Ivy's regulars).
  "Design Meetup #13": { tickets: { General: 88 }, offset: 400 },
  "Founders Supper Club: Harmattan Edition": { tickets: { "Dinner seat": 40 }, offset: 125 },
  "Design Meetup #12": { tickets: { General: 74 }, offset: 420 },
  "Product Breakfast: Pricing in Naira": { tickets: { "Early bird": 60, Standard: 130, VIP: 6 }, offset: 0 },
};
```

**The early bird that sold out in a day.** After registration times are spread over the four weeks before each event, the breakfast's early-bird sign-ups are moved to the 30 hours after that tier opened:

```ts
// backend/scripts/seed.ts (part)
  // The Product Breakfast's early bird sold out within 30 hours of opening.
  const breakfast = created.get("Product Breakfast: Pricing in Naira")!;
  await db.execute(sql`
    update ${registrations} r
    set created_at = t.sales_start + ((abs(hashtext(r.id)) % 1000) / 1000.0) * interval '30 hours'
    from ${ticketTypes} t
    where t.id = r.ticket_type_id and r.event_id = ${breakfast.id} and t.name = 'Early bird'
  `);
```

**Who came, as real audiences behave.** `TURNOUT` (a fixed share per event) is gone. Each past guest now comes with a chance that depends on where they signed up, whether they paid, and how early they signed up. A hash of the registration id stands in for the dice, so every seed run gives the same people:

```ts
// backend/scripts/seed.ts (part)

/**
 * The chance a guest shows up, as real audiences behave: people from the
 * organiser's own page and people added by hand come most, platform sign-ups
 * less (Eventbrite least); paying makes people come; signing up more than a
 * week ahead makes them forget a little. Ivy is never told these numbers: it
 * finds them again from the check-ins (guide 23).
 */
const SHOW_UP = sql`(
  case r.source when 'page' then 0.84 when 'luma' then 0.74 when 'meetup' then 0.62 when 'eventbrite' then 0.55 else 0.80 end
  + case when t.price_minor > 0 then 0.10 else 0 end
  - case when e.starts_at - r.created_at >= interval '7 days' then 0.06 else 0 end
)`;

/**
 * Arrivals for the past events: guests picked by a hash of their id against
 * SHOW_UP (so the same people every run), arriving from 25 minutes before the
 * start to 55 minutes after, most around 15 minutes late (the sum of two
 * random numbers), and one in ten another 45 minutes later. Odd ones at Gate A
 * by Tunde, even ones at Gate B by Chloe; each arrival is also in the scan log.
 */
async function createDemoCheckins(ctx: WorkspaceContext, created: Map<string, Awaited<ReturnType<typeof createEvent>>>) {
  const staff = await db
    .select({ id: user.id, email: user.email })
    .from(user)
    .where(inArray(user.email, [`tunde@${DEMO_DOMAIN}`, `chloe@${DEMO_DOMAIN}`]));
  const tunde = staff.find((u) => u.email.startsWith("tunde"))!.id;
  const chloe = staff.find((u) => u.email.startsWith("chloe"))!.id;
  const past = [...created.values()].filter((e) => e.startsAt && new Date(e.startsAt).getTime() < Date.now()).map((e) => e.id);
  const came = await db.execute(sql`
    update ${registrations} r
    set checked_in_at = e.starts_at - interval '25 minutes'
          + (((abs(hashtext(r.id || 'when')) % 1000) + (abs(hashtext(r.id || 'late')) % 1000)) / 1000.0) * interval '40 minutes'
          + case when abs(hashtext(r.id || 'tail')) % 10 = 0 then interval '45 minutes' else interval '0 minutes' end,
        checkin_gate = case when abs(hashtext(r.id)) % 2 = 1 then 'Gate A' else 'Gate B' end,
        checked_in_by = case when abs(hashtext(r.id)) % 2 = 1 then ${tunde} else ${chloe} end
    from ${events} e, ${ticketTypes} t
    where e.id = r.event_id and t.id = r.ticket_type_id and r.status = 'registered'
      and r.event_id in (${sql.join(past.map((id) => sql`${id}`), sql`, `)})
      and (abs(hashtext(r.id || 'came')) % 1000) < 1000 * ${SHOW_UP}
  `);
  const total = came.rowCount ?? 0;
```

Ivy is never told these numbers. The test of the engine is that it **finds them again** from the check-ins: Channel truth on the demo data reports the page at 86%, Luma 73%, Meetup 63% and Eventbrite 58%. That is the order of the chances above, with paid tickets and early sign-ups mixed in.

Arrival times now cluster around 15 minutes after the start (the sum of two random numbers makes a hump), with one in ten another 45 minutes late, instead of a flat trickle.

Update the comment at the top of the seed (`Events:` and `Check-in:`) to describe this, then reload:

```bash
npm run db:seed --workspace backend
```

Expected: `… with 12 events, 1786 guests, about 900 checked in`.

---

## Part F: what the organiser sees

### F1. "Ivy's read on this event": `components/app/ivy-insights.tsx`

A **server component** (no `"use client"`): the numbers arrive with the page, with no loading spinner and no API call from the browser. The only interactive parts are native `<details>` elements, which open without JavaScript, and the shared `Tooltip` (guide 11) for the chart.

**Layout** (on a wide screen; everything stacks on a phone):

```
✦ Ivy's read on this event
Worked out from your own past events, not guessed. Open "Based on…" under any number to check it.
[⚑ Independence Day is a public holiday] [☂ Rainy season in Lagos] …   ← local notes, as pills
┌ True headcount (dark) ┐ ┌ Pace check ─────────┐ ┌ Door plan ───────────┐
│ 301–325               │ │ [Ahead] 412, 16 days│ │ 08:58–09:38          │
│ Plan food for 325 …   │ │ Product Breakfast … │ │ ▂▆██▅▃▁ (arrivals)   │
│ Based on … ▾          │ │ Full · page 7.1% …  │ │ Put 2 people …       │
└───────────────────────┘ └─────────────────────┘ └──────────────────────┘
┌ Guest radar (wider) ─────────────────────────┐ ┌ Ticket coach ─────────┐
│ [85 Regulars…] [0 Gone quiet]                │ │ ⚡ Early bird sold…   │
│ [3 Came to one like this] [7 May not come]   │ │ Paystack's fee …      │
└──────────────────────────────────────────────┘ │ ☆ payday …            │
                                                  └───────────────────────┘
```

Design choices, and why:

- **The headline card is dark** (`bg-forest-900`), like the dashboard's main card, because True headcount is the number organisers act on (it saves money on food). Its "Plan for" line is a **gold pill**, the app's colour for "do this".
- **The other cards are white** with the standard `rounded-[28px] ring-1 ring-forest-900/10`, the same as every card on the event page, so Ivy looks part of the page, not bolted on.
- **The Ivy mark** is the gold sparkles icon (`fa-solid fa-sparkles text-gold-500`), the same as the header's "Ask Ivy" button and the Analytics page's "Ivy noticed".
- **Pace check's verdict** is a pill: red tint for Behind (the app's error colours `#FDECEC` / `#B42318`), pale green for On track, solid green for Ahead.
- **Receipts** are a `<details>` at the bottom of every card, with a receipt icon and a chevron that turns when it opens. The list shows each event's date and "came of guests" (or "then · final" for Pace check).
- **"Not enough history" is a card too**, never hidden. It shows "After 1 more event, Ivy can forecast how many people will actually come" plus the reason. An empty space would make organisers think Ivy is broken. Telling them what unlocks it makes them want it.

**The arrivals chart** (Door plan) follows the chart rules used across the app:

- one series, so one colour (`brand-500`) and **no legend**;
- bars are `button`s with `data-tip` (`"09:10 · 46 arrivals · 2 people on the door"`): hovering or focusing (keyboard) shows the shared tooltip;
- 4 px rounded tops anchored to the baseline (`rounded-t-[4px]`), 2 px gaps between bars;
- the first and last times are labelled under the axis;
- `role="img"` with a sentence for screen readers;
- **"Arrivals as a table"** (`<details>`) gives the same numbers as text, for anyone who can't read the chart.

**Guest radar's names** link to `/contacts?q=<email>`, which opens Contacts already searched (F3).

```tsx
// frontend/src/components/app/ivy-insights.tsx
/**
 * "Ivy's read" on the event page: the insight engine's numbers for this event
 * (backend/src/insights, guide 23). Server-rendered from GET /events/{id}/insights'
 * service; no AI is involved, so it costs nothing and is always on.
 *
 * Every card shows where its numbers come from ("Based on your last 6 events")
 * in a <details> the organiser can open. When the history is too thin, the
 * card says how many more events it needs instead of guessing.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { GUEST_SOURCES } from "@iventis/backend/schemas/guest";
import type { EventInsightsDto } from "@iventis/backend/schemas/insights";
import { money } from "@/lib/event-format";
import { platformMark } from "@/lib/platforms";
import { Tooltip } from "@/components/ui/Tooltip";

type Props = { insights: EventInsightsDto; eventId: string; currency: string; timezone: string };
type Basis = { events: { id: string; title: string; startsAt: string; guests?: number; came?: number; atThisPoint?: number; final?: number }[]; guests?: number };

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** "Your page", "Eventbrite", "Added by you"… for a channel id. */
export function channelName(id: string): string {
  return (GUEST_SOURCES as Record<string, string>)[id] ?? platformMark(id).name;
}

/** The same name for the middle of a sentence ("from your page", "from Eventbrite"). */
export function channelPhrase(id: string): string {
  const inSentence: Record<string, string> = { page: "your page", manual: "people you added", import: "your imports", own_form: "your own form" };
  return inSentence[id] ?? channelName(id);
}

function Card({ title, icon, children, dark = false }: { title: string; icon: string; children: ReactNode; dark?: boolean }) {
  return (
    <article className={`flex flex-col rounded-[28px] p-6 sm:p-7 ${dark ? "bg-forest-900 text-white" : "bg-white ring-1 ring-forest-900/10"}`}>
      <h3 className={`flex items-center gap-2 text-sm font-semibold ${dark ? "text-white/70" : "text-ink-500"}`}>
        <i className={`fa-regular ${icon} ${dark ? "text-gold-400" : "text-brand-600"}`} />
        {title}
      </h3>
      {children}
    </article>
  );
}

/** The card's text when there isn't enough history yet, or the insight doesn't apply. */
function Waiting({ state, what }: { state: { status: string; have?: number; need?: number; reason: string }; what: string }) {
  const more = state.status === "not_enough" && state.need !== undefined && state.have !== undefined ? state.need - state.have : 0;
  return (
    <div className="mt-4 flex-1 rounded-2xl bg-paper p-4 text-sm text-ink-500">
      {state.status === "not_enough" ? (
        <>
          <p className="font-semibold text-forest-900">
            After {plural(more, "more event")}, Ivy can {what}.
          </p>
          <p className="mt-1">
            {state.reason}
          </p>
        </>
      ) : (
        <p>
          {state.reason}
        </p>
      )}
    </div>
  );
}

/** "Based on your last 6 events (1,218 guests)", opening to the list. */
function Receipts({ basis, dark = false, label }: { basis: Basis; dark?: boolean; label?: string }) {
  const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return (
    <details className={`group mt-5 border-t pt-3 text-xs ${dark ? "border-white/10 text-white/60" : "border-forest-900/10 text-ink-500"}`}>
      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-semibold">
        <i className="fa-regular fa-receipt" />
        {label ?? `Based on your last ${plural(basis.events.length, "event")}${basis.guests ? ` (${plural(basis.guests, "guest")})` : ""}`}
        <i className="fa-regular fa-chevron-down ml-auto text-[10px] transition group-open:rotate-180" />
      </summary>
      <ul className="mt-3 space-y-1.5">
        {basis.events.map((e) => (
          <li key={e.id} className="flex justify-between gap-3">
            <span className="min-w-0 truncate">
              {e.title} · {date.format(new Date(e.startsAt))}
            </span>
            <span className={`shrink-0 font-semibold ${dark ? "text-white" : "text-forest-900"}`}>
              {e.atThisPoint !== undefined ? `${e.atThisPoint} then · ${e.final} final` : `${e.came} of ${e.guests} came`}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Headcount({ h }: { h: EventInsightsDto["headcount"] }) {
  if (h.status !== "ready") return <Card title="True headcount" icon="fa-people-group"><Waiting state={h} what="forecast how many people will actually come" /></Card>;
  const missed = h.lastEvent ? Math.round(100 - h.lastEvent.showRate) : null;
  return (
    <Card title="True headcount" icon="fa-people-group" dark>
      <p className="mt-4 font-display text-5xl font-bold">
        {h.low === h.high ? h.expected : `${h.low}–${h.high}`}
      </p>
      <p className="mt-1 text-sm text-white/70">
        of your {plural(h.registered, "sign-up")} will likely walk in (about {h.expected}).
      </p>
      <p className="mt-4 inline-flex w-fit items-center gap-2 rounded-full bg-gold-400 px-3 py-1.5 text-sm font-bold text-forest-950">
        <i className="fa-regular fa-utensils" />
        Plan food and seats for {h.planFor}, not {h.registered}
      </p>
      {h.lastEvent && missed !== null && (
        <p className="mt-4 text-sm text-white/70">
          At {h.lastEvent.title}, {missed}% of sign-ups didn&apos;t come.
        </p>
      )}
      {h.segments.length > 1 && (
        <ul className="mt-3 space-y-1 text-xs text-white/60">
          {h.segments.map((s) => (
            <li key={s.segment} className="flex justify-between gap-3">
              <span>{s.label}</span>
              <span className="shrink-0 font-semibold text-white">
                {s.guests} · {Math.round(s.showRate)}% come
              </span>
            </li>
          ))}
        </ul>
      )}
      <Receipts basis={h.basis} dark />
    </Card>
  );
}

const VERDICT = {
  behind: { label: "Behind", className: "bg-[#FDECEC] text-[#B42318]" },
  on_track: { label: "On track", className: "bg-brand-50 text-brand-700" },
  ahead: { label: "Ahead", className: "bg-brand-500 text-white" },
} as const;

const DIFFERENCE = { price: "entry price", day: "day", time: "start time" } as const;

function Pace({ p }: { p: EventInsightsDto["pace"] }) {
  if (p.status === "too_early") return <Card title="Pace check" icon="fa-gauge-high"><Waiting state={{ status: "too_early", reason: p.reason }} what="" /></Card>;
  if (p.status !== "ready") return <Card title="Pace check" icon="fa-gauge-high"><Waiting state={p} what="compare your sign-ups with past events" /></Card>;
  const v = VERDICT[p.verdict];
  const full = p.capacity !== null && p.projected >= p.capacity;
  const sign = p.compared.changePct > 0 ? "+" : "";
  return (
    <Card title="Pace check" icon="fa-gauge-high">
      <div className="mt-4 flex items-center gap-3">
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${v.className}`}>{v.label}</span>
        <span className="text-sm text-ink-500">
          {plural(p.signups, "sign-up")}, {plural(p.daysLeft, "day")} to go
        </span>
      </div>
      <p className="mt-4 text-sm text-forest-900">
        {p.compared.title} had <b>{p.compared.atThisPoint}</b> at this point ({sign}
        {Math.round(p.compared.changePct)}%) and finished on <b>{p.compared.final}</b>.
      </p>
      <p className="mt-3 font-display text-3xl font-bold text-forest-900">
        {full ? "Full" : p.projectedLow === p.projectedHigh ? `≈ ${p.projected}` : `${p.projectedLow}–${p.projectedHigh}`}
      </p>
      <p className="text-sm text-ink-500">
        {full ? `at this pace all ${p.capacity} places go` : `sign-ups by the day, at this pace${p.capacity ? ` (of ${p.capacity} places)` : ""}`}
      </p>
      {p.page && (
        <p className="mt-4 rounded-2xl bg-paper px-4 py-3 text-sm text-ink-700">
          Your page: {p.page.visits.toLocaleString("en-US")} visits, <b className="text-forest-900">{p.page.rate}%</b> signed up
          {p.page.comparedRate !== null && <> (last time {p.page.comparedRate}%)</>}.
        </p>
      )}
      {p.differences.length > 0 && (
        <p className="mt-3 text-xs text-ink-500">
          Different from {p.compared.title}:{" "}
          {p.differences.map((d) => `${DIFFERENCE[d.what]} ${d.now} (was ${d.then})`).join(", ")}.
        </p>
      )}
      <Receipts basis={p.basis} label={`Compared with ${plural(p.basis.events.length, "past event")} at ${plural(p.daysLeft, "day")} out`} />
    </Card>
  );
}

function Door({ d }: { d: EventInsightsDto["door"] }) {
  if (d.status !== "ready") return <Card title="Door plan" icon="fa-door-open"><Waiting state={d} what="plan your door from past arrival times" /></Card>;
  const most = Math.max(1, ...d.slots.map((s) => s.arrivals));
  const late = d.medianLateMinutes;
  return (
    <Card title="Door plan" icon="fa-door-open">
      <p className="mt-4 font-display text-3xl font-bold text-forest-900">
        {d.rush.from}–{d.rush.to}
      </p>
      <p className="text-sm text-ink-500">
        {d.rush.share}% of guests arrive in this stretch
      </p>
      {/* Expected arrivals per 10 minutes: one series, so no legend; the table below is its text view. */}
      <div className="mt-4 flex h-24 items-end gap-[2px]" role="img" aria-label={`Expected arrivals every 10 minutes, busiest between ${d.rush.from} and ${d.rush.to}`}>
        {d.slots.map((s) => (
          <button key={s.minutes} type="button" data-tip={`${s.at} · ${plural(s.arrivals, "arrival")} · ${plural(s.staff, "person", "people")} on the door`} className="group flex h-full flex-1 items-end">
            <span className="w-full rounded-t-[4px] bg-brand-500 transition group-hover:bg-brand-700" style={{ height: `${Math.max(2, (s.arrivals / most) * 100)}%` }} />
          </button>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-ink-500">
        <span>{d.slots[0]?.at}</span>
        <span>{d.slots.at(-1)?.at}</span>
      </div>
      <p className="mt-4 text-sm text-forest-900">
        {d.peakStaff > 1 ? (
          <>
            Put <b>{d.peakStaff} people</b> on the door{d.oneEnoughFrom ? <> until {d.oneEnoughFrom}, then 1 is enough</> : null}.
          </>
        ) : (
          <>One person can run the door for about {d.expectedArrivals} arrivals.</>
        )}
      </p>
      {d.startFirstTalkAt && (
        <p className="mt-2 text-sm text-forest-900">
          Guests are usually {late} minutes late: start the first talk at <b>{d.startFirstTalkAt}</b>.
        </p>
      )}
      <p className="mt-2 text-xs text-ink-500">
        {d.assumed ? "Assumes one person checks in 4 guests a minute (no door record yet)." : `Your door has checked in up to ${d.perMinute} guests a minute per person.`}
      </p>
      <details className="group mt-3 text-xs text-ink-500">
        <summary className="cursor-pointer list-none font-semibold">
          <i className="fa-regular fa-table mr-1.5" />
          Arrivals as a table
        </summary>
        <table className="mt-2 w-full text-left">
          <thead>
            <tr className="text-ink-500">
              <th className="py-1 font-medium">From</th>
              <th className="py-1 font-medium">Arrivals</th>
              <th className="py-1 font-medium">On the door</th>
            </tr>
          </thead>
          <tbody>
            {d.slots.map((s) => (
              <tr key={s.minutes} className="text-forest-900">
                <td className="py-0.5">{s.at}</td>
                <td className="py-0.5">{s.arrivals}</td>
                <td className="py-0.5">{s.staff}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <Receipts basis={{ ...d.basis, guests: d.basis.arrivals }} label={`Based on ${plural(d.basis.arrivals, "check-in")} at your last ${plural(d.basis.events.length, "event")}`} />
    </Card>
  );
}

type Group = { count: number; people: { contactId: string; name: string; email: string; came: number; signedUp: number }[] };

function RadarGroup({ title, hint, group }: { title: string; hint: string; group: Group }) {
  return (
    <details className="group rounded-2xl bg-paper p-4">
      <summary className="flex cursor-pointer list-none items-start gap-3">
        <span className="font-display text-2xl font-bold text-forest-900">{group.count}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-forest-900">{title}</span>
          <span className="block text-xs text-ink-500">{hint}</span>
        </span>
        {group.count > 0 && <i className="fa-regular fa-chevron-down mt-1 text-[10px] text-ink-500 transition group-open:rotate-180" />}
      </summary>
      {group.count > 0 && (
        <ul className="mt-3 space-y-1.5 text-xs">
          {group.people.map((p) => (
            <li key={p.contactId} className="flex justify-between gap-3">
              <Link href={`/contacts?q=${encodeURIComponent(p.email)}`} className="min-w-0 truncate font-medium text-forest-900 hover:text-brand-600">
                {p.name}
              </Link>
              <span className="shrink-0 text-ink-500">
                came {p.came} of {p.signedUp}
              </span>
            </li>
          ))}
          {group.count > group.people.length && <li className="text-ink-500">and {group.count - group.people.length} more</li>}
        </ul>
      )}
    </details>
  );
}

function Radar({ r }: { r: EventInsightsDto["radar"] }) {
  if (r === null) return null;
  if (r.status !== "ready") return <Card title="Guest radar" icon="fa-radar"><Waiting state={r} what="find your regulars to invite" /></Card>;
  return (
    <Card title="Guest radar" icon="fa-radar">
      <p className="mt-1 text-xs text-ink-500">From your contacts, across your last {plural(r.events, "event")} with check-ins.</p>
      <div className="mt-4 grid items-start gap-3 sm:grid-cols-2">
        <RadarGroup title="Regulars not signed up yet" hint="Came to 2 or more of your events" group={r.regulars} />
        {r.quiet && <RadarGroup title="Regulars gone quiet" hint="Missed your last 3 events" group={r.quiet} />}
        {r.similar && <RadarGroup title="Came to one like this" hint="One event of the same kind" group={r.similar} />}
        <RadarGroup title="May not come" hint="Signed up before and never came: send a “still coming?” note" group={r.doubtful} />
      </div>
    </Card>
  );
}

function Tickets({ t, currency }: { t: EventInsightsDto["tickets"]; currency: string }) {
  const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" });
  // Ivy only tells the organiser to push sales on payday when their own sales rise then (or when there's no record yet).
  const payday = !t.payday ? "unknown" : t.payday.lift >= 1.2 ? "lifts" : "flat";
  const empty = t.findings.length === 0 && t.fees.length === 0 && !t.payday && !t.nextPayday;
  return (
    <Card title="Ticket coach" icon="fa-ticket">
      {empty && <p className="mt-4 text-sm text-ink-500">Nothing to flag on your ticket sales yet.</p>}
      {t.findings.length > 0 && (
        <ul className="mt-4 space-y-3">
          {t.findings.map((f) => (
            <li key={`${f.eventId}-${f.tier}`} className="flex gap-3 text-sm">
              <i className={`fa-regular mt-0.5 ${f.kind === "sold_fast" ? "fa-bolt text-gold-500" : "fa-hourglass-half text-ink-500"}`} />
              <span className="text-forest-900">
                {f.kind === "sold_fast" ? (
                  <>
                    <b>{f.tier}</b> ({money(f.priceMinor, f.currency)}) {f.thisEvent ? "here" : `at ${f.eventTitle}`} sold all {f.capacity} places in {plural(f.hours ?? 0, "hour")}. Demand was there for a higher price or more places.
                  </>
                ) : (
                  <>
                    <b>{f.tier}</b> ({money(f.priceMinor, f.currency)}) at {f.eventTitle} sold {f.sold} of {f.capacity}. Too dear, or one tier too many.
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {t.fees.length > 0 && (
        <div className="mt-5">
          <p className="text-xs font-semibold text-ink-500">Paystack&apos;s fee on this event&apos;s tickets</p>
          <ul className="mt-2 space-y-1.5 text-sm">
            {t.fees.map((f) => (
              <li key={f.tier} className="flex justify-between gap-3">
                <span className="text-forest-900">{f.tier} · {money(f.priceMinor, currency)}</span>
                <span className="shrink-0 text-ink-500">
                  {f.whoPays === "guest" ? `guest pays ${money(f.guestPaysMinor, currency)}` : `you get ${money(f.organiserGetsMinor, currency)}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(t.payday || t.nextPayday) && (
        <p className="mt-5 rounded-2xl bg-gold-100 px-4 py-3 text-sm text-forest-900">
          <i className="fa-regular fa-calendar-star mr-1.5 text-gold-500" />
          {payday === "lifts" && `${t.payday!.share}% of your paid tickets sold between the 25th and the 3rd, ${t.payday!.lift}× an even spread. `}
          {payday === "flat" && `Payday makes little difference to your sales: ${t.payday!.share}% of paid tickets sold between the 25th and the 3rd (${t.payday!.lift}× an even spread).`}
          {payday === "unknown" && "Salaries in Nigeria usually land around the 25th. "}
          {payday !== "flat" && t.nextPayday && <>Push sales from {date.format(new Date(`${t.nextPayday}T12:00:00Z`))}.</>}
        </p>
      )}
    </Card>
  );
}

const NOTE_ICON: Record<string, string> = {
  holiday: "fa-flag",
  long_weekend: "fa-suitcase-rolling",
  rainy_season: "fa-cloud-showers-heavy",
  payday: "fa-money-bill-wave",
  december: "fa-sparkles",
  friday_traffic: "fa-car",
};

export function IvyInsights({ insights: i, currency }: Props) {
  return (
    <section id="ivy" className="mt-6 scroll-mt-40">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold text-forest-900">
            <i className="fa-solid fa-sparkles text-gold-500" />
            Ivy&apos;s read on this event
          </h2>
          <p className="text-sm text-ink-500">
            Worked out from your own past events, not guessed. Open “Based on…” under any number to check it.
          </p>
        </div>
      </div>
      {i.notes.length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2">
          {i.notes.map((n) => (
            <li key={n.kind} data-tip={n.detail} tabIndex={0} className="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-2 text-xs font-semibold text-forest-900 ring-1 ring-forest-900/10">
              <i className={`fa-regular ${NOTE_ICON[n.kind] ?? "fa-circle-info"} text-gold-500`} />
              {n.title}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 grid gap-6 lg:grid-cols-3">
        <Headcount h={i.headcount} />
        <Pace p={i.pace} />
        <Door d={i.door} />
      </div>
      <div className={`mt-6 grid gap-6 ${i.radar ? "lg:grid-cols-[1.4fr_1fr]" : ""}`}>
        <Radar r={i.radar} />
        <Tickets t={i.tickets} currency={currency} />
      </div>
      <Tooltip />
    </section>
  );
}
```

### F2. On the event page

In `frontend/src/app/(app)/events/[id]/page.tsx`:

1. Import the service, its type and the component:

```tsx
import { eventInsights } from "@iventis/backend/services/insights";
import type { EventInsightsDto } from "@iventis/backend/schemas/insights";
import { IvyInsights } from "@/components/app/ivy-insights";
```

2. Load the insights with everything else, but only for events still to come. A past event gets the 60-second debrief in a later Ivy guide, not a forecast:

```tsx
// frontend/src/app/(app)/events/[id]/page.tsx (part)
  const [workspace, guests, bySource, online, listings, booked, own, insights] = await Promise.all([
    getWorkspace(ctx.workspace.id),
    listGuests(ctx, event.id, { limit: 25, status: "registered" }),
    guestsBySource(ctx, event.id),
    eventPayments(ctx, event.id),
    eventListings(ctx, event.id),
    eventPlatformAttendees(ctx, event.id),
    listOwnSources(ctx, event.id),
    // Ivy's numbers (guide 23): for events still to come; the debrief covers past ones.
    event.phase === "past" || event.phase === "archived" ? null : eventInsights(ctx, event.id),
  ]);
```

3. Pass `insights={insights}` to `Detail`, add `insights: EventInsightsDto | null;` to `DetailProps`, and take `insights` in `Detail`'s parameters.

4. In the section tabs, after "Overview":

```tsx
// frontend/src/app/(app)/events/[id]/page.tsx (part)
          {insights && (
            <a href="#ivy" className="shrink-0 rounded-full px-4 py-2 text-ink-500 hover:text-forest-900">
              <i className="fa-solid fa-sparkles mr-1.5 text-gold-500" />
              Ivy
            </a>
          )}
```

5. Right after the four numbers at the top (`{/* ============ KPIs ============ */}`'s grid), before the listings grid:

```tsx
// frontend/src/app/(app)/events/[id]/page.tsx (part)
        {insights && <IvyInsights insights={insights} eventId={e.id} currency={e.currency} timezone={e.timezone} />}
```

### F3. Contacts opens already searched: `?q=`

`frontend/src/app/(app)/contacts/page.tsx` reads `?q=` and loads the first page with that search:

```tsx
// frontend/src/app/(app)/contacts/page.tsx (part)
type Search = { searchParams: Promise<{ q?: string | string[] }> };

/** ?q= opens the list already searched (Ivy's Guest radar links to people this way). */
export default function ContactsPage({ searchParams }: Search) {
  return (
    <Suspense fallback={<Loading />}>
      <LiveContacts searchParams={searchParams} />
    </Suspense>
  );
}

/** Loads the numbers, the first page and the events for the filter (request time). */
async function LiveContacts({ searchParams }: Search) {
  const [ctx, params] = await Promise.all([requireWorkspace(), searchParams]);
  const q = (typeof params.q === "string" ? params.q : "").trim().slice(0, 100);
  const roles = ctx.workspace.roles;
  if (!roleCan(roles, { contact: ["read"] })) return <NoAccess />;
  const [overview, initial, board] = await Promise.all([
    contactsOverview(ctx),
    listContacts(ctx, { segment: "all", sort: "events", page: 1, limit: 25, ...(q ? { q } : {}) }),
    eventBoard(ctx),
  ]);
  return (
    <ContactsBoard
      overview={overview}
      initial={initial}
      initialQuery={q}
      events={board.events.filter((e) => e.phase !== "draft").map(({ id, title }) => ({ id, title }))}
      can={{ write: roleCan(roles, { contact: ["write"] }), export: roleCan(roles, { contact: ["export"] }) }}
    />
  );
}
```

In `frontend/src/components/app/contacts.tsx`, add `initialQuery?: string;` to `Props`, take `initialQuery = ""` in `ContactsBoard`'s parameters, and start the filters with it: `useState<Filters>({ q: initialQuery, source: "", … })`. The search box already shows `filters.q`.

### F4. "Ivy noticed" on Analytics: `components/app/ivy-noticed.tsx`

The Analytics page's right column had three made-up cards from the design ("Meetup guests show up less…"). They are replaced by Channel truth for the workspace:

- a card for the **leaky** channel;
- a card for the **best** channel;
- a gold card listing every channel ("Your page 483 of 559 · 86.4%"), with "(few)" after small ones, the receipts line, and a link to Events.

`channelPhrase` gives the name for the middle of a sentence ("from **your page**", not "from Your page").

```tsx
// frontend/src/components/app/ivy-noticed.tsx
/**
 * "Ivy noticed" on the Analytics page: Channel truth for the whole workspace
 * (backend/src/insights/channels.ts, guide 23). Which channels bring people
 * who come, from the organiser's own check-ins. Server component; no AI.
 */
import Link from "next/link";
import { workspaceInsights } from "@iventis/backend/services/insights";
import { requireWorkspace } from "@/lib/workspace";
import { channelName, channelPhrase } from "./ivy-insights";

const CARD = "rounded-[24px] bg-white p-5 ring-1 ring-forest-900/10";

export async function IvyNoticed() {
  const ctx = await requireWorkspace();
  const { channels: c } = await workspaceInsights(ctx);
  if (c.status !== "ready") {
    return (
      <div className={CARD}>
        <p className="font-semibold text-forest-900">Nothing to report yet</p>
        <p className="mt-1 text-sm text-ink-500">
          Once your in-person events have about {c.need} guests checked in at the door (now {c.have}), Ivy shows which channels bring people who actually come.
        </p>
      </div>
    );
  }
  const best = c.channels.find((x) => x.channel === c.best);
  return (
    <>
      {c.leaky && (
        <div className={CARD}>
          <p className="font-semibold text-forest-900">{channelName(c.leaky.channel)} guests show up less</p>
          <p className="mt-1 text-sm text-ink-500">
            {channelName(c.leaky.channel)} brought {c.leaky.signupShare}% of your sign-ups but only {c.leaky.cameShare}% of the people who came.
          </p>
        </div>
      )}
      {best && (
        <div className={CARD}>
          <p className="font-semibold text-forest-900">{channelName(best.channel)} brings people who come</p>
          <p className="mt-1 text-sm text-ink-500">
            {best.showRate}% of sign-ups from {channelPhrase(best.channel)} came, against {c.overallShowRate}% overall.
          </p>
        </div>
      )}
      <div className="rounded-[24px] bg-gold-100 p-5 ring-1 ring-gold-300">
        <p className="font-semibold text-forest-900">Who came, by channel</p>
        <ul className="mt-3 space-y-2 text-sm">
          {c.channels.map((x) => (
            <li key={x.channel} className="flex justify-between gap-3 text-ink-700">
              <span>
                {channelName(x.channel)}
                {x.small && <span className="text-ink-500"> (few)</span>}
              </span>
              <span className="shrink-0">
                <b className="text-forest-900">{x.came}</b> of {x.signups} · {x.showRate}%
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-ink-500">
          Your last {c.basis.events.length} in-person events, {c.basis.guests.toLocaleString("en-US")} guests.
        </p>
        <Link href="/events" className="mt-3 inline-block rounded-full bg-forest-900 px-4 py-2 text-xs font-semibold text-white hover:bg-forest-800">
          See each event&apos;s forecast
        </Link>
      </div>
    </>
  );
}
```

In `frontend/src/app/(app)/analytics/page.tsx`:
1. Import `Suspense` and `IvyNoticed`, and remove the `Link` import (no longer used).
2. Replace everything between the "Ivy noticed" `</h2>` and the end of its `<section>` with:

```tsx
            <Suspense fallback={<div aria-hidden="true" className="h-40 animate-pulse rounded-[24px] bg-forest-950/5" />}>
              <IvyNoticed />
            </Suspense>
```

The rest of the Analytics page is still the design's sample numbers. It becomes real in Phase 3.

---

## Part G: run it

```bash
cd frontend
npx tsc --noEmit && npx eslint src
npx next build
npx next start -p 3000
```

Log in as `amara@demo.iventis.test` (password `iventis-demo-2026`).

**Lagos Product Summit 2026** (Events → the summit). Expect, on the demo data (your exact numbers move by a few each day, because "today" moves):

- True headcount about **301–325** of 412, plan for about 325; "At Lagos Tech Mixer, 32% of sign-ups didn't come"; two groups (12 free invite-only tickets, 400 paid);
- Pace check **Ahead**, compared with Product Breakfast (the only past conference), **Full**;
- Door plan: rush about **08:58–09:38**, 2 people on the door, start the first talk about 09:20;
- Guest radar: about 85 regulars, a handful who may not come;
- Ticket coach: the breakfast's Early bird "sold all 60 places in 30 hours", its VIP "sold 6 of 40", Paystack's fee for each tier, and payday measured from the organiser's own sales.

**Design Meetup #14**: compared with **Design Meetup #13** (same series). One person can run its door.

**UX Workshop** (online): True headcount and Door plan say "Online events have no door to count people at."

**Analytics**: "Eventbrite guests show up less" and "Your page brings people who come".

Log in as `tunde@demo.iventis.test` (door staff): the same event shows every card except Guest radar.

---

## Troubleshooting

| What you see | Why | Fix |
|---|---|---|
| Every card says "After 3 more events…" | No past event has a door record: the history has no check-ins, or all events are online | Seed again (`npm run db:seed --workspace backend`), or check in some guests at past events |
| Pace check is `too_early` | The event is further out than your past events had sign-ups | Normal for an event months away |
| Pace check compares with an unrelated event | Titles don't share a series name, and categories differ | Give the events the same category, or the same title stem ("Design Meetup #…") |
| Door plan "Assumes 4 a minute" | Check-ins in the history have no `checkedInBy` (imported, or scanned before guide 10) | Nothing to fix; it fills in once the scanner is used |
| Guest radar missing for a user | Their role can't read contacts (door staff) | By design |
| Numbers differ from this guide by a few | The demo dates are relative to today, and times are random within the rules | Expected |
| `Calling client.query() when the client is already executing a query is deprecated` in the console | A warning from `pg` that the whole app shows (Promise.all over one pool), not an error | Ignore; it goes away with pg 9's fix |

## Checklist

- [ ] `backend/src/insights/` has history, headcount, pace, channels, door, radar, tickets, calendar, index
- [ ] `schemas/insights.ts`, `services/insights.ts`, `api/endpoints/insights.ts`, both registered
- [ ] Routes `events/[id]/insights` and `insights`
- [ ] `tests/insights.test.ts`: 18 passed (17, plus the Eid test added 2026-12-26); whole backend suite passes; `tsc` clean
- [ ] Seed: 12 events, past events with check-ins by source and price
- [ ] Event page: "Ivy" tab and section; Contacts `?q=`; Analytics "Ivy noticed" real
- [ ] Frontend `tsc`, `eslint`, `next build` clean
- [ ] Looked at the summit, Design Meetup #14, the online workshop and Analytics in the browser
