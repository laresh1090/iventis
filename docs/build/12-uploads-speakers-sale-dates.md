# 12. Pictures (uploads), speakers, ticket sale dates and workspace defaults

**Goal:** finish the event builder and the Settings basics:
- organisers upload their own **event cover** instead of only picking from our library;
- the **Speakers & hosts** section is saved (name, role, bio, photo) instead of showing demo people;
- each ticket type can have **sale dates** (when it goes on sale, when sales stop);
- **Settings › Your profile**: everyone can change their name and profile photo;
- **Settings › Workspace**: organisers can upload a logo and set the workspace's name, **default time zone** and **default currency**. New events start with them, and the dashboard counts days in that time zone (this replaces D-43's "newest event's time zone").

**Time:** about 4–5 hours.

**Before you start:** guide 11 is done, `npm test` passes (106 tests) and `npm run db:seed` works.

## What you will build

```
Browser picks a picture
   │  fetch(url, { method, body: file, headers: { "Content-Type": file.type } })   raw bytes, not a form
   ▼
POST /api/v1/files?purpose=cover|speaker     PUT /api/v1/me/avatar     PUT /api/v1/workspaces/current/logo
   │
   ▼
readUpload(request)   stops reading after 10 MB (413)
processImage(bytes)   sharp: real picture? (415) big enough? (422) turn upright, resize, re-encode as WebP
storage.put(key)      bytes → a folder on disk (FILE_STORAGE_DIR, default ../storage)
files table           one row: id, workspace, purpose, key, size, width, height
   │
   ▼
{ id: "fil_…", ref: "file:fil_…", url: "/api/v1/files/fil_…" }
   │
   ├─ event cover:      PATCH /events/{id} { cover: "file:fil_…" }
   ├─ speaker photo:    PATCH /events/{id} { speakers: [{ …, photo: "file:fil_…" }] }
   ├─ profile photo:    user.image = "/api/v1/files/fil_…"     (set by the endpoint itself)
   └─ workspace logo:   workspace.logo = "/api/v1/files/fil_…"  (set by the endpoint itself)

GET /api/v1/files/{id}   public, cached for a year, served with nosniff + a "sandbox" CSP
```

Words used in this guide:
- **File storage:** where the bytes of uploaded files live. In development it is a folder on your disk. In production it will be cloud storage (S3-compatible) — only one file (`backend/src/storage/index.ts`) changes then.
- **Ref:** how an event points at an upload: `"file:fil_…"`. The event stores the ref, not a URL, so the server can check the file belongs to the same workspace, and the address can change later without touching events.
- **Re-encoding:** decoding the picture and saving it again as a new WebP file. This throws away everything except the pixels: camera metadata, the GPS position many phones write into photos, and anything hidden in the file.
- **Sale window:** a ticket's `salesStart` and `salesEnd`. Empty start = on sale from publishing; empty end = until the event ends.
- **Sale state:** `scheduled` (not open yet), `on_sale`, `sold_out` or `ended`, worked out from the window, the quantity and the clock.

Decisions for this guide: D-46 to D-50 in `DECISIONS.md`.

---

## Step 1: Install sharp

sharp is the picture library Next.js itself uses to resize images, so it is already in `node_modules` (as an optional package of Next). The backend now uses it directly, so it must be a real dependency of `backend/`.

`npm i sharp -w backend` may fail with `Cannot read properties of null (reading 'location')` (an npm bug with workspaces). If it does, add the line by hand and run a plain install:

1. In `backend/package.json`, under `"dependencies"`, add `"sharp": "^0.35.6",` (keep the list in alphabetical order, after `"pg"`).
2. In the project root run `npm install`.
3. Check it works: `node -e "console.log(require('sharp').versions.sharp)"` prints `0.35.6`.

`package-lock.json` changes: sharp and two of its helpers lose `"optional": true`.

## Step 2: Tables and columns

### The `files` table (new file)

```ts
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
```

Add it to `backend/src/db/schema/index.ts`: `export * from "./files.ts";`

### The `speakers` table

Added at the end of `backend/src/db/schema/events.ts` (it belongs to an event, like agenda items). The comment on `cover` changes too: a cover is now `"library:<name>"` or `"file:<fil_id>"`.

```ts
/**
 * Events and what belongs to one event: ticket types and agenda items.
 *
 * Every row carries workspace_id, and every query filters by it, so one
 * workspace can never see another's events (see services/events.ts).
 *
 * Times: starts_at / ends_at are exact moments (timestamptz, stored in UTC).
 * `timezone` (e.g. "Africa/Lagos") says how to show them to people.
 * Money: price_minor is an integer in the smallest unit (kobo, cents), with
 * the event's `currency` (D-10).
 */
import { sql } from "drizzle-orm";
import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { user, workspace } from "./auth.ts";

const timestamps = {
  createdAt: timestamp({ withTimezone: true, precision: 3 }).notNull().defaultNow(),
  updatedAt: timestamp({ withTimezone: true, precision: 3 })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/** What the registration form asks, besides name and email (always asked). */
export type RegistrationForm = { phone: boolean; company: boolean };

export const events = pgTable(
  "events",
  {
    id: text().primaryKey(), // evt_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    // Basics
    title: text().notNull(),
    slug: text().notNull(), // unique inside one workspace; used in public page URLs
    category: text(), // conference | meetup | workshop | concert | party | panel
    format: text().notNull().default("in_person"), // in_person | online | hybrid
    summary: text(),
    description: text(),
    tags: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    // Date and time
    startsAt: timestamp({ withTimezone: true, precision: 3 }),
    endsAt: timestamp({ withTimezone: true, precision: 3 }),
    timezone: text().notNull().default("Africa/Lagos"),
    // Location
    venueName: text(),
    address: text(),
    city: text(),
    onlineUrl: text(), // only sent to registered guests
    // Tickets
    currency: text().notNull().default("NGN"),
    showTicketsLeft: boolean().notNull().default(true),
    absorbFees: boolean().notNull().default(false),
    // Media: "library:<name>" for a picture from our library, or "file:<fil_id>" for an upload
    cover: text(),
    registrationForm: jsonb()
      .$type<RegistrationForm>()
      .notNull()
      .default({ phone: true, company: true }),
    // Where the organiser wants it listed (the extension uses this in Phase 2)
    platforms: text()
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    // Lifecycle
    status: text().notNull().default("draft"), // draft | published | archived
    publishedAt: timestamp({ withTimezone: true, precision: 3 }),
    createdBy: text().references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("events_workspace_slug_idx").on(t.workspaceId, t.slug),
    index("events_workspace_created_idx").on(t.workspaceId, t.createdAt, t.id),
    index("events_workspace_starts_idx").on(t.workspaceId, t.startsAt),
  ],
);

export const ticketTypes = pgTable(
  "ticket_types",
  {
    id: text().primaryKey(), // tkt_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    name: text().notNull(),
    priceMinor: integer().notNull().default(0), // 0 = free
    capacity: integer(), // null = unlimited
    salesStart: timestamp({ withTimezone: true, precision: 3 }),
    salesEnd: timestamp({ withTimezone: true, precision: 3 }),
    position: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [index("ticket_types_event_idx").on(t.eventId, t.position)],
);

export const agendaItems = pgTable(
  "agenda_items",
  {
    id: text().primaryKey(), // agd_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    time: text(), // "18:45", local to the event's time zone
    title: text().notNull(),
    position: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [index("agenda_items_event_idx").on(t.eventId, t.position)],
);

/**
 * Speakers and hosts shown on the event page ("Speakers & hosts" in the builder).
 * `photo` is "file:<fil_id>" (an uploaded picture of this workspace) or null.
 */
export const speakers = pgTable(
  "speakers",
  {
    id: text().primaryKey(), // spk_...
    workspaceId: text()
      .notNull()
      .references(() => workspace.id, { onDelete: "cascade" }),
    eventId: text()
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    name: text().notNull(),
    role: text(), // "VP Product, Paystack" or "Host · Lagos Founders"
    bio: text(),
    photo: text(),
    position: integer().notNull().default(0),
    ...timestamps,
  },
  (t) => [index("speakers_event_idx").on(t.eventId, t.position)],
);
```

### Workspace time zone and currency

The `workspace` table belongs to Better Auth, and `backend/src/db/schema/auth.ts` is **generated** — never edit it by hand. Instead:

1. In `backend/src/auth/auth.ts`, inside `organization({ schema: { organization: { additionalFields: { … } } } })`, next to `brandColor`, add:

```ts
// Defaults for new events and the dashboard's days. Changed only through
// PATCH /api/v1/workspaces/current (validated there), so not settable via auth.
timezone: { type: "string", required: false, defaultValue: "Africa/Lagos", input: false },
currency: { type: "string", required: false, defaultValue: "NGN", input: false },
```

`input: false` means Better Auth's own endpoints (`/api/v1/auth/organization/update`) won't accept these fields; only our API, which validates the time zone and currency, can change them.

2. Regenerate: `npm run auth:generate -w backend`. The only change in `auth.ts` should be two new lines in `workspace`:

```ts
  timezone: text("timezone").default("Africa/Lagos"),
  currency: text("currency").default("NGN"),
```

### New id prefixes

In `backend/src/lib/id.ts`, `IdPrefix` gains `"spk"` (speakers) and `"fil"` (files):

```ts
export type IdPrefix = "evt" | "tkt" | "agd" | "spk" | "con" | "reg" | "scn" | "fil";
```

### The migration

From `backend/`: `npx drizzle-kit generate --name files_speakers_workspace_defaults`. It writes `0005_files_speakers_workspace_defaults.sql`. Then add the data step at the end by hand (below the last generated line), so existing workspaces keep the time zone the dashboard used until now:

```sql
CREATE TABLE "speakers" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"event_id" text NOT NULL,
	"name" text NOT NULL,
	"role" text,
	"bio" text,
	"photo" text,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "files" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text,
	"uploaded_by" text,
	"purpose" text NOT NULL,
	"key" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "timezone" text DEFAULT 'Africa/Lagos';--> statement-breakpoint
ALTER TABLE "workspace" ADD COLUMN "currency" text DEFAULT 'NGN';--> statement-breakpoint
ALTER TABLE "speakers" ADD CONSTRAINT "speakers_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speakers" ADD CONSTRAINT "speakers_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "files" ADD CONSTRAINT "files_uploaded_by_user_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "speakers_event_idx" ON "speakers" USING btree ("event_id","position");--> statement-breakpoint
CREATE INDEX "files_workspace_idx" ON "files" USING btree ("workspace_id","created_at");--> statement-breakpoint
-- Existing workspaces keep the time zone the dashboard used until now: their newest event's (D-43).
UPDATE "workspace" AS w SET "timezone" = e."timezone"
FROM (SELECT DISTINCT ON ("workspace_id") "workspace_id", "timezone" FROM "events" ORDER BY "workspace_id", "created_at" DESC) AS e
WHERE e."workspace_id" = w."id";
```

Apply it to the development database: `npm run db:migrate` (the tests apply it to the test database themselves).

## Step 3: File storage

```ts
/**
 * File storage: where the bytes of uploaded files live.
 *
 * The rest of the code only uses the FileStore interface below, so the place
 * can change without touching services:
 *   - development and tests: a folder on disk (FILE_STORAGE_DIR, default
 *     ../storage next to frontend/ and backend/, which git ignores);
 *   - production: cloud storage (S3-compatible), added with hosting in Phase 6.
 *
 * Keys look like "ab/fil_ab12cd....webp": the first two characters after the
 * prefix make a sub-folder, so no folder ever holds millions of files.
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { env } from "../env.ts";

export interface FileStore {
  put(key: string, bytes: Uint8Array): Promise<void>;
  /** The bytes, or null if there is no such file. */
  get(key: string): Promise<Uint8Array | null>;
  remove(key: string): Promise<void>;
}

/** Keys we create are made only of these characters; anything else is refused. */
const SAFE_KEY = /^[a-z0-9]{2}\/[a-z0-9_]+\.[a-z0-9]+$/;

export function localDiskStore(root: string): FileStore {
  const pathOf = (key: string) => {
    if (!SAFE_KEY.test(key)) throw new Error(`Unsafe storage key: ${key}`);
    const full = resolve(root, key);
    // Belt and braces: never read or write outside the storage folder.
    if (!full.startsWith(resolve(root) + sep)) throw new Error(`Storage key escapes the folder: ${key}`);
    return full;
  };
  return {
    async put(key, bytes) {
      const path = pathOf(key);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes);
    },
    async get(key) {
      try {
        return new Uint8Array(await readFile(pathOf(key)));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw err;
      }
    },
    async remove(key) {
      await rm(pathOf(key), { force: true });
    },
  };
}

/** The storage key for a new file id: "ab/fil_ab....webp". */
export const keyFor = (fileId: string, ext: string) => `${fileId.slice(4, 6)}/${fileId}.${ext}`;

// process.cwd() is frontend/ when the app runs and backend/ for scripts and
// tests, so "../storage" is the same folder in both cases.
export const storage: FileStore = localDiskStore(env.FILE_STORAGE_DIR ?? resolve(process.cwd(), "../storage"));
```

