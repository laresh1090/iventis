/** POST /api/v1/ivy/ask: Ask Ivy a question (backend/src/services/ivy-ask.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { askIvy } from "@iventis/backend/services/ivy-ask";

export const POST = handle(endpoints.askIvy, ({ ctx, body }) => askIvy(ctx, body));
