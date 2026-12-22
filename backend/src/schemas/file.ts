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
