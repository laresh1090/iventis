/**
 * Endpoint definitions: the contract of one API route, written once.
 *
 * A definition says the method, path, who may call it, which permission it
 * needs, and the Zod schemas for its input and output. The same object is used
 *   1. by the route wrapper (handler.ts) to check access and validate input,
 *   2. by the OpenAPI generator (openapi.ts) to document the route,
 *   3. later by the extension, to share the exact request and response types.
 */
import type { z } from "zod";
import type { Permission } from "../auth/permissions.ts";
import type { Access } from "./context.ts";
import type { RateLimitRule } from "./rate-limit.ts";

export type HttpMethod = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export type EndpointDef = {
  /** Unique id, "area.action". Also the OpenAPI operationId and the rate-limit bucket. */
  id: string;
  method: HttpMethod;
  /** Path after /api/v1, with {name} for path parameters: "/events/{id}". */
  path: string;
  summary: string;
  description?: string;
  tag: string;
  access: Access;
  /** Checked after the workspace is known (only for access "workspace"). */
  permission?: Permission;
  /**
   * Also accept the browser extension's token (Authorization: Bearer ivx_...),
   * as well as the login session. Off by default: the extension can only use
   * endpoints made for it (D-67).
   */
  extension?: boolean;
  params?: z.ZodType;
  query?: z.ZodType;
  body?: z.ZodType;
  /**
   * "image": the request body is a picture's raw bytes (Content-Type image/jpeg,
   * image/png...), not JSON. The handler reads it with readUpload(request).
   */
  consumes?: "application/json" | "image";
  /** The success body. null means "no body" (204). */
  response: z.ZodType | null;
  /**
   * Media type of the success body. Default JSON. For "text/csv" the handler
   * returns the file's text (a string) and sets Content-Disposition itself.
   * For "image" it returns { bytes, contentType } (use imageBody as `response`).
   */
  produces?: "application/json" | "text/csv" | "image";
  /** Success status. Default: 201 for POST, 204 when response is null, else 200. */
  successStatus?: number;
  /** Override the default limit, or false to switch it off (health checks). */
  rateLimit?: RateLimitRule | false;
};

/** Keeps the exact literal types (access, schemas) of a definition. */
export function defineEndpoint<const D extends EndpointDef>(def: D): D {
  return def;
}
