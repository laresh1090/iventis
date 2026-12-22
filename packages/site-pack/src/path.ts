/**
 * Reading values out of a listing source by dotted path. No zod here, so the
 * extension can use it without bundling the schemas.
 */
/**
 * Reads a dotted path: get(source, "tickets.0.name").
 * A missing step gives undefined, never an error.
 */
export function readPath(root: unknown, path: string): unknown {
  let cursor: unknown = root;
  for (const step of path.split(".")) {
    if (cursor === null || typeof cursor !== "object") return undefined;
    cursor = (cursor as Record<string, unknown>)[step];
  }
  return cursor;
}

/** null, undefined, "", "   " and [] count as empty. 0 and false do not. */
export function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === "string") return value.trim() === "";
  if (Array.isArray(value)) return value.length === 0;
  return false;
}
