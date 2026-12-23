/**
 * The organiser's own website or form (D-73): the service worker's part.
 *
 *   teaching    "own:pick" (side panel or popup) puts the own-list script
 *               (own.js) into the organiser's page, in "pick" mode: they click
 *               their list, confirm the columns on the page, and "own:save"
 *               saves the page in Iventis and brings the people in
 *   again       "Bring in again" (side panel) opens the page in a background
 *               tab and own.js reads it in "read" mode; the tab closes after
 *   by itself   after every page load, if the address is one of the
 *               workspace's taught pages (and Iventis may read that site),
 *               own.js reads it quietly. At most once every 5 minutes per page.
 *
 * A Google Sheet is drawn on a canvas, so its CSV export is read instead;
 * the page can't fetch it (Google sends it from another address), so this
 * does, with the organiser's own Google sign-in ("own:sheet").
 *
 * The outcome of each read is kept in session storage (KEYS.own), where the
 * side panel shows it.
 */
import type { AttendeeRecord, OwnList } from "@iventis/site-pack";
import { APP_URL } from "../config.ts";
import type { OwnSource, OwnPage, SaveAttendeesResult } from "../shared/api-types.ts";
import type { OwnContext, OwnSaved } from "../shared/messages.ts";
import { KEYS, getConnection, getSettings, type Cache, type OwnPick, type OwnRead, type ReadSummary } from "../shared/state.ts";
import { ownOrigins } from "../shared/own.ts";
import { api } from "./api.ts";

const PART = 500;
const CACHE_MS = 5 * 60_000;
const AUTO_EVERY_MS = 5 * 60_000;
const appOrigin = new URL(APP_URL).origin;

async function getOwnReads(): Promise<Record<string, OwnRead>> {
  return ((await chrome.storage.session.get(KEYS.own))[KEYS.own] as Record<string, OwnRead> | undefined) ?? {};
}
async function putOwnRead(read: OwnRead) {
  const reads = await getOwnReads();
  await chrome.storage.session.set({ [KEYS.own]: { ...reads, [read.sourceId]: read } });
}
async function updateOwnInTab(tabId: number, change: (r: OwnRead) => OwnRead): Promise<OwnRead | null> {
  const reads = await getOwnReads();
  const current = Object.values(reads).find((r) => r.tabId === tabId && r.status === "reading");
  if (!current) return null;
  const next = change(current);
  await chrome.storage.session.set({ [KEYS.own]: { ...reads, [next.sourceId]: next } });
  return next;
}
async function getPicks(): Promise<Record<string, OwnPick>> {
  return ((await chrome.storage.session.get(KEYS.ownPick))[KEYS.ownPick] as Record<string, OwnPick> | undefined) ?? {};
}

const samePage = (a: string, b: string) => {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return x.origin === y.origin && x.pathname.replace(/\/$/, "") === y.pathname.replace(/\/$/, "") && x.search === y.search;
  } catch {
    return false;
  }
};

async function injectOwn(tabId: number) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["own.js"] });
}

// ---------------------------------------------------------------------------
// Teaching a list
// ---------------------------------------------------------------------------

