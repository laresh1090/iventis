/**
 * Online payments with the organiser's own Paystack account.
 *
 * The flow for a paid ticket on an event page:
 *   1. registerOnPage (services/pages.ts) checks the ticket like a free one, then
 *      createOrder() saves a "pending" order inside the same locked transaction.
 *      A pending order holds a place for HOLD_MINUTES, so two people can't both
 *      pay for the last seat (assertCapacity and the page count holds as taken).
 *   2. beginPayment() asks Paystack for a checkout page; the guest pays there.
 *   3. Paystack sends the guest back to /pay/<reference>, and separately calls our
 *      webhook. Both call completeOrder(), which asks Paystack directly whether
 *      the payment succeeded (the browser's word is never trusted), checks the
 *      amount and currency, and registers the guest. It runs once per order: a
 *      second call finds the order already paid.
 *   4. A payment that can't become a place (the event filled up after the hold
 *      expired, the person was already registered, the ticket was removed) is
 *      refunded at once. If Paystack refuses the refund, the order is marked
 *      refund_failed and the organiser sees it on the event page.
 */
import { randomBytes } from "node:crypto";
import { and, count, eq, gt, sql, sum } from "drizzle-orm";
import { db } from "../db/client.ts";
import { events, orders, paymentAccounts, registrations, ticketTypes, workspace } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { AppError, errors } from "../api/errors.ts";
import { sendEmail } from "../email/index.ts";
import * as paystack from "../integrations/paystack.ts";
import { newId } from "../lib/id.ts";
import { decryptSecret, encryptSecret } from "../lib/secrets.ts";
import type { ConnectPaystackInput, EventPaymentsDto, OrderOutcome, PaymentSettingsDto } from "../schemas/payment.ts";
import type { RegisterOnPageInput } from "../schemas/page.ts";
import { feeForGuest } from "../shared/paystack-fee.ts";
import { findEventRow, type Tx } from "./events.ts";
import { assertCapacity, lockTickets, register } from "./guests.ts";
import { upsertContacts } from "./people.ts";
import { appUrl, emailTicket, moneyText } from "./ticket-email.ts";

type EventRow = typeof events.$inferSelect;
type TicketRow = typeof ticketTypes.$inferSelect;
type OrderRow = typeof orders.$inferSelect;
type AccountRow = typeof paymentAccounts.$inferSelect;

/** How long a place is held while the guest is on Paystack's page. */
export const HOLD_MINUTES = 30;

const webhookUrl = (workspaceId: string) => appUrl(`/api/v1/webhooks/paystack/${workspaceId}`);

// ---------------------------------------------------------------- connecting Paystack (organisers)

function toSettings(row: AccountRow | undefined): PaymentSettingsDto {
  if (!row) return { paystack: null };
  return {
    paystack: {
      mode: row.mode as "test" | "live",
      keyLast4: row.keyLast4,
      currencies: row.currencies,
      webhookUrl: webhookUrl(row.workspaceId),
      connectedAt: row.createdAt.toISOString(),
    },
  };
}

export async function paymentAccount(workspaceId: string, tx: Tx | typeof db = db): Promise<AccountRow | null> {
  const [row] = await tx.select().from(paymentAccounts).where(eq(paymentAccounts.workspaceId, workspaceId)).limit(1);
  return row ?? null;
}

/** GET /workspaces/current/payments */
export async function getPaymentSettings(ctx: WorkspaceContext): Promise<PaymentSettingsDto> {
  return toSettings((await paymentAccount(ctx.workspace.id)) ?? undefined);
}

/** PUT /workspaces/current/payments/paystack: checks the key with Paystack, then saves it encrypted. */
export async function connectPaystack(ctx: WorkspaceContext, input: ConnectPaystackInput): Promise<PaymentSettingsDto> {
  let currencies: string[];
  try {
    currencies = await paystack.checkKey(input.secretKey);
  } catch (err) {
    if (err instanceof paystack.PaystackError && err.httpStatus === 401) {
      throw errors.businessRule("paystack_key_rejected", "Paystack didn't accept that key. Copy the secret key again from Paystack › Settings › API Keys & Webhooks.");
    }
    throw err;
  }
  const values = {
    secretKey: encryptSecret(input.secretKey),
    keyLast4: input.secretKey.slice(-4),
    mode: input.secretKey.startsWith("sk_live_") ? "live" : "test",
    currencies: currencies.length ? currencies : ["NGN"],
    connectedBy: ctx.user.id,
  };
  const [row] = await db
    .insert(paymentAccounts)
    .values({ workspaceId: ctx.workspace.id, ...values })
    .onConflictDoUpdate({ target: paymentAccounts.workspaceId, set: { ...values, createdAt: sql`now()` } })
    .returning();
  return toSettings(row);
}

