/** POST /api/v1/events/{id}/duplicate */
import { endpoints, handle } from "@iventis/backend/api";
import { duplicateEvent } from "@iventis/backend/services/events";

export const POST = handle(endpoints.duplicateEvent, ({ ctx, params }) => duplicateEvent(ctx, params.id));
