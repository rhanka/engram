import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createDirectSemanticExtractionClient } from "../src/direct-llm-extract.js";
import { parseAnnotationAuthority } from "../src/annotation-authority/profile.js";

it("requests declared claim fields on the direct backend", async () => {
  const annotationAuthority = parseAnnotationAuthority({
    metamodel_version: "engram.metamodel/v1", node_types: { Permit: {} },
    annotation_authority: {
      requires: { id: "annotation-trust-feedback", version: "0.2.3" },
      root: { area: "harbour", function: "editor" },
      claim_kinds: { duration: { on: "Permit", value: "days", compare: "decimal", fields: { from: "valid_from" } } },
    },
  })!;
  let prompt = "";
  const client = createDirectSemanticExtractionClient({
    provider: "openai", annotationAuthority,
    textClient: {
      mode: "direct",
      provider: "openai",
      async generateJson(request) {
        prompt = request.prompt;
        writeFileSync(request.outputPath, JSON.stringify({ nodes: [], edges: [], input_tokens: 0, output_tokens: 0 }));
        return { status: "completed", mode: "direct", provider: "openai", outputPath: request.outputPath, audit: {} };
      },
    },
  });
  await client.extractChunk({ chunkIndex: 0, chunkCount: 1, files: [] });
  expect(prompt).toContain("duration (Permit): days, valid_from");
});