/** DELETE /workspaces/current/payments/paystack. Paid tickets stop being sold online at once. */
export async function disconnectPaystack(ctx: WorkspaceContext): Promise<PaymentSettingsDto> {
  await db.delete(paymentAccounts).where(eq(paymentAccounts.workspaceId, ctx.workspace.id));
  return { paystack: null };
}

/** Can this account be paid in this currency? */
export function canSell(account: AccountRow | null, currency: string): boolean {
  return !!account && paystack.PAYSTACK_CURRENCIES.includes(currency) && account.currencies.includes(currency);
}

// ---------------------------------------------------------------- holds and checkout

/** Places held by people paying right now, per ticket type. */
export async function heldPlaces(tx: Tx | typeof db, eventId: string): Promise<Map<string, number>> {
  const rows = await tx
    .select({ ticketTypeId: orders.ticketTypeId, n: count() })
    .from(orders)
    .where(and(eq(orders.eventId, eventId), eq(orders.status, "pending"), gt(orders.expiresAt, sql`now()`)))
    .groupBy(orders.ticketTypeId);
  return new Map(rows.filter((r) => r.ticketTypeId).map((r) => [r.ticketTypeId!, r.n]));
}

/** Saves a pending order (and so holds a place). Call inside the transaction that locked the tickets. */
export async function createOrder(tx: Tx, event: EventRow, ticket: TicketRow, input: RegisterOnPageInput, now = new Date()): Promise<OrderRow> {
  const feeMinor = feeForGuest(ticket.priceMinor, event.currency, event.absorbFees);
  const [order] = await tx
    .insert(orders)
    .values({
      id: newId("ord"),
      workspaceId: event.workspaceId,
      eventId: event.id,
      ticketTypeId: ticket.id,
      email: input.email,
      name: input.name,
      phone: input.phone,
      company: input.company,
      jobTitle: input.jobTitle,
      channel: input.src ?? null,
      priceMinor: ticket.priceMinor,
      feeMinor,
      amountMinor: ticket.priceMinor + feeMinor,
      currency: event.currency,
      // Paystack allows letters, digits, "-", "." and "=". 128 random bits: the return page is reached with it.
      reference: `iv-${randomBytes(16).toString("hex")}`,
      expiresAt: new Date(now.getTime() + HOLD_MINUTES * 60_000),
    })
    .returning();
  return order!;
}

/** Starts the checkout on Paystack. If Paystack refuses, the order fails and the place is free again. */
export async function beginPayment(order: OrderRow, account: AccountRow, event: EventRow, ticket: TicketRow): Promise<string> {
  try {
    const { authorizationUrl } = await paystack.initialize(decryptSecret(account.secretKey), {
      email: order.email,
      amount: order.amountMinor,
      currency: order.currency,
      reference: order.reference,
      callbackUrl: appUrl(`/pay/${order.reference}`),
      metadata: { event: event.title, ticket: ticket.name, name: order.name, iventis_order: order.id },
    });
    await db.update(orders).set({ authorizationUrl }).where(eq(orders.id, order.id));
    return authorizationUrl;
  } catch (err) {
    await db
      .update(orders)
      .set({ status: "failed", failureReason: err instanceof Error ? err.message.slice(0, 300) : "initialize failed" })
      .where(eq(orders.id, order.id));
    if (err instanceof AppError) {
      throw new AppError(502, "payment_provider_error", "We couldn't start the payment with Paystack. Please try again in a moment.");
    }
    throw err;
  }
}

// ---------------------------------------------------------------- finishing a payment

async function loadOrder(reference: string) {
  const [row] = await db
    .select({ order: orders, event: events, workspaceSlug: workspace.slug, account: paymentAccounts })
    .from(orders)
    .innerJoin(events, eq(events.id, orders.eventId))
    .innerJoin(workspace, eq(workspace.id, orders.workspaceId))
    .leftJoin(paymentAccounts, eq(paymentAccounts.workspaceId, orders.workspaceId))
    .where(eq(orders.reference, reference))
    .limit(1);
  return row ?? null;
}

async function codeOf(registrationId: string | null): Promise<string | null> {
  if (!registrationId) return null;
  const [r] = await db.select({ code: registrations.ticketCode }).from(registrations).where(eq(registrations.id, registrationId));
  return r?.code ?? null;
}

