/**
 * Small pieces shared by the guest table (event page) and the Contacts page.
 */
import type { ReactNode } from "react";
import type { GuestSource } from "@iventis/backend/schemas/guest";

/** Source labels' colours, as in the design's guest and contact tables. */
export const SOURCE_PILL: Record<GuestSource, string> = {
  page: "bg-brand-50 text-brand-700",
  own_form: "bg-brand-50 text-brand-700",
  eventbrite: "bg-[#F05537]/10 text-[#C2381E]",
  luma: "bg-ink-100 text-forest-900",
  meetup: "bg-[#ED1C40]/10 text-[#B9122F]",
  linkedin: "bg-[#0A66C2]/10 text-[#0A66C2]",
  eventio: "bg-[#6D28D9]/10 text-[#5B21B6]",
  practice: "bg-[#3B1F8E]/10 text-[#3B1F8E]",
  manual: "bg-gold-100 text-gold-700",
  import: "bg-paper text-forest-900",
  walk_in: "bg-ink-100 text-forest-900",
};

/** "Amara Okafor" -> "AO" (first and last word). */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0]!.toUpperCase())
    .filter((_, i, all) => i === 0 || i === all.length - 1)
    .join("");

export const INPUT =
  "h-12 w-full rounded-xl border border-ink-100 bg-white px-3 text-forest-900 outline-none placeholder:text-ink-300 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 aria-[invalid=true]:border-[#B42318]";
export const LABEL = "mb-1.5 block text-sm font-medium text-forest-900";

export function Tab({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={on}
      onClick={onClick}
      className={`rounded-full px-4 py-2 transition ${on ? "bg-forest-900 text-white" : "text-ink-500 hover:text-forest-900"}`}
    >
      {children}
    </button>
  );
}

/** A tag chip; "VIP" gets the gold style, as in the design. */
export function TagChip({ tag, children }: { tag: string; children?: ReactNode }) {
  const vip = tag.toLowerCase() === "vip";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${vip ? "bg-gold-100 font-semibold text-gold-700" : "bg-paper font-medium text-forest-900"}`}>
      {tag}
      {children}
    </span>
  );
}
