/** GET /me: the logged-in user, their current workspace and what they may do there. */
import { z } from "zod";
import { roleSchema, workspaceSchema } from "./workspace.ts";

export const meSchema = z.object({
  user: z.object({
    id: z.string(),
    email: z.string(),
    name: z.string(),
    image: z.string().nullable(),
  }),
  workspace: workspaceSchema.nullable().describe("The current workspace, or null before onboarding."),
  roles: z.array(roleSchema),
  permissions: z
    .record(z.string(), z.array(z.string()))
    .describe('What the roles allow in the current workspace, e.g. { "event": ["read", "write"] }.'),
});
export type MeDto = z.infer<typeof meSchema>;
