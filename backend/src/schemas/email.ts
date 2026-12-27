/**
 * Shapes of email settings: linking an organiser's own Brevo account, the
 * delivery log, the test email, and the public unsubscribe page.
 */
import { z } from "zod";

const optionalEmail = z.preprocess((v) => (v === "" ? null : v), z.email().max(254).nullable().optional());

export const connectBrevoSchema = z
  .object({
    apiKey: z
      .string()
      .trim()
      .refine((k) => !k.startsWith("xsmtpsib-"), "That's an SMTP key. Create an API key instead: Brevo › SMTP & API › API keys.")
      .refine((k) => k.startsWith("xsmtpsib-") || /^xkeysib-[A-Za-z0-9-]{20,200}$/.test(k), "Paste the API key: it starts with xkeysib-."),
    senderEmail: z.email().max(254).optional().describe("A verified sender of the Brevo account. Empty = the first verified one."),
    replyTo: optionalEmail.describe("Where guests' replies go. Empty = the sender's address."),
  })
  .strict();
export type ConnectBrevoInput = z.infer<typeof connectBrevoSchema>;

export const updateEmailSenderSchema = z
  .object({
    senderEmail: z.email().max(254),
    replyTo: optionalEmail,
  })
  .strict();
export type UpdateEmailSenderInput = z.infer<typeof updateEmailSenderSchema>;

export const brevoSenderSchema = z.object({ name: z.string(), email: z.string() });

export const emailSettingsSchema = z.object({
  transport: z.enum(["outbox", "brevo"]).describe("outbox: this server sends nothing (development); brevo: real email"),
  brevo: z
    .object({
      keyLast4: z.string(),
      accountEmail: z.string().describe("The Brevo login the key belongs to"),
      sender: brevoSenderSchema.describe("What guests see in From"),
      replyTo: z.string().nullable(),
      status: z.enum(["ok", "broken"]).describe("broken: Brevo stopped accepting the key (problem says why)"),
      problem: z.string().nullable(),
      connectedAt: z.iso.datetime(),
    })
    .nullable()
    .describe("null when the workspace hasn't linked its own Brevo account"),
  fallbackFrom: z.string().describe("Who tickets and refunds come from while no Brevo account is linked (or it is broken)"),
});
export type EmailSettingsDto = z.infer<typeof emailSettingsSchema>;

export const brevoSendersSchema = z.object({ senders: z.array(brevoSenderSchema).describe("Verified senders only") });
export type BrevoSendersDto = z.infer<typeof brevoSendersSchema>;

export const EMAIL_STATUSES = ["outbox", "queued", "sent", "delivered", "bounced", "complained", "failed", "skipped"] as const;

export const emailLogItemSchema = z.object({
  id: z.string(),
  kind: z.string(),
  category: z.string(),
  to: z.string(),
  from: z.string(),
  subject: z.string(),
  status: z.enum(EMAIL_STATUSES),
  via: z.string().describe("outbox | iventis | workspace | none"),
  skipReason: z.string().nullable().describe("unsubscribed | bounced | complained | no_sender | sender_broken"),
  lastError: z.string().nullable(),
  createdAt: z.iso.datetime(),
  sentAt: z.iso.datetime().nullable(),
  deliveredAt: z.iso.datetime().nullable(),
  openedAt: z.iso.datetime().nullable(),
  clickedAt: z.iso.datetime().nullable(),
});
export type EmailLogItem = z.infer<typeof emailLogItemSchema>;

export const emailLogSchema = z.object({ emails: z.array(emailLogItemSchema) });
export type EmailLogDto = z.infer<typeof emailLogSchema>;

export const emailLogQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(100).default(20) });

export const testEmailResultSchema = z.object({ email: emailLogItemSchema });
export type TestEmailResultDto = z.infer<typeof testEmailResultSchema>;

export const unsubscribeParamsSchema = z.object({ token: z.string().min(10).max(600) });

export const unsubscribeStateSchema = z.object({
  workspaceName: z.string(),
  email: z.string().describe("Partly hidden, e.g. am***@example.com"),
  unsubscribed: z.boolean(),
});
export type UnsubscribeStateDto = z.infer<typeof unsubscribeStateSchema>;
