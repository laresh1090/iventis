"use client";

/**
 * The web app's side of the browser extension:
 *
 *   <ConnectExtension />   the /extension/connect page. Finds the extension
 *                          (it answers a "ping" with "hello"), then "Connect
 *                          this browser" creates a token
 *                          (POST /extension/browsers) and hands it to the
 *                          extension with window.postMessage. The extension's
 *                          connect script only accepts it from this origin.
 *   <BrowserSettings />    Settings > Browser extension: the connected browsers,
 *                          each with Disconnect (the token stops working at once).
 *   <OpenExtension />      "Open the extension" on an event: asks the extension
 *                          (window.postMessage "open-panel") to open its side
 *                          panel on this event. Without the extension (no
 *                          "hello"), it leads to /extension/connect instead.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { BrowserDto, ConnectedBrowserDto } from "@iventis/backend/schemas/extension";
import { FormAlert } from "@/components/auth/auth-forms";
import { toast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api";

const FROM_APP = "iventis-app";
const FROM_EXTENSION = "iventis-extension";

type Hello = { version: string; connected: boolean; workspace: string | null; user: string | null };
export type Found = { state: "looking" } | { state: "missing" } | ({ state: "found" } & Hello);

const message = (err: unknown) => (err instanceof ApiError ? err.message : "Something went wrong. Please try again.");

export function postToExtension(data: Record<string, unknown>) {
  window.postMessage({ source: FROM_APP, ...data }, window.location.origin);
}

/** Listens for the extension's messages on this page; the handler gets only real ones. */
export function useExtensionMessages(handler: (data: Record<string, unknown>) => void) {
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== window.location.origin) return;
      const data = e.data as Record<string, unknown> | null;
      if (data && data.source === FROM_EXTENSION) handler(data);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [handler]);
}

/** "Chrome on Windows", "Edge on macOS"… for the browsers list. */
export function browserLabel(): string {
  const ua = navigator.userAgent;
  const name = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Brave/.test(ua) ? "Brave" : /Chrome\//.test(ua) ? "Chrome" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : null;
  return os ? `${name} on ${os}` : name;
}

