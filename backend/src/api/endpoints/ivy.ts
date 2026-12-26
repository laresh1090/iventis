import { z } from "zod";
import { eventParamsSchema } from "../../schemas/event.ts";
import {
  askIvyResultSchema,
  askIvySchema,
  debriefSchema,
  debriefWordsSchema,
  eventPlanResultSchema,
  ivyActResultSchema,
  ivyActSchema,
  nudgesQuerySchema,
  nudgesResultSchema,
  planEventSchema,
  writeCopyResultSchema,
  writeCopySchema,
} from "../../schemas/ivy.ts";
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
    "the group (worked out again at this moment, not taken from the card), and returns the Contacts page searched for that " +
    "tag. Groups: the event's Guest radar (regulars, quiet, similar, doubtful), or after the event who came (came) and who " +
    "held a place and didn't (no_show). Errors: ivy_group_empty, event_not_over, no_door_record (422).",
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

export const listNudges = defineEndpoint({
  id: "ivy.nudges",
  method: "GET",
  path: "/ivy/nudges",
  summary: "What Ivy noticed",
  description:
    "Ivy watches: once a day (and whenever this is asked and the last look is more than an hour old) Ivy looks at every " +
    "upcoming event in the next 60 days and keeps only what needs the organiser: sign-ups well behind past events, a ticket " +
    "type sold out early or nearly gone, a page with many visits and few sign-ups, fewer people coming than hold a place in " +
    "the last 3 days, many who may not come, a draft that starts soon, a payment to refund by hand, a platform whose form " +
    "changed, a debrief ready. Highest score first, at most 8, dismissed ones left out. Each has one action: a page to open, " +
    "or people to tag (POST /ivy/act). Worked out by Iventis's own code: no AI, free.",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["read"] },
  query: nudgesQuerySchema,
  response: nudgesResultSchema,
});

export const dismissNudge = defineEndpoint({
  id: "ivy.nudges.dismiss",
  method: "POST",
  path: "/ivy/nudges/{id}/dismiss",
  summary: "Hide one of Ivy's nudges",
  description: "Hides the nudge until what it is about clears up; if it comes back later, it shows again.",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["write"] },
  params: z.object({ id: z.string().max(60) }),
  response: z.object({ dismissed: z.literal(true) }),
  successStatus: 200,
});

export const getDebrief = defineEndpoint({
  id: "ivy.debrief",
  method: "GET",
  path: "/events/{id}/debrief",
  summary: "The 60-second debrief of an event",
  description:
    "Once an event is over: turnout (held a place, came, walk-ins, cancellations, no-shows) against what True headcount " +
    "forecast at the start, arrivals per 15 minutes and the busiest 10 minutes at the door, sign-ups and turnout per channel, " +
    "the previous event of the same series, and the money taken on the event page. Worked out by Iventis's own code: no AI. " +
    "Before the event ends the status is \"not_applicable\".",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["read"], guest: ["read"] },
  params: eventParamsSchema,
  response: debriefSchema,
});

export const getDebriefWords = defineEndpoint({
  id: "ivy.debrief.words",
  method: "GET",
  path: "/events/{id}/debrief/words",
  summary: "Three changes for next time",
  description:
    "Three changes for the next event, written by an AI model from the debrief's numbers; any answer with a number that " +
    "isn't in them is thrown away. Written once and kept (again only if the numbers changed and the kept words are more than " +
    "a day old). Does not count towards the workspace's Ivy allowance. When AI isn't available the status is \"unavailable\".",
  tag: "Ivy",
  access: "workspace",
  permission: { event: ["read"], guest: ["read"] },
  params: eventParamsSchema,
  response: debriefWordsSchema,
});
