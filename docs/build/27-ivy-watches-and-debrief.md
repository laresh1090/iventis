# 27. Ivy watches and the 60-second debrief

**Goal:** Ivy speaks up without being asked, before and after every event.

1. **Ivy watches.** Once a day Ivy looks at every upcoming event and keeps only what needs the organiser. The dashboard gets a section under the numbers:

   > **Ivy noticed 1 thing**
   > Looked at your 4 upcoming events at 15:23. Worked out from your own events, no AI.
   >
   > **Many visits, few sign-ups for Lagos Product Summit 2026**
   > The page had 2,648 visits and 188 sign-ups (7.1% of visits); "Product Breakfast: Pricing in Naira" turned 15.5% of visits into sign-ups. Look at the summary, the price and the picture people see first.
   > **[Edit the page →]**

   Each nudge has **one action**: a page to open, or "Tag 58 people to invite", which changes nothing until the organiser confirms. **×** hides a nudge until what it's about clears up. An event's own page shows its nudges under **Ivy noticed**.

2. **The 60-second debrief.** Once an event is over, its page shows what happened, read in a minute: came against the forecast Ivy would have made at the start, when people arrived (a bar per 15 minutes and the busiest 10 minutes at the door), where they came from, the one before, the money, and two buttons: **Tag 204 who came** and **Tag 96 who didn't come**, ready for a thank-you and a "we missed you" (emails are Phase 3). Under it, **Three changes for next time**, written by AI from those numbers.

**Why it's Ivy and not a chat (D-66, D-79):** a chat only answers when asked. Ivy looks every day and is quiet unless a rule with a threshold says something matters. Every nudge and every debrief number is worked out by **our code** from the organiser's own records, and the nudge's words are written by our code too: free, instant, and never a number nobody worked out. AI is used in one place only: the debrief's three changes, behind the number guard (guide 24).

**The nine nudges and their thresholds** (all in `backend/src/insights/watch.ts`):

| Kind | Speaks up when | Score | The one action |
|---|---|---|---|
| `refund_by_hand` | an order is `refund_failed` (paid, no place left, Paystack refused the refund), last 60 days | 95 | See the payments (`#tickets`) |
| `not_published` | a draft starts within 10 days | 90 − 3 × days | Finish and publish (builder `#s-publish`) |
| `pace_behind` | Pace check says behind by 15% or more, and the event is at most 28 days away | 60 + how far behind (max +30), +10 in the last week | Tag the regulars who haven't signed up "Invite: …" (or open Pace check) |
| `doors_soon` | in the last 3 days, True headcount's "plan for" is under 85% of those holding a place | 75 | Open the Door plan |
| `tickets_low` | a visible ticket type is 90% sold, or sold out with 3+ days to go | 60–69, sold out 70 | Edit tickets (builder `#s-tickets`) |
| `debrief_ready` | an event ended in the last 7 days with 5+ sign-ups or anyone checked in | 65 | Read the debrief (`#debrief`) |
| `listing_drift` | the nightly check (guide 22) found a major change on a platform where the workspace has upcoming events listed | 58 | Open Sync |
| `page_leaky` | 100+ page visits and a sign-up rate under 60% of the compared event's (or under 2% with nothing to compare) | 55 | Edit the page (builder `#s-basics`) |
| `doubtful` | 10+ people registered who signed up before and never came, in the last week | 52 | Tag them "Still coming: …" |

**How it fits together:**

```
npm run ivy:watch  (daily; locally in the nightly task after the form checks)      GET /ivy/nudges (dashboard, event page)
        │                                                                              │ last look over an hour old? look first
        ▼                                                                              ▼
services/ivy-watch.ts  watchAll() ──► watchWorkspace(ws)  ◄──────────────────────── listNudges(ctx)
                                         findNudges(): loadHistory + insightsForEvent per upcoming event
                                            insights/watch.ts: eventNudges, draftNudge, debriefNudge, refundNudge, driftNudge
                                         upsert ivy_nudges by (workspace, key) · resolve keys not found · ivy_watch.looked_at
                       then for events ended in the last week: debriefWords() (AI, kept in ivy_debrief)

event page (past)  <IvyDebrief>  components/app/ivy-debrief.tsx
        services/ivy-debrief.ts  eventDebrief() = insights/debrief.ts debriefOf() + money from orders
        <DebriefChanges> (Suspense) → debriefWords(): kept words, or runTask("debrief_changes", …, check: 3 items + number guard)
        "Tag who came / didn't come" → POST /ivy/act { group: came | no_show }
```

**Time:** one day.

**Before you start:** guides 23 (insight engine), 24 (waterfall), 25 (Ask Ivy, for `POST /ivy/act`) and 22 (nightly checks) are done.

**Decisions:** D-79 (new).

**Not in this guide (and why):**

- **An email of the day's nudges.** Emails are Phase 3 (each organiser's own Brevo). Until then the dashboard is where Ivy speaks; the look runs daily either way, so nothing is lost.
- **Email opens and clicks in the debrief.** Recorded from Phase 3.
- **Money taken on other platforms.** The debrief counts payments on the organiser's own event page (the `orders` table). What a platform charged is in its attendee export (guide 17) and is not added up yet.

---

## Part A: the tables

Three new tables. Create `backend/src/db/schema/ivy.ts`:

```ts
// backend/src/db/schema/ivy.ts
/**
 * Ivy watches and the 60-second debrief (guide 27, D-79).
 *
 *   ivy_nudges    what Ivy's daily look found worth saying, one row per thing
 *                 (key = kind plus what it is about, e.g. "pace:evt_…" or
 *                 "tier:tkt_…"). A look that finds it again updates the row
 *                 (new numbers, last_seen_at); a look that no longer finds it
 *                 marks it resolved. Dismissed by the organiser = hidden until
 *                 it resolves and comes back.
 *   ivy_watch     when each workspace was last looked at, so the app knows
 *                 whether today's look has happened.
 *   ivy_debriefs  the AI-written "three changes for next time" of an event's
 *                 debrief, written once and kept (the debrief's numbers are
 *                 worked out again each time; only the AI's words are stored).
 */
import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user, workspace } from "./auth.ts";
import { events } from "./events.ts";

/** The one thing a nudge offers to do (D-79: one action each). */
export type NudgeAction =
  | { kind: "open"; label: string; href: string }
  | { kind: "tag_people"; label: string; eventId: string; group: "regulars" | "quiet" | "similar" | "doubtful"; tag: string; count: number };

export type DebriefChange = { title: string; detail: string };

export const ivyNudges = pgTable(
  "ivy_nudges",
  {
    id: text().primaryKey(), // ivn_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text().references(() => events.id, { onDelete: "cascade" }), // null for a nudge about a platform
    kind: text().notNull(), // see NUDGE_KINDS in src/insights/watch.ts
    key: text().notNull(),
    score: integer().notNull(), // 0-100: how much it matters now; the list is sorted by it
    title: text().notNull(),
    body: text().notNull(),
    action: jsonb().$type<NudgeAction>().notNull(),
    firstSeenAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
    lastSeenAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
    dismissedAt: timestamp({ withTimezone: true, precision: 3 }),
    dismissedBy: text().references(() => user.id, { onDelete: "set null" }),
    resolvedAt: timestamp({ withTimezone: true, precision: 3 }),
  },
  (t) => [uniqueIndex("ivy_nudges_workspace_key_idx").on(t.workspaceId, t.key), index("ivy_nudges_open_idx").on(t.workspaceId, t.resolvedAt, t.score)],
);

export const ivyWatch = pgTable("ivy_watch", {
  workspaceId: text()
    .primaryKey()
    .references(() => workspace.id, { onDelete: "cascade" }),
  lookedAt: timestamp({ withTimezone: true, precision: 3 }).notNull(),
  events: integer().notNull(), // upcoming events looked at
  found: integer().notNull(), // nudges open after the look
});

export const ivyDebriefs = pgTable("ivy_debriefs", {
  eventId: text()
    .primaryKey()
    .references(() => events.id, { onDelete: "cascade" }),
  workspaceId: text()
    .notNull()
    .references(() => workspace.id, { onDelete: "cascade" }),
  factsHash: text().notNull(), // sha256 of the facts the words were written from
  changes: jsonb().$type<DebriefChange[]>().notNull(),
  writtenAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
});
```

What each column is for:

- `ivy_nudges.key` is **what the nudge is about**, unique per workspace: `pace:evt_…`, `tier:tkt_…`, `draft:evt_…`, `refund:evt_…`, `drift:eventbrite`. The next look that finds the same thing **updates the same row** (new numbers, new `last_seen_at`) instead of adding a second one. That is what makes "dismiss" and "resolved" possible.
- `score` (0–100) sorts the list: the dashboard shows the most important first.
- `action` is JSON: `{ kind: "open", label, href }` or `{ kind: "tag_people", label, eventId, group, tag, count }`.
- `dismissed_at`: the organiser pressed ×. `resolved_at`: the last look didn't find it any more.
- `ivy_watch` has one row per workspace: when it was last looked at, so the app knows whether to look again.
- `ivy_debriefs` keeps the AI's three changes per event with a hash of the facts they were written from. The debrief's **numbers are never stored**: they are worked out again on each request, so they are never stale.

Register it at the end of `backend/src/db/schema/index.ts`:

```ts
export * from "./ivy.ts";
```

Add the id prefix `"ivn"` to `IdPrefix` in `backend/src/lib/id.ts` (the list ends `| "aik" | "aic" | "ivn";`).

Generate and apply the migration:

```bash
cd backend
npx drizzle-kit generate --name ivy_watch     # writes src/db/migrations/0013_ivy_watch.sql
cd ..
npm run db:migrate
```

The generated file:

```sql
-- backend/src/db/migrations/0013_ivy_watch.sql
CREATE TABLE "ivy_debriefs" (
	"event_id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"facts_hash" text NOT NULL,
	"changes" jsonb NOT NULL,
	"written_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ivy_nudges" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"event_id" text,
	"kind" text NOT NULL,
	"key" text NOT NULL,
	"score" integer NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"action" jsonb NOT NULL,
	"first_seen_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"dismissed_at" timestamp (3) with time zone,
	"dismissed_by" text,
	"resolved_at" timestamp (3) with time zone
);
--> statement-breakpoint
CREATE TABLE "ivy_watch" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"looked_at" timestamp (3) with time zone NOT NULL,
	"events" integer NOT NULL,
	"found" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ivy_debriefs" ADD CONSTRAINT "ivy_debriefs_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_debriefs" ADD CONSTRAINT "ivy_debriefs_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_nudges" ADD CONSTRAINT "ivy_nudges_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_nudges" ADD CONSTRAINT "ivy_nudges_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_nudges" ADD CONSTRAINT "ivy_nudges_dismissed_by_user_id_fk" FOREIGN KEY ("dismissed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ivy_watch" ADD CONSTRAINT "ivy_watch_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ivy_nudges_workspace_key_idx" ON "ivy_nudges" USING btree ("workspace_id","key");--> statement-breakpoint
CREATE INDEX "ivy_nudges_open_idx" ON "ivy_nudges" USING btree ("workspace_id","resolved_at","score");
```

---

## Part B: the rules (pure code)

### B1. `insights/watch.ts`

Like the rest of the insight engine (guide 23) this file has **no database, no clock and no AI**: everything comes in as arguments, so every rule can be tested on a made-up history. Create `backend/src/insights/watch.ts`:

```ts
// backend/src/insights/watch.ts
/**
 * Ivy watches (research/02 §3.9, D-79): once a day Ivy looks at every upcoming
 * event and speaks up only when something needs the organiser. Each nudge
 * says what Ivy saw, in numbers Iventis worked out, and offers one action.
 *
 * Pure code like the rest of the insight engine: no database, no clock, no
 * AI. services/ivy-watch.ts loads the workspace, runs these, and keeps the
 * results in ivy_nudges. The words are written here, not by an AI model, so
 * a nudge is free, instant and can't contain a number nobody worked out.
 *
 * "Only above a threshold": every rule below has a bar a nudge must clear
 * (the constants), and each nudge gets a score (0-100) for how much it
 * matters now. The dashboard shows the highest first.
 */
import type { NudgeAction } from "../db/schema/ivy.ts";
import { DAY, came, endOf, hasEnded, holdsPlace, pct, type HistoryEvent } from "./history.ts";
import type { insightsForEvent } from "./index.ts";

export type EventInsights = ReturnType<typeof insightsForEvent>;

export const NUDGE_KINDS = [
  "refund_by_hand", // a guest paid, got no place, and Paystack refused the refund
  "not_published", // a draft that starts soon
  "pace_behind", // sign-ups well behind past events at the same point
  "tickets_low", // a ticket type sold out early, or 90% gone
  "doors_soon", // within 3 days: plan food and seats for fewer than hold a place
  "page_leaky", // many page visits, few sign-ups
  "doubtful", // many registered who signed up before and never came
  "debrief_ready", // an event just ended: its debrief is ready
  "listing_drift", // a platform the workspace lists on changed its form
] as const;
export type NudgeKind = (typeof NUDGE_KINDS)[number];

export type NudgeCandidate = {
  kind: NudgeKind;
  /** What the nudge is about, unique in the workspace: the same key on the next look updates the same nudge. */
  key: string;
  eventId: string | null;
  score: number;
  title: string;
  body: string;
  action: NudgeAction;
};

// ------------------------------------------------------------ thresholds

/** Pace check: say something when sign-ups are this far behind (%) the compared event… */
export const PACE_BEHIND_PCT = -15;
/** …and the event is at most this many days away (further out, there is time for it to pick up by itself). */
export const PACE_WINDOW_DAYS = 28;
/** Ticket types: speak up from this share sold. */
export const TIER_LOW_SHARE = 0.9;
/** A sold-out ticket type is worth a nudge if the event is at least this many days away (people are still looking). */
export const SOLD_OUT_EARLY_DAYS = 3;
/** The event page: at least this many visits… */
export const PAGE_MIN_VISITS = 100;
/** …and converting less than this share of the compared event's rate, or under PAGE_LOW_RATE % with nothing to compare. */
export const PAGE_LEAKY_RATIO = 0.6;
export const PAGE_LOW_RATE = 2;
/** True headcount: in the last 3 days, when the top of the range is below 85% of those holding a place. */
export const DOORS_SOON_DAYS = 3;
export const HEADCOUNT_GAP = 0.85;
/** Guest radar: at least 10 "may not come", in the last week. */
export const DOUBTFUL_MIN = 10;
export const DOUBTFUL_DAYS = 7;
/** A draft that starts within 10 days. */
export const DRAFT_SOON_DAYS = 10;
/** The debrief nudge stays for a week after the event. */
export const DEBRIEF_DAYS = 7;
/** An event needs this many sign-ups (or anyone at the door) for a debrief. */
export const DEBRIEF_MIN_GUESTS = 5;

// ------------------------------------------------------------ helpers

const n = (x: number) => x.toLocaleString("en-GB");
const people = (x: number) => `${n(x)} ${x === 1 ? "person" : "people"}`;

/** Calendar days from `now` to `at`, both as dates in `timeZone` (today = 0, tomorrow = 1). */
export function daysTo(at: Date, now: Date, timeZone: string): number {
  const day = (d: Date) => Date.parse(`${new Intl.DateTimeFormat("en-CA", { timeZone }).format(d)}T00:00Z`);
  return Math.round((day(at) - day(now)) / DAY);
}

const inDays = (d: number) => (d <= 0 ? "today" : d === 1 ? "tomorrow" : `in ${d} days`);

/** "Invite: Design Meetup #15", cut at a word to fit a contact tag (30 characters). */
export function tagFor(prefix: string, title: string): string {
  const full = `${prefix}: ${title}`;
  if (full.length <= 30) return full;
  const room = 30 - prefix.length - 3; // ": " and "…"
  const cut = title.slice(0, room);
  const word = cut.lastIndexOf(" ");
  return `${prefix}: ${(word > 8 ? cut.slice(0, word) : cut).trimEnd()}…`;
}

const open = (label: string, href: string): NudgeAction => ({ kind: "open", label, href });
const clamp = (x: number) => Math.max(0, Math.min(100, Math.round(x)));

// ------------------------------------------------------------ the rules

/** Every nudge for one upcoming (published, not over) event. */
export function eventNudges(e: HistoryEvent, ins: EventInsights, now: Date): NudgeCandidate[] {
  if (!e.startsAt || hasEnded(e, now)) return [];
  const out: NudgeCandidate[] = [];
  const days = daysTo(e.startsAt, now, e.timezone);
  const base = `/events/${e.id}`;

  // Pace check: well behind, close enough to matter.
  const p = ins.pace;
  if (p.status === "ready" && p.verdict === "behind" && p.compared.changePct <= PACE_BEHIND_PCT && p.daysLeft <= PACE_WINDOW_DAYS) {
    const r = ins.radar;
    const regulars = r && r.status === "ready" ? r.regulars.count : 0;
    out.push({
      kind: "pace_behind",
      key: `pace:${e.id}`,
      eventId: e.id,
      score: clamp(60 + Math.min(30, -p.compared.changePct + PACE_BEHIND_PCT) + (p.daysLeft <= 7 ? 10 : 0)),
      title: `Sign-ups for ${e.title} are behind`,
      body:
        `${n(p.signups)} signed up with ${p.daysLeft} ${p.daysLeft === 1 ? "day" : "days"} to go. ` +
        `"${p.compared.title}" had ${n(p.compared.atThisPoint)} at this point and ended with ${n(p.compared.final)}.` +
        (regulars ? ` ${people(regulars)} who came at least twice haven't signed up yet.` : ""),
      action: regulars
        ? { kind: "tag_people", label: `Tag ${people(regulars)} to invite`, eventId: e.id, group: "regulars", tag: tagFor("Invite", e.title), count: regulars }
        : open("Open Pace check", `${base}#ivy-pace`),
    });
  }

  // Ticket types: sold out while people are still looking, or nearly gone.
  if (e.startsAt.getTime() > now.getTime()) {
    for (const t of e.tickets) {
      if (t.hidden || !t.capacity || (t.salesEnd && t.salesEnd.getTime() <= now.getTime())) continue;
      const sold = e.guests.filter((g) => holdsPlace(g) && g.ticketTypeId === t.id).length;
      const share = sold / t.capacity;
      if (share < TIER_LOW_SHARE) continue;
      const soldOut = sold >= t.capacity;
      if (soldOut && days < SOLD_OUT_EARLY_DAYS) continue;
      out.push({
        kind: "tickets_low",
        key: `tier:${t.id}`,
        eventId: e.id,
        score: clamp(soldOut ? 70 : 60 + (share - TIER_LOW_SHARE) * 100),
        title: soldOut ? `${t.name} is sold out for ${e.title}` : `${t.name} tickets are nearly gone`,
        body: soldOut
          ? `All ${n(t.capacity)} places went with the event still ${inDays(days)}. Add places or open a next ticket while people are still looking.`
          : `${n(sold)} of ${n(t.capacity)} ${t.name} places are taken for ${e.title}, which is ${inDays(days)}.`,
        action: open("Edit tickets", `${base}/edit#s-tickets`),
      });
    }
  }

  // The event page: visits without sign-ups.
  if (p.status === "ready" && p.page && p.page.visits >= PAGE_MIN_VISITS) {
    const leaky = p.page.comparedRate !== null ? p.page.rate < p.page.comparedRate * PAGE_LEAKY_RATIO : p.page.rate < PAGE_LOW_RATE;
    if (leaky) {
      out.push({
        kind: "page_leaky",
        key: `page:${e.id}`,
        eventId: e.id,
        score: 55,
        title: `Many visits, few sign-ups for ${e.title}`,
        body:
          `The page had ${n(p.page.visits)} visits and ${n(p.page.signups)} sign-ups (${p.page.rate}% of visits)` +
          (p.page.comparedRate !== null ? `; "${p.compared.title}" turned ${p.page.comparedRate}% of visits into sign-ups.` : ".") +
          " Look at the summary, the price and the picture people see first.",
        action: open("Edit the page", `${base}/edit#s-basics`),
      });
    }
  }

  // True headcount and the Door plan, in the last few days.
  const h = ins.headcount;
  if (h.status === "ready" && days <= DOORS_SOON_DAYS && h.registered > 0 && h.planFor < h.registered * HEADCOUNT_GAP) {
    const d = ins.door;
    out.push({
      kind: "doors_soon",
      key: `doors:${e.id}`,
      eventId: e.id,
      score: 75,
      title: `Plan for ${n(h.planFor)}, not ${n(h.registered)}`,
      body:
        `${e.title} is ${inDays(days)}. From your past events, ${n(h.low)} to ${n(h.high)} of the ${n(h.registered)} people holding a place will come.` +
        (d.status === "ready" ? ` Have ${d.peakStaff} ${d.peakStaff === 1 ? "person" : "people"} on the door from ${d.rush.from}.` : ""),
      action: open(d.status === "ready" ? "Open the Door plan" : "Open True headcount", `${base}#${d.status === "ready" ? "ivy-door" : "ivy-headcount"}`),
    });
  }

  // Guest radar: people who may not come, in the last week.
  const r = ins.radar;
  if (r && r.status === "ready" && r.doubtful.count >= DOUBTFUL_MIN && days <= DOUBTFUL_DAYS) {
    out.push({
      kind: "doubtful",
      key: `doubtful:${e.id}`,
      eventId: e.id,
      score: 52,
      title: `${people(r.doubtful.count)} may not come to ${e.title}`,
      body: `They signed up for your events before and never came. A short "still coming?" message frees their places for people who will.`,
      action: { kind: "tag_people", label: `Tag ${people(r.doubtful.count)}`, eventId: e.id, group: "doubtful", tag: tagFor("Still coming", e.title), count: r.doubtful.count },
    });
  }

  return out;
}

