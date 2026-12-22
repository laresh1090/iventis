/**
 * Who is calling, and in which workspace.
 *
 * Every API route gets a context ("ctx") built from the request:
 *   - PublicContext     anyone; `user` may be null
 *   - UserContext       a logged-in user
 *   - WorkspaceContext  a logged-in user acting inside one workspace they belong to
 *
 * Services take a context as their first argument. Because the context is a
 * plain object, scripts (seed data) and tests can build one by hand without
 * any HTTP request.
 */
import { and, eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { membership } from "../db/schema/index.ts";
import { getSession } from "../auth/session.ts";
import { findTokenOwner } from "../auth/extension-token.ts";
import { can, parseRoles, type Permission, type RoleName } from "../auth/permissions.ts";
import { AppError, errors } from "./errors.ts";

export type Access = "public" | "user" | "workspace";

export type ContextUser = { id: string; email: string; name: string; image: string | null };

export type PublicContext = {
  requestId: string;
  user: ContextUser | null;
  /** The login session's id, or "ext:<token id>" when the extension is calling. */
  sessionId: string | null;
  /** "extension" when the call came with an extension token (Bearer), else "session". */
  via: "session" | "extension";
  /** The workspace saved in the login session ("current workspace"), if any. */
  activeWorkspaceId: string | null;
};
export type UserContext = PublicContext & { user: ContextUser; sessionId: string };
export type WorkspaceContext = UserContext & { workspace: { id: string; roles: RoleName[] } };

export type ContextFor<A extends Access> = A extends "workspace"
  ? WorkspaceContext
  : A extends "user"
    ? UserContext
    : PublicContext;

/** Header a client can send to pick a workspace other than the current one. */
export const WORKSPACE_HEADER = "x-workspace-id";

/**
 * Who is calling: the login session (cookie), or, on endpoints that allow it
 * (`extension: true`), the extension's token (Authorization: Bearer).
 * A token sent to any other endpoint is refused rather than ignored, so a
 * misconfigured client finds out at once.
 */
export async function resolveCaller(headers: Headers, requestId: string, allowExtensionToken = false): Promise<PublicContext> {
  const authorization = headers.get("authorization");
  if (authorization?.toLowerCase().startsWith("bearer ")) {
    if (!allowExtensionToken) {
      throw errors.unauthorized("This endpoint needs the web app's login session, not a token.");
    }
    const owner = await findTokenOwner(authorization.slice(7).trim());
    if (!owner) {
      throw new AppError(401, "extension_token_invalid", "This browser was disconnected from Iventis. Connect it again.");
    }
    return {
      requestId,
      user: owner.user,
      sessionId: `ext:${owner.tokenId}`,
      via: "extension",
      activeWorkspaceId: owner.workspaceId,
    };
  }
  const result = await getSession(headers);
  if (!result) return { requestId, user: null, sessionId: null, via: "session", activeWorkspaceId: null };
  return {
    requestId,
    via: "session",
    user: {
      id: result.user.id,
      email: result.user.email,
      name: result.user.name,
      image: result.user.image ?? null,
    },
    sessionId: result.session.id,
    activeWorkspaceId: result.session.activeOrganizationId ?? null,
  };
}

/**
 * Picks the workspace for this request (header first, then the session's
 * current workspace) and checks the user is a member of it.
 */
export async function resolveWorkspace(ctx: UserContext, headers: Headers): Promise<WorkspaceContext> {
  // An extension token is made for one workspace and can't be pointed at another.
  const workspaceId = ctx.via === "extension" ? ctx.activeWorkspaceId : headers.get(WORKSPACE_HEADER)?.trim() || ctx.activeWorkspaceId;
  if (!workspaceId) {
    throw errors.invalidInput("Choose a workspace first.", { reason: "workspace_required" });
  }
  const [row] = await db
    .select({ role: membership.role })
    .from(membership)
    .where(and(eq(membership.organizationId, workspaceId), eq(membership.userId, ctx.user.id)))
    .limit(1);
  const roleNames = parseRoles(row?.role);
  // Same answer whether the workspace does not exist or the user is not in it,
  // so nobody can probe for other people's workspace ids.
  if (roleNames.length === 0) throw errors.forbidden("You are not a member of this workspace.");
  return { ...ctx, workspace: { id: workspaceId, roles: roleNames } };
}

/** Stops the request with 403 unless the caller's role allows `permission`. */
export function assertCan(ctx: WorkspaceContext, permission: Permission): void {
  if (!can(ctx.workspace.roles, permission)) throw errors.forbidden();
}

/**
 * For server-rendered pages: the workspace context from the request headers,
 * or why there is none ("login" / "onboarding"), so the page can redirect.
 */
export async function pageContext(
  headers: Headers,
): Promise<{ ctx: WorkspaceContext } | { redirect: "login" | "onboarding" }> {
  const caller = await resolveCaller(headers, "page");
  if (!caller.user) return { redirect: "login" };
  try {
    return { ctx: await resolveWorkspace(caller as UserContext, headers) };
  } catch {
    return { redirect: "onboarding" };
  }
}
