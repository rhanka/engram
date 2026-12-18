import { describe, expect, it } from "vitest";
import {
  CHANGE_LIST_FORMAT, CODEC_CONTRACTS, CODEC_DIAGNOSTIC_KINDS, CODEC_DIAGNOSTICS, CODEC_IDS,
  CODEC_PORT_CONTRACT, CODEC_REQUEST_FORMAT, CODEC_REQUEST_SCHEMA, DESCRIPTOR_FIELDS,
  DIAGRAM_FIELDS, EFFECT_METHOD, EFFECTS, HTTP_METHODS, PULL_PAGE_BOUND, RANK_FIELDS,
  RANK_RULES, RANKS_RULES, REQUEST_FIELDS, STATE_FIELDS, checkPlan, checkPullPages,
  checkResults, codecKindOf, compareCodePoints, createCodecRegistry, listCodecs,
  registerCodec, resolveCodec, validateCodecRequest,
} from "../../src/diagram-pivot/codecs.js";

describe("codec-port-contract: published entry surface", () => {
  it("exposes the E1 functions and closed tables from the entry module", () => {
    const published: Record<string, unknown> = {
      CHANGE_LIST_FORMAT,
      CODEC_CONTRACTS,
      CODEC_DIAGNOSTICS,
      CODEC_DIAGNOSTIC_KINDS,
      CODEC_IDS,
      CODEC_PORT_CONTRACT,
      CODEC_REQUEST_FORMAT,
      CODEC_REQUEST_SCHEMA,
      DESCRIPTOR_FIELDS,
      DIAGRAM_FIELDS,
      EFFECTS,
      EFFECT_METHOD,
      HTTP_METHODS,
      PULL_PAGE_BOUND,
      RANK_FIELDS,
      RANK_RULES,
      RANKS_RULES,
      REQUEST_FIELDS,
      STATE_FIELDS,
      checkPlan,
      checkPullPages,
      checkResults,
      codecKindOf,
      compareCodePoints,
      createCodecRegistry,
      listCodecs,
      registerCodec,
      resolveCodec,
      validateCodecRequest,
    };
    for (const [name, value] of Object.entries(published)) {
      expect(value, name).toBeDefined();
    }
    expect(published.checkPlan).toBeTypeOf("function");
    expect(published.createCodecRegistry).toBeTypeOf("function");
    expect(Object.isFrozen(published.EFFECT_METHOD)).toBe(true);
  });

  it("sorts strings by Unicode code point, not UTF-16 unit", () => {
    expect(compareCodePoints("\uFFFD", "\u{1F600}")).toBeLessThan(0);
    expect(compareCodePoints("\u{1F600}", "\uFFFD")).toBeGreaterThan(0);
    expect(compareCodePoints("aaa", "aab")).toBeLessThan(0);
    expect(compareCodePoints("same", "same")).toBe(0);
  });
});