Things to notice:
- **Keys are checked twice.** `SAFE_KEY` only allows the shape we create (`ab/fil_….webp`), and `pathOf` refuses any path that resolves outside the folder. Keys never come from a request, but if a bug ever passed one through, `../../.env` still couldn't be read.
- **Where the folder is.** `process.cwd()` is `frontend/` when the app runs and `backend/` for scripts and tests, so `../storage` is the same folder for both. It sits in the project root, which `.gitignore` ignores entirely except for the listed folders, so uploads are never committed.

Declare the setting in `backend/src/env.ts`, after the email settings:

```ts
  // File storage folder for uploaded pictures (development). Empty = ../storage,
  // the folder next to frontend/ and backend/ (never committed).
  FILE_STORAGE_DIR: optional,
```

and in `.env.example`:

```
# Folder for uploaded pictures in development. Empty = ../storage next to frontend/ and backend/.
FILE_STORAGE_DIR=
```

## Step 4: File shapes and limits

Browser-safe (no Node APIs), because the builder and Settings import the limits and `refToUrl` from here:

```ts
/**
 * Shapes of uploaded files (pictures) in the API.
 * Browser-safe: the builder and settings import the limits from here.
 */
import { z } from "zod";

/**
 * What a picture is for. Each purpose has its own size rules (services/files.ts).
 * "cover" and "speaker" are uploaded through POST /files and then saved on the
 * event; "logo" and "avatar" have their own endpoints, which also set them.
 */
export const FILE_PURPOSES = ["cover", "speaker", "logo", "avatar"] as const;
export type FilePurpose = (typeof FILE_PURPOSES)[number];

/** The largest upload accepted, before re-encoding (phone photos are often 4–8 MB). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** For <input type="file" accept>. Listing types (not image/*) makes iPhones send JPEG instead of HEIC. */
export const ACCEPTED_IMAGES = "image/jpeg,image/png,image/webp,image/gif";

/** Smallest picture accepted per purpose (after turning it the right way up). */
export const MIN_SIZE: Record<FilePurpose, { width: number; height: number }> = {
  cover: { width: 800, height: 400 },
  speaker: { width: 160, height: 160 },
  logo: { width: 96, height: 96 },
  avatar: { width: 96, height: 96 },
};

/** A file id: "fil_" and 20 lowercase letters or digits. */
export const fileIdSchema = z.string().regex(/^fil_[a-z0-9]{20}$/, "Not a file id.");

/** How events point at an uploaded picture: "file:fil_...". */
export const FILE_REF_RE = /^file:fil_[a-z0-9]{20}$/;

export const fileParamsSchema = z.object({ id: fileIdSchema.describe("The file id (fil_...).") });

export const uploadFileQuery = z.object({
  purpose: z.enum(["cover", "speaker"]).describe("cover: event cover (kept up to 2400 px). speaker: square photo (512 px)."),
});

export const fileSchema = z.object({
  id: z.string(),
  ref: z.string().describe('What to save on the event, e.g. cover: "file:fil_..."'),
  url: z.string().describe("Where the picture is served, relative to the site."),
  purpose: z.enum(FILE_PURPOSES),
  contentType: z.string(),
  size: z.number().describe("Bytes after re-encoding."),
  width: z.number(),
  height: z.number(),
});
export type FileDto = z.infer<typeof fileSchema>;

/** The served address of a file. */
export const fileUrl = (id: string) => `/api/v1/files/${id}`;

/** "file:fil_x" -> "/api/v1/files/fil_x"; anything else -> null. */
export const refToUrl = (ref: string | null | undefined) =>
  ref && FILE_REF_RE.test(ref) ? fileUrl(ref.slice(5)) : null;
```

Why `ACCEPTED_IMAGES` lists types instead of `image/*`: when an `<input accept>` lists JPEG, an iPhone converts its HEIC photos to JPEG before sending them. With `image/*` it may send HEIC, which sharp's prebuilt version can't read.

## Step 5: The files service

```ts
/**
 * Uploaded pictures: covers, speaker photos, workspace logos, profile photos.
 *
 * Every upload goes through processImage():
 *   1. the bytes must be a real JPEG, PNG, WebP or GIF (checked by decoding,
 *      not by trusting the file name or Content-Type);
 *   2. it is turned the right way up (phone photos store rotation separately);
 *   3. it must be big enough for its purpose (MIN_SIZE);
 *   4. it is resized (covers up to 2400 px, others to a 512 px square) and
 *      re-encoded as WebP. Re-encoding drops all metadata, including the GPS
 *      position many phones write into photos, and anything hidden in the file.
 *
 * Then the bytes go to file storage and a row goes into `files`.
 */
import { and, eq, inArray } from "drizzle-orm";
import sharp, { type Metadata } from "sharp";
import { db } from "../db/client.ts";
import { files, user, workspace } from "../db/schema/index.ts";
import type { UserContext, WorkspaceContext } from "../api/context.ts";
import { AppError, errors } from "../api/errors.ts";
import { newId } from "../lib/id.ts";
import { FILE_REF_RE, MAX_UPLOAD_BYTES, MIN_SIZE, fileUrl, type FileDto, type FilePurpose } from "../schemas/file.ts";
import { keyFor, storage } from "../storage/index.ts";
import { toWorkspaceDto } from "./workspaces.ts";
import type { Tx } from "./events.ts";

type FileRow = typeof files.$inferSelect;

const ACCEPTED_FORMATS = new Set(["jpeg", "png", "webp", "gif"]);
/** Refuse absurd pixel counts before decoding (a tiny file can claim to be 100,000 px wide). */
const MAX_PIXELS = 50_000_000;

const toDto = (row: FileRow): FileDto => ({
  id: row.id,
  ref: `file:${row.id}`,
  url: fileUrl(row.id),
  purpose: row.purpose as FilePurpose,
  contentType: row.contentType,
  size: row.size,
  width: row.width,
  height: row.height,
});

/**
 * Reads a request body, refusing (413) once it passes MAX_UPLOAD_BYTES,
 * without first loading an oversized body into memory.
 */
export async function readUpload(request: Request): Promise<Uint8Array> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_UPLOAD_BYTES) throw tooLarge();
  if (!request.body) throw errors.invalidInput("Send the picture as the request body.");
  const chunks: Uint8Array[] = [];
  let total = 0;
  const reader = request.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_UPLOAD_BYTES) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  if (total === 0) throw errors.invalidInput("Send the picture as the request body.");
  return Buffer.concat(chunks);
}

const tooLarge = () =>
  new AppError(413, "file_too_large", `Use a picture under ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`, {
    maxBytes: MAX_UPLOAD_BYTES,
  });

const unsupported = () =>
  new AppError(415, "unsupported_image", "Use a JPEG, PNG, WebP or GIF picture.");

/** Checks, turns, resizes and re-encodes a picture (see the top of this file). */
export async function processImage(bytes: Uint8Array, purpose: FilePurpose) {
  let meta: Metadata;
  try {
    meta = await sharp(bytes, { limitInputPixels: MAX_PIXELS }).metadata();
  } catch {
    throw unsupported();
  }
  if (!meta.format || !ACCEPTED_FORMATS.has(meta.format)) throw unsupported();

  // Size as the picture is seen (a portrait phone photo is stored sideways).
  const width = meta.autoOrient?.width ?? meta.width ?? 0;
  const height = meta.autoOrient?.height ?? meta.height ?? 0;
  const min = MIN_SIZE[purpose];
  if (width < min.width || height < min.height) {
    throw errors.businessRule(
      "image_too_small",
      `Use a picture at least ${min.width} × ${min.height} px. This one is ${width} × ${height} px.`,
      { width, height, minWidth: min.width, minHeight: min.height },
    );
  }

  try {
    const image = sharp(bytes, { limitInputPixels: MAX_PIXELS }).autoOrient();
    const resized =
      purpose === "cover"
        ? image.resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true })
        : // Square crop that keeps the most interesting part (usually the face).
          image.resize({ width: 512, height: 512, fit: "cover", position: sharp.strategy.attention });
    const { data, info } = await resized.webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
    return { data: new Uint8Array(data), width: info.width, height: info.height, contentType: "image/webp" };
  } catch {
    // Decodes far enough to read the header, but the picture data is broken.
    throw unsupported();
  }
}

/** Stores a processed picture and records it. */
async function store(owner: { workspaceId: string | null; userId: string }, purpose: FilePurpose, bytes: Uint8Array) {
  const image = await processImage(bytes, purpose);
  const id = newId("fil");
  const key = keyFor(id, "webp");
  await storage.put(key, image.data);
  try {
    const [row] = await db
      .insert(files)
      .values({
        id,
        workspaceId: owner.workspaceId,
        uploadedBy: owner.userId,
        purpose,
        key,
        contentType: image.contentType,
        size: image.data.byteLength,
        width: image.width,
        height: image.height,
      })
      .returning();
    return row!;
  } catch (err) {
    await storage.remove(key); // no row, so no orphaned bytes either
    throw err;
  }
}

/** POST /files: a cover or speaker photo for this workspace's events. */
export async function uploadFile(ctx: WorkspaceContext, purpose: "cover" | "speaker", bytes: Uint8Array): Promise<FileDto> {
  return toDto(await store({ workspaceId: ctx.workspace.id, userId: ctx.user.id }, purpose, bytes));
}

/** GET /files/{id}: the bytes, for anyone with the link. */
export async function readFile(id: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  const [row] = await db.select().from(files).where(eq(files.id, id)).limit(1);
  const bytes = row ? await storage.get(row.key) : null;
  if (!row || !bytes) throw errors.notFound("file_not_found", "File not found.");
  return { bytes, contentType: row.contentType };
}

/**
 * Refuses (422) "file:..." references that aren't pictures of this workspace,
 * so an event can't point at another workspace's upload or at a made-up id.
 */
export async function assertOwnFiles(tx: Tx | typeof db, workspaceId: string, refs: (string | null | undefined)[]) {
  const ids = [...new Set(refs.filter((r): r is string => !!r && FILE_REF_RE.test(r)).map((r) => r.slice(5)))];
  if (ids.length === 0) return;
  const found = await tx
    .select({ id: files.id })
    .from(files)
    .where(and(inArray(files.id, ids), eq(files.workspaceId, workspaceId)));
  const missing = ids.filter((id) => !found.some((f) => f.id === id));
  if (missing.length) {
    throw errors.businessRule("file_not_found", "That picture isn't in this workspace. Upload it again.", { missing });
  }
}

/** The file id behind one of our served URLs ("/api/v1/files/fil_..."), else null. */
const ownFileId = (url: string | null | undefined) => url?.match(/^\/api\/v1\/files\/(fil_[a-z0-9]{20})$/)?.[1] ?? null;

/** Deletes a logo or profile photo that was replaced or removed: nothing else points at those. */
async function discard(url: string | null | undefined) {
  const id = ownFileId(url);
  if (!id) return;
  const [row] = await db.delete(files).where(eq(files.id, id)).returning();
  if (row) await storage.remove(row.key);
}

// ---------------------------------------------------------------- profile photo

export async function setAvatar(ctx: UserContext, bytes: Uint8Array) {
  const file = await store({ workspaceId: null, userId: ctx.user.id }, "avatar", bytes);
  const [before] = await db.select({ image: user.image }).from(user).where(eq(user.id, ctx.user.id));
  await db.update(user).set({ image: fileUrl(file.id) }).where(eq(user.id, ctx.user.id));
  await discard(before?.image);
  return { image: fileUrl(file.id) };
}

export async function removeAvatar(ctx: UserContext) {
  const [before] = await db.select({ image: user.image }).from(user).where(eq(user.id, ctx.user.id));
  await db.update(user).set({ image: null }).where(eq(user.id, ctx.user.id));
  await discard(before?.image);
  return { image: null };
}

// ---------------------------------------------------------------- workspace logo

export async function setLogo(ctx: WorkspaceContext, bytes: Uint8Array) {
  const file = await store({ workspaceId: ctx.workspace.id, userId: ctx.user.id }, "logo", bytes);
  const [before] = await db.select({ logo: workspace.logo }).from(workspace).where(eq(workspace.id, ctx.workspace.id));
  const [row] = await db
    .update(workspace)
    .set({ logo: fileUrl(file.id) })
    .where(eq(workspace.id, ctx.workspace.id))
    .returning();
  await discard(before?.logo);
  return toWorkspaceDto(row!);
}

export async function removeLogo(ctx: WorkspaceContext) {
  const [before] = await db.select({ logo: workspace.logo }).from(workspace).where(eq(workspace.id, ctx.workspace.id));
  const [row] = await db.update(workspace).set({ logo: null }).where(eq(workspace.id, ctx.workspace.id)).returning();
  await discard(before?.logo);
  return toWorkspaceDto(row!);
}
```

