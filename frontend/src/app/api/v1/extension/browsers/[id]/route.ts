/** DELETE /api/v1/extension/browsers/{id} */
import { endpoints, handle } from "@iventis/backend/api";
import { disconnectBrowser } from "@iventis/backend/services/extension";

export const DELETE = handle(endpoints.disconnectBrowser, ({ ctx, params }) => disconnectBrowser(ctx, params.id));
