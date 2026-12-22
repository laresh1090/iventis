/** GET /api/v1/workspaces/current/payments */
import { endpoints, handle } from "@iventis/backend/api";
import { getPaymentSettings } from "@iventis/backend/services/payments";

export const GET = handle(endpoints.getPaymentSettings, ({ ctx }) => getPaymentSettings(ctx));
