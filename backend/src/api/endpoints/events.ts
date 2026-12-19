import {
  createEventSchema,
  eventParamsSchema,
  eventSchema,
  eventSummarySchema,
  listEventsQuery,
  updateEventSchema,
} from "../../schemas/event.ts";
import { defineEndpoint } from "../endpoint.ts";
import { pageOf, pageQuery } from "../pagination.ts";

const tag = "Events";

export const listEvents = defineEndpoint({
  id: "events.list",
  method: "GET",
  path: "/events",
  summary: "Events of the current workspace",
  tag,
  access: "workspace",
  permission: { event: ["read"] },
  query: pageQuery.extend(listEventsQuery.shape),
  response: pageOf(eventSummarySchema),
});

export const createEvent = defineEndpoint({
  id: "events.create",
  method: "POST",
  path: "/events",
  summary: "Create an event (saved as a draft)",
  description:
    "Every field is optional, so the builder can save as soon as the organiser starts typing. " +
    "Times are local to `timezone` (\"2026-11-28T09:00\").",
  tag,
  access: "workspace",
  permission: { event: ["write"] },
  body: createEventSchema,
  response: eventSchema,
  rateLimit: { max: 60, window: 60 },
});

export const getEvent = defineEndpoint({
  id: "events.get",
  method: "GET",
  path: "/events/{id}",
  summary: "One event with tickets and agenda",
  tag,
  access: "workspace",
  permission: { event: ["read"] },
  params: eventParamsSchema,
  response: eventSchema,
});

export const updateEvent = defineEndpoint({
  id: "events.update",
  method: "PATCH",
  path: "/events/{id}",
  summary: "Change an event",
  description:
    "Send only the fields that changed. `tickets` and `agenda`, when sent, replace the whole list " +
    "(keep a ticket by sending its id). A published event must stay complete: edits that would make it " +
    "incomplete are refused with 422 event_not_ready.",
  tag,
  access: "workspace",
  permission: { event: ["write"] },
  params: eventParamsSchema,
  body: updateEventSchema,
  response: eventSchema,
  rateLimit: { max: 240, window: 60 }, // autosave
});

export const publishEvent = defineEndpoint({
  id: "events.publish",
  method: "POST",
  path: "/events/{id}/publish",
  summary: "Publish an event",
  description: "422 event_not_ready with `details.missing` when required sections are incomplete.",
  tag,
  access: "workspace",
  permission: { event: ["publish"] },
  params: eventParamsSchema,
  response: eventSchema,
  successStatus: 200,
});

export const archiveEvent = defineEndpoint({
  id: "events.archive",
  method: "POST",
  path: "/events/{id}/archive",
  summary: "Archive an event (hidden from lists, kept for history)",
  tag,
  access: "workspace",
  permission: { event: ["write"] },
  params: eventParamsSchema,
  response: eventSchema,
  successStatus: 200,
});

export const duplicateEvent = defineEndpoint({
  id: "events.duplicate",
  method: "POST",
  path: "/events/{id}/duplicate",
  summary: "Copy an event into a new draft (dates cleared)",
  tag,
  access: "workspace",
  permission: { event: ["write"] },
  params: eventParamsSchema,
  response: eventSchema,
});

export const deleteEvent = defineEndpoint({
  id: "events.delete",
  method: "DELETE",
  path: "/events/{id}",
  summary: "Delete a draft",
  description: "Published events can't be deleted (422 archive_instead); archive them instead.",
  tag,
  access: "workspace",
  permission: { event: ["delete"] },
  params: eventParamsSchema,
  response: null,
});
