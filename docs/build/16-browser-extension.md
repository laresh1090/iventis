# 16. The browser extension

**Goal:** the Iventis browser extension (Chrome, Edge, Brave, Opera), from an empty folder to an organiser listing an event on a platform:
1. On the web app's **Connect the extension** page, the organiser presses **Connect this browser**. The extension now acts for them in that workspace.
2. In the extension's **side panel** they pick an event and press **List on Practice platform** (later: Eventbrite...). The platform's create-event page opens in a new tab.
3. On each step of the platform's form, Iventis **fills the boxes** and shows a small **panel on the page**: what it filled, what to check. Boxes it filled get a green outline; boxes to check get an amber dashed one.
4. The organiser checks everything and presses **the platform's own Publish button**. Iventis never presses it (D-70).
5. The extension spots the "your event is live" page, reads the listing's address and saves it to the event in Iventis.

It also has a **site recorder** for adding new platforms (guide 15, step 8), and a pretend platform for trying it all without an account anywhere: the **practice platform**.

**Time:** about 8–10 hours. This is the biggest guide so far; do it over two or three sittings, one part at a time.

**Before you start:** guide 15 is done (the API and `@iventis/site-pack` exist, `npm run packs:sync` shows the practice pack). You need Chrome 116 or newer.

## How it fits together

```
 ┌─────────────────────────── Chrome ────────────────────────────────────────────────┐
 │                                                                                    │
 │  Side panel / popup / options  (React pages)                                       │
 │     read chrome.storage ◀───────────────┐   send messages ──▶┐                     │
 │                                         │                    ▼                     │
 │                             ┌───────────┴────────────────────────────┐             │
 │                             │ Service worker (background.js)         │── fetch ──▶ Iventis API
 │                             │  the only part that talks to Iventis    │   Bearer ivx_…
 │                             │  keeps jobs in chrome.storage.session   │             │
 │                             └──▲─────────────┬─────────────▲─────────┘             │
 │                    messages    │             │ injects     │ messages              │
 │   Iventis web app tab          │             ▼             │                       │
 │   connect.js (content script) ─┘   Platform tab: filler.js (engine + on-page panel)│
 │   window.postMessage ◀▶ /extension/connect      recorder.js (site recorder)         │
 └────────────────────────────────────────────────────────────────────────────────────┘
```

The rules that shaped it:
- **Only the service worker talks to Iventis.** It holds the token; pages and content scripts ask it by message. A platform's page can never see the token.
- **The service worker writes, the pages read.** State lives in `chrome.storage` (`local`: connection, settings, recording; `session`: jobs). The side panel redraws when it changes, so it always matches the tabs. A Manifest V3 service worker can be stopped at any time, so nothing important lives in its variables.
- **Ask for each site only when needed.** The extension may always reach the Iventis web app. A platform's site is asked for (Chrome's own prompt) the first time the organiser lists there.
- **Fill like a person.** Values go in through the browser's own setters and the same events a keyboard and mouse make, so React, Vue and Angular forms on platforms take them as typed.
- **Never publish.** The organiser presses Publish; the extension only watches for the result.

Words used in this guide:
- **Manifest V3 (MV3):** the current format of Chrome extensions. `manifest.json` lists what the extension contains and is allowed to do.
- **Service worker:** the extension's background script. It starts when needed and stops when idle.
- **Content script:** a script the extension runs inside a web page. It sees the page's DOM but runs in its own "isolated world" (the page's JavaScript can't see its variables).
- **Side panel:** a panel Chrome shows next to any tab (Chrome 114+). Our main view.
- **Job:** one listing in progress: which tab, which event, which platform, and the report of each step.
- **Shadow DOM (closed):** a private piece of DOM attached to an element. The page's CSS can't style inside it and the page's scripts can't reach it. The on-page panel lives in one.

Decisions for this guide: D-67 to D-71 in `DECISIONS.md`.

---

## Part A: The workspace

### A1. Package and settings

`extension/package.json`:

```json
{
  "name": "@iventis/extension",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "description": "Iventis browser extension (Chrome, Edge, Brave): fills event platforms' create-event forms from an Iventis event, using site packs served by the API.",
  "scripts": {
    "build": "node scripts/build.mjs",
    "watch": "node scripts/build.mjs --watch",
    "practice-site": "node scripts/practice-site.mjs",
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "dependencies": {
    "@fontsource/k2d": "^5.3.1",
    "@fontsource/roboto": "^5.2.0",
    "@iventis/site-pack": "0.1.0",
    "react": "19.3.1",
    "react-dom": "19.3.1"
  },
  "devDependencies": {
    "@types/chrome": "^0.3.10",
    "@types/react": "^19",
    "@types/react-dom": "^19",
    "esbuild": "^0.25.12",
    "jsdom": "^31.3.0",
    "sharp": "^0.35.6",
    "typescript": "^5.9.3",
    "vitest": "^5.1.2"
  }
}
```

Then from the repository root:

```
npm install
```

Why these packages:
- `react`, `react-dom`: the side panel, popup and options pages.
- `@fontsource/k2d`, `@fontsource/roboto`: the web app's fonts as files. Extension pages may not load fonts from Google (Manifest V3 blocks remote code and most remote resources by default), so the fonts are bundled.
- `esbuild`: bundles everything; fast and needs no configuration file.
- `sharp`: draws the toolbar icons from an SVG at build time.
- `jsdom` + `vitest`: tests of the filling engine against fake forms.
- `@types/chrome`: types for the `chrome.*` APIs.

`extension/tsconfig.json` (`types` lists `chrome` for the extension and `node` for the tests):

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "allowImportingTsExtensions": true,
    "strict": true,
    "noUnusedLocals": true,
    "noEmit": true,
    "skipLibCheck": true,
    "isolatedModules": true,
    "erasableSyntaxOnly": true,
    "verbatimModuleSyntax": true,
    "jsx": "react-jsx",
    "lib": ["ES2023", "DOM", "DOM.Iterable"],
    "types": ["chrome", "node"]
  },
  "include": ["src", "tests"]
}
```

`extension/vitest.config.ts` (tests run in jsdom, a browser-like DOM in Node):

```ts
/**
 * Extension tests: the filling engine, drift fingerprints, the recorder and
 * the on-page panel, run against pages built in jsdom (a browser DOM in Node).
 * Nothing here needs Chrome; chrome.* is only used by the service worker and UI.
 */
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["tests/**/*.test.ts"], environment: "jsdom" },
});
```

### A2. Build-time settings: `src/config.ts`

```ts
/**
 * Build-time settings, filled in by scripts/build.mjs (esbuild `define`).
 *
 *   APP_URL   the Iventis web app this build talks to, e.g. http://localhost:3000
 *             or https://app.iventis.com. Set with IVENTIS_APP_URL when building.
 *   VERSION   the extension's version, from package.json
 */
declare const __APP_URL__: string;
declare const __VERSION__: string;

export const APP_URL: string = __APP_URL__;
export const VERSION: string = __VERSION__;
/** All API calls go here. */
export const API_URL = `${APP_URL}/api/v1`;
```

`__APP_URL__` and `__VERSION__` are replaced by the build (Part H). One build talks to one Iventis: `http://localhost:3000` for development, the real address for the store.

---

## Part B: Shared pieces

### B1. What's stored: `src/shared/state.ts`

```ts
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
```

| Key | Area | What |
|---|---|---|
| `connection` | local | token, user, workspace, `canList` |
| `settings` | local | `recorder` and `developer` switches |
| `recording` | local | the site recording in progress (survives a browser restart) |
| `jobs` | session | every listing in progress, by tab id |
| `job:<tabId>` | session | that job's pack and listing source (kept apart because they are big) |

`session` storage is cleared when the browser closes, which is right for jobs: their tabs are gone too.

### B2. Messages: `src/shared/messages.ts`

```ts
/**
 * Every message between the extension's parts, in one list.
 *
 *   side panel / popup / options  ->  service worker   (actions)
 *   content scripts               ->  service worker   (connect, fill reports, recordings)
 *   service worker                ->  content scripts  (fill again, stop, capture)
 *
 * Replies always have the shape { ok: true, data } or { ok: false, error },
 * so every caller handles failure the same way (see send() below).
 */
import type { FillReport, RecordedPage, Recording } from "@iventis/site-pack";
import type { Job, JobData } from "./state.ts";

export type ToWorker =
  // From the Iventis web app's connect page (content/connect.ts)
  | { type: "connect:token"; token: string }
  | { type: "connect:status" }
  // From the extension's own pages
  | { type: "app:open"; path: string }
  | { type: "events:list" }
  | { type: "sites:list" }
  | { type: "listing:start"; eventId: string; eventTitle: string; platform: string }
  | { type: "job:refill"; tabId: number }
  | { type: "job:stop"; tabId: number }
  | { type: "job:published"; tabId: number; url: string }
  | { type: "disconnect" }
  | { type: "recorder:start"; tabId: number; url: string }
  | { type: "recorder:capture" }
  | { type: "recorder:mark-success" }
  | { type: "recorder:finish" }
  | { type: "recorder:upload"; notes?: string }
  | { type: "recorder:discard" }
  // From the filler on a platform's page (content/filler.ts)
  | { type: "filler:ready" }
  | { type: "filler:page"; pageId: string | null }
  | { type: "filler:report"; report: FillReport }
  | { type: "filler:published"; url: string | null; externalId: string | null }
  | { type: "filler:stop" }
  // From the recorder on a platform's page (content/recorder.ts)
  | { type: "recorder:page"; page: RecordedPage }
  | { type: "recorder:success-page"; success: NonNullable<Recording["success"]> };

export type ToContent =
  | { type: "filler:refill" }
  | { type: "filler:stop" }
  | { type: "filler:job"; job: Job }
  /** Developer details: the current step's fingerprint (to paste into a pack's baseline). */
  | { type: "filler:fingerprint" }
  | { type: "recorder:capture" }
  | { type: "recorder:mark-success" }
  | { type: "recorder:stop" };

/** What the filler gets back from "filler:ready": its job, pack and source, or null (no job in this tab). */
export type FillerContext = { job: Job } & JobData;

export type Reply<T> = { ok: true; data: T } | { ok: false; error: string };

/** Sends a message to the service worker and unwraps the reply. Throws Error(message) on failure. */
export async function send<T = unknown>(message: ToWorker): Promise<T> {
  const reply = (await chrome.runtime.sendMessage(message)) as Reply<T> | undefined;
  if (!reply) throw new Error("The Iventis extension didn't answer. Reload the page and try again.");
  if (!reply.ok) throw new Error(reply.error);
  return reply.data;
}
```

Every message has a `type`. `send()` wraps `chrome.runtime.sendMessage` so a failure comes back as a thrown `Error` with a readable message (the service worker answers `{ ok: false, error }`).

### B3. API shapes: `src/shared/api-types.ts`

```ts
/**
 * The shapes of the Iventis API answers the extension uses. They mirror the
 * backend's schemas (backend/src/schemas/extension.ts); the site pack,
 * listing source and fill report types come from @iventis/site-pack itself.
 */
export type ExtensionMe = {
  user: { id: string; name: string; email: string; image: string | null };
  workspace: { id: string; name: string; slug: string; logo: string | null };
  canList: boolean;
  appUrl: string;
};

export type ListingStatus = "filling" | "live" | "failed";

export type ExtensionEvent = {
  id: string;
  title: string;
  status: string;
  phase: string;
  startsAt: string | null;
  timezone: string;
  venue: string | null;
  platforms: string[];
  listings: Array<{ platform: string; status: ListingStatus; url: string | null; toCheck: number }>;
  notReady: string | null;
};
```

The extension uses **types only** from the backend (they disappear at build time), so no server code is bundled.

---

## Part C: The service worker

### C1. Calling Iventis: `src/background/api.ts`

```ts
/**
 * Talking to the Iventis API, from the service worker only.
 *
 * Every call sends "Authorization: Bearer <token>". The extension has host
 * permission for the app's address, so these requests aren't blocked by CORS
 * (content scripts would be, which is why they ask the service worker).
 *
 * When Iventis says the token is no longer valid (the browser was
 * disconnected in Settings), the saved connection is cleared, so the panel
 * shows "Connect to Iventis" again instead of failing on every click.
 */
import { API_URL } from "../config.ts";
import { KEYS, getConnection } from "../shared/state.ts";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const token = init.token ?? (await getConnection())?.token;
  if (!token) throw new ApiError(401, "not_connected", "Connect the extension to Iventis first.");
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, "offline", "Can't reach Iventis. Check your internet connection.");
  }
  if (res.status === 204) return undefined as T;
  const body = (await res.json().catch(() => null)) as { error?: { code: string; message: string } } | null;
  if (!res.ok) {
    const code = body?.error?.code ?? "error";
    if (res.status === 401 && !init.token) await chrome.storage.local.remove(KEYS.connection);
    throw new ApiError(res.status, code, body?.error?.message ?? `Iventis answered ${res.status}.`);
  }
  return body as T;
}
```

On a 401 with `extension_token_invalid` (disconnected in Settings, or removed from the workspace) it **clears the connection**, so every page falls back to the Connect view at once.

### C2. The coordinator: `src/background/service-worker.ts`

```ts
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
 *   - runs the recorder: puts it into the recorded tab and collects pages
 *
 * Every message gets a { ok, data } / { ok, error } reply (shared/messages.ts).
 */
import type { ListingSource, RecordedPage, SitePack, SitePackSummary } from "@iventis/site-pack";
import { hostPermissions, packForUrl } from "@iventis/site-pack/hosts";
import { APP_URL, VERSION } from "../config.ts";
import type { FillerContext, Reply, ToContent, ToWorker } from "../shared/messages.ts";
import { KEYS, getConnection, getJobs, removeJob, updateJob, type Connection, type Job, type JobData, type RecordingState } from "../shared/state.ts";
import type { ExtensionEvent, ExtensionMe } from "../shared/api-types.ts";
import { api } from "./api.ts";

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
  getRecording().then((r) => {
    if (r && r.tabId === tabId && !r.recording.finishedAt) {
      chrome.scripting.executeScript({ target: { tabId }, files: ["recorder.js"] }).catch(() => {});
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  // Closing the tab before publishing = stopped. After publishing, the job is simply done.
  stopJob(tabId, false).catch(() => {});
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
```

Walk through it:
1. **Messages** (one `switch`): connecting, the side panel's requests, the filler's reports, the recorder.
2. **`startListing`:** loads the pack and the listing source, checks the site permission, tells Iventis "started", then opens the platform **in a blank tab first**, saves the job, and only then sends the tab to the platform's address.

   > **Why blank first:** an early version opened the platform's address straight away. On a fast site the page finished loading before the job was saved, `injectFiller` found no job, and nothing was filled. It happened about one time in two on the practice platform. Always save state before you start what will look for it.
3. **`injectFiller`:** after every page load in a job's tab (`tabs.onUpdated` → `complete`), puts `filler.js` in, but only on the pack's own hosts: a redirect to a login page elsewhere gets nothing.
4. **Reports:** each `filler:report` updates the job and is sent to Iventis (`PUT /extension/events/{id}/listings/{platform}`).
5. **`markPublished`, `stopJob`:** closing the tab before publishing counts as "stopped".
6. **Recorder:** start, capture, mark the published page, finish, upload, discard.

---

## Part D: The filling engine

The engine is plain DOM code with no Chrome APIs, so it can be tested in jsdom.

### D1. Finding boxes: `src/engine/dom.ts`

```ts
/**
 * Reading a platform's page: which controls it has, what each is called (its
 * label), what kind it is, whether it can be seen, and finding the one a
 * field rule describes.
 *
 * Used by the filler, the drift fingerprint and the recorder, so all three see
 * a page the same way. Works in a real browser and in jsdom (tests), which is
 * why visibility is decided from attributes and styles, never from layout
 * (jsdom doesn't lay pages out).
 */
import type { Find, RecordedKind } from "@iventis/site-pack";

export type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLElement;

const SKIPPED_INPUT_TYPES = new Set(["hidden", "submit", "button", "image", "reset", "password"]);

/** Collapses spaces and trims. */
export const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** Every control a person could fill on the page, in page order. A scripted dropdown counts once. */
export function controls(root: ParentNode): Control[] {
  const found = root.querySelectorAll<HTMLElement>(
    'input, textarea, select, [contenteditable="true"], [contenteditable=""], [role="combobox"], [role="textbox"]',
  );
  const out: Control[] = [];
  const seen = new Set<Element>();
  for (const el of found) {
    if (el instanceof HTMLInputElement && SKIPPED_INPUT_TYPES.has(el.type)) continue;
    // A contenteditable inside another (editor internals) is the same box.
    const editable = el.parentElement?.closest('[contenteditable="true"], [contenteditable=""]');
    if (editable && editable !== el) continue;
    if (seen.has(el)) continue;
    seen.add(el);
    out.push(el);
  }
  return out;
}

/** What kind of control this is, in the recorder's words (see RECORDED_KINDS). */
export function kindOf(el: Element): RecordedKind {
  if (el instanceof HTMLTextAreaElement) return "textarea";
  if (el instanceof HTMLSelectElement) return "select";
  if (el.getAttribute("role") === "combobox") return "combobox";
  if (el instanceof HTMLInputElement) {
    switch (el.type) {
      case "radio":
      case "checkbox":
      case "date":
      case "time":
      case "number":
      case "email":
      case "url":
      case "tel":
      case "file":
        return el.type;
      case "datetime-local":
        return "datetime";
      case "text":
      case "search":
      case "":
        return "text";
      default:
        return "unknown";
    }
  }
  if ((el as HTMLElement).isContentEditable || el.getAttribute("contenteditable") === "true" || el.getAttribute("contenteditable") === "") {
    return "richtext";
  }
  if (el.getAttribute("role") === "textbox") return "richtext";
  if (el instanceof HTMLButtonElement || el.getAttribute("role") === "button") return "button";
  return "unknown";
}

/** Text of an element without the text of any control inside it (a <label> wrapping its checkbox). */
function ownText(el: Element): string {
  let text = "";
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) text += node.textContent ?? "";
    else if (node.nodeType === 1) {
      const child = node as Element;
      if (child.matches("input, select, textarea, [contenteditable]")) continue;
      text += ` ${ownText(child)} `;
    }
  }
  return clean(text);
}

/**
 * The control's label, as a person reads it:
 *   aria-labelledby, then aria-label, then <label for=id>, then a wrapping
 *   <label>. For a radio button: its group's label first (role=radiogroup's
 *   label, or the fieldset's legend). null when it has none.
 */
export function labelOf(el: Element): string | null {
  const doc = el.ownerDocument;
  // A radio button's own text is its option ("Online"); the box's label is the group's question.
  if (el instanceof HTMLInputElement && el.type === "radio") {
    const group = groupLabelOf(el);
    if (group) return group;
  }
  const byIds = el.getAttribute("aria-labelledby");
  if (byIds) {
    const text = clean(byIds.split(/\s+/).map((id) => doc.getElementById(id)?.textContent ?? "").join(" "));
    if (text) return text;
  }
  const aria = clean(el.getAttribute("aria-label"));
  if (aria) return aria;
  const id = el.getAttribute("id");
  if (id) {
    for (const label of Array.from(doc.querySelectorAll("label"))) {
      if (label.htmlFor === id) {
        const text = ownText(label);
        if (text) return text;
      }
    }
  }
  const wrapping = el.closest("label");
  if (wrapping) {
    const text = ownText(wrapping);
    if (text) return text;
  }
  return null;
}

/** For a radio button: the label of its whole group ("Where will it happen?"). */
export function groupLabelOf(el: Element): string | null {
  const group = el.closest('[role="radiogroup"]');
  if (group) {
    const text = labelOf(group);
    if (text) return text;
  }
  const legend = el.closest("fieldset")?.querySelector("legend");
  return legend ? clean(legend.textContent) || null : null;
}

/** A radio's own option text ("At a venue"). */
export function optionLabelOf(el: HTMLInputElement): string {
  const wrapping = el.closest("label");
  if (wrapping) return ownText(wrapping);
  const id = el.getAttribute("id");
  if (id) {
    const label = Array.from(el.ownerDocument.querySelectorAll("label")).find((l) => l.htmlFor === id);
    if (label) return ownText(label);
  }
  return clean(el.getAttribute("aria-label")) || el.value;
}

/**
 * Is this control there but not shown? Only says yes on clear evidence
 * (hidden attribute, aria-hidden, display:none, visibility:hidden on it or a
 * parent). Anything unclear counts as visible, so a page this misreads still
 * fills rather than silently filling nothing.
 */
export function isHidden(el: Element): boolean {
  const view = el.ownerDocument.defaultView;
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (node.hasAttribute("hidden") || node.getAttribute("aria-hidden") === "true") return true;
    const style = (node as HTMLElement).style;
    if (style && (style.display === "none" || style.visibility === "hidden")) return true;
    const computed = view?.getComputedStyle?.(node);
    if (computed && (computed.display === "none" || computed.visibility === "hidden")) return true;
  }
  return false;
}

/** A value safe inside a CSS attribute selector [name="..."]. */
const attr = (v: string) => v.replace(/\\/g, "\\\\").replace(/"/g, '\\"');

/**
 * The control a rule's `find` describes, or null.
 * Strategies in order: selector, name, testId, label, placeholder; the first
 * that matches anything wins, then `nth` picks among its matches.
 */
export function findControl(doc: Document, find: Find): Control | null {
  let root: ParentNode = doc;
  if (find.within) {
    const scope = safeQuery(doc, find.within);
    if (!scope) return null;
    root = scope;
  }
  const pick = (list: Element[]) => (list.length ? ((list[find.nth ?? 0] as Control | undefined) ?? null) : null);

  if (find.selector) {
    const hit = pick(safeQueryAll(root, find.selector));
    if (hit) return hit;
  }
  if (find.name) {
    const hit = pick(safeQueryAll(root, `[name="${attr(find.name)}"]`));
    if (hit) return hit;
  }
  if (find.testId) {
    const v = attr(find.testId);
    const hit = pick(safeQueryAll(root, `[data-testid="${v}"], [data-test="${v}"], [data-qa="${v}"], [data-automation="${v}"]`));
    if (hit) return hit;
  }
  if (find.label) {
    const re = new RegExp(find.label, "i");
    const hit = pick(controls(root).filter((c) => re.test(labelOf(c) ?? "")));
    if (hit) return hit;
  }
  if (find.placeholder) {
    const re = new RegExp(find.placeholder, "i");
    const hit = pick(controls(root).filter((c) => re.test(c.getAttribute("placeholder") ?? "")));
    if (hit) return hit;
  }
  return null;
}

function safeQuery(root: ParentNode, selector: string): Element | null {
  try {
    return root.querySelector(selector);
  } catch {
    return null; // a selector this browser can't parse finds nothing; it never throws
  }
}

function safeQueryAll(root: ParentNode, selector: string): Element[] {
  try {
    return Array.from(root.querySelectorAll(selector));
  } catch {
    return [];
  }
}

/** The page's main heading: the first visible h1, else the first visible h2. */
export function mainHeading(doc: Document): string | null {
  for (const tag of ["h1", "h2"]) {
    for (const h of Array.from(doc.querySelectorAll(tag))) {
      if (!isHidden(h)) {
        const text = clean(h.textContent);
        if (text) return text;
      }
    }
  }
  return null;
}

/** A short, steady CSS selector for a control: id (unless it looks generated), name, test id, else its path. */
export function selectorFor(el: Element): string {
  const id = el.getAttribute("id");
  if (id && !looksGenerated(id)) return `#${cssIdent(id)}`;
  const name = el.getAttribute("name");
  if (name) return `${el.tagName.toLowerCase()}[name="${attr(name)}"]`;
  for (const a of ["data-testid", "data-test", "data-qa", "data-automation"]) {
    const v = el.getAttribute(a);
    if (v) return `[${a}="${attr(v)}"]`;
  }
  const parts: string[] = [];
  for (let node: Element | null = el; node && node.tagName !== "BODY" && parts.length < 6; node = node.parentElement) {
    const parent: Element | null = node.parentElement;
    const tag = node.tagName.toLowerCase();
    const same = parent ? Array.from(parent.children).filter((c) => c.tagName === node!.tagName) : [];
    parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag);
  }
  return parts.join(" > ");
}

