/**
 * Local knowledge Ivy applies without being asked (research/02 §1, column E):
 * notes about an event's date for organisers in Nigeria (events whose time
 * zone is Africa/Lagos). Each note is a fact about the date, not a number
 * about the organiser: Ivy never makes up a turnout effect for it.
 *
 * Public holidays: the fixed-date ones and Easter (Good Friday, Easter
 * Monday), which can be computed. Eid al-Fitr, Eid al-Adha and Eid-el-Maulud
 * follow the moon and are declared by the Federal Government shortly before,
 * so they are not listed (a gap the guide notes; a table of declared dates can
 * be added each year).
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

const shift = (ymd: string, days: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Nigerian public holidays we can compute for a year: "YYYY-MM-DD" → name. */
export function nigerianHolidays(year: number): Map<string, string> {
  const out = new Map<string, string>();
  for (const [md, name] of Object.entries(FIXED)) out.set(`${year}-${md}`, name);
  const easter = `${year}-${easterSunday(year)}`;
  out.set(shift(easter, -2), "Good Friday");
  out.set(shift(easter, 1), "Easter Monday");
  return out;
}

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
  if (today) {
    notes.push({ kind: "holiday", title: `${today} is a public holiday`, detail: "Many guests travel or stay with family; offices are shut, so daytime events are easier to reach, evening ones compete with family plans." });
  } else {
    // A holiday on the Friday before or the Monday after makes a long weekend.
    const near = [-3, -2, -1, 1, 2, 3].map((d) => [shift(date, d), holidays.get(shift(date, d))] as const).find(([, h]) => h);
    if (near && (weekday === 5 || weekday === 6 || weekday === 0 || weekday === 1)) {
      notes.push({ kind: "long_weekend", title: `Long weekend (${near[1]} on ${near[0]})`, detail: "People leave town on long weekends. Send the reminder earlier than usual and expect more late cancellations." });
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
