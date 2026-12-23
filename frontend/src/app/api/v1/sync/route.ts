/** GET /api/v1/sync */
import { endpoints, handle } from "@iventis/backend/api";
import { syncOverview } from "@iventis/backend/services/sync";

export const GET = handle(endpoints.syncOverview, ({ ctx }) => syncOverview(ctx));
