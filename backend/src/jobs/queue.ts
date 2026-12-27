/**
 * The job queue, in our own Postgres (table jobs, db/schema/jobs.ts).
 *
 *   enqueue(kind, payload, options)  add a job (optionally later, optionally once per dedupe key)
 *   runDue(handlers, options)        claim the jobs that are due and run them (the worker calls this)
 *
 * Claiming uses UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED):
 * each due job is taken by exactly one worker, and a worker that dies mid-job
 * only holds it until locked_until, after which another worker retries it.
 *
 * A handler that throws is retried after RETRY_MINUTES[attempt] (then the
 * last value) until max_attempts; a PermanentJobError fails it at once
 * (retrying would give the same answer, e.g. "this email has no sender").
 */
import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { jobs } from "../db/schema/index.ts";
import { newId } from "../lib/id.ts";
import type { Tx } from "../services/events.ts";

export type JobRow = typeof jobs.$inferSelect;
export type JobHandler = (payload: Record<string, unknown>, job: JobRow) => Promise<void>;
export type Handlers = Record<string, JobHandler>;

/** Minutes to wait before try 2, 3, 4, 5, then every 6 hours. */
export const RETRY_MINUTES = [1, 5, 30, 120, 360];
/** How long a claimed job stays locked before another worker may take it. */
export const LOCK_MINUTES = 10;

/** A failure that a retry can't fix. */
export class PermanentJobError extends Error {}

export type EnqueueOptions = {
  runAt?: Date;
  /** At most one job with this key ever exists; a second enqueue does nothing. */
  dedupeKey?: string;
  maxAttempts?: number;
};

/** Adds a job. Returns its id, or null when a job with the same dedupe key already exists. */
export async function enqueue(kind: string, payload: Record<string, unknown> = {}, options: EnqueueOptions = {}, tx: Tx | typeof db = db): Promise<string | null> {
  const [row] = await tx
    .insert(jobs)
    .values({
      id: newId("job"),
      kind,
      payload,
      runAt: options.runAt ?? new Date(),
      dedupeKey: options.dedupeKey ?? null,
      maxAttempts: options.maxAttempts ?? 5,
    })
    .onConflictDoNothing({ target: jobs.dedupeKey })
    .returning({ id: jobs.id });
  return row?.id ?? null;
}

/** Takes up to `limit` due jobs for this worker. */
export async function claim(limit: number, now = new Date()): Promise<JobRow[]> {
  const result = await db.execute<Record<string, unknown>>(sql`
    update jobs set status = 'running', attempts = attempts + 1,
      locked_until = ${now}::timestamptz + make_interval(mins => ${LOCK_MINUTES})
    where id in (
      select id from jobs
      where (status = 'queued' and run_at <= ${now}::timestamptz)
         or (status = 'running' and locked_until < ${now}::timestamptz)
      order by run_at
      limit ${limit}
      for update skip locked
    )
    returning id`);
  const ids = result.rows.map((r) => String(r.id));
  if (!ids.length) return [];
  return db.select().from(jobs).where(inArray(jobs.id, ids));
}

function retryAt(attempts: number, now: Date): Date {
  const minutes = RETRY_MINUTES[Math.min(attempts - 1, RETRY_MINUTES.length - 1)]!;
  return new Date(now.getTime() + minutes * 60_000);
}

/** Runs one claimed job and records how it went. */
export async function runJob(job: JobRow, handlers: Handlers, now = () => new Date()): Promise<"done" | "retry" | "failed"> {
  const handler = handlers[job.kind];
  try {
    if (!handler) throw new PermanentJobError(`No handler for job kind "${job.kind}"`);
    await handler(job.payload, job);
    await db.update(jobs).set({ status: "done", lockedUntil: null, lastError: null, finishedAt: now() }).where(eq(jobs.id, job.id));
    return "done";
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const permanent = err instanceof PermanentJobError || job.attempts >= job.maxAttempts;
    if (permanent) {
      await db.update(jobs).set({ status: "failed", lockedUntil: null, lastError: message, finishedAt: now() }).where(eq(jobs.id, job.id));
      console.error(`[jobs] ${job.kind} ${job.id} failed for good: ${message}`);
      return "failed";
    }
    await db.update(jobs).set({ status: "queued", lockedUntil: null, lastError: message, runAt: retryAt(job.attempts, now()) }).where(eq(jobs.id, job.id));
    console.warn(`[jobs] ${job.kind} ${job.id} try ${job.attempts} failed, will retry: ${message}`);
    return "retry";
  }
}

/** Claims and runs every due job, up to `limit` per round, until none are due. Returns how many ran. */
export async function runDue(handlers: Handlers, options: { limit?: number; now?: () => Date; maxRounds?: number } = {}): Promise<number> {
  const now = options.now ?? (() => new Date());
  let ran = 0;
  for (let round = 0; round < (options.maxRounds ?? 20); round++) {
    const batch = await claim(options.limit ?? 10, now());
    if (!batch.length) break;
    for (const job of batch) {
      await runJob(job, handlers, now);
      ran++;
    }
  }
  return ran;
}

/** Deletes finished jobs older than `days` (failed ones are kept twice as long, for reading). */
export async function cleanUp(days = 7, now = new Date()): Promise<number> {
  const done = new Date(now.getTime() - days * 86_400_000);
  const failed = new Date(now.getTime() - 2 * days * 86_400_000);
  const a = await db.delete(jobs).where(and(eq(jobs.status, "done"), lt(jobs.finishedAt, done))).returning({ id: jobs.id });
  const b = await db.delete(jobs).where(and(eq(jobs.status, "failed"), lt(jobs.finishedAt, failed))).returning({ id: jobs.id });
  return a.length + b.length;
}
