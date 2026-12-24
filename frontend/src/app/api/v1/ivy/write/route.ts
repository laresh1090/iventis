/** POST /api/v1/ivy/write: Write with Ivy, a summary or description (backend/src/services/ivy-plan.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { writeCopy } from "@iventis/backend/services/ivy-plan";

export const POST = handle(endpoints.writeCopy, ({ ctx, body }) => writeCopy(ctx, body));
