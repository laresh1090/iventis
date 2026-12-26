/** GET /api/v1/events/{id}/debrief/words: three changes for next time (backend/src/services/ivy-debrief.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { eventDebriefWords } from "@iventis/backend/services/ivy-debrief";

export const GET = handle(endpoints.getDebriefWords, ({ ctx, params }) => eventDebriefWords(ctx, params.id));
