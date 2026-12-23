/**
 * What a form tool sends to an Iventis form link (own source "inbox", D-73),
 * turned into people.
 *
 * Every tool sends a registration its own way. The ones organisers use most
 * are recognised by their shape; anything else is read as "labels and
 * values", which is what WPForms, Gravity Forms, Fluent Forms, Formspree,
 * Netlify Forms, Zapier and Make send:
 *
 *   Typeform   { event_type: "form_response", form_response: { token, submitted_at,
 *                definition: { fields: [{ id, title }] }, answers: [{ field: { id }, type, <type>: value }] } }
 *   Tally      { eventType: "FORM_RESPONSE", data: { responseId, createdAt,
 *                fields: [{ label, type, value, options? }] } }
 *   Jotform    form fields (multipart): submissionID, rawRequest = JSON of
 *                { "q3_fullName": { first, last }, "q4_email": "..." }
 *   anything   an object (or a list of them) of label -> value, nested at most
 *                a few levels ({ data: { email } }, { fields: { ... } }); values
 *                that are lists are joined with ", "
 *
 * Then the person is picked out of the labels: the email (a label with
 * "email" whose value is an address, else the first value that is one), the
 * name (or first and last name), the phone. Everything else the person
 * answered is kept as their answers, under the form's own labels. The
 * tools' own bookkeeping (form ids, IP address, user agent...) is left out.
 */
import { toAttendees, type AttendeeRecord, type RawAttendee } from "@iventis/site-pack";

/** One answer: the form's label for it, and what the person gave. */
type Pair = { label: string; value: string };

/** At most this many people in one delivery. */
export const MAX_PEOPLE_PER_DELIVERY = 50;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Labels that are the tool's bookkeeping, not the person's answers. */
const SYSTEM =
  /^(form[\s_-]*(id|name|title)|formid|webhook[\s_-]*url|event[\s_-]*(id|type)|eventtype|type|slug|ip|ip[\s_-]*address|user[\s_-]*agent|useragent|referr?er|page[\s_-]*url|source[\s_-]*url|url|username|team[\s_-]*id|workspace[\s_-]*id|signature|hidden|token|key|secret|honeypot|g-recaptcha-response|captcha|submit|_.*|pretty|raw[\s_-]*request|form[\s_-]*response|definition|landed[\s_-]*at|calculated|ending|variables)$/i;
/** Labels that carry the submission's own id (the ref that follows the same registration). */
const REF = /^(submission[\s_-]*id|submissionid|response[\s_-]*id|responseid|entry[\s_-]*id|entryid|registration[\s_-]*id|id)$/i;
/** Labels that carry when they registered. */
const WHEN = /^(submitted[\s_-]*at|submission[\s_-]*date|created[\s_-]*at|createdat|date[\s_-]*created|date[\s_-]*submitted|timestamp|created)$/i;

const FIELD_LABELS = {
  firstName: /^(first|given|fore)[\s_-]*name$|^first$/i,
  lastName: /^(last|sur|family)[\s_-]*name$|^surname$|^last$/i,
  name: /^((your|full|attendee|guest|participant|registrant|delegate)[\s_-]*)?name$|^(name of|full name)/i,
  phone: /phone|mobile|whats\s*app|\btel\b|telephone|contact[\s_-]*number|gsm/i,
  ticket: /^ticket|ticket[\s_-]*(type|class|category)|^package$|^tier$|^pass$/i,
} as const;
const NOT_A_PERSON = /company|business|organi[sz]ation|employer|event|user\s*name|school|church|brand|team|file|emergency|next of kin|referr/i;

/** "q3_fullName" -> "Full name", "phone_number" -> "Phone number", "data.email" -> "Email". */
export function humanLabel(key: string): string {
  const last = key.split(".").pop() ?? key;
  const words = last
    .replace(/^q\d+_/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return words ? words[0]!.toUpperCase() + words.slice(1) : key;
}

const text = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(text).filter(Boolean).join(", ");
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    // Name and phone parts (Jotform, Gravity Forms): { first, last } / { full } / { area, phone }
    if ("full" in o) return text(o.full);
    if ("first" in o || "last" in o) return [o.prefix, o.first, o.middle, o.last].map(text).filter(Boolean).join(" ");
    if ("area" in o && "phone" in o) return `${text(o.area)} ${text(o.phone)}`.trim();
    if ("label" in o) return text(o.label);
    if ("labels" in o) return text(o.labels);
    if ("value" in o) return text(o.value);
  }
  return "";
};

/** Label -> value pairs of a plain object, nested objects flattened (at most 3 levels), name parts kept together. */
function flatten(obj: Record<string, unknown>, prefix = "", depth = 0, out: Pair[] = []): Pair[] {
  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const o = value as Record<string, unknown>;
      const isPart = ["full", "first", "last", "area", "label", "labels", "value"].some((k) => k in o);
      if (isPart || depth >= 3) out.push({ label: path, value: text(value) });
      else flatten(o, path, depth + 1, out);
    } else out.push({ label: path, value: text(value) });
  }
  return out;
}

