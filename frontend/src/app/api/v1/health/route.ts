/**
 * GET /api/v1/health
 * Returns 200 when the app and database are up, 503 when the database is down.
 */
import { endpoints, handle } from "@iventis/backend/api";
import { checkHealth } from "@iventis/backend/health";

export const GET = handle(endpoints.health, async ({ response }) => {
  const health = await checkHealth();
  if (health.status !== "ok") response.status = 503;
  return health;
});
