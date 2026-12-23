/**
 * Registrations an organiser already takes on their own website or form
 * (no code, D-73): the list Iventis learns to read there.
 *
 * The organiser opens the page where their registrations show (their
 * website's admin page, a Google Sheet their form fills...) and clicks the
 * list once. The extension works out the rows and columns, guesses which
 * column is the email, the name, the phone (guessColumns below), shows its
 * guess, and the organiser confirms or changes it. What it learned is saved
 * as an OwnList and read again later the same way, without asking.
 *
 *   table   a list in the page itself (an HTML table, or repeated blocks):
 *           a selector for the rows and one cell per column, exactly the
 *           shape a site pack's attendee table uses, so the same reader
 *           (extension/src/engine/read.ts, readTable) reads it
 *   sheet   a Google Sheet. Its page is drawn on a canvas, so nothing can be
 *           read from it; its CSV export is read instead, with the
 *           organiser's own Google sign-in
 *
 * Pure: no zod and no DOM (the extension bundles this). The API's check of
 * the same shape is in own-list-schema.ts.
 */
import type { AttendeeField, Cell, Find } from "./schema.ts";

export type OwnTable = {
  kind: "table";
  /** CSS selector matching each person's row (header rows left out). */
  row: string;
  cells: Partial<Record<AttendeeField, Cell>>;
  /** The other columns, kept as the person's answers under their heading. */
  answers?: Array<{ label: string; cell: Cell }>;
  /** The list's "Next page" control, when it has more pages. */
  next?: Find;
  maxPages?: number;
};

export type OwnSheet = {
  kind: "sheet";
  /** https://docs.google.com/spreadsheets/d/<id>/export?format=csv&gid=<gid> */
  csvUrl: string;
  /** Regex on the column heading for each field (exact headings, as the organiser confirmed them). */
  columns: Partial<Record<AttendeeField, string>>;
  /** Columns that are not kept as answers. */
  ignore?: string[];
};

export type OwnList = OwnTable | OwnSheet;

/** Fields the organiser can point a column at, in the order the confirm card shows them. */
export const OWN_FIELDS = ["email", "name", "firstName", "lastName", "phone", "ticket", "orderedAt", "status", "ref"] as const satisfies readonly AttendeeField[];
export type OwnField = (typeof OWN_FIELDS)[number];

