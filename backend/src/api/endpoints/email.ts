import {
  brevoSendersSchema,
  connectBrevoSchema,
  emailLogQuerySchema,
  emailLogSchema,
  emailSettingsSchema,
  testEmailResultSchema,
  unsubscribeParamsSchema,
  unsubscribeStateSchema,
  updateEmailSenderSchema,
} from "../../schemas/email.ts";
import { defineEndpoint } from "../endpoint.ts";

const tag = "Email";

export const getEmailSettings = defineEndpoint({
  id: "email.getSettings",
  method: "GET",
  path: "/workspaces/current/email",
  summary: "Who your guests' emails come from",
  description: "Your linked Brevo account and sender (never the key itself, only its last 4 characters), or who sends while none is linked.",
  tag,
  access: "workspace",
  permission: { event: ["read"] },
  response: emailSettingsSchema,
});

export const connectBrevo = defineEndpoint({
  id: "email.connectBrevo",
  method: "PUT",
  path: "/workspaces/current/email/brevo",
  summary: "Link your own Brevo account",
  description:
    "Send an API key (Brevo › SMTP & API › API keys). It is checked with Brevo, then stored encrypted. Emails to your guests then come from your " +
    "verified Brevo sender, on your own Brevo plan. 422 brevo_key_rejected, brevo_ip_blocked, brevo_no_sender (verify a sender in Brevo first), " +
    "brevo_sender_not_verified.",
  tag,
  access: "workspace",
  permission: { organization: ["update"] },
  body: connectBrevoSchema,
  response: emailSettingsSchema,
  rateLimit: { max: 10, window: 600 },
});

export const listBrevoSenders = defineEndpoint({
  id: "email.listBrevoSenders",
  method: "GET",
  path: "/workspaces/current/email/brevo/senders",
  summary: "Your Brevo account's verified senders",
  description: "Asks Brevo each time. 422 brevo_not_connected, brevo_key_rejected.",
  tag,
  access: "workspace",
  permission: { organization: ["update"] },
  response: brevoSendersSchema,
});

export const updateEmailSender = defineEndpoint({
  id: "email.updateSender",
  method: "PATCH",
  path: "/workspaces/current/email",
  summary: "Choose the sender and reply-to address",
  description: "The sender must be verified in your Brevo account. 422 brevo_not_connected, brevo_sender_not_verified.",
  tag,
  access: "workspace",
  permission: { organization: ["update"] },
  body: updateEmailSenderSchema,
  response: emailSettingsSchema,
});

export const disconnectBrevo = defineEndpoint({
  id: "email.disconnectBrevo",
  method: "DELETE",
  path: "/workspaces/current/email/brevo",
  summary: "Unlink Brevo",
  description: "Deletes the stored key. Tickets and refund notices are sent from Iventis again; automatic emails (reminders, thank-yous) stop.",
  tag,
  access: "workspace",
  permission: { organization: ["update"] },
  response: emailSettingsSchema,
  successStatus: 200,
});

export const sendTestEmail = defineEndpoint({
  id: "email.sendTest",
  method: "POST",
  path: "/workspaces/current/email/test",
  summary: "Send yourself a test email",
  description: "Sent to your own login address, from the sender your guests would see. Returns the email as the delivery log shows it.",
  tag,
  access: "workspace",
  permission: { organization: ["update"] },
  response: testEmailResultSchema,
  successStatus: 200,
  rateLimit: { max: 5, window: 600 },
});

export const emailLog = defineEndpoint({
  id: "email.log",
  method: "GET",
  path: "/workspaces/current/email/log",
  summary: "Latest emails sent to your guests",
  description: "Newest first, with what happened to each (sent, delivered, opened, bounced, skipped and why).",
  tag,
  access: "workspace",
  permission: { guest: ["read"] },
  query: emailLogQuerySchema,
  response: emailLogSchema,
});

export const getUnsubscribe = defineEndpoint({
  id: "email.unsubscribeState",
  method: "GET",
  path: "/email/unsubscribe/{token}",
  summary: "Whether an unsubscribe link's person is unsubscribed",
  description: "The token comes from the link in an email. 404 when the link was changed or the organiser's workspace is gone.",
  tag,
  access: "public",
  params: unsubscribeParamsSchema,
  response: unsubscribeStateSchema,
});

export const unsubscribe = defineEndpoint({
  id: "email.unsubscribe",
  method: "POST",
  path: "/email/unsubscribe/{token}",
  summary: "Unsubscribe from an organiser's emails",
  description:
    "Called by the unsubscribe page and by mail apps' one-click unsubscribe (RFC 8058: they POST List-Unsubscribe=One-Click, which is accepted " +
    "and ignored). Stops that organiser's reminders and marketing emails; tickets still arrive.",
  tag,
  access: "public",
  params: unsubscribeParamsSchema,
  response: unsubscribeStateSchema,
  successStatus: 200,
  rateLimit: { max: 30, window: 60 },
});

export const resubscribe = defineEndpoint({
  id: "email.resubscribe",
  method: "POST",
  path: "/email/unsubscribe/{token}/undo",
  summary: "Undo an unsubscribe",
  tag,
  access: "public",
  params: unsubscribeParamsSchema,
  response: unsubscribeStateSchema,
  successStatus: 200,
  rateLimit: { max: 30, window: 60 },
});