const cssIdent = (s: string) => s.replace(/([^\w-])/g, "\\$1");

/**
 * Ids that change on every page load or deploy: long numbers or hex, letters
 * and digits mixed like "k3j9x2", or a framework's prefix (":r1:", "react-",
 * "mui-", "radix-"). A pack must never depend on one.
 */
export function looksGenerated(id: string): boolean {
  return /\d{3,}|[a-f0-9]{8,}|^:|^(react|mui|radix|headlessui|ember|ext-gen)/i.test(id) || /[a-z]\d[a-z]|\d[a-z]\d/i.test(id);
}

/** Waits until `check` returns something (polled every 100 ms), or gives up after `ms`. */
export async function waitFor<T>(check: () => T | null | undefined, ms: number): Promise<T | null> {
  const first = check();
  if (first) return first;
  const until = Date.now() + ms;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 100));
    const found = check();
    if (found) return found;
  }
  return null;
}
```

Key ideas:
- `controls()` lists what a person could fill: inputs (not hidden), textareas, selects, `contenteditable` editors and ARIA widgets (`role="combobox"`, `role="radiogroup"`...).
- `labelOf()` finds the words a person sees for a box, in this order: `aria-labelledby`, `<label for>`, a wrapping `<label>`, `aria-label`, then nearby text. For a radio it returns the **group's** label ("Where will it happen?"), not the option's ("Online").
- `isHidden()` treats a box as absent when it or an ancestor is `display: none`, `visibility: hidden`, `hidden` or `aria-hidden`.
- `selectorFor()` builds a stable CSS selector for recordings, skipping ids and classes that look generated (`looksGenerated()`: random-looking hashes, `css-1x2y3z`, `f-ab12`...).

### D2. Putting values in: `src/engine/set-value.ts`

```ts
/**
 * Putting a value into one control so the platform's page notices it.
 *
 * Platforms are mostly React (or similar) apps: they keep the form in their
 * own state and only update it from input/change events. Writing `el.value`
 * alone changes what's on screen but not their state, and the value vanishes
 * on the next step. So every write here:
 *   - uses the browser's own value setter (what typing does), then
 *   - fires "input" and "change" events that bubble, like a person typing.
 * Scripted dropdowns are opened and clicked with mouse events; rich-text
 * editors get "beforeinput" events, which is how ProseMirror, Draft.js and
 * Quill learn about typed text.
 *
 * Each function returns "ok" or the reason it couldn't (see CHECK_REASONS).
 */
import type { CheckReason } from "@iventis/site-pack";
import { clean, optionLabelOf, waitFor } from "./dom.ts";

export type SetResult = "ok" | CheckReason;

/** Case, accents and spacing ignored: "  Food &amp; Drink " ~ "food & drink". */
export const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

function fire(el: Element, ...types: string[]) {
  const view = el.ownerDocument.defaultView!;
  for (const type of types) el.dispatchEvent(new view.Event(type, { bubbles: true }));
}

/** The browser's own setter for `value` (bypasses any wrapper a framework put on the element). */
function setNative(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const view = el.ownerDocument.defaultView!;
  const proto =
    el instanceof view.HTMLTextAreaElement
      ? view.HTMLTextAreaElement.prototype
      : el instanceof view.HTMLSelectElement
        ? view.HTMLSelectElement.prototype
        : view.HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
}

/** Text boxes, text areas, date/time/number inputs. Does nothing when the value is already there. */
export function setText(el: Element, value: string): SetResult {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return "not-found";
  if (el.value === value) return "ok";
  el.focus();
  setNative(el, value);
  fire(el, "input", "change");
  el.blur();
  // Some inputs refuse values (a date box given text, maxlength...): report it instead of claiming success.
  return el.value === value || (el.maxLength > 0 && value.startsWith(el.value)) ? "ok" : "rejected";
}

/** A real <select>: by visible text (default) or by value. Exact match first, then one unambiguous partial match. */
export function setSelect(el: Element, value: string, by: "text" | "value" = "text", soleOption = false): SetResult {
  if (!(el instanceof HTMLSelectElement)) return "not-found";
  const options = Array.from(el.options).filter((o) => o.value !== "" && !o.disabled);
  let pick: HTMLOptionElement | undefined;
  if (soleOption && options.length === 1) pick = options[0];
  else if (by === "value") pick = options.find((o) => o.value === value);
  else {
    const wanted = norm(value);
    pick = options.find((o) => norm(o.text) === wanted);
    if (!pick) {
      const partial = options.filter((o) => norm(o.text).startsWith(wanted) || wanted.startsWith(norm(o.text)));
      if (partial.length === 1) pick = partial[0];
    }
  }
  if (!pick) return "unmapped-value";
  if (el.value === pick.value) return "ok";
  setNative(el, pick.value);
  fire(el, "input", "change");
  return "ok";
}

/** A radio group: the button whose value or option text matches. Clicked, as a person would. */
export function setRadio(el: Element, value: string, by: "text" | "value" = "text"): SetResult {
  if (!(el instanceof HTMLInputElement) || el.type !== "radio") return "not-found";
  const doc = el.ownerDocument;
  const group = el.name
    ? Array.from(doc.querySelectorAll<HTMLInputElement>(`input[type="radio"]`)).filter((r) => r.name === el.name && r.form === el.form)
    : [el];
  const wanted = norm(value);
  const pick =
    by === "value"
      ? group.find((r) => r.value === value)
      : (group.find((r) => norm(optionLabelOf(r)) === wanted) ?? group.find((r) => norm(r.value) === wanted));
  if (!pick) return "unmapped-value";
  if (!pick.checked) pick.click();
  return pick.checked ? "ok" : "rejected";
}

/** A checkbox: ticked for true / "yes" / any text, unticked for false. Clicked only when it must change. */
export function setCheckbox(el: Element, want: boolean): SetResult {
  if (!(el instanceof HTMLInputElement) || el.type !== "checkbox") return "not-found";
  if (el.checked !== want) el.click();
  return el.checked === want ? "ok" : "rejected";
}

/** A button or tab to press. */
export function press(el: Element): SetResult {
  (el as HTMLElement).click();
  return "ok";
}

// ---------------------------------------------------------------------------
// Rich-text editors (contenteditable)
// ---------------------------------------------------------------------------

const editorText = (el: Element) => clean(el.textContent);

/**
 * Types paragraphs into a rich-text editor. Tries, in order:
 *   1. beforeinput events (insertText per line, insertParagraph between): what
 *      ProseMirror/Tiptap, Lexical and Draft.js listen to, so their own document stays in step
 *   2. a paste event with the text (many editors handle paste themselves)
 *   3. writing <p> elements and firing "input" (plain contenteditable)
 * Skips when the editor already says exactly this.
 */
export function setRichText(el: Element, text: string): SetResult {
  const editable = (el.matches('[contenteditable="true"], [contenteditable=""]') ? el : el.querySelector('[contenteditable="true"]')) as HTMLElement | null;
  if (!editable) return "not-found";
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return "no-value";
  if (editorText(editable) === clean(lines.join(" "))) return "ok";

  const view = editable.ownerDocument.defaultView!;
  editable.focus();
  const selectAll = () => {
    const selection = view.getSelection();
    if (!selection) return;
    const range = editable.ownerDocument.createRange();
    range.selectNodeContents(editable);
    selection.removeAllRanges();
    selection.addRange(range);
  };
  const input = (inputType: string, data?: string) =>
    editable.dispatchEvent(new view.InputEvent("beforeinput", { inputType, data, bubbles: true, cancelable: true }));

  // 1. beforeinput. Clear what's there first (an editor with old text).
  selectAll();
  if (editorText(editable)) input("deleteContentBackward");
  lines.forEach((line, i) => {
    if (i > 0) input("insertParagraph");
    input("insertText", line);
  });
  if (editorText(editable)) {
    fire(editable, "input", "change");
    return "ok";
  }

  // 2. paste
  try {
    selectAll();
    const data = new view.DataTransfer();
    data.setData("text/plain", lines.join("\n\n"));
    editable.dispatchEvent(new view.ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    if (editorText(editable)) {
      fire(editable, "input", "change");
      return "ok";
    }
  } catch {
    // DataTransfer or ClipboardEvent missing (older browsers, jsdom): next way.
  }

  // 3. write paragraphs
  editable.replaceChildren(
    ...lines.map((line) => {
      const p = editable.ownerDocument.createElement("p");
      p.textContent = line;
      return p;
    }),
  );
  fire(editable, "input", "change");
  return editorText(editable) ? "ok" : "rejected";
}

// ---------------------------------------------------------------------------
// Scripted dropdowns (react-select, MUI Autocomplete, headless UI listboxes...)
// ---------------------------------------------------------------------------

const OPTION = '[role="option"], [class*="option" i]';

/** This dropdown's own open menu: by aria-controls, else inside its wrapper. Never another dropdown's. */
function menuOf(doc: Document, wrapper: Element, input: Element | null): Element | null {
  const controlsId = (input ?? wrapper).getAttribute("aria-controls") ?? wrapper.querySelector("[aria-controls]")?.getAttribute("aria-controls");
  if (controlsId) {
    const menu = doc.getElementById(controlsId);
    if (menu?.querySelector(OPTION)) return menu;
  }
  for (const candidate of Array.from(wrapper.querySelectorAll('[role="listbox"], [class*="menu" i]'))) {
    if (candidate.querySelector(OPTION)) return candidate;
  }
  return null;
}

function mouse(el: Element, ...types: string[]) {
  const view = el.ownerDocument.defaultView!;
  const init = { bubbles: true, cancelable: true, button: 0, composed: true };
  for (const type of types) {
    if (type.startsWith("pointer") && typeof view.PointerEvent === "function") {
      el.dispatchEvent(new view.PointerEvent(type, { ...init, isPrimary: true, pointerType: "mouse" }));
    } else if (!type.startsWith("pointer")) {
      el.dispatchEvent(new view.MouseEvent(type, init));
    }
  }
}

/**
 * Opens the dropdown like a mouse would, waits for its menu, and clicks the
 * option whose text matches (exact, else the only one starting with it).
 * Skips when it already shows the value.
 */
export async function setCombobox(el: Element, value: string): Promise<SetResult> {
  const doc = el.ownerDocument;
  const input = el.matches("input") ? el : el.querySelector("input");
  // The wrapper: the nearest ancestor that looks like the dropdown's container.
  const wrapper =
    el.closest('[class*="select" i], [class*="combobox" i], [class*="dropdown" i], [class*="autocomplete" i]') ?? el.parentElement ?? el;
  const wanted = norm(value);
  if (input instanceof HTMLInputElement && norm(input.value) === wanted) return "ok";
  const shown = wrapper.querySelector('[class*="single-value" i], [class*="singleValue" i]');
  if (shown && norm(shown.textContent ?? "") === wanted) return "ok";

  const opener = wrapper.querySelector('[class*="control" i]') ?? input ?? el;
  (input as HTMLElement | null)?.focus();
  mouse(opener, "pointerdown", "mousedown", "pointerup", "mouseup");
  let menu = await waitFor(() => menuOf(doc, wrapper, input), 300);
  if (!menu && input) {
    // Some dropdowns open with the arrow key instead.
    const view = doc.defaultView!;
    for (const type of ["keydown", "keyup"]) input.dispatchEvent(new view.KeyboardEvent(type, { key: "ArrowDown", bubbles: true }));
    menu = await waitFor(() => menuOf(doc, wrapper, input), 1500);
  }
  if (!menu) return "menu-not-opened";

  const options = Array.from(menu.querySelectorAll(OPTION));
  const exact = options.find((o) => norm(o.textContent ?? "") === wanted);
  const starts = options.filter((o) => norm(o.textContent ?? "").startsWith(wanted));
  const match = exact ?? (starts.length === 1 ? starts[0] : undefined);
  if (!match) {
    mouse(opener, "mousedown"); // close it again
    return "option-not-found";
  }
  match.scrollIntoView?.({ block: "nearest" });
  mouse(match, "pointerdown", "mousedown", "pointerup", "mouseup", "click");
  return "ok";
}
```

Why it is written this way:
- **Text:** React keeps its own copy of an input's value and ignores `input.value = "x"`. The fix is the **native setter** (`Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "x")`) followed by an `input` event, then `change` and `blur`, as a person would cause.
- **Select:** pick the option by its text (or value), compared after `norm()` (lower case, no accents, single spaces).
- **Radio and checkbox:** `click()` the element. The framework sees a real click.
- **Combobox** (custom dropdowns): open it with `mousedown` and `click`, wait for the options (`role="option"`) to appear, then `mousedown` and `click` the right one. If the menu never opens the box goes to "check" with `menu-not-opened`.
- **Rich text** (`contenteditable`): tries three ways in order and stops at the first the editor keeps: (1) `beforeinput` events (`insertText` per line, `insertParagraph` between), which ProseMirror/Tiptap, Lexical and Draft.js listen to; (2) a `paste` event carrying the text; (3) writing `<p>` elements and firing `input` for plain editors.
- After each fill it **reads the value back**. If the page refused it (a mask, validation), the box is reported `rejected` instead of pretending.

### D3. Conditions: `src/engine/condition.ts`

```ts
/** Does a rule's `when` hold for this event? No condition = always. */
import type { Condition, ListingSource } from "@iventis/site-pack";
import { isEmpty, readPath } from "@iventis/site-pack/path";

export function conditionHolds(condition: Condition | undefined, source: ListingSource): boolean {
  if (!condition) return true;
  const value = readPath(source, condition.source);
  if (condition.notEmpty !== undefined && condition.notEmpty === isEmpty(value)) return false;
  if (condition.equals !== undefined && value !== condition.equals) return false;
  if (condition.oneOf && !condition.oneOf.includes(String(value))) return false;
  return true;
}
```

### D4. Which step is this: `src/engine/detect.ts`

```ts
/**
 * Which step of a platform's form is this page, and has the event just been
 * published? Both read the pack's `match` rules (address, heading, a selector,
 * visible text): every part given must hold.
 */
import type { PackPage, PageMatch, SitePack } from "@iventis/site-pack";
import { clean, mainHeading } from "./dom.ts";

export function pageMatches(doc: Document, url: URL, match: PageMatch): boolean {
  if (match.url && !new RegExp(match.url).test(url.pathname + url.search)) return false;
  if (match.heading && !new RegExp(match.heading, "i").test(mainHeading(doc) ?? "")) return false;
  if (match.selector) {
    try {
      if (!doc.querySelector(match.selector)) return false;
    } catch {
      return false;
    }
  }
  if (match.text && !new RegExp(match.text, "i").test(clean(doc.body?.textContent))) return false;
  return true;
}

/** The pack's page this document is showing, or null (not a step we know). */
export function detectPage(doc: Document, url: URL, pack: SitePack): PackPage | null {
  return pack.pages.find((p) => pageMatches(doc, url, p.match)) ?? null;
}

export type Published = { url: string | null; externalId: string | null };

/**
 * When this is the platform's "published" page: the listing's public address
 * and the platform's id for it. Otherwise null.
 */
export function readSuccess(doc: Document, url: URL, pack: SitePack): Published | null {
  const rule = pack.success;
  if (!pageMatches(doc, url, rule.match)) return null;
  const externalId = rule.idPattern ? (new RegExp(rule.idPattern).exec(url.href)?.[1] ?? null) : null;
  let listing: string | null = null;
  if (rule.listingLink) {
    try {
      const href = doc.querySelector<HTMLAnchorElement>(rule.listingLink)?.getAttribute("href");
      if (href) listing = new URL(href, url).href;
    } catch {
      listing = null;
    }
  }
  if (!listing && rule.listingUrlTemplate && externalId) listing = rule.listingUrlTemplate.replace("{{id}}", encodeURIComponent(externalId));
  return { url: listing ?? (externalId ? null : url.href), externalId };
}
```

A step matches when **all** the conditions it gives hold: the path matches `url`, the main heading matches `heading`, `selector` exists, `text` appears. `readSuccess()` does the same for the published page and pulls the listing id out of the address with `idPattern`.

### D5. Fingerprints: `src/engine/fingerprint.ts`

```ts
/**
 * The live fingerprint of one step: for each box the pack fills on it, whether
 * it's there (and shown), its kind and its label; plus how many controls the
 * step has. Compared with the pack's baseline by compareFingerprints
 * (@iventis/site-pack) before anything is filled.
 */
import type { Fingerprint, ListingSource, SitePack } from "@iventis/site-pack";
import { controls, findControl, isHidden, kindOf, labelOf } from "./dom.ts";
import { conditionHolds } from "./condition.ts";

/**
 * With a source, rules that don't apply to this event (their `when` doesn't
 * hold, e.g. venue boxes for an online event) are left out, so a box the
 * platform rightly hides isn't reported as gone.
 */
