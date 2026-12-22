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
import type { AttendeeRecord, FillReport, RecordedPage, Recording } from "@iventis/site-pack";
import type { Job, JobData, ReadJob, ReadSummary } from "./state.ts";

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
  // From the reader on a platform's attendee page (content/reader.ts)
  | { type: "reader:ready" }
  | { type: "reader:result"; attendees: AttendeeRecord[]; skipped: number; method: "export" | "table"; pages: number }
  | { type: "reader:failed"; message: string }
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
