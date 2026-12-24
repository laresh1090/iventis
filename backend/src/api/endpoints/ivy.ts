import { askIvyResultSchema, askIvySchema, eventPlanResultSchema, ivyActResultSchema, ivyActSchema, planEventSchema, writeCopyResultSchema, writeCopySchema } from "../../schemas/ivy.ts";
import { defineEndpoint } from "../endpoint.ts";

export const askIvy = defineEndpoint({
  id: "ivy.ask",
  method: "POST",
  path: "/ivy/ask",
  summary: "Ask Ivy a question",
  description:
    "Ivy answers a question about the workspace's own events. An AI model chooses which of Iventis's tools to look at " +
    "(the events, one event's numbers, Channel truth, Guest radar counts), Iventis runs them with the caller's permissions, " +
    "and the answer may contain only numbers those tools gave. No guest's name or email is sent to the AI. " +
    "Cards are links, or offers the organiser must confirm (POST /ivy/act): Ivy never changes anything by itself. " +
    "One question counts once towards the workspace's monthly Ivy allowance. Errors: ivy_unavailable (503) when no AI key " +
    "could answer, ivy_allowance_used (422), rate_limited (429).",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["read"], guest: ["read"] },
  body: askIvySchema,
  response: askIvyResultSchema,
  successStatus: 200,
});

export const ivyAct = defineEndpoint({
  id: "ivy.act",
  method: "POST",
  path: "/ivy/act",
  summary: "Do what an Ivy card offered",
  description:
    "Runs an action from one of Ivy's cards after the organiser confirmed it. tag_people: adds the tag to everyone now in " +
    "the event's Guest radar group (worked out again at this moment, not taken from the card), and returns the Contacts " +
    "page searched for that tag.",
  tag: "Ivy",
  access: "workspace",
  permission: { contact: ["read", "write"] },
  body: ivyActSchema,
  response: ivyActResultSchema,
  successStatus: 200,
});

export const planEvent = defineEndpoint({
  id: "ivy.plan",
  method: "POST",
  path: "/ivy/plan",
  summary: "Plan an event with Ivy",
  description:
    "Turns the organiser's description of an event into a draft of the builder's fields: from the brief first, then the " +
    "workspace's own past events (venue, times, ticket names, prices, places), never from guesses. Every price, number of " +
    "places, time and date is checked against the brief and the past events; only the agenda's times are Ivy's own, inside " +
    "the event's hours. Nothing is saved: apply the fields with POST /events or PATCH /events/{id}. Counts once towards the " +
    "monthly Ivy allowance. Errors: ivy_unavailable (503), ivy_allowance_used (422), rate_limited (429).",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["write"] },
  body: planEventSchema,
  response: eventPlanResultSchema,
  successStatus: 200,
});

export const writeCopy = defineEndpoint({
  id: "ivy.write",
  method: "POST",
  path: "/ivy/write",
  summary: "Write an event's summary or description with Ivy",
  description:
    "Writes the summary (at most 140 characters) or the description from the builder's fields as they are now. The text may " +
    "contain only numbers that are in those fields. Nothing is saved. Counts once towards the monthly Ivy allowance.",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["write"] },
  body: writeCopySchema,
  response: writeCopyResultSchema,
  successStatus: 200,
});
