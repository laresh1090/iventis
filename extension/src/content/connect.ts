/**
 * Runs on the Iventis web app's own pages (and nowhere else: see the
 * manifest's content_scripts). It is the bridge between the app's
 * /extension/connect page and the extension:
 *
 *   app page  --window.postMessage({ source: "iventis-app", type: "connect", token })-->  this script
 *   this script  --chrome.runtime.sendMessage("connect:token")-->  service worker (checks it with Iventis)
 *   this script  --window.postMessage({ source: "iventis-extension", type: "connected" | "connect-failed" })-->  app page
 *
 * It also says hello (with whether it's connected) so the page knows the
 * extension is installed, and passes on "open-panel" (the app's "Open the
 * extension" button): the service worker opens the side panel on that event, and
 * "read-all" (the Sync page's "Sync everything now"): the service worker brings
 * in guests from every live listing (background/reads.ts startAllReads). Messages are only accepted from this very window
 * and this page's own origin, so another site or frame can't feed it a token.
 */
import { send } from "../shared/messages.ts";

const FROM_APP = "iventis-app";
const FROM_EXTENSION = "iventis-extension";

function post(data: Record<string, unknown>) {
  window.postMessage({ source: FROM_EXTENSION, ...data }, window.location.origin);
}

async function hello() {
  try {
    const status = await send<{ version: string; connected: boolean; workspace: string | null; user: string | null } | null>({ type: "connect:status" });
    if (status) post({ type: "hello", ...status });
  } catch {
    // The extension was updated or reloaded: this old copy can't talk to it any more. Stay quiet.
  }
}

window.addEventListener("message", async (event: MessageEvent) => {
  if (event.source !== window || event.origin !== window.location.origin) return;
  const data = event.data as { source?: string; type?: string; token?: unknown } | null;
  if (!data || data.source !== FROM_APP) return;
  if (data.type === "ping") return hello();
  if (data.type === "open-panel") {
    const eventId = typeof (data as { eventId?: unknown }).eventId === "string" ? (data as { eventId: string }).eventId : null;
    // Sent at once, inside the organiser's click: Chrome only opens the side panel for a click.
    send({ type: "panel:open", eventId }).then(
      () => post({ type: "panel-opened" }),
      (err) => post({ type: "panel-failed", message: err instanceof Error ? err.message : "The extension couldn't open." }),
    );
    return;
  }
  if (data.type === "read-all") {
    send({ type: "reads:all" }).then(
      (result) => post({ type: "read-all-started", ...(result as object) }),
      (err) => post({ type: "read-all-failed", message: err instanceof Error ? err.message : "The extension couldn't start." }),
    );
    return;
  }
  if (data.type === "connect" && typeof data.token === "string" && /^ivx_[\w-]{20,200}$/.test(data.token)) {
    try {
      const result = await send<{ user: { name: string }; workspace: { name: string } }>({ type: "connect:token", token: data.token });
      post({ type: "connected", user: result.user.name, workspace: result.workspace.name });
    } catch (err) {
      post({ type: "connect-failed", message: err instanceof Error ? err.message : "The extension couldn't connect." });
    }
  }
});

hello();
