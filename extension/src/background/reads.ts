/**
 * Reading guests back from the platforms (two-way listing, D-72): the
 * service worker's part. Two ways in:
 *
 *   "Bring in guests" (button)   the side panel asks; this opens the event's
 *                                attendee page on the platform in a background
 *                                tab, the reader reads it, the tab closes.
 *   the organiser opens it (auto)  after every page load on a platform Iventis
 *                                can read, if the address is a live listing's
 *                                attendee page (the pack's idPattern gives the
 *                                event's id there), the reader reads it quietly.
 *                                At most once every 5 minutes per listing.
 *
 * The reader (content/reader.ts) does the reading; this sends what it read
 * to Iventis in parts of 500 and keeps the outcome in session storage
 * (KEYS.reads), where the side panel shows it.
 */
import type { AttendeeRecord, SitePack, SitePackSummary } from "@iventis/site-pack";
import { attendeePageId, attendeesUrl } from "@iventis/site-pack/attendees";
import { hostPermissions, packForUrl } from "@iventis/site-pack/hosts";
import type { ListingStatus, LiveListing, SaveAttendeesResult } from "../shared/api-types.ts";
import type { ReaderContext } from "../shared/messages.ts";
import {
  KEYS,
  getConnection,
  getReads,
  getSettings,
  putRead,
  readKey,
  updateReadInTab,
  type Cache,
  type ReadJob,
  type ReadSummary,
} from "../shared/state.ts";
import { api } from "./api.ts";

/** Parts sent per request (the API takes at most 500). */
const PART = 500;
/** How long cached packs and listings are trusted. */
const CACHE_MS = 5 * 60_000;
/** An automatic read of the same listing happens at most this often. */
const AUTO_EVERY_MS = 5 * 60_000;

// ---------------------------------------------------------------------------
// Cached lookups (so noticing an attendee page doesn't call Iventis on every page load)
// ---------------------------------------------------------------------------

async function getCache(): Promise<Cache> {
  return ((await chrome.storage.session.get(KEYS.cache))[KEYS.cache] as Cache | undefined) ?? {};
}

async function cached<T>(pick: (c: Cache) => { at: number; data: T } | undefined, put: (c: Cache, v: { at: number; data: T }) => void, load: () => Promise<T>): Promise<T> {
  const hit = pick(await getCache());
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const data = await load();
  const cache = await getCache(); // read again: another call may have written meanwhile
  put(cache, { at: Date.now(), data });
  await chrome.storage.session.set({ [KEYS.cache]: cache });
  return data;
}

const sites = () =>
  cached(
    (c) => c.sites,
    (c, v) => (c.sites = v),
    () => api<SitePackSummary[]>("/extension/sites"),
  );

const pack = (id: string) =>
  cached(
    (c) => c.packs?.[id],
    (c, v) => (c.packs = { ...c.packs, [id]: v }),
    () => api<SitePack>(`/extension/sites/${id}`),
  );

const liveListings = (platform: string) =>
  cached(
    (c) => c.live?.[platform],
    (c, v) => (c.live = { ...c.live, [platform]: v }),
    () => api<LiveListing[]>(`/extension/listings?platform=${encodeURIComponent(platform)}`),
  );

/** Forgets cached listings (after a listing is published, so its attendee page is recognised at once). */
export async function forgetLiveListings() {
  const cache = await getCache();
  delete cache.live;
  await chrome.storage.session.set({ [KEYS.cache]: cache });
}

// ---------------------------------------------------------------------------
// Starting a read
// ---------------------------------------------------------------------------

function newJob(p: SitePack, eventId: string, eventTitle: string, externalId: string, tabId: number, via: ReadJob["via"], openedTab: boolean): ReadJob {
  return {
    key: readKey(eventId, p.id),
    tabId,
    eventId,
    eventTitle,
    platform: p.id,
    platformName: p.name,
    packVersion: p.version,
    externalId,
    via,
    openedTab,
    status: "reading",
    startedAt: new Date().toISOString(),
    finishedAt: null,
    rule: p.attendees!,
    hosts: p.hosts,
    result: null,
    error: null,
  };
}

