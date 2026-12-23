/**
 * One step of the nightly checks, run inside the platform's page by the
 * checker (scripts/check-packs.ts), which injects this code with Chrome's
 * DevTools protocol. It is the extension's own engine, so the check sees the
 * form exactly as an organiser's browser would:
 *
 *   1. wait for the step to be recognised (detectPage), as the side panel does
 *   2. wait for the page to settle (platforms draw their forms in pieces)
 *   3. fill it from the sample event with fillPage, which first compares the
 *      step with the pack's baseline and checks each folded-away box as it
 *      opens it. No picture is given: the picture box is found, then reported
 *      "file-unavailable", so nothing is uploaded.
 *
 * Nothing is ever saved: fillPage never presses a platform's save, continue or
 * publish button, and the checker closes the tab without leaving it.
 */
import type { FillReport, ListingSource, PageVisit, SitePack } from "@iventis/site-pack";
import { detectPage } from "../engine/detect.ts";
import { controls, mainHeading, waitFor } from "../engine/dom.ts";
import { fillPage } from "../engine/fill.ts";

export type PageCheckResult = { visit: PageVisit; report: FillReport | null };

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Waits until the number of controls on the page stops changing for `quietMs` (at most `maxMs`). */
export async function settle(doc: Document, quietMs = 1500, maxMs = 10_000): Promise<void> {
  const until = Date.now() + maxMs;
  let count = controls(doc).length;
  let still = Date.now();
  while (Date.now() < until) {
    await pause(250);
    const now = controls(doc).length;
    if (now !== count) {
      count = now;
      still = Date.now();
    } else if (Date.now() - still >= quietMs) {
      return;
    }
  }
}

export async function checkPage(
  doc: Document,
  pack: SitePack,
  pageId: string,
  source: ListingSource,
  options: { waitMs?: number; quietMs?: number } = {},
): Promise<PageCheckResult> {
  const here = () => detectPage(doc, new URL(doc.location.href), pack);
  const page = await waitFor(() => {
    const found = here();
    return found?.id === pageId ? found : null;
  }, options.waitMs ?? 20_000);
  const visit = (): PageVisit => ({ detected: page?.id ?? here()?.id ?? null, url: doc.location.href, heading: mainHeading(doc) });
  if (!page) return { visit: visit(), report: null };
  await settle(doc, options.quietMs);
  const report = await fillPage(doc, pack, page, source, undefined, async () => null);
  return { visit: visit(), report };
}
