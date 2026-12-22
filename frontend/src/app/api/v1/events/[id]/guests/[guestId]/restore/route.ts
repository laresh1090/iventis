/** POST /api/v1/events/{id}/guests/{guestId}/restore */
import { endpoints, handle } from "@iventis/backend/api";
import { restoreGuest } from "@iventis/backend/services/guests";

export const POST = handle(endpoints.restoreGuest, ({ ctx, params }) => restoreGuest(ctx, params.id, params.guestId));
