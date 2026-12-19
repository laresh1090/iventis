import { describe, expect, it } from "vitest";
import { endpoints } from "../src/api/endpoints/index.ts";
import { buildOpenApiDocument } from "../src/api/openapi.ts";

describe("OpenAPI document", () => {
  const doc = buildOpenApiDocument(endpoints, "http://localhost:3000");

  it("lists every endpoint once, with a unique operationId", () => {
    const operations = Object.values(doc.paths).flatMap((methods) => Object.values(methods)) as { operationId: string }[];
    expect(operations).toHaveLength(Object.keys(endpoints).length);
    expect(new Set(operations.map((o) => o.operationId)).size).toBe(operations.length);
  });

  it("documents query parameters, body and permission", () => {
    const list = (doc.paths["/workspaces"] as Record<string, { parameters: { name: string }[] }>).get!;
    expect(list.parameters.map((p) => p.name)).toEqual(["limit", "cursor"]);
    const patch = (doc.paths["/workspaces/current"] as Record<string, Record<string, unknown>>).patch!;
    expect(patch["x-permission"]).toEqual({ organization: ["update"] });
    expect(JSON.stringify(patch.requestBody)).toContain("brandColor");
  });

  it("is valid JSON with the 3.1 header", () => {
    expect(JSON.parse(JSON.stringify(doc)).openapi).toBe("3.1.0");
  });
});
