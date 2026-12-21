/** POST /api/v1/contacts/tag */
import { endpoints, handle } from "@iventis/backend/api";
import { tagContacts } from "@iventis/backend/services/contacts";

export const POST = handle(endpoints.tagContacts, ({ ctx, body }) => tagContacts(ctx, body));
