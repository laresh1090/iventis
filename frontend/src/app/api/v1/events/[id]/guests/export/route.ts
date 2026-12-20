/** GET /api/v1/events/{id}/guests/export (a CSV download) */
import { endpoints, handle } from "@iventis/backend/api";
import { exportGuests } from "@iventis/backend/services/guests";

export const GET = handle(endpoints.exportGuests, async ({ ctx, params, response }) => {
  const { filename, csv } = await exportGuests(ctx, params.id);
  response.headers.set("Content-Disposition", `attachment; filename="${filename}"`);
  return csv;
});
