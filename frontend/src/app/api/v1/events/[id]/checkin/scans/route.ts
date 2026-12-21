/** POST /api/v1/events/{id}/checkin/scans */
import { endpoints, handle } from "@iventis/backend/api";
import { recordScans } from "@iventis/backend/services/checkin";

export const POST = handle(endpoints.recordScans, ({ ctx, params, body }) => recordScans(ctx, params.id, body.scans));