/** A draft that starts soon: nobody can sign up yet. */
export function draftNudge(e: HistoryEvent, now: Date): NudgeCandidate | null {
  if (e.status !== "draft" || !e.startsAt || e.startsAt.getTime() <= now.getTime()) return null;
  const days = daysTo(e.startsAt, now, e.timezone);
  if (days > DRAFT_SOON_DAYS) return null;
  return {
    kind: "not_published",
    key: `draft:${e.id}`,
    eventId: e.id,
    score: clamp(90 - 3 * days),
    title: `${e.title} is still a draft`,
    body: `It starts ${inDays(days)}, and nobody can sign up until it's published.`,
    action: open("Finish and publish", `/events/${e.id}/edit#s-publish`),
  };
}

/** An event that ended in the last week, with something to debrief. */
export function debriefNudge(e: HistoryEvent, now: Date): NudgeCandidate | null {
  if (e.status === "draft" || !e.startsAt || !hasEnded(e, now)) return null;
  const end = endOf(e)!;
  if (now.getTime() - end.getTime() > DEBRIEF_DAYS * DAY) return null;
  const signed = e.guests.filter(holdsPlace);
  const cameIn = e.guests.filter(came).length; // walk-ins too
  if (signed.length < DEBRIEF_MIN_GUESTS && cameIn === 0) return null;
  const cameSigned = signed.filter(came).length;
  return {
    kind: "debrief_ready",
    key: `debrief:${e.id}`,
    eventId: e.id,
    score: 65,
    title: `The debrief for ${e.title} is ready`,
    body:
      e.format === "online" || cameIn === 0
        ? `${people(signed.length)} signed up. See where they came from and what to change next time.`
        : `${n(cameSigned)} of the ${n(signed.length)} who signed up came (${pct(cameSigned, signed.length)}%). See the arrivals, the channels and three changes for next time.`,
    action: open("Read the debrief", `/events/${e.id}#debrief`),
  };
}

/** A platform the workspace has upcoming events on changed its form (the nightly checks, guide 22). */
export function driftNudge(platform: string, name: string, changedPages: string[], upcomingListed: number): NudgeCandidate | null {
  if (upcomingListed === 0) return null;
  return {
    kind: "listing_drift",
    key: `drift:${platform}`,
    eventId: null,
    score: 58,
    title: `${name} changed its event form`,
    body:
      `Iventis's nightly check found changes on ${changedPages.length ? changedPages.join(", ") : "its form"}. ` +
      `You have ${n(upcomingListed)} upcoming ${upcomingListed === 1 ? "event" : "events"} listed there: if you edit ${upcomingListed === 1 ? "it" : "them"} on ${name}, check every box the extension fills.`,
    action: open("Open Sync", "/sync"),
  };
}

/** Payments the organiser must refund by hand (orders in refund_failed). */
export function refundNudge(eventId: string, title: string, count: number): NudgeCandidate | null {
  if (count <= 0) return null;
  return {
    kind: "refund_by_hand",
    key: `refund:${eventId}`,
    eventId,
    score: 95,
    title: `${n(count)} ${count === 1 ? "payment" : "payments"} for ${title} ${count === 1 ? "needs" : "need"} refunding by hand`,
    body: `${count === 1 ? "A guest" : `${n(count)} guests`} paid when no place was left, and Paystack refused the automatic refund. Refund ${count === 1 ? "it" : "them"} in your Paystack dashboard.`,
    action: open("See the payments", `/events/${eventId}#tickets`),
  };
}
```

Read it top to bottom:

1. **`NUDGE_KINDS`**: the nine kinds, with a comment each. The response schema (Part D) lists the same names.
2. **Thresholds**: every rule's bar is a named constant with a comment saying why it's there. To make Ivy chattier or quieter, change these numbers, not the rules.
3. **`daysTo(at, now, timeZone)`**: calendar days in the event's own time zone (today = 0, tomorrow = 1). Counting 24-hour blocks would call an event at 09:00 tomorrow "0 days away" at 10:00 today.
4. **`tagFor(prefix, title)`**: a contact tag such as `Invite: Design Meetup #14`. Tags are at most 30 characters (the Contacts tag rule), so a long title is cut **at a word** and ends in `…`.
5. **`eventNudges(e, ins, now)`** takes one upcoming event and **its insights already worked out** (`insightsForEvent`, guide 23), and applies five rules:
   - *pace_behind* reads Pace check's `verdict` and `changePct` (negative = behind). When Guest radar has regulars who haven't signed up, the action is to tag them; otherwise it opens Pace check.
   - *tickets_low* counts places held per ticket type (`holdsPlace`, guide 23: signed up and not cancelled). Hidden ticket types and ones whose sales have closed are skipped. Sold out the day before is good news, not a nudge, so a sold-out type needs `SOLD_OUT_EARLY_DAYS`.
   - *page_leaky* uses the page numbers Pace check already has (`pace.page`), so it only speaks when there is a compared event or a very low rate.
   - *doors_soon* uses True headcount and, when ready, the Door plan's peak staff and rush start.
   - *doubtful* uses Guest radar's "may not come" count.
6. **`draftNudge`, `debriefNudge`, `refundNudge`, `driftNudge`**: one each for drafts, ended events, refunds and platforms. They take only what they need, so the service can call them with data from other tables.

Every sentence is written here, from the numbers, with `toLocaleString("en-GB")` (2,648, not 2648). The organiser sees exactly the numbers the insight cards show.

### B2. `insights/debrief.ts`

Create `backend/src/insights/debrief.ts`:

```ts
// backend/src/insights/debrief.ts
/**
 * The 60-second debrief (research/02 §3.8, D-79): once an event is over, what
 * happened, from Iventis's own records, in the order an organiser asks:
 *
 *   1. Turnout: how many held a place, how many came, walk-ins, cancellations,
 *      and how that compares with what True headcount forecast at the start
 *      (worked out again as it would have been then, from the events that had
 *      ended by that moment, so the comparison is fair).
 *   2. Arrivals: check-ins per 15 minutes around the start, the busiest 10
 *      minutes at the door, how late the typical guest was.
 *   3. Channels: for this event, sign-ups and turnout per channel (the same
 *      grouping as Channel truth).
 *   4. Against the last one: the previous event of the same series (or the
 *      last in-person one), sign-ups and show rate then and now.
 *   5. No-shows: how many, so they can be tagged for a "we missed you".
 *
 * Money comes from the orders table and is added by services/ivy-debrief.ts.
 * The "three changes for next time" are written by AI from these numbers,
 * with the number guard (services/ivy-debrief.ts).
 */
import { MINUTE, came, channelOf, endOf, hasEnded, holdsPlace, median, pct, signedUp, type HistoryEvent, type NotApplicable } from "./history.ts";
import { trueHeadcount } from "./headcount.ts";
import { seriesOf } from "./pace.ts";

const SLOT = 15; // minutes per arrival bar
const FIRST = -30; // the first bar starts 30 minutes before the start ("earlier" is folded into it)
const LAST = 90; // the last bar ends 90 minutes after the start ("later" is folded into it)
const BUSY = 10; // minutes: the busiest stretch at the door

export type DebriefNumbers = {
  status: "ready";
  eventId: string;
  title: string;
  format: string;
  startsAt: string;
  turnout: {
    registered: number; // held a place when the event ended (sign-ups, not walk-ins)
    came: number; // of those, checked in
    walkIns: number;
    cancelled: number;
    showRate: number; // came ÷ registered, %
    noShows: number;
  };
  /** What True headcount forecast at the start; null when there wasn't enough history then. */
  forecast: { low: number; high: number; expected: number; verdict: "inside" | "above" | "below" } | null;
  /** Null for online events and events nobody was checked in at. */
  arrivals: {
    total: number; // everyone checked in, walk-ins too
    slots: { label: string; fromMinutes: number; count: number }[];
    medianLateMinutes: number;
    byStartShare: number; // % checked in by the start time
    busiest: { from: string; to: string; count: number };
    scanners: number; // team members who checked people in
  } | null;
  channels: { channel: string; signups: number; came: number; showRate: number }[];
  previous: { id: string; title: string; registered: number; came: number; showRate: number } | null;
};

const timeIn = (d: Date, timeZone: string) => new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

export function debriefOf(event: HistoryEvent, all: HistoryEvent[], now: Date): DebriefNumbers | NotApplicable {
  if (!event.startsAt) return { status: "not_applicable", reason: "The event has no date." };
  if (event.status === "draft") return { status: "not_applicable", reason: "The event was never published." };
  if (!hasEnded(event, now)) return { status: "not_applicable", reason: "The debrief is written once the event is over." };
  const start = event.startsAt;

  // 1. Turnout
  const signed = event.guests.filter(holdsPlace);
  const cameSigned = signed.filter(came).length;
  const walkIns = event.guests.filter((g) => !signedUp(g) && came(g)).length;
  const cancelled = event.guests.filter((g) => signedUp(g) && g.status === "cancelled").length;
  const online = event.format === "online";
  const atDoor = event.guests.filter(came);

  // The forecast as it would have been one minute before the start.
  let forecast: DebriefNumbers["forecast"] = null;
  if (!online && atDoor.length > 0) {
    const then = new Date(start.getTime() - MINUTE);
    const h = trueHeadcount(event, all, then);
    if (h.status === "ready") {
      forecast = {
        low: h.low,
        high: h.high,
        expected: h.expected,
        verdict: cameSigned < h.low ? "below" : cameSigned > h.high ? "above" : "inside",
      };
    }
  }

  // 2. Arrivals
  let arrivals: DebriefNumbers["arrivals"] = null;
  if (!online && atDoor.length > 0) {
    const mins = atDoor.map((g) => (g.checkedInAt!.getTime() - start.getTime()) / MINUTE);
    const slots: { label: string; fromMinutes: number; count: number }[] = [];
    for (let m = FIRST; m < LAST; m += SLOT) slots.push({ label: timeIn(new Date(start.getTime() + m * MINUTE), event.timezone), fromMinutes: m, count: 0 });
    for (const m of mins) {
      const i = Math.min(slots.length - 1, Math.max(0, Math.floor((m - FIRST) / SLOT)));
      slots[i]!.count++;
    }
    const times = atDoor.map((g) => g.checkedInAt!.getTime()).sort((a, b) => a - b);
    let best = { i: 0, count: 0 };
    for (let i = 0, j = 0; j < times.length; j++) {
      while (times[j]! - times[i]! >= BUSY * MINUTE) i++;
      if (j - i + 1 > best.count) best = { i, count: j - i + 1 };
    }
    const from = new Date(times[best.i]!);
    arrivals = {
      total: atDoor.length,
      slots,
      medianLateMinutes: Math.round(median(mins)),
      byStartShare: pct(mins.filter((m) => m <= 0).length, mins.length),
      busiest: { from: timeIn(from, event.timezone), to: timeIn(new Date(from.getTime() + BUSY * MINUTE), event.timezone), count: best.count },
      scanners: new Set(atDoor.map((g) => g.checkedInBy).filter(Boolean)).size,
    };
  }

  // 3. Channels (sign-ups who hold a place, by the channel they came by)
  const byChannel = new Map<string, { signups: number; came: number }>();
  for (const g of signed) {
    const c = byChannel.get(channelOf(g)) ?? { signups: 0, came: 0 };
    c.signups++;
    if (came(g)) c.came++;
    byChannel.set(channelOf(g), c);
  }
  const channels = [...byChannel.entries()]
    .map(([channel, c]) => ({ channel, signups: c.signups, came: c.came, showRate: pct(c.came, c.signups) }))
    .sort((a, b) => b.signups - a.signups || a.channel.localeCompare(b.channel));

  // 4. The one before: same series first, else the last in-person event that had ended by this one's start.
  const before = all
    .filter((e) => e.id !== event.id && e.startsAt && e.status !== "draft" && e.startsAt.getTime() < start.getTime() && (endOf(e)?.getTime() ?? 0) <= start.getTime())
    .filter((e) => e.guests.some(holdsPlace))
    .sort((a, b) => b.startsAt!.getTime() - a.startsAt!.getTime());
  const series = seriesOf(event.title);
  const prev = before.find((e) => seriesOf(e.title) === series) ?? before.find((e) => e.format === event.format) ?? null;
  const previous = prev
    ? (() => {
        const s = prev.guests.filter(holdsPlace);
        const c = s.filter(came).length;
        return { id: prev.id, title: prev.title, registered: s.length, came: c, showRate: pct(c, s.length) };
      })()
    : null;

  return {
    status: "ready",
    eventId: event.id,
    title: event.title,
    format: event.format,
    startsAt: start.toISOString(),
    turnout: {
      registered: signed.length,
      came: cameSigned,
      walkIns,
      cancelled,
      showRate: pct(cameSigned, signed.length),
      noShows: atDoor.length === 0 ? 0 : signed.length - cameSigned, // nobody scanned in = no door record, not "everyone stayed away"
    },
    forecast,
    arrivals,
    channels,
    previous,
  };
}
```

The parts:

