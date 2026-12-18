/**
 * GET /api/v1/health
 * Returns 200 when the app and database are up, 503 when the database is down.
 */
import { connection } from "next/server";
import { checkHealth } from "@iventis/backend/health";

export async function GET() {
  // Always run at request time; never serve a cached health result.
  await connection();
  const health = await checkHealth();
  return Response.json(health, {
    status: health.status === "ok" ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
