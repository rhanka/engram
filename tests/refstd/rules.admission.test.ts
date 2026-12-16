// Independent admission matrix and literal pin for reference-standard@1 (review R1-r1).
// The expected pairs are written out here, never derived from src/refstd/rules.ts: a dropped pair, an
// emptied relation, or a runtime-salted descriptor must fail even when the sheet recomputes its own digest.
import { describe, expect, it } from "vitest";
import {
  REFSTD_RULES_DESCRIPTOR,
  REFSTD_RULES_PIN,
  checkRelationAllowed,
} from "../../src/refstd/rules.js";

/** SHA-256 of the RFC 8785 canonical bytes of the rule sheet, established outside this repository's hashing path. */
const PIN_DIGEST = "7e9fab81926661a5ecd73c1525c8518bb29a6e2d0015b2c44e52612a5ce39d4a";

const NODE_TYPES = [
  "Standard", "Layer", "GlossaryTerm", "Capability", "Process", "InformationClass",
  "DataEntity", "DataAttribute", "ProductElement", "Component", "MessageObject",
] as const;

const EXPECTED_MATRIX: Readonly<Record<string, readonly (readonly [string, string])[]>> = {
  has_layer: [["Standard", "Layer"]],
  in_layer: [
    ["GlossaryTerm", "Layer"], ["Capability", "Layer"], ["Process", "Layer"], ["InformationClass", "Layer"],
    ["DataEntity", "Layer"], ["ProductElement", "Layer"], ["Component", "Layer"], ["MessageObject", "Layer"],
  ],
  has_attribute: [["DataEntity", "DataAttribute"], ["MessageObject", "DataAttribute"]],
  composes: [
    ["GlossaryTerm", "GlossaryTerm"], ["Capability", "Capability"], ["Process", "Process"], ["InformationClass", "InformationClass"],
    ["DataEntity", "DataEntity"], ["ProductElement", "ProductElement"], ["Component", "Component"], ["MessageObject", "MessageObject"],
  ],
  specializes: [
    ["GlossaryTerm", "GlossaryTerm"], ["Capability", "Capability"], ["Process", "Process"], ["InformationClass", "InformationClass"],
    ["DataEntity", "DataEntity"], ["Component", "Component"], ["MessageObject", "MessageObject"],
  ],
  associates: [
    ["GlossaryTerm", "GlossaryTerm"], ["Capability", "Capability"], ["Process", "Process"], ["InformationClass", "InformationClass"],
    ["DataEntity", "DataEntity"], ["Component", "Component"], ["MessageObject", "MessageObject"],
  ],
  defines: [
    ["GlossaryTerm", "Capability"], ["GlossaryTerm", "Process"], ["GlossaryTerm", "InformationClass"], ["GlossaryTerm", "DataEntity"],
    ["GlossaryTerm", "ProductElement"], ["GlossaryTerm", "Component"], ["GlossaryTerm", "MessageObject"],
    ["GlossaryTerm", "DataAttribute"],
  ],
  realizes: [["DataEntity", "InformationClass"], ["MessageObject", "InformationClass"]],
  supports: [["Process", "Capability"], ["Component", "Capability"]],
  uses: [
    ["Process", "Component"], ["Process", "InformationClass"], ["Process", "DataEntity"], ["Process", "MessageObject"],
    ["Component", "InformationClass"], ["Component", "DataEntity"], ["Component", "MessageObject"],
    ["ProductElement", "Capability"], ["ProductElement", "Process"], ["ProductElement", "Component"],
    ["ProductElement", "InformationClass"], ["ProductElement", "DataEntity"], ["ProductElement", "MessageObject"],
  ],
};

const pairKey = (relation: string, source: string, target: string) => `${relation}|${source}|${target}`;

const EXPECTED_KEYS: ReadonlySet<string> = new Set(
  Object.entries(EXPECTED_MATRIX).flatMap(([relation, pairs]) =>
    pairs.map(([source, target]) => pairKey(relation, source, target)),
  ),
);

describe("reference-standard@1 pin (r1)", () => {
  it("r1_ pins the rule sheet to an independently established literal digest", () => {
    expect(REFSTD_RULES_PIN.id).toBe("refstd-rules");
    expect(REFSTD_RULES_PIN.version).toBe("1.0.0");
    expect(REFSTD_RULES_PIN.contentDigest).toBe(PIN_DIGEST);
  });
});

describe("reference-standard@1 admission matrix (r1)", () => {
  it("r1_ admits exactly the independently enumerated relation matrix", () => {
    const actual = REFSTD_RULES_DESCRIPTOR.relationMatrix as Readonly<Record<string, readonly (readonly [string, string])[]>>;
    expect(Object.keys(actual).sort()).toEqual(Object.keys(EXPECTED_MATRIX).sort());
    for (const [relation, expected] of Object.entries(EXPECTED_MATRIX)) {
      const got = (actual[relation] ?? []).map(([source, target]) => `${source}->${target}`).sort();
      const want = expected.map(([source, target]) => `${source}->${target}`).sort();
      expect(got, relation).toEqual(want);
    }
  });

  it("r1_ admits every expected pair through checkRelationAllowed and refuses every other pair", () => {
    for (const [relation, pairs] of Object.entries(EXPECTED_MATRIX)) {
      for (const [source, target] of pairs) {
        expect(checkRelationAllowed(relation, source, target), pairKey(relation, source, target)).toEqual({ allowed: true });
      }
    }
    for (const relation of Object.keys(EXPECTED_MATRIX)) {
      for (const source of NODE_TYPES) {
        for (const target of NODE_TYPES) {
          const key = pairKey(relation, source, target);
          expect(checkRelationAllowed(relation, source, target).allowed, key).toBe(EXPECTED_KEYS.has(key));
        }
      }
    }
  });
});
