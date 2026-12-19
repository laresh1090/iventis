import { z } from "zod";
import { defineEndpoint } from "../endpoint.ts";

export const health = defineEndpoint({
  id: "system.health",
  method: "GET",
  path: "/health",
  summary: "Check the app and database are up",
  description: "200 when everything is up, 503 when the database cannot be reached. For uptime monitors.",
  tag: "System",
  access: "public",
  rateLimit: false,
  response: z.object({
    status: z.enum(["ok", "error"]),
    database: z.enum(["up", "down"]),
    latencyMs: z.number(),
    checkedAt: z.iso.datetime(),
  }),
});
