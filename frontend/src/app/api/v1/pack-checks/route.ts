/** POST /api/v1/pack-checks: one night's check of the platforms' forms, from the checker (token in X-Check-Token). */
import { endpoints, handle } from "@iventis/backend/api";
import { assertCheckToken, saveChecks } from "@iventis/backend/services/pack-checks";

export const POST = handle(endpoints.packCheckReport, async ({ body, request }) => {
  assertCheckToken(request.headers.get("x-check-token"));
  return saveChecks(body);
});
