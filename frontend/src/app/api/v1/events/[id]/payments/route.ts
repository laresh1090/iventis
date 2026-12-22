/** GET /api/v1/events/{id}/payments */
import { endpoints, handle } from "@iventis/backend/api";
import { eventPayments } from "@iventis/backend/services/payments";

export const GET = handle(endpoints.eventPayments, ({ ctx, params }) => eventPayments(ctx, params.id));