/** "Bring in guests" from the side panel. Opens the attendee page in a background tab. */
export async function startRead(eventId: string, eventTitle: string, platform: string) {
  const current = (await getReads())[readKey(eventId, platform)];
  if (current?.status === "reading") throw new Error("Iventis is already reading these guests.");
  const p = await pack(platform);
  if (!p.attendees) throw new Error(`Iventis can't read guests from ${p.name} yet.`);
  // The side panel asked for this permission before sending the message (it must come from a click).
  const origins = hostPermissions({ ...p, fileHosts: p.attendees.export?.fileHosts });
  if (!(await chrome.permissions.contains({ origins }))) throw new Error(`Allow Iventis to work on ${p.name} first.`);
  const listings = await api<Array<{ platform: string; status: ListingStatus; externalId: string | null }>>(`/events/${eventId}/listings`);
  const listing = listings.find((l) => l.platform === platform);
  if (!listing || listing.status !== "live") throw new Error(`List the event on ${p.name} first.`);
  if (!listing.externalId) throw new Error(`Iventis doesn't know the event's address on ${p.name}. Open it there and press "Bring in guests" again.`);

  // Blank first, then the platform: the job must be saved before the page can load (as for listing).
  const tab = await chrome.tabs.create({ url: "about:blank", active: false });
  if (tab.id === undefined) throw new Error("Couldn't open a tab.");
  await putRead(newJob(p, eventId, eventTitle, listing.externalId, tab.id, "button", true));
  await chrome.tabs.update(tab.id, { url: attendeesUrl(p.attendees, listing.externalId) });
  return { tabId: tab.id };
}

/** At most this many attendee pages open at once for "Sync everything now". */
export const MAX_READS_AT_ONCE = 5;

export type AllReadsResult = {
  /** Reads started, each in a background tab. */
  started: number;
  /** Already being read. */
  busy: number;
  /** Live listings left for later (more than MAX_READS_AT_ONCE). */
  waiting: number;
  /** Platforms the organiser hasn't allowed Iventis on yet (the permission needs a click inside the extension). */
  needsPermission: string[];
};

/**
 * "Sync everything now" on the web app's Sync page: starts a read of every
 * live listing on every platform that can be read, at most
 * MAX_READS_AT_ONCE at a time. A platform Iventis isn't allowed on is skipped
 * and named (Chrome asks for that permission only from a click inside the
 * extension, not from a web page).
 */
export async function startAllReads(): Promise<AllReadsResult> {
  const result: AllReadsResult = { started: 0, busy: 0, waiting: 0, needsPermission: [] };
  const reads = await getReads();
  for (const site of (await sites()).filter((s) => s.readsGuests)) {
    // Fresh, not cached: the organiser may have just published a listing.
    const live = await api<LiveListing[]>(`/extension/listings?platform=${encodeURIComponent(site.id)}`);
    if (!live.length) continue;
    const p = await pack(site.id);
    const origins = hostPermissions({ ...p, fileHosts: p.attendees?.export?.fileHosts });
    if (!(await chrome.permissions.contains({ origins }))) {
      result.needsPermission.push(p.name);
      continue;
    }
    for (const l of live) {
      if (reads[readKey(l.eventId, p.id)]?.status === "reading") {
        result.busy += 1;
      } else if (result.started >= MAX_READS_AT_ONCE) {
        result.waiting += 1;
      } else {
        await startRead(l.eventId, l.eventTitle, p.id);
        result.started += 1;
      }
    }
  }
  return result;
}

/**
 * After a page load with no read going on: is this a live listing's attendee
 * page? Then read it quietly. Anything unexpected just means "not now".
 */
export async function maybeAutoRead(tabId: number, url: string) {
  if (!/^https?:/.test(url)) return;
  if (!(await getSettings()).autoRead || !(await getConnection())) return;
  const summary = packForUrl((await sites()).filter((s) => s.readsGuests), url);
  if (!summary) return;
  const p = await pack(summary.id);
  if (!p.attendees) return;
  const externalId = attendeePageId(p.attendees, url);
  if (!externalId) return;
  const listing = (await liveListings(p.id)).find((l) => l.externalId === externalId);
  if (!listing) return;
  const last = (await getReads())[readKey(listing.eventId, p.id)];
  if (last?.status === "reading") return;
  const lastAt = Math.max(last?.finishedAt ? Date.parse(last.finishedAt) : 0, listing.attendeesReadAt ? Date.parse(listing.attendeesReadAt) : 0);
  if (Date.now() - lastAt < AUTO_EVERY_MS) return;
  await putRead(newJob(p, listing.eventId, listing.eventTitle, externalId, tabId, "auto", false));
  await injectReader(tabId);
}

