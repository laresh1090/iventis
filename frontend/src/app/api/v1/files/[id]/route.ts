/** GET /api/v1/files/{id}: an uploaded picture, cached for a year (files never change). */
import { endpoints, handle } from "@iventis/backend/api";
import { readFile } from "@iventis/backend/services/files";

export const GET = handle(endpoints.getFile, async ({ params, response }) => {
  const file = await readFile(params.id);
  response.headers.set("Cache-Control", "public, max-age=31536000, immutable");
  return file;
});
