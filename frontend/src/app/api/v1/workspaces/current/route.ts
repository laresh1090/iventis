/** GET and PATCH /api/v1/workspaces/current */
import { endpoints, handle } from "@iventis/backend/api";
import { getCurrent, updateCurrent } from "@iventis/backend/services/workspaces";

export const GET = handle(endpoints.getCurrentWorkspace, ({ ctx }) => getCurrent(ctx));

export const PATCH = handle(endpoints.updateCurrentWorkspace, ({ ctx, body }) => updateCurrent(ctx, body));
