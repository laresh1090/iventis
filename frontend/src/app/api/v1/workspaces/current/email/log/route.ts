/** GET /api/v1/workspaces/current/email/log */
import { endpoints, handle } from "@iventis/backend/api";
import { emailLog } from "@iventis/backend/services/email-settings";

export const GET = handle(endpoints.emailLog, ({ ctx, query }) => emailLog(ctx, query.limit));