1. **Turnout.** "Registered" is everyone who **holds a place** when the event ends (`holdsPlace`): walk-ins are counted separately (they never signed up), cancellations separately. `showRate` is came ÷ registered.
2. **The forecast, fairly.** `trueHeadcount(event, all, then)` with `then` = **one minute before the start**. True headcount only learns from events that had ended by `then` (`doorHistory` uses `hasEnded(e, now)`), so later events can't leak into it: the result is exactly what the organiser would have seen on the day. The verdict says whether the real number landed inside the range.
3. **Arrivals.** Bars of 15 minutes from 30 minutes before the start to 90 after. An arrival earlier than the first bar is counted in the first bar, and one later than the last in the last (the tooltip says "Until 17:45" and "From 19:15"). The **busiest 10 minutes** is a sliding window over the sorted check-in times (the same two-pointer method as `doorSpeed` in guide 23). `scanners` counts the team members who scanned people in.
4. **Channels**: `channelOf` (guide 23), so a page sign-up by the Eventbrite link counts for Eventbrite, as Channel truth does.
5. **The one before**: the latest event that had **ended before this one started**, of the same series (`seriesOf`, guide 23: "Design Meetup #13" and "#14" are one series), else the latest of the same format.
6. **No door record ≠ everyone stayed away.** When nobody was checked in (an online event, or the organiser didn't use check-in), `noShows` is 0 and `arrivals` is null: the page says who came isn't known instead of calling 300 people no-shows.

Export both from `backend/src/insights/index.ts`, after the existing `export { channelTruth, … }` line:

```ts
export { debriefOf, type DebriefNumbers } from "./debrief.ts";
export * from "./watch.ts";
```

(`watch.ts` imports only the *type* of `insightsForEvent` from `index.ts`, so the two files importing each other is safe: types disappear when the code runs.)

---

## Part C: the AI task for the debrief

Create `backend/src/ai/tasks/debrief-changes.ts`:

```ts
// backend/src/ai/tasks/debrief-changes.ts
/**
 * debrief_changes: the "three changes for next time" at the end of an event's
 * debrief. Iventis has worked out every number (src/insights/debrief.ts); the
 * AI only picks the three most useful lessons and says them plainly (D-66).
 * services/ivy-debrief.ts checks there are exactly three, that they fit, and
 * that every number in them is one of the facts' numbers (the number guard).
 *
 * Not metered: like Ivy's read, the organiser didn't ask for it, and it is
 * written once per event and kept (ivy_debriefs).
 */
export default `---
key: debrief_changes
version: 1
mode: json
effort: medium
max_tokens: 700
metered: false
cache_hours: 0
budget_seconds: 30
required_keys: changes
---
## System
You are Ivy, the assistant inside Iventis, an app event organisers in Nigeria use to run their events. An event has just ended, and you tell the organiser the three changes that would most improve the next one.

Rules you never break:
- Use only the facts you are given. Never add a fact, a reason or a guess of your own about what happened.
- Every number you write must appear in the facts exactly as written there (the same digits, the same ₦ amounts, the same times). Never add, subtract, round or convert a number. To compare two numbers, name both.
- Each change is something the organiser can do before or at the next event: who to invite, when to open the doors or start, how many people on the door, which channel to put effort into, what to plan food and seats for, prices.
- If a fact shows something went well, a change may be to keep doing it.
- Plain English, short sentences, no jargon, no exclamation marks, no emoji, no hype words.

## Prompt
Here are the facts Iventis worked out for "{{title}}", which has just ended:

{{facts}}

Write exactly three changes for next time, the most useful first:
- "title": at most 8 words, the change itself, starting with a verb.
- "detail": one or two sentences, at most 40 words, naming the facts it comes from.

## Schema
\`\`\`json
{
  "type": "object",
  "properties": {
    "changes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "title": { "type": "string", "maxLength": 70 },
          "detail": { "type": "string", "maxLength": 280 }
        },
        "required": ["title", "detail"],
        "additionalProperties": false
      }
    }
  },
  "required": ["changes"],
  "additionalProperties": false
}
\`\`\`
`;
```

Points to notice:

- `metered: false`: like Ivy's read (guide 24), the organiser didn't ask for it, and it is written once per event and kept. It doesn't use the monthly allowance.
- `cache_hours: 0`: the waterfall's answer cache isn't needed; the words are kept in `ivy_debriefs` instead (Part E).
- The schema has **no `minItems`/`maxItems`**. Not every provider's strict mode accepts array lengths, and a schema a provider refuses would fail every call on that key. "Exactly three" is checked in code (`checkChanges`, Part E), where a failure is the waterfall's one repair.

Register it in `backend/src/ai/tasks.ts`:

```ts
import debriefChangesTask from "./tasks/debrief-changes.ts";
// …
const SOURCES = [pingTask, eventBriefTask, askStepTask, eventPlanTask, writeCopyTask, debriefChangesTask];
```

---

## Part D: request and answer shapes

In `backend/src/schemas/ivy.ts`, the tag action gets two more groups. Replace the start of `ivyActSchema` so it reads:

```ts
// backend/src/schemas/ivy.ts (part)

/** Guest radar's groups (before an event) and the debrief's (after one). */
export const IVY_GROUPS = ["regulars", "quiet", "similar", "doubtful", "came", "no_show"] as const;
export type IvyGroup = (typeof IVY_GROUPS)[number];

export const ivyActSchema = z.object({
  kind: z.literal("tag_people"),
  eventId: z.string().max(60),
  group: z.enum(IVY_GROUPS).describe("regulars, quiet, similar, doubtful: the event's Guest radar; came, no_show: who came and who didn't (after the event)."),
  tag: z.string().trim().min(1).max(30),
});
```

Then add at the end of the file:

```ts
// backend/src/schemas/ivy.ts (part)
// ---- Ivy watches and the debrief (services/ivy-watch.ts, services/ivy-debrief.ts, guide 27) ----

const nudgeActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("open"), label: z.string(), href: z.string() }),
  z.object({
    kind: z.literal("tag_people"),
    label: z.string(),
    eventId: z.string(),
    group: z.enum(["regulars", "quiet", "similar", "doubtful"]),
    tag: z.string(),
    count: z.number().int().describe("People in the group at the last look. POST /ivy/act works the group out again."),
  }),
]);

export const nudgeSchema = z.object({
  id: z.string(),
  kind: z.enum(["refund_by_hand", "not_published", "pace_behind", "tickets_low", "doors_soon", "page_leaky", "doubtful", "debrief_ready", "listing_drift"]),
  eventId: z.string().nullable(),
  score: z.number().int().describe("0-100: how much it matters now. The list is sorted by it."),
  title: z.string(),
  body: z.string(),
  action: nudgeActionSchema.describe("The one thing Ivy offers to do. Nothing happens until the organiser clicks."),
  firstSeenAt: z.iso.datetime(),
});
export type NudgeDto = z.infer<typeof nudgeSchema>;

export const nudgesQuerySchema = z.object({
  eventId: z.string().max(60).optional().describe("Only the nudges about this event."),
});

export const nudgesResultSchema = z.object({
  lookedAt: z.iso.datetime().nullable().describe("When Ivy last looked at the workspace."),
  events: z.number().int().describe("Upcoming events Ivy looked at."),
  nudges: z.array(nudgeSchema),
});
export type NudgesResult = z.infer<typeof nudgesResultSchema>;

export const debriefSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    eventId: z.string(),
    title: z.string(),
    format: z.string(),
    startsAt: z.iso.datetime(),
    turnout: z.object({
      registered: z.number().int().describe("Held a place when the event ended (not walk-ins)."),
      came: z.number().int().describe("Of those, checked in."),
      walkIns: z.number().int(),
      cancelled: z.number().int(),
      showRate: z.number(),
      noShows: z.number().int().describe("0 when nobody was checked in (no door record)."),
    }),
    forecast: z
      .object({ low: z.number().int(), high: z.number().int(), expected: z.number().int(), verdict: z.enum(["inside", "above", "below"]) })
      .nullable()
      .describe("What True headcount forecast at the start, worked out as it would have been then."),
    arrivals: z
      .object({
        total: z.number().int(),
        slots: z.array(z.object({ label: z.string(), fromMinutes: z.number().int(), count: z.number().int() })).describe("15-minute bars from 30 minutes before the start to 90 after; earlier and later arrivals are in the first and last bar."),
        medianLateMinutes: z.number().int(),
        byStartShare: z.number(),
        busiest: z.object({ from: z.string(), to: z.string(), count: z.number().int() }).describe("The 10 minutes with the most check-ins."),
        scanners: z.number().int().describe("Team members who checked people in."),
      })
      .nullable(),
    channels: z.array(z.object({ channel: z.string(), label: z.string(), signups: z.number().int(), came: z.number().int(), showRate: z.number() })),
    previous: z.object({ id: z.string(), title: z.string(), registered: z.number().int(), came: z.number().int(), showRate: z.number() }).nullable(),
    money: z
      .object({
        currency: z.string(),
        paidMinor: z.number().int().describe("Ticket prices paid on the event page (what the organiser receives before Paystack's fee when guests pay the fee)."),
        paidTickets: z.number().int(),
        refunded: z.number().int(),
        refundFailed: z.number().int(),
      })
      .nullable()
      .describe("Null when the event took no payments on its page."),
    tags: z.object({ came: z.string(), noShow: z.string() }).describe("The contact tags the debrief's two buttons add."),
  }),
  z.object({ status: z.literal("not_applicable"), reason: z.string() }),
]);
export type DebriefDto = z.infer<typeof debriefSchema>;

export const debriefWordsSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ready"),
    changes: z.array(z.object({ title: z.string(), detail: z.string() })).describe("Three changes for next time, written by AI from the debrief's numbers."),
    writtenAt: z.iso.datetime(),
  }),
  z.object({
    status: z.literal("unavailable"),
    reason: z.enum(["not_enough", "not_configured", "paused", "all_failed", "over_budget"]),
    message: z.string(),
  }),
]);
export type DebriefWordsDto = z.infer<typeof debriefWordsSchema>;
```

`nudgeSchema.action`'s `tag_people` only allows Guest radar's four groups: nudges never offer `came`/`no_show` (those are the debrief's own buttons).

---

## Part E: the services

### E1. Channel names, shared

The debrief's channel table needs the same names Ask Ivy uses ("your event page", "added by hand"). They lived inside `ivy-ask.ts`; move them to `backend/src/services/channel-names.ts`:

```ts
// backend/src/services/channel-names.ts
/**
 * What each channel (where a guest signed up) is called in Ivy's words:
 * Ask Ivy's answers and the debrief's channel table.
 */
import { GUEST_SOURCES } from "../schemas/guest.ts";

const CHANNEL: Record<string, string> = {
  page: "your event page",
  own_form: "your own form",
  manual: "added by hand",
  import: "imported",
  walk_in: "walk-ins",
  eventbrite: "Eventbrite",
  luma: "Luma",
  meetup: "Meetup",
  practice: "the practice platform",
};
export const channelName = (id: string) => CHANNEL[id] ?? (GUEST_SOURCES as Record<string, string>)[id] ?? id.charAt(0).toUpperCase() + id.slice(1);
```

In `ivy-ask.ts`: delete the `CHANNEL` object and `channelName` (they're now in the new file), delete the `GUEST_SOURCES` import, and add:

```ts
import { channelName } from "./channel-names.ts";
import { debriefGroupIds } from "./ivy-debrief.ts";
```

Why a separate file: `ivy-debrief.ts` needs channel names and `ivy-ask.ts` needs `debriefGroupIds`. If each imported the other, the two modules would load in a circle.

### E2. `ivy-debrief.ts`

Create `backend/src/services/ivy-debrief.ts`:

```ts
// backend/src/services/ivy-debrief.ts
/**
 * The 60-second debrief (guide 27, D-79): an event's story once it's over.
 *
 *   GET /events/{id}/debrief        the numbers (src/insights/debrief.ts plus
 *                                   the money from the orders table). Free,
 *                                   no AI, worked out on each request.
 *   GET /events/{id}/debrief/words  "Three changes for next time", written
 *                                   by AI from those numbers with the number
 *                                   guard, then kept in ivy_debriefs.
 *
 * When the words are written again: only when the facts changed (a late
 * sync brought in more guests, say) and the kept words are more than a day
 * old. A failed rewrite keeps the old words. The watcher (ivy-watch.ts)
 * writes them for events that ended in the last week, so they're usually
 * there before the organiser opens the debrief.
 *
 * What the AI is sent: the event's title and Iventis's numbers, never a
 * guest's name or email.
 */
