/**
 * What a door phone keeps on itself, so check-in carries on without a
 * connection and nothing is lost if the page is closed:
 *   roster:<eventId>  the guest list with ticket fingerprints, and its asOf
 *   queue:<eventId>   scans not yet confirmed by the server, oldest first
 *
 * Stored in IndexedDB (one small key/value store). When IndexedDB isn't
 * available (some private-browsing modes), everything still works in memory
 * for as long as the page stays open.
 */
import type { Roster, RosterGuest } from "@iventis/backend/schemas/checkin";

const DB = "iventis-door";
const STORE = "kv";

let opening: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  opening ??= new Promise((resolve) => {
    if (typeof indexedDB === "undefined") return resolve(null);
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
  return opening;
}

const memory = new Map<string, unknown>();

export async function load<T>(key: string): Promise<T | undefined> {
  const db = await open();
  if (!db) return memory.get(key) as T | undefined;
  return new Promise((resolve) => {
    const req = db.transaction(STORE).objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => resolve(memory.get(key) as T | undefined);
  });
}

export async function save(key: string, value: unknown): Promise<void> {
  memory.set(key, value);
  const db = await open();
  if (!db) return;
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

/** A scan waiting to be sent. `local` is what the phone showed, to compare with the server's answer. */
export type QueuedScan = {
  key: string;
  code?: string;
  guestId?: string;
  scannedAt: string;
  gate: string | null;
  local: "checked_in" | "already_in" | "cancelled" | "unknown";
  name: string | null;
};

export type StoredRoster = { asOf: string; guests: RosterGuest[] };

/** Merges a roster reply into what is stored: a full list replaces it, changes update by id. */
export function mergeRoster(stored: StoredRoster | undefined, reply: Roster): StoredRoster {
  if (reply.full || !stored) return { asOf: reply.asOf, guests: reply.guests };
  const byId = new Map(stored.guests.map((g) => [g.id, g]));
  for (const g of reply.guests) byId.set(g.id, g);
  return { asOf: reply.asOf, guests: [...byId.values()] };
}

/** SHA-256 of a ticket code as base64url, the same fingerprint the roster carries. Null without Web Crypto (plain http). */
export async function fingerprint(code: string): Promise<string | null> {
  if (typeof crypto === "undefined" || !crypto.subtle) return null;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)));
  let binary = "";
  for (const b of digest) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A unique key for a scan (crypto.randomUUID needs https; fall back to random digits). */
export function scanKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    try {
      return crypto.randomUUID();
    } catch {
      // not a secure context
    }
  }
  return `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}