export function ConnectExtension({ workspace, user }: { workspace: string; user: string }) {
  const [found, setFound] = useState<Found>({ state: "looking" });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const [handler] = useState(() => (data: Record<string, unknown>) => {
    if (data.type === "hello") setFound({ state: "found", ...(data as unknown as Hello) });
    if (data.type === "connected") {
      setBusy(false);
      setDone(true);
      setFound((f) => (f.state === "found" ? { ...f, connected: true, workspace: String(data.workspace), user: String(data.user) } : f));
    }
    if (data.type === "connect-failed") {
      setBusy(false);
      setProblem(String(data.message ?? "The extension couldn't connect."));
    }
  });
  useExtensionMessages(handler);

  // Ask a few times: the extension's script may start after this page does.
  useEffect(() => {
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      postToExtension({ type: "ping" });
      if (tries >= 6) {
        clearInterval(timer);
        setFound((f) => (f.state === "looking" ? { state: "missing" } : f));
      }
    }, 400);
    postToExtension({ type: "ping" });
    return () => clearInterval(timer);
  }, []);

  async function connect() {
    setBusy(true);
    setProblem(null);
    try {
      const created = await api<ConnectedBrowserDto>("/extension/browsers", { method: "POST", body: { label: browserLabel() } });
      postToExtension({ type: "connect", token: created.token });
      // The answer ("connected" / "connect-failed") arrives through the listener above.
      setTimeout(() => setBusy((b) => (b ? (setProblem("The extension didn't answer. Reload this page and try again."), false) : b)), 15000);
    } catch (err) {
      setProblem(message(err));
      setBusy(false);
    }
  }

  const sameWorkspace = found.state === "found" && found.connected && found.workspace === workspace;

  return (
    <section className="overflow-hidden rounded-[28px] bg-white ring-1 ring-forest-900/10">
      <div className="relative isolate bg-forest-900 px-6 py-8 text-white sm:px-10">
        <div aria-hidden="true" className="absolute -right-10 -top-16 -z-10 h-56 w-56 rounded-full bg-gold-400/20" />
        <span className="grid h-14 w-14 rotate-[-8deg] place-items-center rounded-2xl bg-gold-400 text-2xl text-forest-950">
          <i className="fa-solid fa-puzzle-piece" />
        </span>
        <h1 className="mt-5 font-display text-3xl font-bold sm:text-4xl">Connect the browser extension</h1>
        <p className="mt-2 max-w-xl text-white/70">
          The extension fills in your events on other platforms’ create-event forms. You check each step and press Publish yourself.
        </p>
      </div>

      <div className="space-y-5 px-6 py-8 sm:px-10">
        {problem && <FormAlert>{problem}</FormAlert>}

        {found.state === "looking" && (
          <p className="flex items-center gap-3 text-ink-500">
            <i className="fa-solid fa-spinner fa-spin" /> Looking for the extension in this browser…
          </p>
        )}

        {found.state === "missing" && (
          <div className="rounded-2xl bg-paper p-5">
            <b className="block text-forest-900">The extension isn’t in this browser yet</b>
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-ink-700">
              <li>Add the Iventis extension to Chrome (or Edge, Brave, Opera).</li>
              <li>Come back to this page and reload it.</li>
            </ol>
            <button type="button" onClick={() => window.location.reload()} className="mt-4 rounded-full bg-forest-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-800">
              <i className="fa-regular fa-arrows-rotate mr-1.5" />I’ve added it, check again
            </button>
          </div>
        )}

        {found.state === "found" && (done || sameWorkspace) && (
          <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-brand-50 p-5 ring-1 ring-brand-500/20">
            <span className="grid h-11 w-11 place-items-center rounded-full bg-brand-500 text-white">
              <i className="fa-solid fa-check" />
            </span>
            <div className="min-w-0 flex-1">
              <b className="block text-forest-900">This browser is connected to {found.workspace}</b>
              <span className="text-sm text-ink-500">Open an event platform’s site, then the Iventis panel from the extension’s button in the toolbar.</span>
            </div>
            <Link href="/sync" className="rounded-full bg-forest-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-800">
              Platform sync
            </Link>
          </div>
        )}

        {found.state === "found" && !done && !sameWorkspace && (
          <>
            {found.connected && (
              <p className="rounded-2xl bg-gold-100 p-4 text-sm text-gold-700">
                The extension is connected to <b>{found.workspace}</b>. Connecting here moves it to <b>{workspace}</b>.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-4">
              <div className="min-w-0 flex-1">
                <b className="block text-forest-900">Iventis extension {found.version} found</b>
                <span className="text-sm text-ink-500">
                  It will act as {user} in {workspace}.
                </span>
              </div>
              <button
                type="button"
                onClick={connect}
                disabled={busy}
                aria-busy={busy}
                className="inline-flex items-center gap-2 rounded-full bg-gold-400 px-6 py-3 font-semibold text-forest-950 hover:bg-gold-300 disabled:opacity-60"
              >
                {busy ? <i className="fa-solid fa-spinner fa-spin" /> : <i className="fa-regular fa-link" />}
                Connect this browser
              </button>
            </div>
          </>
        )}

        <ul className="grid gap-3 border-t border-ink-100 pt-5 text-sm text-ink-500 sm:grid-cols-3">
          <li>
            <i className="fa-regular fa-key mr-2 text-brand-600" />
            Your platform passwords never reach the extension or Iventis.
          </li>
          <li>
            <i className="fa-regular fa-hand-pointer mr-2 text-brand-600" />
            Nothing is published until you press Publish.
          </li>
          <li>
            <i className="fa-regular fa-plug mr-2 text-brand-600" />
            Disconnect any browser from Settings at any time.
          </li>
        </ul>
      </div>
    </section>
  );
}

function when(iso: string | null): string {
  if (!iso) return "Not used yet";
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

/**
 * Is the extension installed here, and connected? Asks it ("ping") a few
 * times over about 2.5 seconds; it answers "hello". Also shows its
 * "panel-failed" message as a toast.
 */
export function useExtensionPresence(): Found {
  const [found, setFound] = useState<Found>({ state: "looking" });
  const [handler] = useState(() => (data: Record<string, unknown>) => {
    if (data.type === "hello") setFound({ state: "found", ...(data as unknown as Hello) });
    if (data.type === "panel-failed") toast(String(data.message ?? "The extension couldn’t open."));
  });
  useExtensionMessages(handler);

  useEffect(() => {
    let tries = 0;
    const timer = setInterval(() => {
      tries += 1;
      postToExtension({ type: "ping" });
      if (tries >= 6) {
        clearInterval(timer);
        setFound((f) => (f.state === "looking" ? { state: "missing" } : f));
      }
    }, 400);
    postToExtension({ type: "ping" });
    return () => clearInterval(timer);
  }, []);
  return found;
}

/**
 * One button that opens the extension's side panel on this event. The page
 * can't open an extension itself: the extension's script on this page passes
 * the click on, and Chrome opens the panel because the organiser clicked.
 */
export function OpenExtension({
  eventId,
  className = "",
  label = "Open the extension",
  size = "md",
}: {
  eventId: string;
  className?: string;
  label?: string;
  size?: "sm" | "md";
}) {
  const found = useExtensionPresence();

  const base = `inline-flex items-center gap-2 rounded-full font-semibold ${size === "sm" ? "h-8 px-3 text-xs" : "h-10 px-4 text-sm"} ${className}`;
  if (found.state === "found" && found.connected) {
    return (
      <button type="button" onClick={() => postToExtension({ type: "open-panel", eventId })} className={`${base} bg-forest-900 text-white hover:bg-forest-800`}>
        <i className="fa-solid fa-puzzle-piece text-gold-400" />
        {label}
      </button>
    );
  }
  return (
    <Link href="/extension/connect" className={`${base} bg-white text-forest-900 ring-1 ring-forest-900/15 hover:bg-paper`}>
      <i className="fa-solid fa-puzzle-piece" />
      {found.state === "found" ? "Connect the extension" : found.state === "looking" ? "Extension" : "Get the extension"}
    </Link>
  );
}

export function BrowserSettings({ initial }: { initial: BrowserDto[] }) {
  const router = useRouter();
  const [browsers, setBrowsers] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function disconnect(b: BrowserDto) {
    if (!confirm(`Disconnect ${b.label}? The extension there stops working until it's connected again.`)) return;
    setBusy(b.id);
    setProblem(null);
    try {
      await api(`/extension/browsers/${b.id}`, { method: "DELETE" });
      setBrowsers((list) => list.filter((x) => x.id !== b.id));
      toast("Browser disconnected");
      router.refresh();
    } catch (err) {
      setProblem(message(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section id="extension" className="scroll-mt-28 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-forest-900">Browser extension</h2>
          <p className="text-sm text-ink-500">Browsers that can list your events on other platforms.</p>
        </div>
        <Link href="/extension/connect" className="rounded-full bg-forest-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-forest-800">
          <i className="fa-regular fa-link mr-1.5" />
          Connect a browser
        </Link>
      </div>
      {problem && (
        <div className="mt-4">
          <FormAlert>{problem}</FormAlert>
        </div>
      )}
      {browsers.length === 0 ? (
        <p className="mt-5 rounded-2xl bg-paper p-5 text-sm text-ink-500">No browsers connected yet.</p>
      ) : (
        <ul className="mt-5 divide-y divide-ink-100">
          {browsers.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-3 py-3.5">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-paper text-ink-500">
                <i className="fa-regular fa-browser" />
              </span>
              <div className="min-w-0 flex-1">
                <b className="block text-forest-900">{b.label}</b>
                <span className="text-xs text-ink-500">
                  Connected {when(b.connectedAt)} · Last used {b.lastUsedAt ? when(b.lastUsedAt) : "never"}
                </span>
              </div>
              <button
                type="button"
                onClick={() => disconnect(b)}
                disabled={busy === b.id}
                className="rounded-full px-4 py-2 text-sm font-semibold text-[#B42318] ring-1 ring-[#E5484D]/40 hover:bg-[#FDECEC] disabled:opacity-60"
              >
                Disconnect
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
