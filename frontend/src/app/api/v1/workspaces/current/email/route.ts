/** GET and PATCH /api/v1/workspaces/current/email */
import { endpoints, handle } from "@iventis/backend/api";
import { getEmailSettings, updateEmailSender } from "@iventis/backend/services/email-settings";

export const GET = handle(endpoints.getEmailSettings, ({ ctx }) => getEmailSettings(ctx));

export const PATCH = handle(endpoints.updateEmailSender, ({ ctx, body }) => updateEmailSender(ctx, body));
