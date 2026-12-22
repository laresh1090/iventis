/**
 * The named transforms a site pack can use, implemented once here and used by
 * the extension (when filling) and the backend (pack previews and tests).
 *
 * Each transform takes the value so far and returns the next one. A transform
 * that can't make a value returns null, and the field is reported as
 * "no value the platform accepts" instead of putting something wrong in the box.
 */
import type { Transform } from "./schema.ts";
import { isEmpty, readPath } from "./path.ts";

export type FillValue = string | string[] | boolean | number | null;

/** Runs the transforms in order. `source` is the whole listing source (for templates). */
export function applyTransforms(value: unknown, transforms: readonly Transform[] | undefined, source: unknown): FillValue {
  let current: unknown = value;
  for (const t of transforms ?? []) {
    // These two don't use the value so far, so they also work when it's empty.
    if (t.name === "fixed") {
      current = t.value;
      continue;
    }
    if (t.name === "template") {
      current = renderTemplate(t.template, source);
      continue;
    }
    if (current === null || current === undefined) return null;
    current = applyOne(current, t);
  }
  return normalise(current);
}

function applyOne(value: unknown, t: Exclude<Transform, { name: "fixed" | "template" }>): unknown {
  switch (t.name) {
    case "text": {
      let text = Array.isArray(value) ? value.join(", ") : String(value);
      if (t.stripHtml) text = htmlToText(text);
      if (t.singleLine) text = text.replace(/\s+/g, " ").trim();
      if (t.maxLength) text = cut(text, t.maxLength);
      return text;
    }
    case "date":
      return typeof value === "string" ? formatDate(value, t.format) : null;
    case "time":
      return typeof value === "string" ? formatTime(value, t.format) : null;
    case "money": {
      const minor = typeof value === "number" ? value : Number(value);
      if (!Number.isFinite(minor)) return null;
      return formatMoney(minor, t.decimals ?? 0, t.thousands ?? false);
    }
    case "map": {
      const key = String(value);
      if (Object.hasOwn(t.table, key)) return t.table[key];
      return t.otherwise ?? null;
    }
    case "join":
      return Array.isArray(value) ? value.filter((v) => !isEmpty(v)).join(t.separator) : String(value);
    case "boolean":
      return truthy(value) ? t.yes : t.no;
    case "first":
      return Array.isArray(value) ? (value[0] ?? null) : value;
    case "case": {
      const text = String(value);
      if (t.to === "upper") return text.toUpperCase();
      if (t.to === "lower") return text.toLowerCase();
      return text.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
    }
  }
}

/** Empty strings and lists become null; everything else stays as it is. */
function normalise(value: unknown): FillValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value.trim() === "" ? null : value;
  if (Array.isArray(value)) {
    const items = value.filter((v) => !isEmpty(v)).map(String);
    return items.length ? items : null;
  }
  if (typeof value === "boolean" || typeof value === "number") return value;
  return String(value);
}

export function truthy(value: unknown): boolean {
  if (typeof value === "string") return !["", "false", "no", "0", "off"].includes(value.trim().toLowerCase());
  if (Array.isArray(value)) return value.length > 0;
  return Boolean(value);
}

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

/** Simple HTML to plain text: paragraphs become blank lines, <br> a new line, tags removed. */
export function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|h[1-6]|li)>/gi, "\n\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Cuts at the last word that fits and adds "…", so the text stays within `max` characters. */
export function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  if (max <= 1) return text.slice(0, max);
  const room = text.slice(0, max - 1);
  const lastSpace = room.lastIndexOf(" ");
  return `${(lastSpace >= max * 0.5 ? room.slice(0, lastSpace) : room).trimEnd()}…`;
}

// ---------------------------------------------------------------------------
// Dates and times (the source already holds local values: "2030-06-01", "20:00")
// ---------------------------------------------------------------------------

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const pad = (n: number) => String(n).padStart(2, "0");

/**
 * "2030-06-01" with "MM/DD/YYYY" -> "06/01/2030".
 * Tokens: YYYY YY MMMM MMM MM M DD D dddd ddd. Text in [brackets] is kept as it is.
 */
export function formatDate(isoDate: string, format: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const weekday = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  const tokens: Record<string, string> = {
    YYYY: String(y),
    YY: String(y).slice(-2),
    MMMM: MONTHS[mo - 1]!,
    MMM: MONTHS[mo - 1]!.slice(0, 3),
    MM: pad(mo),
    M: String(mo),
    dddd: DAYS[weekday]!,
    ddd: DAYS[weekday]!.slice(0, 3),
    DD: pad(d),
    D: String(d),
  };
  return format.replace(/\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|dddd|ddd|DD|D/g, (match, literal?: string) =>
    literal !== undefined ? literal : tokens[match]!,
  );
}

/**
 * "20:05" with "h:mm A" -> "8:05 PM".
 * Tokens: HH H hh h mm A a. Text in [brackets] is kept as it is.
 */
export function formatTime(time: string, format: string): string | null {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m) return null;
  const [h, min] = [Number(m[1]), Number(m[2])];
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const tokens: Record<string, string> = {
    HH: pad(h),
    H: String(h),
    hh: pad(h12),
    h: String(h12),
    mm: pad(min),
    A: h < 12 ? "AM" : "PM",
    a: h < 12 ? "am" : "pm",
  };
  return format.replace(/\[([^\]]*)\]|HH|H|hh|h|mm|A|a/g, (match, literal?: string) =>
    literal !== undefined ? literal : tokens[match]!,
  );
}

/** 450000 (kobo) -> "4500", "4500.00" or "4,500". */
export function formatMoney(minor: number, decimals: 0 | 2, thousands: boolean): string {
  const major = minor / 100;
  const fixed = decimals === 2 ? major.toFixed(2) : String(Math.round(major));
  if (!thousands) return fixed;
  const [whole, frac] = fixed.split(".");
  const grouped = whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac ? `${grouped}.${frac}` : grouped;
}

// ---------------------------------------------------------------------------
// Templates: "{{event.venueName}}, {{event.address}}"
// ---------------------------------------------------------------------------

/**
 * Fills {{paths}} from the source. An empty value is dropped together with
 * the separator before it (or after it, for the first one), so a missing
 * venue name gives "12 Admiralty Way", not ", 12 Admiralty Way".
 * Returns null when every value is empty.
 */
export function renderTemplate(template: string, source: unknown): string | null {
  const parts = template.split(/(\{\{\s*[\w.]+\s*\}\})/);
  // parts alternate: literal, placeholder, literal, placeholder, ..., literal
  const pieces: Array<{ literal: string; value: string | null }> = [];
  const lead = parts[0] ?? "";
  for (let i = 1; i < parts.length; i += 2) {
    const path = parts[i]!.replace(/[{}\s]/g, "");
    const raw = readPath(source, path);
    const value = isEmpty(raw) ? null : Array.isArray(raw) ? raw.join(", ") : String(raw);
    // The text between the previous placeholder and this one is this value's separator.
    pieces.push({ literal: i === 1 ? "" : parts[i - 1]!, value });
  }
  if (pieces.length === 0) return template;
  const tail = parts[parts.length - 1] ?? "";
  const kept = pieces.filter((p) => p.value !== null);
  if (kept.length === 0) return null;
  // The first kept value never takes a separator in front of it.
  const body = kept.map((p, i) => (i === 0 ? p.value : p.literal + p.value)).join("");
  return lead + body + tail;
}
