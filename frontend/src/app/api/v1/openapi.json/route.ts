/**
 * GET /api/v1/openapi.json
 * The API description, generated from the endpoint definitions. It only
 * changes when the code changes, so it is built once at build time and
 * served as a static file.
 */
import { endpoints } from "@iventis/backend/api";
import { buildOpenApiDocument } from "@iventis/backend/api/openapi";
import { env } from "@iventis/backend/env";

export function GET() {
  return Response.json(buildOpenApiDocument(endpoints, env.APP_URL));
}
