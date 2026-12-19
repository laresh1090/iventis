/** GET and POST /api/v1/events */
import { endpoints, handle } from "@iventis/backend/api";
import { createEvent, listEvents } from "@iventis/backend/services/events";

export const GET = handle(endpoints.listEvents, ({ ctx, query }) => listEvents(ctx, query));

export const POST = handle(endpoints.createEvent, ({ ctx, body }) => createEvent(ctx, body));
