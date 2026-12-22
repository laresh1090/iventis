/**
 * Paid tickets end to end, against a stand-in Paystack (fake-paystack.ts):
 * connecting an account, the fee, holding a place, paying, the webhook, and
 * every way a payment can fail to become a place (and get refunded).
 */
import { createHmac } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import { db } from "../src/db/client.ts";
import { contacts, emailOutbox, orders, paymentAccounts, registrations } from "../src/db/schema/index.ts";
import * as events from "../src/services/events.ts";
import * as guests from "../src/services/guests.ts";
import * as pages from "../src/services/pages.ts";
import * as payments from "../src/services/payments.ts";
import { feeForGuest, paystackFee } from "../src/shared/paystack-fee.ts";
import { fakePaystack, GOOD_KEY } from "./fake-paystack.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = {
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  publish: handle(endpoints.publishEvent, ({ ctx, params }) => events.publishEvent(ctx, params.id)),
  addGuest: handle(endpoints.addGuest, ({ ctx, params, body }) => guests.addGuest(ctx, params.id, body)),
  register: handle(endpoints.registerOnPage, ({ params, body }) => pages.registerOnPage(params.workspace, params.event, body)),
  settings: handle(endpoints.getPaymentSettings, ({ ctx }) => payments.getPaymentSettings(ctx)),
  connect: handle(endpoints.connectPaystack, ({ ctx, body }) => payments.connectPaystack(ctx, body)),
  disconnect: handle(endpoints.disconnectPaystack, ({ ctx }) => payments.disconnectPaystack(ctx)),
  eventPayments: handle(endpoints.eventPayments, ({ ctx, params }) => payments.eventPayments(ctx, params.id)),
  webhook: handle(endpoints.paystackWebhook, async ({ params, request: r }) =>
    payments.paystackWebhook(params.workspaceId, await r.text(), r.headers.get("x-paystack-signature")),
  ),
};

const call = (route: Route, params: Record<string, string> = {}, init: Parameters<typeof request>[1] = {}) =>
  route(request("/x", init), { params: Promise.resolve(params) });
const json = async (res: Response) => ({ status: res.status, body: await res.json() });

const paystack = fakePaystack();
let organiser: string;
let doorStaff: string;
let workspaceId: string;
let eventId: string;
let ticket: Record<string, string>;
const where = { workspace: "pay-house", event: "paid-night" };
let ip = 0;

const register = (n: string, ticketName = "Standard", extra: object = {}) =>
  call(routes.register, where, {
    method: "POST",
    headers: { "x-real-ip": `10.1.0.${++ip}` },
    body: { ticketTypeId: ticket[ticketName], name: `Buyer ${n}`, email: `buyer-${n}@example.test`, ...extra },
  }).then(json);
const orderOf = async (email: string) => (await db.select().from(orders).where(eq(orders.email, email)))[0]!;

beforeAll(async () => {
  await paystack.start();
  await resetDatabase();
  const o = await signUp("Ola Organiser", "ola@example.test");
  workspaceId = await createWorkspace(o.cookie, "Pay House", "pay-house");
  organiser = o.cookie;
  const d = await signUp("Dayo Door", "dayo@example.test");
  await addMember(workspaceId, d.id, "door_staff");
  doorStaff = await signIn("dayo@example.test");
  const created = await json(
    await routes.createEvent(
      request("/events", {
        method: "POST",
        cookie: organiser,
        body: {
          title: "Paid Night",
          category: "party",
          format: "in_person",
          summary: "Music.",
          description: "All night.",
          startsLocal: "2030-06-01T20:00",
          endsLocal: "2030-06-02T02:00",
          timezone: "Africa/Lagos",
          venueName: "The Club",
          city: "Lagos",
          currency: "NGN",
          absorbFees: false,
          registrationForm: { phone: false, company: false },
          tickets: [
            { name: "Standard", priceMinor: 2_500_000, capacity: 2 },
            { name: "VIP", priceMinor: 6_000_000, capacity: 10 },
          ],
        },
      }),
    ),
  );
  eventId = created.body.id;
  ticket = Object.fromEntries((created.body.tickets as { id: string; name: string }[]).map((t) => [t.name, t.id]));
  expect((await call(routes.publish, { id: eventId }, { method: "POST", cookie: organiser })).status).toBe(200);
});

afterAll(() => paystack.stop());

