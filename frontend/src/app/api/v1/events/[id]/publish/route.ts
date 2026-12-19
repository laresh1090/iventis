/** POST /api/v1/events/{id}/publish */
import { endpoints, handle } from "@iventis/backend/api";
import { publishEvent } from "@iventis/backend/services/events";

export const POST = handle(endpoints.publishEvent, ({ ctx, params }) => publishEvent(ctx, params.id));
