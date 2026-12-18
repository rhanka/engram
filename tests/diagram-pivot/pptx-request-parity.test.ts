import { expect, it } from "vitest";
import { CODEC_CONTRACTS, CODEC_REQUEST_SCHEMA, CODEC_STATE_FORMAT, validateCodecRequest, type PptxRequest } from "../../src/diagram-pivot/codecs.js";
import { PPTX_FORMAT } from "../../src/diagram-pivot/pptx/custom-part.js";
import { PPTX_STATE } from "../../src/diagram-pivot/pptx/prior.js";
import { FOCUS_COMPOSITION_SCHEMA } from "../../src/diagram-pivot/composition-schema.js";
import { acceptsJson } from "./port-schema-evaluator.js";
import { mixed, prose } from "./pptx-request-decks.js";
import { manifest } from "./pptx-request-fixtures.js";

it("changes only the request ID and embeds the pinned schema", () => {
  expect(CODEC_CONTRACTS.request).toBe("engram.codec-request/0.2");
  expect(CODEC_REQUEST_SCHEMA.$id).toBe("engram.codec-request/0.2");
  expect(CODEC_REQUEST_SCHEMA.if).toEqual({ required: ["codec"], properties: { codec: { const: "pptx" } } });
  expect(CODEC_REQUEST_SCHEMA.then.required).toEqual(["composition", "compositionPin", "locale", "themePin"]);
  expect(CODEC_REQUEST_SCHEMA.properties.themePin.required).toEqual(["id", "version", "contentDigest"]);
  expect(CODEC_REQUEST_SCHEMA.properties.compositionPin.required).toEqual(["id", "version", "contentDigest"]);
  expect(CODEC_REQUEST_SCHEMA.then.properties.diagrams["x-engram-rules"])
    .toEqual(["one-per-diagram-section", "matching-frame"]);
  expect(CODEC_STATE_FORMAT).toBe("engram.codec-state/0.1");
  expect(PPTX_FORMAT).toBe("engram.pptx/0.1.0");
  expect(PPTX_STATE).toEqual({ codec: "pptx", version: "0.1.0" });
  expect(CODEC_REQUEST_SCHEMA.properties.composition).toEqual(FOCUS_COMPOSITION_SCHEMA);
});

it("keeps the consumer cases serializable and covers both typed deck forms", () => {
  expect(manifest.format).toBe("engram.codec-request/0.2");
  expect(JSON.parse(JSON.stringify(manifest))).toStrictEqual(manifest);
  const decks: PptxRequest[] = [prose, mixed];
  expect(decks.map(d => Object.keys(d.diagrams))).toEqual([[], ["B", "A"]]);
  expect(mixed.composition.pages.flatMap(p => p.blocks.map(b => b.kind)))
    .toEqual(["heading", "paragraph", "diagram", "diagram", "list", "table", "references"]);
});

it.each(manifest.cases)("Draft 2020-12 — $name", ({ value, schema }) => {
  expect(acceptsJson(value)).toBe(schema);
});

it.each(manifest.cases)("runtime — $name", row => {
  const result = validateCodecRequest(row.value);
  if (row.status === "refused") {
    expect(result).toStrictEqual({
      status: "refused",
      diagnostics: row.diagnostics.map(issue => ({ kind: "refused", ...issue, message: expect.any(String) })),
    });
  } else {
    expect(result.status).toBe("ok");
    if (result.status === "ok") expect(result.request).toBe(row.value);
  }
});
