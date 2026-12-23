/** GET /api/v1/insights: Ivy's workspace-wide numbers (Channel truth). */
import { endpoints, handle } from "@iventis/backend/api";
import { workspaceInsights } from "@iventis/backend/services/insights";

export const GET = handle(endpoints.getWorkspaceInsights, ({ ctx }) => workspaceInsights(ctx));