describe("Paystack's fee", () => {
  it("matches Paystack's NGN pricing (1.5% + ₦100, ₦100 waived under ₦2,500, capped at ₦2,000)", () => {
    expect(paystackFee(100_000)).toBe(1_500); // ₦1,000 → ₦15
    expect(paystackFee(2_500_000)).toBe(47_500); // ₦25,000 → ₦475
    expect(paystackFee(50_000_000)).toBe(200_000); // capped at ₦2,000
  });

  it("adds just enough for the organiser to receive the full price", () => {
    for (const price of [50_000, 100_000, 240_000, 250_000, 2_500_000, 12_000_000, 20_000_000]) {
      const fee = feeForGuest(price, "NGN", false);
      expect(price + fee - paystackFee(price + fee)).toBeGreaterThanOrEqual(price);
      expect(price + fee - 1 - paystackFee(price + fee - 1)).toBeLessThan(price);
    }
    expect(feeForGuest(2_500_000, "NGN", true)).toBe(0); // absorbed
    expect(feeForGuest(2_500_000, "USD", false)).toBe(0); // only NGN pricing is known
    expect(feeForGuest(0, "NGN", false)).toBe(0);
  });
});

describe("connecting Paystack", () => {
  it("refuses keys that aren't secret keys, or that Paystack rejects", async () => {
    const wrong = await call(routes.connect, {}, { method: "PUT", cookie: organiser, body: { secretKey: "pk_test_123" } });
    expect(wrong.status).toBe(400);
    const rejected = await json(
      await call(routes.connect, {}, { method: "PUT", cookie: organiser, body: { secretKey: `sk_test_${"z".repeat(40)}` } }),
    );
    expect(rejected.status).toBe(422);
    expect(rejected.body.error.code).toBe("paystack_key_rejected");
  });

  it("lets only organisers connect", async () => {
    const res = await call(routes.connect, {}, { method: "PUT", cookie: doorStaff, body: { secretKey: GOOD_KEY } });
    expect(res.status).toBe(403);
  });

  it("checks the key, stores it encrypted and never shows it again", async () => {
    const { status, body } = await json(await call(routes.connect, {}, { method: "PUT", cookie: organiser, body: { secretKey: GOOD_KEY } }));
    expect(status).toBe(200);
    expect(body.paystack).toMatchObject({ mode: "test", keyLast4: GOOD_KEY.slice(-4), currencies: ["NGN"] });
    expect(body.paystack.webhookUrl).toBe(`http://localhost:3000/api/v1/webhooks/paystack/${workspaceId}`);
    const [row] = await db.select().from(paymentAccounts).where(eq(paymentAccounts.workspaceId, workspaceId));
    expect(row!.secretKey).not.toContain(GOOD_KEY.slice(8));
    expect(row!.secretKey.startsWith("v1.")).toBe(true);
    const seen = await json(await call(routes.settings, {}, { cookie: doorStaff }));
    expect(JSON.stringify(seen.body)).not.toContain(GOOD_KEY);
  });

  it("opens paid tickets on the page, with the fee shown", async () => {
    const page = await pages.publicPage("pay-house", "paid-night");
    expect(page.payments).toBe(true);
    expect(page.tickets[0]).toMatchObject({ name: "Standard", priceMinor: 2_500_000, feeMinor: feeForGuest(2_500_000, "NGN", false) });
  });
});

