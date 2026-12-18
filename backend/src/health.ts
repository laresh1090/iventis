/**
 * Health check: proves the app can reach the database.
 * Used by GET /api/v1/health and by uptime monitoring.
 */
import { sql } from "drizzle-orm";
import { db } from "./db/client.ts";

export type Health = {
  status: "ok" | "error";
  database: "up" | "down";
  latencyMs: number;
  checkedAt: string;
};

export async function checkHealth(): Promise<Health> {
  const started = performance.now();
  try {
    await db.execute(sql`select 1`);
    return { status: "ok", database: "up", latencyMs: Math.round(performance.now() - started), checkedAt: new Date().toISOString() };
  } catch {
    return { status: "error", database: "down", latencyMs: Math.round(performance.now() - started), checkedAt: new Date().toISOString() };
  }
}
