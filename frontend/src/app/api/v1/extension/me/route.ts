/** GET /api/v1/extension/me */
import { endpoints, handle } from "@iventis/backend/api";
import { extensionMe } from "@iventis/backend/services/extension";

export const GET = handle(endpoints.extensionMe, ({ ctx }) => extensionMe(ctx));
