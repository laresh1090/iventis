/**
 * What each channel (where a guest signed up) is called in Ivy's words:
 * Ask Ivy's answers and the debrief's channel table.
 */
import { GUEST_SOURCES } from "../schemas/guest.ts";

const CHANNEL: Record<string, string> = {
  page: "your event page",
  own_form: "your own form",
  manual: "added by hand",
  import: "imported",
  walk_in: "walk-ins",
  eventbrite: "Eventbrite",
  luma: "Luma",
  meetup: "Meetup",
  practice: "the practice platform",
};
export const channelName = (id: string) => CHANNEL[id] ?? (GUEST_SOURCES as Record<string, string>)[id] ?? id.charAt(0).toUpperCase() + id.slice(1);