Walk through `processImage()` once:
1. `sharp(bytes).metadata()` only reads the header. If that fails, or the format isn't JPEG, PNG, WebP or GIF, it is not a picture we accept: 415. An SVG is refused here too (SVG can contain scripts).
2. `limitInputPixels: 50_000_000` stops a "decompression bomb": a tiny file that claims to be 100,000 × 100,000 px and would use gigabytes of memory to decode.
3. `meta.autoOrient` gives the size *as seen*. Phones save portrait photos sideways with a "rotate 90°" note; checking the raw width would refuse a valid portrait or accept a too-narrow one.
4. Covers keep their shape, up to 2400 px on the long side (`fit: "inside"`, `withoutEnlargement`: small pictures are not blown up). Speaker photos, logos and avatars are cropped to a 512 px square with `sharp.strategy.attention`, which keeps the most interesting part — usually the face.
5. `.webp({ quality: 82 })`: about a third of the size of a JPEG at the same quality.

`store()` writes the bytes first and the row second. If the row fails, the bytes are removed, so storage never holds a file no row knows about.

`assertOwnFiles()` is what stops an event pointing at another workspace's picture or at an id that doesn't exist (422 `file_not_found`).

`discard()` deletes the old logo or profile photo when it is replaced or removed. Covers and speaker photos are **not** deleted when replaced: a duplicated event shares them, and a later cleanup job will remove files nothing points at (PLAN, Phase 3 background jobs).

## Step 6: Teach the route wrapper about pictures

Until now every request body was JSON and every response JSON or CSV. Two additions to `EndpointDef` in `backend/src/api/endpoint.ts`:

```ts
  /**
   * "image": the request body is a picture's raw bytes (Content-Type image/jpeg,
   * image/png...), not JSON. The handler reads it with readUpload(request).
   */
  consumes?: "application/json" | "image";
  …
  produces?: "application/json" | "text/csv" | "image";
```

An endpoint with `consumes: "image"` has no `body` schema, so the wrapper doesn't try to read JSON; the route reads `request` itself with `readUpload()`.

For `produces: "image"`, the handler returns `{ bytes, contentType }`. The type lives in a small new file:

```ts
/**
 * The success body of an endpoint that sends a picture (produces: "image").
 * Used as the endpoint's `response` so the handler's return type is checked;
 * the OpenAPI document describes it as binary data instead.
 */
import { z } from "zod";

export type ImageBody = { bytes: Uint8Array; contentType: string };

export const imageBody = z.custom<ImageBody>(
  (v) => typeof v === "object" && v !== null && (v as ImageBody).bytes instanceof Uint8Array,
);
```

and `backend/src/api/handler.ts` sends it before the JSON path:

```ts
      if (endpoint.produces === "image") {
        const { bytes, contentType } = result as unknown as ImageBody;
        headers.set("Content-Type", contentType);
        headers.set("Content-Length", String(bytes.byteLength));
        // Uploaded content: never let a browser treat it as a page or run anything in it.
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
        return new Response(bytes as Uint8Array<ArrayBuffer>, { status: response.status, headers });
      }
```

(plus `import type { ImageBody } from "./image-body.ts";` at the top).

In `backend/src/api/openapi.ts`:
- `errorStatuses` gains `413: "File too large"` and `415: "Not a supported picture"`;
- `if (e.consumes === "image") errorCodes.push(413, 415);`
- the request body of a `consumes: "image"` endpoint is documented as `"image/*": { type: "string", format: "binary" }`, and so is the success body of a `produces: "image"` endpoint.

## Step 7: The endpoints and routes

```ts
import { z } from "zod";
import { fileParamsSchema, fileSchema, uploadFileQuery } from "../../schemas/file.ts";
import { workspaceSchema } from "../../schemas/workspace.ts";
import { defineEndpoint } from "../endpoint.ts";
import { imageBody } from "../image-body.ts";

const tag = "Files";

export const uploadFile = defineEndpoint({
  id: "files.upload",
  method: "POST",
  path: "/files",
  summary: "Upload an event cover or speaker photo",
  description:
    "Send the picture's bytes as the body (Content-Type image/jpeg, image/png, image/webp or image/gif; up to 10 MB). " +
    "It is turned the right way up, resized and re-encoded as WebP, which also removes metadata such as GPS position. " +
    "Then save the returned `ref` on the event (`cover`, or a speaker's `photo`). " +
    "413 file_too_large, 415 unsupported_image, 422 image_too_small (covers at least 800 × 400 px, photos 160 × 160 px).",
  tag,
  access: "workspace",
  permission: { event: ["write"] },
  query: uploadFileQuery,
  consumes: "image",
  response: fileSchema,
  rateLimit: { max: 60, window: 60 },
});

export const getFile = defineEndpoint({
  id: "files.get",
  method: "GET",
  path: "/files/{id}",
  summary: "An uploaded picture",
  description:
    "Public: anyone with the link can see it (ids are random and can't be guessed), because event pages, " +
    "listings and emails show these pictures. Files never change, so they are cached for a year.",
  tag,
  access: "public",
  params: fileParamsSchema,
  produces: "image",
  response: imageBody,
  // Pictures on a page load many at once and are cached; ids can't be guessed.
  rateLimit: false,
});

const avatarSchema = z.object({ image: z.string().nullable().describe("The profile photo's address, or null.") });

export const setAvatar = defineEndpoint({
  id: "me.setAvatar",
  method: "PUT",
  path: "/me/avatar",
  summary: "Upload your profile photo",
  description: "Same body and errors as POST /files. The photo is cropped to a 512 px square. The old photo is deleted.",
  tag: "Me",
  access: "user",
  consumes: "image",
  response: avatarSchema,
  rateLimit: { max: 20, window: 60 },
});

export const removeAvatar = defineEndpoint({
  id: "me.removeAvatar",
  method: "DELETE",
  path: "/me/avatar",
  summary: "Remove your profile photo",
  tag: "Me",
  access: "user",
  response: avatarSchema,
  successStatus: 200,
});

export const setWorkspaceLogo = defineEndpoint({
  id: "workspaces.setLogo",
  method: "PUT",
  path: "/workspaces/current/logo",
  summary: "Upload the current workspace's logo",
  description: "Same body and errors as POST /files. The logo is cropped to a 512 px square. The old logo is deleted.",
  tag: "Workspaces",
  access: "workspace",
  permission: { organization: ["update"] },
  consumes: "image",
  response: workspaceSchema,
  rateLimit: { max: 20, window: 60 },
});

export const removeWorkspaceLogo = defineEndpoint({
  id: "workspaces.removeLogo",
  method: "DELETE",
  path: "/workspaces/current/logo",
  summary: "Remove the current workspace's logo",
  tag: "Workspaces",
  access: "workspace",
  permission: { organization: ["update"] },
  response: workspaceSchema,
  successStatus: 200,
});
```

Register all six in `backend/src/api/endpoints/index.ts` (`import * as files from "./files.ts";` and `uploadFile: files.uploadFile, getFile: files.getFile, setAvatar: …, removeAvatar: …, setWorkspaceLogo: …, removeWorkspaceLogo: …`).

Why `GET /files/{id}` is public and has no rate limit: event pages, listings on other platforms and emails show these pictures to people who aren't logged in, and a page loads many at once. The ids carry about 100 random bits, so they can't be guessed or counted. Files never change (a new picture gets a new id), so they are cached for a year (`immutable`).

The four route files:

```ts
/** POST /api/v1/files?purpose=cover|speaker (body: the picture's bytes) */
import { endpoints, handle } from "@iventis/backend/api";
import { readUpload, uploadFile } from "@iventis/backend/services/files";

export const POST = handle(endpoints.uploadFile, async ({ ctx, query, request }) =>
  uploadFile(ctx, query.purpose, await readUpload(request)),
);
```

```ts
/** GET /api/v1/files/{id}: an uploaded picture, cached for a year (files never change). */
import { endpoints, handle } from "@iventis/backend/api";
import { readFile } from "@iventis/backend/services/files";

export const GET = handle(endpoints.getFile, async ({ params, response }) => {
  const file = await readFile(params.id);
  response.headers.set("Cache-Control", "public, max-age=31536000, immutable");
  return file;
});
```

```ts
/** PUT and DELETE /api/v1/me/avatar */
import { endpoints, handle } from "@iventis/backend/api";
import { readUpload, removeAvatar, setAvatar } from "@iventis/backend/services/files";

export const PUT = handle(endpoints.setAvatar, async ({ ctx, request }) => setAvatar(ctx, await readUpload(request)));

export const DELETE = handle(endpoints.removeAvatar, ({ ctx }) => removeAvatar(ctx));
```

```ts
/** PUT and DELETE /api/v1/workspaces/current/logo */
import { endpoints, handle } from "@iventis/backend/api";
import { readUpload, removeLogo, setLogo } from "@iventis/backend/services/files";

export const PUT = handle(endpoints.setWorkspaceLogo, async ({ ctx, request }) => setLogo(ctx, await readUpload(request)));

export const DELETE = handle(endpoints.removeWorkspaceLogo, ({ ctx }) => removeLogo(ctx));
```

Try it (logged in as Amara in the browser, in the dev tools console):

```js
const c = Object.assign(document.createElement("canvas"), { width: 1200, height: 600 });
const blob = await new Promise((r) => c.toBlob(r, "image/png"));
await fetch("/api/v1/files?purpose=cover", { method: "POST", headers: { "Content-Type": "image/png" }, body: blob }).then((r) => r.json());
// → { id: "fil_…", ref: "file:fil_…", url: "/api/v1/files/fil_…", width: 1200, height: 600, contentType: "image/webp", … }
```

A 300 × 200 canvas answers 422 "Use a picture at least 800 × 400 px. This one is 300 × 200 px."

## Step 8: Workspace defaults

`backend/src/schemas/workspace.ts`: `workspaceSchema` gains `timezone` and `currency`; `updateWorkspaceSchema` accepts them, validated with `isValidTimeZone` and the `CURRENCIES` list:

```ts
/**
 * Shapes of workspace data going in and out of the API.
 * Shared by services, endpoint definitions and (later) the extension.
 */
import { z } from "zod";
import { roles } from "../auth/permissions.ts";
import { isValidTimeZone } from "../shared/time.ts";
import { CURRENCIES } from "./event.ts";

const roleNames = Object.keys(roles) as [keyof typeof roles, ...(keyof typeof roles)[]];
export const roleSchema = z.enum(roleNames).describe("organiser, editor or door_staff");

/** Same rule as the onboarding form: lowercase letters, numbers, single hyphens. */
export const slugSchema = z
  .string()
  .min(2, "Use at least 2 characters.")
  .max(40, "Use 40 characters or fewer.")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens.");

export const brandColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #0E8F62.")
  .transform((v) => v.toUpperCase());

export const workspaceSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  logo: z.string().nullable(),
  brandColor: z.string(),
  timezone: z.string().describe("Default time zone for new events; the dashboard counts days in it."),
  currency: z.string().describe("Default currency for new events."),
  createdAt: z.iso.datetime(),
});
export type WorkspaceDto = z.infer<typeof workspaceSchema>;

/** A workspace as seen by one member: with their roles. */
export const memberWorkspaceSchema = workspaceSchema.extend({
  roles: z.array(roleSchema),
  isCurrent: z.boolean().describe("True for the session's current workspace."),
});
export type MemberWorkspaceDto = z.infer<typeof memberWorkspaceSchema>;

export const updateWorkspaceSchema = z
  .object({
    name: z.string().trim().min(2, "Use at least 2 characters.").max(80, "Use 80 characters or fewer."),
    slug: slugSchema,
    brandColor: brandColorSchema,
    logo: z.url().max(2048).nullable(),
    timezone: z.string().refine(isValidTimeZone, "Unknown time zone."),
    currency: z.enum(Object.keys(CURRENCIES) as [keyof typeof CURRENCIES]),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Send at least one field to change.");
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;
```

