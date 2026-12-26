/** GET /api/v1/ivy/nudges: what Ivy noticed, Ivy watches (backend/src/services/ivy-watch.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { listNudges } from "@iventis/backend/services/ivy-watch";

export const GET = handle(endpoints.listNudges, ({ ctx, query }) => listNudges(ctx, query));
