"use client";

/**
 * The Sync page's moving parts:
 *
 *   <SyncAllButton />   "Sync everything now": asks the extension (window.postMessage
 *                       "read-all", passed on by its script on this page) to bring
 *                       in guests from every live listing, a few tabs at a time
 *                       (extension/src/background/reads.ts startAllReads). Iventis
 *                       can't read the platforms itself: the extension reads them
 *                       with the organiser's own sign-in. The page reloads its
 *                       numbers a little later.
 *   <ActivityLog />     the activity, filtered (All, Listings, Guests, Problems)
 *                       and paged back with "Load older activity"
 *                       (GET /listings/activity?kind=&before=).
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ListingActivityDto } from "@iventis/backend/schemas/extension";
import { postToExtension, useExtensionMessages, useExtensionPresence } from "@/components/app/extension";
import { ApiError, api } from "@/lib/api";
import { platformMark } from "@/lib/platforms";

type ReadAll = { started: number; busy: number; waiting: number; needsPermission: string[] };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the organiser reads after pressing "Sync everything now". */
function readAllMessage(r: ReadAll): string {
  const parts: string[] = [];
  if (r.started) parts.push(`Bringing in guests from ${plural(r.started, "listing")} in background tabs. The numbers here update when they're in.`);
  else if (r.busy) parts.push("Guests are already being brought in.");
  if (r.waiting) parts.push(`${plural(r.waiting, "more listing")} ${r.waiting === 1 ? "waits" : "wait"}: press again when these finish.`);
  if (r.needsPermission.length) parts.push(`Open the extension once and allow Iventis on ${r.needsPermission.join(" and ")}.`);
  if (!parts.length) parts.push("There are no live listings to bring guests from yet.");
  return parts.join(" ");
}

