/**
 * Redaction: recordings must never carry secrets. No zod here (the extension
 * bundles this).
 */
// ---------------------------------------------------------------------------

const SECRET_WORDS = /pass(word)?|secret|token|api[-_ ]?key|card|cvv|cvc|otp|one[- ]time|pin\b|iban|account number|sort code|routing/i;

/**
 * The value a recording may keep for a control. Passwords, files, card-like
 * numbers and token-like strings never leave the browser; emails and phone
 * numbers are replaced by a marker that still says what kind of value it was.
 */
export function redactValue(
  control: { kind: string; type?: string | null; name?: string | null; label?: string | null },
  value: string | string[] | boolean | null,
): string | string[] | boolean | null {
  if (value === null || typeof value === "boolean") return value;
  if (control.type === "password" || control.type === "hidden" || control.kind === "file") return null;
  if (SECRET_WORDS.test(`${control.name ?? ""} ${control.label ?? ""}`)) return "[redacted]";
  const one = (v: string): string => {
    const t = v.trim();
    if (/^[\d\s-]{13,23}$/.test(t) && t.replace(/\D/g, "").length >= 13) return "[redacted]"; // card-like
    if (/^[A-Za-z0-9_\-.]{28,}$/.test(t) && /\d/.test(t) && /[A-Za-z]/.test(t)) return "[redacted]"; // token-like
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return "[email]";
    if (/^\+?[\d\s()-]{7,}$/.test(t) && t.replace(/\D/g, "").length >= 7) return "[phone]";
    return v.length > 2000 ? `${v.slice(0, 2000)}…` : v;
  };
  return Array.isArray(value) ? value.map(one) : one(value);
}

