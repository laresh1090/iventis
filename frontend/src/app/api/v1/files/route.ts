/** POST /api/v1/files?purpose=cover|speaker (body: the picture's bytes) */
import { endpoints, handle } from "@iventis/backend/api";
import { readUpload, uploadFile } from "@iventis/backend/services/files";

export const POST = handle(endpoints.uploadFile, async ({ ctx, query, request }) =>
  uploadFile(ctx, query.purpose, await readUpload(request)),
);
