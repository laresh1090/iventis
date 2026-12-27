/** GET /api/v1/workspaces/current/email/brevo/senders */
import { endpoints, handle } from "@iventis/backend/api";
import { listBrevoSenders } from "@iventis/backend/services/email-settings";

export const GET = handle(endpoints.listBrevoSenders, ({ ctx }) => listBrevoSenders(ctx));
