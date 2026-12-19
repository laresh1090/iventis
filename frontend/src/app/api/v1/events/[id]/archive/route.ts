/** POST /api/v1/events/{id}/archive */
import { endpoints, handle } from "@iventis/backend/api";
import { archiveEvent } from "@iventis/backend/services/events";

export const POST = handle(endpoints.archiveEvent, ({ ctx, params }) => archiveEvent(ctx, params.id));
