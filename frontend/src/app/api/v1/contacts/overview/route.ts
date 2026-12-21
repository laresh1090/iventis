/** GET /api/v1/contacts/overview */
import { endpoints, handle } from "@iventis/backend/api";
import { contactsOverview } from "@iventis/backend/services/contacts";

export const GET = handle(endpoints.contactsOverview, ({ ctx }) => contactsOverview(ctx));
