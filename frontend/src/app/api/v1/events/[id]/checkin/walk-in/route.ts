/** POST /api/v1/events/{id}/checkin/walk-in */
import { endpoints, handle } from "@iventis/backend/api";
import { walkIn } from "@iventis/backend/services/checkin";

export const POST = handle(endpoints.walkIn, ({ ctx, params, body }) => walkIn(ctx, params.id, body));
