/**
 * Local knowledge Ivy applies without being asked (research/02 §1, column E):
 * notes about an event's date for organisers in Nigeria (events whose time
 * zone is Africa/Lagos). Each note is a fact about the date, not a number
 * about the organiser: Ivy never makes up a turnout effect for it.
 *
 * Public holidays: the fixed-date ones and Easter (Good Friday, Easter
 * Monday), which can be computed, and the three that follow the moon (Eid
 * al-Fitr, Eid al-Adha, Eid-el-Maulud). Those are declared by the Federal
 * Government a few days before, so MOON_HOLIDAYS lists each year's expected
 * date (the astronomical calendar) and the team sets confirmed: true, with the
 * declared date, once the government announces it. Until then Ivy says
 * "expected" and also warns about the day on either side.
 */
import { utcToLocal } from "../shared/time.ts";
import type { HistoryEvent } from "./history.ts";

export type LocalNote = {
  kind: "holiday" | "long_weekend" | "rainy_season" | "payday" | "december" | "friday_traffic";
  title: string;
  detail: string;
};

const NIGERIA = new Set(["Africa/Lagos"]);

const FIXED: Record<string, string> = {
  "01-01": "New Year's Day",
  "05-01": "Workers' Day",
  "06-12": "Democracy Day",
  "10-01": "Independence Day",
  "12-25": "Christmas Day",
  "12-26": "Boxing Day",
};

/** Easter Sunday of a year (the Gregorian "anonymous" algorithm), as "MM-DD". */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * The moon holidays, by expected date ("YYYY-MM-DD", the first day). Eid
 * al-Fitr and Eid al-Adha are two-day holidays, Eid-el-Maulud one day. Update
 * once a year: add the next year's expected dates in January, and when the
 * government declares a date, correct it and set confirmed: true.
 */
export type MoonHoliday = { name: string; date: string; days: 1 | 2; confirmed: boolean };

export const MOON_HOLIDAYS: MoonHoliday[] = [
  { name: "Eid al-Fitr", date: "2025-03-30", days: 2, confirmed: false },
  { name: "Eid al-Adha", date: "2025-06-06", days: 2, confirmed: false },
  { name: "Eid-el-Maulud", date: "2025-09-04", days: 1, confirmed: false },
  { name: "Eid al-Fitr", date: "2026-03-20", days: 2, confirmed: false },
  { name: "Eid al-Adha", date: "2026-05-27", days: 2, confirmed: false },
  { name: "Eid-el-Maulud", date: "2026-08-25", days: 1, confirmed: false },
  { name: "Eid al-Fitr", date: "2027-03-09", days: 2, confirmed: false },
  { name: "Eid al-Adha", date: "2027-05-16", days: 2, confirmed: false },
  { name: "Eid-el-Maulud", date: "2027-08-15", days: 1, confirmed: false },
  { name: "Eid al-Fitr", date: "2028-02-26", days: 2, confirmed: false },
  { name: "Eid al-Adha", date: "2028-05-05", days: 2, confirmed: false },
  { name: "Eid-el-Maulud", date: "2028-08-03", days: 1, confirmed: false },
  { name: "Eid al-Fitr", date: "2029-02-14", days: 2, confirmed: false },
  { name: "Eid al-Adha", date: "2029-04-24", days: 2, confirmed: false },
  { name: "Eid-el-Maulud", date: "2029-07-24", days: 1, confirmed: false },
  { name: "Eid al-Fitr", date: "2030-02-04", days: 2, confirmed: false },
  { name: "Eid al-Adha", date: "2030-04-13", days: 2, confirmed: false },
  { name: "Eid-el-Maulud", date: "2030-07-13", days: 1, confirmed: false },
];

/** A holiday on a date: its name, and for a moon holiday not yet declared, the expected date. */
export type Holiday = { name: string; expected?: string };

const shift = (ymd: string, days: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const dayLabel = (ymd: string) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "long", timeZone: "UTC" });

