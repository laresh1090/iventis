/** GET /api/v1/workspaces */
import { endpoints, handle } from "@iventis/backend/api";
import { listForUser } from "@iventis/backend/services/workspaces";

export const GET = handle(endpoints.listWorkspaces, ({ ctx, query }) => listForUser(ctx, query));
