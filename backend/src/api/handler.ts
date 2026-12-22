/**
 * The route wrapper. Every /api/v1 route is built with it:
 *
 *   export const PATCH = handle(endpoints.updateCurrentWorkspace, ({ ctx, body }) =>
 *     workspaces.updateCurrent(ctx, body),
 *   );
 *
 * For each request it does, in order:
 *   1. give the request an id (X-Request-Id), returned on every response
 *   2. find the logged-in user (from the session cookie)
 *   3. count the request against the rate limit; 429 if over;
 *      then 401 if the route needs a logged-in user and there is none
 *   4. pick the workspace and check membership + permission; 403 if not allowed
 *   5. validate path params, query and JSON body with the endpoint's schemas; 400 if invalid
 *   6. run the handler and send its result as JSON
 *   7. turn any thrown error into the standard error JSON
 *
 * Route files stay a few lines long, and every route behaves the same way.
 */
import { connection } from "next/server";
import { z } from "zod";
import { env } from "../env.ts";
import {
  assertCan,
  resolveCaller,
  resolveWorkspace,
  type ContextFor,
  type UserContext,
} from "./context.ts";
import type { EndpointDef } from "./endpoint.ts";
import { AppError, errors, type ErrorBody } from "./errors.ts";
import type { ImageBody } from "./image-body.ts";
import { clientIp, consume, type RateLimitRule } from "./rate-limit.ts";

/** Default limits per caller per endpoint. */
const DEFAULT_LIMITS: Record<"anonymous" | "user", RateLimitRule> = {
  anonymous: { max: 60, window: 60 },
  user: { max: 300, window: 60 },
};

type Infer<S> = S extends z.ZodType ? z.output<S> : undefined;

export type HandlerInput<E extends EndpointDef> = {
  ctx: ContextFor<E["access"]>;
  params: Infer<E["params"]>;
  query: Infer<E["query"]>;
  body: Infer<E["body"]>;
  request: Request;
  /** Change the success status or add headers from inside the handler. */
  response: { status: number; headers: Headers };
};

type HandlerResult<E extends EndpointDef> = E["response"] extends z.ZodType
  ? z.input<E["response"]>
  : void;

/** What Next.js passes as the second argument to a route handler. */
type RouteContext = { params?: Promise<Record<string, string | string[] | undefined>> };