/** Thrown inside the registering transaction when the payment can't become a place. */
class NoPlace extends Error {}

const REFUND_REASONS: Record<string, string> = {
  sold_out: "the ticket sold out before your payment came through",
  already_registered: "you're already registered for this event",
  ticket_gone: "that ticket is no longer offered",
  amount_mismatch: "the amount paid didn't match the ticket price",
};

/** Sends the money back and records how it went. */
async function refundOrder(order: OrderRow, secretKey: string | null, reason: keyof typeof REFUND_REASONS, eventTitle: string) {
  let status: "refunded" | "refund_failed" = "refund_failed";
  if (secretKey) {
    try {
      await paystack.refund(secretKey, order.reference);
      status = "refunded";
    } catch (err) {
      console.error(`[payments] refund of ${order.reference} failed:`, err);
    }
  }
  await db.update(orders).set({ status, failureReason: reason }).where(eq(orders.id, order.id));
  const why = REFUND_REASONS[reason]!;
  await sendEmail({
    kind: "refund",
    workspaceId: order.workspaceId,
    eventId: order.eventId,
    to: order.email,
    subject: `Your payment for ${eventTitle}`,
    text:
      status === "refunded"
        ? `Hi ${order.name.split(/\s+/)[0]}, we couldn't give you a place at ${eventTitle} because ${why}.\n\nYour payment of ${moneyText(order.amountMinor, order.currency)} has been refunded. It can take a few working days to reach your account (reference ${order.reference}).`
        : `Hi ${order.name.split(/\s+/)[0]}, we couldn't give you a place at ${eventTitle} because ${why}.\n\nThe organiser will refund your payment of ${moneyText(order.amountMinor, order.currency)} (reference ${order.reference}).`,
  }).catch((err) => console.error("[payments] could not email refund notice:", err));
  return {
    status,
    message:
      status === "refunded"
        ? `We couldn't give you a place because ${why}. Your payment has been refunded; it can take a few working days to arrive.`
        : `We couldn't give you a place because ${why}. The organiser will refund your payment.`,
  };
}

/**
 * Finishes an order: asks Paystack whether it was paid and, if so, registers the
 * guest. Safe to call any number of times (the return page, the webhook, a reload).
 * null when the reference is unknown.
 */