`backend/src/services/workspaces.ts` → `toWorkspaceDto()` returns `timezone: row.timezone ?? "Africa/Lagos"` and `currency: row.currency ?? "NGN"`.

`backend/src/services/dashboard.ts` → `workspaceTimezone()` now reads the workspace's column (the file's top comment says so too):

```ts
async function workspaceTimezone(workspaceId: string): Promise<string> {
  const [row] = await db.select({ timezone: workspace.timezone }).from(workspace).where(eq(workspace.id, workspaceId));
  return row?.timezone ?? "Africa/Lagos";
}
```

`createEvent()` (next step) uses the workspace's time zone and currency when the input doesn't name them.

## Step 9: Events: speakers, sale dates, uploaded covers

### Request and response shapes

In `backend/src/schemas/event.ts`:
- a ticket in the input may send `salesStartLocal` / `salesEndLocal` (local wall time like `"2026-12-01T09:00"`, or `null`). **Left out means unchanged**, so older clients that don't know about sale dates can't wipe them;
- a new `speakers` list (max 30): `{ id?, name, role, bio, photo }`, where `photo` must be a `file:` ref;
- `cover` also accepts `file:fil_…`;
- each ticket in the output gains `salesStart`, `salesEnd` (exact moments), `salesStartLocal`, `salesEndLocal` (wall time in the event's zone) and `saleState`;
- the event output gains `speakers`, each with `photoUrl` (where the photo is served) next to `photo` (the ref).

```ts
/**
 * Shapes of event data going in and out of the API.
 * Browser-safe: the event builder imports the option lists from here.
 */
import { z } from "zod";
import { LOCAL_DATETIME_RE, isValidTimeZone } from "../shared/time.ts";
import { FILE_REF_RE } from "./file.ts";

export const EVENT_CATEGORIES = {
  conference: "Conference",
  meetup: "Meetup / networking",
  workshop: "Workshop / class",
  concert: "Concert / performance",
  party: "Party / social",
  panel: "Panel / talk",
} as const;

export const EVENT_FORMATS = ["in_person", "online", "hybrid"] as const;
export const CURRENCIES = { NGN: "₦", USD: "$", GBP: "£", KES: "KSh" } as const;
export const PLATFORMS = ["eventbrite", "luma", "meetup", "linkedin"] as const;
export const TIME_ZONES = {
  "Africa/Lagos": "(GMT+1) West Africa Time · Lagos",
  "Europe/London": "(GMT+0) London",
  "Africa/Nairobi": "(GMT+3) Nairobi",
  "America/New_York": "(GMT-5) New York",
} as const;

/** draft → published → archived. "live" and "past" are published events before / after they end. */
export const EVENT_PHASES = ["draft", "live", "past", "archived"] as const;
export type EventPhase = (typeof EVENT_PHASES)[number];

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .transform((v) => (v === "" ? null : v))
    .nullable();

/** Local wall time in the event's time zone, e.g. "2026-11-28T09:00". */
const localDateTime = z
  .string()
  .regex(LOCAL_DATETIME_RE, "Use a local date and time like 2026-11-28T09:00.")
  .nullable();

const ticketInput = z.object({
  id: z.string().max(40).optional().describe("Send the id to keep an existing ticket type; leave it out for a new one."),
  name: z.string().trim().min(1, "Give the ticket a name.").max(80),
  priceMinor: z.number().int().min(0).max(1_000_000_000).describe("Price in the smallest unit (kobo, cents). 0 = free."),
  capacity: z.number().int().min(1).max(1_000_000).nullable().describe("null = unlimited"),
  salesStartLocal: localDateTime
    .optional()
    .describe("When this ticket goes on sale, local to the event's time zone. null = on sale from publishing. Left out = unchanged."),
  salesEndLocal: localDateTime
    .optional()
    .describe("When its sales stop. null = when the event ends. Left out = unchanged."),
});

const agendaInput = z.object({
  id: z.string().max(40).optional(),
  time: z.string().regex(/^\d{2}:\d{2}$/, "Use a time like 18:45.").nullable(),
  title: z.string().trim().min(1).max(200),
});

const speakerInput = z.object({
  id: z.string().max(40).optional().describe("Send the id to keep an existing speaker; leave it out for a new one."),
  name: z.string().trim().min(1, "Give the speaker a name.").max(80, "Use 80 characters or fewer."),
  role: text(120).describe('e.g. "VP Product, Paystack"'),
  bio: text(1000),
  photo: z.string().regex(FILE_REF_RE, "Upload the photo first (POST /files?purpose=speaker).").nullable(),
});

/** Everything an organiser can set. All optional, so drafts can be saved half-done. */
export const eventFieldsSchema = z
  .object({
    title: z.string().trim().min(1, "Give the event a title.").max(75, "Use 75 characters or fewer (Eventbrite's limit)."),
    category: z.enum(Object.keys(EVENT_CATEGORIES) as [keyof typeof EVENT_CATEGORIES]).nullable(),
    format: z.enum(EVENT_FORMATS),
    summary: text(140),
    description: text(20_000),
    tags: z.array(z.string().trim().min(1).max(30)).max(20),
    startsLocal: localDateTime,
    endsLocal: localDateTime,
    timezone: z.string().refine(isValidTimeZone, "Unknown time zone."),
    venueName: text(200),
    address: text(300),
    city: text(100),
    onlineUrl: z.url("Use a full link starting with https://").max(2048).nullable(),
    currency: z.enum(Object.keys(CURRENCIES) as [keyof typeof CURRENCIES]),
    showTicketsLeft: z.boolean(),
    absorbFees: z.boolean(),
    cover: z
      .string()
      .max(2048)
      .regex(/^(library:[a-z0-9-]+|file:fil_[a-z0-9]{20}|https:\/\/.+)$/, "Use a library picture, an uploaded file or an https link.")
      .nullable(),
    registrationForm: z.object({ phone: z.boolean(), company: z.boolean() }),
    platforms: z.array(z.enum(PLATFORMS)).max(PLATFORMS.length),
    tickets: z.array(ticketInput).max(20),
    agenda: z.array(agendaInput).max(50),
    speakers: z.array(speakerInput).max(30, "Use 30 speakers or fewer."),
  })
  .partial()
  .strict();

export const createEventSchema = eventFieldsSchema;
export const updateEventSchema = eventFieldsSchema.refine((v) => Object.keys(v).length > 0, "Send at least one field to change.");
export type EventFieldsInput = z.infer<typeof eventFieldsSchema>;

export const eventParamsSchema = z.object({
  id: z.string().min(1).max(100).describe("The event id (evt_...) or its slug."),
});

export const listEventsQuery = z.object({
  phase: z.enum(["all", ...EVENT_PHASES]).default("all").describe("all = everything except archived"),
  q: z.string().trim().max(100).optional().describe("Search in title, venue and city."),
});

const readinessSchema = z.object({
  pct: z.number(),
  missing: z.array(z.string()),
  canPublish: z.boolean(),
  blocking: z.array(z.string()),
});

export const SALE_STATES = ["scheduled", "on_sale", "sold_out", "ended"] as const;
export type SaleState = (typeof SALE_STATES)[number];

const ticketSchema = z.object({
  id: z.string(),
  name: z.string(),
  priceMinor: z.number(),
  capacity: z.number().nullable(),
  sold: z.number(),
  salesStart: z.iso.datetime().nullable(),
  salesEnd: z.iso.datetime().nullable(),
  salesStartLocal: z.string().nullable(),
  salesEndLocal: z.string().nullable(),
  saleState: z.enum(SALE_STATES).describe("scheduled (sales not open yet), on_sale, sold_out or ended."),
});

/** One event in a list. */
export const eventSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  slug: z.string(),
  format: z.enum(EVENT_FORMATS),
  status: z.enum(["draft", "published", "archived"]),
  phase: z.enum(EVENT_PHASES),
  startsAt: z.iso.datetime().nullable(),
  endsAt: z.iso.datetime().nullable(),
  startsLocal: z.string().nullable(),
  timezone: z.string(),
  venueName: z.string().nullable(),
  city: z.string().nullable(),
  cover: z.string().nullable(),
  currency: z.string(),
  platforms: z.array(z.string()),
  capacity: z.number().nullable().describe("Sum of ticket capacities; null if any ticket is unlimited."),
  registered: z.number(),
  checkedIn: z.number().describe("Registered guests who have arrived (checked in)."),
  minPriceMinor: z.number().nullable(),
  readiness: readinessSchema,
  updatedAt: z.iso.datetime(),
});
export type EventSummaryDto = z.infer<typeof eventSummarySchema>;

/** One event with everything in it. */
export const eventSchema = eventSummarySchema.extend({
  category: z.string().nullable(),
  summary: z.string().nullable(),
  description: z.string().nullable(),
  tags: z.array(z.string()),
  endsLocal: z.string().nullable(),
  address: z.string().nullable(),
  onlineUrl: z.string().nullable(),
  showTicketsLeft: z.boolean(),
  absorbFees: z.boolean(),
  registrationForm: z.object({ phone: z.boolean(), company: z.boolean() }),
  publishedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  tickets: z.array(ticketSchema),
  agenda: z.array(z.object({ id: z.string(), time: z.string().nullable(), title: z.string() })),
  speakers: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      role: z.string().nullable(),
      bio: z.string().nullable(),
      photo: z.string().nullable().describe('"file:fil_..." or null'),
      photoUrl: z.string().nullable().describe("Where the photo is served, relative to the site."),
    }),
  ),
});
export type EventDto = z.infer<typeof eventSchema>;
```

### Sale state (shared rule)

Pure code, so event pages can use the same rule later:

```ts
/**
 * Is a ticket type on sale right now? Used by the API (each ticket's
 * `saleState`) and, later, by event pages to decide what guests can pick.
 *
 * Pure code (no database, no Node APIs), so the browser can import it too.
 *
 *   ended      after its sales end; with no end set, once the event is over
 *   scheduled  before its sales start
 *   sold_out   every place is taken
 *   on_sale    otherwise
 *
 * Organisers adding guests by hand, importing them or registering walk-ins
 * are not held to these windows (D-47): only guests registering themselves are.
 */
export type SaleState = "scheduled" | "on_sale" | "sold_out" | "ended";

type When = Date | string | null | undefined;
const ms = (v: When) => (v ? new Date(v).getTime() : null);

export function saleState(
  ticket: { salesStart: When; salesEnd: When; capacity: number | null; sold: number },
  eventEnd: When,
  now: Date = new Date(),
): SaleState {
  const t = now.getTime();
  const end = ms(ticket.salesEnd) ?? ms(eventEnd);
  if (end !== null && t >= end) return "ended";
  const start = ms(ticket.salesStart);
  if (start !== null && t < start) return "scheduled";
  if (ticket.capacity !== null && ticket.sold >= ticket.capacity) return "sold_out";
  return "on_sale";
}
```

The order of the checks matters: a sold-out ticket whose sales have ended says "ended" (nobody could buy it anyway), and the window opens and closes exactly on the minute.

### The events service

```ts
/**
 * Event service: create, read, update, publish, archive, duplicate, delete.
 *
 * Rules that hold for every function here:
 *   - every query filters by ctx.workspace.id, so a workspace only ever sees its own events;
 *   - an event can be addressed by its id (evt_...) or its slug;
 *   - ticket types, agenda items and speakers are saved in the same transaction as
 *     the event, so a half-saved event can never exist;
 *   - "file:..." pictures (cover, speaker photos) must be uploads of the same workspace;
 *   - a published event must stay publishable: an edit that would break that is refused;
 *   - a ticket type that guests hold can't be removed, nor made smaller than what is sold.
 */
import { and, asc, count, eq, ilike, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "../db/client.ts";
import { agendaItems, events, registrations, speakers, ticketTypes, workspace } from "../db/schema/index.ts";
import type { WorkspaceContext } from "../api/context.ts";
import { errors } from "../api/errors.ts";
import { afterCursor, decodeCursor, toPage, type PageQuery } from "../api/pagination.ts";
import { newId } from "../lib/id.ts";
import type { EventDto, EventFieldsInput, EventPhase, EventSummaryDto } from "../schemas/event.ts";
import { refToUrl } from "../schemas/file.ts";
import { readiness } from "../shared/event-readiness.ts";
import { saleState } from "../shared/tickets.ts";
import { assertOwnFiles } from "./files.ts";
import { localToUtc, utcToLocal } from "../shared/time.ts";

type EventRow = typeof events.$inferSelect;
type TicketRow = typeof ticketTypes.$inferSelect;
type AgendaRow = typeof agendaItems.$inferSelect;
type SpeakerRow = typeof speakers.$inferSelect;
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Registered (not cancelled) guests per event, in total and per ticket type, and how many arrived. */
type GuestCounts = { total: number; arrived: number; byTicket: Map<string, number> };
const NO_GUESTS: GuestCounts = { total: 0, arrived: 0, byTicket: new Map() };

// ---------------------------------------------------------------- reading

/** draft / live / past / archived, from the status and the dates. */
export function phaseOf(row: Pick<EventRow, "status" | "startsAt" | "endsAt">, now = new Date()): EventPhase {
  if (row.status === "draft") return "draft";
  if (row.status === "archived") return "archived";
  const end = row.endsAt ?? row.startsAt;
  return end && end < now ? "past" : "live";
}

function readinessOf(row: EventRow, tickets: Pick<TicketRow, "name">[]) {
  return readiness({
    title: row.title,
    category: row.category,
    summary: row.summary,
    description: row.description,
    format: row.format as EventDto["format"],
    startsAt: row.startsAt,
    venueName: row.venueName,
    cover: row.cover,
    platforms: row.platforms,
    tickets,
  });
}

function toSummary(row: EventRow, tickets: TicketRow[], guests: GuestCounts = NO_GUESTS): EventSummaryDto {
  const capacity = tickets.length && tickets.every((t) => t.capacity !== null)
    ? tickets.reduce((sum, t) => sum + t.capacity!, 0)
    : null;
  return {
    id: row.id,
    title: row.title,
    slug: row.slug,
    format: row.format as EventSummaryDto["format"],
    status: row.status as EventSummaryDto["status"],
    phase: phaseOf(row),
    startsAt: row.startsAt?.toISOString() ?? null,
    endsAt: row.endsAt?.toISOString() ?? null,
    startsLocal: row.startsAt ? utcToLocal(row.startsAt, row.timezone) : null,
    timezone: row.timezone,
    venueName: row.venueName,
    city: row.city,
    cover: row.cover,
    currency: row.currency,
    platforms: row.platforms,
    capacity,
    registered: guests.total,
    checkedIn: guests.arrived,
    minPriceMinor: tickets.length ? Math.min(...tickets.map((t) => t.priceMinor)) : null,
    readiness: (({ pct, missing, canPublish, blocking }) => ({ pct, missing, canPublish, blocking }))(
      readinessOf(row, tickets),
    ),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toDto(
  row: EventRow,
  tickets: TicketRow[],
  agenda: AgendaRow[],
  speakerRows: SpeakerRow[],
  guests: GuestCounts = NO_GUESTS,
): EventDto {
  const local = (at: Date | null) => (at ? utcToLocal(at, row.timezone) : null);
  return {
    ...toSummary(row, tickets, guests),
    category: row.category,
    summary: row.summary,
    description: row.description,
    tags: row.tags,
    endsLocal: row.endsAt ? utcToLocal(row.endsAt, row.timezone) : null,
    address: row.address,
    onlineUrl: row.onlineUrl,
    showTicketsLeft: row.showTicketsLeft,
    absorbFees: row.absorbFees,
    registrationForm: row.registrationForm,
    publishedAt: row.publishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    tickets: tickets.map((t) => {
      const sold = guests.byTicket.get(t.id) ?? 0;
      return {
        id: t.id,
        name: t.name,
        priceMinor: t.priceMinor,
        capacity: t.capacity,
        sold,
        salesStart: t.salesStart?.toISOString() ?? null,
        salesEnd: t.salesEnd?.toISOString() ?? null,
        salesStartLocal: local(t.salesStart),
        salesEndLocal: local(t.salesEnd),
        saleState: saleState({ ...t, sold }, row.endsAt ?? row.startsAt),
      };
    }),
    agenda: agenda.map((a) => ({ id: a.id, time: a.time, title: a.title })),
    speakers: speakerRows.map((s) => ({
      id: s.id,
      name: s.name,
      role: s.role,
      bio: s.bio,
      photo: s.photo,
      photoUrl: refToUrl(s.photo),
    })),
  };
}

/** Finds an event of this workspace by id or slug, or throws 404. */
export async function findEventRow(ctx: WorkspaceContext, idOrSlug: string, tx: Tx | typeof db = db): Promise<EventRow> {
  const [row] = await tx
    .select()
    .from(events)
    .where(
      and(
        eq(events.workspaceId, ctx.workspace.id),
        idOrSlug.startsWith("evt_") ? eq(events.id, idOrSlug) : eq(events.slug, idOrSlug),
      ),
    )
    .limit(1);
  if (!row) throw errors.notFound("event_not_found", "Event not found.");
  return row;
}

/**
 * Ticket types and guest numbers of these events; with `detail`, also their
 * agenda and speakers (only one event's page needs those, lists don't).
 */
async function childrenOf(eventIds: string[], tx: Tx | typeof db = db, detail = false) {
  if (eventIds.length === 0) {
    return {
      tickets: new Map<string, TicketRow[]>(),
      agenda: new Map<string, AgendaRow[]>(),
      speakers: new Map<string, SpeakerRow[]>(),
      guests: new Map<string, GuestCounts>(),
    };
  }
  const [ticketRows, agendaRows, speakerRows, countRows] = await Promise.all([
    tx.select().from(ticketTypes).where(inArray(ticketTypes.eventId, eventIds)).orderBy(asc(ticketTypes.position)),
    detail
      ? tx.select().from(agendaItems).where(inArray(agendaItems.eventId, eventIds)).orderBy(asc(agendaItems.position))
      : [],
    detail
      ? tx.select().from(speakers).where(inArray(speakers.eventId, eventIds)).orderBy(asc(speakers.position))
      : [],
    tx
      .select({
        eventId: registrations.eventId,
        ticketTypeId: registrations.ticketTypeId,
        n: count(),
        arrived: sql<number>`(count(*) filter (where ${registrations.checkedInAt} is not null))::int`,
      })
      .from(registrations)
      .where(and(inArray(registrations.eventId, eventIds), eq(registrations.status, "registered")))
      .groupBy(registrations.eventId, registrations.ticketTypeId),
  ]);
  const guests = new Map<string, GuestCounts>();
  for (const c of countRows) {
    const g = guests.get(c.eventId) ?? { total: 0, arrived: 0, byTicket: new Map<string, number>() };
    g.total += c.n;
    g.arrived += c.arrived;
    if (c.ticketTypeId) g.byTicket.set(c.ticketTypeId, c.n);
    guests.set(c.eventId, g);
  }
  const group = <T extends { eventId: string }>(rows: T[]) => {
    const map = new Map<string, T[]>();
    for (const r of rows) map.set(r.eventId, [...(map.get(r.eventId) ?? []), r]);
    return map;
  };
  return { tickets: group(ticketRows), agenda: group(agendaRows), speakers: group(speakerRows), guests };
}

export async function getEvent(ctx: WorkspaceContext, idOrSlug: string): Promise<EventDto> {
  const row = await findEventRow(ctx, idOrSlug);
  const { tickets, agenda, speakers: people, guests } = await childrenOf([row.id], db, true);
  return toDto(row, tickets.get(row.id) ?? [], agenda.get(row.id) ?? [], people.get(row.id) ?? [], guests.get(row.id));
}

/** SQL condition for one phase (all = everything except archived). */
function phaseWhere(phase: EventPhase | "all"): SQL | undefined {
  const ended = sql`coalesce(${events.endsAt}, ${events.startsAt}) < now()`;
  switch (phase) {
    case "all":
      return ne(events.status, "archived");
    case "draft":
      return eq(events.status, "draft");
    case "archived":
      return eq(events.status, "archived");
    case "live":
      return and(eq(events.status, "published"), sql`not (${ended})`);
    case "past":
      return and(eq(events.status, "published"), ended);
  }
}

function searchWhere(q: string | undefined): SQL | undefined {
  if (!q) return undefined;
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return or(ilike(events.title, pattern), ilike(events.venueName, pattern), ilike(events.city, pattern));
}

/** GET /events: paginated, oldest first, filtered by phase and search. */
export async function listEvents(ctx: WorkspaceContext, query: PageQuery & { phase: EventPhase | "all"; q?: string }) {
  const cursor = decodeCursor(query.cursor);
  const rows = await db
    .select()
    .from(events)
    .where(
      and(
        eq(events.workspaceId, ctx.workspace.id),
        phaseWhere(query.phase),
        searchWhere(query.q),
        afterCursor(events.createdAt, events.id, cursor),
      ),
    )
    .orderBy(asc(events.createdAt), asc(events.id))
    .limit(query.limit + 1);
  const { tickets, guests } = await childrenOf(rows.slice(0, query.limit).map((r) => r.id));
  return toPage(rows, query.limit, (r) => r, (r) => toSummary(r, tickets.get(r.id) ?? [], guests.get(r.id)));
}

/**
 * Everything the events page shows, in the page's order: live events by date
 * (soonest first), then drafts (last edited first), then past events (latest
 * first). Capped at 300 events; past ones beyond that are reached via search.
 */
export async function eventBoard(ctx: WorkspaceContext) {
  const rows = await db
    .select()
    .from(events)
    .where(and(eq(events.workspaceId, ctx.workspace.id), ne(events.status, "archived")))
    .limit(300);
  const { tickets, guests } = await childrenOf(rows.map((r) => r.id));
  const items = rows.map((r) => toSummary(r, tickets.get(r.id) ?? [], guests.get(r.id)));
  const time = (v: string | null) => (v ? Date.parse(v) : Number.MAX_SAFE_INTEGER);
  const order = { live: 0, draft: 1, past: 2, archived: 3 } as const;
  items.sort((a, b) => {
    if (a.phase !== b.phase) return order[a.phase] - order[b.phase];
    if (a.phase === "live") return time(a.startsAt) - time(b.startsAt);
    if (a.phase === "past") return time(b.startsAt) - time(a.startsAt);
    return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
  });
  const counts = { all: items.length, live: 0, draft: 0, past: 0 };
  for (const e of items) if (e.phase !== "archived") counts[e.phase]++;
  return { events: items, counts };
}

// ---------------------------------------------------------------- writing

const slugify = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "event";

/** "summit", or "summit-2", "summit-3"... if taken in this workspace. */
async function uniqueSlug(tx: Tx, workspaceId: string, title: string, exceptId?: string): Promise<string> {
  const base = slugify(title);
  const taken = await tx
    .select({ slug: events.slug })
    .from(events)
    .where(
      and(
        eq(events.workspaceId, workspaceId),
        or(eq(events.slug, base), sql`${events.slug} ~ ${`^${base}-[0-9]+$`}`),
        exceptId ? ne(events.id, exceptId) : undefined,
      ),
    );
  const used = new Set(taken.map((t) => t.slug));
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** Turns API input into column values (local times → UTC using the time zone). */
function columnsFrom(input: EventFieldsInput, current: EventRow | null, defaults = { timezone: "Africa/Lagos" }) {
  const timezone = input.timezone ?? current?.timezone ?? defaults.timezone;
  // Keep the same wall time when only the time zone changes.
  const keepLocal = (at: Date | null | undefined) => (at && current ? utcToLocal(at, current.timezone) : null);
  const startsLocal = input.startsLocal !== undefined ? input.startsLocal : keepLocal(current?.startsAt);
  const endsLocal = input.endsLocal !== undefined ? input.endsLocal : keepLocal(current?.endsAt);
  const startsAt = startsLocal ? localToUtc(startsLocal, timezone) : null;
  const endsAt = endsLocal ? localToUtc(endsLocal, timezone) : null;
  if (startsAt && endsAt && endsAt <= startsAt) {
    throw errors.businessRule("ends_before_start", "The event must end after it starts.");
  }

  const { tickets: _t, agenda: _a, speakers: _p, startsLocal: _s, endsLocal: _e, ...plain } = input;
  return { ...plain, timezone, startsAt, endsAt };
}

/**
 * Saves the ticket list: keeps rows whose id is sent, adds new ones, deletes the rest.
 * Refuses (422) to delete a ticket type guests hold, or to make one smaller than
 * what is already sold: guests would silently lose their ticket otherwise.
 */
async function saveTickets(
  tx: Tx,
  ctx: WorkspaceContext,
  eventId: string,
  timezone: string,
  list: NonNullable<EventFieldsInput["tickets"]>,
) {
  const existing = await tx
    .select({ id: ticketTypes.id, name: ticketTypes.name })
    .from(ticketTypes)
    .where(eq(ticketTypes.eventId, eventId))
    .for("update"); // a guest can't take a ticket while we change the list
  const soldRows = await tx
    .select({ ticketTypeId: registrations.ticketTypeId, n: count() })
    .from(registrations)
    .where(and(eq(registrations.eventId, eventId), eq(registrations.status, "registered")))
    .groupBy(registrations.ticketTypeId);
  const sold = new Map(soldRows.map((r) => [r.ticketTypeId, r.n]));
  const existingIds = new Set(existing.map((t) => t.id));
  const keep = new Set<string>();
  for (const [position, t] of list.entries()) {
    // Sale dates: local wall time in the event's time zone -> exact moments. Left out = unchanged.
    const at = (v: string | null | undefined) => (v === undefined ? undefined : v === null ? null : localToUtc(v, timezone));
    const salesStart = at(t.salesStartLocal);
    const salesEnd = at(t.salesEndLocal);
    if (salesStart && salesEnd && salesEnd <= salesStart) {
      throw errors.businessRule("sales_end_before_start", `"${t.name}": sales must end after they start.`, {
        ticket: t.name,
      });
    }
    const values = {
      name: t.name,
      priceMinor: t.priceMinor,
      capacity: t.capacity,
      position,
      ...(salesStart !== undefined ? { salesStart } : {}),
      ...(salesEnd !== undefined ? { salesEnd } : {}),
    };
    if (t.id && existingIds.has(t.id)) {
      const n = sold.get(t.id) ?? 0;
      if (t.capacity !== null && t.capacity < n) {
        throw errors.businessRule(
          "capacity_below_sold",
          `"${t.name}" already has ${n} guests, so its quantity can't be lower than ${n}.`,
          { ticketTypeId: t.id, sold: n },
        );
      }
      keep.add(t.id);
      await tx.update(ticketTypes).set(values).where(eq(ticketTypes.id, t.id));
    } else {
      await tx.insert(ticketTypes).values({ id: newId("tkt"), workspaceId: ctx.workspace.id, eventId, ...values });
    }
  }
  const remove = existing.filter((t) => !keep.has(t.id));
  const held = remove.find((t) => (sold.get(t.id) ?? 0) > 0);
  if (held) {
    throw errors.businessRule(
      "ticket_has_guests",
      `"${held.name}" has guests, so it can't be removed. Move or cancel those guests first.`,
      { ticketTypeId: held.id, sold: sold.get(held.id) },
    );
  }
  if (remove.length) await tx.delete(ticketTypes).where(inArray(ticketTypes.id, remove.map((t) => t.id)));
}

