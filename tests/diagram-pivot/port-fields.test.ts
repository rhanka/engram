import { describe, expect, it } from "vitest";
import {
  CODEC_REQUEST_FORMAT, CODEC_REQUEST_SCHEMA, DESCRIPTOR_FIELDS, DIAGRAM_FIELDS, RANK_FIELDS,
  RANK_RULES, RANKS_RULES, REQUEST_FIELDS, STATE_FIELDS, validateCodecRequest,
} from "../../src/diagram-pivot/codecs.js";
import { validRequest, validState } from "./port-helpers.js";
import { type SchemaNode, schemaAccepts } from "./port-schema-evaluator.js";
import { requestFixtures } from "./port-fixtures.js";

describe("codec-port-contract: one explicit request contract", () => {
  const diagramSchema = CODEC_REQUEST_SCHEMA.properties.diagrams.additionalProperties;

  it("shares its id with the request contract", () => {
    expect(CODEC_REQUEST_SCHEMA.$id).toBe(CODEC_REQUEST_FORMAT);
    expect(CODEC_REQUEST_SCHEMA.$id).toMatch(/\/0\.\d+$/);
  });

  it("declares exactly the validated fields at every level", () => {
    expect(Object.keys(CODEC_REQUEST_SCHEMA.properties).sort()).toEqual([...REQUEST_FIELDS].sort());
    expect(Object.keys(diagramSchema.properties).sort()).toEqual([...DIAGRAM_FIELDS].sort());
    expect(Object.keys(diagramSchema.properties.ranks.items.properties).sort()).toEqual([...RANK_FIELDS].sort());
    expect(Object.keys(CODEC_REQUEST_SCHEMA.properties.state.properties).sort()).toEqual([...STATE_FIELDS].sort());
    expect(CODEC_REQUEST_SCHEMA.additionalProperties).toBe(false);
    expect(diagramSchema.additionalProperties).toBe(false);
    expect(diagramSchema.properties.ranks.items.additionalProperties).toBe(false);
    expect(CODEC_REQUEST_SCHEMA.properties.state.additionalProperties).toBe(false);
    expect(DESCRIPTOR_FIELDS).toHaveLength(new Set(DESCRIPTOR_FIELDS).size);
  });

  it("requires codec and diagrams, and envelope, frame, ranks", () => {
    expect([...CODEC_REQUEST_SCHEMA.required].sort()).toEqual(["codec", "diagrams"]);
    expect([...diagramSchema.required].sort()).toEqual(["envelope", "frame", "ranks"]);
    expect([...diagramSchema.properties.ranks.items.required].sort()).toEqual([...RANK_FIELDS].sort());
    expect([...CODEC_REQUEST_SCHEMA.properties.state.required].sort()).toEqual([...STATE_FIELDS].sort());
  });

  it("declares every rule the validator applies in the schema's own rule lists", () => {
    expect([...diagramSchema.properties.ranks["x-engram-rules"]]).toEqual([...RANKS_RULES]);
    expect([...diagramSchema.properties.ranks.items["x-engram-rules"]]).toEqual([...RANK_RULES]);
    const declared: string[] = [...RANK_RULES, ...RANKS_RULES];
    const fixtures = requestFixtures().filter((fixture) => fixture.rankRule || fixture.ranksRule);
    expect(fixtures.map((fixture) => fixture.rankRule ?? fixture.ranksRule).sort()).toEqual([...declared].sort());
  });

  it("accepts exactly what the schema accepts, fixture by fixture", () => {
    for (const fixture of requestFixtures()) {
      const structural = schemaAccepts(CODEC_REQUEST_SCHEMA as unknown as SchemaNode, fixture.value);
      const result = validateCodecRequest(fixture.value);
      const validator = result.status === "ok";
      if (fixture.verdict === "refused") {
        const code = fixture.missing ? "codec-input-missing" : "codec-input-invalid";
        expect(result, fixture.name).toStrictEqual({
          status: "refused", diagnostics: [{ kind: "refused", code, path: fixture.path, message: expect.any(String) }],
        });
      }
      expect(validator, fixture.name).toBe(fixture.verdict === "ok");
      if (fixture.rankRule || fixture.ranksRule) {
        const messages = {
          ascending: "live ranks are distinct integers from 0, ascending",
          "high-water-covers": "highWater covers every live rank",
          "default-omitted": "the default rank entry is omitted",
          "ordered-by-record-ref": "ranks are ordered by recordRef",
        };
        const rule = fixture.rankRule ?? fixture.ranksRule!;
        expect(result).toMatchObject({ status: "refused", diagnostics: [
          { kind: "refused", code: "codec-input-invalid", message: messages[rule] },
        ] });
        expect(structural, `${fixture.name}: a declared rule the schema cannot state`).toBe(true);
      } else {
        expect(structural, fixture.name).toBe(fixture.verdict === "ok");
        expect(structural, `${fixture.name}: schema and validator agree`).toBe(validator);
      }
    }
  });

  it("accepts a valid request and returns it unchanged", () => {
    const request = validRequest();
    const result = validateCodecRequest(request);
    expect(result).toMatchObject({ status: "ok" });
    if (result.status !== "ok") throw new Error("unreachable");
    expect(result.request).toBe(request);
  });

  it("accepts a structurally valid prior state without opening its seal", () => {
    const state = validState();
    const request = { ...validRequest(), state };
    const result = validateCodecRequest(request);
    expect(result).toMatchObject({ status: "ok" });
    if (result.status !== "ok") throw new Error("unreachable");
    expect(result.request.state).toBe(state);
    // The digest is form only here: opening the seal is E2's `state`.
    expect(validateCodecRequest({ ...validRequest(), state: { ...validState(), payload: "other" } }))
      .toMatchObject({ status: "ok" });
  });
});