describe("paying for a ticket", () => {
  let reference: string;

  it("holds a place and sends the guest to Paystack", async () => {
    const { status, body } = await register("1");
    expect(status).toBe(200);
    expect(body).toMatchObject({ status: "payment_required", ticketPath: null });
    const order = await orderOf("buyer-1@example.test");
    reference = order.reference;
    expect(body.paymentUrl).toBe(`https://checkout.paystack.test/${reference}`);
    expect(order).toMatchObject({ status: "pending", priceMinor: 2_500_000, amountMinor: 2_500_000 + order.feeMinor, currency: "NGN" });
    expect(paystack.txns.get(reference)!.amount).toBe(order.amountMinor);
    // The place is held: one of two left. Nobody is a guest or contact yet.
    expect((await pages.publicPage("pay-house", "paid-night")).tickets[0]!.left).toBe(1);
    expect(await db.select().from(contacts).where(eq(contacts.email, "buyer-1@example.test"))).toHaveLength(0);
  });

  it("waits while the payment isn't finished", async () => {
    const outcome = await payments.completeOrder(reference);
    expect(outcome).toMatchObject({ status: "pending", continueUrl: `https://checkout.paystack.test/${reference}` });
  });

  it("registers the guest once Paystack confirms, exactly once", async () => {
    paystack.pay(reference);
    const outcome = await payments.completeOrder(reference);
    expect(outcome?.status).toBe("paid");
    const again = await payments.completeOrder(reference);
    expect(again).toEqual(outcome);

    // The webhook for the same payment changes nothing.
    const raw = JSON.stringify({ event: "charge.success", data: { reference } });
    const signature = createHmac("sha512", GOOD_KEY).update(raw).digest("hex");
    const hook = await routes.webhook(
      new Request("http://localhost:3000/x", { method: "POST", body: raw, headers: { "x-paystack-signature": signature } }),
      { params: Promise.resolve({ workspaceId }) },
    );
    expect(hook.status).toBe(200);

    const regs = await db
      .select({ source: registrations.source, code: registrations.ticketCode })
      .from(registrations)
      .innerJoin(contacts, eq(contacts.id, registrations.contactId))
      .where(eq(contacts.email, "buyer-1@example.test"));
    expect(regs).toEqual([{ source: "page", code: (outcome as { ticketPath: string }).ticketPath.slice(3) }]);
    const order = await orderOf("buyer-1@example.test");
    expect(order.status).toBe("paid");
    const mail = await db.select().from(emailOutbox).where(and(eq(emailOutbox.to, "buyer-1@example.test"), eq(emailOutbox.kind, "ticket")));
    expect(mail).toHaveLength(1);
    expect(mail[0]!.text).toContain(`reference ${reference}`);
  });

  it("refuses webhooks that aren't signed with the account's key", async () => {
    const raw = JSON.stringify({ event: "charge.success", data: { reference } });
    const res = await routes.webhook(
      new Request("http://localhost:3000/x", { method: "POST", body: raw, headers: { "x-paystack-signature": "0".repeat(128) } }),
      { params: Promise.resolve({ workspaceId }) },
    );
    expect(res.status).toBe(401);
  });

  it("never charges someone who already has a place", async () => {
    const { body } = await register("1");
    expect(body.status).toBe("already_registered");
    expect(await db.select().from(orders).where(eq(orders.email, "buyer-1@example.test"))).toHaveLength(1);
  });

  it("counts places held by people paying, for guests and for the team", async () => {
    expect((await register("2")).body.status).toBe("payment_required"); // the last place, held
    const third = await register("3");
    expect(third.body.error.code).toBe("sold_out");
    const byHand = await json(
      await call(routes.addGuest, { id: eventId }, {
        method: "POST",
        cookie: organiser,
        body: { name: "Late Friend", email: "late@example.test", ticketTypeId: ticket.Standard, source: "manual" },
      }),
    );
    expect(byHand.status).toBe(422);
    expect(byHand.body.error.message).toContain("held for people paying now");
  });

  it("refunds a payment that arrives after the hold ran out and the place was given away", async () => {
    const order = await orderOf("buyer-2@example.test");
    await db.update(orders).set({ expiresAt: new Date(Date.now() - 60_000) }).where(eq(orders.id, order.id));
    const added = await call(routes.addGuest, { id: eventId }, {
      method: "POST",
      cookie: organiser,
      body: { name: "Late Friend", email: "late@example.test", ticketTypeId: ticket.Standard, source: "manual" },
    });
    expect(added.status).toBe(201);
    paystack.pay(order.reference);
    const outcome = await payments.completeOrder(order.reference);
    expect(outcome).toMatchObject({ status: "refunded" });
    expect(paystack.refunds).toContain(order.reference);
    expect((await orderOf("buyer-2@example.test")).status).toBe("refunded");
    const mail = await db.select().from(emailOutbox).where(and(eq(emailOutbox.to, "buyer-2@example.test"), eq(emailOutbox.kind, "refund")));
    expect(mail[0]!.text).toContain("sold out");
  });

  it("marks a refund Paystack refuses, so the organiser can refund by hand", async () => {
    expect((await register("4", "VIP")).body.status).toBe("payment_required");
    const order = await orderOf("buyer-4@example.test");
    paystack.pay(order.reference, order.amountMinor - 100); // paid the wrong amount
    paystack.options.refuseRefunds = true;
    expect(await payments.completeOrder(order.reference)).toMatchObject({ status: "refund_failed" });
    paystack.options.refuseRefunds = false;
    const summary = await json(await call(routes.eventPayments, { id: eventId }, { cookie: doorStaff }));
    expect(summary.body).toMatchObject({ currency: "NGN", paid: 1, refunded: 1, refundFailed: 1 });
    expect(summary.body.collectedMinor).toBe((await orderOf("buyer-1@example.test")).amountMinor);
  });

  it("records a declined payment and frees the place", async () => {
    expect((await register("5", "VIP")).body.status).toBe("payment_required");
    const order = await orderOf("buyer-5@example.test");
    paystack.fail(order.reference);
    expect(await payments.completeOrder(order.reference)).toMatchObject({ status: "failed" });
    expect((await orderOf("buyer-5@example.test")).status).toBe("failed");
  });

  it("frees the place when Paystack won't start the checkout", async () => {
    paystack.options.failInitialize = true;
    const res = await register("6", "VIP");
    paystack.options.failInitialize = false;
    expect(res.status).toBe(502);
    expect((await orderOf("buyer-6@example.test")).status).toBe("failed");
  });
});

describe("disconnecting", () => {
  it("stops paid tickets being sold at once", async () => {
    expect((await call(routes.disconnect, {}, { method: "DELETE", cookie: organiser })).status).toBe(200);
    expect((await pages.publicPage("pay-house", "paid-night")).payments).toBe(false);
    const res = await register("7", "VIP");
    expect(res.body.error.code).toBe("payment_not_available");
  });
});