/** Replaces the speaker list (kept ids stay the same, so links to a speaker keep working). */
async function saveSpeakers(tx: Tx, ctx: WorkspaceContext, eventId: string, list: NonNullable<EventFieldsInput["speakers"]>) {
  await assertOwnFiles(tx, ctx.workspace.id, list.map((s) => s.photo));
  const removed = await tx.delete(speakers).where(eq(speakers.eventId, eventId)).returning({ id: speakers.id });
  if (list.length === 0) return;
  const reuse = keepIds(removed, "spk");
  await tx.insert(speakers).values(
    list.map((s, position) => ({
      id: reuse(s.id),
      workspaceId: ctx.workspace.id,
      eventId,
      name: s.name,
      role: s.role,
      bio: s.bio,
      photo: s.photo,
      position,
    })),
  );
}

/**
 * For lists saved by "delete all, insert again": a sent id is reused only if
 * it was one of this event's rows (and only once); anything else gets a new
 * id. So a made-up id, or one from another event, can never clash.
 */
function keepIds(removed: { id: string }[], prefix: "spk" | "agd") {
  const mine = new Set(removed.map((r) => r.id));
  return (id: string | undefined) => {
    if (id && mine.delete(id)) return id;
    return newId(prefix);
  };
}

async function saveAgenda(tx: Tx, ctx: WorkspaceContext, eventId: string, list: NonNullable<EventFieldsInput["agenda"]>) {
  const removed = await tx.delete(agendaItems).where(eq(agendaItems.eventId, eventId)).returning({ id: agendaItems.id });
  if (list.length === 0) return;
  const reuse = keepIds(removed, "agd");
  await tx.insert(agendaItems).values(
    list.map((a, position) => ({
      id: reuse(a.id),
      workspaceId: ctx.workspace.id,
      eventId,
      time: a.time,
      title: a.title,
      position,
    })),
  );
}

