/**
 * The worker's job kinds and timetable. scripts/worker.ts calls tick() every
 * few seconds; tests call it with a fixed clock.
 *
 * Job kinds (HANDLERS):
 *   email.send     send one recorded email (email/index.ts deliverJob)
 *   email.events   pull delivery reports from Brevo (email/events.ts)
 *   ivy.watch      Ivy's daily look at every workspace (services/ivy-watch.ts)
 *   jobs.cleanup   delete finished jobs older than a week
 *
 * Timetable (SCHEDULES): each entry is due once per slot. A tick enqueues the
 * current slot's job with the dedupe key "<kind>@<slot start>", so however many
 * workers tick, and however often, each slot runs once. A worker that was off
 * for a while runs the current slot when it starts (missed earlier slots are
 * not run twice over: only the latest counts).
 */
import { pullEvents } from "../email/events.ts";
import { deliverJob } from "../email/index.ts";
import { watchAll } from "../services/ivy-watch.ts";
import { cleanUp, enqueue, type Handlers, runDue } from "./queue.ts";

export const HANDLERS: Handlers = {
  "email.send": deliverJob,
  "email.events": async () => {
    const r = await pullEvents(new Date(), (line) => console.warn(`[email.events] ${line}`));
    if (r.events || r.failed) console.info(`[email.events] ${r.accounts} accounts, ${r.events} new events, ${r.failed} failed`);
  },
  "ivy.watch": async () => {
    const r = await watchAll(new Date(), (line) => console.info(`[ivy.watch] ${line}`));
    console.info(`[ivy.watch] ${r.workspaces} workspaces, ${r.nudges} nudges, ${r.debriefs} debriefs, ${r.failed} failed`);
  },
  "jobs.cleanup": async () => {
    await cleanUp();
  },
};

export type Schedule =
  /** Every N minutes, on the clock (10 → :00, :10, :20...). */
  | { kind: string; everyMinutes: number }
  /** Once a day at this UTC hour and minute. */
  | { kind: string; dailyAtUtc: { hour: number; minute: number } };

export const SCHEDULES: Schedule[] = [
  { kind: "email.events", everyMinutes: 10 },
  // 01:00 UTC = 02:00 in Lagos, after the nightly form checks have started
  { kind: "ivy.watch", dailyAtUtc: { hour: 1, minute: 0 } },
  { kind: "jobs.cleanup", dailyAtUtc: { hour: 3, minute: 30 } },
];

/** The start of the slot `now` falls in (the latest time the schedule was due). */
export function slotStart(s: Schedule, now: Date): Date {
  if ("everyMinutes" in s) {
    const ms = s.everyMinutes * 60_000;
    return new Date(Math.floor(now.getTime() / ms) * ms);
  }
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), s.dailyAtUtc.hour, s.dailyAtUtc.minute);
  return new Date(today <= now.getTime() ? today : today - 86_400_000);
}

/** Enqueues each schedule's current slot (once ever, thanks to the dedupe key). */
export async function enqueueSchedules(now = new Date(), schedules = SCHEDULES): Promise<number> {
  let added = 0;
  for (const s of schedules) {
    const slot = slotStart(s, now);
    if (await enqueue(s.kind, {}, { runAt: slot, dedupeKey: `${s.kind}@${slot.toISOString()}`, maxAttempts: 2 })) added++;
  }
  return added;
}

/** One round of the worker: the timetable, then every due job. */
export async function tick(now = () => new Date(), handlers = HANDLERS): Promise<number> {
  await enqueueSchedules(now());
  return runDue(handlers, { now });
}
