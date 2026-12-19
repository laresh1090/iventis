/**
 * Runs before every matching request.
 *
 *   - Organiser app pages need a login: without a session cookie, go to /login
 *     and come back afterwards (?next=...).
 *
 * This is a fast first filter that only looks at the cookie. Real checks
 * (is the session valid? may this user do this?) happen in the API and server code.
 */
import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "@iventis/backend/auth/cookies";

const APP_PATHS = ["/dashboard", "/events", "/contacts", "/emails", "/analytics", "/sync", "/pages", "/checkin", "/settings", "/onboarding"];

const startsWithAny = (path: string, list: string[]) => list.some((p) => path === p || path.startsWith(p + "/"));

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasSession = Boolean(getSessionCookie(request));

  if (!hasSession && startsWithAny(pathname, APP_PATHS)) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", pathname + search);
    return NextResponse.redirect(login);
  }

  return NextResponse.next();
}

export const config = {
  // Only page routes that need a decision; never API, static files or images.
  matcher: [
    "/dashboard/:path*", "/events/:path*", "/contacts/:path*", "/emails/:path*", "/analytics/:path*",
    "/sync/:path*", "/pages/:path*", "/checkin/:path*", "/settings/:path*", "/onboarding/:path*",
  ],
};
