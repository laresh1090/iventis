/**
 * What a read of a platform's guests brought in, in words: used on the card
 * on the attendee page (content/reader.ts) and in the side panel.
 */
import type { ReadSummary } from "./state.ts";

/** The lines on the card after a read, e.g. "3 new guests", "1 cancelled". */
export function summaryLines(r: ReadSummary, platformName: string): string[] {
  const lines: string[] = [];
  if (r.newGuests) lines.push(`${r.newGuests} new guest${r.newGuests === 1 ? "" : "s"} on your list`);
  if (r.cancelled) lines.push(`${r.cancelled} taken off (cancelled or refunded on ${platformName})`);
  if (r.keptOnList) lines.push(`${r.keptOnList} cancelled there but kept (checked in, or registered another way)`);
  if (r.alreadyGuests) lines.push(`${r.alreadyGuests} already on your list`);
  if (!lines.length) lines.push("No changes since the last read");
  lines.push(`${r.guests.attending} attending from ${platformName} in all`);
  if (r.skipped) lines.push(`${r.skipped} row${r.skipped === 1 ? "" : "s"} without a usable email skipped`);
  return lines;
}
