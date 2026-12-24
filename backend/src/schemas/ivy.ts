/**
 * Ask Ivy's request and answer shapes (services/ivy-ask.ts, guide 25).
 */
import { z } from "zod";
import { eventFieldsSchema } from "./event.ts";

export const askIvySchema = z.object({
  question: z.string().trim().min(2, "Ask Ivy a question.").max(600, "Keep questions to 600 characters or fewer."),
  history: z
    .array(z.object({ role: z.enum(["user", "ivy"]), text: z.string().max(2000) }))
    .max(10)
    .default([])
    .describe("The last few messages of this conversation, oldest first. Iventis keeps no copy of the conversation."),
  eventId: z.string().max(60).optional().describe("The event the organiser is looking at, if any: \"this event\" means it."),
});
export type AskIvyInput = z.infer<typeof askIvySchema>;

export const ivyCardSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("open"),
    label: z.string(),
    href: z.string().describe("A page in the app, e.g. /events/evt_…#ivy-door"),
    eventTitle: z.string().optional(),
  }),
  z.object({
    kind: z.literal("tag_people"),
    label: z.string(),
    eventId: z.string(),
    eventTitle: z.string(),
    group: z.enum(["regulars", "quiet", "similar", "doubtful"]),
    groupLabel: z.string(),
    tag: z.string(),
    count: z.number().int().describe("People in the group now. Nothing is tagged until the organiser confirms (POST /ivy/act)."),
  }),
]);
export type IvyCard = z.infer<typeof ivyCardSchema>;

export const askIvyResultSchema = z.object({
  answer: z.string(),
  cards: z.array(ivyCardSchema).describe("Links and offers. Ivy never changes anything until the organiser clicks."),
  used: z.array(z.object({ tool: z.string(), label: z.string() })).describe("What Ivy looked at to answer."),
  allowance: z.object({ left: z.number().int(), limit: z.number().int() }),
});
export type AskIvyResult = z.infer<typeof askIvyResultSchema>;

export const ivyActSchema = z.object({
  kind: z.literal("tag_people"),
  eventId: z.string().max(60),
  group: z.enum(["regulars", "quiet", "similar", "doubtful"]),
  tag: z.string().trim().min(1).max(30),
});
export type IvyActInput = z.infer<typeof ivyActSchema>;

export const ivyActResultSchema = z.object({
  updated: z.number().int(),
  tag: z.string(),
  href: z.string().describe("Contacts, searched for the tag."),
});
export type IvyActResult = z.infer<typeof ivyActResultSchema>;

// ---- Plan with Ivy and Write with Ivy (services/ivy-plan.ts, guide 26) ----

export const planEventSchema = z.object({
  brief: z
    .string()
    .trim()
    .min(20, "Tell Ivy a little more: what, when, where and for whom.")
    .max(3000, "Keep the brief to 3,000 characters or fewer.")
    .describe("The event in the organiser's own words."),
});
export type PlanEventInput = z.infer<typeof planEventSchema>;

export const eventPlanResultSchema = z.object({
  fields: eventFieldsSchema.describe("A draft of the builder's fields, checked like any event input. Nothing is saved until the organiser applies it (POST /events or PATCH /events/{id})."),
  notes: z.array(z.string()).describe("What Ivy took from past events, and what the organiser still has to decide."),
  basis: z.object({ pastEvents: z.number().int() }).describe("How many past events Ivy looked at."),
  allowance: z.object({ left: z.number().int(), limit: z.number().int() }),
});
export type EventPlanResult = z.infer<typeof eventPlanResultSchema>;

export const writeCopySchema = z.object({
  target: z.enum(["summary", "description"]),
  event: eventFieldsSchema.describe("The builder's fields as they are now (saved or not)."),
});
export type WriteCopyInput = z.infer<typeof writeCopySchema>;

export const writeCopyResultSchema = z.object({
  text: z.string(),
  allowance: z.object({ left: z.number().int(), limit: z.number().int() }),
});
export type WriteCopyResult = z.infer<typeof writeCopyResultSchema>;
