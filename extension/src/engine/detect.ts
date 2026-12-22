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
