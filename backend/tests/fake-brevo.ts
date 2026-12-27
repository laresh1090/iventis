/**
 * A stand-in for Brevo's API, for tests only. It answers the four calls
 * Iventis makes (account, senders, send, events) like Brevo does, keeps every
 * email "sent", and lets a test decide what happens: refuse a key, be down for
 * a while, report events (delivered, opened, bounced...).
 * The tests point BREVO_API_URL at it (vitest.config.ts).
 */
import { createServer, type IncomingMessage, type Server } from "node:http";

/** The organiser's key, and Iventis's own key (each is its own "account"). */
export const ORGANISER_KEY = `xkeysib-${"0a1b2c3d".repeat(8)}-Org0rganiser0Key`;
export const IVENTIS_KEY = `xkeysib-${"9f8e7d6c".repeat(8)}-Iventis0Own0Key0`;

export type SentEmail = {
  key: string;
  messageId: string;
  sender: { name: string; email: string };
  to: { email: string }[];
  replyTo?: { email: string };
  subject: string;
  htmlContent: string;
  textContent: string;
  headers?: Record<string, string>;
  tags?: string[];
};

type Ev = { messageId: string; email: string; event: string; date: string; reason?: string; link?: string };

export function fakeBrevo(port = 4598) {
  const sent: SentEmail[] = [];
  const events = new Map<string, Ev[]>(); // per key
  const options = {
    /** Keys Brevo accepts. */
    keys: new Set([ORGANISER_KEY, IVENTIS_KEY]),
    /** Senders per key. */
    senders: new Map<string, { id: number; name: string; email: string; active: boolean }[]>([
      [
        ORGANISER_KEY,
        [
          { id: 1, name: "Lagos Founders", email: "hello@lagosfounders.example", active: true },
          { id: 2, name: "Unverified", email: "new@lagosfounders.example", active: false },
        ],
      ],
      [IVENTIS_KEY, [{ id: 9, name: "Iventis", email: "hello@iventis.example", active: true }]],
    ]),
    /** While > 0, sends answer 503 (and the count goes down). */
    downFor: 0,
    /** Answer every send with this 400 message instead. */
    rejectSend: null as string | null,
    /** Answer 401 "unrecognised IP address" for this key. */
    ipBlocked: null as string | null,
  };
  let server: Server;
  let n = 0;

  const read = (req: IncomingMessage) =>
    new Promise<Record<string, unknown>>((resolve) => {
      let data = "";
      req.on("data", (c) => (data += c));
      req.on("end", () => resolve(data ? JSON.parse(data) : {}));
    });

  const handler = async (req: IncomingMessage, send: (status: number, body: unknown) => void) => {
    const key = String(req.headers["api-key"] ?? "");
    if (options.ipBlocked === key) return send(401, { code: "unauthorized", message: "We have detected you are using an unrecognised IP address 127.0.0.1." });
    if (!options.keys.has(key)) return send(401, { code: "unauthorized", message: "Key not found" });
    const url = new URL(req.url ?? "/", "http://x");
    if (req.method === "GET" && url.pathname === "/account") {
      return send(200, {
        email: key === ORGANISER_KEY ? "ngozi@lagosfounders.example" : "tech@iventis.example",
        companyName: key === ORGANISER_KEY ? "Lagos Founders Meetup" : "Iventis",
        plan: [{ type: "free", creditsType: "sendLimit", credits: 300 }],
      });
    }
    if (req.method === "GET" && url.pathname === "/senders") {
      return send(200, { senders: options.senders.get(key) ?? [] });
    }
    if (req.method === "POST" && url.pathname === "/smtp/email") {
      const body = (await read(req)) as unknown as Omit<SentEmail, "key" | "messageId">;
      if (options.downFor > 0) {
        options.downFor--;
        return send(503, { code: "service_unavailable", message: "Service temporarily unavailable" });
      }
      if (options.rejectSend) return send(400, { code: "invalid_parameter", message: options.rejectSend });
      const sender = (options.senders.get(key) ?? []).find((s) => s.email === body.sender.email && s.active);
      if (!sender) return send(400, { code: "invalid_parameter", message: "Sender is not valid" });
      const messageId = `<20261227.${++n}@smtp-relay.fake>`;
      sent.push({ key, messageId, ...body });
      return send(201, { messageId });
    }
    if (req.method === "GET" && url.pathname === "/smtp/statistics/events") {
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 2500);
      return send(200, { events: (events.get(key) ?? []).slice(offset, offset + limit) });
    }
    send(404, { code: "not_found", message: "Not found" });
  };

  return {
    sent,
    options,
    /** Brevo reports something about a sent email. */
    report(messageId: string, event: string, extra: { reason?: string; link?: string; date?: string } = {}) {
      const email = sent.find((s) => s.messageId === messageId);
      if (!email) throw new Error(`no sent email ${messageId}`);
      const list = events.get(email.key) ?? [];
      list.push({ messageId, email: email.to[0]!.email, event, date: extra.date ?? new Date().toISOString(), reason: extra.reason, link: extra.link });
      events.set(email.key, list);
    },
    reset() {
      sent.length = 0;
      events.clear();
      options.downFor = 0;
      options.rejectSend = null;
      options.ipBlocked = null;
      options.keys = new Set([ORGANISER_KEY, IVENTIS_KEY]);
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
