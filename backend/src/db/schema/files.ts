/**
 * Uploaded files (pictures): event covers, speaker photos, workspace logos
 * and profile photos.
 *
 * The bytes live in file storage (src/storage: a folder on disk in
 * development, cloud storage later); this table remembers what each file is,
 * who it belongs to and where its bytes are (`key`).
 *
 * A file is served at /api/v1/files/{id} to anyone who has the link: the id
 * is random (about 100 bits), so links can't be guessed. That is what event
 * pages, listings on other platforms and emails need.
 */
import { index, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { user, workspace } from "./auth.ts";

export const files = pgTable(
  "files",
  {
    id: text().primaryKey(), // fil_...
    // The workspace a cover, speaker photo or logo belongs to; null for a profile photo.
    workspaceId: text().references(() => workspace.id, { onDelete: "cascade" }),
    uploadedBy: text().references(() => user.id, { onDelete: "set null" }),
    purpose: text().notNull(), // cover | speaker | logo | avatar
    key: text().notNull(), // where the bytes are in file storage, e.g. "ab/fil_ab12....webp"
    contentType: text().notNull(), // always image/webp today (every upload is re-encoded)
    size: integer().notNull(), // bytes, after re-encoding
    width: integer().notNull(),
    height: integer().notNull(),
    createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  (t) => [index("files_workspace_idx").on(t.workspaceId, t.createdAt)],
);
