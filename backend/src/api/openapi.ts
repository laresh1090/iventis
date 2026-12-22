/**
 * Builds the OpenAPI 3.1 document (served at GET /api/v1/openapi.json) from
 * the endpoint definitions. Nothing is written by hand: add an endpoint to
 * src/api/endpoints and it appears here.
 *
 * Zod 4 converts schemas to JSON Schema itself (z.toJSONSchema), and
 * OpenAPI 3.1 uses JSON Schema directly.
 */
import { z } from "zod";
import type { EndpointDef } from "./endpoint.ts";
import { errorBodySchema } from "./errors.ts";

type JsonSchema = Record<string, unknown> & {
  properties?: Record<string, Record<string, unknown>>;
  required?: string[];
};

const toSchema = (schema: z.ZodType, io: "input" | "output"): JsonSchema => {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(schema, { io, unrepresentable: "any" }) as JsonSchema;
  return rest;
};

/** Path params and query fields become OpenAPI "parameters". */
function parametersOf(schema: z.ZodType | undefined, location: "path" | "query") {
  if (!schema) return [];
  const json = toSchema(schema, "input");
  return Object.entries(json.properties ?? {}).map(([name, property]) => ({
    name,
    in: location,
    required: location === "path" || (json.required ?? []).includes(name),
    description: property.description,
    schema: property,
  }));
}

const errorStatuses: Record<number, string> = {
  400: "Invalid input",
  401: "Not logged in",
  403: "Not allowed (not a member, or the role lacks the permission)",
  404: "Not found",
  409: "Conflict",
  413: "File too large",
  415: "Not a supported picture",
  429: "Too many requests",
  500: "Server error",
};

export function buildOpenApiDocument(endpoints: Record<string, EndpointDef>, serverUrl: string) {
  const paths: Record<string, Record<string, unknown>> = {};

  for (const e of Object.values(endpoints)) {
    const status = e.successStatus ?? (e.response === null ? 204 : e.method === "POST" ? 201 : 200);
    const errorCodes = [400, 500];
    if (e.access !== "public") errorCodes.push(401);
    if (e.access === "workspace") errorCodes.push(403);
    if (e.rateLimit !== false) errorCodes.push(429);
    if (e.method !== "GET" && e.method !== "POST") errorCodes.push(404, 409);
    if (e.consumes === "image") errorCodes.push(413, 415);

    const parameters = [...parametersOf(e.params, "path"), ...parametersOf(e.query, "query")];
    if (e.access === "workspace") {
      parameters.push({
        name: "X-Workspace-Id",
        in: "header" as "path",
        required: false,
        description: "Workspace to act in. Defaults to the session's current workspace.",
        schema: { type: "string" },
      });
    }

    const permission = e.permission
      ? Object.entries(e.permission)
          .map(([resource, actions]) => `${resource}:${(actions ?? []).join("|")}`)
          .join(", ")
      : null;

    paths[e.path] ??= {};
    paths[e.path]![e.method.toLowerCase()] = {
      operationId: e.id,
      summary: e.summary,
      description:
        [e.description, permission && `Requires permission: \`${permission}\`.`].filter(Boolean).join("\n\n") ||
        undefined,
      tags: [e.tag],
      security: e.access === "public" ? [] : [{ sessionCookie: [] }],
      ...(e.access === "workspace" && e.permission ? { "x-permission": e.permission } : {}),
      parameters: parameters.length ? parameters : undefined,
      requestBody: e.body
        ? { required: true, content: { "application/json": { schema: toSchema(e.body, "input") } } }
        : e.consumes === "image"
          ? {
              required: true,
              description: "The picture's bytes (JPEG, PNG, WebP or GIF, up to 10 MB), not JSON.",
              content: { "image/*": { schema: { type: "string", format: "binary" } } },
            }
          : undefined,
      responses: {
        [status]: e.response
          ? {
              description: "Success",
              content:
                e.produces === "image"
                  ? { "image/*": { schema: { type: "string", format: "binary" } } }
                  : { [e.produces ?? "application/json"]: { schema: toSchema(e.response, "output") } },
            }
          : { description: "Success, no body" },
        ...Object.fromEntries(
          [...new Set(errorCodes)]
            .sort()
            .map((code) => [code, { $ref: `#/components/responses/Error${code}` }]),
        ),
      },
    };
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "Iventis API",
      version: "1",
      description:
        "REST API used by the Iventis web app and browser extension. All errors use the Error shape. " +
        "Lists are paginated with ?limit and ?cursor. Login endpoints live under /api/v1/auth.",
    },
    servers: [{ url: `${serverUrl}/api/v1` }],
    tags: [...new Set(Object.values(endpoints).map((e) => e.tag))].map((name) => ({ name })),
    paths,
    components: {
      schemas: { Error: toSchema(errorBodySchema, "output") },
      responses: Object.fromEntries(
        Object.entries(errorStatuses).map(([code, description]) => [
          `Error${code}`,
          { description, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
        ]),
      ),
      securitySchemes: {
        sessionCookie: {
          type: "apiKey",
          in: "cookie",
          name: "better-auth.session_token",
          description: "Set by logging in through /api/v1/auth. Browser clients send it automatically.",
        },
      },
    },
  };
}
