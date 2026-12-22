/** POST /api/v1/pages/{workspace}/{event}/views */
import { endpoints, handle } from "@iventis/backend/api";
import { recordView } from "@iventis/backend/services/pages";

export const POST = handle(endpoints.recordPageView, ({ params }) => recordView(params.workspace, params.event));
