/** PUT and DELETE /api/v1/workspaces/current/payments/paystack */
import { endpoints, handle } from "@iventis/backend/api";
import { connectPaystack, disconnectPaystack } from "@iventis/backend/services/payments";

export const PUT = handle(endpoints.connectPaystack, ({ ctx, body }) => connectPaystack(ctx, body));

export const DELETE = handle(endpoints.disconnectPaystack, ({ ctx }) => disconnectPaystack(ctx));
