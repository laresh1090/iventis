/** POST /api/v1/webhooks/paystack/{workspaceId}: the raw body is read here, because the signature covers its exact bytes. */
import { endpoints, handle } from "@iventis/backend/api";
import { paystackWebhook } from "@iventis/backend/services/payments";

export const POST = handle(endpoints.paystackWebhook, async ({ params, request }) =>
  paystackWebhook(params.workspaceId, await request.text(), request.headers.get("x-paystack-signature")),
);
