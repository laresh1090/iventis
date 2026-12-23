/**
 * The API's check of a list learned on an organiser's own page (own-list.ts).
 * The extension sends it when the organiser confirms the columns; the API
 * trusts no client, so the selectors, cells and address are checked here.
 */
import { z } from "zod";
import type { OwnList } from "./own-list.ts";
import { attendeeFieldSchema, cellSchema, findSchema, regex } from "./schema.ts";

const ownTableSchema = z
  .object({
    kind: z.literal("table"),
    row: z.string().min(1).max(600),
    cells: z.partialRecord(attendeeFieldSchema, cellSchema),
    answers: z
      .array(z.object({ label: z.string().trim().min(1).max(120), cell: cellSchema }))
      .max(40)
      .optional(),
    next: findSchema.optional(),
    maxPages: z.int().min(1).max(100).optional(),
  })
  .strict()
  .refine((t) => t.cells.email, { message: "Say which column is the email.", path: ["cells", "email"] });

const ownSheetSchema = z
  .object({
    kind: z.literal("sheet"),
    csvUrl: z
      .string()
      .max(400)
      .regex(/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[\w-]{20,}\/export\?format=csv&gid=\d+$/, "Not a Google Sheet's CSV address."),
    columns: z.partialRecord(attendeeFieldSchema, regex),
    ignore: z.array(regex).max(40).optional(),
  })
  .strict()
  .refine((s) => s.columns.email, { message: "Say which column is the email.", path: ["columns", "email"] });

export const ownListSchema: z.ZodType<OwnList> = z.union([ownTableSchema, ownSheetSchema]);
