/** GET, PATCH and DELETE /api/v1/events/{id} */
import { endpoints, handle } from "@iventis/backend/api";
import { deleteEvent, getEvent, updateEvent } from "@iventis/backend/services/events";

export const GET = handle(endpoints.getEvent, ({ ctx, params }) => getEvent(ctx, params.id));

export const PATCH = handle(endpoints.updateEvent, ({ ctx, params, body }) => updateEvent(ctx, params.id, body));

export const DELETE = handle(endpoints.deleteEvent, ({ ctx, params }) => deleteEvent(ctx, params.id));
