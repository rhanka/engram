import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";
import { GENERIC_V1_DECLARATION } from "../src/ontology-guardian/diagram-skeletons.js";
import { policyRefuses } from "../src/sheet-ontology/diagram-import-values.js";
import { NATIVE_DIAGRAM_PROFILE_PINS, NATIVE_EXACT_PINS, type NativeExactPin } from "../src/sheet-ontology/metamodel-pins.js";
import { resolveNativeExactPin, type NativePinClaim } from "../src/sheet-ontology/native-exact-pins.js";
import { NODE_SHEET_CRYPTO_PORT } from "../src/sheet-ontology/node-crypto.js";

// P4 RED (§1, §6 P4): the exact native pin lookup. The eight baseline native tuples — the BPMN draft
// included — are verified from a claim ALONE, with no metamodel tab; a PATCH, digest or namespace
// mismatch refuses with its own closed code and never yields a sibling tuple of the same major; and the
// host hash port stays synchronous (H2), so nothing on the path may hold an async construct.

const SYNC = NODE_SHEET_CRYPTO_PORT, HEX64 = /^[0-9a-f]{64}$/, ZEROS = "0".repeat(64);
const claim = (metamodel: string, ref: string): NativePinClaim => ({ metamodel, ref });
const pinOf = (metamodel: string, ref: string): NativeExactPin => NATIVE_EXACT_PINS.find((p) => p.metamodel === metamodel && p.ref === ref)!;
const outcome = (c: NativePinClaim, bytes = {}, crypto = SYNC): string => { const r = resolveNativeExactPin(c, crypto, bytes); return r.ok ? `admitted ${r.pin.ref}@${r.pin.coordinate}` : r.code; };
const source = (stem: string): string => readFileSync(new URL(`../src/sheet-ontology/${stem}.ts`, import.meta.url), "utf8");