import { createHash } from "node:crypto";
import { and, eq, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { IvyUnavailable } from "../ai/errors.ts";
import { runTask } from "../ai/run.ts";
import { db } from "../db/client.ts";
import { ivyDebriefs, orders, registrations, type DebriefChange } from "../db/schema/index.ts";
import { DAY, debriefOf, endOf, tagFor, type HistoryEvent } from "../insights/index.ts";
import type { DebriefDto, DebriefWordsDto } from "../schemas/ivy.ts";
import { channelName } from "./channel-names.ts";
import { findEventRow } from "./events.ts";
import { loadHistory } from "./insights.ts";
import { checkNumbers, money } from "./ivy-words.ts";

type Ready = Extract<DebriefDto, { status: "ready" }>;

/** The debrief's numbers for one event of a loaded history. */
export async function debriefFor(event: HistoryEvent, all: HistoryEvent[], now: Date): Promise<DebriefDto> {
  const d = debriefOf(event, all, now);
  if (d.status !== "ready") return d;
  const rows = await db
    .select({ status: orders.status, n: sql<number>`count(*)::int`, minor: sql<number>`coalesce(sum(${orders.priceMinor}), 0)::int` })
    .from(orders)
    .where(eq(orders.eventId, event.id))
    .groupBy(orders.status);
  const of = (s: string) => rows.find((r) => r.status === s);
  const took = rows.some((r) => r.status === "paid" || r.status === "refunded" || r.status === "refund_failed");
  return {
    ...d,
    channels: d.channels.map((c) => ({ ...c, label: channelName(c.channel) })),
    money: took
      ? { currency: event.currency, paidMinor: of("paid")?.minor ?? 0, paidTickets: of("paid")?.n ?? 0, refunded: of("refunded")?.n ?? 0, refundFailed: of("refund_failed")?.n ?? 0 }
      : null,
    tags: { came: tagFor("Came", event.title), noShow: tagFor("Missed", event.title) },
  };
}

/** GET /events/{id}/debrief */
export async function eventDebrief(ctx: WorkspaceContext, idOrSlug: string, now = new Date()): Promise<DebriefDto> {
  const row = await findEventRow(ctx, idOrSlug);
  const all = await loadHistory(ctx.workspace.id, now, [row.id]);
  return debriefFor(all.find((e) => e.id === row.id)!, all, now);
}

const n = (x: number) => x.toLocaleString("en-GB");

/** The debrief as plain facts for the AI, numbers written exactly as Ivy may repeat them. */
export function debriefFacts(d: Ready): string[] {
  const t = d.turnout;
  const facts: string[] = [];
  facts.push(
    d.arrivals
      ? `turnout: ${n(t.registered)} people held a place and ${n(t.came)} of them came (${t.showRate}%); ${n(t.noShows)} didn't come.` +
          (t.walkIns ? ` ${n(t.walkIns)} walk-ins came without signing up.` : "") +
          (t.cancelled ? ` ${n(t.cancelled)} cancelled before the event.` : "")
      : `turnout: ${n(t.registered)} people held a place. Nobody was checked in, so who came isn't known.` + (t.cancelled ? ` ${n(t.cancelled)} cancelled before the event.` : ""),
  );
  if (d.forecast) {
    const where = { inside: "inside the range", above: "more than the range", below: "fewer than the range" }[d.forecast.verdict];
    facts.push(`forecast: at the start, Iventis expected ${n(d.forecast.low)} to ${n(d.forecast.high)} to come (most likely ${n(d.forecast.expected)}); ${n(t.came)} came, ${where}.`);
  }
  const a = d.arrivals;
  if (a) {
    const late = a.medianLateMinutes > 0 ? `${a.medianLateMinutes} minutes after the start` : a.medianLateMinutes < 0 ? `${-a.medianLateMinutes} minutes before the start` : "at the start";
    facts.push(
      `arrivals: ${n(a.total)} were checked in. The busiest 10 minutes were ${a.busiest.from} to ${a.busiest.to}, with ${n(a.busiest.count)} check-ins. ` +
        `The typical guest arrived ${late}; ${a.byStartShare}% were in by the start time.` +
        (a.scanners ? ` ${a.scanners} ${a.scanners === 1 ? "person" : "people"} checked guests in.` : ""),
    );
  }
  for (const c of d.channels.slice(0, 5)) {
    facts.push(a ? `channels: ${c.label} brought ${n(c.signups)} sign-ups and ${n(c.came)} of them came (${c.showRate}%).` : `channels: ${c.label} brought ${n(c.signups)} sign-ups.`);
  }
  if (d.previous) {
    facts.push(
      a
        ? `previous: "${d.previous.title}" had ${n(d.previous.registered)} holding a place and ${n(d.previous.came)} came (${d.previous.showRate}%).`
        : `previous: "${d.previous.title}" had ${n(d.previous.registered)} holding a place.`,
    );
  }
  if (d.money) {
    const m = d.money;
    facts.push(
      `money: ${money(m.paidMinor, m.currency)} in ticket prices was paid on the event page for ${n(m.paidTickets)} ${m.paidTickets === 1 ? "ticket" : "tickets"}.` +
        (m.refunded ? ` ${n(m.refunded)} ${m.refunded === 1 ? "payment was" : "payments were"} refunded because no place was left.` : "") +
        (m.refundFailed ? ` ${n(m.refundFailed)} still ${m.refundFailed === 1 ? "needs" : "need"} refunding by hand.` : ""),
    );
  }
  return facts;
}

/** The AI's answer must be exactly three short changes, with no number that isn't in the facts. */
export function checkChanges(allowed: string, out: unknown): string | null {
  const list = (out as { changes?: unknown }).changes;
  if (!Array.isArray(list) || list.length !== 3) return '"changes" must have exactly three items';
  for (const c of list as { title?: unknown; detail?: unknown }[]) {
    if (typeof c.title !== "string" || !c.title.trim() || typeof c.detail !== "string" || !c.detail.trim()) return 'every change needs a "title" and a "detail"';
    if (c.title.length > 70) return `the title "${c.title}" is longer than 70 characters`;
    if (c.detail.length > 280) return "a detail is longer than 280 characters";
  }
  const items = list as DebriefChange[];
  return checkNumbers(allowed, { headline: items.map((c) => c.title).join(" "), body: items.map((c) => c.detail).join(" ") });
}

/**
 * "Three changes for next time" for a debrief: the kept words, or new ones.
 * `scope` is who it's written for (the ledger's workspace and, when someone
 * opened the debrief, the user).
 */
export async function debriefWords(scope: { workspaceId: string; userId: string | null }, d: Ready, now = new Date()): Promise<DebriefWordsDto> {
  const facts = debriefFacts(d);
  if (facts.length < 2 || d.turnout.registered === 0) {
    return { status: "unavailable", reason: "not_enough", message: "Ivy writes changes for next time once an event has guests to learn from." };
  }
  const factsText = facts.map((f) => `- ${f}`).join("\n");
  const hash = createHash("sha256").update(factsText).digest("hex");
  const [kept] = await db.select().from(ivyDebriefs).where(eq(ivyDebriefs.eventId, d.eventId)).limit(1);
  const keptDto = kept ? ({ status: "ready", changes: kept.changes, writtenAt: kept.writtenAt.toISOString() } as const) : null;
  if (kept && (kept.factsHash === hash || now.getTime() - kept.writtenAt.getTime() < DAY)) return keptDto!;

  // The title goes into the guard too, so "Design Meetup #15" may be named.
  const allowed = `${d.title}\n${factsText}`;
  try {
    const result = await runTask<{ changes: DebriefChange[] }>(
      "debrief_changes",
      { title: d.title, facts: factsText },
      { workspaceId: scope.workspaceId, userId: scope.userId, check: (out) => checkChanges(allowed, out) },
    );
    const changes = result.output.changes.map((c) => ({ title: c.title.trim(), detail: c.detail.trim() }));
    await db
      .insert(ivyDebriefs)
      .values({ eventId: d.eventId, workspaceId: scope.workspaceId, factsHash: hash, changes, writtenAt: now })
      .onConflictDoUpdate({ target: ivyDebriefs.eventId, set: { factsHash: hash, changes, writtenAt: now } });
    return { status: "ready", changes, writtenAt: now.toISOString() };
  } catch (error) {
    if (error instanceof IvyUnavailable) return keptDto ?? { status: "unavailable", reason: error.reason, message: error.message };
    throw error;
  }
}

/** GET /events/{id}/debrief/words */
export async function eventDebriefWords(ctx: WorkspaceContext, idOrSlug: string, now = new Date()): Promise<DebriefWordsDto> {
  const d = await eventDebrief(ctx, idOrSlug, now);
  if (d.status !== "ready") return { status: "unavailable", reason: "not_enough", message: d.reason };
  return debriefWords({ workspaceId: ctx.workspace.id, userId: ctx.user.id }, d, now);
}

/**
 * Everyone in one of the debrief's groups, for the "Tag who came" and "Tag
 * who didn't come" buttons (POST /ivy/act). Only once the event is over.
 *   came     checked in and didn't cancel (walk-ins too)
 *   no_show  held a place (signed up, not cancelled) and wasn't checked in
 */
export async function debriefGroupIds(ctx: WorkspaceContext, idOrSlug: string, group: "came" | "no_show", now = new Date()): Promise<string[]> {
  const row = await findEventRow(ctx, idOrSlug);
  const end = endOf(row);
  if (!end || end.getTime() > now.getTime()) throw errors.businessRule("event_not_over", "Who came is known once the event is over.");
  if (group === "no_show") {
    const [door] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(registrations)
      .where(and(eq(registrations.eventId, row.id), isNotNull(registrations.checkedInAt)));
    // Nobody scanned in = no door record: that isn't "everyone stayed away".
    if (!door || door.n === 0) throw errors.businessRule("no_door_record", "Nobody was checked in at this event, so Iventis can't tell who didn't come.");
  }
  const rows = await db
    .select({ contactId: registrations.contactId })
    .from(registrations)
    .where(
      group === "came"
        ? and(eq(registrations.eventId, row.id), eq(registrations.status, "registered"), isNotNull(registrations.checkedInAt))
        : and(eq(registrations.eventId, row.id), eq(registrations.status, "registered"), ne(registrations.source, "walk_in"), isNull(registrations.checkedInAt)),
    );
  return rows.map((r) => r.contactId);
}
```

1. **`debriefFor(event, all, now)`** adds what the pure function can't know: the money from `orders` grouped by status (`paid` with the sum of ticket prices, `refunded`, `refund_failed`), the channel labels, and the two tags the buttons add (`Came: …`, `Missed: …`). `money` is null when the event took no payments on its page, so a free event doesn't show "₦0".
2. **`debriefFacts(d)`** writes the numbers as plain facts, the way the organiser reads them (₦450,000, 18:10, 68%). These are **the only numbers** the AI may use. Without a door record, the facts say who came isn't known, and leave arrivals and show rates out.
3. **`checkChanges(allowed, out)`**: exactly three changes, each with a title (≤70) and a detail (≤280), and the number guard (`checkNumbers`, guide 24) over all of them. The event title is added to `allowed`, so "Design Meetup #15" may be named without "15" counting as a made-up number.
4. **`debriefWords(scope, d, now)`**, when to write:
   - kept words whose facts hash matches → return them, no AI call;
   - kept words under a day old, even if the facts changed (a late sync) → return them: a busy day of syncs won't rewrite the words every few minutes;
   - otherwise ask the AI, store the answer (`onConflictDoUpdate`), return it;
   - if the AI is unavailable, return the kept words when there are some, otherwise `{ status: "unavailable", reason, message }`.
   `scope.userId` is null when the daily job writes them (the ledger then has no user).
5. **`debriefGroupIds(ctx, id, group)`** for the tag buttons:
   - before the event is over → 422 `event_not_over`;
   - `no_show` with nobody checked in → 422 `no_door_record`;
   - `came` = checked in and not cancelled (walk-ins too); `no_show` = holds a place, not a walk-in, not checked in.

Then wire the groups into `ivyAct` in `backend/src/services/ivy-ask.ts`:

```ts
// backend/src/services/ivy-ask.ts (part)
/** POST /ivy/act: the organiser clicked "Tag N people" on one of Ivy's cards. */
export async function ivyAct(ctx: WorkspaceContext, input: IvyActInput) {
  // The debrief's groups (after the event) or Guest radar's (before it), worked out again now.
  const ids =
    input.group === "came" || input.group === "no_show"
      ? await debriefGroupIds(ctx, input.eventId, input.group)
      : await radarGroupIds(ctx, input.eventId, input.group);
  if (ids.length === 0) throw errors.businessRule("ivy_group_empty", "Nobody is in that group any more.");
  const [tag] = cleanTags([input.tag]);
  const { updated } = await tagContacts(ctx, { ids, add: [tag!] });
  return { updated, tag: tag!, href: `/contacts?q=${encodeURIComponent(tag!)}` };
}
```

### E3. `ivy-watch.ts`

Create `backend/src/services/ivy-watch.ts`:

```ts
// backend/src/services/ivy-watch.ts
/**
 * Ivy watches (guide 27, D-79): a look at every upcoming event of a
 * workspace, keeping only what needs the organiser (src/insights/watch.ts).
 *
 *   watchWorkspace()   one look: load the history, run the rules, update
 *                      ivy_nudges (new ones in, found again = new numbers,
 *                      no longer found = resolved), record the look.
 *   watchAll()         every workspace, then the debrief's words for events
 *                      that ended in the last week. `npm run ivy:watch`, daily.
 *   GET /ivy/nudges    the open nudges, highest score first. If the last look
 *                      is more than an hour old, Ivy looks again first, so the
 *                      list is never stale even without the daily job.
 *   POST /ivy/nudges/{id}/dismiss   hides one until it resolves and comes back.
 *
 * Nothing here calls an AI model except the debrief's words in watchAll.
 */
import { and, asc, desc, eq, gte, inArray, isNull, lte, notInArray, sql } from "drizzle-orm";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { can } from "../auth/permissions.ts";
import { db } from "../db/client.ts";
import { contacts, events, ivyNudges, ivyWatch, listings, orders, workspace, type NudgeAction } from "../db/schema/index.ts";
import {
  DAY,
  DEBRIEF_DAYS,
  DRAFT_SOON_DAYS,
  debriefNudge,
  draftNudge,
  driftNudge,
  endOf,
  eventNudges,
  hasEnded,
  insightsForEvent,
  refundNudge,
  type Contact,
  type NudgeCandidate,
} from "../insights/index.ts";
import { newId } from "../lib/id.ts";
import type { NudgeDto, NudgesResult } from "../schemas/ivy.ts";
import { listSites } from "./extension.ts";
import { debriefFor, debriefWords } from "./ivy-debrief.ts";
import { loadHistory } from "./insights.ts";
import { platformChecks } from "./pack-checks.ts";

/** Upcoming events further away than this aren't watched yet. */
export const WATCH_DAYS = 60;
/** GET /ivy/nudges looks again when the last look is older than this. */
export const STALE_AFTER = 60 * 60_000;
/** The most nudges the list returns. */
export const MAX_NUDGES = 8;
/** How far back a payment that must be refunded by hand is still worth saying. */
const REFUND_DAYS = 60;

/** Contacts for Guest radar's counts: who unsubscribed matters, names don't (nudges show counts only). */
async function radarContacts(workspaceId: string, ids: string[]): Promise<Map<string, Contact>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: contacts.id, unsubscribedAt: contacts.unsubscribedAt })
    .from(contacts)
    .where(and(eq(contacts.workspaceId, workspaceId), inArray(contacts.id, ids)));
  return new Map(rows.map((c) => [c.id, { name: "", email: "", unsubscribed: c.unsubscribedAt !== null }]));
}

/** What one look finds, before it is stored. Exported for tests. */
export async function findNudges(workspaceId: string, now: Date): Promise<{ candidates: NudgeCandidate[]; upcoming: number }> {
  // Drafts that start soon are loaded too (loadHistory leaves drafts out unless asked).
  const drafts = await db
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.workspaceId, workspaceId), eq(events.status, "draft"), gte(events.startsAt, now), lte(events.startsAt, new Date(now.getTime() + (DRAFT_SOON_DAYS + 1) * DAY))));
  const all = await loadHistory(workspaceId, now, drafts.map((d) => d.id));
  const people = await radarContacts(workspaceId, [...new Set(all.flatMap((e) => e.guests.map((g) => g.contactId)))]);

  const horizon = now.getTime() + WATCH_DAYS * DAY;
  const upcoming = all.filter((e) => e.status === "published" && e.startsAt && !hasEnded(e, now) && e.startsAt.getTime() <= horizon);
  const candidates: NudgeCandidate[] = [];
  for (const e of upcoming) candidates.push(...eventNudges(e, insightsForEvent(e, all, people, now), now));
  for (const e of all) {
    const draft = draftNudge(e, now);
    if (draft) candidates.push(draft);
    const debrief = debriefNudge(e, now);
    if (debrief) candidates.push(debrief);
  }

  // Payments to refund by hand.
  const refunds = await db
    .select({ eventId: orders.eventId, title: events.title, n: sql<number>`count(*)::int` })
    .from(orders)
    .innerJoin(events, eq(events.id, orders.eventId))
    .where(and(eq(orders.workspaceId, workspaceId), eq(orders.status, "refund_failed"), gte(orders.updatedAt, new Date(now.getTime() - REFUND_DAYS * DAY))))
    .groupBy(orders.eventId, events.title);
  for (const r of refunds) {
    const c = refundNudge(r.eventId, r.title, r.n);
    if (c) candidates.push(c);
  }

  // Platforms whose form changed, where the workspace has upcoming events listed.
  const listed = await db
    .select({ platform: listings.platform, eventId: listings.eventId })
    .from(listings)
    .where(and(eq(listings.workspaceId, workspaceId), inArray(listings.status, ["live", "filling"])));
  const upcomingIds = new Set(upcoming.map((e) => e.id));
  const perPlatform = new Map<string, number>();
  for (const l of listed) if (upcomingIds.has(l.eventId)) perPlatform.set(l.platform, (perPlatform.get(l.platform) ?? 0) + 1);
  if (perPlatform.size) {
    const [checks, sites] = await Promise.all([platformChecks(), listSites()]);
    for (const [platform, count] of perPlatform) {
      const check = checks.get(platform);
      if (!check || (check.outcome !== "major" && check.outcome !== "not-recognised")) continue;
      const name = sites.find((s) => s.id === platform)?.name ?? platform;
      const c = driftNudge(platform, name, check.changed.filter((x) => x.outcome !== "minor").map((x) => x.name), count);
      if (c) candidates.push(c);
    }
  }

  return { candidates, upcoming: upcoming.length };
}

/** One look at a workspace: store what it found, resolve what it no longer finds. */
export async function watchWorkspace(workspaceId: string, now = new Date()): Promise<{ events: number; open: number }> {
  const { candidates, upcoming } = await findNudges(workspaceId, now);
  await db.transaction(async (tx) => {
    for (const c of candidates) {
      await tx
        .insert(ivyNudges)
        .values({ id: newId("ivn"), workspaceId, eventId: c.eventId, kind: c.kind, key: c.key, score: c.score, title: c.title, body: c.body, action: c.action, firstSeenAt: now, lastSeenAt: now })
        .onConflictDoUpdate({
          target: [ivyNudges.workspaceId, ivyNudges.key],
          set: {
            score: c.score,
            title: c.title,
            body: c.body,
            action: c.action,
            lastSeenAt: now,
            // A nudge that had resolved and is found again is new: it shows again, even if it was dismissed before.
            firstSeenAt: sql`case when ${ivyNudges.resolvedAt} is null then ${ivyNudges.firstSeenAt} else ${now.toISOString()}::timestamptz end`,
            dismissedAt: sql`case when ${ivyNudges.resolvedAt} is null then ${ivyNudges.dismissedAt} else null end`,
            dismissedBy: sql`case when ${ivyNudges.resolvedAt} is null then ${ivyNudges.dismissedBy} else null end`,
            resolvedAt: null,
          },
        });
    }
    const keys = candidates.map((c) => c.key);
    await tx
      .update(ivyNudges)
      .set({ resolvedAt: now })
      .where(and(eq(ivyNudges.workspaceId, workspaceId), isNull(ivyNudges.resolvedAt), keys.length ? notInArray(ivyNudges.key, keys) : undefined));
  });
  const [open] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(ivyNudges)
    .where(and(eq(ivyNudges.workspaceId, workspaceId), isNull(ivyNudges.resolvedAt), isNull(ivyNudges.dismissedAt)));
  const found = open?.n ?? 0;
  await db
    .insert(ivyWatch)
    .values({ workspaceId, lookedAt: now, events: upcoming, found })
    .onConflictDoUpdate({ target: ivyWatch.workspaceId, set: { lookedAt: now, events: upcoming, found } });
  return { events: upcoming, open: found };
}

/**
 * A nudge's action as this person may use it: tagging people needs
 * contact:write, so without it the action opens Guest radar instead.
 */
function actionFor(ctx: WorkspaceContext, a: NudgeAction): NudgeAction {
  if (a.kind !== "tag_people" || can(ctx.workspace.roles, { contact: ["read", "write"] })) return a;
  return { kind: "open", label: "Open Guest radar", href: `/events/${a.eventId}#ivy-radar` };
}

/** GET /ivy/nudges */
export async function listNudges(ctx: WorkspaceContext, query: { eventId?: string } = {}, now = new Date()): Promise<NudgesResult> {
  const wsId = ctx.workspace.id;
  let [last] = await db.select().from(ivyWatch).where(eq(ivyWatch.workspaceId, wsId)).limit(1);
  if (!last || now.getTime() - last.lookedAt.getTime() > STALE_AFTER) {
    await watchWorkspace(wsId, now);
    [last] = await db.select().from(ivyWatch).where(eq(ivyWatch.workspaceId, wsId)).limit(1);
  }
  const rows = await db
    .select()
    .from(ivyNudges)
    .where(
      and(
        eq(ivyNudges.workspaceId, wsId),
        isNull(ivyNudges.resolvedAt),
        isNull(ivyNudges.dismissedAt),
        query.eventId ? eq(ivyNudges.eventId, query.eventId) : undefined,
      ),
    )
    .orderBy(desc(ivyNudges.score), asc(ivyNudges.firstSeenAt))
    .limit(MAX_NUDGES);
  return {
    lookedAt: last ? last.lookedAt.toISOString() : null,
    events: last?.events ?? 0,
    nudges: rows.map(
      (r): NudgeDto => ({
        id: r.id,
        kind: r.kind as NudgeDto["kind"],
        eventId: r.eventId,
        score: r.score,
        title: r.title,
        body: r.body,
        action: actionFor(ctx, r.action),
        firstSeenAt: r.firstSeenAt.toISOString(),
      }),
    ),
  };
}

/** POST /ivy/nudges/{id}/dismiss */
export async function dismissNudge(ctx: WorkspaceContext, id: string, now = new Date()): Promise<{ dismissed: true }> {
  const [row] = await db
    .update(ivyNudges)
    .set({ dismissedAt: now, dismissedBy: ctx.user.id })
    .where(and(eq(ivyNudges.id, id), eq(ivyNudges.workspaceId, ctx.workspace.id)))
    .returning({ id: ivyNudges.id });
  if (!row) throw errors.notFound("nudge_not_found", "That nudge doesn't exist in this workspace.");
  return { dismissed: true };
}