export function takeFingerprint(doc: Document, pack: SitePack, pageId: string, source?: ListingSource): Fingerprint {
  const anchors = pack.fields
    .filter((f) => f.page === pageId && !f.driftExempt && f.kind !== "click")
    .filter((f) => !source || conditionHolds(f.when, source))
    .map((f) => {
      const el = findControl(doc, f.find);
      const present = !!el && !isHidden(el);
      return { field: f.field, present, kind: present ? kindOf(el!) : null, label: present ? labelOf(el!) : null };
    });
  return { controlCount: controls(doc).length, anchors };
}
```

It skips rules whose `when` doesn't hold for this event: for an online event, the venue boxes are expected to be absent and must not count as drift.

### D6. Filling a step: `src/engine/fill.ts`

```ts
/**
 * Filling one step of a platform's form from the listing source.
 *
 *   1. take the step's fingerprint and compare it with the pack's baseline;
 *      a MAJOR change stops here: nothing is filled (wrong boxes are worse than empty ones)
 *   2. for each rule on this step, in order:
 *        - skip it when its `when` condition doesn't hold for this event
 *        - read the value (dotted path) and run the transforms
 *        - find the box (waiting up to waitMs if it appears late)
 *        - put the value in, the way that kind of box needs
 *   3. return the fill report: filled / to check (with the reason) / skipped
 *
 * Filling is stateless and repeatable: running it twice changes nothing the
 * second time (each setter skips a box that already holds the value). One
 * bad box never stops the others.
 */
import type { FieldRule, FillReport, ListingSource, PackPage, SitePack } from "@iventis/site-pack";
import { compareFingerprints } from "@iventis/site-pack/drift";
import { isEmpty, readPath } from "@iventis/site-pack/path";
import { applyTransforms, truthy } from "@iventis/site-pack/transforms";
import { conditionHolds } from "./condition.ts";
import { findControl, isHidden, waitFor } from "./dom.ts";
import { takeFingerprint } from "./fingerprint.ts";
import { press, setCheckbox, setCombobox, setRadio, setRichText, setSelect, setText, type SetResult } from "./set-value.ts";

const shown = (v: unknown) => (Array.isArray(v) ? v.join(", ") : String(v));

async function fillOne(doc: Document, rule: FieldRule, value: unknown): Promise<SetResult> {
  const el = await waitFor(() => {
    const found = findControl(doc, rule.find);
    return found && !isHidden(found) ? found : null;
  }, rule.waitMs ?? 0);
  if (!el) {
    const there = findControl(doc, rule.find);
    return there ? "not-visible" : "not-found";
  }
  const text = Array.isArray(value) ? value.join(", ") : String(value);
  switch (rule.kind) {
    case "text":
    case "textarea":
    case "date":
    case "time":
      return setText(el, text);
    case "select":
      return setSelect(el, text, rule.optionMatch ?? "text", rule.soleOption);
    case "radio":
      return setRadio(el, text, rule.optionMatch ?? "text");
    case "checkbox":
      return setCheckbox(el, truthy(value));
    case "richtext":
      return setRichText(el, text);
    case "combobox":
      return setCombobox(el, text);
    case "click":
      return truthy(value) ? press(el) : "ok";
  }
}

export async function fillPage(doc: Document, pack: SitePack, page: PackPage, source: ListingSource): Promise<FillReport> {
  const fingerprint = takeFingerprint(doc, pack, page.id, source);
  const verdict = compareFingerprints(pack.baseline[page.id], fingerprint, pack.drift);
  const report: FillReport = {
    pageId: page.id,
    pageName: page.name,
    packVersion: pack.version,
    at: new Date().toISOString(),
    drift: verdict.level,
    driftSummary: verdict.summary,
    filled: [],
    check: [],
    skipped: [],
  };
  if (verdict.level === "major") return report;

  const taken = new Set<Element>();
  for (const rule of pack.fields.filter((f) => f.page === page.id)) {
    const base = { field: rule.field, label: rule.label };
    try {
      if (!conditionHolds(rule.when, source)) {
        report.skipped.push({ ...base, reason: "condition" });
        continue;
      }
      const raw = rule.source ? readPath(source, rule.source) : rule.kind === "click" ? true : null;
      const value = applyTransforms(raw, rule.transform, source);
      if (value === null) {
        report.check.push({ ...base, reason: isEmpty(raw) ? "no-value" : "unmapped-value", ...(isEmpty(raw) ? {} : { attempted: shown(raw) }) });
        continue;
      }
      const target = findControl(doc, rule.find);
      if (target && taken.has(target)) {
        report.skipped.push({ ...base, reason: "already-filled" });
        continue;
      }
      const result = await fillOne(doc, rule, value);
      if (result === "ok") {
        if (target) taken.add(target);
        report.filled.push({ ...base, value: rule.kind === "checkbox" ? (truthy(value) ? "Yes" : "No") : shown(value) });
      } else if (rule.optional && (result === "not-found" || result === "not-visible")) {
        report.skipped.push({ ...base, reason: "optional-missing" });
      } else {
        report.check.push({ ...base, reason: result, attempted: shown(value) });
      }
    } catch {
      report.check.push({ ...base, reason: "error" });
    }
  }
  return report;
}
```

For each rule of the step, in order:
1. `when` false → skipped (`condition`).
2. No value in the source → skipped (`optional-missing`) if `optional`, else **check** (`no-value`).
3. Find the box, waiting up to `waitMs` for it to appear (some boxes appear after an earlier answer) → **check** `not-found` / `not-visible`.
4. Already holds the right value → skipped (`already-filled`). This makes **Fill again** safe.
5. Set it; any exception → **check** `error`. One bad box never stops the others.

Before all that it compares the step's fingerprint with the pack's baseline. On **major** drift it returns at once with nothing filled.

---

## Part E: Content scripts

### E1. The bridge to the web app: `src/content/connect.ts`

```ts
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
 * extension is installed. Messages are only accepted from this very window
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
```

This runs only on the Iventis web app (the manifest's `content_scripts`). The page and the script talk with `window.postMessage` and check **both** `event.source === window` and `event.origin === window.location.origin`, so another site or an iframe can't feed in a token. The token must also look like one (`/^ivx_[\w-]{20,200}$/`).

The handshake:
```
page ── { source: "iventis-app", type: "ping" } ─────────────▶ connect.js
page ◀─ { source: "iventis-extension", type: "hello", version, connected, workspace, user }
page: POST /api/v1/extension/browsers  →  token (shown once)
page ── { type: "connect", token } ───────────────────────────▶ connect.js ── connect:token ──▶ service worker
                                                                         (GET /extension/me with it, then saves it)
page ◀─ { type: "connected", user, workspace }   or   { type: "connect-failed", message }
```

### E2. The filler: `src/content/filler.ts`

```ts
/**
 * Put into a platform's page by the service worker after every page load,
 * while a listing is being made in that tab. It:
 *
 *   1. asks the service worker for its job, the site pack and the listing source
 *   2. works out which step of the form is showing (detectPage)
 *   3. fills that step once (fillPage), outlines the boxes, shows the on-page
 *      panel, and sends the report to the service worker (which tells Iventis)
 *   4. watches the page: platforms change step without a page load, so when
 *      the step changes it fills the new one
 *   5. spots the "published" page, reads the listing's address and reports it
 *
 * It never presses the platform's Publish button.
 */
import type { FillReport } from "@iventis/site-pack";
import { detectPage, readSuccess } from "../engine/detect.ts";
import { findControl } from "../engine/dom.ts";
import { fillPage } from "../engine/fill.ts";
import { takeFingerprint } from "../engine/fingerprint.ts";
import { createPanel, markFields, removeMarkStyle } from "../onpage/panel.ts";
import { send, type FillerContext, type ToContent } from "../shared/messages.ts";

declare global {
  interface Window {
    __iventisFiller?: boolean;
  }
}

async function start() {
  const ctx = await send<FillerContext | null>({ type: "filler:ready" }).catch(() => null);
  if (!ctx) {
    window.__iventisFiller = false;
    return;
  }
  const { pack, source } = ctx;
  let job = ctx.job;
  const filled = new Set<string>(); // steps already filled on this page load: "<page id>@<path>"
  let lastKey = "";
  let busy = false;
  let stopped = false;
  let lastReport: FillReport | null = null;

  const fieldElement = (field: string) => {
    const rule = pack.fields.find((f) => f.field === field);
    return rule ? findControl(document, rule.find) : null;
  };

  const panel = createPanel({
    platformName: job.platformName,
    eventTitle: job.eventTitle,
    onRefill: () => check(true),
    onStop: () => {
      send({ type: "filler:stop" }).catch(() => {});
      teardown();
    },
    onFocusField: (field) => {
      const el = fieldElement(field) as HTMLElement | null;
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      el?.focus({ preventScroll: true });
    },
  });

  async function check(force = false) {
    if (busy || stopped) return;
    busy = true;
    try {
      const url = new URL(window.location.href);
      if (job.status === "published") {
        panel.update({ status: "published", url: job.listingUrl, saved: true });
        return;
      }
      const published = readSuccess(document, url, pack);
      if (published) {
        job = { ...job, status: "published", listingUrl: published.url };
        removeMarkStyle();
        panel.update({ status: "published", url: published.url, saved: false });
        await send({ type: "filler:published", url: published.url, externalId: published.externalId }).catch(() => {});
        panel.update({ status: "published", url: published.url, saved: true });
        return;
      }
      const page = detectPage(document, url, pack);
      const key = `${page?.id ?? "-"}@${url.pathname}`;
      if (key !== lastKey) {
        lastKey = key;
        send({ type: "filler:page", pageId: page?.id ?? null }).catch(() => {});
      }
      if (!page) {
        if (!lastReport) panel.update({ status: "waiting" });
        return;
      }
      if (filled.has(key) && !force) return;
      filled.add(key);
      panel.update({ status: "filling", pageName: page.name });
      const report = await fillPage(document, pack, page, source);
      lastReport = report;
      markFields(report, fieldElement);
      panel.update({ status: report.drift === "major" ? "blocked" : "filled", report });
      await send({ type: "filler:report", report }).catch(() => {});
    } finally {
      busy = false;
    }
  }

  // Platforms change step without loading a new page: watch for the page
  // being redrawn, wait until it settles, then look again.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => check(), 400);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  const onMessage = (message: ToContent, _sender: chrome.runtime.MessageSender, reply: (answer: unknown) => void) => {
    if (message.type === "filler:refill") check(true);
    if (message.type === "filler:stop") teardown();
    if (message.type === "filler:fingerprint") {
      const page = detectPage(document, new URL(window.location.href), pack);
      reply(page ? { pageId: page.id, fingerprint: takeFingerprint(document, pack, page.id, source) } : null);
    }
  };
  chrome.runtime.onMessage.addListener(onMessage);

  function teardown() {
    stopped = true;
    observer.disconnect();
    clearTimeout(timer);
    chrome.runtime.onMessage.removeListener(onMessage);
    removeMarkStyle();
    panel.remove();
    window.__iventisFiller = false;
  }

  check();
}

if (!window.__iventisFiller) {
  window.__iventisFiller = true;
  start();
}
```

- A flag on the page's window (`__iventisFiller`) stops a second copy running (the service worker injects after every load).
- It asks the service worker for its job context (`filler:ready`), then watches the page with a **MutationObserver** with a 400 ms debounce: single-page apps change steps without loading a page.
- Each step is filled **once per page load** (the `filled` set, keyed `<step id>@<path>`); **Fill again** forces it.
- It answers `filler:fingerprint` for developers (Part I).

### E3. The recorder: `src/content/recorder.ts` and `src/recorder/scan.ts`

```ts
/**
 * The recorder's eyes: turns the page in front of it into a RecordedPage
 * (see @iventis/site-pack, recording.ts): every control with its kind, label,
 * a steady selector, options, whether it's required and shown, and the value
 * typed so far, redacted (no passwords, card numbers, tokens; emails and phone
 * numbers become [email] / [phone]).
 */
import type { RecordedControl, RecordedPage, Recording } from "@iventis/site-pack";
import { redactValue } from "@iventis/site-pack/redact";
import { clean, controls, isHidden, kindOf, labelOf, mainHeading, optionLabelOf, selectorFor } from "../engine/dom.ts";

function valueOf(el: Element): string | string[] | boolean | null {
  if (el instanceof HTMLInputElement) {
    if (el.type === "checkbox") return el.checked;
    if (el.type === "radio") return el.checked ? optionLabelOf(el) : null;
    return el.value || null;
  }
  if (el instanceof HTMLTextAreaElement) return el.value || null;
  if (el instanceof HTMLSelectElement) {
    const picked = Array.from(el.selectedOptions).filter((o) => o.value !== "").map((o) => clean(o.text));
    return el.multiple ? picked : (picked[0] ?? null);
  }
  return clean(el.textContent) || null;
}

function optionsOf(el: Element): RecordedControl["options"] {
  if (el instanceof HTMLSelectElement) {
    return Array.from(el.options).slice(0, 300).map((o) => ({ value: o.value, text: clean(o.text) }));
  }
  if (el.getAttribute("role") === "combobox") {
    const id = el.getAttribute("aria-controls");
    const menu = id ? el.ownerDocument.getElementById(id) : null;
    const opts = menu ? Array.from(menu.querySelectorAll('[role="option"]')) : [];
    return opts.length ? opts.slice(0, 300).map((o) => ({ value: o.getAttribute("data-value") ?? clean(o.textContent), text: clean(o.textContent) })) : undefined;
  }
  return undefined;
}

export function scanPage(doc: Document, url: string): RecordedPage {
  const all = controls(doc);
  const out: RecordedControl[] = [];
  const radioGroups = new Set<string>();
  all.forEach((el, i) => {
    const kind = kindOf(el);
    // A radio group is one control: recorded once, with its options.
    let options = optionsOf(el);
    let value = valueOf(el);
    if (el instanceof HTMLInputElement && el.type === "radio") {
      const group = el.name || `radio-${i}`;
      if (radioGroups.has(group)) return;
      radioGroups.add(group);
      const members = all.filter((r): r is HTMLInputElement => r instanceof HTMLInputElement && r.type === "radio" && r.name === el.name);
      options = members.map((r) => ({ value: r.value, text: optionLabelOf(r) }));
      value = members.find((r) => r.checked) ? optionLabelOf(members.find((r) => r.checked)!) : null;
    }
    const label = labelOf(el);
    const type = el instanceof HTMLInputElement ? el.type : null;
    out.push({
      key: el.getAttribute("name") ?? el.getAttribute("id") ?? el.getAttribute("data-testid") ?? `control-${i}`,
      kind,
      selector: selectorFor(el),
      label,
      name: el.getAttribute("name"),
      id: el.getAttribute("id"),
      placeholder: el.getAttribute("placeholder"),
      testId: el.getAttribute("data-testid") ?? el.getAttribute("data-test") ?? el.getAttribute("data-qa"),
      required: el.hasAttribute("required") || el.getAttribute("aria-required") === "true" || /\*\s*$/.test(label ?? ""),
      visible: !isHidden(el),
      maxLength: el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? (el.maxLength > 0 ? el.maxLength : null) : null,
      ...(options ? { options } : {}),
      value: redactValue({ kind, type, name: el.getAttribute("name"), label }, value),
    });
  });
  return {
    url,
    title: clean(doc.title),
    heading: mainHeading(doc),
    capturedAt: new Date().toISOString(),
    controlCount: all.length,
    controls: out,
  };
}

/** The "published" page: its address, heading and links (one of them is usually the public listing). */
export function scanSuccess(doc: Document, url: string): NonNullable<Recording["success"]> {
  const links = Array.from(doc.querySelectorAll<HTMLAnchorElement>("a[href]"))
    .filter((a) => !isHidden(a))
    .slice(0, 200)
    .map((a) => ({ href: new URL(a.getAttribute("href")!, url).href, text: clean(a.textContent).slice(0, 120) }));
  return { url, heading: mainHeading(doc), links };
}
```

```ts
/**
 * The site recorder, put into a page by the service worker while a recording
 * is on (Options › Site recorder, then "Record this site" in the side panel).
 *
 * It captures each step of the platform's create-event form as the person
 * walks through it: every control, label, option and (redacted) value. It
 * captures again when the step changes, when a value is changed, and just
 * before a button or link is pressed (so the last answers on a step aren't
 * lost when the page moves on). Captures go to the service worker, which
 * keeps the recording in extension storage across page loads.
 *
 * A small badge on the page shows it's recording, with "Capture this page",
 * "This is the published page" and "Finish".
 */
import { scanPage, scanSuccess } from "../recorder/scan.ts";
import { send, type ToContent } from "../shared/messages.ts";
import { iconSvg } from "../ui/icons.ts";
import { mainHeading } from "../engine/dom.ts";

declare global {
  interface Window {
    __iventisRecorder?: boolean;
  }
}

