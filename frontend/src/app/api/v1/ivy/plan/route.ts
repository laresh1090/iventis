/** POST /api/v1/ivy/plan: Plan with Ivy, a brief into a draft event (backend/src/services/ivy-plan.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { planEvent } from "@iventis/backend/services/ivy-plan";

export const POST = handle(endpoints.planEvent, ({ ctx, body }) => planEvent(ctx, body));
