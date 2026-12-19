/** GET /api/v1/me */
import { endpoints, handle } from "@iventis/backend/api";
import { getMe } from "@iventis/backend/services/me";

export const GET = handle(endpoints.getMe, ({ ctx }) => getMe(ctx));