export function handle<const E extends EndpointDef>(
  endpoint: E,
  fn: (input: HandlerInput<E>) => Promise<HandlerResult<E>> | HandlerResult<E>,
) {
  return async function route(request: Request, routeContext?: RouteContext): Promise<Response> {
    // Never cache or prerender an API response; run at request time.
    await connection();

    const requestId = requestIdFrom(request.headers);
    const headers = new Headers({ "X-Request-Id": requestId, "Cache-Control": "no-store" });

    try {
      // 2. Who is calling
      const caller = await resolveCaller(request.headers, requestId, endpoint.extension === true);

      // 3. Rate limit, per endpoint and per user (or per IP when logged out).
      //    Done before the login check so logged-out guessing is limited too.
      if (endpoint.rateLimit !== false) {
        const rule = endpoint.rateLimit ?? (caller.user ? DEFAULT_LIMITS.user : DEFAULT_LIMITS.anonymous);
        const who = caller.user ? `u:${caller.user.id}` : `ip:${clientIp(request.headers)}`;
        const result = await consume(`api:${endpoint.id}:${who}`, rule);
        headers.set("RateLimit-Limit", String(result.limit));
        headers.set("RateLimit-Remaining", String(result.remaining));
        headers.set("RateLimit-Reset", String(result.resetSeconds));
        if (!result.allowed) {
          headers.set("Retry-After", String(result.resetSeconds));
          throw errors.rateLimited(result.resetSeconds);
        }
      }

      if (endpoint.access !== "public" && !caller.user) throw errors.unauthorized();

      // 4. Workspace and permission
      let ctx: ContextFor<E["access"]>;
      if (endpoint.access === "workspace") {
        const workspaceCtx = await resolveWorkspace(caller as UserContext, request.headers);
        if (endpoint.permission) assertCan(workspaceCtx, endpoint.permission);
        ctx = workspaceCtx as ContextFor<E["access"]>;
      } else {
        ctx = caller as ContextFor<E["access"]>;
      }

      // 5. Input
      const params = endpoint.params
        ? validate(endpoint.params, (await routeContext?.params) ?? {}, "params")
        : undefined;
      const query = endpoint.query
        ? validate(endpoint.query, searchParamsToObject(new URL(request.url).searchParams), "query")
        : undefined;
      const body = endpoint.body ? validate(endpoint.body, await readJson(request), "body") : undefined;

      // 6. Run
      const response = {
        status:
          endpoint.successStatus ?? (endpoint.response === null ? 204 : endpoint.method === "POST" ? 201 : 200),
        headers,
      };
      const result = await fn({ ctx, params, query, body, request, response } as HandlerInput<E>);

      if (endpoint.response === null || response.status === 204) {
        return new Response(null, { status: response.status, headers });
      }
      if (endpoint.produces === "image") {
        const { bytes, contentType } = result as unknown as ImageBody;
        headers.set("Content-Type", contentType);
        headers.set("Content-Length", String(bytes.byteLength));
        // Uploaded content: never let a browser treat it as a page or run anything in it.
        headers.set("X-Content-Type-Options", "nosniff");
        headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
        return new Response(bytes as Uint8Array<ArrayBuffer>, { status: response.status, headers });
      }
      if (endpoint.produces === "text/csv") {
        headers.set("Content-Type", "text/csv; charset=utf-8");
        return new Response(result as string, { status: response.status, headers });
      }
      // Outside production, check the handler returned what the endpoint promises,
      // so the API docs and the real responses never drift apart.
      if (env.NODE_ENV !== "production") {
        const check = endpoint.response.safeParse(result);
        if (!check.success) {
          throw new Error(
            `Response of ${endpoint.id} does not match its schema:\n${z.prettifyError(check.error)}`,
          );
        }
      }
      return Response.json(result, { status: response.status, headers });
    } catch (err) {
      return errorResponse(err, requestId, headers, endpoint.id);
    }
  };
}

/** Turns any thrown value into the standard error response. */
export function errorResponse(err: unknown, requestId: string, headers: Headers, where: string): Response {
  let status = 500;
  let body: ErrorBody;
  if (err instanceof AppError) {
    status = err.status;
    body = { error: { code: err.code, message: err.message, requestId, details: err.details } };
  } else {
    // Our bug. Log everything on the server; tell the client nothing internal.
    console.error(`[api] ${where} failed (request ${requestId}):`, err);
    body = {
      error: {
        code: "internal_error",
        message: "Something went wrong on our side. Please try again.",
        requestId,
      },
    };
  }
  return Response.json(body, { status, headers });
}

function validate<S extends z.ZodType>(schema: S, value: unknown, where: "params" | "query" | "body") {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw errors.invalidInput(
    where === "body" ? "Some fields are not valid." : `The request ${where === "query" ? "query string" : "path"} is not valid.`,
    {
      in: where,
      issues: result.error.issues.map((issue) => ({
        // For unknown fields, name the fields themselves instead of their parent.
        path: [...issue.path, ...(issue.code === "unrecognized_keys" ? [issue.keys.join(", ")] : [])]
          .map(String)
          .join("."),
        message: issue.message,
      })),
    },
  );
}

async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (!text.trim()) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError(400, "invalid_json", "The request body is not valid JSON.");
  }
}

/** ?a=1&b=2&b=3 -> { a: "1", b: ["2", "3"] } */
function searchParamsToObject(params: URLSearchParams): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(params.keys())) {
    const all = params.getAll(key);
    out[key] = all.length > 1 ? all : all[0]!;
  }
  return out;
}

/** Reuse a sane incoming X-Request-Id (from a proxy), or make a new one. */
function requestIdFrom(headers: Headers): string {
  const incoming = headers.get("x-request-id");
  return incoming && /^[\w.-]{8,64}$/.test(incoming) ? incoming : `req_${crypto.randomUUID().replaceAll("-", "")}`;
}