export async function injectReader(tabId: number) {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["reader.js"] }).catch((err) => console.warn("[iventis] reader not injected:", err));
}

/** After a page load in a tab that is reading: put the reader in, on the platform's own pages only. */
export async function onReadTabLoaded(tabId: number, url: string | undefined): Promise<boolean> {
  const job = Object.values(await getReads()).find((r) => r.tabId === tabId && r.status === "reading");
  if (!job) return false;
  if (url && packForUrl([{ hosts: job.hosts }], url)) await injectReader(tabId);
  return true;
}

// ---------------------------------------------------------------------------
// The reader's answers
// ---------------------------------------------------------------------------

export async function readerReady(tabId: number): Promise<ReaderContext | null> {
  const job = Object.values(await getReads()).find((r) => r.tabId === tabId && r.status === "reading");
  return job ? { job } : null;
}

/** Sends what the reader read to Iventis, in parts, and adds up the answers. */
export async function readerResult(tabId: number, attendees: AttendeeRecord[], skipped: number, method: ReadSummary["method"], pages: number): Promise<ReadSummary> {
  const job = Object.values(await getReads()).find((r) => r.tabId === tabId && r.status === "reading");
  if (!job) throw new Error("This read was stopped.");
  try {
    const total: ReadSummary = { received: 0, newGuests: 0, alreadyGuests: 0, cancelled: 0, keptOnList: 0, newContacts: 0, skipped, method, pages, guests: { attending: 0, cancelled: 0, refunded: 0, paidMinor: 0, currency: null, readAt: null } };
    // An empty list is still sent once: it records that the list was read.
    // A complete export of attending people only (Eventbrite): the last part carries every ref read,
    // so Iventis can tell who is no longer there (cancelled). Never for a table read or an empty file.
    const complete = method === "export" && job.rule.absentMeansCancelled === true && attendees.length > 0;
    for (let i = 0; i === 0 || i < attendees.length; i += PART) {
      const last = i + PART >= attendees.length;
      const part = await api<SaveAttendeesResult>(`/extension/events/${job.eventId}/listings/${job.platform}/attendees`, {
        method: "POST",
        body: {
          packVersion: job.packVersion,
          attendees: attendees.slice(i, i + PART),
          skipped: i === 0 ? skipped : 0,
          via: job.via,
          ...(complete && last ? { attendingRefs: attendees.filter((a) => a.status === "attending").map((a) => a.ref) } : {}),
        },
      });
      for (const k of ["received", "newGuests", "alreadyGuests", "cancelled", "keptOnList", "newContacts"] as const) total[k] += part[k];
      total.guests = part.guests;
    }
    await updateReadInTab(tabId, (j) => ({ ...j, status: "done", finishedAt: new Date().toISOString(), result: total, error: null }));
    // A tab we opened in the background has done its job.
    if (job.openedTab) setTimeout(() => chrome.tabs.remove(tabId).catch(() => {}), 4000);
    return total;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await readerFailed(tabId, message);
    throw err;
  }
}

/** The read didn't work. A tab we opened in the background comes to the front, so the organiser can sign in. */
export async function readerFailed(tabId: number, message: string) {
  const job = await updateReadInTab(tabId, (j) => ({ ...j, status: "failed", finishedAt: new Date().toISOString(), error: message }));
  if (job?.openedTab) await chrome.tabs.update(tabId, { active: true }).catch(() => {});
}

/** Closing the tab before the read finished. */
export async function onReadTabRemoved(tabId: number) {
  await updateReadInTab(tabId, (j) => ({ ...j, status: "failed", finishedAt: new Date().toISOString(), error: "The tab was closed before the guests were read." }));
}

export async function dismissRead(key: string) {
  const reads = await getReads();
  if (reads[key]?.status === "reading") return;
  delete reads[key];
  await chrome.storage.session.set({ [KEYS.reads]: reads });
}
