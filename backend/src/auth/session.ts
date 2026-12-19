/**
 * Server-side session helpers for API routes and server pages.
 */
import { auth } from "./auth.ts";

/** The logged-in user and session for this request, or null. */
export async function getSession(headers: Headers) {
  return auth.api.getSession({ headers });
}
