import { connectPaystackSchema, eventPaymentsSchema, paymentSettingsSchema, webhookParamsSchema } from "../../schemas/payment.ts";
import { eventParamsSchema } from "../../schemas/event.ts";
import { defineEndpoint } from "../endpoint.ts";

const tag = "Payments";

export const getPaymentSettings = defineEndpoint({
  id: "payments.getSettings",
  method: "GET",
  path: "/workspaces/current/payments",
  summary: "Which payment account is connected",
  description: "Never returns the key itself: only its last 4 characters and whether it is a test or live key.",
  tag,
  access: "workspace",
  permission: { event: ["read"] },
  response: paymentSettingsSchema,
});

export const connectPaystack = defineEndpoint({
  id: "payments.connectPaystack",
  method: "PUT",
  path: "/workspaces/current/payments/paystack",
  summary: "Connect your Paystack account",
  description:
    "Send your secret key (Paystack › Settings › API Keys & Webhooks). It is checked with Paystack, then stored encrypted. " +
    "Money from ticket sales goes straight to your Paystack account. 422 paystack_key_rejected when Paystack refuses the key.",
  tag,
  access: "workspace",
  permission: { organization: ["update"] },
  body: connectPaystackSchema,
  response: paymentSettingsSchema,
  rateLimit: { max: 10, window: 600 },
});

export const disconnectPaystack = defineEndpoint({
  id: "payments.disconnectPaystack",
  method: "DELETE",
  path: "/workspaces/current/payments/paystack",
  summary: "Disconnect Paystack",
  description: "Deletes the stored key. Paid tickets stop being sold on event pages at once.",
  tag,
  access: "workspace",
  permission: { organization: ["update"] },
  response: paymentSettingsSchema,
  successStatus: 200,
});

export const eventPayments = defineEndpoint({
  id: "payments.forEvent",
  method: "GET",
  path: "/events/{id}/payments",
  summary: "Online payments for one event",
  tag,
  access: "workspace",
  permission: { event: ["read"] },
  params: eventParamsSchema,
  response: eventPaymentsSchema,
});

export const paystackWebhook = defineEndpoint({
  id: "payments.paystackWebhook",
  method: "POST",
  path: "/webhooks/paystack/{workspaceId}",
  summary: "Paystack's payment notifications",
  description:
    "Called by Paystack, signed with the workspace's secret key (x-paystack-signature, HMAC-SHA512 of the body). " +
    "401 when the signature doesn't match. Only charge.success is acted on, and the payment is checked with Paystack again.",
  tag,
  access: "public",
  params: webhookParamsSchema,
  response: null,
  successStatus: 200,
  rateLimit: { max: 600, window: 60 },
});
