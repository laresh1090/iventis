/** GET /api/v1/pages/{workspace}/{event} */
import { endpoints, handle } from "@iventis/backend/api";
import { publicPage } from "@iventis/backend/services/pages";

export const GET = handle(endpoints.getPublicPage, ({ params }) => publicPage(params.workspace, params.event));
