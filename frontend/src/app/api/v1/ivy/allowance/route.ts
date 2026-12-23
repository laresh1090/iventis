/** GET /api/v1/ivy/allowance: this month's Ivy requests for the workspace (backend/src/ai/allowance.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { ivyAllowance } from "@iventis/backend/services/ivy-words";

export const GET = handle(endpoints.getIvyAllowance, ({ ctx }) => ivyAllowance(ctx));
