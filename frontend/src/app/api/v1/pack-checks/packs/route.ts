/** GET /api/v1/pack-checks/packs: the site packs the checker checks tonight (token in X-Check-Token). */
import { endpoints, handle } from "@iventis/backend/api";
import { assertCheckToken, checkPlan } from "@iventis/backend/services/pack-checks";

export const GET = handle(endpoints.packCheckPlan, async ({ request }) => {
  assertCheckToken(request.headers.get("x-check-token"));
  return checkPlan();
});
