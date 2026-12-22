/** GET /api/v1/extension/sites */
import { endpoints, handle } from "@iventis/backend/api";
import { listSites } from "@iventis/backend/services/extension";

export const GET = handle(endpoints.listSites, () => listSites());
