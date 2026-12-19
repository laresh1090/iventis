import "server-only";
/**
 * Server pages that show workspace data call `requireWorkspace()`.
 * It reads the login cookie, finds the current workspace and returns the
 * context that backend services expect. Without a login it redirects to
 * /login; without a workspace, to /onboarding.
 *
 * It reads request headers, so it must run inside a <Suspense> boundary
 * (Next.js cacheComponents).
 */
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { pageContext } from "@iventis/backend/api";

export async function requireWorkspace() {
  const result = await pageContext(await headers());
  if ("redirect" in result) redirect(result.redirect === "login" ? "/login" : "/onboarding");
  return result.ctx;
}
