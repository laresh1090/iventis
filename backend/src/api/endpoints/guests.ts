import { z } from "zod";
import { eventParamsSchema } from "../../schemas/event.ts";
import {
  addGuestSchema,
  guestPageSchema,
  guestParamsSchema,
  guestSchema,
  importGuestsSchema,
  importResultSchema,
  listGuestsQuery,
  updateGuestSchema,
} from "../../schemas/guest.ts";
import { defineEndpoint } from "../endpoint.ts";
import { pageQuery } from "../pagination.ts";

const tag = "Guests";

export const listGuests = defineEndpoint({
  id: "guests.list",
  method: "GET",
  path: "/events/{id}/guests",
  summary: "Guests of an event, newest first",
  description: "Only registered guests unless `status` says otherwise. `total` counts every page.",
  tag,
  access: "workspace",
  permission: { guest: ["read"] },
  params: eventParamsSchema,
  query: pageQuery.extend(listGuestsQuery.shape),
  response: guestPageSchema,
});

export const addGuest = defineEndpoint({
  id: "guests.add",
  method: "POST",
  path: "/events/{id}/guests",
  summary: "Add one guest",
  description:
    "Creates the contact if the email is new (existing details are kept; only empty ones are filled in). " +
    "409 `already_registered` if the person is already on the list; 422 `sold_out` if the ticket is full.",
  tag,
  access: "workspace",
  permission: { guest: ["write"] },
  params: eventParamsSchema,
  body: addGuestSchema,
  response: guestSchema,
  rateLimit: { max: 120, window: 60 },
});

export const cancelGuest = defineEndpoint({
  id: "guests.cancel",
  method: "POST",
  path: "/events/{id}/guests/{guestId}/cancel",
  summary: "Cancel a guest's registration",
  description: "Frees the place. The guest stays in the list with status `cancelled`; adding them again restores them.",
  tag,
  access: "workspace",
  permission: { guest: ["write"] },
  params: guestParamsSchema,
  response: guestSchema,
  successStatus: 200,
});

export const restoreGuest = defineEndpoint({
  id: "guests.restore",
  method: "POST",
  path: "/events/{id}/guests/{guestId}/restore",
  summary: "Restore a cancelled guest",
  description:
    "Gives the place back on the same ticket. 422 `sold_out` if that ticket has filled up since; " +
    "422 `event_archived` for archived events. Restoring a registered guest changes nothing.",
  tag,
  access: "workspace",
  permission: { guest: ["write"] },
  params: guestParamsSchema,
  response: guestSchema,
  successStatus: 200,
});

export const updateGuest = defineEndpoint({
  id: "guests.update",
  method: "PATCH",
  path: "/events/{id}/guests/{guestId}",
  summary: "Move a guest to another ticket",
  description:
    "Changes the guest's ticket type (null = no ticket). 422 `sold_out` if the new ticket is full, " +
    "`ticket_not_found` if it belongs to another event, `guest_cancelled` if the guest has cancelled.",
  tag,
  access: "workspace",
  permission: { guest: ["write"] },
  params: guestParamsSchema,
  body: updateGuestSchema,
  response: guestSchema,
});

export const importGuests = defineEndpoint({
  id: "guests.import",
  method: "POST",
  path: "/events/{id}/guests/import",
  summary: "Import guests from a CSV file",
  description:
    "Send the file's text as `csv`. Columns are found by their header (Email, Name or First/Last name, " +
    "Phone, Company, Job title, City, Ticket). Send `dryRun: true` first to see what would happen. " +
    "Nothing is saved if any ticket would go over its quantity (422 `sold_out`).",
  tag,
  access: "workspace",
  permission: { guest: ["import"] },
  params: eventParamsSchema,
  body: importGuestsSchema,
  response: importResultSchema,
  successStatus: 200,
  rateLimit: { max: 20, window: 60 },
});

export const exportGuests = defineEndpoint({
  id: "guests.export",
  method: "GET",
  path: "/events/{id}/guests/export",
  summary: "Download every guest as a CSV file",
  tag,
  access: "workspace",
  permission: { guest: ["export"] },
  params: eventParamsSchema,
  response: z.string().describe("CSV, UTF-8 with a byte-order mark"),
  produces: "text/csv",
  rateLimit: { max: 20, window: 60 },
});
