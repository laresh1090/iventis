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
