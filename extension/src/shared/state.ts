/**
 * What the extension remembers, and where.
 *
 *   chrome.storage.local    survives restarts
 *     connection   who it's connected as, and the token (null = not connected)
 *     settings     the organiser's switches (recorder, developer details)
 *     recording    a recording in progress, kept across page loads
 *   chrome.storage.session  cleared when the browser closes
 *     jobs         one listing being filled per tab: { [tabId]: Job }
 *     job:<tabId>  the pack and listing source for that tab's job (read by the service worker only)
 *     reads        guests being read back, or last read, per event and platform:
 *                  { ["<eventId>:<platform>"]: ReadJob } (two-way, D-72)
 *     own          reads of the organiser's own pages (their website's list, a
 *                  Google Sheet), last one per own source: { [sourceId]: OwnRead } (D-73)
 *     ownPick      tabs where the organiser is teaching Iventis a list: { [tabId]: OwnPick }
 *     cache        site packs and live listings, kept a few minutes so noticing
 *                  an attendee page doesn't call Iventis on every page load
 *
 * The side panel, popup and options page read these directly and redraw when
 * they change (useStored in ui/runtime.ts). Content scripts can't read
 * session storage; they ask the service worker instead.
 */
import type { AttendeesRule, FillReport, ListingSource, OwnList, Recording, SitePack, SitePackSummary } from "@iventis/site-pack";
import type { ListingGuests, LiveListing, OwnPage, SaveAttendeesResult } from "./api-types.ts";

export type Connection = {
  token: string;
  user: { id: string; name: string; email: string; image: string | null };
  workspace: { id: string; name: string; slug: string; logo: string | null };
  canList: boolean;
  appUrl: string;
  connectedAt: string;
};

export type Settings = {
  /** The site recorder (for adding platforms). Needs permission to read any site. */
  recorder: boolean;
  /** Show fingerprints and pack details in the panel (for people maintaining packs). */
  developer: boolean;
  /** Bring guests in by itself when the organiser opens a live listing's attendee page on a platform. */
  autoRead: boolean;
};
export const DEFAULT_SETTINGS: Settings = { recorder: false, developer: false, autoRead: true };

export type JobStatus = "filling" | "published" | "stopped";

/** One listing being made in one tab. */
export type Job = {
  tabId: number;
  eventId: string;
  eventTitle: string;
  platform: string;
  platformName: string;
  packVersion: string;
  /** The platform's steps, in order (from the pack), for the progress shown in the panel. */
  steps: Array<{ id: string; name: string }>;
  status: JobStatus;
  startedAt: string;
  /** The last report for each step filled, by page id. */
  pages: Record<string, FillReport>;
  /** The step the tab is on now (page id), or null when it isn't a step Iventis knows. */
  currentPage: string | null;
  listingUrl: string | null;
  /** Something went wrong talking to Iventis (shown in the panel). */
  error: string | null;
};

export type JobData = { pack: SitePack; source: ListingSource };

/** What one read brought in (the API's answers for every part, added up). */
export type ReadSummary = Omit<SaveAttendeesResult, "guests"> & {
  guests: ListingGuests;
  /** Rows the reader couldn't use (no email...). */
  skipped: number;
  method: "export" | "table";
  pages: number;
};

/** Reading one event's guests from one platform. */
export type ReadJob = {
  /** "<eventId>:<platform>" */
  key: string;
  tabId: number;
  eventId: string;
  eventTitle: string;
  platform: string;
  platformName: string;
  packVersion: string;
  /** The event's id on the platform (listings.external_id). */
  externalId: string;
  /** button: "Bring in guests" in the panel; auto: the organiser opened the attendee page. */
  via: "button" | "auto";
  /** The extension opened the tab (and closes it when the read worked). */
  openedTab: boolean;
  status: "reading" | "done" | "failed";
  startedAt: string;
  finishedAt: string | null;
  rule: AttendeesRule;
  hosts: string[];
  result: ReadSummary | null;
  error: string | null;
};

/** Reading one of the organiser's own pages (D-73): first time (taught), "Bring in again", or when they open it. */
export type OwnRead = {
  sourceId: string;
  name: string;
  eventId: string;
  eventTitle: string;
  url: string;
  reader: OwnList;
  tabId: number;
  via: "first" | "button" | "auto";
  openedTab: boolean;
  status: "reading" | "done" | "failed";
  startedAt: string;
  finishedAt: string | null;
  result: ReadSummary | null;
  error: string | null;
};

/** A tab where the organiser is teaching Iventis a list; eventId null = they pick the event on the page. */
export type OwnPick = { eventId: string | null; eventTitle: string | null };

/** Short-lived copies of what Iventis said, by when they were fetched (ms). */
export type Cache = {
  sites?: { at: number; data: SitePackSummary[] };
  packs?: Record<string, { at: number; data: SitePack }>;
  live?: Record<string, { at: number; data: LiveListing[] }>;
  own?: { at: number; data: OwnPage[] };
};

export type RecordingState = {
  tabId: number;
  recording: Recording;
  uploadedId: string | null;
};

export const KEYS = {
  connection: "connection",
  settings: "settings",
  recording: "recording",
  jobs: "jobs",
  jobData: (tabId: number) => `job:${tabId}`,
  reads: "reads",
  own: "own",
  ownPick: "ownPick",
  cache: "cache",
  /** The event the web app's "Open the extension" asked the side panel to show (session storage). */
  panelEvent: "panelEvent",
} as const;

export async function getConnection(): Promise<Connection | null> {
  return ((await chrome.storage.local.get(KEYS.connection))[KEYS.connection] as Connection | undefined) ?? null;
}

export async function getSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...((await chrome.storage.local.get(KEYS.settings))[KEYS.settings] as Partial<Settings> | undefined) };
}

export async function getJobs(): Promise<Record<string, Job>> {
  return ((await chrome.storage.session.get(KEYS.jobs))[KEYS.jobs] as Record<string, Job> | undefined) ?? {};
}

/** Changes one tab's job and saves it. Returns the new job, or null when the tab has none. */
export async function updateJob(tabId: number, change: (job: Job) => Job): Promise<Job | null> {
  const jobs = await getJobs();
  const current = jobs[tabId];
  if (!current) return null;
  const next = change(current);
  await chrome.storage.session.set({ [KEYS.jobs]: { ...jobs, [tabId]: next } });
  return next;
}

export async function removeJob(tabId: number): Promise<void> {
  const jobs = await getJobs();
  delete jobs[tabId];
  await chrome.storage.session.set({ [KEYS.jobs]: jobs });
  await chrome.storage.session.remove(KEYS.jobData(tabId));
}

export const readKey = (eventId: string, platform: string) => `${eventId}:${platform}`;

export async function getReads(): Promise<Record<string, ReadJob>> {
  return ((await chrome.storage.session.get(KEYS.reads))[KEYS.reads] as Record<string, ReadJob> | undefined) ?? {};
}

/** Saves one read (replacing the last one for that event and platform). */
export async function putRead(job: ReadJob): Promise<void> {
  const reads = await getReads();
  await chrome.storage.session.set({ [KEYS.reads]: { ...reads, [job.key]: job } });
}

/** Changes the read going on in a tab. Returns it, or null when the tab isn't reading. */
export async function updateReadInTab(tabId: number, change: (job: ReadJob) => ReadJob): Promise<ReadJob | null> {
  const reads = await getReads();
  const current = Object.values(reads).find((r) => r.tabId === tabId && r.status === "reading");
  if (!current) return null;
  const next = change(current);
  await chrome.storage.session.set({ [KEYS.reads]: { ...reads, [current.key]: next } });
  return next;
}
