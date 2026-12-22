/**
 * React hooks for the extension's pages (side panel, popup, options).
 *
 *   useStored   a value in chrome.storage, redrawn whenever it changes (the
 *               service worker writes; the pages just read)
 *   useActiveTab  the tab showing in this window, kept up to date
 *   useAction   runs one async action at a time, with busy and error states
 */
import { useCallback, useEffect, useState } from "react";

export function useStored<T>(area: "local" | "session", key: string, fallback: T): T {
  const [value, setValue] = useState<T>(fallback);
  useEffect(() => {
    let alive = true;
    chrome.storage[area].get(key).then((got) => {
      if (alive) setValue((got[key] as T | undefined) ?? fallback);
    });
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, changedArea: string) => {
      if (changedArea === area && key in changes) setValue((changes[key]!.newValue as T | undefined) ?? fallback);
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => {
      alive = false;
      chrome.storage.onChanged.removeListener(onChange);
    };
    // fallback is a constant at each call site
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, key]);
  return value;
}

export type ActiveTab = { id: number; url: string | null; windowId: number } | null;

/** The active tab of the window this page belongs to. Its url is only known on sites the extension may read. */
export function useActiveTab(): ActiveTab {
  const [tab, setTab] = useState<ActiveTab>(null);
  useEffect(() => {
    let windowId: number | undefined;
    const refresh = async () => {
      const [t] = await chrome.tabs.query({ active: true, ...(windowId === undefined ? { currentWindow: true } : { windowId }) });
      setTab(t?.id === undefined ? null : { id: t.id, url: t.url ?? null, windowId: t.windowId });
    };
    chrome.windows.getCurrent().then((w) => {
      windowId = w.id;
      refresh();
    });
    const onActivated = () => refresh();
    const onUpdated = (_id: number, info: chrome.tabs.OnUpdatedInfo) => {
      if (info.url || info.status === "complete") refresh();
    };
    chrome.tabs.onActivated.addListener(onActivated);
    chrome.tabs.onUpdated.addListener(onUpdated);
    return () => {
      chrome.tabs.onActivated.removeListener(onActivated);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, []);
  return tab;
}

export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (name: string, fn: () => Promise<unknown>) => {
    setBusy(name);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  }, []);
  return { busy, error, setError, run };
}

/** "Sat 1 Jun · 8:00 PM", in the event's own time zone. */
export function eventDate(iso: string | null, timeZone: string): string {
  if (!iso) return "No date yet";
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone }).format(d);
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }).format(d);
  return `${day} · ${time}`;
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function timeAgo(iso: string, now = Date.now()): string {
  const min = Math.round((now - Date.parse(iso)) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
