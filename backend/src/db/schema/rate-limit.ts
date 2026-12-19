/**
 * rate_limit: one row per "who is calling what", counting requests in the
 * current time window. Used by both our API (src/api/rate-limit.ts) and the
 * login endpoints (Better Auth), so limits hold across every server instance.
 *
 * Example row: key "api:workspaces.update:usr_123", count 4, window started
 * 12:00:05. The count resets when the window has passed.
 */
import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const rateLimit = pgTable(
  "rate_limit",
  {
    key: text().primaryKey(),
    count: integer().notNull(),
    windowStart: timestamp({ withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [index("rate_limit_window_start_idx").on(t.windowStart)],
);
