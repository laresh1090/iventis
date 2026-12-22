/** GET /api/v1/pages */
import { endpoints, handle } from "@iventis/backend/api";
import { listPages } from "@iventis/backend/services/pages";

export const GET = handle(endpoints.listPages, async ({ ctx }) => ({ data: await listPages(ctx) }));
