/** POST /api/v1/events/{id}/guests/import */
import { endpoints, handle } from "@iventis/backend/api";
import { importGuests } from "@iventis/backend/services/guests";

export const POST = handle(endpoints.importGuests, ({ ctx, params, body }) => importGuests(ctx, params.id, body));
