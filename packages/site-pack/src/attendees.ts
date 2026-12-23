/**
 * Reading guests back from a platform (two-way listing, D-72): turning what
 * the platform shows (a CSV export, or rows of a table) into attendee
 * records Iventis can save.
 *
 * Pure functions, no zod and no DOM, so the extension bundles stay small and
 * everything here is tested in plain Node (tests/attendees.test.ts). The DOM
 * part (finding rows and cells on the page, pressing "Next") lives in the
 * extension: extension/src/engine/read.ts.
 *
 * The flow:
 *   CSV text ──rowsFromCsv──▶ RawAttendee[] ─┐
 *   table rows (extension) ─▶ RawAttendee[] ─┴─toAttendees──▶ AttendeeRecord[] + skipped
 */
import type { AttendeeField, AttendeesRule } from "./schema.ts";

export const ATTENDEE_STATUSES = ["attending", "cancelled", "refunded"] as const;
export type AttendeeStatus = (typeof ATTENDEE_STATUSES)[number];

/** One person as read from the platform, before it is checked. */
export type RawAttendee = {
  fields: Partial<Record<AttendeeField, string>>;
  /** The organiser's own questions: { "Company": "Paystack", "Dietary needs": "None" }. */
  answers: Record<string, string>;
};

/** One person, ready to send to Iventis (POST .../listings/{platform}/attendees). */
export type AttendeeRecord = {
  /** The platform's id for this attendee, or "<order>:<email>", or the email: what follows the same person between reads. */
  ref: string;
  name: string;
  /** Lower-case. */
  email: string;
  phone: string | null;
  ticket: string | null;
  /** ISO 8601, or null when the platform's date couldn't be read. */
  orderedAt: string | null;
  /** In the smallest unit (kobo, cents); 0 for free; null when not shown. */
  amountPaid: number | null;
  /** ISO code when the platform shows one ("NGN"); else null (the event's currency is used). */
  currency: string | null;
  status: AttendeeStatus;
  answers: Record<string, string>;
};

export type SkippedAttendee = { row: number; reason: string };

/** Limits, kept in step with the API's checks (backend/src/schemas/extension.ts). */
export const ATTENDEE_LIMITS = { ref: 200, name: 200, phone: 40, ticket: 120, answers: 40, answerLabel: 120, answerValue: 1000 } as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Whitespace squeezed to single spaces, trimmed. */
export const squeeze = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

/** The attendee page's address for one event: urlTemplate with {{id}} replaced. */
export function attendeesUrl(rule: Pick<AttendeesRule, "urlTemplate">, externalId: string): string {
  return rule.urlTemplate.replace("{{id}}", encodeURIComponent(externalId));
}

/** The event's id on the platform, read from an attendee page's address with idPattern (or null). */
export function attendeePageId(rule: Pick<AttendeesRule, "idPattern">, href: string): string | null {
  if (!rule.idPattern) return null;
  try {
    return new RegExp(rule.idPattern).exec(href)?.[1] ?? null;
  } catch {
    return null;
  }
}

/**
 * "₦4,500.00" -> 450000, "$12" -> 1200, "Free" / "0" -> 0, "" -> null.
 * The amount is taken as the main unit (naira, dollars) and turned into the
 * smallest (kobo, cents). A comma followed by exactly two digits at the end
 * ("4.500,00") is read as the decimal comma some countries use.
 */
export function parseMoneyMinor(text: string | null | undefined): number | null {
  const s = squeeze(text);
  if (!s) return null;
  if (/^(free|gratis|complimentary|comp|—|-|n\/a)$/i.test(s)) return 0;
  let digits = s.replace(/[^\d.,-]/g, "");
  if (!/\d/.test(digits)) return null;
  if (/,\d{2}$/.test(digits) && !/\.\d{2}$/.test(digits)) digits = digits.replace(/\./g, "").replace(",", ".");
  else digits = digits.replace(/,/g, "");
  const value = Number.parseFloat(digits);
  if (!Number.isFinite(value)) return null;
  return Math.round(Math.abs(value) * 100);
}

/** A three-letter currency code in the text ("NGN 4,500", "4500 USD"), else from a symbol (₦ $ £ €), else null. */
export function currencyOf(text: string | null | undefined): string | null {
  const s = squeeze(text);
  const code = /\b([A-Z]{3})\b/.exec(s)?.[1];
  if (code) return code;
  const symbols: Record<string, string> = { "₦": "NGN", "£": "GBP", "€": "EUR", "₵": "GHS", KSh: "KES", R: "ZAR", $: "USD" };
  for (const [sym, iso] of Object.entries(symbols)) {
    if (sym.length === 1 ? s.includes(sym) : s.startsWith(sym)) return iso;
  }
  return null;
}

/** Any date the browser can read -> ISO 8601; "22/12/2026" (day first) too. Null when it can't be read. */
export function parseWhen(text: string | null | undefined): string | null {
  const s = squeeze(text);
  if (!s) return null;
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[ ,T]+(\d{1,2}):(\d{2}))?/.exec(s);
  if (dmy && Number(dmy[1]) > 12) {
    const [, d, m, y, hh = "0", mm = "0"] = dmy;
    const at = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm));
    return Number.isNaN(at.getTime()) ? null : at.toISOString();
  }
  const at = new Date(s.replace(/\s+at\s+/i, " "));
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
}

