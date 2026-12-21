/** GET /api/v1/contacts/export (a CSV download) */
import { endpoints, handle } from "@iventis/backend/api";
import { exportContacts } from "@iventis/backend/services/contacts";

export const GET = handle(endpoints.exportContacts, async ({ ctx, query, response }) => {
  const { filename, csv } = await exportContacts(ctx, query);
  response.headers.set("Content-Disposition", `attachment; filename="${filename}"`);
  return csv;
});
