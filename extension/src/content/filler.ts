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
