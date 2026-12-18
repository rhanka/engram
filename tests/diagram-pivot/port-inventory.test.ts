import { describe, expect, it } from "vitest";
import { CODEC_DIAGNOSTIC_KINDS, CODEC_DIAGNOSTICS, codecKindOf } from "../../src/diagram-pivot/codecs.js";

// r3 §2 verbatim, then every code r4 §3, r5 §2.2/§2.6/§5.1/§5.2 and
// ERRATUM-r5.1 B3/M1 name, then `codec-duplicate` and `codec-plan-invalid`,
// then the three loss codes — each ratified `refused` by the conductor
// (RULINGS-conductor-pivot.md, E1 r1 and E2 port). This table is the inventory:
// `codes.ts` publishes it unchanged, and an addition needs a ruling, not a test
// edit.
const INVENTORY: ReadonlyArray<readonly [string, string]> = [
  ["codec-unknown", "refused"],
  ["codec-contract-unsupported", "refused"],
  ["codec-kind-mismatch", "refused"],
  ["codec-frame-unsupported", "refused"],
  ["codec-input-missing", "refused"],
  ["codec-input-invalid", "refused"],
  ["graph-codec-out-of-scope", "refused"],
  ["codec-strict", "refused"],
  ["codec-content-unfit", "refused"],
  ["codec-state-invalid", "refused"],
  ["codec-state-version", "refused"],
  ["codec-read-too-large", "refused"],
  ["codec-read-too-deep", "refused"],
  ["codec-read-too-many", "refused"],
  ["codec-read-ratio", "refused"],
  ["codec-read-forbidden", "refused"],
  ["codec-read-malformed", "refused"],
  ["codec-projection-incomplete", "refused"],
  ["codec-occurrence-repeated", "refused"],
  ["codec-occurrence-unresolved", "refused"],
  ["codec-key-collision", "refused"],
  ["codec-run-reused", "refused"],
  ["codec-result-foreign", "refused"],
  ["codec-duplicate", "refused"],
  ["codec-plan-invalid", "refused"],
  ["codec-loss-missing", "refused"],
  ["codec-loss-repeated", "refused"],
  ["codec-loss-stray", "refused"],
  ["codec-pivot-downgrade-loss", "refused"],
  ["codec-nesting-missing-relation", "refused"],
  ["codec-nesting-invalid-relation", "refused"],
  ["codec-nesting-ambiguous-relation", "refused"],
  ["codec-nesting-invalid-tree", "refused"],
  ["codec-metadata-unknown-field", "refused"],
  ["codec-metadata-invalid-value", "refused"],
  ["codec-metadata-tagged-unmapped", "refused"],
  ["codec-metadata-provenance-missing", "refused"],
  ["codec-metadata-subject-unresolved", "refused"],
  ["codec-metadata-subject-duplicate", "refused"],
  ["codec-metadata-kind-mismatch", "refused"],
  ["codec-metadata-oversize", "refused"],
  ["codec-metadata-downgrade-loss", "refused"],
  ["codec-metadata-binding-opaque", "refused"],
  ["codec-metadata-guid-leaked", "refused"],
  ["codec-carrier-missing", "unverified"],
  ["codec-carrier-mismatch", "unverified"],
  ["codec-binding-missing", "unverified"],
  ["codec-instance-indistinct", "unverified"],
  ["codec-binding-conflict", "unverified"],
  ["codec-metadata-conflict", "unverified"],
  ["codec-carrier-conflict", "changed"],
  ["codec-result-unknown-op", "blocked"],
  ["codec-adoption-ambiguous", "blocked"],
  ["codec-remote-drift", "blocked"],
  ["codec-result-conflict", "blocked"],
  ["codec-outcome-unresolved", "blocked"],
  ["codec-pull-loop", "blocked"],
  ["codec-change-contradiction", "blocked"],
];

describe("codec-port-contract: closed diagnostic inventory", () => {
  it("publishes exactly the ratified codes and kinds, in order", () => {
    expect(CODEC_DIAGNOSTICS.map((entry) => [entry.code, entry.kind])).toEqual(INVENTORY.map(([code, kind]) => [code, kind]));
    expect(CODEC_DIAGNOSTICS).toHaveLength(58);
  });

  it("holds the two codes E1 raises, each refused", () => {
    const published = new Map<string, string>(CODEC_DIAGNOSTICS.map((entry) => [entry.code, entry.kind]));
    for (const code of ["codec-duplicate", "codec-plan-invalid"] as const) {
      expect(published.get(code)).toBe("refused");
      expect(codecKindOf(code)).toBe("refused");
    }
  });

  it("holds the three loss codes E2 raises, each refused and distinct", () => {
    const published = new Map<string, string>(CODEC_DIAGNOSTICS.map((entry) => [entry.code, entry.kind]));
    for (const code of ["codec-loss-missing", "codec-loss-repeated", "codec-loss-stray"] as const) {
      expect(published.get(code)).toBe("refused");
      expect(codecKindOf(code)).toBe("refused");
    }
    // A loss keeps its own code: none of the three is the projection or the
    // content refusal the port borrowed before ratification.
    expect(published.get("codec-projection-incomplete")).toBe("refused");
    expect(published.get("codec-content-unfit")).toBe("refused");
  });

  it("freezes each entry and derives its kind from the entry itself", () => {
    expect(Object.isFrozen(CODEC_DIAGNOSTICS)).toBe(true);
    for (const entry of CODEC_DIAGNOSTICS) {
      expect(Object.isFrozen(entry)).toBe(true);
      expect(codecKindOf(entry.code)).toBe(entry.kind);
      expect(() => {
        (entry as unknown as { kind: string }).kind = "changed";
      }).toThrow(TypeError);
    }
  });

  it("names the four kinds once each, with no duplicate code", () => {
    expect([...CODEC_DIAGNOSTIC_KINDS]).toEqual(["refused", "unverified", "changed", "blocked"]);
    for (const kind of CODEC_DIAGNOSTIC_KINDS) {
      expect(CODEC_DIAGNOSTICS.some((entry) => entry.kind === kind)).toBe(true);
    }
    const codes = CODEC_DIAGNOSTICS.map((entry) => entry.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) expect(code).toMatch(/^(codec|graph-codec)-[a-z0-9-]+$/);
  });

  it("refuses an unlisted code by name instead of inventing a kind", () => {
    expect(() => codecKindOf("codec-invented" as never)).toThrow(/unlisted codec diagnostic code: codec-invented/);
  });
});
