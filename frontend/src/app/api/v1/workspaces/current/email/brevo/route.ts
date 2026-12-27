/** PUT and DELETE /api/v1/workspaces/current/email/brevo */
import { endpoints, handle } from "@iventis/backend/api";
import { connectBrevo, disconnectBrevo } from "@iventis/backend/services/email-settings";

export const PUT = handle(endpoints.connectBrevo, ({ ctx, body }) => connectBrevo(ctx, body));

export const DELETE = handle(endpoints.disconnectBrevo, ({ ctx }) => disconnectBrevo(ctx));
