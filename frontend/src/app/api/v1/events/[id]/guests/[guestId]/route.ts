/** PATCH /api/v1/events/{id}/guests/{guestId} */
import { endpoints, handle } from "@iventis/backend/api";
import { updateGuest } from "@iventis/backend/services/guests";

export const PATCH = handle(endpoints.updateGuest, ({ ctx, params, body }) => updateGuest(ctx, params.id, params.guestId, body));
