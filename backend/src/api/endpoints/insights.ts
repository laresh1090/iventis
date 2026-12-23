import { eventParamsSchema } from "../../schemas/event.ts";
import { eventInsightsSchema, ivyAllowanceSchema, ivyBriefSchema, workspaceInsightsSchema } from "../../schemas/insights.ts";
import { defineEndpoint } from "../endpoint.ts";

export const getEventInsights = defineEndpoint({
  id: "insights.event",
  method: "GET",
  path: "/events/{id}/insights",
  summary: "Ivy's numbers for one event",
  description:
    "True headcount (how many of the sign-ups will come), Pace check (sign-ups against past events at the same point), " +
    "Door plan (when the rush comes and how many people the door needs), Guest radar (who to invite, who may not come; " +
    "left out without permission to read contacts), Ticket coach (tiers that sold too fast or too slowly, Paystack's fee, payday) " +
    "and local notes on the date. Computed by Iventis's own code from this workspace's past events, with what each number is based on; " +
    "no AI model is involved. An insight without enough history says how many events it has and needs.",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["read"], guest: ["read"] },
  params: eventParamsSchema,
  response: eventInsightsSchema,
});

export const getWorkspaceInsights = defineEndpoint({
  id: "insights.workspace",
  method: "GET",
  path: "/insights",
  summary: "Ivy's numbers across the workspace",
  description:
    "Channel truth: for each channel (event page, each platform, added by hand, imported), how many signed up, how many came, " +
    "and each channel's share of both, over this workspace's past in-person events with check-ins.",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["read"], guest: ["read"] },
  response: workspaceInsightsSchema,
});

export const getEventBrief = defineEndpoint({
  id: "insights.brief",
  method: "GET",
  path: "/events/{id}/insights/brief",
  summary: "Ivy's read of one event",
  description:
    "A headline and two or three sentences on what matters most about the event now, and which insight to open first. " +
    "Iventis works out every number (GET /events/{id}/insights) and an AI model only writes them up: any answer with a number " +
    "that isn't in Iventis's facts is thrown away. The same facts are written up at most once every 12 hours. " +
    "Does not count towards the workspace's Ivy allowance. When AI isn't available the status is \"unavailable\" with the reason; " +
    "the insights themselves are unaffected.",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["read"], guest: ["read"] },
  params: eventParamsSchema,
  response: ivyBriefSchema,
});

export const getIvyAllowance = defineEndpoint({
  id: "ivy.allowance",
  method: "GET",
  path: "/ivy/allowance",
  summary: "This month's Ivy requests",
  description:
    "How many Ivy requests (things an organiser asks Ivy to write or do) the workspace may make this calendar month (UTC), " +
    "how many it has made, and when the count starts again. Free plan: 30 a month; paid plan: 1,000.",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["read"] },
  response: ivyAllowanceSchema,
});
