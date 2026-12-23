/** GET /api/v1/events/{id}/insights: Ivy's numbers for one event (backend/src/insights). */
import { endpoints, handle } from "@iventis/backend/api";
import { eventInsights } from "@iventis/backend/services/insights";

export const GET = handle(endpoints.getEventInsights, ({ ctx, params }) => eventInsights(ctx, params.id));
