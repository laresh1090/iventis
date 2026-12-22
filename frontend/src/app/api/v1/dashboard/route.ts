/** GET /api/v1/dashboard */
import { endpoints, handle } from "@iventis/backend/api";
import { dashboard } from "@iventis/backend/services/dashboard";

export const GET = handle(endpoints.getDashboard, ({ ctx, query }) => dashboard(ctx, query.range));
