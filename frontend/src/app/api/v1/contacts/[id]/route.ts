/** GET and PATCH /api/v1/contacts/{id} */
import { endpoints, handle } from "@iventis/backend/api";
import { getContact, updateContact } from "@iventis/backend/services/contacts";

export const GET = handle(endpoints.getContact, ({ ctx, params }) => getContact(ctx, params.id));

export const PATCH = handle(endpoints.updateContact, ({ ctx, params, body }) => updateContact(ctx, params.id, body));
