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
 *
 * The side panel, popup and options page read these directly and redraw when
 * they change (useStored in ui/runtime.ts). Content scripts can't read
 * session storage; they ask the service worker instead.
 */
import type { FillReport, ListingSource, Recording, SitePack } from "@iventis/site-pack";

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
};
export const DEFAULT_SETTINGS: Settings = { recorder: false, developer: false };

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
