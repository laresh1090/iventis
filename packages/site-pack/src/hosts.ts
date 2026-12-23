/**
 * Which pack is for which website, and the Chrome permission patterns for a
 * pack. No zod here (the extension bundles this).
 */
import type { SitePack } from "./schema.ts";

function safeHost(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/** Does a pack host ("www.eventbrite.com" or "*.eventbrite.com") cover this host name? */
export function hostMatches(pattern: string, host: string): boolean {
  const h = host.toLowerCase();
  if (pattern.startsWith("*.")) {
    const base = pattern.slice(2);
    return h === base || h.endsWith(`.${base}`);
  }
  return h === pattern;
}

/** The pack whose hosts cover this address, if any. */
export function packForUrl<P extends Pick<SitePack, "hosts">>(packs: P[], url: string): P | null {
  const host = safeHost(url);
  if (!host) return null;
  return packs.find((p) => p.hosts.some((pattern) => hostMatches(pattern, host))) ?? null;
}

/** Chrome match patterns for the pack's hosts, for asking the organiser's permission: "https://*.eventbrite.com/*". */
export function hostPermissions(pack: Pick<SitePack, "hosts" | "startUrl"> & { fileHosts?: string[] }): string[] {
  const scheme = new URL(pack.startUrl).protocol === "http:" ? "http" : "https";
  // Export files kept elsewhere (cloud storage) are always fetched over https.
  return [...pack.hosts.map((h) => `${scheme}://${h}/*`), ...(pack.fileHosts ?? []).map((h) => `https://${h}/*`)];
}
