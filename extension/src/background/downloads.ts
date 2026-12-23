/**
 * Catching a platform's export file (two-way listing, D-72).
 *
 * Some platforms (Eventbrite) have no export link: "Export" makes the file in
 * the background and then the browser downloads it from the platform's cloud
 * storage. The reader on the page presses the buttons; this, in the service
 * worker (the only part of the extension that sees downloads), catches that
 * download:
 *
 *   expectDownload()  before the buttons are pressed: starts watching
 *                     chrome.downloads for a new download from the platform
 *                     (its hosts, or the pack's fileHosts)
 *   takeDownload()    after: waits for it, stops the browser's own copy (and
 *                     removes it from the Downloads folder: it holds people's
 *                     details), fetches the same address itself and returns
 *                     the text
 *
 * The fetch works because the organiser allowed the pack's hosts and
 * fileHosts (hostPermissions), so the storage's address isn't blocked as
 * another site. Signed storage addresses (Amazon S3) need no cookies.
 */
import { hostMatches } from "@iventis/site-pack/hosts";

type Pending = { promise: Promise<string>; stop: () => void };
const pending = new Map<number, Pending>();

/** Removes the browser's copy: stopped if still going, deleted from disk if finished, and taken off the downloads list. */
async function forget(id: number) {
  await chrome.downloads.cancel(id).catch(() => {});
  const [item] = await chrome.downloads.search({ id }).catch(() => [] as chrome.downloads.DownloadItem[]);
  if (item?.state === "complete" && item.exists) await chrome.downloads.removeFile(id).catch(() => {});
  await chrome.downloads.erase({ id }).catch(() => {});
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/** Starts watching for the export download of the reader in this tab. `hosts`: where the file may come from. */
export function expectDownload(tabId: number, hosts: string[], waitMs: number): void {
  pending.get(tabId)?.stop();
  let stop = () => {};
  const promise = new Promise<string>((resolve, reject) => {
    const onCreated = (item: chrome.downloads.DownloadItem) => {
      const url = item.finalUrl || item.url;
      const host = hostOf(url);
      if (!host || !/^https?:/.test(url) || !hosts.some((h) => hostMatches(h, host))) return;
      stop();
      void forget(item.id);
      fetch(url, { credentials: "include" })
        .then(async (res) => {
          if (!res.ok) throw new Error(`The export didn't download (${res.status}).`);
          resolve(await res.text());
        })
        .catch((err) => reject(err instanceof Error ? err : new Error(String(err))));
    };
    const timer = setTimeout(() => {
      stop();
      reject(new Error("The platform didn't give the export file in time. Try again in a minute."));
    }, waitMs);
    stop = () => {
      clearTimeout(timer);
      chrome.downloads.onCreated.removeListener(onCreated);
      pending.delete(tabId);
    };
    chrome.downloads.onCreated.addListener(onCreated);
  });
  promise.catch(() => {}); // taken (and reported) by takeDownload
  pending.set(tabId, { promise, stop });
}

/** The caught file's text. Throws when nothing was being watched, or the download failed or never came. */
export async function takeDownload(tabId: number): Promise<string> {
  const p = pending.get(tabId);
  if (!p) throw new Error("Iventis wasn't waiting for an export in this tab.");
  return p.promise;
}

/** The reader gave up (a button was missing): stop watching. */
export function cancelDownload(tabId: number): void {
  pending.get(tabId)?.stop();
}
