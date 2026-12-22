/** GET /api/v1/events/{id}/platform-attendees */
import { endpoints, handle } from "@iventis/backend/api";
import { eventPlatformAttendees } from "@iventis/backend/services/attendees";

export const GET = handle(endpoints.platformAttendees, ({ ctx, params, query }) => eventPlatformAttendees(ctx, params.id, query.platform));
