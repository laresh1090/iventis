/**
 * The service worker: the extension's coordinator. It holds no state of its
 * own in memory (Chrome stops it when idle); everything lives in
 * chrome.storage (shared/state.ts). It:
 *
 *   - connects to Iventis when the web app's connect page hands over a token
 *   - fetches events, platforms (site packs) and listing sources from the API
 *   - starts a listing: opens the platform's create-event page in a new tab,
 *     remembers the job for that tab, and puts the filler into the tab after
 *     every page load
 *   - receives fill reports and "published" from the filler, and reports
 *     them to Iventis (PUT /extension/events/{id}/listings/{platform})
 *   - reads guests back from the platforms (two-way, D-72; background/reads.ts):
 *     "Bring in guests", and quietly when the organiser opens a live
 *     listing's attendee page
 *   - brings in registrations from the organiser's own website or form
 *     (D-73; background/own.ts): teaching a list on their page, reading it
 *     again, and quietly when they open it
 *   - runs the recorder: puts it into the recorded tab and collects pages
 *
 * Every message gets a { ok, data } / { ok, error } reply (shared/messages.ts).
 */
import type { ListingSource, RecordedPage, SitePack, SitePackSummary } from "@iventis/site-pack";
import { hostPermissions, packForUrl } from "@iventis/site-pack/hosts";
import { APP_URL, VERSION } from "../config.ts";
import type { FileData, FillerContext, Reply, ToContent, ToWorker } from "../shared/messages.ts";
import { KEYS, getConnection, getJobs, removeJob, updateJob, type Connection, type Job, type JobData, type RecordingState } from "../shared/state.ts";
import type { ExtensionEvent, ExtensionMe } from "../shared/api-types.ts";
import { api } from "./api.ts";
import { cancelDownload, expectDownload, takeDownload } from "./downloads.ts";
import { dismissOwn, fetchSheet, onOwnTabLoaded, onOwnTabRemoved, ownFailed, ownReady, ownResult, pickDone, saveTaught, startOwnRead, startPick } from "./own.ts";
import type { OwnSource } from "../shared/api-types.ts";
import {
  dismissRead,
  forgetLiveListings,
  maybeAutoRead,
  onReadTabLoaded,
  onReadTabRemoved,
  readerFailed,
  readerReady,
  readerResult,
  startAllReads,
  startRead,
} from "./reads.ts";

const appOrigin = new URL(APP_URL).origin;

// The toolbar button opens the popup; the popup can open the side panel.
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
});

chrome.runtime.onMessage.addListener((message: ToWorker, sender, sendResponse: (reply: Reply<unknown>) => void) => {
  handle(message, sender).then(
    (data) => sendResponse({ ok: true, data: data ?? null }),
    (err: unknown) => sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) }),
  );
  return true; // the reply comes later (async)
});

/** Sends to a tab's content script; a tab without one (closed, navigating) is not an error. */
function tell(tabId: number, message: ToContent) {
  chrome.tabs.sendMessage(tabId, message).catch(() => {});
}

