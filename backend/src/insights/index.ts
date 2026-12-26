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
export { debriefOf, type DebriefNumbers } from "./debrief.ts";
export * from "./watch.ts";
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
