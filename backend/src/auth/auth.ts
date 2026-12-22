/**
 * Login and workspaces (Better Auth).
 *
 * What this sets up:
 *   - email + password sign-up and login, password reset by email
 *   - magic-link login ("email me a link")
 *   - Google and LinkedIn login, when their keys are in .env
 *   - workspaces (Better Auth calls them "organizations") with roles:
 *     organiser, editor, door_staff (see permissions.ts)
 *
 * All endpoints are served under /api/v1/auth/* by the Next.js app
 * (frontend/src/app/api/v1/auth/[...all]/route.ts).
 */
import { asc, eq } from "drizzle-orm";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { magicLink, organization } from "better-auth/plugins";
import { db } from "../db/client.ts";
import * as schema from "../db/schema/index.ts";
import { membership } from "../db/schema/index.ts";
import { sendEmail } from "../email/index.ts";
import { env } from "../env.ts";
import { authRateLimitStorage } from "../api/rate-limit.ts";
import { ac, roles } from "./permissions.ts";

export const AUTH_BASE_PATH = "/api/v1/auth";

/** Social providers are only switched on when both keys exist. */
const socialProviders = {
  ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
    : {}),
  ...(env.LINKEDIN_CLIENT_ID && env.LINKEDIN_CLIENT_SECRET
    ? { linkedin: { clientId: env.LINKEDIN_CLIENT_ID, clientSecret: env.LINKEDIN_CLIENT_SECRET } }
    : {}),
};

export const auth = betterAuth({
  appName: "Iventis",
  baseURL: env.APP_URL,
  basePath: AUTH_BASE_PATH,
  secret: env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, { provider: "pg", schema }),
  // Do not send anonymous usage data to the library's authors.
  telemetry: { enabled: false },

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    resetPasswordTokenExpiresIn: 60 * 30, // 30 minutes, as the forgot-password page promises
    // After a reset, log the user out everywhere else.
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendEmail({
        kind: "reset_password",
        to: user.email,
        subject: "Reset your Iventis password",
        text: `Hi ${user.name || "there"},\n\nSomeone asked to reset the password for your Iventis account. If it was you, use the button below. The link works for 30 minutes.\n\nIf it wasn't you, ignore this email. Your password stays the same.`,
        action: { label: "Choose a new password", url },
      });
    },
  },

  socialProviders,

  // Limit repeated login attempts. Counts live in Postgres (table rate_limit),
  // so the limit holds across server restarts and multiple servers.
  // Defaults: 100 requests per 10 seconds per IP; stricter built-in rules apply
  // to sign-in, sign-up and password reset.
  rateLimit: {
    enabled: true,
    customStorage: authRateLimitStorage,
  },

  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 days ("Keep me logged in for 30 days")
    updateAge: 60 * 60 * 24, // refresh the expiry at most once a day
  },

  databaseHooks: {
    session: {
      create: {
        // Every new login starts in the user's first workspace (oldest membership),
        // so API clients such as the extension have a current workspace at once.
        // Users with no workspace yet keep none; onboarding creates one.
        before: async (session) => {
          const [first] = await db
            .select({ workspaceId: membership.organizationId })
            .from(membership)
            .where(eq(membership.userId, session.userId))
            .orderBy(asc(membership.createdAt))
            .limit(1);
          return { data: { ...session, activeOrganizationId: first?.workspaceId ?? null } };
        },
      },
    },
  },

  plugins: [
    magicLink({
      expiresIn: 60 * 15, // 15 minutes, as the login page promises
      sendMagicLink: async ({ email, url }) => {
        await sendEmail({
          kind: "magic_link",
          to: email,
          subject: "Your Iventis login link",
          text: "Use the button below to log in to Iventis. The link works once, for 15 minutes.\n\nIf you didn't ask for it, you can ignore this email.",
          action: { label: "Log in to Iventis", url },
        });
      },
    }),
    organization({
      ac,
      roles,
      creatorRole: "organiser",
      invitationExpiresIn: 60 * 60 * 24 * 7, // 7 days
      schema: {
        // In Iventis an "organization" is a workspace, and a member has a membership.
        organization: {
          modelName: "workspace",
          additionalFields: {
            brandColor: { type: "string", required: false, defaultValue: "#0E8F62", input: true },
            // Defaults for new events and the dashboard's days. Changed only through
            // PATCH /api/v1/workspaces/current (validated there), so not settable via auth.
            timezone: { type: "string", required: false, defaultValue: "Africa/Lagos", input: false },
            currency: { type: "string", required: false, defaultValue: "NGN", input: false },
          },
        },
        member: { modelName: "membership" },
      },
      sendInvitationEmail: async ({ id, email, role, organization, inviter }) => {
        await sendEmail({
          kind: "invitation",
          to: email,
          subject: `${inviter.user.name || "A teammate"} invited you to ${organization.name} on Iventis`,
          text: `${inviter.user.name || "A teammate"} invited you to join ${organization.name} on Iventis as ${role.replace("_", " ")}.\n\nThe invitation works for 7 days.`,
          action: { label: "Accept invitation", url: `${env.APP_URL}/accept-invite/${id}` },
        });
      },
    }),
  ],
});

export type Session = typeof auth.$Infer.Session;
