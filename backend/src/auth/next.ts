/**
 * Next.js glue: turns the auth endpoints into Route Handlers.
 * Used by frontend/src/app/api/v1/auth/[...all]/route.ts.
 */
import { toNextJsHandler } from "better-auth/next-js";
import { auth } from "./auth.ts";

export const authRouteHandlers = toNextJsHandler(auth);
