/** The logged-in user, their current workspace and what they may do in it. */
import { and, eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { membership, workspace } from "../db/schema/index.ts";
import type { UserContext } from "../api/context.ts";
import { parseRoles, permissionsOf } from "../auth/permissions.ts";
import type { MeDto } from "../schemas/me.ts";
import { toWorkspaceDto } from "./workspaces.ts";

export async function getMe(ctx: UserContext): Promise<MeDto> {
  const current = ctx.activeWorkspaceId
    ? (
        await db
          .select({ workspace, role: membership.role })
          .from(membership)
          .innerJoin(workspace, eq(workspace.id, membership.organizationId))
          .where(and(eq(membership.userId, ctx.user.id), eq(membership.organizationId, ctx.activeWorkspaceId)))
          .limit(1)
      )[0]
    : undefined;

  const roleNames = parseRoles(current?.role);
  return {
    user: ctx.user,
    workspace: current ? toWorkspaceDto(current.workspace) : null,
    roles: roleNames,
    permissions: permissionsOf(roleNames),
  };
}
