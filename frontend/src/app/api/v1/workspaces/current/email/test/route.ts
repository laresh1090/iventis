/** POST /api/v1/workspaces/current/email/test */
import { endpoints, handle } from "@iventis/backend/api";
import { sendTestEmail } from "@iventis/backend/services/email-settings";

export const POST = handle(endpoints.sendTestEmail, ({ ctx }) => sendTestEmail(ctx));
