import { z } from "zod";
import {
  organiserPageSchema,
  organiserParamsSchema,
  pageListItemSchema,
  pageParamsSchema,
  pageSettingsSchema,
  publicPageSchema,
  registerOnPageResult,
  registerOnPageSchema,
  viewQuerySchema,
  updatePageSettingsSchema,
} from "../../schemas/page.ts";
import { defineEndpoint } from "../endpoint.ts";

const tag = "Event pages";

// ---------------------------------------------------------------- organisers

export const listPages = defineEndpoint({
  id: "pages.list",
  method: "GET",
  path: "/pages",
  summary: "Every event's page, with visits and sign-ups",
  description: "Live events first (soonest first), then drafts, then past ones. Archived events are left out.",
  tag,
  access: "workspace",
  permission: { event: ["read"] },
  response: z.object({ data: z.array(pageListItemSchema) }),
});

export const getPageSettings = defineEndpoint({
  id: "pages.getSettings",
  method: "GET",
  path: "/workspaces/current/page-settings",
  summary: "How the workspace's event pages look",
  tag,
  access: "workspace",
  permission: { event: ["read"] },
  response: pageSettingsSchema,
});

export const updatePageSettings = defineEndpoint({
  id: "pages.updateSettings",
  method: "PATCH",
  path: "/workspaces/current/page-settings",
  summary: "Change how the workspace's event pages look",
  description: "Send only the fields to change. Applies to every event page at once.",
  tag,
  access: "workspace",
  permission: { organization: ["update"] },
  body: updatePageSettingsSchema,
  response: pageSettingsSchema,
});

// ---------------------------------------------------------------- guests (no login)

export const getPublicPage = defineEndpoint({
  id: "pages.getPublic",
  method: "GET",
  path: "/pages/{workspace}/{event}",
  summary: "A published event's page",
  description:
    "Public. 404 page_not_found for drafts and unknown addresses. Hidden tickets, guest names and the online link are never included.",
  tag,
  access: "public",
  params: pageParamsSchema,
  response: publicPageSchema,
});

export const registerOnPage = defineEndpoint({
  id: "pages.register",
  method: "POST",
  path: "/pages/{workspace}/{event}/registrations",
  summary: "Register on an event page",
  description:
    "Public. A new registration returns the ticket's path (/t/<code>) and emails the ticket. " +
    "Someone already registered gets status already_registered and the ticket by email only. " +
    "422: registration_closed, ticket_not_found, ticket_not_on_sale, sold_out, payment_not_available (paid tickets until payments are connected). " +
    "400 when a question the organiser turned on (phone, company) is left empty.",
  tag,
  access: "public",
  params: pageParamsSchema,
  body: registerOnPageSchema,
  response: registerOnPageResult,
  successStatus: 200,
  // Per IP: a family or an office can register a few people; a script can't register thousands.
  rateLimit: { max: 10, window: 600 },
});

export const recordPageView = defineEndpoint({
  id: "pages.view",
  method: "POST",
  path: "/pages/{workspace}/{event}/views",
  summary: "Count a visit to an event page",
  description: "Public. The page calls this once per browser tab session, with ?src= when the visitor came by a tracked link (a listing on another platform).",
  tag,
  access: "public",
  params: pageParamsSchema,
  query: viewQuerySchema,
  response: null,
  rateLimit: { max: 30, window: 60 },
});

export const getOrganiserPage = defineEndpoint({
  id: "pages.getOrganiser",
  method: "GET",
  path: "/pages/{workspace}",
  summary: "An organiser's page: their published events",
  description: "Public. Upcoming events soonest first, and the 6 most recent past ones. Drafts and archived events are left out.",
  tag,
  access: "public",
  params: organiserParamsSchema,
  response: organiserPageSchema,
});