describe("native-exact-pins (P4)", () => {
  it("verifies the eight exact baseline tuples, BPMN draft included, with no metamodel tab", () => {
    expect(NATIVE_EXACT_PINS.map((p) => `${p.metamodel} ${p.ref} ${p.qualifiedRef} ${p.coordinate} ${p.lifecycle}`).join(" | ")).toBe(
      "generic 2.0.0 engram:generic@2 0.2.0 draft | archimate 2.0.0 engram:archimate@2 0.2.0 draft | uml 2.0.0 engram:uml@2 0.2.0 draft"
      + " | archi 1.0.0 engram:archi@1 0.1.0 draft | bpmn 2.0.0 engram:bpmn@2 0.2.0 draft | generic 1.0.0 engram:generic@1 0.1.0 superseded"
      + " | archimate 1.0.0 engram:archimate@1 0.1.0 superseded | uml 1.0.0 engram:uml@1 0.1.0 superseded",
    );
    expect(NATIVE_EXACT_PINS.map((p) => [p.contentDigest, p.artifactDigest])).toEqual(NATIVE_DIAGRAM_PROFILE_PINS.map((p) => [p.contentDigest, p.artifactDigest]));
    expect(NATIVE_EXACT_PINS.map((p) => [p.namespace, p.policy, HEX64.test(p.contentDigest) && HEX64.test(p.artifactDigest), policyRefuses("custom-unlinked", p.policy), policyRefuses("modified", p.policy), Object.isFrozen(p)])).toEqual(
      NATIVE_DIAGRAM_PROFILE_PINS.map((p) => ["engram", p.lifecycle === "superseded" ? "refuse-non-native" : "refuse-modified", true, p.lifecycle === "superseded", true, true]),
    );
    expect([Object.isFrozen(NATIVE_EXACT_PINS), NATIVE_EXACT_PINS.map((p) => outcome(claim(p.metamodel, p.ref)))]).toEqual([true, NATIVE_EXACT_PINS.map((p) => `admitted ${p.ref}@${p.coordinate}`)]);
  });

  it("admits the BPMN draft exactly and refuses a PATCH mismatch without any same-major fallback", () => {
    expect([
      outcome(claim("bpmn", "2.0.0")), outcome(claim("bpmn", "2.0.1")), outcome(claim("generic", "2.0.1")), outcome(claim("archi", "1.0.1")),
      outcome(claim("generic", "2")), outcome(claim("generic", "2.1.0")), outcome(claim("generic", "2.0.0-rc.1")), outcome(claim("openerp", "2.0.0")),
      outcome(null as unknown as NativePinClaim), outcome({ metamodel: "generic" } as unknown as NativePinClaim), outcome(claim("generic", "")),
    ]).toEqual(["admitted 2.0.0@0.2.0", "patch-mismatch", "patch-mismatch", "patch-mismatch", "unknown-native-pin", "unknown-native-pin", "unknown-native-pin", "unknown-native-pin",
      "unknown-native-pin", "unknown-native-pin", "unknown-native-pin"]);
    expect(resolveNativeExactPin(claim("uml", "1.0.1"), SYNC)).toEqual({ ok: false, code: "patch-mismatch" });
    expect(resolveNativeExactPin(claim("bpmn", "2.0.0"), SYNC)).toMatchObject({ ok: true, pin: { ref: "2.0.0", lifecycle: "draft", coordinate: "0.2.0", policy: "refuse-modified" } });
  });

  it("refuses a foreign namespace, a declared digest or original bytes that disagree with the registered pin", () => {
    const generic = pinOf("generic", "2.0.0"), skeleton = pinOf("generic", "1.0.0"), declaration = canonicalBytes(GENERIC_V1_DECLARATION);
    expect([
      outcome({ ...claim("generic", "2.0.0"), namespace: "engram" }), outcome({ ...claim("generic", "2.0.0"), namespace: "diagram" }), outcome({ ...claim("generic", "2.0.0"), namespace: "" }),
      outcome({ ...claim("generic", "2.0.0"), contentDigest: generic.contentDigest }), outcome({ ...claim("generic", "2.0.0"), contentDigest: ZEROS }),
      outcome({ ...claim("generic", "2.0.0"), artifactDigest: generic.artifactDigest }), outcome({ ...claim("generic", "2.0.0"), artifactDigest: generic.contentDigest }),
    ]).toEqual(["admitted 2.0.0@0.2.0", "namespace-mismatch", "namespace-mismatch", "admitted 2.0.0@0.2.0", "digest-mismatch", "admitted 2.0.0@0.2.0", "digest-mismatch"]);
    const tampered = declaration.replace(/"id":"[^"]*"/, '"id":"generic@9"');
    expect([tampered !== declaration, skeleton.artifactDigest]).toEqual([true, SYNC.sha256Hex(declaration)]);
    expect([
      outcome(claim("generic", "1.0.0"), { declaration }), outcome(claim("generic", "1.0.0"), { declaration: tampered }),
      outcome({ ...claim("generic", "1.0.0"), contentDigest: skeleton.contentDigest }, { declaration }), outcome({ ...claim("generic", "1.0.0"), contentDigest: ZEROS }, { declaration }),
    ]).toEqual(["admitted 1.0.0@0.1.0", "digest-mismatch", "admitted 1.0.0@0.1.0", "digest-mismatch"]);
  });

  it("stays synchronous: no thenable, no async construct on the path, a throwing port refuses", () => {
    const asyncScan = ["native-exact-pins", "metamodel-pins"].map((stem) => /\b(async|await|Promise)\b/.test(source(stem)));
    const admitted = resolveNativeExactPin(claim("bpmn", "2.0.0"), SYNC);
    expect([typeof (admitted as { then?: unknown }).then, Object.isFrozen(admitted), asyncScan]).toEqual(["undefined", true, [false, false]]);
    const boom = { sha256Hex: vi.fn((): string => { throw new Error("no hash port"); }) };
    expect([outcome(claim("generic", "1.0.0"), { declaration: "x" }, boom), outcome(claim("bpmn", "2.0.0"), {}, boom), boom.sha256Hex.mock.calls.length]).toEqual(["digest-mismatch", "admitted 2.0.0@0.2.0", 1]);
  });
});