async function handle(message: ToWorker, sender: chrome.runtime.MessageSender): Promise<unknown> {
  const tabId = sender.tab?.id;
  switch (message.type) {
    // --- Connecting --------------------------------------------------------
    case "connect:token": {
      // Only the Iventis web app's own pages may hand over a token.
      if (!sender.url || new URL(sender.url).origin !== appOrigin) throw new Error("Not from the Iventis app.");
      const me = await api<ExtensionMe>("/extension/me", { token: message.token });
      const connection: Connection = { token: message.token, ...me, connectedAt: new Date().toISOString() };
      await chrome.storage.local.set({ [KEYS.connection]: connection });
      return { user: me.user, workspace: me.workspace };
    }
    case "connect:status": {
      if (!sender.url || new URL(sender.url).origin !== appOrigin) return null;
      const c = await getConnection();
      return { version: VERSION, connected: !!c, workspace: c?.workspace.name ?? null, user: c?.user.name ?? null };
    }
    case "disconnect": {
      await api("/extension/session", { method: "DELETE" }).catch(() => {}); // already gone is fine
      await chrome.storage.local.remove(KEYS.connection);
      return null;
    }
    case "panel:open": {
      // Only the Iventis web app's own pages. sidePanel.open must run before any await, while the
      // organiser's click still counts as theirs (Chrome passes the click along with the message).
      if (!sender.url || new URL(sender.url).origin !== appOrigin || tabId === undefined) throw new Error("Not from the Iventis app.");
      const opening = chrome.sidePanel.open({ tabId });
      await chrome.storage.session.set({ [KEYS.panelEvent]: message.eventId });
      await opening;
      return null;
    }
    case "reads:all": {
      // Only the Iventis web app's own pages ("Sync everything now" on the Sync page).
      if (!sender.url || new URL(sender.url).origin !== appOrigin) throw new Error("Not from the Iventis app.");
      if (!(await getConnection())) throw new Error("Connect the extension first.");
      return startAllReads();
    }
    case "app:open": {
      await chrome.tabs.create({ url: `${APP_URL}${message.path}` });
      return null;
    }

    // --- Listing an event --------------------------------------------------
    case "events:list":
      return api<ExtensionEvent[]>("/extension/events");
    case "sites:list":
      return api<SitePackSummary[]>("/extension/sites");
    case "listing:start":
      return startListing(message.eventId, message.eventTitle, message.platform);
    case "job:refill":
      tell(message.tabId, { type: "filler:refill" });
      return null;
    case "job:stop":
      return stopJob(message.tabId, true);
    case "job:published":
      return markPublished(message.tabId, message.url, null);

    // --- Reading guests back ------------------------------------------------
    case "guests:read":
      return startRead(message.eventId, message.eventTitle, message.platform);
    case "guests:dismiss":
      return dismissRead(message.key);
    case "reader:ready":
      return tabId === undefined ? null : readerReady(tabId);

    // --- The organiser's own website or form (D-73) ------------------------
    case "own:pick":
      return startPick(message.tabId, message.url, message.eventId, message.eventTitle);
    case "own:list":
      return api<OwnSource[]>(`/events/${message.eventId}/own-sources`);
    case "own:read":
      return startOwnRead(message.sourceId);
    case "own:dismiss":
      return dismissOwn(message.sourceId);
    case "own:ready":
      return tabId === undefined ? null : ownReady(tabId);
    case "own:sheet":
      return fetchSheet(message.csvUrl);
    case "own:save":
      if (tabId === undefined) throw new Error("No tab.");
      return saveTaught(tabId, message);
    case "own:result":
      if (tabId === undefined) throw new Error("No tab.");
      return ownResult(tabId, message.attendees, message.skipped, message.pages);
    case "own:failed":
      if (tabId !== undefined) await ownFailed(tabId, message.message);
      return null;
    case "own:done":
      if (tabId !== undefined) await pickDone(tabId);
      return null;
    case "reader:expect-download":
      if (tabId === undefined) return null;
      expectDownload(tabId, message.hosts, message.waitMs);
      return true;
    case "reader:take-download":
      if (tabId === undefined) return null;
      return takeDownload(tabId);
    case "reader:cancel-download":
      if (tabId !== undefined) cancelDownload(tabId);
      return null;
    case "reader:result":
      if (tabId === undefined) return null;
      return readerResult(tabId, message.attendees, message.skipped, message.method, message.pages);
    case "reader:failed":
      if (tabId !== undefined) await readerFailed(tabId, message.message);
      return null;

    // --- The filler, on a platform's page -----------------------------------
    case "filler:ready": {
      if (tabId === undefined) return null;
      const job = (await getJobs())[tabId];
      if (!job) return null;
      const data = (await chrome.storage.session.get(KEYS.jobData(tabId)))[KEYS.jobData(tabId)] as JobData | undefined;
      if (!data) return null;
      return { job, ...data } satisfies FillerContext;
    }
    case "filler:page":
      if (tabId !== undefined) await updateJob(tabId, (j) => ({ ...j, currentPage: message.pageId }));
      return null;
    case "filler:file":
      return downloadForUpload(message.url);
    case "filler:report": {
      if (tabId === undefined) return null;
      const job = await updateJob(tabId, (j) => ({ ...j, pages: { ...j.pages, [message.report.pageId]: message.report }, currentPage: message.report.pageId }));
      if (job) {
        await report(job, { event: message.report.drift === "major" ? "blocked" : "filled", packVersion: job.packVersion, report: message.report });
      }
      return null;
    }
    case "filler:published":
      if (tabId === undefined) return null;
      return markPublished(tabId, message.url, message.externalId);
    case "filler:stop":
      if (tabId === undefined) return null;
      return stopJob(tabId, false);

    // --- The recorder -------------------------------------------------------
    case "recorder:start":
      return startRecording(message.tabId, message.url);
    case "recorder:page":
      return addRecordedPage(tabId, message.page);
    case "recorder:success-page":
      return setRecording((r) => (r.tabId === tabId ? { ...r, recording: { ...r.recording, success: message.success } } : r));
    case "recorder:capture":
    case "recorder:mark-success": {
      const r = await getRecording();
      if (r) tell(r.tabId, { type: message.type });
      return null;
    }
    case "recorder:finish": {
      const r = await setRecording((rec) => ({ ...rec, recording: { ...rec.recording, finishedAt: new Date().toISOString() } }));
      if (r) tell(r.tabId, { type: "recorder:stop" });
      return null;
    }
    case "recorder:upload": {
      const r = await getRecording();
      if (!r) throw new Error("There's no recording to upload.");
      const recording = { ...r.recording, finishedAt: r.recording.finishedAt ?? new Date().toISOString(), ...(message.notes ? { notes: message.notes } : {}) };
      const result = await api<{ id: string; pages: number }>("/extension/recordings", { method: "POST", body: recording });
      await setRecording((rec) => ({ ...rec, recording, uploadedId: result.id }));
      return result;
    }
    case "recorder:discard": {
      const r = await getRecording();
      if (r) tell(r.tabId, { type: "recorder:stop" });
      await chrome.storage.local.remove(KEYS.recording);
      return null;
    }
  }
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

/** Tells Iventis what happened. A failure is shown on the job, never thrown at the page. */
async function report(job: Job, body: Record<string, unknown>) {
  try {
    await api(`/extension/events/${job.eventId}/listings/${job.platform}`, { method: "PUT", body });
    if (job.error) await updateJob(job.tabId, (j) => ({ ...j, error: null }));
  } catch (err) {
    await updateJob(job.tabId, (j) => ({ ...j, error: err instanceof Error ? err.message : String(err) }));
  }
}

async function startListing(eventId: string, eventTitle: string, platform: string) {
  const [pack, source] = await Promise.all([
    api<SitePack>(`/extension/sites/${platform}`),
    api<ListingSource>(`/extension/events/${eventId}/listing-source?platform=${encodeURIComponent(platform)}`),
  ]);
  // The side panel asked the organiser for this permission before sending the message.
  const granted = await chrome.permissions.contains({ origins: hostPermissions(pack) });
  if (!granted) throw new Error(`Allow Iventis to work on ${pack.name} first.`);

  // Tell Iventis first: if the event can't be listed, no tab is opened.
  await api(`/extension/events/${eventId}/listings/${platform}`, { method: "PUT", body: { event: "started", packVersion: pack.version } });

  // The tab opens blank and goes to the platform only once the job is saved:
  // a fast page could otherwise finish loading before there's a job to fill it.
  const tab = await chrome.tabs.create({ url: "about:blank", active: true });
  if (tab.id === undefined) throw new Error("Couldn't open a tab.");
  const job: Job = {
    tabId: tab.id,
    eventId,
    eventTitle,
    platform: pack.id,
    platformName: pack.name,
    packVersion: pack.version,
    steps: pack.pages.map((p) => ({ id: p.id, name: p.name })),
    status: "filling",
    startedAt: new Date().toISOString(),
    pages: {},
    currentPage: null,
    listingUrl: null,
    error: null,
  };
  const jobs = await getJobs();
  await chrome.storage.session.set({ [KEYS.jobs]: { ...jobs, [tab.id]: job }, [KEYS.jobData(tab.id)]: { pack, source } satisfies JobData });
  await chrome.tabs.update(tab.id, { url: pack.startUrl });
  return { tabId: tab.id };
}

async function markPublished(tabId: number, url: string | null, externalId: string | null) {
  const job = (await getJobs())[tabId];
  if (!job || job.status === "published") return job ?? null;
  const next = await updateJob(tabId, (j) => ({ ...j, status: "published", listingUrl: url }));
  await report(job, { event: "published", packVersion: job.packVersion, ...(url ? { url } : {}), ...(externalId ? { externalId } : {}) });
  await forgetLiveListings(); // so its attendee page is recognised straight away
  return next;
}

async function stopJob(tabId: number, fromPanel: boolean) {
  const job = (await getJobs())[tabId];
  if (!job) return null;
  if (job.status === "filling") await report(job, { event: "stopped", packVersion: job.packVersion });
  if (fromPanel) tell(tabId, { type: "filler:stop" });
  await removeJob(tabId);
  return null;
}

/** After every page load in a job's tab, put the filler in (it ignores a second copy). */
async function injectFiller(tabId: number, url: string | undefined) {
  const job = (await getJobs())[tabId];
  if (!job || job.status === "stopped") return;
  const data = (await chrome.storage.session.get(KEYS.jobData(tabId)))[KEYS.jobData(tabId)] as JobData | undefined;
  // Only on the platform's own pages: a redirect to a login page elsewhere gets nothing.
  if (!data || !url || !packForUrl([data.pack], url)) return;
  await chrome.scripting.executeScript({ target: { tabId }, files: ["filler.js"] }).catch((err) => console.warn("[iventis] filler not injected:", err));
}

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.status !== "complete") return;
  injectFiller(tabId, tab.url).catch(() => {});
  // A tab reading guests gets the reader; any other platform page may be an attendee page worth reading.
  (async () => {
    if (await onReadTabLoaded(tabId, tab.url)) return;
    if (!(await getJobs())[tabId] && (await onOwnTabLoaded(tabId, tab.url))) return;
    if (tab.url && !(await getJobs())[tabId]) await maybeAutoRead(tabId, tab.url);
  })().catch(() => {});
  getRecording().then((r) => {
    if (r && r.tabId === tabId && !r.recording.finishedAt) {
      chrome.scripting.executeScript({ target: { tabId }, files: ["recorder.js"] }).catch(() => {});
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  // Closing the tab before publishing = stopped. After publishing, the job is simply done.
  stopJob(tabId, false).catch(() => {});
  onReadTabRemoved(tabId).catch(() => {});
  onOwnTabRemoved(tabId).catch(() => {});
});

// ---------------------------------------------------------------------------
// Recorder
// ---------------------------------------------------------------------------

async function getRecording(): Promise<RecordingState | null> {
  return ((await chrome.storage.local.get(KEYS.recording))[KEYS.recording] as RecordingState | undefined) ?? null;
}

async function setRecording(change: (r: RecordingState) => RecordingState): Promise<RecordingState | null> {
  const current = await getRecording();
  if (!current) return null;
  const next = change(current);
  await chrome.storage.local.set({ [KEYS.recording]: next });
  return next;
}

async function startRecording(tabId: number, url: string) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error("Open the platform's create-event page in this tab first.");
  const granted = await chrome.permissions.contains({ origins: [`${u.protocol}//${u.hostname}/*`] });
  if (!granted) throw new Error("Allow the recorder on this site first (Options › Site recorder).");
  const state: RecordingState = {
    tabId,
    uploadedId: null,
    recording: {
      schema: 1,
      recorderVersion: "1.0.0",
      host: u.hostname,
      startUrl: url,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      pages: [],
      success: null,
    },
  };
  await chrome.storage.local.set({ [KEYS.recording]: state });
  await chrome.scripting.executeScript({ target: { tabId }, files: ["recorder.js"] });
  return null;
}