export const OWN_FIELD_LABELS: Record<OwnField, string> = {
  email: "Email",
  name: "Full name",
  firstName: "First name",
  lastName: "Last name",
  phone: "Phone",
  ticket: "Ticket",
  orderedAt: "Registered on",
  status: "Status",
  ref: "Registration number",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** An address somewhere in the text ("Email: ada@obi.ng"): the page reader takes the address out of such a cell. */
const HAS_EMAIL = /[^\s@:;,<>()"']+@[^\s@]+\.[a-z]{2,}/i;
const PHONE_RE = /^\+?[\d\s().-]{7,20}$/;

/** Headings that name each field, tried in order (case ignored). */
const HEADINGS: Record<OwnField, RegExp> = {
  email: /e-?mail/i,
  firstName: /^(first|given|fore)[\s_-]*name$|^first$/i,
  lastName: /^(last|sur|family)[\s_-]*name$|^surname$|^last$/i,
  name: /^((your|full|attendee|guest|participant|registrant|delegate)[\s_-]*)?names?$|^(name of|full name)/i,
  phone: /phone|mobile|whats\s*app|\btel\b|telephone|contact number|gsm/i,
  ticket: /^ticket|ticket[\s_-]*(type|class|category)|^package$|^tier$|^pass$/i,
  orderedAt: /^(timestamp|date|submitted|registered|created|signed up)|(date|time)[\s_-]*(of\s+)?(registration|submission|sign[\s-]*up)|submitted[\s_-]*(at|on)|registered[\s_-]*(at|on)|created[\s_-]*(at|on)/i,
  status: /^(registration[\s_-]*)?status$/i,
  ref: /^(id|ref|reference|registration[\s_-]*(id|number|no\.?|#)|ticket[\s_-]*(id|number|no\.?|#)|submission[\s_-]*id|entry[\s_-]*id)$/i,
};

/** Headings that mention a name but are not the person's name. */
const NOT_A_PERSON = /company|business|organi[sz]ation|employer|event|user\s*name|username|ticket|school|church|brand|team|file|emergency|next of kin|referr/i;

const share = (values: string[], test: (v: string) => boolean) => {
  const filled = values.filter((v) => v.trim());
  return filled.length ? filled.filter((v) => test(v.trim())).length / filled.length : 0;
};

/**
 * Which column holds which field, from the headings (when there are any)
 * and what the values look like. `headings[i]` may be "" (a list without
 * headings). Returns column indexes; a field is left out when no column
 * fits. Each column is used once.
 */
export function guessColumns(headings: string[], rows: string[][]): Partial<Record<OwnField, number>> {
  const n = Math.max(headings.length, ...rows.map((r) => r.length), 0);
  const column = (i: number) => rows.map((r) => r[i] ?? "");
  const used = new Set<number>();
  const out: Partial<Record<OwnField, number>> = {};
  const take = (field: OwnField, i: number) => {
    out[field] = i;
    used.add(i);
  };
  const free = () => Array.from({ length: n }, (_, i) => i).filter((i) => !used.has(i));
  const head = (i: number) => (headings[i] ?? "").trim();

  // Email: the column whose values are email addresses (a heading alone isn't enough: "Email consent").
  // Cells that are just an address first; then cells with an address in them.
  const emailCols = free().filter((i) => share(column(i), (v) => EMAIL_RE.test(v)) >= 0.6);
  const looseCols = free().filter((i) => share(column(i), (v) => HAS_EMAIL.test(v)) >= 0.6);
  const email = emailCols.find((i) => HEADINGS.email.test(head(i))) ?? emailCols[0] ?? looseCols.find((i) => HEADINGS.email.test(head(i))) ?? looseCols[0];
  if (email !== undefined) take("email", email);

  // By heading, in an order that settles "First name" before "Name".
  for (const field of ["firstName", "lastName", "name", "phone", "ticket", "orderedAt", "status", "ref"] as const) {
    const i = free().find((c) => {
      const h = head(c);
      if (!h || !HEADINGS[field].test(h)) return false;
      if (field === "name" && NOT_A_PERSON.test(h)) return false;
      return true;
    });
    if (i !== undefined) take(field, i);
  }
  // A heading with "name" in it, when nothing better was found ("Name of attendee", "Participant's name").
  if (out.name === undefined && out.firstName === undefined) {
    const i = free().find((c) => /name/i.test(head(c)) && !NOT_A_PERSON.test(head(c)));
    if (i !== undefined) take("name", i);
  }

  // No headings to go by: what the values look like.
  if (out.phone === undefined) {
    const i = free().find((c) => share(column(c), (v) => PHONE_RE.test(v) && v.replace(/\D/g, "").length >= 7) >= 0.8);
    if (i !== undefined) take("phone", i);
  }
  if (out.name === undefined && out.firstName === undefined) {
    const looksLikeName = (v: string) => /^[\p{L}'’.-]+(\s+[\p{L}'’.-]+){1,3}$/u.test(v);
    const i = free().find((c) => share(column(c), looksLikeName) >= 0.7);
    if (i !== undefined) take("name", i);
  }
  return out;
}

/** A label for a column with no heading: "Column 3". */
export const columnLabel = (headings: string[], i: number) => (headings[i] ?? "").trim() || `Column ${i + 1}`;

/**
 * The CSV address of the Google Sheet tab open at `href`, or null when it
 * isn't a Google Sheet. The tab is the #gid= (or ?gid=) of the address; the
 * first tab when there is none.
 */
export function sheetCsvUrl(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.hostname !== "docs.google.com") return null;
  const id = /^\/spreadsheets\/d\/([\w-]{20,})/.exec(url.pathname)?.[1];
  if (!id) return null;
  const gid = /(?:^|[#&?])gid=(\d+)/.exec(url.hash)?.[1] ?? url.searchParams.get("gid") ?? "0";
  return `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=${gid}`;
}

/** "^Email address$" for a heading, so a saved sheet finds the same column again. */
export const exactHeading = (heading: string) => `^${heading.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`;
