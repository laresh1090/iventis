/** PUT /api/v1/extension/events/{id}/listings/{platform} */
import { endpoints, handle } from "@iventis/backend/api";
import { saveListing } from "@iventis/backend/services/extension";

export const PUT = handle(endpoints.saveListing, ({ ctx, params, body }) => saveListing(ctx, params.id, params.platform, body));
