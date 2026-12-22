/** POST /api/v1/pages/{workspace}/{event}/views */
import { endpoints, handle } from "@iventis/backend/api";
import { recordView } from "@iventis/backend/services/pages";

export const POST = handle(endpoints.recordPageView, ({ params, query }) =>
  recordView(params.workspace, params.event, query.src),
);
