import { eventParamsSchema } from "../../schemas/event.ts";
import { eventInsightsSchema, workspaceInsightsSchema } from "../../schemas/insights.ts";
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
