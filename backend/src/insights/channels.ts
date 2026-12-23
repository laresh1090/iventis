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
