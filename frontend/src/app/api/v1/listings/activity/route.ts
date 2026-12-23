/** GET /api/v1/listings/activity?before=&kind= */
import { endpoints, handle } from "@iventis/backend/api";
import { listingActivityPage } from "@iventis/backend/services/sync";

export const GET = handle(endpoints.listingActivity, ({ ctx, query }) => listingActivityPage(ctx, query));
