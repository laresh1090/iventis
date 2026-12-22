/** GET /api/v1/events/{id}/listings */
import { endpoints, handle } from "@iventis/backend/api";
import { eventListings } from "@iventis/backend/services/extension";

export const GET = handle(endpoints.eventListings, ({ ctx, params }) => eventListings(ctx, params.id));
