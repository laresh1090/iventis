/**
 * Learning a list on an organiser's own page (D-73): the organiser clicks
 * anywhere in the list of registrations, and this works out
 *
 *   - which element is one person's row, and a selector that finds every row
 *     again on a later visit (header rows left out)
 *   - the columns: one cell per column, read the same way in every row
 *   - each column's heading (a table's header row, a list's header row, or a
 *     label that repeats in every row, like "Email:")
 *
 * Two kinds of list:
 *   table      an HTML <table>: rows are <tr> with <td>, columns are cell positions
 *   repeated   any repeated blocks (cards, <li>s, div "rows"): the row is the
 *              nearest ancestor of the click that has siblings shaped like it,
 *              preferring the one where most rows hold an email address;
 *              columns are the pieces of text inside each row, found by
 *              their position in the row
 *
 * The result is an OwnTable (@iventis/site-pack own-list.ts), which the
 * attendee reader (read.ts: readRows/readTable) reads, exactly as later
 * visits will.
 */
import type { Cell, OwnTable } from "@iventis/site-pack";
import { squeeze } from "@iventis/site-pack/attendees";
import { looksGenerated } from "./dom.ts";
import { readCell } from "./read.ts";

const EMAIL_IN = /[^\s@:;,<>()"']+@[^\s@]+\.[a-z]{2,}/i;
/** Extracts the address from a cell that has more in it ("Email: ada@obi.ng"). */
export const EMAIL_PATTERN = "[^\\s@:;,<>()\"']+@[^\\s@,;<>()\"']+\\.[A-Za-z]{2,}";

export type LearnedList = {
  /** Every row element found now. */
  rows: Element[];
  /** The rule: row selector and one cell per column (cells.email etc. are set once the organiser confirms). */
  row: string;
  columns: Cell[];
  /** A heading per column ("" when the list has none). */
  headings: string[];
  /** The values now, row by row, column by column (for the guess and the preview). */
  values: string[][];
  /** The element that holds all the rows (outlined while picking). */
  container: Element;
};

const cssIdent = (s: string) => s.replace(/([^\w-])/g, "\\$1");

/** A selector for one element: from the nearest ancestor with a steady id (or <body>), step by step. */
export function pathTo(el: Element): string {
  const parts: string[] = [];
  for (let node: Element | null = el; node; node = node.parentElement) {
    const tag = node.tagName.toLowerCase();
    const id = node.getAttribute("id");
    if (id && !looksGenerated(id)) {
      parts.unshift(`#${cssIdent(id)}`);
      break;
    }
    if (tag === "body" || tag === "html") {
      parts.unshift(tag);
      break;
    }
    const parent: Element | null = node.parentElement;
    const index = parent ? Array.from(parent.children).indexOf(node) + 1 : 1;
    parts.unshift(`${tag}:nth-child(${index})`);
  }
  return parts.join(" > ");
}

/** Classes that are part of a design, not made up by a build (no digits). */
const steadyClasses = (el: Element) => Array.from(el.classList).filter((c) => !/\d/.test(c) && c.length < 40);
const shapeOf = (el: Element) => `${el.tagName}.${steadyClasses(el).sort().join(".")}`;

/** The pieces of text in a row: elements with text of their own (not inside another piece). Paths are relative to the row. */
function leaves(row: Element): Array<{ path: string; text: string }> {
  const out: Array<{ path: string; text: string }> = [];
  const walk = (el: Element, path: string) => {
    const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim());
    const mail = el.matches("a[href^='mailto:']");
    if ((own || mail) && path) {
      out.push({ path, text: squeeze(el.textContent) });
      return;
    }
    Array.from(el.children).forEach((child, i) => {
      if (/^(script|style|svg|button|input|select|textarea|img)$/i.test(child.tagName)) return;
      walk(child, `${path} > ${child.tagName.toLowerCase()}:nth-child(${i + 1})`);
    });
  };
  walk(row, "");
  // A row that is only text (<li>Ada Obi, ada@obi.ng</li>): the row itself.
  if (!out.length && squeeze(row.textContent)) out.push({ path: "", text: squeeze(row.textContent) });
  return out.map((l) => ({ ...l, path: l.path ? `:scope${l.path}` : "" }));
}

const cellFor = (path: string): Cell => (path ? { selector: path } : {});
const readText = (row: Element, path: string) => squeeze((path ? row.querySelector(path) : row)?.textContent ?? "");

function fromTable(table: HTMLTableElement): LearnedList | null {
  const base = pathTo(table);
  const row = `${base} > tbody > tr:has(> td), ${base} > tr:has(> td)`;
  const rows = Array.from(table.querySelectorAll(":scope > tbody > tr, :scope > tr")).filter((r) => r.querySelector(":scope > td"));
  if (!rows.length) return null;
  const n = Math.max(...rows.map((r) => r.children.length));
  const columns = Array.from({ length: n }, (_, i) => cellFor(`:scope > :nth-child(${i + 1})`));
  const headRow = table.querySelector(":scope > thead > tr") ?? Array.from(table.querySelectorAll("tr")).find((r) => r.querySelector(":scope > th") && !r.querySelector(":scope > td"));
  const headings = Array.from({ length: n }, (_, i) => squeeze(headRow?.children[i]?.textContent));
  const values = rows.map((r) => columns.map((c) => readText(r, c.selector ?? "")));
  return { rows, row, columns, headings, values, container: table };
}

