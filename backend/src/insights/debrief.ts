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
