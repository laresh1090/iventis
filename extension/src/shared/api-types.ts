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