export function SyncAllButton() {
  const router = useRouter();
  const found = useExtensionPresence();
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [note, setNote] = useState<string | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [handler] = useState(() => (data: Record<string, unknown>) => {
    if (data.type === "read-all-started") {
      const r = data as unknown as ReadAll;
      setState("done");
      setNote(readAllMessage(r));
      // Reads take from a few seconds to a minute (an export is made, then downloaded).
      if (r.started) for (const ms of [12_000, 35_000, 70_000]) timers.current.push(setTimeout(() => router.refresh(), ms));
    }
    if (data.type === "read-all-failed") {
      setState("idle");
      setNote(String(data.message ?? "The extension couldn’t start."));
    }
  });
  useExtensionMessages(handler);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const base = "inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 font-semibold transition";
  if (found.state !== "found" || !found.connected) {
    return (
      <Link href="/extension/connect" className={`${base} bg-forest-900 text-white hover:bg-forest-800`}>
        <i className="fa-solid fa-puzzle-piece text-gold-400" />
        {found.state === "found" ? "Connect the extension" : found.state === "looking" ? "Looking for the extension…" : "Get the extension"}
      </Link>
    );
  }
  return (
    <div className="flex max-w-md flex-col items-start gap-2 sm:items-end">
      <button
        type="button"
        data-busy={state === "busy" ? "true" : undefined}
        disabled={state === "busy"}
        onClick={() => {
          setState("busy");
          setNote(null);
          postToExtension({ type: "read-all" });
        }}
        className={`group ${base} bg-forest-900 text-white hover:bg-forest-800 disabled:opacity-70`}
      >
        <i className="fa-regular fa-arrows-rotate text-gold-400 group-data-[busy=true]:animate-spin" />
        <span>{state === "busy" ? "Starting…" : "Sync everything now"}</span>
      </button>
      {note && (
        <p role="status" className="text-sm text-ink-500 sm:text-right">
          {note}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The activity log
// ---------------------------------------------------------------------------

const FILTERS = [
  { value: "all", label: "All" },
  { value: "listing", label: "Listings" },
  { value: "guests", label: "Guests" },
  { value: "issues", label: "Problems" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];

/** Icon and colours per activity kind (services/sync.ts ACTIVITY_KINDS). */
const KIND_LOOK: Record<string, { icon: string; className: string; label: string }> = {
  started: { icon: "fa-regular fa-pen-to-square", className: "bg-paper text-forest-900", label: "Listing started" },
  filled: { icon: "fa-regular fa-wand-magic-sparkles", className: "bg-paper text-forest-900", label: "Form filled" },
  published: { icon: "fa-regular fa-arrow-up-from-bracket", className: "bg-forest-900 text-gold-400", label: "Published" },
  guests: { icon: "fa-regular fa-arrow-down-to-bracket", className: "bg-brand-50 text-brand-600", label: "Guests brought in" },
  blocked: { icon: "fa-regular fa-triangle-exclamation", className: "bg-gold-100 text-gold-700", label: "Form had changed" },
  stopped: { icon: "fa-regular fa-circle-stop", className: "bg-gold-100 text-gold-700", label: "Stopped" },
};
const OTHER = { icon: "fa-regular fa-circle-info", className: "bg-paper text-ink-500", label: "Activity" };

/** "14:05" today, "22 Dec" this year, "22 Dec 2025" before. */
function when(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(d);
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) }).format(d);
}

export function ActivityLog({ initial, initialBefore, names }: { initial: ListingActivityDto[]; initialBefore: string | null; names: Record<string, string> }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [items, setItems] = useState(initial);
  const [before, setBefore] = useState(initialBefore);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A refresh of the page (after "Sync everything now") brings new rows: show them when on All.
  const [shown, setShown] = useState(initial);
  if (shown !== initial) {
    setShown(initial);
    if (filter === "all") {
      setItems(initial);
      setBefore(initialBefore);
    }
  }

  async function load(kind: Filter, from: string | null) {
    setBusy(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ kind, ...(from ? { before: from } : {}) });
      const page = await api<ListingActivityDto[]>(`/listings/activity?${qs}`);
      setItems((old) => (from ? [...old, ...page] : page));
      setBefore(page.length === 20 ? page[page.length - 1]!.id : null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Couldn’t load the activity. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-10 rounded-[28px] bg-white p-6 ring-1 ring-forest-900/10 sm:p-8">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-xl font-bold text-forest-900">Sync log</h2>
          <p className="text-sm text-ink-500">Everything the extension did on your platforms, newest first.</p>
        </div>
        <div role="tablist" aria-label="Filter the log" className="iv-noscroll -mx-6 flex gap-1 overflow-x-auto px-6 text-sm font-semibold sm:mx-0 sm:px-0">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              role="tab"
              aria-selected={filter === f.value}
              onClick={() => {
                if (f.value === filter) return;
                setFilter(f.value);
                void load(f.value, null);
              }}
              className="shrink-0 rounded-full px-4 py-2 text-ink-500 transition aria-selected:bg-forest-900 aria-selected:text-white"
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>
      {items.length === 0 ? (
        <p className="mt-6 rounded-2xl bg-paper p-6 text-sm text-ink-500">
          {busy
            ? "Loading…"
            : filter === "all"
              ? "Nothing yet. When you list an event with the extension, or bring guests in, it shows here."
              : "Nothing of this kind yet."}
        </p>
      ) : (
        <ol className="mt-6 divide-y divide-ink-100" aria-busy={busy}>
          {items.map((a) => {
            const look = KIND_LOOK[a.kind] ?? OTHER;
            return (
              <li key={a.id} className="flex items-start gap-4 py-4">
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${look.className}`} aria-label={look.label}>
                  <i className={look.icon} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-forest-900">{a.message}</p>
                  <p className="text-xs text-ink-500">
                    <Link href={`/events/${a.eventId}`} className="hover:text-forest-900 hover:underline">
                      {a.eventTitle}
                    </Link>
                    {" · "}
                    {names[a.platform] ?? platformMark(a.platform).name}
                    {a.actor ? ` · ${a.actor}` : ""}
                  </p>
                </div>
                <time dateTime={a.at} suppressHydrationWarning className="shrink-0 text-xs text-ink-500">
                  {when(a.at)}
                </time>
              </li>
            );
          })}
        </ol>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-[#B42318]">
          {error}
        </p>
      )}
      {before && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void load(filter, before)}
          className="mt-2 w-full rounded-full py-3 text-sm font-semibold text-forest-900 ring-1 ring-forest-900/10 hover:ring-forest-900/30 disabled:opacity-60"
        >
          {busy ? "Loading…" : "Load older activity"}
        </button>
      )}
    </section>
  );
}
