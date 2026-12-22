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