function typeform(body: Record<string, unknown>): Pair[] | null {
  const fr = body.form_response as Record<string, unknown> | undefined;
  if (!fr || !Array.isArray(fr.answers)) return null;
  const fields = ((fr.definition as { fields?: Array<{ id: string; title: string }> } | undefined)?.fields ?? []).reduce<Record<string, string>>((m, f) => {
    m[f.id] = f.title;
    return m;
  }, {});
  const pairs: Pair[] = [];
  if (fr.token) pairs.push({ label: "submission_id", value: text(fr.token) });
  if (fr.submitted_at) pairs.push({ label: "submitted_at", value: text(fr.submitted_at) });
  for (const a of fr.answers as Array<Record<string, unknown>>) {
    const field = a.field as { id?: string; ref?: string } | undefined;
    const label = (field?.id && fields[field.id]) || field?.ref || "Answer";
    const type = text(a.type);
    pairs.push({ label, value: text(a[type === "phone_number" ? "phone_number" : type === "choice" ? "choice" : type === "choices" ? "choices" : type]) });
  }
  return pairs;
}

function tally(body: Record<string, unknown>): Pair[] | null {
  const data = body.data as Record<string, unknown> | undefined;
  if (!data || !Array.isArray(data.fields) || !("eventType" in body || "responseId" in data)) return null;
  const pairs: Pair[] = [];
  if (data.responseId) pairs.push({ label: "submission_id", value: text(data.responseId) });
  if (data.createdAt) pairs.push({ label: "submitted_at", value: text(data.createdAt) });
  for (const f of data.fields as Array<{ label?: string; key?: string; value?: unknown; options?: Array<{ id: string; text: string }> }>) {
    let value = f.value;
    // Choices come as option ids: show their text.
    if (f.options && value !== null && value !== undefined) {
      const ids = Array.isArray(value) ? value : [value];
      value = ids.map((id) => f.options!.find((o) => o.id === id)?.text ?? id);
    }
    pairs.push({ label: f.label || f.key || "Answer", value: text(value) });
  }
  return pairs;
}

function jotform(body: Record<string, unknown>): Pair[] | null {
  if (typeof body.rawRequest !== "string") return null;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(body.rawRequest) as Record<string, unknown>;
  } catch {
    return null;
  }
  const pairs: Pair[] = [];
  if (body.submissionID) pairs.push({ label: "submission_id", value: text(body.submissionID) });
  for (const [key, value] of Object.entries(raw)) {
    if (!/^q\d+_/.test(key)) continue; // Jotform's own keys (slug, event_id, path...)
    pairs.push({ label: humanLabel(key), value: text(value) });
  }
  return pairs;
}

/** The label -> value pairs of one submission, whichever tool sent it. */
export function submissionPairs(body: Record<string, unknown>): Pair[] {
  return (typeform(body) ?? tally(body) ?? jotform(body) ?? flatten(body)).filter((p) => p.value);
}

/** Picks the person out of one submission's pairs. */
export function personFrom(pairs: Pair[]): RawAttendee {
  const fields: RawAttendee["fields"] = {};
  const used = new Set<number>();
  const take = (field: keyof RawAttendee["fields"], i: number) => {
    if (i < 0 || fields[field] !== undefined) return;
    fields[field] = pairs[i]!.value;
    used.add(i);
  };
  const leaf = (p: Pair) => p.label.split(".").pop()!;

  take("email", pairs.findIndex((p) => /e-?mail/i.test(leaf(p)) && EMAIL_RE.test(p.value)));
  take("email", pairs.findIndex((p) => EMAIL_RE.test(p.value)));
  take("ref", pairs.findIndex((p) => REF.test(leaf(p))));
  take("orderedAt", pairs.findIndex((p) => WHEN.test(leaf(p))));
  for (const [field, re] of Object.entries(FIELD_LABELS) as [keyof typeof FIELD_LABELS, RegExp][]) {
    take(
      field,
      pairs.findIndex((p, i) => !used.has(i) && re.test(humanLabel(leaf(p))) && !(field === "name" && NOT_A_PERSON.test(leaf(p)))),
    );
  }
  if (fields.name === undefined && fields.firstName === undefined) {
    take("name", pairs.findIndex((p, i) => !used.has(i) && /name/i.test(leaf(p)) && !NOT_A_PERSON.test(leaf(p))));
  }

  const answers: Record<string, string> = {};
  pairs.forEach((p, i) => {
    if (used.has(i) || SYSTEM.test(leaf(p)) || REF.test(leaf(p)) || WHEN.test(leaf(p))) return;
    const label = /^q\d+_|[_.]|[a-z][A-Z]/.test(p.label) || p.label === p.label.toLowerCase() ? humanLabel(p.label) : p.label;
    if (!(label in answers)) answers[label] = p.value;
  });
  return { fields, answers };
}

/**
 * Everything one delivery holds: the people in it (a form sends one; some
 * tools send a list), checked like any other list (toAttendees). A
 * submission's own id becomes the ref (so a tool sending the same one twice
 * doesn't make two), prefixed so it can't clash with an email.
 */
export function peopleFromDelivery(body: unknown): { attendees: AttendeeRecord[]; skipped: number } {
  const items = (Array.isArray(body) ? body : [body]).filter((b): b is Record<string, unknown> => !!b && typeof b === "object").slice(0, MAX_PEOPLE_PER_DELIVERY);
  const raws = items.map((item) => {
    const raw = personFrom(submissionPairs(item));
    if (raw.fields.ref) raw.fields.ref = `sub:${raw.fields.ref}`;
    return raw;
  });
  const { attendees, skipped } = toAttendees(raws, {});
  return { attendees, skipped: skipped.length };
}