/**
 * The daily job (`npm run ivy:watch`): every workspace, then the debrief's
 * words for its events that ended in the last week. One workspace failing
 * doesn't stop the others.
 */
export async function watchAll(now = new Date(), log: (line: string) => void = () => {}): Promise<{ workspaces: number; nudges: number; debriefs: number; failed: number }> {
  const all = await db.select({ id: workspace.id, name: workspace.name }).from(workspace).orderBy(asc(workspace.createdAt));
  let nudges = 0;
  let debriefs = 0;
  let failed = 0;
  for (const ws of all) {
    try {
      const r = await watchWorkspace(ws.id, now);
      nudges += r.open;
      const history = await loadHistory(ws.id, now);
      for (const e of history) {
        const end = e.startsAt ? endOf(e) : null;
        if (!end || end.getTime() > now.getTime() || now.getTime() - end.getTime() > DEBRIEF_DAYS * DAY) continue;
        const d = await debriefFor(e, history, now);
        if (d.status !== "ready" || d.turnout.registered === 0) continue;
        const words = await debriefWords({ workspaceId: ws.id, userId: null }, d, now);
        if (words.status === "ready") debriefs++;
      }
      log(`${ws.name}: ${r.events} upcoming, ${r.open} open nudges`);
    } catch (error) {
      failed++;
      log(`${ws.name}: failed (${error instanceof Error ? error.message : String(error)})`);
    }
  }
  return { workspaces: all.length, nudges, debriefs, failed };
}
```

1. **`findNudges(workspaceId, now)`** loads what the rules need:
   - drafts starting within 11 days are passed to `loadHistory` as `extra` (guide 23's `loadHistory` leaves drafts out otherwise);
   - contacts for Guest radar's **counts** only: who unsubscribed matters, names don't (`name: ""`), because a nudge shows counts;
   - "upcoming" = published, not over, starting within `WATCH_DAYS` (60);
   - refunds: `orders` in `refund_failed`, updated in the last 60 days, per event;
   - drift: the workspace's `live`/`filling` listings on upcoming events, per platform, against `platformChecks()` (guide 22). Only `major` and `not-recognised` count; `minor` changes don't need the organiser.
2. **`watchWorkspace(workspaceId, now)`**, in one transaction:
   - **upsert** each candidate on `(workspace_id, key)`: new numbers, `last_seen_at = now`. The three `case when … resolved_at is null` lines mean: if the row had **resolved** and is found again, it's a **new** nudge, so `first_seen_at` restarts and an old dismissal is cleared. While it stays open, a dismissal holds.
   - **resolve** every open row whose key wasn't found this time.
   - then record the look in `ivy_watch`.
3. **`actionFor(ctx, action)`**: tagging people needs `contact: ["read", "write"]`. Door staff get "Open Guest radar" instead, so they never see a button that would fail.
4. **`listNudges(ctx, query, now)`**: if the last look is more than `STALE_AFTER` (an hour) old, or there has never been one, **look first**. So the list is right even if the daily job didn't run. Then the open, not dismissed rows, highest score first, at most 8; with `eventId`, only that event's.
5. **`dismissNudge`**: only within the caller's workspace (another workspace's id is a 404, not a 403, so ids can't be probed).
6. **`watchAll(now, log)`**: every workspace, oldest first. After each look, the debrief words for its events that ended in the last week. One workspace failing is logged and counted, and the others still run.

---

## Part F: endpoints, routes and the daily job

### F1. Endpoints

In `backend/src/api/endpoints/ivy.ts`, replace the schemas import with:

```ts
// backend/src/api/endpoints/ivy.ts (part)
import { z } from "zod";
import { eventParamsSchema } from "../../schemas/event.ts";
import {
  askIvyResultSchema,
  askIvySchema,
  debriefSchema,
  debriefWordsSchema,
  eventPlanResultSchema,
  ivyActResultSchema,
  ivyActSchema,
  nudgesQuerySchema,
  nudgesResultSchema,
  planEventSchema,
  writeCopyResultSchema,
  writeCopySchema,
} from "../../schemas/ivy.ts";
import { defineEndpoint } from "../endpoint.ts";
```

and add at the end:

```ts
// backend/src/api/endpoints/ivy.ts (part)
export const listNudges = defineEndpoint({
  id: "ivy.nudges",
  method: "GET",
  path: "/ivy/nudges",
  summary: "What Ivy noticed",
  description:
    "Ivy watches: once a day (and whenever this is asked and the last look is more than an hour old) Ivy looks at every " +
    "upcoming event in the next 60 days and keeps only what needs the organiser: sign-ups well behind past events, a ticket " +
    "type sold out early or nearly gone, a page with many visits and few sign-ups, fewer people coming than hold a place in " +
    "the last 3 days, many who may not come, a draft that starts soon, a payment to refund by hand, a platform whose form " +
    "changed, a debrief ready. Highest score first, at most 8, dismissed ones left out. Each has one action: a page to open, " +
    "or people to tag (POST /ivy/act). Worked out by Iventis's own code: no AI, free.",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["read"] },
  query: nudgesQuerySchema,
  response: nudgesResultSchema,
});

export const dismissNudge = defineEndpoint({
  id: "ivy.nudges.dismiss",
  method: "POST",
  path: "/ivy/nudges/{id}/dismiss",
  summary: "Hide one of Ivy's nudges",
  description: "Hides the nudge until what it is about clears up; if it comes back later, it shows again.",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["write"] },
  params: z.object({ id: z.string().max(60) }),
  response: z.object({ dismissed: z.literal(true) }),
  successStatus: 200,
});

export const getDebrief = defineEndpoint({
  id: "ivy.debrief",
  method: "GET",
  path: "/events/{id}/debrief",
  summary: "The 60-second debrief of an event",
  description:
    "Once an event is over: turnout (held a place, came, walk-ins, cancellations, no-shows) against what True headcount " +
    "forecast at the start, arrivals per 15 minutes and the busiest 10 minutes at the door, sign-ups and turnout per channel, " +
    "the previous event of the same series, and the money taken on the event page. Worked out by Iventis's own code: no AI. " +
    "Before the event ends the status is \"not_applicable\".",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["read"], guest: ["read"] },
  params: eventParamsSchema,
  response: debriefSchema,
});

export const getDebriefWords = defineEndpoint({
  id: "ivy.debrief.words",
  method: "GET",
  path: "/events/{id}/debrief/words",
  summary: "Three changes for next time",
  description:
    "Three changes for the next event, written by an AI model from the debrief's numbers; any answer with a number that " +
    "isn't in them is thrown away. Written once and kept (again only if the numbers changed and the kept words are more than " +
    "a day old). Does not count towards the workspace's Ivy allowance. When AI isn't available the status is \"unavailable\".",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["read"], guest: ["read"] },
  params: eventParamsSchema,
  response: debriefWordsSchema,
});
```

Register them in `backend/src/api/endpoints/index.ts`, after `writeCopy: ivy.writeCopy,`:

```ts
  listNudges: ivy.listNudges,
  dismissNudge: ivy.dismissNudge,
  getDebrief: ivy.getDebrief,
  getDebriefWords: ivy.getDebriefWords,
```

Permissions, and why:

| Endpoint | Permission | Why |
|---|---|---|
| `GET /ivy/nudges` | event read | door staff see what's coming too; their tag actions become links |
| `POST /ivy/nudges/{id}/dismiss` | event write | hiding something for the whole team is an editor's call |
| `GET /events/{id}/debrief`, `…/words` | event read, guest read | the same as the insights |

Also update `ivyAct`'s description, so the API docs list the new groups and the `event_not_over` and `no_door_record` errors (see the file).

### F2. Routes

```ts
// frontend/src/app/api/v1/ivy/nudges/route.ts
/** GET /api/v1/ivy/nudges: what Ivy noticed, Ivy watches (backend/src/services/ivy-watch.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { listNudges } from "@iventis/backend/services/ivy-watch";

export const GET = handle(endpoints.listNudges, ({ ctx, query }) => listNudges(ctx, query));
```

```ts
// frontend/src/app/api/v1/ivy/nudges/[id]/dismiss/route.ts
/** POST /api/v1/ivy/nudges/{id}/dismiss: hide one of Ivy's nudges (backend/src/services/ivy-watch.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { dismissNudge } from "@iventis/backend/services/ivy-watch";

export const POST = handle(endpoints.dismissNudge, ({ ctx, params }) => dismissNudge(ctx, params.id));
```

```ts
// frontend/src/app/api/v1/events/[id]/debrief/route.ts
/** GET /api/v1/events/{id}/debrief: the 60-second debrief's numbers (backend/src/services/ivy-debrief.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { eventDebrief } from "@iventis/backend/services/ivy-debrief";

export const GET = handle(endpoints.getDebrief, ({ ctx, params }) => eventDebrief(ctx, params.id));
```

```ts
// frontend/src/app/api/v1/events/[id]/debrief/words/route.ts
/** GET /api/v1/events/{id}/debrief/words: three changes for next time (backend/src/services/ivy-debrief.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { eventDebriefWords } from "@iventis/backend/services/ivy-debrief";

export const GET = handle(endpoints.getDebriefWords, ({ ctx, params }) => eventDebriefWords(ctx, params.id));
```

### F3. The daily job

Create `backend/scripts/ivy-watch.ts`:

```ts
// backend/scripts/ivy-watch.ts
/**
 * Ivy watches, the daily job (guide 27). Run from backend/:
 *
 *   npm run ivy:watch            look at every workspace now
 *
 * For each workspace: one look at its upcoming events (the nudges on the
 * dashboard), then the debrief's "three changes for next time" for events
 * that ended in the last week (only if AI keys are set up; otherwise the
 * debrief shows its numbers without them).
 *
 * Run it once a day (locally the "Iventis nightly checks" scheduled task runs
 * it after the form checks; in production a cron job). The app also looks
 * again by itself when someone opens the dashboard and the last look is more
 * than an hour old, so a missed night only delays, never loses, a nudge.
 */
import { pool } from "../src/db/client.ts";
import { watchAll } from "../src/services/ivy-watch.ts";

let code = 0;
try {
  const started = Date.now();
  const r = await watchAll(new Date(), (line) => console.log(`  ${line}`));
  console.log(
    `Ivy looked at ${r.workspaces} ${r.workspaces === 1 ? "workspace" : "workspaces"} in ${((Date.now() - started) / 1000).toFixed(1)}s: ` +
      `${r.nudges} open nudges, ${r.debriefs} debriefs with changes written${r.failed ? `, ${r.failed} failed` : ""}.`,
  );
  if (r.failed) code = 1;
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  code = 1;
}
await pool.end();
process.exitCode = code;
```

It ends with `await pool.end(); process.exitCode = code;` rather than `process.exit(code)`. On Windows, `process.exit` while database sockets are closing crashes Node with `UV_HANDLE_CLOSING` (guide 24's troubleshooting).

Add the scripts. In `backend/package.json`, after `ai:keys`:

```json
"ivy:watch": "node --env-file-if-exists=../.env scripts/ivy-watch.ts"
```

In the root `package.json`, after `packs:check`:

```json
"ivy:watch": "npm run ivy:watch --workspace backend"
```

Run it:

```bash
npm run ivy:watch
#   Lagos Founders Meetup: 4 upcoming, 1 open nudges
# Ivy looked at 1 workspace in 1.0s: 1 open nudges, 0 debriefs with changes written.
```

("0 debriefs" without AI keys is expected.)

**Run it every day.** Locally, add it to the nightly checks script from guide 22 (`%USERPROFILE%\.iventis-checks\run-nightly.cmd`), **after** the form checks so drift is fresh:

```bat
rem Ivy watches (guide 27): one look at every workspace, after the form checks so drift is fresh.
call npm run ivy:watch >> "%USERPROFILE%\.iventis-checks\checks.log" 2>&1
```

`call` matters in a `.cmd` file: without it, the script would stop after the first `npm` command. In production, add a daily cron job (`0 6 * * * cd /srv/iventis && npm run ivy:watch`; 06:00 is 07:00 in Lagos, before organisers start their day). Even without the job, opening the dashboard looks again when the last look is over an hour old.

---

## Part G: the frontend

### G1. The nudge list (client component)

Create `frontend/src/components/app/ivy-nudges.tsx`:

```tsx
// frontend/src/components/app/ivy-nudges.tsx
"use client";
/**
 * Ivy watches: the list of what Ivy noticed (GET /ivy/nudges, guide 27).
 * Each nudge has one action: a link, or "tag these people", which changes
 * nothing until the organiser confirms (POST /ivy/act). × hides a nudge
 * until what it's about clears up (POST /ivy/nudges/{id}/dismiss).
 *
 * The list arrives from the server component that renders it (dashboard or
 * event page); this part only handles the clicks.
 */
import Link from "next/link";
import { useState } from "react";
import type { IvyActResult, NudgeDto } from "@iventis/backend/schemas/ivy";
import { api, ApiError } from "@/lib/api";

const KIND_ICON: Record<NudgeDto["kind"], string> = {
  refund_by_hand: "fa-regular fa-money-bill-transfer",
  not_published: "fa-regular fa-file-pen",
  pace_behind: "fa-regular fa-chart-line-down",
  tickets_low: "fa-regular fa-ticket",
  doors_soon: "fa-regular fa-door-open",
  page_leaky: "fa-regular fa-browser",
  doubtful: "fa-regular fa-user-clock",
  debrief_ready: "fa-regular fa-clipboard-list-check",
  listing_drift: "fa-regular fa-puzzle-piece",
};

/** Above this score a nudge is marked as needing attention first. */
const URGENT = 80;

