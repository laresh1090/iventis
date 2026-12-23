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
