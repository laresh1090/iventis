/**
 * The practice platform: a pretend event platform on http://127.0.0.1:4600,
 * used to try the extension end to end without a real platform account, and
 * in the demo ("Practice platform" site pack, backend/site-packs/practice.json).
 *
 * It behaves like the real ones do, on purpose:
 *   - a create-event form in 4 steps that change WITHOUT a page load (like React apps)
 *   - values kept in the page's own state, updated only by input/change events
 *     (a value set without those events is lost when the step changes)
 *   - a scripted dropdown (start time), a rich-text editor (description),
 *     and an address box that only appears for in-person events
 *   - a "published" page at /events/<number> with a link to the public listing
 *     and one to the event's attendees
 *   - an attendee list at /manage/<number>/attendees (two-way, D-72): drawn by
 *     script after the page loads, 5 people a page with a "Next" button, a CSV
 *     export, and buttons to add, cancel and refund bookings so every change
 *     the extension must follow can be tried
 *
 * Everything is kept in memory while the server runs.
 * Run: npm run practice-site --workspace extension
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = join(dirname(fileURLToPath(import.meta.url)), "practice-site");
const port = Number(process.env.PRACTICE_PORT ?? 4600);
const published = new Map(); // id -> event
const bookings = new Map(); // id -> [booking]

// People who "book" on the practice platform. Example addresses only (example.com never delivers mail).
const PEOPLE = [
  ["Amara", "Okafor", "Paystack", "Twitter"],
  ["Tunde", "Bakare", "Andela", "A friend"],
  ["Kemi", "Adeyemi", "", "Instagram"],
  ["Chidi", "Nwosu", "Flutterwave", "Practice Events"],
  ["Zainab", "Bello", "Kuda", "A friend"],
  ["Femi", "Johnson", "", "LinkedIn"],
  ["Ngozi", "Eze", "Moniepoint", "Twitter"],
  ["Bayo", "Adewale", "Interswitch", "Newsletter"],
  ["Halima", "Musa", "", "Instagram"],
  ["Emeka", "Obi", "Piggyvest", "A friend"],
  ["Funke", "Alade", "Cowrywise", "LinkedIn"],
  ["Segun", "Ojo", "", "Practice Events"],
];

function book(id, n, status = "Attending") {
  const ev = published.get(id) ?? {};
  const [first, last, company, heard] = PEOPLE[n % PEOPLE.length];
  const round = Math.floor(n / PEOPLE.length);
  const price = ev.free || !Number(ev.price) ? 0 : Number(ev.price);
  return {
    attendeeId: `A${id}-${n + 1}`,
    order: String(5000 + n + 1),
    first,
    last,
    email: `${first}.${last}${round ? round + 1 : ""}@example.com`.toLowerCase(),
    phone: `+234 80${String(31234567 + n * 7919).slice(0, 8)}`,
    ticket: ev.ticketName || "General admission",
    orderedAt: new Date(Date.now() - (12 - n) * 3_600_000).toISOString(),
    paid: price,
    status,
    company,
    heard,
  };
}

const money = (naira) => (naira ? `₦${naira.toLocaleString("en-NG", { minimumFractionDigits: 2 })}` : "Free");
const csvCell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const shortDate = (iso) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  const send = (status, type, body, extra = {}) => {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store", ...extra });
    res.end(body);
  };
  const json = (status, body) => send(status, "application/json", JSON.stringify(body));

  if (req.method === "POST" && url.pathname === "/api/publish") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const id = String(100000 + published.size + 1);
    published.set(id, JSON.parse(body || "{}"));
    // A new listing starts with 7 bookings; the 7th has already cancelled.
    bookings.set(id, [...Array.from({ length: 6 }, (_, n) => book(id, n)), book(id, 6, "Cancelled")]);
    return json(200, { id });
  }

  // The attendee list's data, and the organiser's changes to it.
  const api = /^\/api\/events\/(\d+)\/attendees(?:\/([^/]+)\/(cancel|refund))?$/.exec(url.pathname);
  if (api) {
    const [, id, attendeeId, action] = api;
    const list = bookings.get(id);
    if (!list) return json(404, { error: "No such event" });
    if (req.method === "POST" && !attendeeId) {
      list.push(book(id, list.length));
      return json(200, list.at(-1));
    }
    if (req.method === "POST" && attendeeId) {
      const b = list.find((x) => x.attendeeId === attendeeId);
      if (!b) return json(404, { error: "No such attendee" });
      b.status = action === "refund" ? "Refunded" : "Cancelled";
      return json(200, b);
    }
    return json(200, { event: published.get(id)?.title ?? "", attendees: list });
  }

  // The CSV export, as platforms offer it ("Export" on the attendee list).
  const csv = /^\/manage\/(\d+)\/attendees\.csv$/.exec(url.pathname);
  if (csv) {
    const list = bookings.get(csv[1]);
    if (!list) return send(404, "text/plain", "Not found");
    const head = ["Order #", "Attendee ID", "First name", "Last name", "Email", "Phone", "Ticket type", "Order date", "Amount paid", "Status", "Company", "How did you hear about us?"];
    const rows = list.map((b) => [b.order, b.attendeeId, b.first, b.last, b.email, b.phone, b.ticket, shortDate(b.orderedAt), money(b.paid), b.status, b.company, b.heard]);
    const text = [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
    return send(200, "text/csv; charset=utf-8", `\uFEFF${text}\r\n`, { "content-disposition": `attachment; filename="attendees-${csv[1]}.csv"` });
  }

  if (url.pathname === "/app.js") return send(200, "text/javascript", await readFile(join(here, "app.js")));
  if (url.pathname.startsWith("/e/")) {
    const ev = published.get(url.pathname.slice(3));
    if (!ev) return send(404, "text/html", "<h1>Not found</h1>");
    const rows = Object.entries(ev).map(([k, v]) => `<tr><th>${k}</th><td>${String(v).replace(/</g, "&lt;")}</td></tr>`).join("");
    return send(200, "text/html", `<!doctype html><title>${ev.title}</title><h1>${ev.title}</h1><table>${rows}</table>`);
  }
  // Everything else is the app (it reads the address itself).
  return send(200, "text/html", await readFile(join(here, "index.html")));
}).listen(port, "127.0.0.1", () => console.log(`Practice platform on http://127.0.0.1:${port}/create`));

