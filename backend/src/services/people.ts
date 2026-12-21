/**
 * Shared by the guest and contact services: saving people as contacts, and
 * reading people from a CSV file.
 *
 *   upsertContacts()  creates new contacts and fills in empty details of known
 *                     ones; existing details and names are never overwritten (D-30).
 *   readPeopleCsv()   finds the columns by header name, validates each row and
 *                     explains every skipped row with its spreadsheet row number.
 *   withDryRun()      runs an import in a transaction and, for a dry run, rolls
 *                     it back while still returning the result (D-32).
 */
import { sql } from "drizzle-orm";
import { db } from "../db/client.ts";
import { contacts } from "../db/schema/index.ts";
import { errors } from "../api/errors.ts";
import { parseCsv } from "../lib/csv.ts";
import { newId } from "../lib/id.ts";
import { MAX_IMPORT_ROWS, normaliseEmail, type GuestSource, type ImportColumns } from "../schemas/guest.ts";
import type { Tx } from "./events.ts";

export type ContactInput = {
  email: string;
  name: string;
  phone?: string | null;
  company?: string | null;
  jobTitle?: string | null;
  city?: string | null;
  tags?: string[];
};

/**
 * Creates the contacts that don't exist yet and fills in empty details of
 * those that do. New tags are added to existing ones. Returns email → { id, created }.
 */
export async function upsertContacts(tx: Tx, workspaceId: string, people: ContactInput[], source: GuestSource) {
  const out = new Map<string, { id: string; created: boolean }>();
  // 500 rows per statement keeps us far below Postgres's 65,535 parameter limit.
  for (let i = 0; i < people.length; i += 500) {
    const chunk = people.slice(i, i + 500);
    const rows = await tx
      .insert(contacts)
      .values(
        chunk.map((p) => ({
          id: newId("con"),
          workspaceId,
          email: p.email,
          name: p.name,
          phone: p.phone ?? null,
          company: p.company ?? null,
          jobTitle: p.jobTitle ?? null,
          city: p.city ?? null,
          tags: p.tags ?? [],
          firstSource: source,
        })),
      )
      .onConflictDoUpdate({
        target: [contacts.workspaceId, contacts.email],
        set: {
          phone: sql`coalesce(${contacts.phone}, excluded.phone)`,
          company: sql`coalesce(${contacts.company}, excluded.company)`,
          jobTitle: sql`coalesce(${contacts.jobTitle}, excluded.job_title)`,
          city: sql`coalesce(${contacts.city}, excluded.city)`,
          // Union of the old and new tags, without repeats.
          tags: sql`array(select distinct unnest(${contacts.tags} || excluded.tags))`,
          updatedAt: sql`now()`,
        },
      })
      // xmax = 0 only for a row this statement inserted (a Postgres detail).
      .returning({ id: contacts.id, email: contacts.email, created: sql<boolean>`(xmax = 0)` });
    for (const r of rows) out.set(r.email, { id: r.id, created: r.created });
  }
  return out;
}

// ---------------------------------------------------------------- reading a CSV of people

/** Header names we recognise, after lower-casing and removing spaces, dashes and underscores. */
const HEADER_ALIASES: Record<keyof ImportColumns, string[]> = {
  email: ["email", "emailaddress", "mail", "attendeeemail"],
  name: ["name", "fullname", "attendeename", "guestname", "attendee", "guest"],
  firstName: ["firstname", "first", "givenname"],
  lastName: ["lastname", "last", "surname", "familyname"],
  phone: ["phone", "phonenumber", "mobile", "mobilephone", "cellphone", "tel", "telephone", "whatsapp"],
  company: ["company", "companyname", "organisation", "organization", "employer"],
  jobTitle: ["jobtitle", "title", "role", "position"],
  city: ["city", "town", "location"],
  ticket: ["ticket", "tickettype", "ticketname", "tickettier", "tier"],
};

const normaliseHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Finds the column index for each field from the header row. */
function mapColumns(header: string[]) {
  const keys = header.map(normaliseHeader);
  const index = {} as Record<keyof ImportColumns, number>;
  const columns = {} as ImportColumns;
  for (const field of Object.keys(HEADER_ALIASES) as (keyof ImportColumns)[]) {
    const i = keys.findIndex((k) => HEADER_ALIASES[field].includes(k));
    index[field] = i;
    columns[field] = i >= 0 ? header[i]!.trim() : null;
  }
  return { index, columns };
}

export type PersonRow = ContactInput & { row: number; ticket: string };
export type Skipped = { row: number; reason: string };

/**
 * Reads people from CSV text. Rows are skipped, with a reason, when the email
 * is missing or invalid, repeats an earlier row, or fails `check` (e.g. an
 * unknown ticket name). Row numbers are as a spreadsheet shows them (header = 1).
 * Throws 422 for an empty file, too many rows or no email column.
 */
export function readPeopleCsv(csv: string, check?: (person: PersonRow) => string | null) {
  const [header, ...dataRows] = parseCsv(csv);
  if (!header) throw errors.businessRule("empty_file", "The file has no rows.");
  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw errors.businessRule(
      "too_many_rows",
      `The file has ${dataRows.length} rows; import at most ${MAX_IMPORT_ROWS} at a time.`,
    );
  }
  const { index, columns } = mapColumns(header);
  if (index.email < 0) {
    throw errors.businessRule("no_email_column", "We couldn't find an email column. Name it \"Email\".", {
      headers: header.map((h) => h.trim()),
    });
  }

  const skipped: Skipped[] = [];
  const seen = new Map<string, number>(); // email -> first row number
  const people: PersonRow[] = [];
  const cell = (row: string[], i: number) => (i >= 0 ? (row[i] ?? "").trim() : "");

  dataRows.forEach((cells, n) => {
    const row = n + 2;
    const rawEmail = cell(cells, index.email);
    const email = normaliseEmail(rawEmail);
    if (!rawEmail) return skipped.push({ row, reason: "No email" });
    if (!email) return skipped.push({ row, reason: `"${rawEmail.slice(0, 60)}" is not a valid email` });
    if (seen.has(email)) return skipped.push({ row, reason: `Same email as row ${seen.get(email)}` });
    const name =
      cell(cells, index.name) ||
      [cell(cells, index.firstName), cell(cells, index.lastName)].filter(Boolean).join(" ") ||
      email.split("@")[0]!;
    const person: PersonRow = {
      row,
      email,
      name: name.slice(0, 120),
      phone: cell(cells, index.phone).slice(0, 40) || null,
      company: cell(cells, index.company).slice(0, 120) || null,
      jobTitle: cell(cells, index.jobTitle).slice(0, 120) || null,
      city: cell(cells, index.city).slice(0, 120) || null,
      ticket: cell(cells, index.ticket),
    };
    const problem = check?.(person);
    if (problem) return skipped.push({ row, reason: problem });
    seen.set(email, row);
    people.push(person);
  });

  return { rows: dataRows.length, columns, people, skipped };
}

// ---------------------------------------------------------------- dry runs

/** Thrown inside the transaction to undo a dry run; carries the result out. */
class DryRunDone<T> {
  readonly result: T;
  constructor(result: T) {
    this.result = result;
  }
}

/**
 * Runs `work` in a transaction. For a dry run the transaction is rolled back
 * after `work` finishes, and its result is returned anyway; so a preview's
 * numbers are exactly what the real run would do.
 */
export async function withDryRun<T>(dryRun: boolean, work: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await db.transaction(async (tx) => {
      const result = await work(tx);
      if (dryRun) throw new DryRunDone(result);
      return result;
    });
  } catch (err) {
    if (err instanceof DryRunDone) return err.result as T;
    throw err;
  }
}
