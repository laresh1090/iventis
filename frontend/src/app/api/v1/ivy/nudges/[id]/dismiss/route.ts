/** POST /api/v1/ivy/nudges/{id}/dismiss: hide one of Ivy's nudges (backend/src/services/ivy-watch.ts). */
import { endpoints, handle } from "@iventis/backend/api";
import { dismissNudge } from "@iventis/backend/services/ivy-watch";

export const POST = handle(endpoints.dismissNudge, ({ ctx, params }) => dismissNudge(ctx, params.id));
