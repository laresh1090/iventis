/** GET and PATCH /api/v1/workspaces/current/page-settings */
import { endpoints, handle } from "@iventis/backend/api";
import { getPageSettings, updatePageSettings } from "@iventis/backend/services/pages";

export const GET = handle(endpoints.getPageSettings, ({ ctx }) => getPageSettings(ctx));

export const PATCH = handle(endpoints.updatePageSettings, ({ ctx, body }) => updatePageSettings(ctx, body));
