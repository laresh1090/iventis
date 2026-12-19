/**
 * How event dates, places and prices are written on screen.
 * Dates are always shown in the event's own time zone, not the viewer's,
 * so "9:00 AM" means 9 AM where the event happens.
 */
import { CURRENCIES } from "@iventis/backend/schemas/event";
import { utcToLocal } from "@iventis/backend/shared/time";

type When = { startsAt: string | null; timezone: string };

const fmt = (iso: string, tz: string, opts: Intl.DateTimeFormatOptions, locale = "en-GB") =>
  new Intl.DateTimeFormat(locale, { timeZone: tz, ...opts }).format(new Date(iso));

/** "20" and "Nov" for the date chip on cards. */
export function dateChip(e: When): { day: string; month: string } | null {
  if (!e.startsAt) return null;
  return { day: fmt(e.startsAt, e.timezone, { day: "numeric" }), month: fmt(e.startsAt, e.timezone, { month: "short" }) };
}

/** "Fri 20 Nov · 6:30 PM", or "Sat 24 Oct" without the time. */
export function whenLine(e: When, withTime = true): string | null {
  if (!e.startsAt) return null;
  const day = fmt(e.startsAt, e.timezone, { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
  if (!withTime) return day;
  return `${day} · ${fmt(e.startsAt, e.timezone, { hour: "numeric", minute: "2-digit" }, "en-US")}`;
}

/** "Landmark Centre, Lagos", "Online event", or null when not set. */
export function placeLine(e: { format: string; venueName: string | null; city: string | null }): string | null {
  if (e.format === "online") return "Online event";
  return [e.venueName, e.city].filter(Boolean).join(", ") || null;
}

/** 1500000 kobo in NGN -> "₦15,000"; 0 -> "Free" (or "₦0" for totals, with zeroAsFree = false). */
export function money(minor: number | null, currency: string, zeroAsFree = true): string {
  if (minor === null) return "—";
  if (minor === 0 && zeroAsFree) return "Free";
  const symbol = CURRENCIES[currency as keyof typeof CURRENCIES] ?? `${currency} `;
  return symbol + (minor / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 });
}

/**
 * Calendar days from today until `iso`, both counted in the event's time zone
 * (0 = today, 1 = tomorrow, negative when in the past). Counting hours instead
 * would call an evening event tomorrow "2 days" away.
 */
export function daysUntil(iso: string, tz: string): number {
  const day = (d: Date) => Date.parse(`${utcToLocal(d, tz).slice(0, 10)}T00:00Z`);
  return Math.round((day(new Date(iso)) - day(new Date())) / 86_400_000);
}