/** Nigerian public holidays of a year: "YYYY-MM-DD" → the holiday. */
export function nigerianHolidays(year: number): Map<string, Holiday> {
  const out = new Map<string, Holiday>();
  for (const [md, name] of Object.entries(FIXED)) out.set(`${year}-${md}`, { name });
  const easter = `${year}-${easterSunday(year)}`;
  out.set(shift(easter, -2), { name: "Good Friday" });
  out.set(shift(easter, 1), { name: "Easter Monday" });
  for (const m of MOON_HOLIDAYS) {
    if (Number(m.date.slice(0, 4)) !== year) continue;
    for (let d = 0; d < m.days; d++) {
      const name = d === 0 ? m.name : `${m.name} holiday`;
      out.set(shift(m.date, d), m.confirmed ? { name } : { name, expected: m.date });
    }
  }
  return out;
}

/**
 * A moon holiday not yet declared that could move onto this date: the moon is
 * often sighted a day earlier or later than the astronomical calendar says.
 */
function possibleMoonHoliday(date: string): MoonHoliday | undefined {
  return MOON_HOLIDAYS.find((m) => !m.confirmed && (date === shift(m.date, -1) || date === shift(m.date, m.days)));
}

const MOON_DETAIL = "The date follows the moon sighting and the Federal Government confirms it a few days before, so check again nearer the time.";

export function localNotes(event: Pick<HistoryEvent, "startsAt" | "timezone" | "format">): LocalNote[] {
  if (!event.startsAt || !NIGERIA.has(event.timezone)) return [];
  const local = utcToLocal(event.startsAt, event.timezone);
  const date = local.slice(0, 10);
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const dom = Number(date.slice(8, 10));
  const hour = Number(local.slice(11, 13));
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const inPerson = event.format !== "online";
  const holidays = new Map([...nigerianHolidays(year - 1), ...nigerianHolidays(year), ...nigerianHolidays(year + 1)]);
  const notes: LocalNote[] = [];

  const today = holidays.get(date);
  const maybe = today ? undefined : possibleMoonHoliday(date);
  const HOLIDAY_DETAIL = "Many guests travel or stay with family; offices are shut, so daytime events are easier to reach, evening ones compete with family plans.";
  if (today) {
    notes.push(
      today.expected
        ? { kind: "holiday", title: `${today.name} is expected to be a public holiday`, detail: `${HOLIDAY_DETAIL} ${MOON_DETAIL}` }
        : { kind: "holiday", title: `${today.name} is a public holiday`, detail: HOLIDAY_DETAIL },
    );
  } else if (maybe) {
    notes.push({ kind: "holiday", title: `${maybe.name} may fall on this date`, detail: `It is expected on ${dayLabel(maybe.date)}, but ${MOON_DETAIL.charAt(0).toLowerCase()}${MOON_DETAIL.slice(1)}` });
  } else {
    // A holiday on the Friday before or the Monday after makes a long weekend.
    const near = [-3, -2, -1, 1, 2, 3].map((d) => [shift(date, d), holidays.get(shift(date, d))] as const).find(([, h]) => h);
    if (near && near[1] && (weekday === 5 || weekday === 6 || weekday === 0 || weekday === 1)) {
      const h = near[1];
      notes.push({
        kind: "long_weekend",
        title: `Long weekend (${h.name}${h.expected ? ", expected" : ""} on ${near[0]})`,
        detail: `People leave town on long weekends. Send the reminder earlier than usual and expect more late cancellations.${h.expected ? ` ${MOON_DETAIL}` : ""}`,
      });
    }
  }
  if (inPerson && month >= 4 && month <= 10) {
    notes.push({ kind: "rainy_season", title: "Rainy season in Lagos", detail: "A downpour before the start delays arrivals and keeps some people home. Have cover for the queue and tell guests about parking." });
  }
  if (dom >= 25 || dom <= 3) {
    notes.push({ kind: "payday", title: "Close to payday", detail: "Salaries in Nigeria usually land around the 25th, so paid tickets are easier to sell in the days just after." });
  }
  if (month === 12) {
    notes.push({ kind: "december", title: "December in Lagos", detail: "The busiest month for events (\"Detty December\"): venues, vendors and guests' evenings fill up early. Book early and announce early." });
  }
  if (inPerson && weekday === 5 && hour >= 16 && hour <= 20) {
    notes.push({ kind: "friday_traffic", title: "Friday evening traffic", detail: "Friday evening is the heaviest traffic of the week in Lagos. Expect guests to arrive later than on other days." });
  }
  return notes;
}
