/** GET /api/v1/events/{id}/insights/brief: Ivy's read of one event (backend/src/services/ivy-words.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { eventBrief } from "@iventis/backend/services/ivy-words";

export const GET = handle(endpoints.getEventBrief, ({ ctx, params }) => eventBrief(ctx, params.id));
