/** GET /api/v1/extension/events/{id}/listing-source?platform=... */
import { endpoints, handle } from "@iventis/backend/api";
import { listingSource } from "@iventis/backend/services/extension";

export const GET = handle(endpoints.listingSource, ({ ctx, params, query }) => listingSource(ctx, params.id, query.platform));
