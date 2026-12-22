/**
 * Extension tokens: how the browser extension proves who it is.
 *
 * When the organiser connects a browser (the /extension/connect page), the
 * server makes a random token, hands it to the extension once, and keeps only
 * its SHA-256 hash. The extension then sends "Authorization: Bearer <token>".
 *
 *   - "ivx_" + 48 random bytes (base64url, 64 characters): unguessable, and the
 *     prefix lets secret scanners recognise a leaked token.
 *   - A token belongs to one user in one workspace. It only works on endpoints
 *     marked `extension: true`, never on the rest of the API.
 *   - It stops working when it is revoked ("Disconnect"), or when the user
 *     leaves the workspace (membership is checked on every request).
 */
import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { db } from "../db/client.ts";
import { extensionTokens, user } from "../db/schema/index.ts";

export const TOKEN_PREFIX = "ivx_";

export function newExtensionToken(): string {
  return TOKEN_PREFIX + randomBytes(48).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export type TokenOwner = {
  tokenId: string;
  workspaceId: string;
  user: { id: string; email: string; name: string; image: string | null };
};

/** The token's owner, or null when it is unknown or revoked. */
export async function findTokenOwner(token: string): Promise<TokenOwner | null> {
  if (!token.startsWith(TOKEN_PREFIX) || token.length > 200) return null;
  const [row] = await db
    .select({
      tokenId: extensionTokens.id,
      workspaceId: extensionTokens.workspaceId,
      revokedAt: extensionTokens.revokedAt,
      id: user.id,
      email: user.email,
      name: user.name,
      image: user.image,
    })
    .from(extensionTokens)
    .innerJoin(user, eq(user.id, extensionTokens.userId))
    .where(eq(extensionTokens.tokenHash, hashToken(token)))
    .limit(1);
  if (!row || row.revokedAt) return null;

  // "Last used" for the list of connected browsers. Written at most every 5
  // minutes per token, so a busy extension doesn't write on every request.
  const fiveMinutesAgo = new Date(Date.now() - 5 * 60_000);
  db.update(extensionTokens)
    .set({ lastUsedAt: new Date() })
    .where(and(eq(extensionTokens.id, row.tokenId), or(isNull(extensionTokens.lastUsedAt), lt(extensionTokens.lastUsedAt, fiveMinutesAgo))))
    .catch((err) => console.error("[extension] could not save last used:", err));

  return {
    tokenId: row.tokenId,
    workspaceId: row.workspaceId,
    user: { id: row.id, email: row.email, name: row.name, image: row.image ?? null },
  };
}
