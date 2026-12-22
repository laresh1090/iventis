/** POST /api/v1/extension/events/{id}/listings/{platform}/attendees */
import { endpoints, handle } from "@iventis/backend/api";
import { saveAttendees } from "@iventis/backend/services/attendees";

export const POST = handle(endpoints.saveAttendees, ({ ctx, params, body }) => saveAttendees(ctx, params.id, params.platform, body));
