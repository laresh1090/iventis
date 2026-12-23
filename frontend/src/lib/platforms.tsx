/**
 * How other event platforms look in the app (the event page's listings,
 * the Sync page), and "5 min ago" times. Platforms not listed here get a
 * plain two-letter mark in their site pack's colour.
 */
import type { ReactNode } from "react";

export type PlatformMark = { name: string; className: string; content: ReactNode };

export const PLATFORM_MARKS: Record<string, PlatformMark> = {
  eventbrite: { name: "Eventbrite", className: "bg-[#F05537] text-xs font-bold", content: "eb" },
  luma: { name: "Luma", className: "bg-forest-950 text-xs font-bold", content: "lu" },
  meetup: { name: "Meetup", className: "bg-[#ED1C40]", content: <i className="fa-brands fa-meetup" /> },
  linkedin: { name: "LinkedIn", className: "bg-[#0A66C2]", content: <i className="fa-brands fa-linkedin-in" /> },
  eventio: { name: "Event.io", className: "bg-[#6D28D9] text-xs font-bold", content: "ei" },
  practice: { name: "Practice platform", className: "bg-[#3B1F8E]", content: <i className="fa-regular fa-flask" /> },
};

/** A platform's mark: its own when we have one, else its first two letters. */
export function platformMark(id: string, name?: string): PlatformMark {
  return PLATFORM_MARKS[id] ?? { name: name ?? id, className: "bg-ink-500 text-xs font-bold", content: id.slice(0, 2) };
}

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function timeAgo(iso: string, now = Date.now()): string {
  const min = Math.round((now - Date.parse(iso)) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}
