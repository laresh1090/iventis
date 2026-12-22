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

/** People read back from one listing, as the platform last showed them. */
export type ListingGuests = {
  attending: number;
  cancelled: number;
  refunded: number;
  paidMinor: number;
  currency: string | null;
  readAt: string | null;
};

export type ExtensionEvent = {
  id: string;
  title: string;
  status: string;
  phase: string;
  startsAt: string | null;
  timezone: string;
  venue: string | null;
  platforms: string[];
  listings: Array<{ platform: string; status: ListingStatus; url: string | null; toCheck: number; externalId: string | null; guests: ListingGuests }>;
  notReady: string | null;
};

/** GET /extension/listings?platform=: live listings and the platform's id for each. */
export type LiveListing = {
  id: string;
  eventId: string;
  eventTitle: string;
  platform: string;
  externalId: string;
  url: string | null;
  attendeesReadAt: string | null;
};

/** POST /extension/events/{id}/listings/{platform}/attendees */
export type SaveAttendeesResult = {
  received: number;
  newGuests: number;
  alreadyGuests: number;
  cancelled: number;
  keptOnList: number;
  newContacts: number;
  guests: ListingGuests;
};
