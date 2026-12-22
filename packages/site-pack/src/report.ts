/**
 * The fill report: what the extension did on one page, shown to the organiser
 * in the panel and saved on the listing (PUT /extension/events/{id}/listings/{platform}).
 */
import { z } from "zod";

import { CHECK_REASONS, SKIP_REASONS, type CheckReason, type SkipReason } from "./reasons.ts";

export { CHECK_REASONS, SKIP_REASONS, type CheckReason, type SkipReason };

export const fillReportSchema = z.object({
  pageId: z.string(),
  pageName: z.string(),
  packVersion: z.string(),
  at: z.string(),
  /** none | minor | major (major = nothing was filled). */
  drift: z.enum(["none", "minor", "major"]),
  driftSummary: z.string(),
  filled: z.array(z.object({ field: z.string(), label: z.string(), value: z.string() })),
  check: z.array(
    z.object({
      field: z.string(),
      label: z.string(),
      reason: z.enum(Object.keys(CHECK_REASONS) as [CheckReason, ...CheckReason[]]),
      attempted: z.string().optional(),
    }),
  ),
  skipped: z.array(
    z.object({
      field: z.string(),
      label: z.string(),
      reason: z.enum(Object.keys(SKIP_REASONS) as [SkipReason, ...SkipReason[]]),
    }),
  ),
});
export type FillReport = z.infer<typeof fillReportSchema>;
