/**
 * Time-zone helpers that work in Node and in the browser (they only use Intl).
 *
 * Organisers think in local wall time: "28 Nov, 9:00 AM in Lagos". The
 * database stores exact moments in UTC. These two functions convert between
 * the two for any IANA time zone ("Africa/Lagos", "Europe/London"...),
 * including daylight-saving changes.
 *
 * "Local" strings look like "2026-11-28T09:00" (no offset, no seconds).
 */

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Wall-clock parts of `date` as seen in `tz`. */
function partsIn(date: Date, tz: string) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const p = Object.fromEntries(fmt.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year!, m: +p.month!, d: +p.day!, h: +p.hour!, min: +p.minute!, s: +p.second! };
}

/** Milliseconds `tz` is ahead of UTC at the moment `date` (e.g. +3_600_000 for Lagos). */
function offsetAt(date: Date, tz: string): number {
  const p = partsIn(date, tz);
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - Math.floor(date.getTime() / 1000) * 1000;
}

/** "2026-11-28T09:00" in "Africa/Lagos" -> the exact moment (2026-11-28T08:00:00Z). */
export function localToUtc(local: string, tz: string): Date {
  const m = LOCAL_RE.exec(local);
  if (!m) throw new Error(`Not a local date-time: ${local}`);
  const asUtc = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  // First guess with the offset at that wall time, then correct once in case
  // the guess landed on the other side of a daylight-saving change.
  let result = asUtc - offsetAt(new Date(asUtc), tz);
  result = asUtc - offsetAt(new Date(result), tz);
  return new Date(result);
}

/** The exact moment `date`, as wall time in `tz`: "2026-11-28T09:00". */
export function utcToLocal(date: Date, tz: string): string {
  const p = partsIn(date, tz);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${p.y}-${two(p.m)}-${two(p.d)}T${two(p.h)}:${two(p.min)}`;
}

export const LOCAL_DATETIME_RE = LOCAL_RE;
