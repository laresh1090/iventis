/**
 * Encrypting secrets organisers give us (their Paystack secret key; Brevo later)
 * before they go into the database: AES-256-GCM with ENCRYPTION_KEY.
 *
 * Stored form: "v1.<iv>.<tag>.<ciphertext>" (base64url parts). GCM also checks
 * the data wasn't changed: a tampered value fails to decrypt instead of
 * returning garbage. The "v1" lets us move to a new key or method later
 * without guessing how an old value was stored.
 *
 * A database copy alone (a backup, a leaked dump) is not enough to use the
 * keys: ENCRYPTION_KEY lives only in the server's settings.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { env } from "../env.ts";
import { AppError } from "../api/errors.ts";

function key(): Buffer {
  const raw = env.ENCRYPTION_KEY ? Buffer.from(env.ENCRYPTION_KEY, "base64") : null;
  if (!raw || raw.length !== 32) {
    // Our setup problem, not the caller's: logged, and a 500 with a plain message.
    console.error("[secrets] ENCRYPTION_KEY is missing or not 32 bytes of base64 (see .env.example).");
    throw new AppError(500, "encryption_not_configured", "Connecting accounts isn't set up on this server yet.");
  }
  return raw;
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), data].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

export function decryptSecret(stored: string): string {
  const [version, iv, tag, data] = stored.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Unknown secret format");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
