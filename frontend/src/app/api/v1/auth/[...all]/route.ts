/**
 * All login endpoints: /api/v1/auth/* (sign-up, sign-in, sign-out, sessions,
 * magic links, password reset, social login callbacks, workspaces).
 * The logic lives in the backend package; this file only connects it to Next.js.
 */
import { authRouteHandlers } from "@iventis/backend/auth/next";

export const { GET, POST } = authRouteHandlers;
