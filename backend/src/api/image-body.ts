/**
 * The success body of an endpoint that sends a picture (produces: "image").
 * Used as the endpoint's `response` so the handler's return type is checked;
 * the OpenAPI document describes it as binary data instead.
 */
import { z } from "zod";

export type ImageBody = { bytes: Uint8Array; contentType: string };

export const imageBody = z.custom<ImageBody>(
  (v) => typeof v === "object" && v !== null && (v as ImageBody).bytes instanceof Uint8Array,
);
