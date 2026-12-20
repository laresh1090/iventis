/** POST /api/v1/events/{id}/guests/{guestId}/cancel */
import { endpoints, handle } from "@iventis/backend/api";
import { cancelGuest } from "@iventis/backend/services/guests";

export const POST = handle(endpoints.cancelGuest, ({ ctx, params }) => cancelGuest(ctx, params.id, params.guestId));
