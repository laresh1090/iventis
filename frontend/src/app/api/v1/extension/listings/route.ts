/** GET /api/v1/extension/listings?platform= */
import { endpoints, handle } from "@iventis/backend/api";
import { liveListings } from "@iventis/backend/services/attendees";

export const GET = handle(endpoints.liveListings, ({ ctx, query }) => liveListings(ctx, query.platform));
