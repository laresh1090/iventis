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
import type { AttendeeRecord, FillReport, OwnList, RecordedPage, Recording } from "@iventis/site-pack";
import type { OwnSource } from "./api-types.ts";
import type { Job, JobData, OwnRead, ReadJob, ReadSummary } from "./state.ts";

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
  // Reading guests back (two-way, D-72)
  | { type: "guests:read"; eventId: string; eventTitle: string; platform: string }
  | { type: "guests:dismiss"; key: string }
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
  /** A file to upload (the event's cover): the service worker downloads it from Iventis, as only it may. */
  | { type: "filler:file"; url: string }
  // From the reader on a platform's attendee page (content/reader.ts)
  /** From the web app's "Open the extension" button (content/connect.ts): open the side panel, on this event. */
  | { type: "panel:open"; eventId: string | null }
  /** From the web app's "Sync everything now" (content/connect.ts): bring in guests from every live listing. */
  | { type: "reads:all" }
  | { type: "reader:ready" }
  /** Before pressing an export button that downloads a file: watch for it (hosts: where it may come from). */
  | { type: "reader:expect-download"; hosts: string[]; waitMs: number }
  /** After pressing it: the file's text, once it came. */
  | { type: "reader:take-download" }
  | { type: "reader:cancel-download" }
  | { type: "reader:result"; attendees: AttendeeRecord[]; skipped: number; method: "export" | "table"; pages: number }
  | { type: "reader:failed"; message: string }
  // The organiser's own website or form (D-73)
  /** Teach Iventis a list: in this tab, or open `url` in a new one first. From the panel or the popup. */
  | { type: "own:pick"; tabId?: number; url?: string; eventId: string | null; eventTitle: string | null }
  | { type: "own:list"; eventId: string }
  /** "Bring in again": read a page taught before, in a background tab. */
  | { type: "own:read"; sourceId: string; eventId: string }
  | { type: "own:dismiss"; sourceId: string }
  // From the own-list script on the organiser's page (content/own.ts)
  | { type: "own:ready" }
  /** A Google Sheet's CSV, fetched by the service worker with the organiser's Google sign-in. */
  | { type: "own:sheet"; csvUrl: string }
  /** The organiser confirmed the columns: save the page and bring the people in. */
  | { type: "own:save"; eventId: string; eventTitle: string; name: string; url: string; reader: OwnList; attendees: AttendeeRecord[]; skipped: number }
  | { type: "own:result"; attendees: AttendeeRecord[]; skipped: number; pages: number }
  | { type: "own:failed"; message: string }
  | { type: "own:done" }
  // From the recorder on a platform's page (content/recorder.ts)
  | { type: "recorder:page"; page: RecordedPage }
  | { type: "recorder:success-page"; success: NonNullable<Recording["success"]> };

/** A downloaded file, as it crosses from the service worker to a page (messages carry JSON only). */
export type FileData = { name: string; type: string; base64: string };

export type ToContent =
  | { type: "filler:refill" }
  | { type: "filler:stop" }
  | { type: "filler:job"; job: Job }
  /** Developer details: the current step's fingerprint (to paste into a pack's baseline). */
  | { type: "filler:fingerprint" }
  | { type: "recorder:capture" }
  | { type: "recorder:mark-success" }
  | { type: "recorder:stop" };

/** What the own-list script gets back from "own:ready": teach a list, read one, or nothing to do here. */
export type OwnContext =
  | { mode: "pick"; eventId: string | null; eventTitle: string | null; events: Array<{ id: string; title: string }>; appUrl: string }
  | { mode: "read"; read: OwnRead; appUrl: string }
  | null;
/** What "own:save" gives back. */
export type OwnSaved = { source: OwnSource; summary: ReadSummary };

/** What the reader gets back from "reader:ready": its read, or null (nothing to read in this tab). */
export type ReaderContext = { job: ReadJob };
/** What the reader gets back from "reader:result". */
export type ReaderSaved = ReadSummary;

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
