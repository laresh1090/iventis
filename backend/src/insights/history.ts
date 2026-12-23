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
