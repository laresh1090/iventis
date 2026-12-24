/** POST /api/v1/ivy/act: do what an Ivy card offered, after the organiser confirmed (backend/src/services/ivy-ask.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { ivyAct } from "@iventis/backend/services/ivy-ask";

export const POST = handle(endpoints.ivyAct, ({ ctx, body }) => ivyAct(ctx, body));
