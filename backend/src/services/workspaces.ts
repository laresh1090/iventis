/**
 * Workspace service: reading and changing workspaces.
 * Permission checks happen in the route wrapper (endpoint.permission) before
 * these run; the functions here also always filter by the caller's own ids,
 * so they never touch another user's or workspace's data.
 */
import { and, asc, eq } from "drizzle-orm";
import { db } from "../db/client.ts";
import { membership, workspace } from "../db/schema/index.ts";
import type { UserContext, WorkspaceContext } from "../api/context.ts";
import { errors, isUniqueViolation } from "../api/errors.ts";
import { afterCursor, decodeCursor, toPage, type PageQuery } from "../api/pagination.ts";
import { parseRoles } from "../auth/permissions.ts";
import type { MemberWorkspaceDto, UpdateWorkspaceInput, WorkspaceDto } from "../schemas/workspace.ts";

type WorkspaceRow = typeof workspace.$inferSelect;

export function toWorkspaceDto(row: WorkspaceRow): WorkspaceDto {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    logo: row.logo,
    brandColor: row.brandColor ?? "#0E8F62",
    timezone: row.timezone ?? "Africa/Lagos",
    currency: row.currency ?? "NGN",
    createdAt: row.createdAt.toISOString(),
  };
}

/** The workspaces the user belongs to, oldest membership first. */
export async function listForUser(ctx: UserContext, page: PageQuery) {
  const cursor = decodeCursor(page.cursor);
  const rows = await db
    .select({ workspace, membershipId: membership.id, joinedAt: membership.createdAt, role: membership.role })
    .from(membership)
    .innerJoin(workspace, eq(workspace.id, membership.organizationId))
    .where(and(eq(membership.userId, ctx.user.id), afterCursor(membership.createdAt, membership.id, cursor)))
    .orderBy(asc(membership.createdAt), asc(membership.id))
    .limit(page.limit + 1);

  return toPage(
    rows,
    page.limit,
    (r) => ({ createdAt: r.joinedAt, id: r.membershipId }),
    (r): MemberWorkspaceDto => ({
      ...toWorkspaceDto(r.workspace),
      roles: parseRoles(r.role),
      isCurrent: r.workspace.id === ctx.activeWorkspaceId,
    }),
  );
}

export async function getById(id: string): Promise<WorkspaceDto | null> {
  const [row] = await db.select().from(workspace).where(eq(workspace.id, id)).limit(1);
  return row ? toWorkspaceDto(row) : null;
}

export async function getCurrent(ctx: WorkspaceContext): Promise<WorkspaceDto> {
  const found = await getById(ctx.workspace.id);
  if (!found) throw errors.notFound("workspace_not_found", "Workspace not found.");
  return found;
}

export async function updateCurrent(ctx: WorkspaceContext, input: UpdateWorkspaceInput): Promise<WorkspaceDto> {
  try {
    const [row] = await db.update(workspace).set(input).where(eq(workspace.id, ctx.workspace.id)).returning();
    if (!row) throw errors.notFound("workspace_not_found", "Workspace not found.");
    return toWorkspaceDto(row);
  } catch (err) {
    if (isUniqueViolation(err)) throw errors.conflict("slug_taken", "That web address is taken. Try another.");
    throw err;
  }
}
