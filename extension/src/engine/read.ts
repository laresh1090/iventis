/**
 * Reading a platform's attendee list (two-way listing, D-72): the DOM part.
 * What the values mean, and turning them into records, is pure and lives in
 * @iventis/site-pack (attendees.ts).
 *
 *   readExport()  finds the pack's "Export CSV" link and downloads it with the
 *                 organiser's own sign-in (a content script's fetch to the
 *                 page's own site carries its cookies), then reads the columns.
 *                 Or, for platforms whose export is a button that makes the
 *                 file in the background (Eventbrite): presses the buttons in
 *                 order while the service worker catches the browser's
 *                 download (catchFile), and reads that file
 *   readTable()   reads the rows shown, presses "Next", waits for the rows to
 *                 change, and repeats until the last page (or maxPages)
 *   readAttendees()  the export first, the table when there's no export or it fails
 */
import type { AttendeesRule, Cell, RawAttendee } from "@iventis/site-pack";
import { rowsFromCsv, squeeze } from "@iventis/site-pack/attendees";
import { findControl, isHidden, waitFor } from "./dom.ts";
import { press } from "./set-value.ts";

type Export = NonNullable<AttendeesRule["export"]>;

/**
 * Catches the file the browser downloads while `trigger` presses the export
 * buttons, and returns its text. Given by the content script (it asks the
 * service worker, which sees downloads); tests give a fake.
 */
export type CatchFile = (trigger: () => Promise<void>, waitMs: number, fileHosts: string[]) => Promise<string>;

/** How long each export button may take to appear (a dialog opening). */
const BUTTON_WAIT_MS = 10_000;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Presses the export buttons in order, each once it is on the page and visible. */
async function pressInOrder(doc: Document, clicks: NonNullable<Export["run"]>["clicks"]): Promise<void> {
  for (const [n, find] of clicks.entries()) {
    const el = await waitFor(() => {
      const found = findControl(doc, find);
      return found && !isHidden(found) ? found : null;
    }, BUTTON_WAIT_MS);
    if (!el) throw new Error(n === 0 ? "The export button isn't on the page." : "The export didn't open as expected.");
    press(el);
    await pause(600);
  }
}

/** The export's text as a list of people; a web page instead of a file means the organiser was signed out. */
function rowsOfFile(text: string, rule: Export): RawAttendee[] {
  if (/^\s*</.test(text)) throw new Error("The export came back as a web page, not a file.");
  return rowsFromCsv(text.replace(/^\uFEFF/, ""), rule);
}

type Table = NonNullable<AttendeesRule["table"]>;

/** One value in a row: the element's text (or attribute), cut with the cell's pattern. "" when missing. */
export function readCell(row: Element, cell: Cell): string {
  let el: Element | null = row;
  if (cell.selector) {
    try {
      el = row.querySelector(cell.selector);
    } catch {
      el = null;
    }
  }
  if (!el) return "";
  const raw = cell.attr ? (el.getAttribute(cell.attr) ?? "") : squeeze(el.textContent);
  if (!cell.pattern) return raw;
  const m = new RegExp(cell.pattern, "i").exec(raw);
  return m ? (m[1] ?? m[0]) : "";
}

function rowsOf(doc: Document, table: Table): Element[] {
  try {
    return Array.from(doc.querySelectorAll(table.row));
  } catch {
    return [];
  }
}

/** The people on the page shown now. */
export function readRows(doc: Document, table: Table): RawAttendee[] {
  return rowsOf(doc, table).map((row) => {
    const fields: RawAttendee["fields"] = {};
    for (const [field, cell] of Object.entries(table.cells) as [keyof RawAttendee["fields"], Cell][]) fields[field] = readCell(row, cell);
    const answers: Record<string, string> = {};
    for (const a of table.answers ?? []) {
      const v = readCell(row, a.cell);
      if (v) answers[a.label] = v;
    }
    return { fields, answers };
  });
}

/** What the rows say, to notice the page has changed after "Next". */
const signature = (doc: Document, table: Table) =>
  rowsOf(doc, table)
    .map((r) => squeeze(r.textContent))
    .join("|");

/** The "Next page" control, when it can still be pressed. */
function nextButton(doc: Document, table: Table): HTMLElement | null {
  if (!table.next) return null;
  const el = findControl(doc, table.next);
  if (!el || isHidden(el)) return null;
  if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return null;
  return el;
}

/** Every page of the table. `onPage` is told the page number as each is read (for "Reading page 2…"). */
export async function readTable(doc: Document, table: Table, onPage?: (page: number) => void): Promise<{ raws: RawAttendee[]; pages: number }> {
  const raws: RawAttendee[] = [];
  const max = table.maxPages ?? 50;
  let pages = 0;
  for (;;) {
    pages++;
    onPage?.(pages);
    raws.push(...readRows(doc, table));
    const next = pages < max ? nextButton(doc, table) : null;
    if (!next) break;
    const before = signature(doc, table);
    next.click();
    // The platform swaps the rows without a page load; wait for them to differ (5 s at most).
    const changed = await waitFor(() => {
      const now = signature(doc, table);
      return now && now !== before ? true : null;
    }, 5000);
    if (!changed) break;
  }
  return { raws, pages };
}

/** The CSV export, or null when the page has no export link (and no export buttons). Throws when the download fails or isn't a CSV. */
export async function readExport(doc: Document, url: URL, rule: Export, catchFile?: CatchFile): Promise<RawAttendee[] | null> {
  const href = rule.link ? findControl(doc, rule.link)?.getAttribute("href") : null;
  if (href) {
    const target = new URL(href, url);
    if (target.origin !== url.origin) throw new Error("The export link points at another site.");
    const res = await fetch(target.href, { credentials: "include" });
    if (!res.ok) throw new Error(`The export didn't download (${res.status}).`);
    return rowsOfFile(await res.text(), rule);
  }
  if (!rule.run) return null;
  if (!catchFile) throw new Error("This export needs the browser's download, which only the extension can catch.");
  const run = rule.run;
  const text = await catchFile(() => pressInOrder(doc, run.clicks), run.waitMs ?? 60_000, rule.fileHosts ?? []);
  return rowsOfFile(text, rule);
}

export type ReadOutcome = { raws: RawAttendee[]; method: "export" | "table"; pages: number; exportError: string | null };

/** The export first (complete, and one request), the table when there's no export or it failed. */
export async function readAttendees(
  doc: Document,
  url: URL,
  rule: AttendeesRule,
  onPage?: (page: number) => void,
  catchFile?: CatchFile,
): Promise<ReadOutcome> {
  let exportError: string | null = null;
  if (rule.export) {
    try {
      const raws = await readExport(doc, url, rule.export, catchFile);
      if (raws) return { raws, method: "export", pages: 1, exportError: null };
      exportError = "No export link on the page.";
    } catch (err) {
      exportError = err instanceof Error ? err.message : String(err);
      if (!rule.table) throw err;
    }
  }
  if (!rule.table) throw new Error(exportError ?? "The site pack says nothing about how to read this list.");
  const { raws, pages } = await readTable(doc, rule.table, onPage);
  return { raws, method: "table", pages, exportError };
}