export async function completeOrder(reference: string, now = new Date()): Promise<OrderOutcome | null> {
  const found = await loadOrder(reference);
  if (!found) return null;
  const { order, event, workspaceSlug, account } = found;
  const eventPath = `/e/${workspaceSlug}/${event.slug}`;

  if (order.status === "paid") {
    const code = await codeOf(order.registrationId);
    return code ? { status: "paid", ticketPath: `/t/${code}` } : { status: "failed", eventPath, message: "This ticket was cancelled." };
  }
  if (order.status === "refunded" || order.status === "refund_failed") {
    const why = REFUND_REASONS[order.failureReason ?? ""] ?? "it couldn't be completed";
    return {
      status: order.status,
      eventPath,
      message:
        order.status === "refunded"
          ? `We couldn't give you a place because ${why}. Your payment has been refunded.`
          : `We couldn't give you a place because ${why}. The organiser will refund your payment.`,
    };
  }
  if (!account) {
    return { status: "failed", eventPath, message: "Payments for this event are switched off. Contact the organiser." };
  }

  const secret = decryptSecret(account.secretKey);
  const paid = await paystack.verify(secret, reference);
  if (paid.status !== "success") {
    if (["failed", "reversed"].includes(paid.status)) {
      await db.update(orders).set({ status: "failed", failureReason: paid.gatewayResponse ?? paid.status }).where(eq(orders.id, order.id));
      return { status: "failed", eventPath, message: "You haven't been charged. You can try again from the event page, with the same card or another one." };
    }
    // Abandoned or still in progress: the guest can go back and finish while the place is held.
    return { status: "pending", continueUrl: order.expiresAt > now ? order.authorizationUrl : null, eventPath };
  }
  if (paid.amount !== order.amountMinor || paid.currency !== order.currency) {
    console.error(`[payments] ${reference}: paid ${paid.amount} ${paid.currency}, expected ${order.amountMinor} ${order.currency}`);
    return { ...(await refundOrder(order, secret, "amount_mismatch", event.title)), eventPath };
  }

  let code: string;
  try {
    code = await db.transaction(async (tx) => {
      const [current] = await tx.select().from(orders).where(eq(orders.id, order.id)).for("update");
      if (current!.status === "paid") {
        // Another call (the webhook or a reload) finished it a moment ago.
        const [r] = await tx.select({ code: registrations.ticketCode }).from(registrations).where(eq(registrations.id, current!.registrationId!));
        return r!.code;
      }
      if (current!.status !== "pending" && current!.status !== "failed") throw new NoPlace("ticket_gone");
      const tickets = await lockTickets(tx, event.id);
      if (!tickets.some((t) => t.id === order.ticketTypeId)) throw new NoPlace("ticket_gone");
      // Paid first: the order's own hold stops counting, then the place is checked.
      await tx
        .update(orders)
        .set({ status: "paid", paidAt: paid.paidAt ? new Date(paid.paidAt) : now, providerTransactionId: String(paid.id) })
        .where(eq(orders.id, order.id));
      const people = await upsertContacts(
        tx,
        event.workspaceId,
        [{ email: order.email, name: order.name, phone: order.phone, company: order.company, jobTitle: order.jobTitle }],
        "page",
      );
      const contactId = people.get(order.email)!.id;
      const added = await register(tx, { workspaceId: event.workspaceId, userId: null }, event, [{ contactId, ticketTypeId: order.ticketTypeId }], "page");
      if (!added.size) throw new NoPlace("already_registered");
      try {
        await assertCapacity(tx, event.id, tickets);
      } catch (err) {
        if (err instanceof AppError && err.code === "sold_out") throw new NoPlace("sold_out");
        throw err;
      }
      const [reg] = await tx
        .select({ id: registrations.id, code: registrations.ticketCode })
        .from(registrations)
        .where(and(eq(registrations.eventId, event.id), eq(registrations.contactId, contactId)));
      await tx.update(orders).set({ registrationId: reg!.id }).where(eq(orders.id, order.id));
      if (order.channel) await tx.update(registrations).set({ channel: order.channel }).where(eq(registrations.id, reg!.id));
      return reg!.code;
    });
  } catch (err) {
    if (!(err instanceof NoPlace)) throw err;
    // The transaction rolled back (the order is still pending): refund instead.
    return { ...(await refundOrder(order, secret, err.message as keyof typeof REFUND_REASONS, event.title)), eventPath };
  }

  await emailTicket(order.email, order.name, event, code, {
    paid: { amountMinor: order.amountMinor, currency: order.currency, reference },
  }).catch((err) => console.error("[payments] could not email ticket:", err));
  return { status: "paid", ticketPath: `/t/${code}` };
}

/**
 * POST /webhooks/paystack/{workspaceId}: Paystack telling us about a payment.
 * Signed with the workspace's secret key; anything unsigned is refused (401).
 * We only act on charge.success, and even then we ask Paystack again (completeOrder).
 */
export async function paystackWebhook(workspaceId: string, rawBody: string, signature: string | null): Promise<void> {
  const account = await paymentAccount(workspaceId);
  if (!account || !paystack.signatureMatches(decryptSecret(account.secretKey), rawBody, signature)) {
    throw new AppError(401, "invalid_signature", "Signature doesn't match.");
  }
  let body: { event?: string; data?: { reference?: string } };
  try {
    body = JSON.parse(rawBody);
  } catch {
    throw new AppError(400, "invalid_json", "The request body is not valid JSON.");
  }
  const reference = body.data?.reference;
  if (body.event !== "charge.success" || !reference) return;
  const [order] = await db.select({ workspaceId: orders.workspaceId }).from(orders).where(eq(orders.reference, reference)).limit(1);
  if (!order || order.workspaceId !== workspaceId) return; // not one of ours (the account may sell elsewhere too)
  await completeOrder(reference);
}

// ---------------------------------------------------------------- what organisers see

/** GET /events/{id}/payments: online payments for one event. */
export async function eventPayments(ctx: WorkspaceContext, eventRef: string): Promise<EventPaymentsDto> {
  const event = await findEventRow(ctx, eventRef);
  const rows = await db
    .select({ status: orders.status, n: count(), total: sum(orders.amountMinor).mapWith(Number) })
    .from(orders)
    .where(and(eq(orders.workspaceId, ctx.workspace.id), eq(orders.eventId, event.id)))
    .groupBy(orders.status);
  const of = (s: string) => rows.find((r) => r.status === s);
  return {
    currency: event.currency,
    paid: of("paid")?.n ?? 0,
    collectedMinor: of("paid")?.total ?? 0,
    refunded: of("refunded")?.n ?? 0,
    refundFailed: of("refund_failed")?.n ?? 0,
  };
}
