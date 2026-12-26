/** GET /api/v1/events/{id}/debrief: the 60-second debrief's numbers (backend/src/services/ivy-debrief.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { eventDebrief } from "@iventis/backend/services/ivy-debrief";

export const GET = handle(endpoints.getDebrief, ({ ctx, params }) => eventDebrief(ctx, params.id));