/** Reloads the event inside the transaction and refuses if a published event became incomplete. */
async function finish(tx: Tx, ctx: WorkspaceContext, eventId: string): Promise<EventDto> {
  const row = await findEventRow(ctx, eventId, tx);
  const { tickets, agenda, speakers: people, guests } = await childrenOf([eventId], tx, true);
  const dto = toDto(row, tickets.get(eventId) ?? [], agenda.get(eventId) ?? [], people.get(eventId) ?? [], guests.get(eventId));
  // Throwing inside the transaction rolls the whole edit back.
  if (row.status === "published" && !dto.readiness.canPublish) {
    throw errors.businessRule(
      "event_not_ready",
      `A published event needs: ${dto.readiness.blocking.join(", ")}.`,
      { missing: dto.readiness.blocking },
    );
  }
  return dto;
}

export async function createEvent(ctx: WorkspaceContext, input: EventFieldsInput): Promise<EventDto> {
  return db.transaction(async (tx) => {
    const title = input.title ?? "Untitled event";
    const id = newId("evt");
    await assertOwnFiles(tx, ctx.workspace.id, [input.cover]);
    // New events start in the workspace's time zone and currency unless the input says otherwise.
    const [defaults] = await tx
      .select({ timezone: workspace.timezone, currency: workspace.currency })
      .from(workspace)
      .where(eq(workspace.id, ctx.workspace.id));
    const timezone = input.timezone ?? defaults?.timezone ?? "Africa/Lagos";
    await tx.insert(events).values({
      cover: "library:ballroom-setup", // the builder's default picture
      currency: defaults?.currency ?? "NGN",
      ...columnsFrom({ ...input, title }, null, { timezone }),
      id,
      workspaceId: ctx.workspace.id,
      slug: await uniqueSlug(tx, ctx.workspace.id, title),
      title,
      status: "draft",
      createdBy: ctx.user.id,
    });
    if (input.tickets) await saveTickets(tx, ctx, id, timezone, input.tickets);
    if (input.agenda) await saveAgenda(tx, ctx, id, input.agenda);
    if (input.speakers) await saveSpeakers(tx, ctx, id, input.speakers);
    return finish(tx, ctx, id);
  });
}

export async function updateEvent(ctx: WorkspaceContext, idOrSlug: string, input: EventFieldsInput): Promise<EventDto> {
  return db.transaction(async (tx) => {
    const current = await findEventRow(ctx, idOrSlug, tx);
    if (current.status === "archived") {
      throw errors.businessRule("event_archived", "Archived events can't be edited.");
    }
    if (input.cover !== undefined) await assertOwnFiles(tx, ctx.workspace.id, [input.cover]);
    const values: Partial<typeof events.$inferInsert> = columnsFrom(input, current);
    // While an event is a draft its web address follows the title. Once it is
    // published, the address stays fixed so shared links keep working.
    if (input.title && current.status === "draft" && input.title !== current.title) {
      values.slug = await uniqueSlug(tx, ctx.workspace.id, input.title, current.id);
    }
    await tx.update(events).set(values).where(eq(events.id, current.id));
    if (input.tickets) await saveTickets(tx, ctx, current.id, values.timezone ?? current.timezone, input.tickets);
    if (input.agenda) await saveAgenda(tx, ctx, current.id, input.agenda);
    if (input.speakers) await saveSpeakers(tx, ctx, current.id, input.speakers);
    return finish(tx, ctx, current.id);
  });
}

export async function publishEvent(ctx: WorkspaceContext, idOrSlug: string): Promise<EventDto> {
  const event = await getEvent(ctx, idOrSlug);
  if (event.status === "archived") throw errors.businessRule("event_archived", "Archived events can't be published.");
  if (!event.readiness.canPublish) {
    throw errors.businessRule("event_not_ready", `Before publishing, add: ${event.readiness.blocking.join(", ")}.`, {
      missing: event.readiness.blocking,
    });
  }
  if (event.status === "published") return event;
  await db
    .update(events)
    .set({ status: "published", publishedAt: new Date() })
    .where(and(eq(events.id, event.id), eq(events.workspaceId, ctx.workspace.id)));
  return getEvent(ctx, event.id);
}

export async function archiveEvent(ctx: WorkspaceContext, idOrSlug: string): Promise<EventDto> {
  const row = await findEventRow(ctx, idOrSlug);
  await db.update(events).set({ status: "archived" }).where(eq(events.id, row.id));
  return getEvent(ctx, row.id);
}

/** A new draft with the same details, tickets, agenda and speakers; dates (and ticket sale dates) are cleared. */
export async function duplicateEvent(ctx: WorkspaceContext, idOrSlug: string): Promise<EventDto> {
  const source = await getEvent(ctx, idOrSlug);
  return createEvent(ctx, {
    title: `${source.title} (copy)`.slice(0, 75),
    category: source.category as EventFieldsInput["category"],
    format: source.format,
    summary: source.summary,
    description: source.description,
    tags: source.tags,
    timezone: source.timezone,
    venueName: source.venueName,
    address: source.address,
    city: source.city,
    onlineUrl: source.onlineUrl,
    currency: source.currency as EventFieldsInput["currency"],
    showTicketsLeft: source.showTicketsLeft,
    absorbFees: source.absorbFees,
    cover: source.cover,
    registrationForm: source.registrationForm,
    platforms: source.platforms as EventFieldsInput["platforms"],
    tickets: source.tickets.map(({ name, priceMinor, capacity }) => ({ name, priceMinor, capacity })),
    agenda: source.agenda.map(({ time, title }) => ({ time, title })),
    speakers: source.speakers.map(({ name, role, bio, photo }) => ({ name, role, bio, photo })),
  });
}

/** Only drafts can be deleted; published events are archived instead, to keep their history. */
export async function deleteEvent(ctx: WorkspaceContext, idOrSlug: string): Promise<void> {
  const row = await findEventRow(ctx, idOrSlug);
  if (row.status !== "draft") {
    throw errors.businessRule("archive_instead", "Only drafts can be deleted. Archive this event instead.");
  }
  await db.delete(events).where(and(eq(events.id, row.id), eq(events.workspaceId, ctx.workspace.id)));
}
```

What changed, in order:
- **`toDto()`** takes the speaker rows and adds the sale fields per ticket (`saleState` uses the event's end, or start if it has no end).
- **`childrenOf(ids, tx, detail)`**: agenda and speakers are only loaded with `detail = true` (one event's page, the builder). The events list and dashboard don't need them, so they skip two queries.
- **`saveTickets()`** gets the event's time zone and turns the sale dates into exact moments with `localToUtc`. `undefined` (left out) keeps the stored value; `null` clears it. End before start: 422 `sales_end_before_start`.
- **`saveSpeakers()`** checks every photo with `assertOwnFiles`, then replaces the list like the agenda.
- **`keepIds()`**: the agenda and speakers are saved by "delete all, insert again". A sent id is reused only if it was one of *this event's* deleted rows, and only once. Before this, an id from another event would have hit the primary key and failed with a 500.
- **`createEvent()`** reads the workspace's time zone and currency as defaults and checks a `file:` cover.
- **`updateEvent()`** checks a `file:` cover and passes the final time zone to `saveTickets`.
- **`duplicateEvent()`** copies speakers too (same photos); ticket sale dates are not copied, like the event dates.

## Step 10: Tests

Tests must never write into your real storage folder. In `backend/vitest.config.ts`, add `import { tmpdir } from "node:os";` and to `test.env`:

```ts
      FILE_STORAGE_DIR: resolve(tmpdir(), "iventis-test-files"),
```

```ts
/**
 * Test settings (Vitest).
 *
 * Tests use the separate TEST database (TEST_DATABASE_URL, e.g. iventis_test),
 * never the development one: tests delete every row between files.
 */
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

