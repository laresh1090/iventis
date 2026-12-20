/** GET and POST /api/v1/events/{id}/guests */
import { endpoints, handle } from "@iventis/backend/api";
import { addGuest, listGuests } from "@iventis/backend/services/guests";

export const GET = handle(endpoints.listGuests, ({ ctx, params, query }) => listGuests(ctx, params.id, query));

export const POST = handle(endpoints.addGuest, ({ ctx, params, body }) => addGuest(ctx, params.id, body));
