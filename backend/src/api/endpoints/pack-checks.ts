import { CHECK_OUTCOMES, packCheckReportSchema } from "@iventis/site-pack";
import { z } from "zod";
import { sitePackResponseSchema } from "../../schemas/extension.ts";
import { defineEndpoint } from "../endpoint.ts";

const tag = "Nightly checks";
const who =
  "Only for the nightly checker (extension/scripts/check-packs.ts): send PACK_CHECK_TOKEN in the X-Check-Token header. " +
  "404 when the server has no PACK_CHECK_TOKEN, 401 when the token is wrong.";

export const packCheckPlan = defineEndpoint({
  id: "packChecks.plan",
  method: "GET",
  path: "/pack-checks/packs",
  summary: "The site packs to check tonight",
  description: `The packs the extension is served (published, plus internal ones where SITE_PACKS_INTERNAL allows). ${who}`,
  tag,
  access: "public",
  response: z.object({ packs: z.array(sitePackResponseSchema) }),
  rateLimit: { max: 60, window: 3600 },
});

export const packCheckReport = defineEndpoint({
  id: "packChecks.report",
  method: "POST",
  path: "/pack-checks",
  summary: "Send one night's check of the platforms' forms",
  description:
    "One result per step per platform. Saved, shown on the Sync page, and emailed to TEAM_ALERT_EMAIL when a step changed since " +
    `the last night (or works again). A step that stays the same is not emailed again. ${who}`,
  tag,
  access: "public",
  body: packCheckReportSchema,
  response: z.object({
    saved: z.number(),
    emailed: z.boolean(),
    alerts: z.array(
      z.object({
        kind: z.enum(["new", "fixed"]),
        site: z.string(),
        siteName: z.string(),
        page: z.string(),
        pageName: z.string(),
        outcome: z.enum(CHECK_OUTCOMES),
        summary: z.string(),
      }),
    ),
  }),
  successStatus: 200,
  rateLimit: { max: 60, window: 3600 },
});