// Locally, settings come from iventis/.env. In CI they are set by the workflow.
const envFile = resolve(import.meta.dirname, "../.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const testUrl = process.env.TEST_DATABASE_URL;
if (!testUrl || !new URL(testUrl).pathname.endsWith("_test")) {
  throw new Error("TEST_DATABASE_URL must be set and point at a database whose name ends in _test.");
}

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Point the app code at the test database before anything imports src/env.ts.
    // Uploaded test pictures go to a temporary folder, never the real storage folder.
    env: {
      NODE_ENV: "test",
      DATABASE_URL: testUrl,
      EMAIL_TRANSPORT: "outbox",
      FILE_STORAGE_DIR: resolve(tmpdir(), "iventis-test-files"),
    },
    globalSetup: ["tests/global-setup.ts"],
    setupFiles: ["tests/setup.ts"],
    // Test files share one database, so run them one after another.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
```

The tests make their pictures with sharp, so no picture files are kept in the repository:

```ts
/**
 * Uploads end to end: pictures in and out, profile photos, workspace logos,
 * workspace defaults, and pictures used by events (covers, speakers).
 */
import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { endpoints, handle } from "../src/api/index.ts";
import * as events from "../src/services/events.ts";
import * as files from "../src/services/files.ts";
import { dashboard } from "../src/services/dashboard.ts";
import { updateCurrent } from "../src/services/workspaces.ts";
import { MAX_UPLOAD_BYTES } from "../src/schemas/file.ts";
import { addMember, createWorkspace, request, resetDatabase, signIn, signUp } from "./helpers.ts";

type Route = (r: Request, c?: { params: Promise<Record<string, string>> }) => Promise<Response>;

const routes = {
  upload: handle(endpoints.uploadFile, async ({ ctx, query, request: r }) =>
    files.uploadFile(ctx, query.purpose, await files.readUpload(r)),
  ),
  get: handle(endpoints.getFile, async ({ params, response }) => {
    response.headers.set("Cache-Control", "public, max-age=31536000, immutable");
    return files.readFile(params.id);
  }),
  setAvatar: handle(endpoints.setAvatar, async ({ ctx, request: r }) => files.setAvatar(ctx, await files.readUpload(r))),
  removeAvatar: handle(endpoints.removeAvatar, ({ ctx }) => files.removeAvatar(ctx)),
  setLogo: handle(endpoints.setWorkspaceLogo, async ({ ctx, request: r }) => files.setLogo(ctx, await files.readUpload(r))),
  removeLogo: handle(endpoints.removeWorkspaceLogo, ({ ctx }) => files.removeLogo(ctx)),
  updateWorkspace: handle(endpoints.updateCurrentWorkspace, ({ ctx, body }) => updateCurrent(ctx, body)),
  createEvent: handle(endpoints.createEvent, ({ ctx, body }) => events.createEvent(ctx, body)),
  updateEvent: handle(endpoints.updateEvent, ({ ctx, params, body }) => events.updateEvent(ctx, params.id, body)),
  duplicate: handle(endpoints.duplicateEvent, ({ ctx, params }) => events.duplicateEvent(ctx, params.id)),
  dashboard: handle(endpoints.getDashboard, ({ ctx, query }) => dashboard(ctx, query.range)),
};

/** A picture of the given size, as a phone or laptop would send it. */
const picture = (width: number, height: number, format: "jpeg" | "png" = "jpeg") =>
  sharp({ create: { width, height, channels: 3, background: "#0E8F62" } })[format]().toBuffer();

/** Sends raw bytes, like the browser's fetch(url, { body: file }). */
function send(route: Route, path: string, bytes: Uint8Array | string, cookie?: string, method = "POST", type = "image/jpeg") {
  const headers = new Headers({ "content-type": type });
  if (cookie) headers.set("cookie", cookie);
  return route(new Request(`http://localhost:3000/api/v1${path}`, { method, headers, body: bytes as BodyInit }));
}

const json = async (res: Response) => ({ status: res.status, body: await res.json() });
const withId = (id: string) => ({ params: Promise.resolve({ id }) });

let organiser: string;
let doorStaff: string;
let outsider: string;
let organiserId: string;

beforeAll(async () => {
  await resetDatabase();
  const o = await signUp("Ola Organiser", "ola@example.test");
  organiserId = o.id;
  const ws = await createWorkspace(o.cookie, "Ola Events", "ola-events");
  organiser = o.cookie;
  const d = await signUp("Dayo Door", "dayo@example.test");
  await addMember(ws, d.id, "door_staff");
  doorStaff = await signIn("dayo@example.test");
  const x = await signUp("Xena Outsider", "xena@example.test");
  await createWorkspace(x.cookie, "Xena Events", "xena-events");
  outsider = x.cookie;
});

describe("uploading pictures", () => {
  it("re-encodes a cover as WebP, without metadata, and serves it to anyone with the link", async () => {
    const withGps = await sharp({ create: { width: 1600, height: 900, channels: 3, background: "#123456" } })
      .jpeg()
      .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "6/1 27/1 0/1" } })
      .toBuffer();
    const { status, body } = await json(await send(routes.upload, "/files?purpose=cover", withGps, organiser));
    expect(status).toBe(201);
    expect(body).toMatchObject({ purpose: "cover", contentType: "image/webp", width: 1600, height: 900 });
    expect(body.ref).toBe(`file:${body.id}`);
    expect(body.url).toBe(`/api/v1/files/${body.id}`);

    // Logged out: still served (event pages, listings and emails show it).
    const res = await routes.get(request(`/files/${body.id}`), withId(body.id));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const served = await sharp(new Uint8Array(await res.arrayBuffer())).metadata();
    expect(served.format).toBe("webp");
    expect(served.exif).toBeUndefined(); // the GPS position is gone
  });

  it("turns phone photos the right way up and keeps big covers at 2400 px", async () => {
    // Stored sideways (1000 × 800) with "rotate 90°" in its metadata: seen as 800 × 1000.
    const sideways = await sharp({ create: { width: 1000, height: 800, channels: 3, background: "#fff" } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const turned = await json(await send(routes.upload, "/files?purpose=cover", sideways, organiser));
    expect(turned.body).toMatchObject({ width: 800, height: 1000 });

    const huge = await json(await send(routes.upload, "/files?purpose=cover", await picture(4000, 2000), organiser));
    expect(huge.body).toMatchObject({ width: 2400, height: 1200 });
  });

  it("crops speaker photos to a 512 px square", async () => {
    const { body } = await json(await send(routes.upload, "/files?purpose=speaker", await picture(900, 600, "png"), organiser));
    expect(body).toMatchObject({ purpose: "speaker", width: 512, height: 512 });
  });

  it("refuses pictures that are too small, not pictures, or too big", async () => {
    const small = await json(await send(routes.upload, "/files?purpose=cover", await picture(600, 300), organiser));
    expect(small.status).toBe(422);
    expect(small.body.error.code).toBe("image_too_small");
    expect(small.body.error.message).toContain("800 × 400");

    const text = await json(await send(routes.upload, "/files?purpose=cover", "<svg onload=alert(1)>", organiser, "POST", "image/png"));
    expect(text.status).toBe(415);
    expect(text.body.error.code).toBe("unsupported_image");

    const empty = await json(await send(routes.upload, "/files?purpose=cover", new Uint8Array(0), organiser));
    expect(empty.status).toBe(400);

    const big = await json(await send(routes.upload, "/files?purpose=cover", new Uint8Array(MAX_UPLOAD_BYTES + 1), organiser));
    expect(big.status).toBe(413);
    expect(big.body.error.code).toBe("file_too_large");
  });

  it("checks who may upload, and the purpose", async () => {
    const bytes = await picture(1000, 600);
    expect((await send(routes.upload, "/files?purpose=cover", bytes)).status).toBe(401);
    expect((await send(routes.upload, "/files?purpose=cover", bytes, doorStaff)).status).toBe(403);
    expect((await send(routes.upload, "/files?purpose=avatar", bytes, organiser)).status).toBe(400);
  });

  it("answers 404 for unknown files and 400 for malformed ids", async () => {
    const unknown = "fil_aaaaaaaaaaaaaaaaaaaa";
    expect((await routes.get(request(`/files/${unknown}`), withId(unknown))).status).toBe(404);
    expect((await routes.get(request("/files/../../.env"), withId("../../.env"))).status).toBe(400);
  });
});

describe("profile photo and workspace logo", () => {
  it("sets, replaces (deleting the old one) and removes a profile photo", async () => {
    const first = await json(await send(routes.setAvatar, "/me/avatar", await picture(300, 300), organiser, "PUT"));
    expect(first.status).toBe(200);
    expect(first.body.image).toMatch(/^\/api\/v1\/files\/fil_/);
    const firstId = first.body.image.split("/").pop();

    const second = await json(await send(routes.setAvatar, "/me/avatar", await picture(400, 400), organiser, "PUT"));
    expect(second.body.image).not.toBe(first.body.image);
    expect((await routes.get(request(`/files/${firstId}`), withId(firstId))).status).toBe(404);

    const removed = await json(await routes.removeAvatar(request("/me/avatar", { method: "DELETE", cookie: organiser })));
    expect(removed).toEqual({ status: 200, body: { image: null } });
    expect(organiserId).toBeTruthy();
  });

  it("lets organisers set and remove the logo, not door staff", async () => {
    const set = await json(await send(routes.setLogo, "/workspaces/current/logo", await picture(200, 200), organiser, "PUT"));
    expect(set.status).toBe(200);
    expect(set.body.logo).toMatch(/^\/api\/v1\/files\/fil_/);
    expect((await send(routes.setLogo, "/workspaces/current/logo", await picture(200, 200), doorStaff, "PUT")).status).toBe(403);
    const removed = await json(await routes.removeLogo(request("/workspaces/current/logo", { method: "DELETE", cookie: organiser })));
    expect(removed.body.logo).toBeNull();
  });

  it("saves the workspace's time zone and currency, used by new events and the dashboard", async () => {
    const bad = await json(await routes.updateWorkspace(request("/workspaces/current", { method: "PATCH", cookie: organiser, body: { timezone: "Mars/Base" } })));
    expect(bad.status).toBe(400);
    const ok = await json(
      await routes.updateWorkspace(request("/workspaces/current", { method: "PATCH", cookie: organiser, body: { timezone: "Europe/London", currency: "GBP" } })),
    );
    expect(ok.body).toMatchObject({ timezone: "Europe/London", currency: "GBP" });

    const event = await json(await routes.createEvent(request("/events", { method: "POST", cookie: organiser, body: { title: "London meetup" } })));
    expect(event.body).toMatchObject({ timezone: "Europe/London", currency: "GBP" });
    const dash = await json(await routes.dashboard(request("/dashboard", { cookie: organiser })));
    expect(dash.body.timezone).toBe("Europe/London");

    // Put the defaults back for the tests below.
    await routes.updateWorkspace(request("/workspaces/current", { method: "PATCH", cookie: organiser, body: { timezone: "Africa/Lagos", currency: "NGN" } }));
  });
});