function fromRepeated(target: Element): LearnedList | null {
  // The candidates: each ancestor of the click that has siblings shaped like it.
  const candidates: Array<{ row: Element; rows: Element[]; withEmail: number }> = [];
  for (let el: Element | null = target; el && el.parentElement && !/^(BODY|HTML)$/.test(el.tagName); el = el.parentElement) {
    const rows = Array.from(el.parentElement.children).filter((c) => shapeOf(c) === shapeOf(el!));
    if (rows.length >= 2) candidates.push({ row: el, rows, withEmail: rows.filter((r) => EMAIL_IN.test(r.textContent ?? "")).length });
  }
  const best = [...candidates].sort((a, b) => b.withEmail - a.withEmail)[0];
  if (!best) return null;
  const parent = best.row.parentElement!;
  let rows = best.rows;

  // A first block without an email, when the others have one, is the list's header row.
  let header: Element | null = null;
  if (best.withEmail >= 2 && !EMAIL_IN.test(rows[0]!.textContent ?? "") && rows[0] === parent.firstElementChild) {
    header = rows[0]!;
    rows = rows.slice(1);
  }
  const classes = steadyClasses(best.row).map((c) => `.${cssIdent(c)}`).join("");
  const row = `${pathTo(parent)} > ${best.row.tagName.toLowerCase()}${classes}${header ? ":not(:first-child)" : ""}`;

  // Columns: the text pieces found in at least half the rows, in the order of the first row that has them.
  const perRow = rows.map(leaves);
  const seen = new Map<string, number>();
  for (const pieces of perRow) for (const p of pieces) seen.set(p.path, (seen.get(p.path) ?? 0) + 1);
  const order: string[] = [];
  for (const pieces of perRow) for (const p of pieces) if (!order.includes(p.path) && seen.get(p.path)! >= rows.length / 2) order.push(p.path);
  let paths = order;
  let headings = paths.map((p) => (header ? readText(header, p) : ""));

  // A piece that says the same thing in every row ("Email:") is the label of the piece after it.
  if (rows.length >= 2) {
    const constant = (p: string) => {
      const texts = rows.map((r) => readText(r, p));
      return texts.every((t) => t === texts[0]) && texts[0]!.length > 0 && texts[0]!.length <= 40 && !EMAIL_IN.test(texts[0]!);
    };
    const keep: string[] = [];
    const heads: string[] = [];
    paths.forEach((p, i) => {
      if (constant(p) && i + 1 < paths.length && !constant(paths[i + 1]!)) return;
      const label = i > 0 && constant(paths[i - 1]!) ? readText(rows[0]!, paths[i - 1]!).replace(/[:\s]+$/, "") : "";
      keep.push(p);
      heads.push(headings[i] || label);
    });
    paths = keep;
    headings = heads;
  }
  const columns = paths.map(cellFor);
  // A piece without a heading whose every value starts with the same word ("Registered Dec 18, 2026"):
  // the word is its heading, and only the rest is read.
  columns.forEach((cell, i) => {
    if (headings[i]) return;
    const texts = rows.map((r) => readText(r, paths[i]!));
    const word = /^([A-Za-z][A-Za-z'’-]{1,19}):?\s+\S/.exec(texts[0] ?? "")?.[1];
    if (!word || EMAIL_IN.test(texts[0]!) || !texts.every((t) => t.startsWith(`${word} `) || t.startsWith(`${word}: `))) return;
    headings[i] = word;
    cell.pattern = `^${word}:?\\s+(.+)$`;
  });
  const values = rows.map((r) => columns.map((c) => readCell(r, c)));
  return { rows, row, columns, headings, values, container: parent };
}

/** The list the organiser clicked in, or null when the click wasn't in anything that repeats. */
export function learnList(target: Element): LearnedList | null {
  const table = target.closest("table");
  if (table) {
    const learned = fromTable(table as HTMLTableElement);
    if (learned) return learned;
  }
  return fromRepeated(target);
}

/**
 * The rule to save, once the organiser said which column is which.
 * `fields` maps a field to a column index; `answers` lists the other columns kept as answers.
 */
export function ownTableRule(list: Pick<LearnedList, "row" | "columns" | "headings">, fields: Partial<Record<string, number>>, answers: number[]): OwnTable {
  const cells: OwnTable["cells"] = {};
  for (const [field, i] of Object.entries(fields)) {
    if (i === undefined) continue;
    const cell = { ...list.columns[i]! };
    // The address alone, whatever else the cell says.
    if (field === "email") cell.pattern = EMAIL_PATTERN;
    cells[field as keyof OwnTable["cells"]] = cell;
  }
  return {
    kind: "table",
    row: list.row,
    cells,
    answers: answers.map((i) => ({ label: list.headings[i] || `Column ${i + 1}`, cell: list.columns[i]! })),
  };
}
