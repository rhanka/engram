import { expect, it } from "vitest";
import { CODEC_CONTRACTS, CODEC_REQUEST_SCHEMA, CODEC_STATE_FORMAT, validateCodecRequest } from "../../src/diagram-pivot/codecs.js";
import { PPTX_FORMAT } from "../../src/diagram-pivot/pptx/custom-part.js";
import { PPTX_STATE } from "../../src/diagram-pivot/pptx/prior.js";
import { FOCUS_COMPOSITION_SCHEMA } from "../../src/diagram-pivot/composition-schema.js";
import { acceptsJson } from "./port-schema-evaluator.js";
import { examples } from "./pptx-request-fixtures.js";

it("changes only the request ID and embeds the pinned schema", () => {
  expect(CODEC_CONTRACTS.request).toBe("engram.codec-request/0.2");
  expect(CODEC_REQUEST_SCHEMA.$id).toBe("engram.codec-request/0.2");
  expect(CODEC_REQUEST_SCHEMA.if).toEqual({ required: ["codec"], properties: { codec: { const: "pptx" } } });
  expect(CODEC_REQUEST_SCHEMA.then.required).toEqual(["composition", "compositionPin", "locale", "themePin"]);
  expect(CODEC_REQUEST_SCHEMA.properties.themePin.required).toEqual(["id", "version", "contentDigest"]);
  expect(CODEC_STATE_FORMAT).toBe("engram.codec-state/0.1");
  expect(PPTX_FORMAT).toBe("engram.pptx/0.1.0");
  expect(PPTX_STATE).toEqual({ codec: "pptx", version: "0.1.0" });
  expect(CODEC_REQUEST_SCHEMA.properties.composition).toEqual(FOCUS_COMPOSITION_SCHEMA);
});

it.each(examples())("Draft 2020-12 — $name", ({ value, code }) => {
  expect(acceptsJson(value)).toBe(code === undefined);
});

it.each(examples())("runtime — $name", ({ value, code, path }) => {
  const result = validateCodecRequest(value);
  if (code) {
    expect(result).toStrictEqual({
      status: "refused", diagnostics: [{ kind: "refused", code, path, message: expect.any(String) }],
    });
  } else {
    expect(result.status).toBe("ok");
    if (result.status === "ok") expect(result.request).toBe(value);
  }
});
