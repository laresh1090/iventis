/**
 * Shapes of payment data: connecting Paystack, and what an organiser sees
 * about an event's online payments.
 */
import { z } from "zod";

export const connectPaystackSchema = z
  .object({
    secretKey: z
      .string()
      .trim()
      .regex(/^sk_(test|live)_[A-Za-z0-9]{20,100}$/, "Paste the secret key: it starts with sk_test_ or sk_live_."),
  })
  .strict();
export type ConnectPaystackInput = z.infer<typeof connectPaystackSchema>;

export const paymentSettingsSchema = z.object({
  paystack: z
    .object({
      mode: z.enum(["test", "live"]).describe("test keys take test cards only; live keys take real money"),
      keyLast4: z.string(),
      currencies: z.array(z.string()).describe("Currencies the Paystack account can be paid in"),
      webhookUrl: z.string().describe("Paste into Paystack › Settings › API Keys & Webhooks › Webhook URL"),
      connectedAt: z.iso.datetime(),
    })
    .nullable()
    .describe("null when Paystack isn't connected"),
});
export type PaymentSettingsDto = z.infer<typeof paymentSettingsSchema>;

export const ORDER_STATUSES = ["pending", "paid", "failed", "refunded", "refund_failed"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const eventPaymentsSchema = z.object({
  currency: z.string(),
  paid: z.number().describe("Paid orders"),
  collectedMinor: z.number().describe("Total of paid orders, fees included"),
  refunded: z.number(),
  refundFailed: z.number().describe("Paid, no place could be given, and Paystack refused the refund: refund these by hand"),
});
export type EventPaymentsDto = z.infer<typeof eventPaymentsSchema>;

/** What the payment return page shows. */
export type OrderOutcome =
  | { status: "paid"; ticketPath: string }
  | { status: "pending"; continueUrl: string | null; eventPath: string }
  | { status: "failed" | "refunded" | "refund_failed"; eventPath: string; message: string };

export const webhookParamsSchema = z.object({ workspaceId: z.string().min(1).max(64) });
