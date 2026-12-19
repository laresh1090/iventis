/**
 * Rate limiting, stored in Postgres (table rate_limit).
 *
 * consume(key, rule) counts one request for `key` and says whether it is
 * allowed. It is a single SQL statement, so two requests arriving at the same
 * moment can never both slip past the limit, and it works the same with one
 * server or many.
 *
 * The window is "fixed": the first request starts a window of `window`
 * seconds; when it has passed, the next request starts a new one at count 1.
 */
import { sql } from "drizzle-orm";
import { db } from "../db/client.ts";

export type RateLimitRule = {
  /** Most requests allowed in one window. */
  max: number;
  /** Window length in seconds (keep it at 1 hour or less: old rows are cleaned after 1 day). */
  window: number;
};

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Seconds until the window resets. */
  resetSeconds: number;
};

export async function consume(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
  const { rows } = await db.execute<{ count: number; reset_seconds: number }>(sql`
    insert into rate_limit as r (key, count, window_start)
    values (${key}, 1, now())
    on conflict (key) do update set
      count = case
        when r.window_start <= now() - make_interval(secs => ${rule.window}::double precision) then 1
        else r.count + 1
      end,
      window_start = case
        when r.window_start <= now() - make_interval(secs => ${rule.window}::double precision) then now()
        else r.window_start
      end
    returning
      r.count,
      greatest(1, ceil(extract(epoch from (r.window_start + make_interval(secs => ${rule.window}::double precision) - now()))))::int as reset_seconds
  `);
  const row = rows[0]!;

  // Now and then, delete rows nobody has used for a day, so the table stays small.
  if (Math.random() < 0.001) {
    db.execute(sql`delete from rate_limit where window_start < now() - interval '1 day'`).catch(() => {});
  }

  return {
    allowed: row.count <= rule.max,
    limit: rule.max,
    remaining: Math.max(0, rule.max - row.count),
    resetSeconds: row.reset_seconds,
  };
}

/**
 * Storage for Better Auth's own rate limiter (login, sign-up, reset...).
 * Plugged in through `rateLimit.customStorage` in src/auth/auth.ts.
 */
export const authRateLimitStorage = {
  async consume(key: string, rule: { window: number; max: number }) {
    const result = await consume(`auth:${key}`, rule);
    return { allowed: result.allowed, retryAfter: result.allowed ? null : result.resetSeconds };
  },
};

/**
 * The caller's IP address, for limiting people who are not logged in.
 * Locally there is no proxy, so this is usually "unknown" and all anonymous
 * requests share one bucket. In production the hosting platform sets
 * x-forwarded-for / x-real-ip and overwrites any value the client sent.
 */
export function clientIp(headers: Headers): string {
  return (
    headers.get("x-real-ip")?.trim() ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}