/** A page captured again (the person typed more, or came back) replaces its earlier capture. */
async function addRecordedPage(tabId: number | undefined, page: RecordedPage) {
  return setRecording((r) => {
    if (r.tabId !== tabId || r.recording.finishedAt) return r;
    const pages = [...r.recording.pages];
    const same = pages.findIndex((p) => p.url === page.url && p.heading === page.heading);
    if (same >= 0) pages[same] = page;
    else pages.push(page);
    return { ...r, recording: { ...r.recording, pages: pages.slice(-60) } };
  });
}


/** Largest picture handed to a platform (platforms take up to about 10 MB; Iventis uploads are smaller). */
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/**
 * Downloads a file a filler wants to upload (the event's cover). Only from
 * the Iventis app itself (pictures are public there, GET /files/{id}), only
 * images, at most 10 MB. Returns null when it can't: the box is then left
 * for the organiser ("file-unavailable").
 */
async function downloadForUpload(url: string): Promise<FileData | null> {
  let address: URL;
  try {
    address = new URL(url);
  } catch {
    return null;
  }
  if (address.origin !== appOrigin) return null;
  const res = await fetch(address, { credentials: "omit" }).catch(() => null);
  if (!res?.ok) return null;
  const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim();
  if (!type.startsWith("image/")) return null;
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_UPLOAD_BYTES) return null;
  // Base64 in chunks: one String.fromCharCode call can't take millions of arguments.
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const ext = type.split("/")[1]!.replace("jpeg", "jpg").replace(/\+.*$/, "");
  return { name: `event-cover.${ext}`, type, base64: btoa(binary) };
}
