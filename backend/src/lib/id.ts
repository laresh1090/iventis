/**
 * Ids for our own tables: a short prefix that says what the id is, then 20
 * random characters. Example: "evt_3k9x2m7qa1b8c4d6e0fz".
 *
 * Why a prefix: an id seen in a log, URL or support message tells you at once
 * which table it belongs to. Why random (not 1, 2, 3...): nobody can guess
 * other ids or count how many events exist.
 */
import { randomBytes } from "node:crypto";

const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

export type IdPrefix = "evt" | "tkt" | "agd" | "spk" | "con" | "reg" | "scn" | "fil" | "ord" | "ext" | "lst" | "lac" | "rec" | "pat" | "own" | "pck" | "pcr" | "aik" | "aic" | "ivn" | "job";

export function newId(prefix: IdPrefix): string {
  const bytes = randomBytes(20);
  let out = "";
  // 36 does not divide 256 evenly; dropping bytes >= 252 keeps every character equally likely.
  for (const b of bytes) if (b < 252) out += ALPHABET[b % 36];
  while (out.length < 20) {
    const [b] = randomBytes(1);
    if (b! < 252) out += ALPHABET[b! % 36];
  }
  return `${prefix}_${out}`;
}

/**
 * A secret that must be unguessable, e.g. the ticket code behind a guest's QR
 * code: 18 random bytes (144 bits) as 24 URL-safe characters.
 */
export function newSecret(): string {
  return randomBytes(18).toString("base64url");
}
