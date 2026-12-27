/**
 * Typed, validated server settings.
 * Every setting the backend needs is declared here once. If one is missing or
 * malformed, the app fails at startup with a clear message instead of failing
 * later in a confusing way.
 */
import { z } from "zod";

/** An optional setting: an empty value in .env counts as "not set". */
const optional = z.preprocess((v) => (v === "" ? undefined : v), z.string().optional());

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  // Database
  DATABASE_URL: z.string().url().startsWith("postgres"),

  // Public address of the app, used in emails and login redirects
  APP_URL: z.string().url().default("http://localhost:3000"),

  // Login (Better Auth). Signs session cookies and tokens: keep it secret.
  BETTER_AUTH_SECRET: z.string().min(32, "must be at least 32 characters"),

  // Email: "outbox" saves emails to the database and shows them at /dev/outbox
  // (no email leaves the machine); "brevo" sends real email through Brevo:
  // Iventis's own account (BREVO_API_KEY) for login emails and for guests of
  // organisers who haven't linked their own Brevo (D-81).
  EMAIL_TRANSPORT: z.enum(["outbox", "brevo"]).default("outbox"),
  // Iventis's sender, "Name <address>". With brevo it must be a verified sender
  // of Iventis's Brevo account.
  EMAIL_FROM: z.string().default("Iventis <hello@iventis.local>"),
  // Where replies to Iventis's own emails go. Empty = the EMAIL_FROM address.
  EMAIL_REPLY_TO: z.preprocess((v) => (v === "" ? undefined : v), z.email().optional()),
  // Iventis's own Brevo API key (Brevo › SMTP & API › API keys). Needed when EMAIL_TRANSPORT=brevo.
  BREVO_API_KEY: optional,
  // Brevo's API. Only tests change it (they point it at a stand-in server).
  BREVO_API_URL: z.string().url().default("https://api.brevo.com/v3"),

  // File storage folder for uploaded pictures (development). Empty = ../storage,
  // the folder next to frontend/ and backend/ (never committed).
  FILE_STORAGE_DIR: optional,

  // Encrypts secrets organisers give us (their Paystack secret key and Brevo API key).
  // 32 random bytes as base64. Needed only once someone connects an account.
  // Never change it once used: stored keys could no longer be read.
  ENCRYPTION_KEY: optional,

  // Paystack's API. Only tests change it (they point it at a stand-in server).
  PAYSTACK_API_URL: z.string().url().default("https://api.paystack.co"),

  // Show internal site packs (the practice platform) to the extension.
  // Empty = on everywhere except production. Set "true" to see them on a
  // local production build (next start), "false" to hide them anywhere.
  SITE_PACKS_INTERNAL: z.preprocess((v) => (v === "" ? undefined : v), z.enum(["true", "false"]).optional()),

  // Nightly checks of the platforms' forms (extension/scripts/check-packs.ts).
  // The checker sends this in the X-Check-Token header. Empty = the
  // /pack-checks endpoints answer 404 (switched off). 32+ random characters.
  PACK_CHECK_TOKEN: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(32, "must be at least 32 characters").optional()),
  // Where the checks' warnings go (a platform changed its form, the checker
  // needs signing in again). Empty = nobody is emailed; results still show on the Sync page.
  TEAM_ALERT_EMAIL: z.preprocess((v) => (v === "" ? undefined : v), z.email().optional()),

  // Social login: each provider is switched on only when both values are set.
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  LINKEDIN_CLIENT_ID: optional,
  LINKEDIN_CLIENT_SECRET: optional,
});

const parsed = schema
  .superRefine((v, ctx) => {
    if (v.EMAIL_TRANSPORT === "brevo" && !v.BREVO_API_KEY) {
      ctx.addIssue({ code: "custom", path: ["BREVO_API_KEY"], message: "is needed when EMAIL_TRANSPORT=brevo" });
    }
  })
  .safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
  throw new Error(`Invalid environment variables (check the .env file in the project root):\n${problems}`);
}

export const env = parsed.data;

/** Whether the extension is offered internal site packs (see SITE_PACKS_INTERNAL). */
export const showInternalPacks =
  env.SITE_PACKS_INTERNAL === undefined ? env.NODE_ENV !== "production" : env.SITE_PACKS_INTERNAL === "true";
