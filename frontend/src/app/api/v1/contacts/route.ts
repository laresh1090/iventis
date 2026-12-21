/** GET and POST /api/v1/contacts */
import { endpoints, handle } from "@iventis/backend/api";
import { createContact, listContacts } from "@iventis/backend/services/contacts";

export const GET = handle(endpoints.listContacts, ({ ctx, query }) => listContacts(ctx, query));

export const POST = handle(endpoints.createContact, ({ ctx, body }) => createContact(ctx, body));
