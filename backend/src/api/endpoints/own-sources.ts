/**
 * Registrations an organiser already takes on their own website or form,
 * brought into Iventis without code (D-73): a list on one of their pages
 * (read by the extension) or a form link their form tool sends to.
 */
import { eventParamsSchema } from "../../schemas/event.ts";
import { saveAttendeesResultSchema } from "../../schemas/extension.ts";
import {
  createInboxSchema,
  createOwnPageSchema,
  inboxParamsSchema,
  inboxResultSchema,
  ownPageSchema,
  ownSourceParamsSchema,
  ownSourceSchema,
  saveOwnPeopleSchema,
} from "../../schemas/own-source.ts";
import { z } from "zod";
import { defineEndpoint } from "../endpoint.ts";

const tag = "Own websites and forms";

export const listOwnSources = defineEndpoint({
  id: "ownSources.list",
  method: "GET",
  path: "/events/{id}/own-sources",
  summary: "The organiser's own websites and forms people come in from",
  description: "Each with how many people came in from it, when the last ones did, and (for a form link) the link to paste into the form tool.",
  tag,
  access: "workspace",
  permission: { guest: ["read"] },
  extension: true,
  params: eventParamsSchema,
  response: z.array(ownSourceSchema),
});

export const createInbox = defineEndpoint({
  id: "ownSources.createInbox",
  method: "POST",
  path: "/events/{id}/own-sources",
  summary: "Make a form link",
  description:
    "A private address for the event. Paste it into your form tool's webhook setting (Jotform, Typeform, Tally, WPForms, Zapier...) and every new registration joins the guest list. " +
    "422 too_many_own_sources at 10 per event. (Lists on your own pages are added by the extension.)",
  tag,
  access: "workspace",
  permission: { guest: ["import"] },
  params: eventParamsSchema,
  body: createInboxSchema,
  response: ownSourceSchema,
  rateLimit: { max: 30, window: 600 },
});

export const deleteOwnSource = defineEndpoint({
  id: "ownSources.delete",
  method: "DELETE",
  path: "/events/{id}/own-sources/{sourceId}",
  summary: "Stop bringing people in from a website or form",
  description: "A form link stops working at once. Guests it already brought in stay on the guest list.",
  tag,
  access: "workspace",
  permission: { guest: ["import"] },
  params: ownSourceParamsSchema,
  response: null,
});

export const createOwnPage = defineEndpoint({
  id: "ownSources.createPage",
  method: "POST",
  path: "/extension/events/{id}/own-sources",
  summary: "Save a list the organiser taught the extension on one of their pages",
  description: "The rows and columns they confirmed. The same page taught again replaces what was learned before. 422 too_many_own_sources at 10 per event.",
  tag,
  access: "workspace",
  permission: { guest: ["import"] },
  extension: true,
  params: eventParamsSchema,
  body: createOwnPageSchema,
  response: ownSourceSchema,
  rateLimit: { max: 60, window: 600 },
});

export const saveOwnPeople = defineEndpoint({
  id: "ownSources.savePeople",
  method: "POST",
  path: "/extension/events/{id}/own-sources/{sourceId}/people",
  summary: "Bring in the people the extension read from the organiser's page",
  description: "Up to 500 per request. Same steps as people from a platform: contacts, then attending ones join the guest list (source own_form), nobody twice.",
  tag,
  access: "workspace",
  permission: { guest: ["import"] },
  extension: true,
  params: ownSourceParamsSchema,
  body: saveOwnPeopleSchema,
  response: saveAttendeesResultSchema,
  successStatus: 200,
  rateLimit: { max: 240, window: 3600 },
});

export const ownPages = defineEndpoint({
  id: "ownSources.pages",
  method: "GET",
  path: "/extension/own-pages",
  summary: "The organiser's pages the extension reads",
  description: "So it can bring people in when the organiser opens one of them. At most 200, newest first.",
  tag,
  access: "workspace",
  permission: { guest: ["read"] },
  extension: true,
  response: z.array(ownPageSchema),
});

export const receiveInbox = defineEndpoint({
  id: "ownSources.inbox",
  method: "POST",
  path: "/inbox/{token}",
  summary: "A form tool sends a registration",
  description:
    "Called by the organiser's form tool, no login: the link itself is the secret. JSON, a urlencoded form or a multipart form (Jotform). " +
    "Typeform, Tally and Jotform are recognised by their shape; anything else is read as labels and values. " +
    "404 when the link isn't in use; 422 no_email when nothing sent is an email address.",
  tag,
  access: "public",
  params: inboxParamsSchema,
  response: inboxResultSchema,
  successStatus: 200,
  // Form tools send from shared servers (every Typeform customer's deliveries come from Typeform's), so
  // this limit per address is loose; receiveInbox also limits each link to 60 a minute.
  rateLimit: { max: 1200, window: 60 },
});