/** The platform's status word -> attending / cancelled / refunded (refunded is checked first: a refund is also a cancellation). */
export function statusOf(text: string | null | undefined, rule: AttendeesRule["status"]): AttendeeStatus {
  const s = squeeze(text);
  if (!s) return "attending";
  const refunded = rule?.refunded ?? "refund";
  const cancelled = rule?.cancelled ?? "cancel|void|declin|removed";
  if (new RegExp(refunded, "i").test(s)) return "refunded";
  if (new RegExp(cancelled, "i").test(s)) return "cancelled";
  return "attending";
}

/**
 * Checks and tidies the people read from one platform. Rows without a usable
 * email are skipped (with the row number and why); a person seen twice keeps
 * their last row (a later page of the list is newer).
 */
export function toAttendees(raws: RawAttendee[], rule: Pick<AttendeesRule, "status">): { attendees: AttendeeRecord[]; skipped: SkippedAttendee[] } {
  const byRef = new Map<string, AttendeeRecord>();
  const skipped: SkippedAttendee[] = [];
  raws.forEach((raw, i) => {
    const row = i + 1;
    const f = raw.fields;
    const email = squeeze(f.email).toLowerCase();
    if (!email) return skipped.push({ row, reason: "No email" });
    if (email.length > 254 || !EMAIL_RE.test(email)) return skipped.push({ row, reason: `"${cut(email, 60)}" isn't an email address` });
    const name = squeeze(f.name) || squeeze(`${f.firstName ?? ""} ${f.lastName ?? ""}`) || email.split("@")[0]!;
    const orderRef = squeeze(f.orderRef);
    const ref = squeeze(f.ref) || (orderRef ? `${orderRef}:${email}` : email);
    const answers: Record<string, string> = {};
    for (const [label, value] of Object.entries(raw.answers)) {
      const l = cut(squeeze(label), ATTENDEE_LIMITS.answerLabel);
      const v = cut(squeeze(value), ATTENDEE_LIMITS.answerValue);
      if (l && v && Object.keys(answers).length < ATTENDEE_LIMITS.answers) answers[l] = v;
    }
    const money = f.amountPaid ?? "";
    const record: AttendeeRecord = {
      ref: cut(ref, ATTENDEE_LIMITS.ref),
      name: cut(name, ATTENDEE_LIMITS.name),
      email,
      phone: cut(squeeze(f.phone), ATTENDEE_LIMITS.phone) || null,
      ticket: cut(squeeze(f.ticket), ATTENDEE_LIMITS.ticket) || null,
      orderedAt: parseWhen(f.orderedAt),
      amountPaid: parseMoneyMinor(money),
      currency: (squeeze(f.currency).toUpperCase().match(/^[A-Z]{3}$/)?.[0] ?? currencyOf(money)) || null,
      status: statusOf(f.status, rule.status),
      answers,
    };
    byRef.delete(record.ref); // keep insertion order = the last time we saw them
    byRef.set(record.ref, record);
  });
  return { attendees: [...byRef.values()], skipped };
}

// ---------------------------------------------------------------------------
// CSV exports
// ---------------------------------------------------------------------------

/**
 * Reads CSV text (RFC 4180: quoted fields, "" inside quotes, new lines inside
 * quotes, \r\n or \n). A byte-order mark at the start is dropped. Empty lines
 * are skipped. Separator: comma, or semicolon when the header has more of them.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.slice(0, src.search(/\r?\n|$/));
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((v) => v.trim())) rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v.trim())) rows.push(row);
  return rows;
}

/**
 * The people in a platform's CSV export, using the pack's column rules.
 * Throws an Error people can read when the file has no rows or no email column.
 */
export function rowsFromCsv(csv: string, rule: NonNullable<AttendeesRule["export"]>): RawAttendee[] {
  const [header, ...rows] = parseCsv(csv);
  if (!header) throw new Error("The export is empty.");
  const heads = header.map((h) => squeeze(h));
  const used = new Set<number>();
  const index: Partial<Record<AttendeeField, number>> = {};
  for (const [field, pattern] of Object.entries(rule.columns) as [AttendeeField, string][]) {
    const re = new RegExp(pattern, "i");
    const i = heads.findIndex((h, n) => !used.has(n) && re.test(h));
    if (i >= 0) {
      index[field] = i;
      used.add(i);
    }
  }
  if (index.email === undefined) throw new Error("The export has no email column the site pack recognises.");
  const ignored = (rule.ignore ?? []).map((p) => new RegExp(p, "i"));
  const answerCols: number[] =
    rule.answers === "rest"
      ? heads.map((_, i) => i).filter((i) => !used.has(i) && heads[i] && !ignored.some((re) => re.test(heads[i]!)))
      : (rule.answers ?? []).flatMap((p) => {
          const re = new RegExp(p, "i");
          return heads.map((h, i) => (!used.has(i) && re.test(h) ? i : -1)).filter((i) => i >= 0);
        });
  return rows.map((cells) => {
    const fields: RawAttendee["fields"] = {};
    for (const [field, i] of Object.entries(index) as [AttendeeField, number][]) fields[field] = cells[i] ?? "";
    const answers: Record<string, string> = {};
    for (const i of answerCols) if (cells[i]?.trim()) answers[heads[i]!] = cells[i]!;
    return { fields, answers };
  });
}
