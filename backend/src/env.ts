/**
 * Typed, validated server settings.
 * Every setting the backend needs is declared here once. If one is missing or
 * malformed, the app fails at startup with a clear message instead of failing
 * later in a confusing way.
 */
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().url().startsWith("postgres"),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
  throw new Error(`Invalid environment variables (check the .env file in the project root):\n${problems}`);
}

export const env = parsed.data;
