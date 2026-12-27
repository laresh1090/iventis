/**
 * jobs: work done in the background by the worker (scripts/worker.ts), kept
 * in our own database (D-82: no outside job service).
 *
 * A job is a kind ("email.send"), a JSON payload, and when to run it. The
 * worker claims due jobs with FOR UPDATE SKIP LOCKED, so two workers never run
 * the same job; a job whose worker died is taken again once its lock expires.
 * A failed job is tried again later (1, 5, 30, 120 minutes...) until
 * max_attempts, then left as "failed" with the error, for a person to read.
 *
 * dedupe_key: at most one job with the same key ever exists. Used for
 * schedules ("email.events at 10:20" is enqueued by every worker tick, but
 * only once) and for "send this reminder once".
 *
 * Status: queued → running → done | failed (and back to queued for a retry).
 */
import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

const at = () => timestamp({ withTimezone: true, precision: 3 });

export const jobs = pgTable(
  "jobs",
  {
    id: text().primaryKey(), // job_...
    kind: text().notNull(),
    payload: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    status: text().notNull().default("queued"),
    runAt: at().notNull().defaultNow(),
    attempts: integer().notNull().default(0),
    maxAttempts: integer().notNull().default(5),
    lockedUntil: at(),
    lastError: text(),
    dedupeKey: text(),
    createdAt: at().notNull().defaultNow(),
    finishedAt: at(),
  },
  (t) => [uniqueIndex("jobs_dedupe_idx").on(t.dedupeKey), index("jobs_due_idx").on(t.status, t.runAt)],
);
