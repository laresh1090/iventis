/** GET and POST /api/v1/extension/browsers */
import { endpoints, handle } from "@iventis/backend/api";
import { connectBrowser, listBrowsers } from "@iventis/backend/services/extension";

export const GET = handle(endpoints.listBrowsers, ({ ctx }) => listBrowsers(ctx));

export const POST = handle(endpoints.connectBrowser, ({ ctx, body }) => connectBrowser(ctx, body));
