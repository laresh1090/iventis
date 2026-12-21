import { z } from "zod";
import {
  contactPageSchema,
  contactParamsSchema,
  contactSchema,
  contactsOverviewSchema,
  createContactSchema,
  exportContactsQuery,
  importContactsResultSchema,
  importContactsSchema,
  listContactsQuery,
  tagContactsResultSchema,
  tagContactsSchema,
  updateContactSchema,
} from "../../schemas/contact.ts";
import { defineEndpoint } from "../endpoint.ts";

const tag = "Contacts";

export const contactsOverview = defineEndpoint({
  id: "contacts.overview",
  method: "GET",
  path: "/contacts/overview",
  summary: "Totals and segment counts for the Contacts page",
  tag,
  access: "workspace",
  permission: { contact: ["read"] },
  response: contactsOverviewSchema,
});

export const listContacts = defineEndpoint({
  id: "contacts.list",
  method: "GET",
  path: "/contacts",
  summary: "Contacts, filtered and sorted, by page number",
  description: "Uses `page` (1, 2, 3...) rather than a cursor, so the page can offer numbered pages and several sort orders.",
  tag,
  access: "workspace",
  permission: { contact: ["read"] },
  query: listContactsQuery,
  response: contactPageSchema,
});

export const getContact = defineEndpoint({
  id: "contacts.get",
  method: "GET",
  path: "/contacts/{id}",
  summary: "One contact with their event history",
  tag,
  access: "workspace",
  permission: { contact: ["read"] },
  params: contactParamsSchema,
  response: contactSchema,
});

export const createContact = defineEndpoint({
  id: "contacts.create",
  method: "POST",
  path: "/contacts",
  summary: "Add a contact",
  description: "409 `contact_exists` (with `details.contactId`) when the email is already a contact.",
  tag,
  access: "workspace",
  permission: { contact: ["write"] },
  body: createContactSchema,
  response: contactSchema,
  rateLimit: { max: 120, window: 60 },
});

export const updateContact = defineEndpoint({
  id: "contacts.update",
  method: "PATCH",
  path: "/contacts/{id}",
  summary: "Change a contact's details, tags or notes",
  description: "`tags`, when sent, replaces the whole list. The email can't be changed.",
  tag,
  access: "workspace",
  permission: { contact: ["write"] },
  params: contactParamsSchema,
  body: updateContactSchema,
  response: contactSchema,
  rateLimit: { max: 240, window: 60 },
});

export const tagContacts = defineEndpoint({
  id: "contacts.tag",
  method: "POST",
  path: "/contacts/tag",
  summary: "Add tags to many contacts",
  tag,
  access: "workspace",
  permission: { contact: ["write"] },
  body: tagContactsSchema,
  response: tagContactsResultSchema,
  successStatus: 200,
});

export const importContacts = defineEndpoint({
  id: "contacts.import",
  method: "POST",
  path: "/contacts/import",
  summary: "Import contacts from a CSV file",
  description: "Same columns as the guest import. Known people only get their empty details filled in. `dryRun: true` previews.",
  tag,
  access: "workspace",
  permission: { contact: ["write"] },
  body: importContactsSchema,
  response: importContactsResultSchema,
  successStatus: 200,
  rateLimit: { max: 20, window: 60 },
});

export const exportContacts = defineEndpoint({
  id: "contacts.export",
  method: "GET",
  path: "/contacts/export",
  summary: "Download contacts as a CSV file",
  description: "Takes the list's filters, or `ids` for chosen contacts.",
  tag,
  access: "workspace",
  permission: { contact: ["export"] },
  query: exportContactsQuery,
  response: z.string().describe("CSV, UTF-8 with a byte-order mark"),
  produces: "text/csv",
  rateLimit: { max: 20, window: 60 },
});
