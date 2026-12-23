/**
 * Put into a platform's attendee page by the service worker when guests are
 * to be read back (two-way listing, D-72): after "Bring in guests" in the
 * panel, or when the organiser opens a live listing's attendee page. It:
 *
 *   1. asks the service worker what to read (the pack's attendees rule)
 *   2. waits for the attendee list to appear (platforms draw it by script);
 *      a sign-in page never matches, so it says to sign in instead
 *   3. reads the people: the CSV export, else the table page by page
 *      (engine/read.ts), and checks them (toAttendees, @iventis/site-pack)
 *   4. hands them to the service worker, which sends them to Iventis, and
 *      shows what was brought in on a small card on the page
 *
 * It only reads. It never presses anything but the list's own "Next page",
 * and, for platforms whose export is a button (Eventbrite), the export
 * buttons; the file the browser then downloads is caught by the service
 * worker (background/downloads.ts), read, and removed from Downloads.
 */
import { toAttendees } from "@iventis/site-pack/attendees";
import { pageMatches } from "../engine/detect.ts";
import { waitFor } from "../engine/dom.ts";
import { readAttendees, type CatchFile } from "../engine/read.ts";
import { createToast } from "../onpage/toast.ts";
import { send, type ReaderContext, type ReaderSaved } from "../shared/messages.ts";
import { summaryLines } from "../shared/read-summary.ts";

declare global {
  interface Window {
    __iventisReader?: boolean;
  }
}

/** Presses the export buttons (trigger) while the service worker watches for the download from the platform or its file hosts. */
const catchFile: CatchFile = async (trigger, waitMs, fileHosts) => {
  await send({ type: "reader:expect-download", hosts: [location.hostname, ...fileHosts], waitMs });
  try {
    await trigger();
  } catch (err) {
    await send({ type: "reader:cancel-download" }).catch(() => {});
    throw err;
  }
  return send<string>({ type: "reader:take-download" });
};

async function start() {
  const ctx = await send<ReaderContext | null>({ type: "reader:ready" }).catch(() => null);
  if (!ctx) {
    window.__iventisReader = false;
    return;
  }
  const { job } = ctx;
  const toast = createToast({
    platformName: job.platformName,
    eventTitle: job.eventTitle,
    onOpenGuests: () => send({ type: "app:open", path: `/events/${job.eventId}#guests` }).catch(() => {}),
  });

  const fail = (message: string) => {
    toast.set({ status: "failed", message });
    send({ type: "reader:failed", message }).catch(() => {});
  };

  const ready = await waitFor(() => (pageMatches(document, new URL(location.href), job.rule.page) ? true : null), job.rule.waitMs ?? 10_000);
  if (!ready) {
    return fail(`This isn't ${job.platformName}'s attendee list for the event. If ${job.platformName} asked you to sign in, sign in and press "Bring in guests" again.`);
  }

  try {
    const outcome = await readAttendees(document, new URL(location.href), job.rule, (page) => toast.set({ status: "reading", page }), catchFile);
    const { attendees, skipped } = toAttendees(outcome.raws, job.rule);
    toast.set({ status: "saving", people: attendees.length });
    const saved = await send<ReaderSaved>({
      type: "reader:result",
      attendees,
      skipped: skipped.length,
      method: outcome.method,
      pages: outcome.pages,
    });
    toast.set({ status: "done", lines: summaryLines(saved, job.platformName), good: true }, job.via === "auto" ? 12_000 : undefined);
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
}

// The service worker may put the reader in twice (two page loads close together); run once.
if (!window.__iventisReader) {
  window.__iventisReader = true;
  start().catch((err) => console.warn("[iventis] reader:", err));
}