export function NudgeList({ nudges, canDismiss }: { nudges: NudgeDto[]; canDismiss: boolean }) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const shown = nudges.filter((n) => !hidden.has(n.id));
  async function dismiss(id: string) {
    setHidden((h) => new Set(h).add(id));
    try {
      await api(`/ivy/nudges/${id}/dismiss`, { method: "POST" });
    } catch {
      setHidden((h) => {
        const next = new Set(h);
        next.delete(id);
        return next;
      });
    }
  }
  if (shown.length === 0) {
    return (
      <p className="mt-4 flex items-center gap-2 rounded-2xl bg-paper px-4 py-3 text-sm text-ink-500">
        <i className="fa-regular fa-circle-check text-brand-600" />
        Nothing else needs you right now.
      </p>
    );
  }
  return (
    <ul className="mt-4 grid gap-3 lg:grid-cols-2">
      {shown.map((n) => (
        <li key={n.id} data-nudge={n.kind} className="relative flex gap-4 rounded-3xl bg-white p-5 ring-1 ring-forest-900/10">
          <span className={`grid size-10 shrink-0 place-items-center rounded-2xl ${n.score >= URGENT ? "bg-gold-100 text-gold-700" : "bg-brand-50 text-brand-700"}`}>
            <i className={KIND_ICON[n.kind]} />
          </span>
          <div className="min-w-0 flex-1 pr-6">
            <p className="font-semibold leading-snug text-forest-900">{n.title}</p>
            <p className="mt-1 text-sm leading-relaxed text-ink-500">{n.body}</p>
            <div className="mt-3">
              {n.action.kind === "open" ? (
                <Link href={n.action.href} className="inline-flex items-center gap-2 rounded-full bg-forest-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-forest-800">
                  {n.action.label}
                  <i className="fa-regular fa-arrow-right text-gold-400" />
                </Link>
              ) : (
                <TagAction action={n.action} />
              )}
            </div>
          </div>
          {canDismiss && (
            <button
              type="button"
              onClick={() => void dismiss(n.id)}
              aria-label={`Hide "${n.title}"`}
              data-tip="Hide until this changes"
              className="absolute right-3 top-3 grid size-8 place-items-center rounded-full text-ink-300 transition hover:bg-paper hover:text-ink-700"
            >
              <i className="fa-regular fa-xmark" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Tag people: offer → confirm → done (with a link to them in Contacts). */
export function TagAction({
  action,
  tone = "dark",
}: {
  action: { label: string; eventId: string; group: string; tag: string; count: number };
  tone?: "dark" | "light";
}) {
  const [state, setState] = useState<{ step: "offer" | "confirm" | "working" | "done" | "failed"; result?: IvyActResult; message?: string }>({ step: "offer" });
  async function run() {
    setState({ step: "working" });
    try {
      const result = await api<IvyActResult>("/ivy/act", { method: "POST", body: { kind: "tag_people", eventId: action.eventId, group: action.group, tag: action.tag } });
      setState({ step: "done", result });
    } catch (err) {
      setState({ step: "failed", message: err instanceof ApiError ? err.message : "That didn't work. Please try again." });
    }
  }
  const solid =
    tone === "dark"
      ? "inline-flex items-center gap-2 rounded-full bg-forest-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-forest-800 disabled:opacity-50"
      : "inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-semibold text-forest-900 ring-1 ring-forest-900/15 transition hover:ring-forest-900/40 disabled:opacity-50";
  if (state.step === "done") {
    return (
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-forest-900">
        <span>
          <i className="fa-solid fa-circle-check mr-1.5 text-brand-600" />
          Tagged {state.result!.updated} &ldquo;{state.result!.tag}&rdquo;
        </span>
        <Link href={state.result!.href} className="font-semibold text-brand-600 hover:text-brand-700">
          Open in Contacts
        </Link>
      </p>
    );
  }
  if (state.step === "confirm" || state.step === "working") {
    return (
      <div className="flex flex-nowrap items-center gap-2">
        <button type="button" onClick={() => void run()} disabled={state.step === "working"} className={solid}>
          <i className={`fa-regular fa-check ${tone === "dark" ? "text-gold-400" : "text-brand-600"}`} />
          {state.step === "working" ? "Tagging…" : `Tag ${action.count} as "${action.tag}"`}
        </button>
        <button type="button" onClick={() => setState({ step: "offer" })} disabled={state.step === "working"} className="whitespace-nowrap px-2 text-xs font-semibold text-ink-500 hover:text-forest-900">
          Cancel
        </button>
      </div>
    );
  }
  return (
    <div>
      <button type="button" onClick={() => setState({ step: "confirm" })} className={solid}>
        <i className={`fa-regular fa-tags ${tone === "dark" ? "text-gold-400" : "text-brand-600"}`} />
        {action.label}
      </button>
      {state.step === "failed" && <p className="mt-2 text-xs text-gold-700">{state.message}</p>}
    </div>
  );
}
```

- **`NudgeList`** hides a nudge as soon as × is pressed, then calls the API. If the call fails, it shows the nudge again (an optimistic update).
- **`TagAction`** has three steps: offer ("Tag 58 people to invite") → confirm (the button says the tag in full: `Tag 58 as "Invite: Design Meetup #14"`, with a Cancel next to it, in one row) → done ("Tagged 58 … Open in Contacts"). Nothing changes before the confirm click. `POST /ivy/act` works the group out again at that moment, so the count on the card is only what Ivy saw at its last look. `tone="light"` is the white version used inside the debrief's grey band.
- Icons per kind come from Font Awesome (already loaded by the app). A nudge scoring 80 or more gets a gold icon tile, the others brand green.
- Colours: only the palette's own tokens (`frontend/tailwind.config.ts`). **There is no `ink-50`**: the light neutral is `paper` (`bg-paper`). A class with a colour that isn't in the palette is silently dropped by Tailwind, and the tile has no background.

### G2. "Ivy is watching" (server component)

Create `frontend/src/components/app/ivy-watching.tsx`:

```tsx
// frontend/src/components/app/ivy-watching.tsx
/**
 * "Ivy is watching" (guide 27): what Ivy's daily look found, on the dashboard
 * (every event) and on an event's page (that event only). A server component:
 * it reads the list straight from the service (which looks again first if the
 * last look is over an hour old), and NudgeList handles the clicks.
 *
 * On the dashboard it always shows, with a quiet line when nothing needs the
 * organiser; on an event page it shows only when there is something.
 */
import type { WorkspaceContext } from "@iventis/backend/api";
import { can } from "@iventis/backend/auth/permissions";
import { listNudges } from "@iventis/backend/services/ivy-watch";
import { NudgeList } from "./ivy-nudges";

export async function IvyWatching({ ctx, eventId, timezone }: { ctx: WorkspaceContext; eventId?: string; timezone: string }) {
  const result = await listNudges(ctx, eventId ? { eventId } : {});
  if (eventId && result.nudges.length === 0) return null;
  const looked = result.lookedAt
    ? new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(result.lookedAt))
    : null;
  const count = result.nudges.length;
  return (
    <section id="ivy-watching" aria-labelledby="ivy-watching-title" className="mt-6 scroll-mt-40">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="grid size-9 place-items-center rounded-xl bg-forest-900 text-gold-400">
            <i className="fa-solid fa-eye" />
          </span>
          <div>
            <h2 id="ivy-watching-title" className="text-lg font-bold leading-tight text-forest-900">
              {eventId ? "Ivy noticed" : count ? `Ivy noticed ${count} ${count === 1 ? "thing" : "things"}` : "Ivy is watching"}
            </h2>
            <p className="text-xs text-ink-500">
              {looked
                ? `Looked at ${eventId ? "this event" : `your ${result.events} upcoming ${result.events === 1 ? "event" : "events"}`} at ${looked}. Worked out from your own events, no AI.`
                : "Ivy looks at every upcoming event once a day."}
            </p>
          </div>
        </div>
      </div>
      <NudgeList nudges={result.nudges} canDismiss={can(ctx.workspace.roles, { event: ["write"] })} />
    </section>
  );
}

export function IvyWatchingLoading() {
  return <div aria-hidden="true" className="mt-6 h-[150px] animate-pulse rounded-3xl bg-forest-950/5" />;
}
```

It calls the service directly (a server component, like the event page's insights), so there's no extra request from the browser. On an event page it renders **nothing** when there's nothing to say; on the dashboard it always shows, with "Nothing else needs you right now."

### G3. The dashboard

In `frontend/src/app/(app)/dashboard/page.tsx`:

1. Import it:
   ```ts
   import { IvyWatching, IvyWatchingLoading } from "@/components/app/ivy-watching";
   ```
2. In `LiveDashboard`, pass it to `<Dashboard>` as a prop, streamed in under `Suspense` so the numbers above never wait for it:

```tsx
// frontend/src/app/(app)/dashboard/page.tsx (part)
    <Dashboard
      data={data}
      firstName={firstName}
      workspaceSlug={workspace?.slug ?? ""}
      canCreate={roleCan(ctx.workspace.roles, { event: ["write"] })}
      ivy={
        // Ivy watches (guide 27): streamed in, so the numbers above never wait for it.
        <Suspense fallback={<IvyWatchingLoading />}>
          <IvyWatching ctx={ctx} timezone={data.timezone} />
        </Suspense>
      }
    />
```

3. Add `ivy` to `Dashboard`'s props (`ivy: ReactNode;`, with the comment `/** What Ivy noticed (Ivy watches). */`) and place it right after the KPI row:

```tsx
// frontend/src/app/(app)/dashboard/page.tsx (part)
        {/* ============ <IvyWatching /> ============ */}
        {ivy}
```

### G4. The debrief

Create `frontend/src/components/app/ivy-debrief.tsx`:

```tsx
// frontend/src/components/app/ivy-debrief.tsx
/**
 * The 60-second debrief (guide 27, D-79), on a past event's page: what
 * happened, read in a minute. Server components:
 *
 *   IvyDebrief       the numbers (GET /events/{id}/debrief): turnout against
 *                    the forecast, arrivals per 15 minutes, channels, the one
 *                    before, money, and buttons to tag who came and who didn't.
 *   DebriefChanges   "three changes for next time", written by AI and kept;
 *                    streamed in under Suspense so the numbers never wait.
 */
import { Suspense } from "react";
import type { WorkspaceContext } from "@iventis/backend/api";
import { can } from "@iventis/backend/auth/permissions";
import type { DebriefDto } from "@iventis/backend/schemas/ivy";
import { debriefWords, eventDebrief } from "@iventis/backend/services/ivy-debrief";
import { money } from "@/lib/event-format";
import { TagAction } from "./ivy-nudges";

type Ready = Extract<DebriefDto, { status: "ready" }>;
const n = (x: number) => x.toLocaleString("en-GB");

const VERDICT = {
  inside: { text: "Inside the forecast", className: "bg-brand-50 text-brand-700" },
  above: { text: "More than forecast", className: "bg-brand-50 text-brand-700" },
  below: { text: "Fewer than forecast", className: "bg-gold-100 text-gold-700" },
} as const;

export async function IvyDebrief({ ctx, eventId }: { ctx: WorkspaceContext; eventId: string }) {
  const d = await eventDebrief(ctx, eventId);
  if (d.status !== "ready") return null;
  const t = d.turnout;
  const canTag = can(ctx.workspace.roles, { contact: ["read", "write"] });
  const door = d.arrivals !== null;

  return (
    <section id="debrief" aria-labelledby="debrief-title" className="mt-6 scroll-mt-40 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-2xl bg-forest-900 text-gold-400">
            <i className="fa-solid fa-stopwatch" />
          </span>
          <div>
            <h2 id="debrief-title" className="text-xl font-bold text-forest-900">
              The 60-second debrief
            </h2>
            <p className="text-sm text-ink-500">From your own records. Every number is worked out by Iventis.</p>
          </div>
        </div>
      </div>

      {/* Turnout */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Tile label="Came">
          {door ? (
            <>
              <Big>
                {n(t.came)}
                <span className="text-lg font-semibold text-ink-500"> of {n(t.registered)}</span>
              </Big>
              <Small>{t.showRate}% of those holding a place</Small>
            </>
          ) : (
            <>
              <Big>{n(t.registered)}</Big>
              <Small>signed up; nobody was checked in, so who came isn&apos;t known</Small>
            </>
          )}
        </Tile>
        <Tile label="Forecast at the start">
          {d.forecast ? (
            <>
              <Big>
                {n(d.forecast.low)}–{n(d.forecast.high)}
              </Big>
              <span className={`mt-2 inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${VERDICT[d.forecast.verdict].className}`}>{VERDICT[d.forecast.verdict].text}</span>
            </>
          ) : (
            <>
              <Big>—</Big>
              <Small>Needs 3 past events with check-ins</Small>
            </>
          )}
        </Tile>
        <Tile label={door ? "Didn't come" : "Cancelled"}>
          <Big>{n(door ? t.noShows : t.cancelled)}</Big>
          <Small>
            {door
              ? [t.walkIns ? `${n(t.walkIns)} walk-ins` : null, t.cancelled ? `${n(t.cancelled)} cancelled before` : null].filter(Boolean).join(" · ") || "No walk-ins or cancellations"
              : "before the event"}
          </Small>
        </Tile>
        <Tile label="Taken on your page">
          {d.money ? (
            <>
              <Big>{money(d.money.paidMinor, d.money.currency, false)}</Big>
              <Small>
                {n(d.money.paidTickets)} paid {d.money.paidTickets === 1 ? "ticket" : "tickets"}
                {d.money.refunded ? ` · ${n(d.money.refunded)} refunded` : ""}
                {d.money.refundFailed ? ` · ${n(d.money.refundFailed)} to refund by hand` : ""}
              </Small>
            </>
          ) : (
            <>
              <Big>—</Big>
              <Small>No payments on the event page</Small>
            </>
          )}
        </Tile>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.3fr_1fr] [&>*]:min-w-0">
        {d.arrivals ? <Arrivals a={d.arrivals} /> : <div className="hidden xl:block" />}
        <Channels d={d} door={door} />
      </div>

      {d.previous && (
        <p className="mt-5 text-sm text-ink-500">
          <i className="fa-regular fa-clock-rotate-left mr-2 text-ink-300" />
          Last time, at <a href={`/events/${d.previous.id}#debrief`} className="font-semibold text-forest-900 hover:text-brand-700">{d.previous.title}</a>, {n(d.previous.registered)} held a place
          {door ? ` and ${n(d.previous.came)} came (${d.previous.showRate}%)` : ""}.
        </p>
      )}

      {/* Follow up: tag who came and who didn't, ready for a thank-you or a "we missed you" */}
      {door && canTag && (
        <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl bg-paper p-4">
          <p className="min-w-0 flex-1 basis-64 text-sm text-forest-900">
            <span className="font-semibold">Follow up.</span> Tag the people so your thank-you and &ldquo;we missed you&rdquo; reach the right ones.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <TagAction tone="light" action={{ label: `Tag ${n(t.came + t.walkIns)} who came`, eventId: d.eventId, group: "came", tag: d.tags.came, count: t.came + t.walkIns }} />
            {t.noShows > 0 && <TagAction tone="light" action={{ label: `Tag ${n(t.noShows)} who didn't come`, eventId: d.eventId, group: "no_show", tag: d.tags.noShow, count: t.noShows }} />}
          </div>
        </div>
      )}

      <Suspense fallback={<div aria-hidden="true" className="mt-6 h-[150px] animate-pulse rounded-3xl bg-gold-100/70" />}>
        <DebriefChanges ctx={ctx} d={d} />
      </Suspense>
    </section>
  );
}

function Tile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-3xl bg-paper p-5">
      <p className="text-sm text-ink-500">{label}</p>
      {children}
    </div>
  );
}
const Big = ({ children }: { children: React.ReactNode }) => <p className="mt-2 font-display text-3xl font-bold text-forest-900">{children}</p>;
const Small = ({ children }: { children: React.ReactNode }) => <p className="mt-1 text-xs text-ink-500">{children}</p>;

/** Check-ins per 15 minutes: one series, so no legend; each bar's number on hover, the busiest stretch in words. */
function Arrivals({ a }: { a: NonNullable<Ready["arrivals"]> }) {
  const top = Math.max(1, ...a.slots.map((s) => s.count));
  const last = a.slots.length - 1;
  const late = a.medianLateMinutes > 0 ? `${a.medianLateMinutes} min after the start` : a.medianLateMinutes < 0 ? `${-a.medianLateMinutes} min before the start` : "right at the start";
  return (
    <div>
      <h3 className="font-semibold text-forest-900">When people arrived</h3>
      <p className="text-sm text-ink-500">
        Busiest {a.busiest.from}–{a.busiest.to}: {n(a.busiest.count)} check-ins in 10 minutes
        {a.scanners ? ` with ${a.scanners} on the door` : ""}. The typical guest came {late}.
      </p>
      <div className="mt-4 flex h-40 items-end gap-[2px] border-b border-ink-100" role="img" aria-label={`Check-ins per 15 minutes: ${a.slots.map((s) => `${s.label} ${s.count}`).join(", ")}`}>
        {a.slots.map((s, i) => (
          <div key={s.label} className="flex h-full flex-1 items-end" data-tip={`${i === 0 ? `Until ${a.slots[1]?.label ?? s.label}` : i === last ? `From ${s.label}` : `${s.label}–${a.slots[i + 1]!.label}`}: ${n(s.count)} check-ins`}>
            <div className="w-full rounded-t-[4px] bg-brand-500 transition hover:bg-brand-600" style={{ height: `${Math.max(s.count ? 3 : 0, (s.count / top) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-[2px] text-[11px] text-ink-500">
        {a.slots.map((s, i) => (
          <span key={s.label} className="flex-1 text-center">
            {i % 2 === 0 ? s.label : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

function Channels({ d, door }: { d: Ready; door: boolean }) {
  if (d.channels.length === 0) return null;
  return (
    <div>
      <h3 className="font-semibold text-forest-900">Where they came from</h3>
      <table className="mt-3 w-full text-left text-sm">
        <thead className="text-xs uppercase tracking-wider text-ink-500">
          <tr className="border-b border-ink-100">
            <th className="pb-2 font-medium">Channel</th>
            <th className="pb-2 text-right font-medium">Signed up</th>
            {door && <th className="pb-2 text-right font-medium">Came</th>}
          </tr>
        </thead>
        <tbody>
          {d.channels.map((c) => (
            <tr key={c.channel} className="border-b border-ink-100 last:border-0">
              <td className="py-2.5 font-medium text-forest-900">{c.label.charAt(0).toUpperCase() + c.label.slice(1)}</td>
              <td className="py-2.5 text-right tabular-nums text-forest-900">{n(c.signups)}</td>
              {door && (
                <td className="py-2.5 text-right tabular-nums text-forest-900">
                  {n(c.came)} <span className="text-ink-500">({c.showRate}%)</span>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "Three changes for next time": the kept AI words, or new ones. Quietly absent when AI isn't set up. */
async function DebriefChanges({ ctx, d }: { ctx: WorkspaceContext; d: Ready }) {
  const words = await debriefWords({ workspaceId: ctx.workspace.id, userId: ctx.user.id }, d);
  if (words.status !== "ready") {
    if (words.reason !== "all_failed" && words.reason !== "over_budget") return null;
    return (
      <p className="mt-6 flex items-center gap-2 text-sm text-ink-500">
        <i className="fa-regular fa-pen-slash text-ink-300" />
        {words.message} The numbers above are complete without it.
      </p>
    );
  }
  return (
    <article className="mt-6 rounded-[24px] bg-gold-100 p-6 ring-1 ring-gold-300">
      <p className="text-xs font-semibold uppercase tracking-wider text-gold-700">
        <i className="fa-solid fa-sparkles mr-1.5" />
        Three changes for next time
      </p>
      <ol className="mt-3 grid gap-4 md:grid-cols-3">
        {words.changes.map((c, i) => (
          <li key={i} className="flex gap-3">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-forest-900 text-xs font-bold text-gold-400">{i + 1}</span>
            <div>
              <p className="font-semibold leading-snug text-forest-900">{c.title}</p>
              <p className="mt-1 text-sm leading-relaxed text-forest-900/80">{c.detail}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-xs text-ink-500">
        <i className="fa-regular fa-shield-check mr-1 text-brand-600" />
        Written by AI from the numbers above. Every number is checked against them.
      </p>
    </article>
  );
}
```

How the UI was built, piece by piece:

- **The frame** matches the event page's other sections: a white card `rounded-[28px]` with a thin `ring-forest-900/10`, an icon tile in `forest-900` with a gold icon, an `h2` and a one-line subtitle. `id="debrief"` with `scroll-mt-40` so the nudge's `#debrief` link lands below the sticky tabs.
- **Four tiles** in a `grid-cols-2 … xl:grid-cols-4` grid (two by two on phones, one row on wide screens), each `bg-paper rounded-3xl`: a label, a big `font-display` number, a small line. The forecast tile has a pill: brand green when the turnout landed inside or above the range, gold when it was below (gold is the palette's "pay attention" colour; red is kept for errors).
- **The arrivals chart** is plain HTML, no chart library: one flex row of bars 2px apart (`gap-[2px]`), each bar's height a percentage of the tallest, with 4px rounded tops (`rounded-t-[4px]`) on the baseline. One series, so there's no legend. The busiest stretch is said in words above the chart. Each bar has a `data-tip` (the app's one shared tooltip, `components/ui/Tooltip.tsx`) with its exact count, the whole chart has an `aria-label` listing every bar for screen readers, and every other time is labelled under it so the labels never collide.
- **Channels** is a small table (the numbers right-aligned with `tabular-nums` so they line up). The "Came" column is only shown with a door record.
- **Follow up** is a `bg-paper` band with the two `TagAction` buttons **in one row** (`flex-wrap` only wraps on narrow screens). It's only shown with a door record and to people who may tag contacts.
- **Three changes** are a separate async component under their own `Suspense`, so the numbers show at once and the AI's words stream in. When AI isn't set up (or is paused) nothing shows: the numbers are complete without it. When every key failed, one quiet line says so. The words sit on `gold-100`, the same as Ivy's read, so the organiser learns that gold = written by AI from our numbers.

### G5. The event page

In `frontend/src/app/(app)/events/[id]/page.tsx`:

1. Imports:
   ```ts
   import { IvyDebrief } from "@/components/app/ivy-debrief";
   import { IvyWatching } from "@/components/app/ivy-watching";
   ```
2. Two more props for `<Detail>`, after `brief={…}`. The insights are only loaded for events still to come (`insights` is null for past ones), so that one value decides which of the two shows:

```tsx
// frontend/src/app/(app)/events/[id]/page.tsx (part)
      watching={
        // What Ivy's daily look noticed about this event (guide 27); nothing when there's nothing.
        insights && (
          <Suspense fallback={null}>
            <IvyWatching ctx={ctx} eventId={event.id} timezone={event.timezone} />
          </Suspense>
        )
      }
      debrief={
        // The 60-second debrief once it's over (guide 27).
        !insights && event.status !== "draft" && (
          <Suspense fallback={<div aria-hidden="true" className="mt-6 h-[420px] animate-pulse rounded-[28px] bg-forest-950/5" />}>
            <IvyDebrief ctx={ctx} eventId={event.id} />
          </Suspense>
        )
      }
```

3. Add them to `DetailProps` (`watching: ReactNode;` and `debrief: ReactNode;`, with a comment each) and to `Detail`'s parameters, then render both just before the insight cards:

```tsx
{watching}
{debrief}
{insights && (
  <IvyInsights
```

---

## Part H: tests

Create `backend/tests/ivy-watch.test.ts`:

```ts
// backend/tests/ivy-watch.test.ts
/**
 * Ivy watches and the 60-second debrief (guide 27): each nudge rule at its
 * threshold, the debrief's numbers on a made-up history, a look's life in the
 * database (stored, updated, dismissed, resolved, back again), who sees which
 * action, tagging who came and who didn't, and the debrief's AI words with
 * the number guard against the stand-in provider.
 */
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { aiCalls, aiCredentials, events as eventsTable, ivyDebriefs, ivyNudges, ivyWatch, registrations } from "../src/db/schema/index.ts";
import { addKey } from "../src/ai/keys.ts";
import {
  DAY,
  MINUTE,
  debriefNudge,
  debriefOf,
  draftNudge,
  eventNudges,
  refundNudge,
  tagFor,
  type EventInsights,
  type HistoryEvent,
  type HistoryGuest,
} from "../src/insights/index.ts";
import * as events from "../src/services/events.ts";
import * as guestsService from "../src/services/guests.ts";
import { checkChanges, debriefWords } from "../src/services/ivy-debrief.ts";
import * as ivyAsk from "../src/services/ivy-ask.ts";
import * as ivyDebrief from "../src/services/ivy-debrief.ts";
import * as watch from "../src/services/ivy-watch.ts";
import type { DebriefDto } from "../src/schemas/ivy.ts";
import { fakeAi, fakeUrl } from "./fake-ai.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

// ------------------------------------------------------------ made-up events

const NOW = new Date("2026-12-24T09:00:00Z");
let seq = 0;

function guest(startsAt: Date, over: Partial<HistoryGuest> = {}): HistoryGuest {
  return {
    contactId: `con_${++seq}`,
    registeredAt: new Date(startsAt.getTime() - 10 * DAY),
    status: "registered",
    cancelledAt: null,
    checkedInAt: null,
    checkedInBy: null,
    ticketTypeId: null,
    priceMinor: 0,
    source: "page",
    channel: null,
    ...over,
  };
}

function ev(id: string, startsAt: Date, over: Partial<HistoryEvent> = {}): HistoryEvent {
  return {
    id,
    title: id,
    category: "meetup",
    format: "in_person",
    status: "published",
    startsAt,
    endsAt: new Date(startsAt.getTime() + 3 * 3_600_000),
    timezone: "Africa/Lagos",
    currency: "NGN",
    absorbFees: false,
    publishedAt: null,
    tickets: [],
    guests: [],
    views: [],
    ...over,
  };
}

/** Insights where nothing is ready, to switch on one at a time. */
function quiet(): EventInsights {
  const notEnough = { status: "not_enough" as const, have: 0, need: 3, reason: "" };
  return {
    headcount: notEnough,
    pace: notEnough,
    door: notEnough,
    radar: null,
    tickets: { status: "ready", findings: [], fees: [], currency: "NGN", payday: null, nextPayday: null, pastEvents: 0 },
    notes: [],
  } as EventInsights;
}

const pace = (changePct: number, daysLeft: number, page: { visits: number; signups: number; rate: number; comparedRate: number | null } | null = null) =>
  ({
    status: "ready",
    daysLeft,
    signups: 40,
    verdict: changePct <= -15 ? "behind" : changePct >= 15 ? "ahead" : "on_track",
    compared: { id: "evt_prev", title: "Design Meetup #13", atThisPoint: 80, final: 140, changePct },
    projected: 80,
    projectedLow: 70,
    projectedHigh: 90,
    capacity: null,
    page,
    differences: [],
    basis: { events: [] },
  }) as EventInsights["pace"];

const radar = (regulars: number, doubtful: number) =>
  ({
    status: "ready",
    regulars: { count: regulars, people: [] },
    quiet: null,
    similar: null,
    doubtful: { count: doubtful, people: [] },
    events: 3,
  }) as EventInsights["radar"];

const kinds = (list: { kind: string }[]) => list.map((c) => c.kind);

describe("the nudge rules", () => {
  const soon = new Date(NOW.getTime() + 10 * DAY);

  it("speaks up about pace only when well behind and close enough, and offers to tag the regulars", () => {
    const e = ev("Design Meetup #14", soon);
    const behind = eventNudges(e, { ...quiet(), pace: pace(-50, 10), radar: radar(58, 0) }, NOW);
    expect(kinds(behind)).toEqual(["pace_behind"]);
    expect(behind[0]!.body).toContain('"Design Meetup #13" had 80 at this point and ended with 140');
    expect(behind[0]!.action).toMatchObject({ kind: "tag_people", group: "regulars", count: 58, tag: "Invite: Design Meetup #14" });
    expect(eventNudges(e, { ...quiet(), pace: pace(-10, 10) }, NOW)).toEqual([]); // within the band
    expect(eventNudges(e, { ...quiet(), pace: pace(-50, 40) }, NOW)).toEqual([]); // too far out to worry
    // Without regulars to invite, the action opens Pace check.
    expect(eventNudges(e, { ...quiet(), pace: pace(-50, 10), radar: radar(0, 0) }, NOW)[0]!.action).toMatchObject({ kind: "open", href: "/events/Design Meetup #14#ivy-pace" });
  });

  it("speaks up about a ticket type 90% gone, or sold out while people are still looking", () => {
    const tiers = [
      { id: "tkt_a", name: "Early bird", priceMinor: 500000, capacity: 50, salesStart: null, salesEnd: null, hidden: false },
      { id: "tkt_b", name: "Regular", priceMinor: 800000, capacity: 100, salesStart: null, salesEnd: null, hidden: false },
      { id: "tkt_c", name: "Crew", priceMinor: 0, capacity: 5, salesStart: null, salesEnd: null, hidden: true },
    ];
    const g = (ticketTypeId: string, count: number) => Array.from({ length: count }, () => guest(soon, { ticketTypeId }));
    const e = ev("Lagos Product Summit", soon, { tickets: tiers, guests: [...g("tkt_a", 50), ...g("tkt_b", 92), ...g("tkt_c", 5)] });
    const found = eventNudges(e, quiet(), NOW);
    expect(found.map((c) => c.title)).toEqual(["Early bird is sold out for Lagos Product Summit", "Regular tickets are nearly gone"]);
    expect(found[1]!.body).toBe("92 of 100 Regular places are taken for Lagos Product Summit, which is in 10 days.");
    // Sold out the day before is good news, not a nudge.
    const tomorrow = new Date(NOW.getTime() + DAY);
    expect(eventNudges(ev("x", tomorrow, { tickets: [tiers[0]!], guests: g("tkt_a", 50) }), quiet(), NOW)).toEqual([]);
  });

  it("speaks up about a page that converts far worse than the compared event", () => {
    const e = ev("Lagos Product Summit", soon);
    const leaky = eventNudges(e, { ...quiet(), pace: pace(0, 10, { visits: 2648, signups: 188, rate: 7.1, comparedRate: 15.5 }) }, NOW);
    expect(kinds(leaky)).toEqual(["page_leaky"]);
    expect(leaky[0]!.body).toContain("2,648 visits and 188 sign-ups (7.1% of visits)");
    expect(eventNudges(e, { ...quiet(), pace: pace(0, 10, { visits: 2648, signups: 300, rate: 11.3, comparedRate: 15.5 }) }, NOW)).toEqual([]);
    expect(eventNudges(e, { ...quiet(), pace: pace(0, 10, { visits: 80, signups: 1, rate: 1.3, comparedRate: 15.5 }) }, NOW)).toEqual([]); // too few visits to say
  });

  it("in the last 3 days, says what to plan for when far fewer will come than hold a place", () => {
    const in2 = new Date(NOW.getTime() + 2 * DAY);
    const headcount = { status: "ready", registered: 412, expected: 312, low: 301, high: 325, planFor: 325, showRate: 75.7, segments: [], lastEvent: null, basis: { events: [], guests: 0 } } as EventInsights["headcount"];
    const door = { status: "ready", peakStaff: 2, rush: { from: "08:40", to: "09:30" } } as unknown as EventInsights["door"];
    const found = eventNudges(ev("Lagos Tech Breakfast", in2), { ...quiet(), headcount, door }, NOW);
    expect(found[0]).toMatchObject({ kind: "doors_soon", title: "Plan for 325, not 412" });
    expect(found[0]!.body).toBe("Lagos Tech Breakfast is in 2 days. From your past events, 301 to 325 of the 412 people holding a place will come. Have 2 people on the door from 08:40.");
    expect(eventNudges(ev("x", soon), { ...quiet(), headcount, door }, NOW)).toEqual([]); // 10 days out: the card is enough
  });

  it("offers to tag the people who may not come in the last week", () => {
    const in5 = new Date(NOW.getTime() + 5 * DAY);
    const found = eventNudges(ev("Design Meetup #14", in5), { ...quiet(), radar: radar(0, 12) }, NOW);
    expect(found[0]!.action).toMatchObject({ kind: "tag_people", group: "doubtful", count: 12, tag: "Still coming: Design Meetup…" }); // 31 characters cut to fit a tag
    expect(eventNudges(ev("x", in5), { ...quiet(), radar: radar(0, 9) }, NOW)).toEqual([]);
  });

  it("nudges about drafts that start soon, debriefs just ended, and refunds to do by hand", () => {
    expect(draftNudge(ev("Founders Dinner", new Date(NOW.getTime() + 4 * DAY), { status: "draft" }), NOW)).toMatchObject({ kind: "not_published", score: 78 });
    expect(draftNudge(ev("x", new Date(NOW.getTime() + 20 * DAY), { status: "draft" }), NOW)).toBeNull();
    expect(draftNudge(ev("x", new Date(NOW.getTime() + 4 * DAY)), NOW)).toBeNull(); // published

    const ended = new Date(NOW.getTime() - 2 * DAY);
    const people = [...Array.from({ length: 6 }, () => guest(ended, { checkedInAt: ended })), ...Array.from({ length: 4 }, () => guest(ended))];
    const d = debriefNudge(ev("Design Meetup #13", ended, { guests: people }), NOW);
    expect(d).toMatchObject({ kind: "debrief_ready", body: "6 of the 10 who signed up came (60%). See the arrivals, the channels and three changes for next time." });
    expect(debriefNudge(ev("x", new Date(NOW.getTime() - 9 * DAY), { guests: people }), NOW)).toBeNull(); // over a week ago
    expect(debriefNudge(ev("x", ended, { guests: people.slice(6, 8) }), NOW)).toBeNull(); // nothing to say

    expect(refundNudge("evt_1", "Lagos Product Summit", 2)!.title).toBe("2 payments for Lagos Product Summit need refunding by hand");
    expect(refundNudge("evt_1", "x", 0)).toBeNull();
  });

  it("cuts tags to fit a contact tag", () => {
    expect(tagFor("Invite", "Design Meetup #14")).toBe("Invite: Design Meetup #14");
    const long = tagFor("Still coming", "Lagos Product Summit 2026: Pricing");
    expect(long.length).toBeLessThanOrEqual(30);
    expect(long).toBe("Still coming: Lagos Product…");
  });
});

describe("the debrief's numbers", () => {
  const start = new Date("2026-12-12T17:00:00Z"); // 18:00 in Lagos
  const at = (min: number) => new Date(start.getTime() + min * MINUTE);

  // Three past meetups for a forecast, each 20 signed up and 15 came.
  const past = [40, 30, 20].map((daysBefore, i) => {
    const s = new Date(start.getTime() - daysBefore * DAY);
    const gs = Array.from({ length: 20 }, (_, j) => guest(s, { checkedInAt: j < 15 ? new Date(s.getTime() + 20 * MINUTE) : null, checkedInBy: "usr_door" }));
    return ev(`Design Meetup #${11 + i}`, s, { guests: gs });
  });

  it("tells turnout against the forecast at the start, arrivals, channels and the one before", () => {
    const gs = [
      ...Array.from({ length: 10 }, (_, i) => guest(start, { source: "page", checkedInAt: at(-40 + i * 2), checkedInBy: "usr_door" })), // early, before the first bar
      ...Array.from({ length: 6 }, (_, i) => guest(start, { source: "eventbrite", checkedInAt: at(10 + i), checkedInBy: i % 2 ? "usr_door" : "usr_amara" })),
      ...Array.from({ length: 4 }, () => guest(start, { source: "eventbrite" })), // didn't come
      guest(start, { source: "walk_in", checkedInAt: at(200), checkedInBy: "usr_door" }), // late walk-in, in the last bar
      guest(start, { status: "cancelled", cancelledAt: at(-DAY / MINUTE) }),
    ];
    const e = ev("Design Meetup #14", start, { guests: gs });
    const d = debriefOf(e, [e, ...past], NOW);
    if (d.status !== "ready") throw new Error("not ready");
    expect(d.turnout).toEqual({ registered: 20, came: 16, walkIns: 1, cancelled: 1, showRate: 80, noShows: 4 });
    expect(d.forecast).toMatchObject({ expected: 15, verdict: "inside" });
    expect(d.arrivals!.total).toBe(17);
    expect(d.arrivals!.slots[0]).toEqual({ label: "17:30", fromMinutes: -30, count: 10 });
    expect(d.arrivals!.slots.at(-1)).toEqual({ label: "19:15", fromMinutes: 75, count: 1 });
    expect(d.arrivals!.busiest).toEqual({ from: "18:10", to: "18:20", count: 6 }); // the six from Eventbrite, one a minute
    expect(d.arrivals!.scanners).toBe(2);
    expect(d.channels).toEqual([
      { channel: "eventbrite", signups: 10, came: 6, showRate: 60 },
      { channel: "page", signups: 10, came: 10, showRate: 100 },
    ]);
    expect(d.previous).toMatchObject({ title: "Design Meetup #13", registered: 20, came: 15, showRate: 75 });
  });

  it("waits until the event is over, and doesn't call everyone a no-show without a door record", () => {
    const e = ev("Online AMA", start, { format: "online", guests: Array.from({ length: 30 }, () => guest(start)) });
    expect(debriefOf(e, [e], new Date(start.getTime() + 60 * MINUTE)).status).toBe("not_applicable");
    const d = debriefOf(e, [e], NOW);
    expect(d.status === "ready" && d.turnout.noShows).toBe(0);
    expect(d.status === "ready" && d.arrivals).toBeNull();
  });
});

// ------------------------------------------------------------ in the database

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;
const routes = {
  create: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  update: handle(endpoints.updateEvent, ({ ctx, params, body }) => events.updateEvent(ctx, params.id, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  add: handle(endpoints.addGuest, ({ ctx, params, body }) => guestsService.addGuest(ctx, params.id, body)),
  nudges: handle(endpoints.listNudges, ({ ctx, query }) => watch.listNudges(ctx, query)),
  dismiss: handle(endpoints.dismissNudge, ({ ctx, params }) => watch.dismissNudge(ctx, params.id)),
  debrief: handle(endpoints.getDebrief, ({ ctx, params }) => ivyDebrief.eventDebrief(ctx, params.id)),
  act: handle(endpoints.ivyAct, ({ ctx, body }) => ivyAsk.ivyAct(ctx, body)),
};
const send = (route: Route, cookie: string, method: string, params: Record<string, string> = {}, body?: unknown, url = "/x") =>
  route(request(url, { method, cookie, body }), { params: Promise.resolve(params) }).then(async (r) => ({ status: r.status, body: await r.json() }));

/** "YYYY-MM-DDTHH:mm" in Lagos (UTC+1), `days` from now. */
const lagos = (days: number, time = "18:00") => `${new Date(Date.now() + days * DAY + 3_600_000).toISOString().slice(0, 10)}T${time}`;

const KEY = "ivy-watch-test-key";
const ai = fakeAi();
let organiser: string;
let door: string;
let workspaceId: string;
let otherWorkspace: string;

beforeAll(async () => {
  await ai.start();
  await resetDatabase();
  const o = await signUp("Amara Okafor", "amara@watch.test");
  workspaceId = await createWorkspace(o.cookie, "Lagos Founders Meetup", "lfm-watch");
  organiser = o.cookie;
  const d = await signUp("Tunde Bakare", "tunde@watch.test");
  await addMember(workspaceId, d.id, "door_staff");
  door = await signIn("tunde@watch.test");
  const x = await signUp("Kemi Adebayo", "kemi@watch.test");
  otherWorkspace = await createWorkspace(x.cookie, "Kemi Events", "kemi-watch");
  await addKey({ provider: "groq", model: "test-model", apiKey: KEY, tier: "free", baseUrl: fakeUrl("openai") });
});
afterAll(() => ai.stop());
beforeEach(async () => {
  ai.reset();
  await db.delete(aiCalls);
  await db.update(aiCredentials).set({ benchedUntil: null });
});

const newEvent = (title: string, startsLocal: string, over: Record<string, unknown> = {}) =>
  send(routes.create, organiser, "POST", {}, {
    title,
    category: "meetup",
    format: "in_person",
    summary: "Talks, demos and good conversation.",
    description: "Founders and operators meet for short talks and open conversation.",
    timezone: "Africa/Lagos",
    venueName: "CcHub",
    city: "Lagos",
    startsLocal,
    endsLocal: startsLocal.replace("18:00", "21:00"),
    tickets: [{ name: "General", priceMinor: 0, capacity: 200 }],
    ...over,
  }).then((r) => r.body as { id: string });

describe("a look in the database", () => {
  it("keeps what it finds, hides what was dismissed, resolves what's gone, and shows it again when it comes back", async () => {
    const e = await newEvent("Founders Dinner", lagos(4));
    let r = await watch.watchWorkspace(workspaceId);
    expect(r.open).toBe(1);
    const [row] = await db.select().from(ivyNudges).where(eq(ivyNudges.key, `draft:${e.id}`));
    expect(row).toMatchObject({ kind: "not_published", title: "Founders Dinner is still a draft", resolvedAt: null });

    // Dismissed: hidden, and stays hidden while it is still true.
    expect((await send(routes.dismiss, organiser, "POST", { id: row!.id })).status).toBe(200);
    await watch.watchWorkspace(workspaceId);
    expect((await send(routes.nudges, organiser, "GET")).body.nudges).toEqual([]);

    // Moved three weeks out: no longer a nudge (resolved).
    await send(routes.update, organiser, "PATCH", { id: e.id }, { startsLocal: lagos(21), endsLocal: lagos(21, "21:00") });
    await watch.watchWorkspace(workspaceId);
    const [gone] = await db.select().from(ivyNudges).where(eq(ivyNudges.id, row!.id));
    expect(gone!.resolvedAt).not.toBeNull();

    // Back to next week: it is new again, so it shows even though it was dismissed before.
    await send(routes.update, organiser, "PATCH", { id: e.id }, { startsLocal: lagos(6), endsLocal: lagos(6, "21:00") });
    r = await watch.watchWorkspace(workspaceId);
    const list = await send(routes.nudges, organiser, "GET");
    expect(list.body.nudges.map((x: { id: string; body: string }) => [x.id, x.body])).toEqual([[row!.id, "It starts in 6 days, and nobody can sign up until it's published."]]);
    expect(r.open).toBe(1);

    // Published: resolved for good.
    await send(routes.publish, organiser, "POST", { id: e.id });
    await watch.watchWorkspace(workspaceId);
    expect((await db.select().from(ivyNudges).where(eq(ivyNudges.id, row!.id)))[0]!.resolvedAt).not.toBeNull();
  });

  it("looks again when the list is asked for and the last look is over an hour old", async () => {
    const e = await newEvent("Fintech Breakfast", lagos(3, "08:00").replace("08:00", "18:00"));
    await db.update(ivyWatch).set({ lookedAt: new Date(Date.now() - 2 * 3_600_000) }).where(eq(ivyWatch.workspaceId, workspaceId));
    const list = await send(routes.nudges, organiser, "GET", {}, undefined, `/x?eventId=${e.id}`);
    expect(list.body.nudges.map((x: { kind: string }) => x.kind)).toEqual(["not_published"]);
    expect(Date.now() - Date.parse(list.body.lookedAt)).toBeLessThan(60_000);
  });

  it("gives door staff the list without the tagging action, and keeps workspaces apart", async () => {
    const e = await newEvent("Design Meetup #14", lagos(9));
    await db.insert(ivyNudges).values({
      id: "ivn_tagtest000000000001",
      workspaceId,
      eventId: e.id,
      kind: "doubtful",
      key: `doubtful:${e.id}`,
      score: 52,
      title: "12 people may not come to Design Meetup #14",
      body: "They signed up for your events before and never came.",
      action: { kind: "tag_people", label: "Tag 12 people", eventId: e.id, group: "doubtful", tag: "Still coming: Design Meetup #14", count: 12 },
    });
    await db.update(ivyWatch).set({ lookedAt: new Date() }).where(eq(ivyWatch.workspaceId, workspaceId));
    const mine = await send(routes.nudges, organiser, "GET", {}, undefined, `/x?eventId=${e.id}`);
    expect(mine.body.nudges[0].action).toMatchObject({ kind: "tag_people", group: "doubtful" });
    const theirs = await send(routes.nudges, door, "GET", {}, undefined, `/x?eventId=${e.id}`);
    expect(theirs.body.nudges[0].action).toEqual({ kind: "open", label: "Open Guest radar", href: `/events/${e.id}#ivy-radar` });
    expect((await send(routes.dismiss, door, "POST", { id: "ivn_tagtest000000000001" })).status).toBe(403);

    // Another workspace can't see or dismiss it.
    const k = await signIn("kemi@watch.test");
    const kemi = await send(routes.nudges, k, "GET");
    expect(kemi.status).toBe(200);
    expect(kemi.body.nudges).toEqual([]);
    expect((await send(routes.dismiss, k, "POST", { id: "ivn_tagtest000000000001" })).status).toBe(404);
    expect(otherWorkspace).toBeTruthy();
  });
});

describe("after the event", () => {
  let eventId: string;

  beforeAll(async () => {
    const e = await newEvent("Design Meetup #12", lagos(30));
    eventId = e.id;
    await send(routes.publish, organiser, "POST", { id: e.id });
    for (const [i, name] of ["Chidi Eze", "Ngozi Obi", "Bola Ade", "Femi Lawal"].entries()) {
      await send(routes.add, organiser, "POST", { id: e.id }, { email: `guest${i}@watch.test`, name, source: "manual" });
    }
  });

  it("only tags who came or didn't once the event is over, and only with a door record", async () => {
    const before = await send(routes.act, organiser, "POST", {}, { kind: "tag_people", eventId, group: "no_show", tag: "Missed: Design Meetup #12" });
    expect(before).toMatchObject({ status: 422, body: { error: { code: "event_not_over" } } });
    expect((await send(routes.debrief, organiser, "GET", { id: eventId })).body.status).toBe("not_applicable");

    // Move it into the past (as if it happened) with nobody checked in.
    const start = new Date(Date.now() - 3 * DAY);
    await db.update(eventsTable).set({ startsAt: start, endsAt: new Date(start.getTime() + 3 * 3_600_000) }).where(eq(eventsTable.id, eventId));
    const noDoor = await send(routes.act, organiser, "POST", {}, { kind: "tag_people", eventId, group: "no_show", tag: "Missed: Design Meetup #12" });
    expect(noDoor.body.error.code).toBe("no_door_record");

    // Two of the four were checked in.
    const regs = await db.select().from(registrations).where(eq(registrations.eventId, eventId));
    for (const r of regs.slice(0, 2)) await db.update(registrations).set({ checkedInAt: new Date(start.getTime() + 15 * MINUTE) }).where(eq(registrations.id, r.id));
    const missed = await send(routes.act, organiser, "POST", {}, { kind: "tag_people", eventId, group: "no_show", tag: "Missed: Design Meetup #12" });
    expect(missed.body).toMatchObject({ updated: 2, tag: "Missed: Design Meetup #12" });
    const cameIn = await send(routes.act, organiser, "POST", {}, { kind: "tag_people", eventId, group: "came", tag: "Came: Design Meetup #12" });
    expect(cameIn.body.updated).toBe(2);

    const d = await send(routes.debrief, organiser, "GET", { id: eventId });
    expect(d.body).toMatchObject({ status: "ready", turnout: { registered: 4, came: 2, noShows: 2 }, money: null, tags: { came: "Came: Design Meetup #12", noShow: "Missed: Design Meetup #12" } });
    expect(d.body.channels).toEqual([{ channel: "manual", label: "added by hand", signups: 4, came: 2, showRate: 50 }]);
  });

  it("writes three changes once, throws away made-up numbers, and keeps the words", async () => {
    const d = (await send(routes.debrief, organiser, "GET", { id: eventId })).body as Extract<DebriefDto, { status: "ready" }>;
    const good = {
      changes: [
        { title: "Invite the 2 who didn't come again", detail: "4 held a place and 2 came (50%). A friendly note brings some back." },
        { title: "Keep inviting by hand", detail: "Everyone was added by hand, and 2 of them came." },
        { title: "Check people in at the door", detail: "Scanning everyone shows who came at Design Meetup #12 and helps the forecast." },
      ],
    };
    const invented = { changes: [{ title: "Expect 30 more next time", detail: "Plan for 30." }, ...good.changes.slice(1)] };
    ai.script(KEY, [{ text: JSON.stringify(invented) }, { text: JSON.stringify(good) }]);
    const words = await debriefWords({ workspaceId, userId: null }, d);
    expect(words).toMatchObject({ status: "ready", changes: good.changes });
    expect(ai.callsFor(KEY)).toHaveLength(2); // the made-up "30" was sent back once
    expect(JSON.stringify(ai.callsFor(KEY)[0]!.body)).not.toContain("Chidi"); // no guest names go to the AI

    // Asked again: the kept words, no new AI call.
    expect(await debriefWords({ workspaceId, userId: null }, d)).toMatchObject({ status: "ready", changes: good.changes });
    expect(ai.callsFor(KEY)).toHaveLength(2);

    // The numbers changed (a late sync), but the words are under a day old: still kept.
    const changed = { ...d, turnout: { ...d.turnout, registered: 5, noShows: 3 } };
    await debriefWords({ workspaceId, userId: null }, changed);
    expect(ai.callsFor(KEY)).toHaveLength(2);
    // A day later they're written again; if that fails, the old words stay.
    await db.update(ivyDebriefs).set({ writtenAt: new Date(Date.now() - 2 * DAY) }).where(eq(ivyDebriefs.eventId, eventId));
    ai.script(KEY, [{ status: 500 }]);
    expect(await debriefWords({ workspaceId, userId: null }, changed)).toMatchObject({ status: "ready", changes: good.changes });
  });

  it("checks the shape of the changes", () => {
    expect(checkChanges("4 held a place", { changes: [] })).toContain("exactly three");
    expect(checkChanges("4 held a place", { changes: [1, 2, 3].map(() => ({ title: "Invite them", detail: "4 held a place." })) })).toBeNull();
    expect(checkChanges("4 held a place", { changes: [1, 2, 3].map(() => ({ title: "Invite them", detail: "5 held a place." })) })).toContain("5");
  });

  it("the daily job looks at every workspace and writes the week's debriefs", async () => {
    await db.delete(ivyDebriefs);
    ai.script(KEY, [{ text: JSON.stringify({ changes: [1, 2, 3].map((i) => ({ title: `Change ${["one", "two", "three"][i - 1]}`, detail: "4 held a place and 2 came (50%)." })) }) }]);
    const r = await watch.watchAll();
    expect(r).toMatchObject({ workspaces: 2, failed: 0, debriefs: 1 });
    const kept = await db.select().from(ivyDebriefs).where(and(eq(ivyDebriefs.eventId, eventId), eq(ivyDebriefs.workspaceId, workspaceId)));
    expect(kept).toHaveLength(1);
    const nudges = await db.select().from(ivyNudges).where(eq(ivyNudges.key, `debrief:${eventId}`));
    expect(nudges[0]).toMatchObject({ kind: "debrief_ready", resolvedAt: null });
  });
});
```

| Test | Proves |
|---|---|
| speaks up about pace only when… | the 15% band, the 28-day window, the tag action with "Invite: …", the fallback link |
| …a ticket type 90% gone, or sold out… | 90%, sold out early, sold out the day before = quiet, hidden types skipped, the exact sentence |
| …a page that converts far worse… | the ratio and the 100-visit floor |
| in the last 3 days, says what to plan for… | the 85% gap, the door staff sentence, quiet 10 days out |
| offers to tag the people who may not come… | 10 or more, in the last week, the tag cut to 30 characters |
| nudges about drafts, debriefs, refunds | each helper's window and threshold |
| cuts tags to fit | `tagFor` |
| tells turnout against the forecast… | turnout, the forecast at the start, early and late arrivals folded into the end bars, the busiest 10 minutes, scanners, channels, the one before |
| waits until the event is over… | not before the end; no door record = no no-shows, no arrivals |
| keeps what it finds, hides what was dismissed… | the whole life of a nudge in the database: stored, dismissed, resolved, back again (shows again), published (resolved) |
| looks again when the list is asked for… | the one-hour refresh, `?eventId=` |
| gives door staff the list without the tagging action… | `actionFor`, 403 dismiss for door staff, 404 across workspaces |
| only tags who came or didn't once the event is over… | `event_not_over`, `no_door_record`, the two groups, the debrief endpoint |
| writes three changes once… | the number guard's repair, no guest names sent, kept words, the one-day rule, a failed rewrite keeps the old words |
| checks the shape | `checkChanges` |
| the daily job… | `watchAll` over two workspaces writes the week's debrief and leaves a `debrief_ready` nudge |

```bash
cd backend
npx vitest run tests/ivy-watch.test.ts   # 16 passed
npx vitest run                           # 290 passed (24 files)
npx tsc --noEmit
```

---

## Part I: run it

```bash
npm run db:migrate
npm run ivy:watch
cd frontend
npx tsc --noEmit && npx eslint src && npx next build && npx next start -p 3000
```

1. Log in as `amara@demo.iventis.test`. Under the dashboard's numbers: **Ivy noticed 1 thing** with the Product Summit's page (2,648 visits, 7.1% against 15.5%) and **Edit the page**.
2. Open **Lagos Product Summit 2026**: the same nudge under **Ivy noticed**. Press × : "Nothing else needs you right now." (To bring it back for the next person, set its `dismissed_at` to null in the database, or wait until it resolves and comes back.)
3. Open the past event **Lagos Tech Mixer**: the debrief shows 204 of 300 came (68%), forecast 196–218 (inside), 96 didn't come, the arrivals with the busiest 18:10–18:20 (41 check-ins, 2 on the door), the channels (event page 79%, Eventbrite 51.6%), and Design Meetup #13 as the one before.
4. Press **Tag 96 who didn't come**: the button turns into `Tag 96 as "Missed: Lagos Tech Mixer"` and **Cancel**. Cancel (or confirm, then remove the tag in Contacts).
5. With an AI key (guide 24), **Three changes for next time** appears under the buttons; reload: the same words, and the ledger (`npm run ai:keys -- usage`) shows one call, not two.

---

## Troubleshooting

| What you see | Why | Fix |
|---|---|---|
| The debrief's tiles have no background | A colour class not in the palette (e.g. `bg-ink-50`) is dropped silently | Use the palette's `paper` (`bg-paper`); check `tailwind.config.ts` |
| A dismissed nudge came back | What it's about cleared up and then happened again: that's a new nudge by design | Expected; dismiss it again |
| A nudge stays after the problem was fixed | The last look is under an hour old | Wait for the next look, or run `npm run ivy:watch` |
| `ivy:watch` says `0 debriefs` | No AI keys, or no event ended in the last 7 days | Add a key (guide 24) to get the words; the numbers show anyway |
| "Nobody was checked in at this event, so Iventis can't tell who didn't come." | `no_door_record`: check-in wasn't used | Expected; only "Tag who came" makes sense without a door record, and it's hidden too |
| The words never change after a late sync | Kept words under a day old are reused on purpose | They're rewritten once a day at most when the facts change |
| `bad_output: "changes" must have exactly three items` in the ledger | The model gave two or four | Repaired automatically (one repair, then the next key) |
| The nightly log has the form checks but no Ivy line | `npm` in a `.cmd` without `call` ends the script | Use `call npm run …` on both lines |

## Checklist

- [ ] `backend/src/db/schema/ivy.ts`, registered; `ivn` id prefix; migration `0013_ivy_watch.sql` applied
- [ ] `backend/src/insights/watch.ts` and `debrief.ts`, exported from `insights/index.ts`
- [ ] Task `debrief_changes`, registered in `SOURCES`
- [ ] Schemas in `backend/src/schemas/ivy.ts`: `IVY_GROUPS`, nudges, debrief, debrief words
- [ ] `services/channel-names.ts`, `ivy-debrief.ts`, `ivy-watch.ts`; `ivyAct` handles `came` and `no_show`
- [ ] Four endpoints, registered; four routes; `npm run ivy:watch` (backend and root); the nightly script calls it
- [ ] `backend/tests/ivy-watch.test.ts`: 16 passed; whole suite 290 passed; `tsc` clean
- [ ] `ivy-nudges.tsx`, `ivy-watching.tsx`, `ivy-debrief.tsx`; dashboard and event page wired
- [ ] Frontend `tsc`, `eslint`, `next build` clean
- [ ] Checked in the browser: the dashboard nudge, the event page's nudge and ×, the debrief, the tag confirm step; test dismissals undone
