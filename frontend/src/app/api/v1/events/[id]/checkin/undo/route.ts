/** POST /api/v1/events/{id}/checkin/undo */
import { endpoints, handle } from "@iventis/backend/api";
import { undoCheckin } from "@iventis/backend/services/checkin";

export const POST = handle(endpoints.undoCheckin, ({ ctx, params, body }) => undoCheckin(ctx, params.id, body));
