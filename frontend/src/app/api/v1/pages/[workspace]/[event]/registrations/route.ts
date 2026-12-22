/** POST /api/v1/pages/{workspace}/{event}/registrations */
import { endpoints, handle } from "@iventis/backend/api";
import { registerOnPage } from "@iventis/backend/services/pages";

export const POST = handle(endpoints.registerOnPage, ({ params, body }) =>
  registerOnPage(params.workspace, params.event, body),
);
