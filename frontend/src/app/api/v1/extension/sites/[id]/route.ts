/** GET /api/v1/extension/sites/{id} */
import { endpoints, handle } from "@iventis/backend/api";
import { getSite } from "@iventis/backend/services/extension";

export const GET = handle(endpoints.getSite, ({ params }) => getSite(params.id));
