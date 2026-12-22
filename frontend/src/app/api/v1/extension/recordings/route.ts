/** POST /api/v1/extension/recordings */
import { endpoints, handle } from "@iventis/backend/api";
import { uploadRecording } from "@iventis/backend/services/extension";

export const POST = handle(endpoints.uploadRecording, ({ ctx, body }) => uploadRecording(ctx, body));
