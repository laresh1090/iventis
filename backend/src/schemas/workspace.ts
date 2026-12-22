/**
 * Shapes of workspace data going in and out of the API.
 * Shared by services, endpoint definitions and (later) the extension.
 */
import { z } from "zod";
import { roles } from "../auth/permissions.ts";
import { isValidTimeZone } from "../shared/time.ts";
import { CURRENCIES } from "./event.ts";

const roleNames = Object.keys(roles) as [keyof typeof roles, ...(keyof typeof roles)[]];
export const roleSchema = z.enum(roleNames).describe("organiser, editor or door_staff");

/** Same rule as the onboarding form: lowercase letters, numbers, single hyphens. */
export const slugSchema = z
  .string()
  .min(2, "Use at least 2 characters.")
  .max(40, "Use 40 characters or fewer.")
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and single hyphens.");

export const brandColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a hex colour like #0E8F62.")
  .transform((v) => v.toUpperCase());

export const workspaceSchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  logo: z.string().nullable(),
  brandColor: z.string(),
  timezone: z.string().describe("Default time zone for new events; the dashboard counts days in it."),
  currency: z.string().describe("Default currency for new events."),
  createdAt: z.iso.datetime(),
});
export type WorkspaceDto = z.infer<typeof workspaceSchema>;

/** A workspace as seen by one member: with their roles. */
export const memberWorkspaceSchema = workspaceSchema.extend({
  roles: z.array(roleSchema),
  isCurrent: z.boolean().describe("True for the session's current workspace."),
});
export type MemberWorkspaceDto = z.infer<typeof memberWorkspaceSchema>;

export const updateWorkspaceSchema = z
  .object({
    name: z.string().trim().min(2, "Use at least 2 characters.").max(80, "Use 80 characters or fewer."),
    slug: slugSchema,
    brandColor: brandColorSchema,
    logo: z.url().max(2048).nullable(),
    timezone: z.string().refine(isValidTimeZone, "Unknown time zone."),
    currency: z.enum(Object.keys(CURRENCIES) as [keyof typeof CURRENCIES]),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Send at least one field to change.");
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;
