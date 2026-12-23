/**
 * The script the checker injects into each platform page (bundled by
 * scripts/check-packs.ts with esbuild, never part of the extension itself).
 * It only adds one function to the page; the checker calls it.
 */
import type { ListingSource, SitePack } from "@iventis/site-pack";
import { checkPage, type PageCheckResult } from "./page-check.ts";

declare global {
  interface Window {
    __iventisCheckPage?: (pack: SitePack, pageId: string, source: ListingSource) => Promise<PageCheckResult>;
  }
}

window.__iventisCheckPage = (pack, pageId, source) => checkPage(document, pack, pageId, source);
