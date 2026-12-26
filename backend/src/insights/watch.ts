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
