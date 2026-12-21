/** GET /api/v1/events/{id}/checkin/roster */
import { endpoints, handle } from "@iventis/backend/api";
import { checkinRoster } from "@iventis/backend/services/checkin";

export const GET = handle(endpoints.checkinRoster, ({ ctx, params, query }) => checkinRoster(ctx, params.id, query.since));
