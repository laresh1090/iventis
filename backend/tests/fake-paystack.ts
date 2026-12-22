/**
 * A stand-in for Paystack's API, for tests only. It answers the four calls
 * Iventis makes (balance, initialize, verify, refund) like Paystack does, and
 * lets a test decide what happens: pay(), fail(), refuse refunds.
 * The tests point PAYSTACK_API_URL at it (vitest.config.ts).
 */
import { createServer, type IncomingMessage, type Server } from "node:http";

export const GOOD_KEY = `sk_test_${"a1b2c3d4".repeat(5)}`;

type Txn = { amount: number; currency: string; email: string; status: string; paidAmount?: number };

export function fakePaystack(port = 4599) {
  const txns = new Map<string, Txn>();
  const refunds: string[] = [];
  const options = { refuseRefunds: false, failInitialize: false, currencies: ["NGN"] };
  let server: Server;

  const read = (req: IncomingMessage) =>
    new Promise<Record<string, unknown>>((resolve) => {
      let data = "";
      req.on("data", (c) => (data += c));
      req.on("end", () => resolve(data ? JSON.parse(data) : {}));
    });

  const handler = async (req: IncomingMessage, send: (status: number, body: unknown) => void) => {
    if (req.headers.authorization !== `Bearer ${GOOD_KEY}`) return send(401, { status: false, message: "Invalid key" });
    const url = new URL(req.url ?? "/", "http://x");
    if (req.method === "GET" && url.pathname === "/balance") {
      return send(200, { status: true, message: "ok", data: options.currencies.map((currency) => ({ currency, balance: 0 })) });
    }
    if (req.method === "POST" && url.pathname === "/transaction/initialize") {
      const body = await read(req);
      if (options.failInitialize) return send(400, { status: false, message: "Currency not supported by merchant" });
      const reference = String(body.reference);
      txns.set(reference, { amount: Number(body.amount), currency: String(body.currency), email: String(body.email), status: "abandoned" });
      return send(200, { status: true, message: "ok", data: { authorization_url: `https://checkout.paystack.test/${reference}`, reference } });
    }
    const verify = url.pathname.match(/^\/transaction\/verify\/(.+)$/);
    if (req.method === "GET" && verify) {
      const t = txns.get(decodeURIComponent(verify[1]!));
      if (!t) return send(404, { status: false, message: "Transaction reference not found" });
      return send(200, {
        status: true,
        message: "ok",
        data: {
          status: t.status,
          amount: t.paidAmount ?? t.amount,
          currency: t.currency,
          id: 4242,
          paid_at: t.status === "success" ? new Date().toISOString() : null,
          gateway_response: t.status === "success" ? "Approved" : t.status === "failed" ? "Declined" : null,
        },
      });
    }
    if (req.method === "POST" && url.pathname === "/refund") {
      const body = await read(req);
      if (options.refuseRefunds) return send(400, { status: false, message: "Refund not allowed" });
      refunds.push(String(body.transaction));
      return send(200, { status: true, message: "Refund queued", data: {} });
    }
    send(404, { status: false, message: "Not found" });
  };

  return {
    txns,
    refunds,
    options,
    /** The guest pays (optionally a different amount, to test the amount check). */
    pay(reference: string, paidAmount?: number) {
      const t = txns.get(reference)!;
      t.status = "success";
      if (paidAmount !== undefined) t.paidAmount = paidAmount;
    },
    fail(reference: string) {
      txns.get(reference)!.status = "failed";
    },
    start: () =>
      new Promise<void>((resolve) => {
        server = createServer((req, res) =>
          handler(req, (status, body) => {
            res.writeHead(status, { "content-type": "application/json" });
            res.end(JSON.stringify(body));
          }),
        );
        server.listen(port, "127.0.0.1", resolve);
      }),
    stop: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
