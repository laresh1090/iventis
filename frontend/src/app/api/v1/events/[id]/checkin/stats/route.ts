/** GET /api/v1/events/{id}/checkin/stats */
import { endpoints, handle } from "@iventis/backend/api";
import { checkinStats } from "@iventis/backend/services/checkin";

export const GET = handle(endpoints.checkinStats, ({ ctx, params }) => checkinStats(ctx, params.id));
