/** GET /api/v1/listings/activity */
import { endpoints, handle } from "@iventis/backend/api";
import { recentActivity } from "@iventis/backend/services/extension";

export const GET = handle(endpoints.listingActivity, ({ ctx }) => recentActivity(ctx));
