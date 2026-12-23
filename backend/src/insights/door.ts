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