describe("pictures, speakers and sale dates on events", () => {
  let eventId: string;
  let cover: string;
  let photo: string;
  let foreign: string;

  beforeAll(async () => {
    cover = (await json(await send(routes.upload, "/files?purpose=cover", await picture(1200, 600), organiser))).body.ref;
    photo = (await json(await send(routes.upload, "/files?purpose=speaker", await picture(300, 300), organiser))).body.ref;
    foreign = (await json(await send(routes.upload, "/files?purpose=speaker", await picture(300, 300), outsider))).body.ref;
    const created = await json(
      await routes.createEvent(
        request("/events", {
          method: "POST",
          cookie: organiser,
          body: { title: "Design Meetup", startsLocal: "2030-05-10T18:00", endsLocal: "2030-05-10T21:00" },
        }),
      ),
    );
    eventId = created.body.id;
  });

  const patch = async (body: object) =>
    json(await routes.updateEvent(request(`/events/${eventId}`, { method: "PATCH", cookie: organiser, body }), withId(eventId)));

  it("uses an uploaded cover, and refuses another workspace's picture", async () => {
    expect((await patch({ cover })).body.cover).toBe(cover);
    const refused = await patch({ cover: foreign });
    expect(refused.status).toBe(422);
    expect(refused.body.error.code).toBe("file_not_found");
    expect((await patch({ cover: "file:fil_notreal" })).status).toBe(400);
  });

  it("saves speakers in order, keeps their ids, and copies them with the event", async () => {
    const saved = await patch({
      speakers: [
        { name: "Ngozi Eze", role: "Host · Lagos Founders", bio: null, photo },
        { name: "Marco Bianchi", role: "VP Product, Paystack", bio: "Builds payments.", photo: null },
      ],
    });
    expect(saved.status).toBe(200);
    expect(saved.body.speakers).toHaveLength(2);
    expect(saved.body.speakers[0]).toMatchObject({ name: "Ngozi Eze", photo, photoUrl: `/api/v1/files/${photo.slice(5)}` });
    expect(saved.body.speakers[0].id).toMatch(/^spk_/);

    const [ngozi, marco] = saved.body.speakers;
    const reordered = await patch({ speakers: [{ ...marco }, { ...ngozi, role: "Host" }] });
    expect(reordered.body.speakers.map((s: { id: string }) => s.id)).toEqual([marco.id, ngozi.id]);
    expect(reordered.body.speakers[1].role).toBe("Host");

    const refused = await patch({ speakers: [{ name: "Spy", role: null, bio: null, photo: foreign }] });
    expect(refused.status).toBe(422);

    const copy = await json(await routes.duplicate(request(`/events/${eventId}/duplicate`, { method: "POST", cookie: organiser }), withId(eventId)));
    expect(copy.body.speakers.map((s: { name: string }) => s.name)).toEqual(["Marco Bianchi", "Ngozi Eze"]);
    expect(copy.body.speakers[0].id).not.toBe(marco.id);

    // An id from another event (or made up) is not reused: the speaker gets a new id, no clash.
    const borrowed = await patch({ speakers: [{ id: copy.body.speakers[0].id, name: "Borrowed", role: null, bio: null, photo: null }, { id: "spk_madeup", name: "Made up", role: null, bio: null, photo: null }] });
    expect(borrowed.status).toBe(200);
    expect(borrowed.body.speakers[0].id).not.toBe(copy.body.speakers[0].id);
    expect(borrowed.body.speakers[1].id).not.toBe("spk_madeup");
  });

  it("saves ticket sale dates in the event's time zone and says whether each ticket is on sale", async () => {
    const saved = await patch({
      tickets: [
        { name: "Early bird", priceMinor: 500_000, capacity: 50, salesStartLocal: "2026-01-01T09:00", salesEndLocal: "2026-02-01T23:59" },
        { name: "Regular", priceMinor: 900_000, capacity: 100, salesStartLocal: "2029-12-01T09:00", salesEndLocal: null },
        { name: "Door", priceMinor: 1_000_000, capacity: null },
      ],
    });
    expect(saved.status).toBe(200);
    const [early, regular, door] = saved.body.tickets;
    expect(early).toMatchObject({ salesStartLocal: "2026-01-01T09:00", salesEnd: "2026-02-01T22:59:00.000Z", saleState: "ended" });
    expect(regular).toMatchObject({ salesEndLocal: null, saleState: "scheduled" });
    expect(door).toMatchObject({ salesStart: null, salesEnd: null, saleState: "on_sale" });

    // Leaving the dates out keeps them.
    const kept = await patch({ tickets: saved.body.tickets.map(({ id, name, priceMinor, capacity }: Record<string, unknown>) => ({ id, name, priceMinor, capacity })) });
    expect(kept.body.tickets[0].salesStartLocal).toBe("2026-01-01T09:00");

    const backwards = await patch({
      tickets: [{ name: "Early bird", priceMinor: 0, capacity: 10, salesStartLocal: "2030-03-01T09:00", salesEndLocal: "2030-02-01T09:00" }],
    });
    expect(backwards.status).toBe(422);
    expect(backwards.body.error.code).toBe("sales_end_before_start");
  });
});
```

```ts
/** When is a ticket type on sale? (src/shared/tickets.ts) */
import { describe, expect, it } from "vitest";
import { saleState } from "../src/shared/tickets.ts";

const now = new Date("2030-05-01T12:00:00Z");
const open = { salesStart: null, salesEnd: null, capacity: 100, sold: 10 };

describe("saleState", () => {
  it("is on sale with no dates set, until the event is over", () => {
    expect(saleState(open, "2030-05-10T20:00:00Z", now)).toBe("on_sale");
    expect(saleState(open, "2030-04-30T20:00:00Z", now)).toBe("ended");
    expect(saleState(open, null, now)).toBe("on_sale");
  });

  it("waits for the start and stops at the end", () => {
    expect(saleState({ ...open, salesStart: "2030-05-02T00:00:00Z" }, null, now)).toBe("scheduled");
    expect(saleState({ ...open, salesStart: "2030-05-01T12:00:00Z" }, null, now)).toBe("on_sale"); // opens on the minute
    expect(saleState({ ...open, salesEnd: "2030-05-01T12:00:00Z" }, null, now)).toBe("ended"); // closes on the minute
  });

  it("says sold out when every place is taken, but ended wins once sales are over", () => {
    expect(saleState({ ...open, sold: 100 }, null, now)).toBe("sold_out");
    expect(saleState({ ...open, capacity: null, sold: 5000 }, null, now)).toBe("on_sale");
    expect(saleState({ ...open, sold: 100, salesEnd: "2030-04-01T00:00:00Z" }, null, now)).toBe("ended");
  });
});
```

Run `npm test`: 12 files, 121 tests.

## Step 11: Frontend wiring (summary)

The frontend is not documented line by line (see README), but these parts call the API and are worth knowing:

- **`frontend/next.config.ts`**: `images.localPatterns` allows `next/image` to resize only our bundled pictures and uploads, never other paths or query strings:

```ts
    localPatterns: [
      { pathname: "/_next/static/media/**", search: "" },
      { pathname: "/api/v1/files/**", search: "" },
    ],
```

  Once `localPatterns` is set, anything not listed is refused (400), so the bundled-images line is needed too.
- **`frontend/src/lib/api.ts`** gains `upload(path, file, method)`: checks type and size in the browser first, then sends the file as the raw body with its own `Content-Type`.

```ts
/**
 * Calling our own API from the browser: `await api("/events/x/guests", { method: "POST", body })`.
 * Throws ApiError with the server's message, so a form can show it as is.
 */
import { ACCEPTED_IMAGES, MAX_UPLOAD_BYTES } from "@iventis/backend/schemas/file";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown> | undefined;
  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** Field → message, from a 400 validation error ({ issues: [{ path, message }] }). */
  get fieldErrors(): Record<string, string> {
    const issues = (this.details?.issues ?? []) as { path: string; message: string }[];
    return Object.fromEntries(issues.map((i) => [i.path, i.message]));
  }
}

const FALLBACK = "Something went wrong. Please try again.";

/** The API error inside a failed response (or a generic one). */
export async function apiError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as { error?: { code?: string; message?: string; details?: Record<string, unknown> } };
    return new ApiError(res.status, body.error?.code ?? "unknown", body.error?.message ?? FALLBACK, body.error?.details);
  } catch {
    return new ApiError(res.status, "unknown", FALLBACK);
  }
}

export async function api<T>(
  path: string,
  { method = "GET", body, signal }: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      signal,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiError(0, "offline", "We couldn't reach Iventis. Check your connection and try again.");
  }
  if (!res.ok) throw await apiError(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/**
 * Sends a picture as the raw request body (our upload endpoints take bytes, not forms):
 *   const file = await upload<FileDto>("/files?purpose=cover", input.files[0]);
 * Type and size are checked here first, so the person hears at once and nothing is sent.
 */
export async function upload<T>(path: string, file: File, method = "POST"): Promise<T> {
  if (!ACCEPTED_IMAGES.split(",").includes(file.type)) {
    throw new ApiError(415, "unsupported_image", "Use a JPEG, PNG, WebP or GIF picture.");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new ApiError(413, "file_too_large", `Use a picture under ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`);
  }
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, { method, headers: { "Content-Type": file.type }, body: file });
  } catch {
    throw new ApiError(0, "offline", "We couldn't reach Iventis. Check your connection and try again.");
  }
  if (!res.ok) throw await apiError(res);
  return (await res.json()) as T;
}
```

- **`frontend/src/lib/covers.ts`**: `coverImage()` turns `file:fil_…` into `/api/v1/files/fil_…`. An upload is a URL string, not an imported image, so every `<Image>` showing a cover needs `width` and `height` (or `fill`); the builder's two cover images got them.
- **Event builder** (`EventBuilder.tsx`):
  - "Replace" on the cover uploads at once (spinner, then the new cover in the section and the live preview); errors show under the cover;
  - Speakers & hosts: cards with photo or initials, "Add speaker" opens an editor (photo, name, role, bio, Remove, Done); a speaker is saved once they have a name; "Request bios by email" is disabled until email (Phase 3);
  - each ticket has a folded "On sale now until the event ends · Set dates" line that opens two date-and-time fields;
  - `defaults` prop: `/events/new` now loads the workspace (inside `<Suspense>`) and starts the form in its time zone and currency;
  - the section menu said "Date &amp;amp; time": `&amp;` inside a JavaScript string is not decoded. It is "Date & time" now.
- **Event page**: ticket rows show "Opens 12 Nov", "Sold out" or "Sales ended"; the "Speakers' bios collected" checklist item is ticked when every speaker has a bio, otherwise it links to the builder's Speakers section.
- **Settings** (`frontend/src/components/app/settings.tsx`, new): "Your profile" (photo, name via `authClient.updateUser`, email read-only) and "Workspace" (logo, name, time zone, currency; read-only with a note for editors and door staff). After a photo or logo change it calls `authClient.$store.notify("$sessionSignal")` / `("$activeOrgSignal")` so the top-bar avatar and the sidebar badge reload at once. The sidebar badge shows the logo when there is one.

## Step 12: Seed

In `backend/scripts/seed.ts`:
- each demo person gets the profile photo the design shows for them (Amara p1, Daniel p2, Chloe p3, Tunde p6), through `setAvatar()`;
- the summit gets three speakers through `uploadFile()`: Marco Bianchi (p4) and Hannah Cole (p5) with photos and bios, Ngozi Eze without either, so the builder's initials and the checklist's "Add bios" have something to show;
- the summit's Early bird sold from 40 days ago until a week ago (so it says "Sales ended"); Standard stops the night before;
- `removeDemoData()` first deletes the demo files' rows **and their bytes in storage**; without that, every reseed would leave six orphaned files on disk.

Run `npm run db:seed` twice, then count the files: `find storage -type f | wc -l` prints `6` both times.

## Verify the whole guide

- [ ] `npx tsc --noEmit -p backend`, `npm run typecheck`, `npm run lint` and `npm test` (121 tests) pass
- [ ] `npm run build` lists `/api/v1/files`, `/api/v1/files/[id]`, `/api/v1/me/avatar` and `/api/v1/workspaces/current/logo`
- [ ] As Amara, the top bar shows her photo.
- [ ] The summit's builder (`/events/lagos-product-summit-2026/edit`):
  - Speakers shows Marco and Hannah with photos and Ngozi with initials;
  - open Ngozi, add a photo and a bio, wait for "All changes saved", reload: both are still there;
  - "Replace" a cover with a 1800 × 900 JPEG: the cover and the live preview change; reload keeps it;
  - Early bird shows "On sale … – …" with its two dates.
- [ ] The summit's event page: Early bird says "Sales ended"; after Ngozi has a bio, "Speakers' bios collected" is ticked.
- [ ] Settings › Workspace: upload a logo → the sidebar badge shows it without a reload. Change the time zone to London and currency to USD, save, open Create event: the time zone select says London and the currency USD. Change them back.
- [ ] As Tunde, Settings › Workspace is read-only with "Only organisers can change workspace settings", and `fetch("/api/v1/workspaces/current/logo", { method: "DELETE" })` answers 403. His own profile can be changed.
- [ ] At 390 px wide, the builder and Settings don't scroll sideways.
- [ ] `git status` shows no `storage/` folder.
- [ ] Your push's GitHub Actions run is green.

## Troubleshooting

- **`Cannot find namespace 'sharp'`:** sharp 0.35 ships ES module types; import the type by name: `import sharp, { type Metadata } from "sharp";`.
- **`npm i sharp -w backend` fails with "reading 'location'":** see Step 1 (add it by hand, then `npm install`).
- **An uploaded cover shows a broken image, and the server log says `"url" parameter is not allowed`:** `images.localPatterns` is missing the `/api/v1/files/**` line, or the src has a query string.
- **Library covers broke after adding `localPatterns`:** the `/_next/static/media/**` line is missing.
- **`Image with src "/api/v1/files/…" is missing required "width" property`:** an `<Image>` showing a cover has no `width`/`height`/`fill`. Static imports carry their size; uploads don't.
- **Upload answers 415 for a photo from an iPhone:** the input used `accept="image/*"` and the phone sent HEIC. Use `ACCEPTED_IMAGES`.
- **A speaker added in the builder disappears after reload:** they had no name; speakers without a name aren't saved.
- **Ticket save answers 422 `sales_end_before_start`:** the end is before (or equal to) the start. Both are in the event's time zone.
- **Tests write pictures into `storage/`:** `FILE_STORAGE_DIR` is missing from `vitest.config.ts`.
- **"Vitest failed to find the runner" on every test file at once:** a one-off start-up failure of the test runner, not your code. Run `npm test` again.
- **After `npm run db:seed` the browser shows the login page:** the seed recreates the demo users, so old sessions end. Log in again.

## Versions used

- sharp 0.35.6 (new direct dependency of `backend/`). Everything else as in guide 11.
