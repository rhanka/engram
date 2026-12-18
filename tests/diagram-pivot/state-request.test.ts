import { describe, expect, it } from "vitest";
import { CODEC_REQUEST_SCHEMA, REQUEST_FIELDS, STATE_FIELDS, validateCodecRequest } from "../../src/diagram-pivot/codecs.js";
import { refusalOf, codesOf, sealed } from "./state-helpers.js";

describe("codec-state: the request carries the prior state (r5 §4)", () => {
  it("declares state at the request level, in E1's field table and schema", () => {
    expect([...REQUEST_FIELDS]).toEqual(["codec", "composition", "compositionPin", "diagrams", "locale", "state", "strict", "themePin"]);
    expect([...STATE_FIELDS]).toEqual(["codec", "digest", "payload", "version"]);
    expect(CODEC_REQUEST_SCHEMA.properties).toHaveProperty("state");
    expect(CODEC_REQUEST_SCHEMA.properties.state.required).toEqual([...STATE_FIELDS]);
    expect(Object.isFrozen(CODEC_REQUEST_SCHEMA.properties.state)).toBe(true);
  });

  it("accepts a request with a valid state", () => {
    const request = {
      codec: "carrier-json",
      strict: false,
      state: sealed() as unknown,
      diagrams: { "section-a": { envelope: {}, frame: "engram-scene-px/1", ranks: [] } },
    };
    expect(validateCodecRequest(request)).toMatchObject({ status: "ok" });
  });

  it("refuses a malformed state by name", () => {
    const diagrams = { "section-a": { envelope: {}, frame: "engram-scene-px/1", ranks: [] } };
    const cases: Array<[unknown, string, string]> = [
      [42, "state", "codec-input-invalid"],
      [{ ...sealed(), digest: "not-a-digest" }, "state.digest", "codec-input-invalid"],
      [{ ...sealed(), payload: undefined }, "state.payload", "codec-input-missing"],
      [{ ...sealed(), extra: true }, "state.extra", "codec-input-invalid"],
    ];
    for (const [state, path, code] of cases) {
      const result = validateCodecRequest({ codec: "carrier-json", diagrams, state });
      expect(codesOf(result)).toEqual([code]);
      expect(refusalOf(result).diagnostics[0]!.path).toBe(path);
    }
  });
});
