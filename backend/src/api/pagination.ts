/**
 * Cursor pagination: `?limit=50&cursor=...` -> `{ data: [...], nextCursor }`.
 *
 * Why cursors instead of page numbers: with "page 3" a row added while you
 * read shifts everything and you see duplicates; a cursor says "continue after
 * this exact row", so lists stay correct and fast however long they get.
 *
 * Lists are ordered by (created_at, id). The cursor is the last row's pair,
 * encoded as URL-safe base64. Clients must treat it as an opaque string.
 */
import { and, eq, gt, lt, or, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { z } from "zod";
import { errors } from "./errors.ts";

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

/** Query schema for every list endpoint. Extend it with filters as needed. */
export const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
  cursor: z.string().max(200).optional(),
});
export type PageQuery = z.infer<typeof pageQuery>;

/** Response schema for a list of `item`. */
export function pageOf<T extends z.ZodType>(item: T) {
  return z.object({ data: z.array(item), nextCursor: z.string().nullable() });
}

type Cursor = { createdAt: Date; id: string };

export function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify([createdAt.toISOString(), id])).toString("base64url");
}

export function decodeCursor(cursor: string | undefined): Cursor | null {
  if (!cursor) return null;
  try {
    const [iso, id] = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as [unknown, unknown];
    const createdAt = new Date(String(iso));
    if (typeof id !== "string" || Number.isNaN(createdAt.getTime())) throw new Error("bad cursor");
    return { createdAt, id };
  } catch {
    throw errors.invalidInput("The cursor is not valid. Start again without it.", { field: "cursor" });
  }
}

/** WHERE condition "comes after the cursor" for a (createdAt, id) ordering. */
export function afterCursor(createdAt: PgColumn, id: PgColumn, cursor: Cursor | null): SQL | undefined {
  if (!cursor) return undefined;
  return or(gt(createdAt, cursor.createdAt), and(eq(createdAt, cursor.createdAt), gt(id, cursor.id)));
}

/** The same for lists ordered newest first: (createdAt desc, id desc). */
export function beforeCursor(createdAt: PgColumn, id: PgColumn, cursor: Cursor | null): SQL | undefined {
  if (!cursor) return undefined;
  return or(lt(createdAt, cursor.createdAt), and(eq(createdAt, cursor.createdAt), lt(id, cursor.id)));
}

/**
 * Builds the page from rows fetched with `limit + 1`: the extra row only
 * tells us whether another page exists.
 */
export function toPage<Row, Item>(
  rows: Row[],
  limit: number,
  cursorOf: (row: Row) => { createdAt: Date; id: string },
  map: (row: Row) => Item,
): { data: Item[]; nextCursor: string | null } {
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows.at(-1);
  const next = hasMore && last ? cursorOf(last) : null;
  return { data: pageRows.map(map), nextCursor: next ? encodeCursor(next.createdAt, next.id) : null };
}
