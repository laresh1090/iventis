/** GET /api/v1/pages/{workspace} */
import { endpoints, handle } from "@iventis/backend/api";
import { organiserPage } from "@iventis/backend/services/pages";

export const GET = handle(endpoints.getOrganiserPage, ({ params }) => organiserPage(params.workspace));