/** "own:pick": in the given tab (the popup's, with the access its click gave), or `url` opened in a new tab. */
export async function startPick(tabId: number | undefined, url: string | undefined, eventId: string | null, eventTitle: string | null) {
  let target = tabId;
  if (url) {
    if (!/^https?:\/\//.test(url)) throw new Error("Paste the page's full address, starting with https://");
    if (new URL(url).origin === appOrigin) throw new Error("That's Iventis itself. Paste the address of your own website's page, or your Google Sheet.");
    if (!(await chrome.permissions.contains({ origins: ownOrigins(url) }))) throw new Error("Allow Iventis on that site first.");
    const tab = await chrome.tabs.create({ url: "about:blank", active: true });
    if (tab.id === undefined) throw new Error("Couldn't open a tab.");
    target = tab.id;
    await chrome.storage.session.set({ [KEYS.ownPick]: { ...(await getPicks()), [target]: { eventId, eventTitle } } });
    await chrome.tabs.update(target, { url });
    return { tabId: target };
  }
  if (target === undefined) throw new Error("Open the page with your list first.");
  const tab = await chrome.tabs.get(target);
  if (tab.url && new URL(tab.url).origin === appOrigin) throw new Error("This tab is Iventis itself. Open your own website's page (or your Google Sheet) in this tab first.");
  await chrome.storage.session.set({ [KEYS.ownPick]: { ...(await getPicks()), [target]: { eventId, eventTitle } } });
  try {
    await injectOwn(target);
  } catch {
    throw new Error("Iventis can't open this page. Allow it on this site, or reload the page and try again.");
  }
  return { tabId: target };
}

/** What the own-list script in a tab should do. */
export async function ownReady(tabId: number): Promise<OwnContext> {
  const read = Object.values(await getOwnReads()).find((r) => r.tabId === tabId && r.status === "reading");
  if (read) return { mode: "read", read, appUrl: APP_URL };
  const pick = (await getPicks())[tabId];
  if (!pick) return null;
  const events = pick.eventId ? [] : (await api<Array<{ id: string; title: string }>>("/extension/events")).map((e) => ({ id: e.id, title: e.title }));
  return { mode: "pick", ...pick, events, appUrl: APP_URL };
}

/** The pick is over (saved or closed). */
export async function pickDone(tabId: number) {
  const picks = await getPicks();
  delete picks[tabId];
  await chrome.storage.session.set({ [KEYS.ownPick]: picks });
}

/** A Google Sheet's CSV with the organiser's own Google sign-in. */
export async function fetchSheet(csvUrl: string): Promise<string> {
  if (!/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]+\/export\?format=csv&gid=\d+$/.test(csvUrl)) throw new Error("That isn't a Google Sheet.");
  if (!(await chrome.permissions.contains({ origins: ownOrigins(csvUrl) }))) throw new Error("Allow Iventis to read Google Sheets first (it asks when you start).");
  const res = await fetch(csvUrl, { credentials: "include" }).catch(() => null);
  if (!res || !res.ok) throw new Error("Google didn't give the sheet. Check you're signed in to Google with an account that can see it.");
  const text = await res.text();
  if (/^\s*</.test(text)) throw new Error("Google asked to sign in. Sign in to Google, then try again.");
  return text;
}

/** Sends people to an own source in parts of 500 and adds up the answers. */
async function sendPeople(eventId: string, sourceId: string, attendees: AttendeeRecord[], skipped: number, via: OwnRead["via"], method: ReadSummary["method"], pages: number): Promise<ReadSummary> {
  const total: ReadSummary = { received: 0, newGuests: 0, alreadyGuests: 0, cancelled: 0, keptOnList: 0, newContacts: 0, skipped, method, pages, guests: { attending: 0, cancelled: 0, refunded: 0, paidMinor: 0, currency: null, readAt: null } };
  for (let i = 0; i === 0 || i < attendees.length; i += PART) {
    const part = await api<SaveAttendeesResult>(`/extension/events/${eventId}/own-sources/${sourceId}/people`, {
      method: "POST",
      body: { attendees: attendees.slice(i, i + PART), skipped: i === 0 ? skipped : 0, via },
    });
    for (const k of ["received", "newGuests", "alreadyGuests", "cancelled", "keptOnList", "newContacts"] as const) total[k] += part[k];
    total.guests = part.guests;
  }
  return total;
}

/** "own:save": the page is saved in Iventis (taught again = replaced), then its people are brought in. */
export async function saveTaught(tabId: number, m: { eventId: string; eventTitle: string; name: string; url: string; reader: OwnList; attendees: AttendeeRecord[]; skipped: number }): Promise<OwnSaved> {
  const source = await api<OwnSource>(`/extension/events/${m.eventId}/own-sources`, { method: "POST", body: { name: m.name, url: m.url, reader: m.reader } });
  const summary = await sendPeople(m.eventId, source.id, m.attendees, m.skipped, "first", m.reader.kind === "sheet" ? "export" : "table", 1);
  const now = new Date().toISOString();
  await putOwnRead({
    sourceId: source.id,
    name: source.name,
    eventId: m.eventId,
    eventTitle: m.eventTitle,
    url: m.url,
    reader: m.reader,
    tabId,
    via: "first",
    openedTab: false,
    status: "done",
    startedAt: now,
    finishedAt: now,
    result: summary,
    error: null,
  });
  await pickDone(tabId);
  await forgetOwnPages();
  return { source, summary };
}

// ---------------------------------------------------------------------------
// Reading a taught page again
// ---------------------------------------------------------------------------

async function ownPages(): Promise<OwnPage[]> {
  const cache = ((await chrome.storage.session.get(KEYS.cache))[KEYS.cache] as Cache | undefined) ?? {};
  if (cache.own && Date.now() - cache.own.at < CACHE_MS) return cache.own.data;
  const data = await api<OwnPage[]>("/extension/own-pages");
  const fresh = ((await chrome.storage.session.get(KEYS.cache))[KEYS.cache] as Cache | undefined) ?? {};
  await chrome.storage.session.set({ [KEYS.cache]: { ...fresh, own: { at: Date.now(), data } } });
  return data;
}

