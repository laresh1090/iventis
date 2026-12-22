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
 *
 * Run: npm run practice-site --workspace extension
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = join(dirname(fileURLToPath(import.meta.url)), "practice-site");
const port = Number(process.env.PRACTICE_PORT ?? 4600);
const published = new Map(); // id -> event, kept in memory while the server runs

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  const send = (status, type, body) => {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
    res.end(body);
  };
  if (req.method === "POST" && url.pathname === "/api/publish") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const id = String(100000 + published.size + 1);
    published.set(id, JSON.parse(body || "{}"));
    return send(200, "application/json", JSON.stringify({ id }));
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
