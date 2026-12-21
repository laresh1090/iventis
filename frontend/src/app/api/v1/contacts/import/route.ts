/** POST /api/v1/contacts/import */
import { endpoints, handle } from "@iventis/backend/api";
import { importContacts } from "@iventis/backend/services/contacts";

export const POST = handle(endpoints.importContacts, ({ ctx, body }) => importContacts(ctx, body));