async function forgetOwnPages() {
  const cache = ((await chrome.storage.session.get(KEYS.cache))[KEYS.cache] as Cache | undefined) ?? {};
  delete cache.own;
  await chrome.storage.session.set({ [KEYS.cache]: cache });
}

function newRead(page: OwnPage, tabId: number, via: OwnRead["via"], openedTab: boolean): OwnRead {
  return {
    sourceId: page.id,
    name: page.name,
    eventId: page.eventId,
    eventTitle: page.eventTitle,
    url: page.url,
    reader: page.reader,
    tabId,
    via,
    openedTab,
    status: "reading",
    startedAt: new Date().toISOString(),
    finishedAt: null,
    result: null,
    error: null,
  };
}

/** "Bring in again" from the side panel (which asked for the site's permission from the click). */
export async function startOwnRead(sourceId: string) {
  if ((await getOwnReads())[sourceId]?.status === "reading") throw new Error("Iventis is already reading that page.");
  await forgetOwnPages();
  const page = (await ownPages()).find((p) => p.id === sourceId);
  if (!page) throw new Error("Iventis doesn't know that page any more. Teach it the list again.");
  if (!(await chrome.permissions.contains({ origins: ownOrigins(page.url) }))) throw new Error(`Allow Iventis on ${new URL(page.url).hostname} first.`);
  const tab = await chrome.tabs.create({ url: "about:blank", active: false });
  if (tab.id === undefined) throw new Error("Couldn't open a tab.");
  await putOwnRead(newRead(page, tab.id, "button", true));
  await chrome.tabs.update(tab.id, { url: page.url });
  return { tabId: tab.id };
}

/**
 * After a page load: a tab teaching a list, or reading one, gets own.js
 * again; any other page may be a taught page worth reading quietly.
 * Returns true when the tab was ours.
 */
export async function onOwnTabLoaded(tabId: number, url: string | undefined): Promise<boolean> {
  if (!url || !/^https?:/.test(url)) return false;
  const reading = Object.values(await getOwnReads()).find((r) => r.tabId === tabId && r.status === "reading");
  if (reading || (await getPicks())[tabId]) {
    await injectOwn(tabId).catch(() => {});
    return true;
  }
  if (new URL(url).origin === appOrigin) return false;
  if (!(await getSettings()).autoRead || !(await getConnection())) return false;
  const page = (await ownPages().catch(() => [] as OwnPage[])).find((p) => samePage(p.url, url));
  if (!page || !(await chrome.permissions.contains({ origins: ownOrigins(page.url) }))) return false;
  const last = (await getOwnReads())[page.id];
  const lastAt = Math.max(last?.finishedAt ? Date.parse(last.finishedAt) : 0, page.lastReceivedAt ? Date.parse(page.lastReceivedAt) : 0);
  if (last?.status === "reading" || Date.now() - lastAt < AUTO_EVERY_MS) return false;
  await putOwnRead(newRead(page, tabId, "auto", false));
  await injectOwn(tabId).catch(() => {});
  return true;
}

/** What own.js read in "read" mode. */
export async function ownResult(tabId: number, attendees: AttendeeRecord[], skipped: number, pages: number): Promise<ReadSummary> {
  const read = Object.values(await getOwnReads()).find((r) => r.tabId === tabId && r.status === "reading");
  if (!read) throw new Error("This read was stopped.");
  try {
    const summary = await sendPeople(read.eventId, read.sourceId, attendees, skipped, read.via, read.reader.kind === "sheet" ? "export" : "table", pages);
    await updateOwnInTab(tabId, (r) => ({ ...r, status: "done", finishedAt: new Date().toISOString(), result: summary, error: null }));
    if (read.openedTab) setTimeout(() => chrome.tabs.remove(tabId).catch(() => {}), 4000);
    return summary;
  } catch (err) {
    await ownFailed(tabId, err instanceof Error ? err.message : String(err));
    throw err;
  }
}

/** The read didn't work. A tab opened in the background comes to the front (to sign in, say). */
export async function ownFailed(tabId: number, message: string) {
  const read = await updateOwnInTab(tabId, (r) => ({ ...r, status: "failed", finishedAt: new Date().toISOString(), error: message }));
  if (read?.openedTab) await chrome.tabs.update(tabId, { active: true }).catch(() => {});
}

export async function onOwnTabRemoved(tabId: number) {
  await updateOwnInTab(tabId, (r) => ({ ...r, status: "failed", finishedAt: new Date().toISOString(), error: "The tab was closed before the list was read." }));
  await pickDone(tabId);
}

export async function dismissOwn(sourceId: string) {
  const reads = await getOwnReads();
  if (reads[sourceId]?.status === "reading") return;
  delete reads[sourceId];
  await chrome.storage.session.set({ [KEYS.own]: reads });
}