function start() {
  const host = document.createElement("div");
  host.style.cssText = "all: initial; position: fixed; left: 16px; bottom: 16px; z-index: 2147483646;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>
    .b { font: 600 13px/1.3 Roboto, "Segoe UI", system-ui, sans-serif; display: flex; align-items: center; gap: 6px; padding: 6px; border-radius: 999px;
      background: #0C3130; color: #fff; box-shadow: 0 12px 30px -12px rgba(6,32,31,.7); }
    .dot { color: #ef4444; display: grid; place-items: center; padding-left: 6px; animation: blink 1.4s ease-in-out infinite; }
    @keyframes blink { 50% { opacity: .35; } }
    @media (prefers-reduced-motion: reduce) { .dot { animation: none; } }
    button { all: unset; cursor: pointer; padding: 6px 10px; border-radius: 999px; background: rgba(255,255,255,.1); }
    button:hover, button:focus-visible { background: rgba(255,255,255,.18); }
    .count { padding: 0 6px; color: rgba(255,255,255,.75); font-weight: 500; }
  </style>
  <div class="b" role="region" aria-label="Iventis recorder">
    <span class="dot">${iconSvg("record", 12)}</span><span>Recording</span><span class="count" aria-live="polite"></span>
    <button type="button" data-a="capture">Capture this page</button>
    <button type="button" data-a="success">This is the published page</button>
    <button type="button" data-a="finish">Finish</button>
  </div>`;
  document.documentElement.append(host);
  const count = root.querySelector(".count")!;
  const keys = new Set<string>();
  let lastKey = "";

  function capture() {
    const page = scanPage(document, window.location.href);
    keys.add(`${window.location.pathname}|${page.heading}`);
    count.textContent = `· ${keys.size} page${keys.size === 1 ? "" : "s"}`;
    send({ type: "recorder:page", page }).catch(() => {});
  }
  function markSuccess() {
    send({ type: "recorder:success-page", success: scanSuccess(document, window.location.href) }).catch(() => {});
    count.textContent = "· published page marked";
  }

  root.querySelector('[data-a="capture"]')!.addEventListener("click", capture);
  root.querySelector('[data-a="success"]')!.addEventListener("click", markSuccess);
  root.querySelector('[data-a="finish"]')!.addEventListener("click", () => {
    capture();
    send({ type: "recorder:finish" }).catch(() => {});
  });

  // A new step (address or heading changed): capture it once it settles.
  let settle: ReturnType<typeof setTimeout> | undefined;
  const observer = new MutationObserver(() => {
    clearTimeout(settle);
    settle = setTimeout(() => {
      const key = `${window.location.pathname}|${mainHeading(document)}`;
      if (key !== lastKey) {
        lastKey = key;
        capture();
      }
    }, 800);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // Values typed: captured a second after the last change, and right before
  // any button or link press (the step may be about to change).
  let typing: ReturnType<typeof setTimeout> | undefined;
  const onChange = () => {
    clearTimeout(typing);
    typing = setTimeout(capture, 1000);
  };
  const onPress = (e: Event) => {
    if (host.contains(e.target as Node)) return;
    if ((e.target as Element | null)?.closest?.("button, a, [role=button], input[type=submit]")) capture();
  };
  document.addEventListener("change", onChange, true);
  document.addEventListener("input", onChange, true);
  document.addEventListener("pointerdown", onPress, true);

  const onMessage = (message: ToContent) => {
    if (message.type === "recorder:capture") capture();
    if (message.type === "recorder:mark-success") markSuccess();
    if (message.type === "recorder:stop") {
      observer.disconnect();
      document.removeEventListener("change", onChange, true);
      document.removeEventListener("input", onChange, true);
      document.removeEventListener("pointerdown", onPress, true);
      chrome.runtime.onMessage.removeListener(onMessage);
      host.remove();
      window.__iventisRecorder = false;
    }
  };
  chrome.runtime.onMessage.addListener(onMessage);

  lastKey = `${window.location.pathname}|${mainHeading(document)}`;
  capture();
}

if (!window.__iventisRecorder) {
  window.__iventisRecorder = true;
  start();
}
```

`scanPage()` captures each visible box: kind, label, selector, options, placeholder, and a **redacted** value (`redactValue()` from the site-pack package). The recorder rescans when the step changes and again when answers change (debounced), so a box that appears only after an answer is caught.

---

## Part F: How the UI was built

### F1. Design rules

The extension must feel like Iventis, not like a separate tool:
- **Same tokens as the web app** (`frontend/tailwind.config.ts`): forest greens for structure (`--forest-900` #0c3130), **gold for the one main action** (`--gold-400` #e8b04b), brand green for success, ink greys for text, paper (#f5f1e8) for the background.
- **Same fonts:** K2D 700 for headings and the wordmark, Roboto for text. Bundled, Latin subset only (about 60 KB).
- **Same mark:** a gold disc with a dark ticket tilted -12°. It is in the top bar, the empty states, the on-page panel and the toolbar icon.
- **Buttons in one row, organised** (the owner's rule for the whole product): `.btn-row` puts buttons side by side with equal widths, never stacked by accident. At most one gold button per screen. Destructive actions ("Stop listing", "Disconnect") are red text buttons on their own line, away from the main action.
- **Plain words for organisers:** "Check these", "Iventis has no value for this", never "selector not found".
- **Accessible:** real `<button>`s, visible focus rings, `aria-live` for progress, `aria-current="step"` on the current step, and nothing that only colour explains (pills also have words).

**Plain CSS, not Tailwind:** there are three small pages. A Tailwind build inside the extension would add a step and a config for about 150 lines of CSS.

### F2. The stylesheet: `src/ui/theme.css`

```css
/*
 * The extension's look, shared by the side panel, popup and options page.
 *
 * Same design tokens as the Iventis web app (frontend/tailwind.config.ts):
 * forest greens, gold for the main action, brand green for success, ink
 * greys for text, paper for the background; K2D for headings and the
 * wordmark, Roboto for text. Fonts are bundled with the extension (Latin
 * subset only, to keep it small): extension pages can't load Google Fonts.
 *
 * Plain CSS with a few component classes (.btn, .card, .pill...), not
 * Tailwind: the extension has three small pages, and a build step for
 * Tailwind would cost more than it saves.
 */
@import "@fontsource/k2d/latin-700.css";
@import "@fontsource/roboto/latin-400.css";
@import "@fontsource/roboto/latin-500.css";
@import "@fontsource/roboto/latin-700.css";

:root {
  --forest-950: #06201f;
  --forest-900: #0c3130;
  --forest-800: #103c3b;
  --forest-700: #1e4645;
  --brand-50: #ebf8f2;
  --brand-100: #d2f0e3;
  --brand-400: #2fb683;
  --brand-500: #0e8f62;
  --brand-700: #086244;
  --gold-100: #fbf0d9;
  --gold-300: #f0c977;
  --gold-400: #e8b04b;
  --gold-700: #8a5f0d;
  --paper: #f5f1e8;
  --paper-200: #ece5d6;
  --ink-900: #12302f;
  --ink-700: #2f4a50;
  --ink-500: #5d7275;
  --ink-300: #9bacad;
  --ink-100: #e2e9e7;
  --red-50: #fdecec;
  --red-700: #a12a2a;
  --radius: 18px;
  --display: "K2D", Helvetica, Arial, sans-serif;
  --sans: "Roboto", Helvetica, Arial, sans-serif;
}

* { box-sizing: border-box; }
html, body { margin: 0; }
body { font: 14px/1.5 var(--sans); color: var(--ink-900); background: var(--paper); -webkit-font-smoothing: antialiased; }
h1, h2, h3 { font-family: var(--display); color: var(--forest-900); margin: 0; letter-spacing: -0.01em; line-height: 1.2; }
h1 { font-size: 20px; }
h2 { font-size: 17px; }
h3 { font-size: 15px; }
p { margin: 0; }
a { color: var(--brand-700); }
button { font: inherit; }
:focus-visible { outline: 3px solid color-mix(in srgb, var(--brand-500) 45%, transparent); outline-offset: 2px; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

/* ---- Top bar: dark forest band with the mark, the wordmark and the workspace ---- */
.topbar { display: flex; align-items: center; gap: 10px; padding: 12px 14px; background: var(--forest-900); color: #fff; position: sticky; top: 0; z-index: 2; }
.mark { display: grid; place-items: center; width: 30px; height: 30px; border-radius: 999px; background: var(--gold-400); color: var(--forest-950); flex: none; }
.mark svg { transform: rotate(-12deg); }
.wordmark { font: 700 20px/1 var(--display); letter-spacing: -0.02em; }
.topbar .workspace { margin-left: auto; min-width: 0; text-align: right; font-size: 12px; line-height: 1.3; color: rgba(255, 255, 255, 0.7); }
.topbar .workspace b { display: block; color: #fff; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.topbar .icon-btn { color: rgba(255, 255, 255, 0.75); }
.topbar .icon-btn:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }

/* ---- Layout ---- */
.page { padding: 14px; display: flex; flex-direction: column; gap: 12px; }
.stack { display: flex; flex-direction: column; gap: 8px; }
.row { display: flex; align-items: center; gap: 8px; }
.between { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.muted { color: var(--ink-500); }
.small { font-size: 12px; }
.eyebrow { font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--ink-500); }

/* ---- Cards ---- */
.card { background: #fff; border-radius: var(--radius); box-shadow: 0 0 0 1px rgba(12, 49, 48, 0.08); padding: 14px; display: flex; flex-direction: column; gap: 10px; }
.card.dark { background: var(--forest-900); color: #fff; box-shadow: none; }
.card.dark h1, .card.dark h2 { color: #fff; }
button.card { all: unset; box-sizing: border-box; cursor: pointer; background: #fff; border-radius: var(--radius); box-shadow: 0 0 0 1px rgba(12, 49, 48, 0.08); padding: 14px; display: flex; flex-direction: column; gap: 8px; transition: box-shadow 0.15s; }
button.card:hover { box-shadow: 0 0 0 1px rgba(12, 49, 48, 0.18), 0 12px 24px -16px rgba(12, 49, 48, 0.35); }
button.card:focus-visible { outline: 3px solid color-mix(in srgb, var(--brand-500) 45%, transparent); }
.meta { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 12px; color: var(--ink-500); }
.meta span { display: inline-flex; align-items: center; gap: 4px; }

/* ---- Buttons: one row, equal height; the main action is gold ---- */
.btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 38px; padding: 0 14px; border-radius: 12px; border: 0;
  font-weight: 600; font-size: 13px; cursor: pointer; white-space: nowrap; text-decoration: none; transition: background 0.15s; }
.btn:disabled { opacity: 0.55; cursor: not-allowed; }
.btn.primary { background: var(--gold-400); color: var(--forest-950); }
.btn.primary:hover:not(:disabled) { background: var(--gold-300); }
.btn.secondary { background: #fff; color: var(--forest-900); box-shadow: inset 0 0 0 1px var(--ink-100); }
.btn.secondary:hover:not(:disabled) { box-shadow: inset 0 0 0 1px var(--ink-300); }
.btn.ghost { background: transparent; color: var(--ink-700); }
.btn.ghost:hover:not(:disabled) { background: rgba(12, 49, 48, 0.06); }
.btn.danger { background: transparent; color: var(--red-700); }
.btn.danger:hover:not(:disabled) { background: var(--red-50); }
.btn.block { width: 100%; }
.btn.sm { height: 32px; padding: 0 10px; border-radius: 10px; font-size: 12px; }
.btn-row { display: flex; gap: 8px; flex-wrap: nowrap; }
.btn-row > .btn { flex: 1 1 0; min-width: 0; }
.icon-btn { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 10px; border: 0; background: transparent; color: var(--ink-500); cursor: pointer; flex: none; }
.icon-btn:hover { background: rgba(12, 49, 48, 0.06); color: var(--forest-900); }
.back { display: inline-flex; align-items: center; gap: 4px; border: 0; background: none; padding: 4px 6px 4px 0; color: var(--ink-500); font-weight: 500; cursor: pointer; align-self: flex-start; }
.back:hover { color: var(--forest-900); }

/* ---- Status pills and platform rows ---- */
.pill { display: inline-flex; align-items: center; gap: 5px; height: 22px; padding: 0 8px; border-radius: 999px; font-size: 11px; font-weight: 600; white-space: nowrap; }
.pill.none { background: var(--ink-100); color: var(--ink-500); }
.pill.live { background: var(--brand-100); color: var(--brand-700); }
.pill.filling { background: var(--gold-100); color: var(--gold-700); }
.pill.failed { background: var(--red-50); color: var(--red-700); }
.dot { width: 8px; height: 8px; border-radius: 999px; flex: none; }
.platform { display: flex; flex-direction: column; gap: 10px; padding: 12px 0; border-top: 1px solid var(--ink-100); }
.platform:first-of-type { border-top: 0; padding-top: 2px; }
.platform .name { font-weight: 600; color: var(--forest-900); }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }

/* ---- Notices ---- */
.notice { display: flex; gap: 10px; padding: 10px 12px; border-radius: 14px; font-size: 13px; }
.notice > .icon { margin-top: 2px; flex: none; }
.notice b { display: block; }
.notice.info { background: var(--brand-50); color: var(--forest-900); }
.notice.warn { background: var(--gold-100); color: #5f4108; }
.notice.good { background: var(--brand-100); color: var(--brand-700); }
.notice.bad { background: var(--red-50); color: var(--red-700); }

/* ---- Fill report lists ---- */
.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.list li { display: flex; gap: 8px; padding: 7px 0; border-top: 1px solid var(--ink-100); font-size: 13px; }
.list li:first-child { border-top: 0; }
.list .k { color: var(--ink-500); flex: 0 0 40%; min-width: 0; }
.list .v { flex: 1; min-width: 0; overflow-wrap: anywhere; color: var(--forest-900); }
.steps { display: flex; gap: 6px; flex-wrap: wrap; }
.step { display: inline-flex; align-items: center; gap: 4px; padding: 4px 9px; border-radius: 999px; font-size: 12px; font-weight: 500; background: var(--ink-100); color: var(--ink-700); }
.step.done { background: var(--brand-100); color: var(--brand-700); }
.step.warn { background: var(--gold-100); color: var(--gold-700); }
.step.current { box-shadow: inset 0 0 0 2px var(--forest-900); }

/* ---- Switch (options page) ---- */
.switch { position: relative; width: 40px; height: 24px; flex: none; }
.switch input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
.switch span { position: absolute; inset: 0; border-radius: 999px; background: var(--ink-300); transition: background 0.15s; pointer-events: none; }
.switch span::after { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 999px; background: #fff; transition: transform 0.15s; }
.switch input:checked + span { background: var(--brand-500); }
.switch input:checked + span::after { transform: translateX(16px); }
.switch input:focus-visible + span { outline: 3px solid color-mix(in srgb, var(--brand-500) 45%, transparent); outline-offset: 2px; }

/* ---- Small things ---- */
.spinner { width: 16px; height: 16px; border-radius: 999px; border: 2px solid var(--ink-100); border-top-color: var(--forest-900); animation: spin 0.8s linear infinite; flex: none; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation: none; } * { transition: none !important; } }
.empty { text-align: center; padding: 22px 12px; display: flex; flex-direction: column; align-items: center; gap: 10px; }
.empty .mark { width: 44px; height: 44px; }
textarea.input, input.input { width: 100%; font: inherit; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--ink-100); color: var(--forest-900); background: #fff; }
textarea.input:focus, input.input:focus { outline: none; border-color: var(--brand-500); box-shadow: 0 0 0 4px color-mix(in srgb, var(--brand-500) 15%, transparent); }
code, pre { font: 12px/1.45 ui-monospace, SFMono-Regular, Consolas, monospace; }
pre { background: var(--paper); border-radius: 10px; padding: 8px; overflow: auto; max-height: 200px; margin: 0; }
```

It is organised by component: top bar, layout helpers (`.page`, `.stack`, `.row`, `.between`), cards (`.card`, `.card.dark` for the event header), buttons (`.btn` + `primary` / `secondary` / `ghost` / `danger`, `.btn-row`), status pills, notices (`info`, `warn`, `good`, `bad`), report lists (`.list` with `.k` / `.v` columns), step chips (`.step.done`, `.step.warn`, `.step.current`), a switch, and small things (spinner, inputs, `pre`).

The fonts come in through `@import "@fontsource/..."`. esbuild copies the font files into `dist/assets/` and rewrites the URLs (the `loader` setting in Part H).

### F3. Icons: `src/ui/icons.ts`

```ts
/**
 * The extension's icons: simple line drawings on a 24×24 grid, drawn with
 * the current text colour. Kept as SVG markup so both the React screens
 * (ui/components.tsx) and the on-page panel (onpage/panel.ts, plain DOM) use
 * the same set. No icon font or remote file is loaded: an extension page
 * can't load remote code, and a whole icon font would weigh megabytes.
 */
const PATHS = {
  // The Iventis mark: a ticket (filled, not outlined)
  ticket: '<path fill="currentColor" stroke="none" d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  alert: '<path d="M12 3.5l9 16H3z"/><path d="M12 10v4.5"/><path d="M12 17.5v.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><path d="M12 7.5v.01"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4.5V11h-6.5"/>',
  close: '<path d="M6 6l12 12"/><path d="M18 6L6 18"/>',
  minus: '<path d="M5 12h14"/>',
  chevronRight: '<path d="M9 6l6 6-6 6"/>',
  chevronLeft: '<path d="M15 6l-6 6 6 6"/>',
  calendar: '<path d="M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M4 10h16"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  record: '<circle cx="12" cy="12" r="6" fill="currentColor" stroke="none"/>',
  upload: '<path d="M12 15.5V4"/><path d="M7 9l5-5 5 5"/><path d="M5 20h14"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  logout: '<path d="M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4"/><path d="M10 17l5-5-5-5"/><path d="M15 12H4"/>',
  sliders: '<path d="M4 7h9"/><path d="M17 7h3"/><circle cx="15" cy="7" r="2"/><path d="M4 17h3"/><path d="M11 17h9"/><circle cx="9" cy="17" r="2"/>',
  panel: '<path d="M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/><path d="M14 5v14"/>',
  page: '<path d="M6 3h8l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v4h4"/><path d="M8.5 12h7"/><path d="M8.5 16h5"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  copy: '<path d="M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1z"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
} as const;

export type IconName = keyof typeof PATHS;

/** The icon as SVG markup, e.g. for innerHTML in the on-page panel. Decorative (hidden from screen readers). */
export function iconSvg(name: IconName, size = 16): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${PATHS[name]}</svg>`;
}

/** The inner markup, for React's <svg>. */
export const iconPaths = (name: IconName) => PATHS[name];
```

Our own small set of 24×24 stroke icons as path data, so the same icon works in React (`<Icon>`) and in the plain-DOM on-page panel (`iconSvg()`), with no icon font to load.

### F4. Components: `src/ui/components.tsx`

```tsx
/**
 * Small building blocks shared by the side panel, popup and options page.
 * Styles live in theme.css; these components only pick the right classes.
 */
import type { ReactNode } from "react";
import { iconPaths, type IconName } from "./icons.ts";

export function Icon({ name, size = 16, label }: { name: IconName; size?: number; label?: string }) {
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      // Our own fixed icon markup (ui/icons.ts), never text from a page or the API.
      dangerouslySetInnerHTML={{ __html: iconPaths(name) }}
    />
  );
}

/** The Iventis mark: a tilted ticket on a gold disc, as in the web app's header. */
export function Mark({ size = 30 }: { size?: number }) {
  return (
    <span className="mark" style={{ width: size, height: size }}>
      <Icon name="ticket" size={Math.round(size * 0.55)} />
    </span>
  );
}

export function TopBar({ workspace, right }: { workspace?: string | null; right?: ReactNode }) {
  return (
    <header className="topbar">
      <Mark />
      <span className="wordmark">iventis</span>
      {workspace ? (
        <span className="workspace">
          Workspace
          <b>{workspace}</b>
        </span>
      ) : (
        <span style={{ marginLeft: "auto" }} />
      )}
      {right}
    </header>
  );
}

type ButtonProps = {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm";
  block?: boolean;
  busy?: boolean;
  disabled?: boolean;
  icon?: IconName;
  type?: "button" | "submit";
  title?: string;
};

export function Button({ children, onClick, variant = "secondary", size, block, busy, disabled, icon, type = "button", title }: ButtonProps) {
  return (
    <button
      type={type}
      className={["btn", variant, size, block && "block"].filter(Boolean).join(" ")}
      onClick={onClick}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      title={title}
    >
      {busy ? <span className="spinner" aria-hidden="true" /> : icon ? <Icon name={icon} size={size === "sm" ? 14 : 16} /> : null}
      {children}
    </button>
  );
}

export function Notice({ tone, icon, title, children }: { tone: "info" | "warn" | "good" | "bad"; icon?: IconName; title?: string; children?: ReactNode }) {
  const name = icon ?? (tone === "good" ? "check" : tone === "info" ? "info" : "alert");
  return (
    <div className={`notice ${tone}`} role={tone === "bad" ? "alert" : "status"}>
      <Icon name={name} />
      <div>
        {title && <b>{title}</b>}
        {children}
      </div>
    </div>
  );
}

const STATUS = {
  none: "Not listed",
  filling: "In progress",
  live: "Live",
  failed: "Not finished",
} as const;

export function StatusPill({ status, toCheck = 0 }: { status: keyof typeof STATUS; toCheck?: number }) {
  return (
    <span className={`pill ${status}`}>
      {status === "live" && <Icon name="check" size={12} />}
      {STATUS[status]}
      {status === "filling" && toCheck > 0 ? ` · ${toCheck} to check` : ""}
    </span>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <div className="row muted" role="status">
      <span className="spinner" aria-hidden="true" />
      {label}
    </div>
  );
}
```

- `TopBar`: the forest band with the mark, the wordmark, the workspace name and an action on the right (Options).
- `Button`: variants, sizes, `busy` (shows a spinner and sets `aria-busy`), an optional icon.
- `Notice`: a coloured message with an icon and an optional title.
- `StatusPill`: a listing's status in words and colour: Not listed / In progress ("In progress · 2 to check" when boxes need checking) / Live / Not finished.
- `Spinner`: with a `role="status"` label for screen readers.

### F5. Hooks: `src/ui/runtime.ts`

```ts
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
```

- `useStored(area, key, fallback)`: reads a `chrome.storage` value and **redraws when it changes**. This is how every page follows the service worker.
- `useActiveTab()`: the tab in front in this window, updated on tab switches and navigations. The side panel uses it to show the job of the tab you're looking at.
- `useAction()`: runs one action at a time with `busy` and `error`, so every button behaves the same way.
- `eventDate()`: "Thu 31 Dec · 6:30 PM" in the **event's** time zone.

### F6. The side panel

`src/sidepanel/index.html` and `src/sidepanel/main.tsx`:

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Iventis</title>
  <link rel="stylesheet" href="sidepanel.css">
</head>
<body>
  <div id="root"></div>
  <script src="sidepanel.js"></script>
</body>
</html>
```

```tsx
/** The side panel's entry point: mounts <App /> (see App.tsx). */
import { createRoot } from "react-dom/client";
import "../ui/theme.css";
import { App } from "./App.tsx";

createRoot(document.getElementById("root")!).render(<App />);
```

`src/sidepanel/App.tsx` picks one view, in order of priority:

```tsx
/**
 * The side panel: the extension's main working view. It shows, in order of
 * priority:
 *
 *   1. ConnectView   when the extension isn't connected to Iventis
 *   2. JobView       when the tab in front is a listing being filled
 *   3. RecorderView  when the tab in front is being recorded
 *   4. EventsView    otherwise: your events, then one event's platforms (EventView)
 *
 * Everything shown comes from chrome.storage (written by the service
 * worker), so the panel always matches what's happening in the tabs.
 */
import { useState } from "react";
import { send } from "../shared/messages.ts";
import { DEFAULT_SETTINGS, KEYS, type Connection, type Job, type RecordingState, type Settings } from "../shared/state.ts";
import { Icon, TopBar } from "../ui/components.tsx";
import { useActiveTab, useStored } from "../ui/runtime.ts";
import { ConnectView } from "./views/ConnectView.tsx";
import { EventsView } from "./views/EventsView.tsx";
import { EventView } from "./views/EventView.tsx";
import { JobView } from "./views/JobView.tsx";
import { RecorderView } from "./views/RecorderView.tsx";
import type { ExtensionEvent } from "../shared/api-types.ts";

export function App() {
  const connection = useStored<Connection | null>("local", KEYS.connection, null);
  const jobs = useStored<Record<string, Job>>("session", KEYS.jobs, {});
  const recording = useStored<RecordingState | null>("local", KEYS.recording, null);
  const settings = useStored<Settings>("local", KEYS.settings, DEFAULT_SETTINGS);
  const tab = useActiveTab();
  const [event, setEvent] = useState<ExtensionEvent | null>(null);
  const [showRecorder, setShowRecorder] = useState(false);

  const job = tab ? jobs[tab.id] : undefined;
  // The recorder shows while this tab is being recorded, or a finished recording waits to be uploaded.
  const recorderBusy = !!recording && (recording.tabId === tab?.id || !!recording.recording.finishedAt);

  let view;
  if (!connection) view = <ConnectView />;
  else if (job) view = <JobView job={job} developer={settings.developer} />;
  else if (settings.recorder && (recorderBusy || showRecorder)) {
    view = <RecorderView recording={recording} tab={tab} onClose={() => setShowRecorder(false)} />;
  } else if (event) view = <EventView event={event} onBack={() => setEvent(null)} canList={connection.canList} />;
  else view = <EventsView onOpen={setEvent} recorder={settings.recorder} onRecord={() => setShowRecorder(true)} />;

  return (
    <>
      <TopBar
        workspace={connection?.workspace.name}
        right={
          <button type="button" className="icon-btn" aria-label="Options" title="Options" onClick={() => chrome.runtime.openOptionsPage()}>
            <Icon name="sliders" />
          </button>
        }
      />
      <main className="page">{view}</main>
    </>
  );
}

/** Opens a page of the Iventis web app in a new tab. */
export const openApp = (path: string) => send({ type: "app:open", path });
```

**ConnectView**: shown when not connected. One gold button opens `/extension/connect`.

```tsx
/**
 * Not connected yet. One button: it opens Iventis's connect page, where the
 * organiser (already signed in to Iventis in this browser) presses "Connect
 * this browser". No password is ever typed into the extension.
 */
import { Button, Mark } from "../../ui/components.tsx";
import { openApp } from "../App.tsx";

export function ConnectView() {
  return (
    <section className="card">
      <div className="empty">
        <Mark size={44} />
        <h1>Connect to Iventis</h1>
        <p className="muted">List your events on other platforms in a few clicks. Sign in to Iventis in this browser, then connect. You won't need another password.</p>
      </div>
      <Button variant="primary" block icon="link" onClick={() => openApp("/extension/connect")}>
        Connect to Iventis
      </Button>
      <p className="small muted" style={{ textAlign: "center" }}>
        New to Iventis?{" "}
        <a href="#" onClick={(e) => { e.preventDefault(); openApp("/signup"); }}>
          Create an account
        </a>
      </p>
    </section>
  );
}
```

![Connect view](img/16-connect.png)

**EventsView**: your events as cards (date and venue in the event's time zone, each platform's status, or why it can't be listed yet). With the recorder on, a "Record a platform" link appears.

```tsx
/**
 * Your events that can be listed, soonest first (GET /extension/events via
 * the service worker), each with its listings' status per platform.
 * Pick one to see its platforms (EventView).
 */
import { useEffect, useState } from "react";
import type { SitePackSummary } from "@iventis/site-pack";
import type { ExtensionEvent } from "../../shared/api-types.ts";
import { send } from "../../shared/messages.ts";
import { Button, Icon, Mark, Notice, Spinner, StatusPill } from "../../ui/components.tsx";
import { eventDate } from "../../ui/runtime.ts";
import { openApp } from "../App.tsx";

export function EventsView({ onOpen, recorder, onRecord }: { onOpen: (e: ExtensionEvent) => void; recorder: boolean; onRecord: () => void }) {
  const [events, setEvents] = useState<ExtensionEvent[] | null>(null);
  const [sites, setSites] = useState<SitePackSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setError(null);
    Promise.all([send<ExtensionEvent[]>({ type: "events:list" }), send<SitePackSummary[]>({ type: "sites:list" })]).then(
      ([e, s]) => {
        setEvents(e);
        setSites(s);
      },
      (err: Error) => setError(err.message),
    );
  };
  useEffect(load, []);

  const nameOf = (id: string) => sites.find((s) => s.id === id)?.name ?? id;

  return (
    <>
      <div className="between">
        <h1>Your events</h1>
        <button type="button" className="icon-btn" aria-label="Refresh" title="Refresh" onClick={load}>
          <Icon name="refresh" />
        </button>
      </div>
      {error && <Notice tone="bad" title="Couldn't load your events">{error}</Notice>}
      {!events && !error && <Spinner label="Loading your events…" />}
      {events?.length === 0 && (
        <section className="card">
          <div className="empty">
            <Mark size={44} />
            <h2>No events to list yet</h2>
            <p className="muted">Create and publish an event in Iventis, then list it on other platforms from here.</p>
          </div>
          <Button variant="primary" block icon="external" onClick={() => openApp("/events/new")}>
            Create an event
          </Button>
        </section>
      )}
      {events?.map((e) => (
        <button key={e.id} type="button" className="card" onClick={() => onOpen(e)}>
          <span className="between">
            <h2 style={{ fontSize: 15 }}>{e.title}</h2>
            <Icon name="chevronRight" />
          </span>
          <span className="meta">
            <span>
              <Icon name="calendar" size={13} />
              {eventDate(e.startsAt, e.timezone)}
            </span>
            {e.venue && (
              <span>
                <Icon name="pin" size={13} />
                {e.venue}
              </span>
            )}
          </span>
          {e.notReady ? (
            <span className="small muted">{e.status === "draft" ? "Draft: publish it in Iventis to list it" : e.notReady}</span>
          ) : e.listings.length ? (
            <span className="chips">
              {e.listings.map((l) => (
                <span key={l.platform} className="row small" style={{ gap: 6 }}>
                  {nameOf(l.platform)} <StatusPill status={l.status} toCheck={l.toCheck} />
                </span>
              ))}
            </span>
          ) : (
            <span className="small muted">Not listed anywhere yet</span>
          )}
        </button>
      ))}
      {recorder && (
        <Button variant="ghost" icon="record" onClick={onRecord}>
          Record a new platform
        </Button>
      )}
    </>
  );
}
```

![Events view](img/16-events.png)

If Iventis can't be reached, the view says so plainly and keeps the connection:

![Offline](img/16-offline.png)

**EventView**: one event, then one row per platform: colour dot, name, status pill, the pack's tips, and the buttons in one row (**Open listing** when live, **List on …** or **Try again**). It reads the event again when it opens, so a listing finished a moment ago shows as Live. The site permission is requested **inside the click handler**: Chrome shows its prompt only for a user's click.

```tsx
/**
 * One event and the platforms it can be listed on (the published site
 * packs). "List on <platform>":
 *   1. asks the organiser's permission for that platform's site (Chrome shows
 *      its own prompt; only the first time)
 *   2. asks the service worker to start: it opens the platform's create-event
 *      page in a new tab, and the panel switches to that listing (JobView)
 */
import { useEffect, useState } from "react";
import type { SitePackSummary } from "@iventis/site-pack";
import { hostPermissions } from "@iventis/site-pack/hosts";
import type { ExtensionEvent } from "../../shared/api-types.ts";
import { send } from "../../shared/messages.ts";
import { Button, Icon, Notice, Spinner, StatusPill } from "../../ui/components.tsx";
import { eventDate, useAction } from "../../ui/runtime.ts";
import { openApp } from "../App.tsx";

export function EventView({ event: given, onBack, canList }: { event: ExtensionEvent; onBack: () => void; canList: boolean }) {
  const [sites, setSites] = useState<SitePackSummary[] | null>(null);
  // The list the event came from may be old (a listing finished since), so read it again.
  const [event, setEvent] = useState(given);
  const { busy, error, run } = useAction();

  useEffect(() => {
    send<SitePackSummary[]>({ type: "sites:list" }).then(setSites, () => setSites([]));
    send<ExtensionEvent[]>({ type: "events:list" }).then(
      (events) => setEvent(events.find((e) => e.id === given.id) ?? given),
      () => {},
    );
  }, [given]);

  const list = (site: SitePackSummary) =>
    run(site.id, async () => {
      // Must be asked here, straight from the click: Chrome only shows the prompt for a user action.
      const granted = await chrome.permissions.request({ origins: hostPermissions(site) });
      if (!granted) throw new Error(`Iventis needs your permission to fill ${site.name}'s form.`);
      await send({ type: "listing:start", eventId: event.id, eventTitle: event.title, platform: site.id });
    });

  return (
    <>
      <button type="button" className="back" onClick={onBack}>
        <Icon name="chevronLeft" /> Your events
      </button>
      <section className="card dark">
        <h1>{event.title}</h1>
        <span className="meta" style={{ color: "rgba(255,255,255,.75)" }}>
          <span>
            <Icon name="calendar" size={13} />
            {eventDate(event.startsAt, event.timezone)}
          </span>
          {event.venue && (
            <span>
              <Icon name="pin" size={13} />
              {event.venue}
            </span>
          )}
        </span>
      </section>

      {event.notReady && (
        <Notice tone="warn" title="Not ready to list">
          <p>{event.notReady}</p>
          <div style={{ marginTop: 8 }}>
            <Button size="sm" icon="external" onClick={() => openApp(`/events/${event.id}/edit`)}>
              Open in Iventis
            </Button>
          </div>
        </Notice>
      )}
      {!canList && <Notice tone="info">Your role can see listings but not create them. Ask an organiser or editor.</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}

      <section className="card">
        <p className="eyebrow">List on</p>
        {!sites && <Spinner label="Loading platforms…" />}
        {sites?.length === 0 && <p className="muted">No platforms are available yet.</p>}
        {sites?.map((site) => {
          const listing = event.listings.find((l) => l.platform === site.id);
          const status = listing?.status ?? "none";
          return (
            <div key={site.id} className="platform">
              <div className="between">
                <span className="row">
                  <span className="dot" style={{ background: site.color ?? "var(--ink-300)" }} />
                  <span className="name">{site.name}</span>
                </span>
                <StatusPill status={status} toCheck={listing?.toCheck} />
              </div>
              {site.tips?.map((t) => (
                <p key={t} className="small muted">
                  {t}
                </p>
              ))}
              <div className="btn-row">
                {listing?.url && (
                  <a className="btn secondary" href={listing.url} target="_blank" rel="noopener noreferrer">
                    <Icon name="external" /> Open listing
                  </a>
                )}
                {status !== "live" && (
                  <Button
                    variant="primary"
                    busy={busy === site.id}
                    disabled={!!event.notReady || !canList || (busy !== null && busy !== site.id)}
                    onClick={() => list(site)}
                  >
                    {status === "none" ? `List on ${site.name}` : "Try again"}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </section>
      <p className="small muted">Iventis fills the platform's form for you. You check it and press Publish there yourself.</p>
    </>
  );
}
```

![An event with no platforms](img/16-event-no-platforms.png)

**JobView**: the tab in front is a listing. A dark header with the steps as chips (green tick = filled, gold = something to check, outlined = current), the current step's "Check these" list with the reason in words, "What Iventis filled" folded away, then **Fill again** and **I've published it** side by side. "Stop listing" sits alone below. When published: a green notice and **Open the listing** / **Event in Iventis**. With developer details on, a "Copy this step's fingerprint" button.

```tsx
/**
 * The tab in front is a listing being filled. Shows:
 *   - the platform's steps (done, needs checking, current)
 *   - for the current step: what to check, and what was filled
 *   - Fill again / I've published it / Stop
 *   - once published: the listing's link
 * The same information is on the platform's page itself (the on-page panel);
 * this is the roomier view.
 */
import { useState } from "react";
import { CHECK_REASONS } from "@iventis/site-pack/reasons";
import { send } from "../../shared/messages.ts";
import type { Job } from "../../shared/state.ts";
import { Button, Icon, Notice } from "../../ui/components.tsx";
import { useAction } from "../../ui/runtime.ts";
import { openApp } from "../App.tsx";

export function JobView({ job, developer }: { job: Job; developer: boolean }) {
  const { busy, error, run } = useAction();
  const [askUrl, setAskUrl] = useState(false);
  const [url, setUrl] = useState("");
  const current = job.currentPage ? job.pages[job.currentPage] : undefined;
  const stepName = job.steps.find((s) => s.id === job.currentPage)?.name;

  if (job.status === "published") {
    return (
      <>
        <Notice tone="good" title={`Listed on ${job.platformName}`}>
          <p>"{job.eventTitle}" is live there, and the link is saved to the event in Iventis.</p>
        </Notice>
        <div className="btn-row">
          {job.listingUrl && (
            <a className="btn primary" href={job.listingUrl} target="_blank" rel="noopener noreferrer">
              <Icon name="external" /> Open the listing
            </a>
          )}
          <Button icon="external" onClick={() => openApp(`/events/${job.eventId}`)}>
            Event in Iventis
          </Button>
        </div>
        <Button variant="ghost" onClick={() => send({ type: "job:stop", tabId: job.tabId })}>
          Done
        </Button>
      </>
    );
  }

  return (
    <>
      <section className="card dark">
        <p className="eyebrow" style={{ color: "rgba(255,255,255,.6)" }}>
          Listing on {job.platformName}
        </p>
        <h1>{job.eventTitle}</h1>
        <div className="steps" aria-label="Steps">
          {job.steps.map((s) => {
            const r = job.pages[s.id];
            const state = !r ? "" : r.drift === "major" || r.check.length ? "warn" : "done";
            return (
              <span key={s.id} className={`step ${state} ${s.id === job.currentPage ? "current" : ""}`} aria-current={s.id === job.currentPage ? "step" : undefined}>
                {state === "done" && <Icon name="check" size={12} />}
                {s.name}
              </span>
            );
          })}
        </div>
      </section>

      {job.error && <Notice tone="bad" title="Couldn't reach Iventis">{job.error}</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}

      {!job.currentPage && (
        <Notice tone="info" title={`Go through ${job.platformName}'s form`}>
          <p>Sign in if {job.platformName} asks you to. Iventis fills each step of the create-event form as it opens.</p>
        </Notice>
      )}

      {current?.drift === "major" && (
        <Notice tone="warn" title={`${job.platformName} changed "${current.pageName}"`}>
          <p>Iventis didn't fill this step, so nothing lands in the wrong box. Please fill it yourself; we've been told.</p>
          <p className="small">{current.driftSummary}</p>
        </Notice>
      )}

      {current && current.drift !== "major" && (
        <section className="card">
          <div className="between">
            <h2>{stepName ?? current.pageName}</h2>
            <span className="small muted">
              {current.filled.length} filled{current.check.length ? ` · ${current.check.length} to check` : ""}
            </span>
          </div>
          {current.check.length > 0 && (
            <div className="stack">
              <p className="eyebrow" style={{ color: "var(--gold-700)" }}>
                Check these
              </p>
              <ul className="list">
                {current.check.map((c) => (
                  <li key={c.field}>
                    <span className="k">{c.label}</span>
                    <span className="v">
                      {CHECK_REASONS[c.reason]}
                      {c.attempted && <span className="small muted"> (event says "{c.attempted}")</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {current.drift === "minor" && <p className="small" style={{ color: "var(--gold-700)" }}>{current.driftSummary}</p>}
          {current.filled.length > 0 && (
            <details>
              <summary className="small muted" style={{ cursor: "pointer" }}>
                What Iventis filled
              </summary>
              <ul className="list">
                {current.filled.map((f) => (
                  <li key={f.field}>
                    <span className="k">{f.label}</span>
                    <span className="v">{f.value}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}

      <div className="btn-row">
        <Button icon="refresh" disabled={!job.currentPage} onClick={() => send({ type: "job:refill", tabId: job.tabId })}>
          Fill again
        </Button>
        <Button variant="primary" icon="check" onClick={() => setAskUrl(true)}>
          I've published it
        </Button>
      </div>

      {askUrl && (
        <section className="card">
          <label className="stack">
            <span className="small">Paste the listing's address on {job.platformName}</span>
            <input className="input" type="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
          </label>
          <div className="btn-row">
            <Button variant="ghost" onClick={() => setAskUrl(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              busy={busy === "published"}
              disabled={!/^https?:\/\/\S+$/.test(url)}
              onClick={() => run("published", () => send({ type: "job:published", tabId: job.tabId, url }))}
            >
              Save the link
            </Button>
          </div>
        </section>
      )}

      <p className="small muted">Check every step, then press {job.platformName}'s own Publish button. Iventis never publishes for you.</p>
      <Button variant="danger" onClick={() => run("stop", () => send({ type: "job:stop", tabId: job.tabId }))}>
        Stop listing
      </Button>

      {developer && <DeveloperDetails job={job} />}
    </>
  );
}

/** For people maintaining site packs: this step's live fingerprint, to paste into the pack's baseline. */
function DeveloperDetails({ job }: { job: Job }) {
  const [text, setText] = useState<string | null>(null);
  const read = async () => {
    const answer = await chrome.tabs.sendMessage(job.tabId, { type: "filler:fingerprint" }).catch(() => null);
    const json = JSON.stringify(answer, null, 2);
    setText(json);
    await navigator.clipboard.writeText(json).catch(() => {});
  };
  return (
    <section className="card">
      <p className="eyebrow">Developer</p>
      <p className="small muted">
        Pack {job.platform} {job.packVersion}
      </p>
      <Button size="sm" icon="copy" onClick={read}>
        Copy this step's fingerprint
      </Button>
      {text && <pre>{text}</pre>}
    </section>
  );
}
```

![Job view](img/16-job.png)

![Published](img/16-published.png)

**RecorderView**: the site recorder's steps (Part E3, guide 15 step 8).

```tsx
/**
 * The site recorder (Options › Site recorder must be on): how a new platform
 * is mapped (D-62, D-63).
 *
 *   1. open the platform's create-event page in this tab, press "Record this site"
 *   2. create a test event there as normal; each step is captured as it opens
 *      (and again as answers are typed)
 *   3. on the page shown after publishing, press "This is the published page"
 *   4. Finish, then upload to Iventis (or download the JSON)
 * A developer then runs `npm run packs:draft -- --id <id> --name <Name> rec_...`.
 */
import { useState } from "react";
import { send } from "../../shared/messages.ts";
import type { RecordingState } from "../../shared/state.ts";
import { Button, Icon, Notice } from "../../ui/components.tsx";
import { useAction, type ActiveTab } from "../../ui/runtime.ts";

export function RecorderView({ recording, tab, onClose }: { recording: RecordingState | null; tab: ActiveTab; onClose: () => void }) {
  const { busy, error, run } = useAction();
  const [notes, setNotes] = useState("");
  const rec = recording?.recording;

  const start = () =>
    run("start", async () => {
      if (!tab?.url) throw new Error("Open the platform's create-event page in this tab first.");
      const u = new URL(tab.url);
      const granted = await chrome.permissions.request({ origins: [`${u.protocol}//${u.hostname}/*`] });
      if (!granted) throw new Error("The recorder needs permission to read this site.");
      await send({ type: "recorder:start", tabId: tab.id, url: tab.url });
    });

  const download = () => {
    const blob = new Blob([JSON.stringify(rec, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `recording-${rec!.host}-${rec!.startedAt.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <>
      <div className="between">
        <h1>Record a platform</h1>
        {!recording && (
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        )}
      </div>
      {error && <Notice tone="bad">{error}</Notice>}

      {!recording && (
        <section className="card">
          <p>Open the platform's create-event page in this tab, then start. Create a test event as you normally would and publish it; each step is captured as it opens.</p>
          <p className="small muted">Passwords, card numbers and codes are never recorded. Emails and phone numbers are replaced by [email] and [phone].</p>
          <Button variant="primary" icon="record" busy={busy === "start"} onClick={start}>
            Record this site
          </Button>
        </section>
      )}

      {rec && !rec.finishedAt && recording!.tabId !== tab?.id && (
        <Notice tone="info" title={`Recording ${rec.host} in another tab`}>
          <div style={{ marginTop: 8 }}>
            <Button size="sm" onClick={() => chrome.tabs.update(recording!.tabId, { active: true })}>
              Go to that tab
            </Button>
          </div>
        </Notice>
      )}

      {rec && (
        <section className="card">
          <div className="between">
            <h2>{rec.host}</h2>
            <span className={`pill ${rec.finishedAt ? "live" : "filling"}`}>{rec.finishedAt ? "Finished" : "Recording"}</span>
          </div>
          <ul className="list">
            {rec.pages.map((p, i) => (
              <li key={`${p.url}|${p.heading}`}>
                <span className="k">Step {i + 1}</span>
                <span className="v">
                  {p.heading ?? p.title} <span className="small muted">· {p.controls.length} boxes</span>
                </span>
              </li>
            ))}
            {rec.pages.length === 0 && <li className="muted">No steps captured yet.</li>}
            <li>
              <span className="k">Published page</span>
              <span className="v">{rec.success ? (rec.success.heading ?? rec.success.url) : <span className="muted">Not marked yet</span>}</span>
            </li>
          </ul>
          {!rec.finishedAt ? (
            <>
              <div className="btn-row">
                <Button icon="page" onClick={() => send({ type: "recorder:capture" })}>
                  Capture page
                </Button>
                <Button icon="flag" onClick={() => send({ type: "recorder:mark-success" })}>
                  Published page
                </Button>
              </div>
              <Button variant="primary" onClick={() => run("finish", () => send({ type: "recorder:finish" }))}>
                Finish recording
              </Button>
            </>
          ) : (
            <>
              {recording!.uploadedId ? (
                <Notice tone="good" title="Uploaded to Iventis">
                  <p>
                    Recording <code>{recording!.uploadedId}</code>. Make a draft pack with{" "}
                    <code>npm run packs:draft -- --id &lt;id&gt; --name &lt;Name&gt; {recording!.uploadedId}</code>
                  </p>
                </Notice>
              ) : (
                <label className="stack">
                  <span className="small">Notes for whoever builds the pack (optional)</span>
                  <textarea className="input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
                </label>
              )}
              <div className="btn-row">
                <Button icon="copy" onClick={download}>
                  Download JSON
                </Button>
                {!recording!.uploadedId && (
                  <Button variant="primary" icon="upload" busy={busy === "upload"} onClick={() => run("upload", () => send({ type: "recorder:upload", notes: notes || undefined }))}>
                    Upload
                  </Button>
                )}
              </div>
              <Button variant="danger" onClick={() => send({ type: "recorder:discard" })}>
                {recording!.uploadedId ? "Close" : "Discard"}
              </Button>
            </>
          )}
        </section>
      )}
    </>
  );
}
```

### F7. The popup and the options page

The popup (toolbar button) is small on purpose: who you're connected as, what this tab is doing, and **Open the Iventis panel** (`chrome.sidePanel.open()`, which must also come straight from a click).

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Iventis</title>
  <link rel="stylesheet" href="popup.css">
</head>
<body>
  <div id="root"></div>
  <script src="popup.js"></script>
</body>
</html>
```

```tsx
/**
 * The popup (the toolbar button). Small on purpose: who you're connected as,
 * what's happening in this tab, and a button to open the side panel, where
 * the real work happens.
 */
import { createRoot } from "react-dom/client";
import "../ui/theme.css";
import { send } from "../shared/messages.ts";
import { KEYS, type Connection, type Job } from "../shared/state.ts";
import { Button, Icon, Mark, TopBar } from "../ui/components.tsx";
import { useActiveTab, useStored } from "../ui/runtime.ts";

function Popup() {
  const connection = useStored<Connection | null>("local", KEYS.connection, null);
  const jobs = useStored<Record<string, Job>>("session", KEYS.jobs, {});
  const tab = useActiveTab();
  const job = tab ? jobs[tab.id] : undefined;

  const openPanel = async () => {
    if (tab) await chrome.sidePanel.open({ windowId: tab.windowId });
    window.close();
  };

  return (
    <div style={{ width: 320 }}>
      <TopBar
        workspace={connection?.workspace.name}
        right={
          <button type="button" className="icon-btn" aria-label="Options" title="Options" onClick={() => chrome.runtime.openOptionsPage()}>
            <Icon name="sliders" />
          </button>
        }
      />
      <main className="page">
        {!connection ? (
          <section className="card">
            <div className="empty" style={{ padding: "8px 4px" }}>
              <Mark size={40} />
              <h2>Connect to Iventis</h2>
              <p className="small muted">List your events on other platforms in a few clicks.</p>
            </div>
            <Button variant="primary" block icon="link" onClick={() => send({ type: "app:open", path: "/extension/connect" }).then(() => window.close())}>
              Connect
            </Button>
          </section>
        ) : (
          <>
            {job ? (
              <section className="card">
                <p className="eyebrow">This tab</p>
                <p>
                  {job.status === "published" ? "Listed" : "Listing"} <b>{job.eventTitle}</b> on {job.platformName}
                </p>
              </section>
            ) : (
              <p className="small muted">Signed in as {connection.user.name}.</p>
            )}
            <Button variant="primary" block icon="panel" onClick={openPanel}>
              Open the Iventis panel
            </Button>
          </>
        )}
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Popup />);
```

The options page: the connection (Disconnect), the **Site recorder** switch (asks Chrome for permission to read any site, and gives it back when switched off), **Developer details**, and a plain-words note on what the extension does with your data.

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Iventis</title>
  <link rel="stylesheet" href="options.css">
</head>
<body>
  <div id="root"></div>
  <script src="options.js"></script>
</body>
</html>
```

```tsx
/**
 * The options page: the connection (and Disconnect), the site recorder switch
 * (which asks Chrome for permission to read any site, only for people who map
 * platforms), developer details, and what the extension does with your data.
 */
import { createRoot } from "react-dom/client";
import "../ui/theme.css";
import { APP_URL, VERSION } from "../config.ts";
import { send } from "../shared/messages.ts";
import { DEFAULT_SETTINGS, KEYS, type Connection, type Settings } from "../shared/state.ts";
import { Button, Notice, TopBar } from "../ui/components.tsx";
import { useAction, useStored } from "../ui/runtime.ts";

const ALL_SITES = ["https://*/*", "http://*/*"];

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <span className="switch">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </span>
  );
}

function Options() {
  const connection = useStored<Connection | null>("local", KEYS.connection, null);
  const settings = useStored<Settings>("local", KEYS.settings, DEFAULT_SETTINGS);
  const { busy, error, run } = useAction();

  const save = (change: Partial<Settings>) => chrome.storage.local.set({ [KEYS.settings]: { ...settings, ...change } });

  const setRecorder = (on: boolean) =>
    run("recorder", async () => {
      if (on) {
        // Asked from this click: Chrome shows its own prompt.
        const granted = await chrome.permissions.request({ origins: ALL_SITES });
        if (!granted) throw new Error("The recorder can't work without permission to read the sites you record.");
      } else {
        await chrome.permissions.remove({ origins: ALL_SITES }).catch(() => {});
      }
      await save({ recorder: on });
    });

  return (
    <>
      <TopBar workspace={connection?.workspace.name} />
      <main className="page" style={{ maxWidth: 640, margin: "0 auto", paddingTop: 24 }}>
        <h1>Options</h1>
        {error && <Notice tone="bad">{error}</Notice>}

        <section className="card">
          <h2>Connection</h2>
          {connection ? (
            <>
              <p>
                Connected as <b>{connection.user.name}</b> ({connection.user.email}) in <b>{connection.workspace.name}</b>.
              </p>
              <div className="btn-row" style={{ maxWidth: 360 }}>
                <Button icon="external" onClick={() => send({ type: "app:open", path: "/settings#integrations" })}>
                  Connected browsers
                </Button>
                <Button variant="danger" icon="logout" busy={busy === "disconnect"} onClick={() => run("disconnect", () => send({ type: "disconnect" }))}>
                  Disconnect
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="muted">Not connected.</p>
              <div style={{ maxWidth: 200 }}>
                <Button variant="primary" block icon="link" onClick={() => send({ type: "app:open", path: "/extension/connect" })}>
                  Connect to Iventis
                </Button>
              </div>
            </>
          )}
        </section>

        <section className="card">
          <div className="between">
            <div>
              <h2>Site recorder</h2>
              <p className="small muted">For people adding new platforms to Iventis. Records a platform's create-event form so it can be mapped.</p>
            </div>
            <Switch label="Site recorder" checked={settings.recorder} onChange={setRecorder} />
          </div>
          {settings.recorder && <Notice tone="info">Chrome now lets Iventis read the sites you choose to record. Turn this off when you're done.</Notice>}
        </section>

        <section className="card">
          <div className="between">
            <div>
              <h2>Developer details</h2>
              <p className="small muted">Show pack versions and step fingerprints in the panel, for people maintaining platform maps.</p>
            </div>
            <Switch label="Developer details" checked={settings.developer} onChange={(v) => save({ developer: v })} />
          </div>
        </section>

        <section className="card">
          <h2>Your data</h2>
          <ul className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
            <li>The extension only works on a platform's site after you allow it, and only while you're listing an event there.</li>
            <li>It never sees or stores your platform passwords, and never presses Publish for you.</li>
            <li>It sends Iventis the listing's address and what it filled, so your event shows where it's listed.</li>
          </ul>
        </section>

        <p className="small muted">
          Iventis extension {VERSION} · {APP_URL}
        </p>
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<Options />);
```

### F8. The panel on the platform's page

```ts
/**
 * The panel Iventis shows on the platform's own page while filling: what was
 * filled on this step, what the organiser should check, and the buttons
 * "Fill again" and "Stop". Bottom-right, collapsible to a small pill.
 *
 * Built with plain DOM (no React) to keep the script put into every platform
 * page small, inside a CLOSED shadow root: the platform's CSS can't reach in
 * and ours can't leak out. All text goes in with textContent, never as HTML,
 * so nothing from the event or the platform can inject markup.
 *
 * It also outlines the boxes it touched on the page itself: green = filled,
 * amber dashes = check this one (see markFields).
 */
import type { FillReport } from "@iventis/site-pack";
import { CHECK_REASONS } from "@iventis/site-pack/reasons";
import { iconSvg, type IconName } from "../ui/icons.ts";
import { PANEL_CSS } from "./panel-css.ts";

export type PanelState =
  | { status: "waiting" }
  | { status: "filling"; pageName: string }
  | { status: "filled"; report: FillReport }
  | { status: "blocked"; report: FillReport }
  | { status: "published"; url: string | null; saved: boolean };

export type PanelOptions = {
  platformName: string;
  eventTitle: string;
  onRefill: () => void;
  onStop: () => void;
  /** Scrolls to and focuses a box from the "check" list. */
  onFocusField: (field: string) => void;
};

type Child = Node | string | null | false | undefined;

/** Tiny element builder: h("button", { class: "x", onclick }, "Text"). */
function h(tag: string, attrs: Record<string, string | ((e: Event) => void) | boolean | undefined> = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === "function") el.addEventListener(k.replace(/^on/, ""), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

/** An icon (our own fixed SVG markup, never text from a page). */
function icon(name: IconName, size = 16): HTMLElement {
  const span = h("span", { class: "icon" });
  span.innerHTML = iconSvg(name, size);
  return span;
}

export function createPanel(options: PanelOptions) {
  const host = document.createElement("div");
  host.id = "iventis-panel-host";
  // The host itself must never be affected by the page's CSS.
  host.style.cssText = "all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483646;";
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = PANEL_CSS;
  const container = h("div", { class: "wrap" });
  root.append(style, container);
  document.documentElement.append(host);

  let collapsed = false;
  let state: PanelState = { status: "waiting" };

  const brand = () =>
    h("div", { class: "brand" }, h("span", { class: "mark" }, icon("ticket", 14)), h("span", { class: "word" }, "iventis"), h("span", { class: "chip" }, options.platformName));

  function body(): HTMLElement {
    switch (state.status) {
      case "waiting":
        return h("div", { class: "body" },
          h("p", { class: "lead" }, `Listing "${options.eventTitle}".`),
          h("p", { class: "muted" }, `Go through ${options.platformName}'s create-event form. Iventis fills each step as it opens.`),
        );
      case "filling":
        return h("div", { class: "body" }, h("p", { class: "lead row" }, h("span", { class: "spinner" }), `Filling ${state.pageName}…`));
      case "blocked":
        return h("div", { class: "body" },
          h("div", { class: "notice warn" }, icon("alert"), h("div", {},
            h("b", {}, `${options.platformName} changed this step`),
            h("p", {}, `So Iventis didn't fill "${state.report.pageName}": answers could land in the wrong boxes. Please fill it yourself. We've been told and will update the map.`),
            h("p", { class: "small" }, state.report.driftSummary),
          )),
          actions(),
        );
      case "filled": {
        const r = state.report;
        return h("div", { class: "body" },
          h("p", { class: "lead" }, h("span", { class: "ok" }, icon("check")), `${r.pageName}: ${r.filled.length} box${r.filled.length === 1 ? "" : "es"} filled`),
          r.check.length
            ? h("div", { class: "check" },
                h("p", { class: "label" }, `${r.check.length} to check`),
                h("ul", {}, ...r.check.map((c) =>
                  h("li", {},
                    h("button", { class: "linkish", type: "button", onclick: () => options.onFocusField(c.field) }, c.label),
                    h("span", { class: "why" }, CHECK_REASONS[c.reason]),
                  ),
                )),
              )
            : h("p", { class: "muted" }, "Nothing on this step needs you."),
          r.drift === "minor" ? h("p", { class: "small warnText" }, r.driftSummary) : null,
          actions(),
          h("p", { class: "foot" }, `Check the form, then press ${options.platformName}'s own Publish button. Iventis never publishes for you.`),
        );
      }
      case "published":
        return h("div", { class: "body" },
          h("div", { class: "notice good" }, icon("check"), h("div", {},
            h("b", {}, `Listed on ${options.platformName}`),
            h("p", {}, state.saved ? "The link is saved to your event in Iventis." : "Saving the link to Iventis…"),
          )),
          state.url ? h("a", { class: "btn primary", href: state.url, target: "_blank", rel: "noopener" }, "Open the listing", icon("external", 14)) : null,
        );
    }
  }

  function actions(): HTMLElement {
    return h("div", { class: "actions" },
      h("button", { class: "btn", type: "button", onclick: options.onRefill }, icon("refresh", 14), "Fill again"),
      h("button", { class: "btn ghost", type: "button", onclick: options.onStop }, "Stop"),
    );
  }

  function pillText(): string {
    if (state.status === "filled") return state.report.check.length ? `${state.report.check.length} to check` : "Step filled";
    if (state.status === "blocked") return "Fill this step yourself";
    if (state.status === "published") return "Listed";
    if (state.status === "filling") return "Filling…";
    return "Ready";
  }

  function render() {
    container.replaceChildren(
      collapsed
        ? h("button", { class: "pill", type: "button", onclick: () => { collapsed = false; render(); }, "aria-label": "Show the Iventis panel" },
            h("span", { class: "mark" }, icon("ticket", 12)), `iventis · ${pillText()}`)
        : h("section", { class: "card", role: "region", "aria-label": "Iventis" },
            h("header", {}, brand(),
              h("button", { class: "iconBtn", type: "button", "aria-label": "Minimise", onclick: () => { collapsed = true; render(); } }, icon("minus"))),
            body(),
          ),
    );
  }

  render();
  return {
    update(next: PanelState) {
      state = next;
      render();
    },
    remove() {
      host.remove();
    },
  };
}

const MARK = "data-iventis-fill";

/** Outlines the boxes on the page: filled (green) and to check (amber). Removes old marks first. */
export function markFields(report: FillReport, find: (field: string) => Element | null) {
  unmarkFields();
  if (!document.getElementById("iventis-marks")) {
    const style = document.createElement("style");
    style.id = "iventis-marks";
    style.textContent = `[${MARK}="ok"]{outline:2px solid #2FB683 !important;outline-offset:2px !important}[${MARK}="check"]{outline:2px dashed #E8B04B !important;outline-offset:2px !important}`;
    document.head.append(style);
  }
  for (const f of report.filled) find(f.field)?.setAttribute(MARK, "ok");
  for (const c of report.check) find(c.field)?.setAttribute(MARK, "check");
}

export function unmarkFields() {
  for (const el of Array.from(document.querySelectorAll(`[${MARK}]`))) el.removeAttribute(MARK);
}

export function removeMarkStyle() {
  unmarkFields();
  document.getElementById("iventis-marks")?.remove();
}
```

```ts
/**
 * Styles of the on-page panel, inside its shadow root (so they only apply to
 * the panel). Iventis's colours: forest green card, gold mark and main
 * button, brand green for "done", amber for "check this".
 * System fonts here: the panel lives on the platform's page, where the
 * extension's bundled fonts aren't loaded.
 */
export const PANEL_CSS = `
:host { all: initial; }
* { box-sizing: border-box; }
.wrap { font: 14px/1.45 Roboto, "Segoe UI", system-ui, -apple-system, Helvetica, Arial, sans-serif; color: #fff; }
.card { width: 320px; max-height: min(70vh, 560px); overflow: auto; background: #0C3130; border-radius: 18px;
  box-shadow: 0 24px 50px -20px rgba(6,32,31,.65), 0 0 0 1px rgba(255,255,255,.06); }
header { display: flex; align-items: center; justify-content: space-between; padding: 12px 12px 10px 14px;
  border-bottom: 1px solid rgba(255,255,255,.08); position: sticky; top: 0; background: #0C3130; }
.brand { display: flex; align-items: center; gap: 8px; min-width: 0; }
.mark { display: grid; place-items: center; width: 24px; height: 24px; border-radius: 999px; background: #E8B04B; color: #06201F; flex: none; }
.mark svg { transform: rotate(-12deg); }
.word { font: 700 17px/1 "K2D", Roboto, system-ui, sans-serif; letter-spacing: -.01em; }
.chip { font-size: 11px; font-weight: 600; padding: 3px 8px; border-radius: 999px; background: rgba(255,255,255,.1); color: rgba(255,255,255,.85);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 150px; }
.iconBtn { all: unset; cursor: pointer; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; color: rgba(255,255,255,.7); }
.iconBtn:hover, .iconBtn:focus-visible { background: rgba(255,255,255,.1); color: #fff; }
.body { padding: 12px 14px 14px; display: flex; flex-direction: column; gap: 10px; }
p { margin: 0; }
.lead { font-weight: 600; display: flex; align-items: center; gap: 8px; }
.row { display: flex; align-items: center; gap: 8px; }
.muted { color: rgba(255,255,255,.7); }
.small { font-size: 12px; color: rgba(255,255,255,.7); }
.warnText { color: #F0C977; }
.ok { display: grid; place-items: center; width: 22px; height: 22px; border-radius: 999px; background: #2FB683; color: #06201F; flex: none; }
.icon { display: inline-grid; place-items: center; flex: none; }
.check { background: rgba(232,176,75,.1); border: 1px solid rgba(232,176,75,.35); border-radius: 12px; padding: 10px 12px; }
.check .label { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: #F0C977; margin-bottom: 6px; }
.check ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.check li { display: flex; flex-direction: column; }
.linkish { all: unset; cursor: pointer; font-weight: 600; color: #fff; text-decoration: underline; text-decoration-color: rgba(255,255,255,.35); text-underline-offset: 2px; }
.linkish:hover, .linkish:focus-visible { text-decoration-color: #E8B04B; }
.why { font-size: 12px; color: rgba(255,255,255,.7); }
.notice { display: flex; gap: 10px; padding: 10px 12px; border-radius: 12px; }
.notice b { display: block; margin-bottom: 2px; }
.notice p { font-size: 13px; color: rgba(255,255,255,.85); }
.notice.warn { background: rgba(232,176,75,.12); border: 1px solid rgba(232,176,75,.4); color: #F0C977; }
.notice.good { background: rgba(47,182,131,.14); border: 1px solid rgba(47,182,131,.45); color: #6FE0B4; }
.notice .icon { margin-top: 2px; }
.actions { display: flex; gap: 8px; }
.btn { all: unset; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 36px; padding: 0 14px;
  border-radius: 10px; font-weight: 600; font-size: 13px; background: rgba(255,255,255,.1); color: #fff; }
.btn:hover, .btn:focus-visible { background: rgba(255,255,255,.16); }
.btn.primary { background: #E8B04B; color: #06201F; }
.btn.primary:hover, .btn.primary:focus-visible { background: #F0C977; }
.btn.ghost { background: transparent; color: rgba(255,255,255,.75); }
.btn.ghost:hover, .btn.ghost:focus-visible { background: rgba(255,255,255,.08); color: #fff; }
.foot { font-size: 12px; color: rgba(255,255,255,.6); border-top: 1px solid rgba(255,255,255,.08); padding-top: 10px; }
.pill { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 8px; padding: 8px 14px 8px 8px; border-radius: 999px;
  background: #0C3130; color: #fff; font-weight: 600; font-size: 13px; box-shadow: 0 12px 30px -12px rgba(6,32,31,.7); }
.pill .mark { width: 22px; height: 22px; }
.spinner { width: 16px; height: 16px; border-radius: 999px; border: 2px solid rgba(255,255,255,.25); border-top-color: #E8B04B; animation: spin .8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
`;
```

![On-page panel](img/16-onpage-panel.png)

How it is built, and why:
- **Plain DOM, no React:** this script goes into every platform page, so it stays small (`h()` is a ten-line element builder).
- **A closed shadow root** on a host element at the end of `<body>`: the platform's CSS can't restyle it, ours can't leak into the platform, and the platform's scripts can't read it.
- **Text only through `textContent`**, never `innerHTML` with data: event titles and platform labels can't inject markup.
- **Bottom-right, collapsible** to a small pill with the mark, so it never covers the platform's own buttons for long.
- Its own copy of the colours (shadow DOM doesn't inherit the page's CSS variables) and the system font stack, so no font files load on the platform's site.
- **Field outlines** (`markFields`) are the one thing outside the shadow root: a `<style>` with `outline` rules on `[data-iventis-mark]`. Outlines don't change layout, so the platform's page doesn't move. They are removed on Stop.

---

## Part G: The practice platform

A pretend event platform, so the extension can be built and tested without an account anywhere and without depending on someone else's site.

```js
/**
 * The practice platform: a pretend event platform on http://127.0.0.1:4600,
 * used to try the extension end to end without a real platform account, and
 * in the demo ("Practice platform" site pack, backend/site-packs/practice.json).
 *
 * It behaves like the real ones do, on purpose:
 *   - a create-event form in 4 steps that change WITHOUT a page load (like React apps)
 *   - values kept in the page's own state, updated only by input/change events
 *     (a value set without those events is lost when the step changes)
 *   - a scripted dropdown (start time), a rich-text editor (description),
 *     and an address box that only appears for in-person events
 *   - a "published" page at /events/<number> with a link to the public listing
 *
 * Run: npm run practice-site --workspace extension
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = join(dirname(fileURLToPath(import.meta.url)), "practice-site");
const port = Number(process.env.PRACTICE_PORT ?? 4600);
const published = new Map(); // id -> event, kept in memory while the server runs

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  const send = (status, type, body) => {
    res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
    res.end(body);
  };
  if (req.method === "POST" && url.pathname === "/api/publish") {
    let body = "";
    for await (const chunk of req) body += chunk;
    const id = String(100000 + published.size + 1);
    published.set(id, JSON.parse(body || "{}"));
    return send(200, "application/json", JSON.stringify({ id }));
  }
  if (url.pathname === "/app.js") return send(200, "text/javascript", await readFile(join(here, "app.js")));
  if (url.pathname.startsWith("/e/")) {
    const ev = published.get(url.pathname.slice(3));
    if (!ev) return send(404, "text/html", "<h1>Not found</h1>");
    const rows = Object.entries(ev).map(([k, v]) => `<tr><th>${k}</th><td>${String(v).replace(/</g, "&lt;")}</td></tr>`).join("");
    return send(200, "text/html", `<!doctype html><title>${ev.title}</title><h1>${ev.title}</h1><table>${rows}</table>`);
  }
  // Everything else is the app (it reads the address itself).
  return send(200, "text/html", await readFile(join(here, "index.html")));
}).listen(port, "127.0.0.1", () => console.log(`Practice platform on http://127.0.0.1:${port}/create`));
```

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Practice Events</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body { font: 15px/1.5 system-ui, sans-serif; margin: 0; background: #f4f4f6; color: #1d1d27; }
  header { background: #3b1f8e; color: #fff; padding: 14px 24px; font-weight: 700; }
  main { max-width: 640px; margin: 24px auto; background: #fff; border-radius: 12px; padding: 24px 28px; box-shadow: 0 2px 10px #0001; }
  .field { margin: 14px 0; display: flex; flex-direction: column; gap: 4px; }
  .field > label, .field > span.label { font-weight: 600; font-size: 13px; }
  input[type=text], input[type=number], textarea, select { font: inherit; padding: 8px 10px; border: 1px solid #c9c9d6; border-radius: 8px; }
  .editor { min-height: 90px; border: 1px solid #c9c9d6; border-radius: 8px; padding: 8px 10px; }
  .editor p { margin: 0 0 8px; }
  .pv-select { position: relative; }
  .pv-select__control { border: 1px solid #c9c9d6; border-radius: 8px; padding: 8px 10px; cursor: pointer; display: flex; justify-content: space-between; }
  .pv-select__control input { border: 0; outline: 0; font: inherit; width: 100%; }
  .pv-select__menu { position: absolute; z-index: 5; left: 0; right: 0; background: #fff; border: 1px solid #c9c9d6; border-radius: 8px; max-height: 180px; overflow: auto; }
  .pv-select__option { padding: 6px 10px; cursor: pointer; }
  .pv-select__option:hover { background: #efeafd; }
  .steps { color: #6b6b80; font-size: 13px; }
  .row { display: flex; gap: 12px; }
  .row > .field { flex: 1; }
  button.primary { background: #3b1f8e; color: #fff; border: 0; border-radius: 8px; padding: 10px 18px; font-weight: 700; cursor: pointer; }
  .actions { display: flex; justify-content: space-between; margin-top: 20px; }
  .radios { display: flex; gap: 16px; }
</style>
</head>
<body>
<header>Practice Events <span style="font-weight:400;opacity:.7">· a pretend platform for trying Iventis</span></header>
<main id="app"></main>
<script src="/app.js"></script>
</body>
</html>
```

```js
// The practice platform's page script. Plain JavaScript on purpose: it is a
// stand-in for a real platform, not part of Iventis. See ../practice-site.mjs.
(() => {
  const app = document.getElementById("app");
  // The form's own state. Like a React app, only input/change events update it,
  // and every step is drawn again from it.
  const state = {
    title: "", summary: "", category: "", tags: "", format: "",
    startDate: "", startTime: "", endDate: "", endTime: "", venue: "", address: "", city: "",
    description: [], website: "",
    ticketName: "", price: "", quantity: "", free: false,
  };
  const STEPS = [
    { path: "/create/basics", heading: "Basic info" },
    { path: "/create/when", heading: "Date and location" },
    { path: "/create/details", heading: "Details" },
    { path: "/create/tickets", heading: "Tickets" },
  ];
  // Ids change on every load, like generated ids on real platforms, so a pack can't rely on them.
  const uid = () => `f-${Math.random().toString(36).slice(2, 8)}`;
  const TIMES = [];
  for (let h = 0; h < 24; h++) for (const m of ["00", "30"]) TIMES.push(`${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? "AM" : "PM"}`);

  function textField(key, label, extra = "") {
    const id = uid();
    return `<div class="field"><label for="${id}">${label}</label><input type="text" id="${id}" data-key="${key}" value="${esc(state[key])}" ${extra}></div>`;
  }
  const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

  function stepHtml(i) {
    if (i === 0) {
      const cat = uid();
      const sum = uid();
      return `
        ${textField("title", "Event title *", 'maxlength="75"')}
        <div class="field"><label for="${sum}">Summary</label><textarea id="${sum}" data-key="summary" maxlength="140" rows="2">${esc(state.summary)}</textarea></div>
        <div class="field"><label for="${cat}">Category</label>
          <select id="${cat}" data-key="category">
            <option value="">Choose one</option>
            ${["Business", "Music", "Technology", "Food & Drink", "Community", "Other"].map((c, n) => `<option value="c${n + 1}" ${state.category === `c${n + 1}` ? "selected" : ""}>${c}</option>`).join("")}
          </select></div>
        <div class="field"><input type="text" aria-label="Tags" placeholder="Add tags, separated by commas" data-key="tags" value="${esc(state.tags)}"></div>
        <div class="field"><span class="label">Where will it happen?</span>
          <div class="radios" role="radiogroup" aria-label="Where will it happen?">
            <label><input type="radio" name="format" value="venue" ${state.format === "venue" ? "checked" : ""}> At a venue</label>
            <label><input type="radio" name="format" value="online" ${state.format === "online" ? "checked" : ""}> Online</label>
          </div></div>`;
    }
    if (i === 1) {
      const endTime = uid();
      return `
        <div class="row">${textField("startDate", "Start date", 'placeholder="MM/DD/YYYY"')}
          <div class="field"><span class="label" id="st-label">Start time</span>
            <div class="pv-select" data-key="startTime">
              <div class="pv-select__control"><input role="combobox" aria-labelledby="st-label" readonly value="${esc(state.startTime)}" placeholder="Select…"><span>▾</span></div>
            </div></div></div>
        <div class="row">${textField("endDate", "End date", 'placeholder="MM/DD/YYYY"')}
          <div class="field"><label for="${endTime}">End time</label>
            <select id="${endTime}" data-key="endTime"><option value="">Select…</option>${TIMES.map((t) => `<option ${state.endTime === t ? "selected" : ""}>${t}</option>`).join("")}</select></div></div>
        ${state.format === "online" ? "" : textField("venue", "Venue name")}
        <div class="field" id="address-field" style="${state.format === "venue" ? "" : "display:none"}">${textField("address", "Address")}</div>
        ${textField("city", "City")}`;
    }
    if (i === 2) {
      return `
        <div class="field"><span class="label" id="desc-label">Description</span>
          <div class="editor" contenteditable="true" role="textbox" aria-multiline="true" aria-labelledby="desc-label">${state.description.map((p) => `<p>${esc(p)}</p>`).join("") || "<p><br></p>"}</div></div>
        ${textField("website", "Website or registration link")}`;
    }
    const price = uid();
    const qty = uid();
    const free = uid();
    return `
      ${textField("ticketName", "Ticket name")}
      <div class="row"><div class="field"><label for="${price}">Price (₦)</label><input type="number" id="${price}" data-key="price" value="${esc(state.price)}"></div>
      <div class="field"><label for="${qty}">Quantity</label><input type="number" id="${qty}" data-key="quantity" value="${esc(state.quantity)}"></div></div>
      <div class="field"><label><input type="checkbox" id="${free}" data-key="free" ${state.free ? "checked" : ""}> Free ticket</label></div>`;
  }

  function render() {
    const path = location.pathname;
    const done = /^\/events\/(\d+)$/.exec(path);
    if (done) {
      app.innerHTML = `<h1>Your event is live!</h1><p>People can now find and book it.</p><p><a id="view" href="/e/${done[1]}">View your event</a></p>`;
      return;
    }
    let i = STEPS.findIndex((s) => s.path === path);
    if (i < 0) {
      history.replaceState(null, "", STEPS[0].path);
      i = 0;
    }
    app.innerHTML = `
      <p class="steps">Step ${i + 1} of ${STEPS.length}</p>
      <h1>${STEPS[i].heading}</h1>
      <form id="form" novalidate>${stepHtml(i)}
        <div class="actions">
          ${i > 0 ? '<button type="button" id="back">Back</button>' : "<span></span>"}
          <button class="primary" type="submit">${i === STEPS.length - 1 ? "Publish" : "Save and continue"}</button>
        </div></form>`;
    wire(i);
  }

  function go(path) {
    history.pushState(null, "", path);
    render();
  }

  function wire(i) {
    const form = document.getElementById("form");
    form.addEventListener("input", onChange);
    form.addEventListener("change", onChange);
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (i < STEPS.length - 1) return go(STEPS[i + 1].path);
      const res = await fetch("/api/publish", { method: "POST", body: JSON.stringify({ ...state, description: state.description.join("\n\n") }) });
      const { id } = await res.json();
      go(`/events/${id}`);
    });
    document.getElementById("back")?.addEventListener("click", () => go(STEPS[i - 1].path));

    // The scripted dropdown: opens on mousedown, options picked with the mouse.
    for (const box of form.querySelectorAll(".pv-select")) {
      const control = box.querySelector(".pv-select__control");
      control.addEventListener("mousedown", (e) => {
        e.preventDefault();
        if (box.querySelector(".pv-select__menu")) return closeMenu(box);
        const menu = document.createElement("div");
        menu.className = "pv-select__menu";
        menu.id = uid();
        menu.setAttribute("role", "listbox");
        menu.innerHTML = TIMES.map((t) => `<div class="pv-select__option" role="option">${t}</div>`).join("");
        box.appendChild(menu);
        box.querySelector("input").setAttribute("aria-controls", menu.id);
        box.querySelector("input").setAttribute("aria-expanded", "true");
        menu.addEventListener("mousedown", (ev) => {
          const opt = ev.target.closest(".pv-select__option");
          if (!opt) return;
          ev.preventDefault();
          state[box.dataset.key] = opt.textContent;
          box.querySelector("input").value = opt.textContent;
          closeMenu(box);
        });
      });
    }

    // The rich-text editor keeps paragraphs in state. Typing is read back on
    // "input"; scripted text arrives as beforeinput events, which a browser
    // doesn't apply by itself, so the editor applies them (as ProseMirror does).
    const editor = form.querySelector(".editor");
    if (editor) {
      editor.addEventListener("beforeinput", (e) => {
        if (e.isTrusted) return;
        e.preventDefault();
        if (e.inputType === "insertParagraph") state.description.push("");
        if (e.inputType === "insertText") {
          if (!state.description.length) state.description.push("");
          state.description[state.description.length - 1] += e.data ?? "";
        }
        editor.innerHTML = state.description.map((p) => `<p>${esc(p)}</p>`).join("");
      });
      editor.addEventListener("input", (e) => {
        if (!e.isTrusted) return;
        state.description = [...editor.querySelectorAll("p")].map((p) => p.textContent).filter(Boolean);
      });
    }
  }

  function closeMenu(box) {
    box.querySelector(".pv-select__menu")?.remove();
    box.querySelector("input").removeAttribute("aria-controls");
    box.querySelector("input").setAttribute("aria-expanded", "false");
  }

  function onChange(e) {
    const el = e.target;
    if (el.name === "format") {
      state.format = el.value;
      // The address box appears only for venue events, like a real platform's follow-up question.
      const field = document.getElementById("address-field");
      if (field) field.style.display = state.format === "venue" ? "" : "none";
      return;
    }
    const key = el.dataset?.key;
    if (!key) return;
    state[key] = el.type === "checkbox" ? el.checked : el.value;
  }

  window.addEventListener("popstate", render);
  render();
})();
```

It behaves like real platforms do, on purpose:
- a **single-page app**: four steps (`/create/basics`, `/when`, `/details`, `/tickets`) change without page loads;
- **state changes only through events**, like React: setting `.value` alone does nothing;
- box ids are **random on every load** (`f-xxxx`), so packs must find boxes by label;
- a **custom dropdown** (Start time) that opens on `mousedown`, and a **rich-text editor** that only listens to `beforeinput`;
- the **address box appears** only after choosing "At a venue";
- **Publish** goes to `/events/<id>` "Your event is live!" with a link to `/e/<id>`.

Run it:

```
npm run practice-site --workspace extension
```

It listens on `http://127.0.0.1:4600` (127.0.0.1, not localhost, so it is a different site from the web app, like a real platform).

---

## Part H: Building and loading

### H1. `extension/scripts/build.mjs`

```js
/**
 * Builds the extension into extension/dist, ready for "Load unpacked" in
 * chrome://extensions (or zipping for the Chrome Web Store).
 *
 *   npm run build --workspace extension                 one build (minified)
 *   npm run watch --workspace extension                 rebuild on every change (not minified)
 *   IVENTIS_APP_URL=https://app.iventis.com npm run build --workspace extension
 *
 * What it makes:
 *   background.js            the service worker (an ES module)
 *   connect.js, filler.js, recorder.js   content scripts (each one self-contained file)
 *   sidepanel.*, popup.*, options.*      the three pages (html + js + css)
 *   assets/                  fonts used by the pages
 *   icons/icon-*.png         toolbar icons, drawn here from the Iventis mark
 *   manifest.json            written here, for the app address being built for
 */
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "dist");
const watch = process.argv.includes("--watch");
const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
const appUrl = (process.env.IVENTIS_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const app = new URL(appUrl);

await rm(dist, { recursive: true, force: true });
await mkdir(join(dist, "icons"), { recursive: true });

const common = {
  bundle: true,
  target: "chrome116",
  minify: !watch,
  sourcemap: watch ? "inline" : false,
  jsx: "automatic",
  define: {
    __APP_URL__: JSON.stringify(appUrl),
    __VERSION__: JSON.stringify(pkg.version),
    "process.env.NODE_ENV": JSON.stringify(watch ? "development" : "production"),
  },
  loader: { ".woff2": "file", ".woff": "file" },
  assetNames: "assets/[name]-[hash]",
  logLevel: "info",
  legalComments: "none",
};

const builds = [
  // The service worker is an ES module ("type": "module" in the manifest).
  { ...common, entryPoints: { background: "src/background/service-worker.ts" }, format: "esm", outdir: dist },
  // Content scripts and pages: one plain script each (content scripts can't be modules).
  {
    ...common,
    entryPoints: {
      connect: "src/content/connect.ts",
      filler: "src/content/filler.ts",
      recorder: "src/content/recorder.ts",
      sidepanel: "src/sidepanel/main.tsx",
      popup: "src/popup/main.tsx",
      options: "src/options/main.tsx",
    },
    format: "iife",
    outdir: dist,
  },
].map((b) => ({ ...b, absWorkingDir: root }));

// The pages' HTML files are copied as they are.
for (const page of ["sidepanel", "popup", "options"]) {
  await copyFile(join(root, "src", page, "index.html"), join(dist, `${page}.html`));
}

// Match patterns can't carry a port, so the app's host is matched on every port.
// The connect script and the service worker check the exact origin themselves.
const appPattern = `${app.protocol}//${app.hostname}/*`;
const manifest = {
  manifest_version: 3,
  name: "Iventis",
  short_name: "Iventis",
  version: pkg.version,
  description: "List your Iventis events on other event platforms in a few clicks. You check and publish every listing yourself.",
  minimum_chrome_version: "116",
  permissions: ["storage", "scripting", "sidePanel"],
  // Development builds (app on localhost) may also use the practice platform on
  // 127.0.0.1 without asking, so it can be tested end to end.
  host_permissions: app.hostname === "localhost" ? [appPattern, "http://127.0.0.1/*"] : [appPattern],
  // Each platform's site is asked for when it's first used (chrome.permissions.request).
  optional_host_permissions: ["https://*/*", "http://*/*"],
  background: { service_worker: "background.js", type: "module" },
  action: { default_title: "Iventis", default_popup: "popup.html", default_icon: icons() },
  side_panel: { default_path: "sidepanel.html" },
  options_ui: { page: "options.html", open_in_tab: true },
  content_scripts: [{ matches: [appPattern], js: ["connect.js"], run_at: "document_idle" }],
  icons: icons(),
};
function icons() {
  return Object.fromEntries([16, 32, 48, 128].map((s) => [String(s), `icons/icon-${s}.png`]));
}
await writeFile(join(dist, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

// The toolbar icon: the Iventis mark (gold disc, dark ticket tilted -12°).
const markSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <circle cx="64" cy="64" r="62" fill="#E8B04B"/>
  <g transform="rotate(-12 64 64) translate(24 24) scale(3.33)">
    <path fill="#06201F" d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/>
  </g>
</svg>`;
const { default: sharp } = await import("sharp");
for (const size of [16, 32, 48, 128]) {
  await sharp(Buffer.from(markSvg)).resize(size, size).png().toFile(join(dist, "icons", `icon-${size}.png`));
}

if (watch) {
  for (const b of builds) await (await esbuild.context(b)).watch();
  console.log(`Watching. Built for ${appUrl}. Load ${dist} in chrome://extensions (Developer mode › Load unpacked).`);
} else {
  await Promise.all(builds.map((b) => esbuild.build(b)));
  console.log(`\nBuilt Iventis extension ${pkg.version} for ${appUrl} in ${dist}`);
}
```

What it does:
1. Two esbuild builds: the service worker as an **ES module** (MV3 allows `"type": "module"`), and the content scripts and pages as **IIFE** files (content scripts can't be modules).
2. `define` replaces `__APP_URL__`, `__VERSION__` and `process.env.NODE_ENV` (React's production mode).
3. Font files are copied to `assets/` with a hash in the name.
4. Writes `manifest.json` for the app address: the web app's host is a permanent permission (without the port: match patterns can't have one), platforms are `optional_host_permissions`, and a **development build** (app on `localhost`) also gets `http://127.0.0.1/*` so the practice platform works without a prompt.
5. Draws the toolbar icons (16, 32, 48, 128 px) from the mark's SVG with sharp.

Build:

```
npm run extension:build
```

Expected output ends with `Built Iventis extension 0.1.0 for http://localhost:3000 in …\extension\dist`, and the sizes are roughly: `background.js` 8 KB, `filler.js` 30 KB, `sidepanel.js` 240 KB, `popup.js` and `options.js` 225 KB each (React).

> If `filler.js` or `background.js` is around 450 KB, something imports the site-pack package root (which pulls in zod). Import the single file instead: `@iventis/site-pack/hosts`, `/path`, `/reasons`, `/redact`, `/transforms`, `/drift`. Type-only imports (`import type …`) are fine anywhere.

For a real deployment, build with the real address:

```
IVENTIS_APP_URL=https://app.iventis.com npm run extension:build
```

### H2. Load it in Chrome

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. **Load unpacked** → choose `extension/dist`.
4. Pin the Iventis icon from the puzzle-piece menu.

After each rebuild press the **reload** arrow on the extension's card (or use `npm run extension:watch`, which rebuilds on save; you still reload the card).

---

## Part I: The web app's side

### I1. Components: `frontend/src/components/app/extension.tsx`

```tsx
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
type Found = { state: "looking" } | { state: "missing" } | ({ state: "found" } & Hello);

const message = (err: unknown) => (err instanceof ApiError ? err.message : "Something went wrong. Please try again.");

function postToExtension(data: Record<string, unknown>) {
  window.postMessage({ source: FROM_APP, ...data }, window.location.origin);
}

/** Listens for the extension's messages on this page; the handler gets only real ones. */
function useExtensionMessages(handler: (data: Record<string, unknown>) => void) {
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
function browserLabel(): string {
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
```

- `ConnectExtension` pings the extension every 400 ms, six times. No answer means "The extension isn't in this browser yet" with what to do. When it answers, it shows its version and who it will act as, and **Connect this browser** makes the token and hands it over (see the handshake in E1). If the extension is connected to another workspace, it says so first.
- `BrowserSettings` lists connected browsers (made from the browser's user agent: "Chrome on Windows") with **Disconnect**.

### I2. The page: `frontend/src/app/(app)/extension/connect/page.tsx`

```tsx
import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { pageContext } from "@iventis/backend/api";
import { getCurrent } from "@iventis/backend/services/workspaces";
import { ConnectExtension } from "@/components/app/extension";

export const metadata: Metadata = {
  title: { absolute: "Connect the extension · Iventis" },
};

/**
 * /extension/connect: the extension's "Connect" button opens this page.
 * Logged out, it sends you to log in and brings you back here.
 */
export default function ConnectExtensionPage() {
  return (
    <main className="px-4 py-8 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-[860px]">
        <Suspense fallback={<div aria-hidden="true" className="h-[420px] animate-pulse rounded-[28px] bg-white ring-1 ring-forest-900/10" />}>
          <Connect />
        </Suspense>
      </div>
    </main>
  );
}

async function Connect() {
  const result = await pageContext(await headers());
  if ("redirect" in result) redirect(result.redirect === "login" ? "/login?next=%2Fextension%2Fconnect" : "/onboarding");
  const workspace = await getCurrent(result.ctx);
  return <ConnectExtension workspace={workspace.name} user={result.ctx.user.name} />;
}
```

Logged out, it sends you to `/login?next=/extension/connect` and back here after login.

### I3. Settings

In `frontend/src/app/(app)/settings/page.tsx`:
- a nav link `#extension` "Browser extension" (icon `fa-puzzle-piece`) before "Data & privacy";
- a `<Suspense>` section before Data & privacy that renders `<LiveBrowsers />`;
- the loader:

```tsx
async function LiveBrowsers() {
  const ctx = await requireWorkspace();
  return <BrowserSettings initial={await listBrowsers(ctx)} />;
}
```

with the imports `listBrowsers` from `@iventis/backend/services/extension` and `BrowserSettings` from `@/components/app/extension`.

![Settings card](img/16-settings-card.png)

---

## Part J: Tests and the full check

### J1. Engine tests

```ts
/**
 * The filling engine against forms built in jsdom that behave like real
 * platforms: state updated only by events, a scripted dropdown, a rich-text
 * editor that listens to beforeinput, and a box that appears after an answer.
 * The pack is the practice platform's real pack (backend/site-packs/practice.json).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { sitePackSchema, type ListingSource, type SitePack } from "@iventis/site-pack";
import { beforeEach, describe, expect, it } from "vitest";
import { detectPage, readSuccess } from "../src/engine/detect.ts";
import { controls, findControl, kindOf, labelOf, looksGenerated, selectorFor } from "../src/engine/dom.ts";
import { fillPage } from "../src/engine/fill.ts";
import { takeFingerprint } from "../src/engine/fingerprint.ts";
import { scanPage, scanSuccess } from "../src/recorder/scan.ts";

const pack: SitePack = sitePackSchema.parse(
  JSON.parse(readFileSync(resolve(import.meta.dirname, "../../backend/site-packs/practice.json"), "utf8")),
);

const source: ListingSource = {
  platform: "practice",
  event: {
    id: "evt_1",
    title: "Lagos Product Summit",
    summary: "Builders and product people, one evening.",
    description: "First paragraph.\n\nSecond paragraph.",
    descriptionHtml: "<p>First paragraph.</p><p>Second paragraph.</p>",
    category: "meetup",
    format: "in_person",
    tags: ["product", "ai"],
    timezone: "Africa/Lagos",
    startDate: "2030-06-01",
    startTime: "20:00",
    endDate: "2030-06-01",
    endTime: "23:30",
    startsAt: "2030-06-01T19:00:00.000Z",
    endsAt: "2030-06-01T22:30:00.000Z",
    venueName: "The Hall",
    address: "12 Admiralty Way",
    city: "Lagos",
    online: false,
    coverUrl: null,
    pageUrl: "http://localhost:3000/e/lagos/summit?src=practice",
    currency: "NGN",
    isFree: false,
    capacity: 50,
  },
  organiser: { name: "Amara", workspace: "Lagos Founders" },
  tickets: [
    { name: "Early bird", price: 4500, priceMinor: 450_000, free: false, currency: "NGN", capacity: 50, salesStartDate: null, salesStartTime: null, salesEndDate: null, salesEndTime: null },
  ],
  agenda: [],
  speakers: [],
};

/** The page's own state, like a React app's: only events change it. */
let state: Record<string, unknown>;
let events: number;

const TIMES = ["7:30 PM", "8:00 PM", "8:30 PM", "11:30 PM"];

function render(step: string) {
  document.body.innerHTML = "";
  history.replaceState(null, "", `/create/${step}`);
  const html: Record<string, string> = {
    basics: `<h1>Basic info</h1><form>
      <label for="a1">Event title *</label><input id="a1" type="text" data-key="title" maxlength="75">
      <label for="a2">Summary</label><textarea id="a2" data-key="summary"></textarea>
      <label for="a3">Category</label><select id="a3" data-key="category"><option value="">Choose</option><option value="c1">Business</option><option value="c5">Community</option><option value="c6">Other</option></select>
      <input type="text" aria-label="Tags" data-key="tags">
      <div role="radiogroup" aria-label="Where will it happen?">
        <label><input type="radio" name="format" value="venue"> At a venue</label>
        <label><input type="radio" name="format" value="online"> Online</label>
      </div></form>`,
    when: `<h1>Date and location</h1><form>
      <label for="b1">Start date</label><input id="b1" type="text" data-key="startDate">
      <span id="st">Start time</span>
      <div class="pv-select"><div class="pv-select__control"><input role="combobox" aria-labelledby="st" readonly></div></div>
      <label for="b2">End date</label><input id="b2" type="text" data-key="endDate">
      <label for="b3">End time</label><select id="b3" data-key="endTime"><option value="">Select</option>${TIMES.map((t) => `<option>${t}</option>`).join("")}</select>
      <label for="b4">Venue name</label><input id="b4" type="text" data-key="venue">
      <div id="addr" style="display:none"><label for="b5">Address</label><input id="b5" type="text" data-key="address"></div>
      <label for="b6">City</label><input id="b6" type="text" data-key="city"></form>`,
    details: `<h1>Details</h1><form><span id="dl">Description</span><div class="editor" contenteditable="true" role="textbox" aria-labelledby="dl"></div>
      <label for="c1">Website or registration link</label><input id="c1" type="text" data-key="website"></form>`,
    tickets: `<h1>Tickets</h1><form>
      <label for="d1">Ticket name</label><input id="d1" type="text" data-key="ticketName">
      <label for="d2">Price (₦)</label><input id="d2" type="number" data-key="price">
      <label for="d3">Quantity</label><input id="d3" type="number" data-key="quantity">
      <label><input type="checkbox" data-key="free"> Free ticket</label></form>`,
  };
  document.body.innerHTML = html[step]!;
  const form = document.querySelector("form")!;
  const onChange = (e: Event) => {
    events += 1;
    const el = e.target as HTMLInputElement;
    if (el.name === "format") {
      state.format = el.value;
      // The address appears only for venue events (in a moment, like a real app re-rendering).
      setTimeout(() => {
        const addr = document.getElementById("addr");
        if (addr) addr.style.display = state.format === "venue" ? "" : "none";
      }, 50);
      return;
    }
    if (el.dataset.key) state[el.dataset.key] = el.type === "checkbox" ? el.checked : el.value;
  };
  form.addEventListener("input", onChange);
  form.addEventListener("change", onChange);
  // Address visible already when the format was chosen on the earlier step.
  if (state.format === "venue") document.getElementById("addr")?.style.removeProperty("display");

  const box = document.querySelector(".pv-select");
  box?.querySelector(".pv-select__control")!.addEventListener("mousedown", () => {
    if (box.querySelector('[role="listbox"]')) return box.querySelector('[role="listbox"]')!.remove();
    const menu = document.createElement("div");
    menu.setAttribute("role", "listbox");
    menu.id = "menu-1";
    menu.innerHTML = TIMES.map((t) => `<div role="option">${t}</div>`).join("");
    box.appendChild(menu);
    box.querySelector("input")!.setAttribute("aria-controls", "menu-1");
    menu.addEventListener("mousedown", (ev) => {
      const opt = (ev.target as Element).closest('[role="option"]');
      if (!opt) return;
      state.startTime = opt.textContent;
      (box.querySelector("input") as HTMLInputElement).value = opt.textContent!;
      menu.remove();
    });
  });

  const editor = document.querySelector<HTMLElement>(".editor");
  editor?.addEventListener("beforeinput", (e) => {
    const ev = e as InputEvent;
    e.preventDefault();
    const paras = (state.description as string[] | undefined) ?? [];
    if (ev.inputType === "deleteContentBackward") paras.length = 0;
    if (ev.inputType === "insertParagraph") paras.push("");
    if (ev.inputType === "insertText") {
      if (!paras.length) paras.push("");
      paras[paras.length - 1] += ev.data ?? "";
    }
    state.description = paras;
    editor.innerHTML = paras.map((p) => `<p>${p}</p>`).join("");
  });
}

const url = () => new URL(location.href);
const page = (id: string) => pack.pages.find((p) => p.id === id)!;

beforeEach(() => {
  state = {};
  events = 0;
});

describe("reading the page", () => {
  it("finds labels the ways platforms write them", () => {
    render("basics");
    const title = findControl(document, { label: "^Event title" })!;
    expect(labelOf(title)).toBe("Event title *");
    expect(labelOf(findControl(document, { label: "^Tags$" })!)).toBe("Tags");
    const radio = findControl(document, { name: "format" })!;
    expect(labelOf(radio)).toBe("Where will it happen?");
    expect(kindOf(title)).toBe("text");
    expect(controls(document)).toHaveLength(6);
  });

  it("recognises steps and the published page", () => {
    render("when");
    expect(detectPage(document, url(), pack)?.id).toBe("when");
    document.body.innerHTML = '<h1>Your event is live!</h1><a id="view" href="/e/100004">View</a>';
    history.replaceState(null, "", "/events/100004");
    expect(detectPage(document, url(), pack)).toBeNull();
    expect(readSuccess(document, url(), pack)).toEqual({ url: "http://127.0.0.1:4600/e/100004", externalId: "100004" });
  });

  it("avoids ids that change every load", () => {
    expect(looksGenerated("f-k3j9x2")).toBe(true);
    expect(looksGenerated(":r1:")).toBe(true);
    expect(looksGenerated("event-title")).toBe(false);
    document.body.innerHTML = '<input id="f-k3j9x2" name="title"><input id="eventTitle">';
    expect(selectorFor(document.querySelector("[name=title]")!)).toBe('input[name="title"]');
    expect(selectorFor(document.getElementById("eventTitle")!)).toBe("#eventTitle");
  });
});

describe("filling", () => {
  it("fills every step so the page's own state has the values", async () => {
    render("basics");
    const basics = await fillPage(document, pack, page("basics"), source);
    expect(basics.check).toEqual([]);
    expect(state).toMatchObject({ title: "Lagos Product Summit", summary: "Builders and product people, one evening.", category: "c5", tags: "product, ai", format: "venue" });

    render("when");
    const when = await fillPage(document, pack, page("when"), source);
    expect(when.check).toEqual([]);
    expect(state).toMatchObject({ startDate: "06/01/2030", startTime: "8:00 PM", endDate: "06/01/2030", endTime: "11:30 PM", venue: "The Hall", address: "12 Admiralty Way", city: "Lagos" });

    render("details");
    const details = await fillPage(document, pack, page("details"), source);
    expect(details.check).toEqual([]);
    expect(state.description).toEqual(["First paragraph.", "Second paragraph."]);
    expect(state.website).toBe("http://localhost:3000/e/lagos/summit?src=practice");

    render("tickets");
    const tickets = await fillPage(document, pack, page("tickets"), source);
    expect(tickets.filled.map((f) => [f.field, f.value])).toEqual([
      ["ticket-name", "Early bird"],
      ["price", "4500"],
      ["quantity", "50"],
      ["free", "No"],
    ]);
    expect(state).toMatchObject({ ticketName: "Early bird", price: "4500", quantity: "50" });
  });

  it("waits for a box that appears after an answer, and reports it when it never does", async () => {
    state.format = "online"; // address hidden; this event says in person though
    render("when");
    const online = { ...source, event: { ...source.event, format: "online" } };
    const skipped = await fillPage(document, pack, page("when"), online);
    expect(skipped.skipped.map((s) => [s.field, s.reason])).toEqual([["venue", "condition"], ["address", "condition"]]);

    state.format = "online";
    render("when");
    const stuck = await fillPage(document, pack, page("when"), source);
    expect(stuck.check).toEqual([{ field: "address", label: "Address", reason: "not-visible", attempted: "12 Admiralty Way" }]);
  });

  it("changes nothing the second time", async () => {
    render("basics");
    await fillPage(document, pack, page("basics"), source);
    const after = events;
    const again = await fillPage(document, pack, page("basics"), source);
    expect(events).toBe(after);
    expect(again.filled).toHaveLength(5);
  });

  it("names the reason for every box it can't fill", async () => {
    render("basics");
    document.querySelector('[aria-label="Tags"]')!.remove();
    const odd = {
      ...source,
      event: { ...source.event, summary: "", category: "rave", format: "boat" },
    };
    const custom: SitePack = {
      ...pack,
      fields: pack.fields.map((f) => (f.field === "category" ? { ...f, transform: [{ name: "map" as const, table: { meetup: "Community" } }] } : f)),
    };
    const report = await fillPage(document, custom, page("basics"), odd);
    expect(report.check.map((c) => [c.field, c.reason, c.attempted])).toEqual([
      ["summary", "no-value", undefined],
      ["category", "unmapped-value", "rave"],
      ["tags", "not-found", "product, ai"],
      ["format", "unmapped-value", "boat"],
    ]);
    expect(report.filled.map((f) => f.field)).toEqual(["title"]);
  });
});

describe("drift", () => {
  it("fills when the step matches its baseline", async () => {
    render("basics");
    const recorded: SitePack = { ...pack, baseline: { basics: takeFingerprint(document, pack, "basics", source) } };
    expect((await fillPage(document, recorded, page("basics"), source)).drift).toBe("none");
  });

  it("a box found by its label that is relabelled just goes missing: nothing lands in the wrong box", async () => {
    render("basics");
    const recorded: SitePack = { ...pack, baseline: { basics: takeFingerprint(document, pack, "basics", source) } };
    render("basics");
    document.querySelector('label[for="a1"]')!.textContent = "Organiser name";
    const report = await fillPage(document, recorded, page("basics"), source);
    expect(report.drift).toBe("minor");
    expect(report.check).toEqual([{ field: "title", label: "Event title", reason: "not-found", attempted: "Lagos Product Summit" }]);
    expect(state.title).toBeUndefined();
  });

  it("a box found by selector whose label changed blocks the whole step", async () => {
    const bySelector: SitePack = {
      ...pack,
      fields: pack.fields.map((f) => (f.field === "title" ? { ...f, find: { selector: "#a1" } } : f)),
    };
    render("basics");
    const recorded: SitePack = { ...bySelector, baseline: { basics: takeFingerprint(document, bySelector, "basics", source) } };
    render("basics");
    document.querySelector('label[for="a1"]')!.textContent = "Organiser name";
    const blocked = await fillPage(document, recorded, page("basics"), source);
    expect(blocked).toMatchObject({ drift: "major", driftSummary: 'The box that was "Event title *" is now "Organiser name".', filled: [] });
    expect(state).toEqual({});
  });
});

describe("recording", () => {
  it("records controls once per radio group, with labels and redacted values", () => {
    render("basics");
    (document.getElementById("a1") as HTMLInputElement).value = "My Summit";
    const tags = document.querySelector('[aria-label="Tags"]') as HTMLInputElement;
    tags.value = "amara@example.com";
    (document.querySelector('input[value="online"]') as HTMLInputElement).checked = true;
    const scanned = scanPage(document, "http://127.0.0.1:4600/create/basics");
    expect(scanned.heading).toBe("Basic info");
    expect(scanned.controlCount).toBe(6);
    expect(scanned.controls.map((c) => [c.label, c.kind, c.value])).toEqual([
      ["Event title *", "text", "My Summit"],
      ["Summary", "textarea", null],
      ["Category", "select", null],
      ["Tags", "text", "[email]"],
      ["Where will it happen?", "radio", "Online"],
    ]);
    expect(scanned.controls[0]).toMatchObject({ required: true, maxLength: 75, selector: "#a1" });
    expect(scanned.controls[2]!.options).toHaveLength(4);
    expect(scanned.controls[4]!.options).toEqual([
      { value: "venue", text: "At a venue" },
      { value: "online", text: "Online" },
    ]);
  });

  it("records the published page's links", () => {
    document.body.innerHTML = '<h1>Your event is live!</h1><a href="/e/7">View your event</a>';
    expect(scanSuccess(document, "http://127.0.0.1:4600/events/7")).toEqual({
      url: "http://127.0.0.1:4600/events/7",
      heading: "Your event is live!",
      links: [{ href: "http://127.0.0.1:4600/e/7", text: "View your event" }],
    });
  });
});
```

They build forms in jsdom that behave like the practice platform (state through events only, a scripted dropdown, a `beforeinput` editor, a box that appears later) and fill them with the **real** practice pack.

```
npm test --workspace extension
```

Expected: `Tests  12 passed (12)`.

### J2. In a real browser, start to finish

Do this after every change to the engine or the service worker.

1. Terminal 1: `npm run build && npm run start` (the web app on port 3000). Make sure `.env` has `SITE_PACKS_INTERNAL=true`.
2. Terminal 2: `npm run practice-site --workspace extension`.
3. `npm run extension:build`, then load or reload it (H2).
4. Open `http://localhost:3000/extension/connect`. Log in as `amara@demo.iventis.test` / `iventis-demo-2026`. You land back on the page: "Iventis extension 0.1.0 found". Press **Connect this browser** → "This browser is connected to Lagos Founders Meetup".
5. Open the side panel (toolbar icon → **Open the Iventis panel**). Your events appear.
6. Open **Design Meetup #14** → **List on Practice platform**. A tab opens on the practice platform and step 1 fills: 5 boxes green. The on-page panel says "Basic info: 5 boxes filled".
7. Press **Save and continue** through the steps. On "Date and location" the panel lists **Address: Iventis has no value for this** (the demo event has no street address): that is right, and the step chip turns gold.
8. Press **Publish** on the practice page. The side panel shows "Listed on Practice platform"; **Open the listing** goes to `http://127.0.0.1:4600/e/<id>`.
9. In the database, `listings` has the row with `status = live`, the URL and `external_id`, and `listing_activity` has started → filled ×4 → published.
10. Back in the side panel's events list, the event shows "Practice platform · Live".
11. Settings › Browser extension shows "Chrome on Windows". Press **Disconnect**. Open the side panel: it shows **Connect to Iventis** again (the token was refused and the extension cleared itself).

Also try an **online** event (UX Workshop): the venue and address boxes are skipped (`condition`), nothing is flagged.

### J3. Filling the pack's baseline (developer fingerprints)

1. Options → turn on **Developer details**.
2. List any event on the platform. On each step, in the side panel press **Copy this step's fingerprint** (it is also copied to the clipboard).
3. Paste each one into the pack's `baseline` under the step's id, bump `version`, run `npm run packs:sync`.
4. List again: every step's report now says "This step looks the same as when it was recorded."

---

## What can go wrong

| You see | Why | Fix |
|---|---|---|
| "The extension isn't in this browser yet" with the extension installed | the page is in an Incognito or guest window (extensions are off there), or the extension was reloaded after the page opened | use a normal window; reload the page |
| The practice tab opens but nothing fills | an old build that opens the platform before saving the job | rebuild; check `startListing` opens `about:blank` first |
| "No platforms are available yet" | packs not synced, or `next start` hides internal packs | `npm run packs:sync`; `SITE_PACKS_INTERNAL=true`, rebuild, restart |
| "Allow Iventis to work on … first" | the site permission was refused | press List again and choose Allow |
| A box shows "Iventis tried, but the page didn't keep it" | the platform reformats or validates that box | add a `transform` producing the exact format it wants |
| "… changed this step" and nothing filled | major drift: the platform changed its form | review the step's rules and baseline (guide 15, step 8) |
| `filler.js` is 480 KB | the package root is imported in extension code | import the single file (H1) |
| The side panel shows the event, not the job | you opened `sidepanel.html` in a tab while testing: the "active tab" is the panel itself | use the real side panel |
