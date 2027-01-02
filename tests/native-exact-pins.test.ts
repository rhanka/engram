import { ARCHI_0_2_0 } from "../src/ontology-guardian/archi-profile.js";
import { ARCHI_0_3_0 } from "../src/ontology-guardian/archi2-profile.js";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";
import { GENERIC_V1_DECLARATION } from "../src/ontology-guardian/diagram-skeletons.js";
import { ARCHIMATE_0_3_0, GENERIC_0_3_0, UML_0_3_0 } from "../src/ontology-guardian/diagram-profiles.js";
import { ARCHIMATE_ENTRY_0_3_0 } from "../src/ontology-guardian/diagram-registry.js";
import { BPMN_BUNDLE_0_3_0 } from "../src/bpmn-profile/bundle.js";
import { contentDiagramPreimage, type DiagramProfileProjection } from "../src/ontology-guardian/digests.js";
import { policyRefuses } from "../src/sheet-ontology/diagram-import-values.js";
import { NATIVE_EXACT_PINS } from "../src/sheet-ontology/metamodel-pins.js";
import { assertUniqueVersionCoordinates } from "../src/sheet-ontology/exact-version-ledger.js";
import { resolveNativeExactPin, resolveNativeExactPin0xy, type NativePinClaim } from "../src/sheet-ontology/native-exact-pins.js";
import { NODE_SHEET_CRYPTO_PORT as SYNC } from "../src/sheet-ontology/node-crypto.js";

// SHA-256 of the pre-fix historical content projection and declaration, respectively.
const HISTORICAL = [
  ["generic", "2.0.0", "engram:generic@2", "0.2.0", "draft", "cb103606707577720eba48570c0e49aadd209d8e51a9a0bc2c725b7434f79283", "ee3de219d6d3ec29c3afcdbd9913d110df25e85409173c9b91894d8dc7920ec1"],
  ["archimate", "2.0.0", "engram:archimate@2", "0.2.0", "draft", "1ffa38c1169b43d932b7c6d69cea24b52dd753f0f4e14eb43f6e83746cce1189", "b7dd36d534e1aceb42d2aff433a1988f462a9eeaefe58bc541a3d6936a95b267"],
  ["uml", "2.0.0", "engram:uml@2", "0.2.0", "draft", "d7da59f277c0f4216a32c201dacdb837270e687ef5d8b1838f00f083e14f9e96", "ab6cf4de23ad003f376239a23a0bae3adec929b7866edb1e0adeaa4156cdba41"],
  ["archi", "1.0.0", "engram:archi@1", "0.1.0", "draft", "81ed1a11925f9bb1d644a839cad788555ffeea876c8c09d2d0a34d6981e8b344", "950722c1ad9622eb9218c8e34581f16cf89511d0b7176f9ae51d9218ad0f0dc5"],
  ["bpmn", "2.0.0", "engram:bpmn@2", "0.2.0", "draft", "c03a1571360e3bc5502b3569a644412fbb6469e92eaa70ccad50b29873a22547", "9401e96fc5fb7d59efa3b85c8934e89cc9ee246c91bad68361025e1aa973d694"],
  ["generic", "1.0.0", "engram:generic@1", "0.1.0", "superseded", "6166cca09085eb244751d4c3b0edf82de000d3ca445af134409836970a2f1dbe", "32794a0746631447a04023ab3545ef5049a669005d85e6a89836535852eab38c"],
  ["archimate", "1.0.0", "engram:archimate@1", "0.1.0", "superseded", "96791bf1886f4a57d3cb96c82573a2bed9da621ddc9262c81d6167b90c3b3b22", "3c4f786dea58acd051a4a31a8d6a88c0323e523db5de87a09ae60f71f0ea9c6a"],
  ["uml", "1.0.0", "engram:uml@1", "0.1.0", "superseded", "184d0b7f7364293a2f835e80c31320300ba0f4f9ebcea35f7e0dc8fc093ea0d9", "d247c01d02c1839d802795df7b71481af30193629bf9eb7aad110be8f1dd4301"],
] as const;

const generic = { metamodel: "generic", ref: "1.0.0" };
const [, , , , , contentDigest, artifactDigest] = HISTORICAL[5];
const declaration = canonicalBytes(GENERIC_V1_DECLARATION);
const content = canonicalBytes(contentDiagramPreimage({
  ...GENERIC_V1_DECLARATION,
  profile: "generic@1",
} as DiagramProfileProjection));
const mismatch = { ok: false, code: "digest-mismatch" };

describe("native exact pins", () => {
  it("resolves all eight shipped identities and preserves their historical digests", () => {
    expect(NATIVE_EXACT_PINS.map((pin) => [
      pin.metamodel, pin.ref, pin.qualifiedRef, pin.coordinate, pin.lifecycle, pin.contentDigest, pin.artifactDigest,
    ])).toEqual(HISTORICAL);
    const crypto = { sha256Hex: vi.fn(SYNC.sha256Hex) };
    expect(Object.isFrozen(NATIVE_EXACT_PINS)).toBe(true);
    for (const pin of NATIVE_EXACT_PINS) {
      const result = resolveNativeExactPin({ metamodel: pin.metamodel, ref: pin.ref }, crypto);
      expect(result).toEqual({ ok: true, kind: "registry", pin });
      expect([Object.isFrozen(result), Object.isFrozen(pin)]).toEqual([true, true]);
      expect(pin.namespace).toBe("engram");
      expect(pin.policy).toBe(pin.lifecycle === "superseded" ? "refuse-non-native" : "refuse-modified");
      expect(policyRefuses("custom-unlinked", pin.policy)).toBe(pin.lifecycle === "superseded");
      expect(policyRefuses("modified", pin.policy)).toBe(true);
    }
    expect(crypto.sha256Hex).not.toHaveBeenCalled();
  });

  it.each([
    ["bpmn", "2.0.1", "patch-mismatch"],
    ["generic", "2.0.1", "patch-mismatch"],
    ["archi", "1.0.1", "patch-mismatch"],
    ["generic", "2", "unknown-native-pin"],
    ["generic", "2.1.0", "unknown-native-pin"],
    ["generic", "2.0.0-rc.1", "unknown-native-pin"],
    ["openerp", "2.0.0", "unknown-native-pin"],
    ["generic", "", "unknown-native-pin"],
  ])("refuses %s at inexact ref %s", (metamodel, ref, code) => {
    expect(resolveNativeExactPin({ metamodel, ref }, SYNC)).toEqual({ ok: false, code });
  });

  it("refuses malformed claims and foreign namespaces", () => {
    for (const claim of [null, { metamodel: "generic" }]) {
      expect(resolveNativeExactPin(claim as NativePinClaim, SYNC)).toEqual({ ok: false, code: "unknown-native-pin" });
    }
    for (const namespace of ["diagram", ""]) {
      expect(resolveNativeExactPin({ ...generic, namespace }, SYNC)).toEqual({ ok: false, code: "namespace-mismatch" });
    }
    expect(resolveNativeExactPin({ ...generic, namespace: "engram" }, SYNC)).toMatchObject({ ok: true, kind: "registry" });
  });

  it("refuses supplied content when either preimage is missing, even with pinned declarations", () => {
    expect(resolveNativeExactPin({ ...generic, contentDigest }, SYNC)).toEqual(mismatch);
    expect(resolveNativeExactPin({ ...generic, artifactDigest }, SYNC)).toEqual(mismatch);
    for (const bytes of [{}, { content }, { declaration }]) {
      expect(resolveNativeExactPin({ ...generic, contentDigest, artifactDigest }, SYNC, bytes)).toEqual(mismatch);
      expect(resolveNativeExactPin(generic, SYNC, bytes)).toEqual(mismatch);
    }
  });

  it("admits when both computed digests match their pins", () => {
    expect(resolveNativeExactPin(generic, SYNC, { content, declaration })).toMatchObject({ ok: true, kind: "verified" });
    expect(resolveNativeExactPin({ ...generic, contentDigest, artifactDigest }, SYNC, { content, declaration }))
      .toMatchObject({ ok: true, kind: "verified" });
  });

  it.each([
    ["content", "contentDigest"],
    ["declaration", "artifactDigest"],
  ] as const)("verifies the %s bytes and digest independently", (channel, digestField) => {
    const bytes = { content, declaration };
    const tampered = { ...bytes, [channel]: bytes[channel] + "\n" };
    const declared = { ...generic, contentDigest, artifactDigest };
    expect(resolveNativeExactPin(declared, SYNC, tampered)).toEqual(mismatch);
    expect(resolveNativeExactPin({ ...declared, [digestField]: SYNC.sha256Hex(tampered[channel]) }, SYNC, bytes))
      .toEqual(mismatch);
    expect(resolveNativeExactPin({ ...declared, [digestField]: SYNC.sha256Hex(tampered[channel]) }, SYNC, tampered))
      .toEqual(mismatch);
  });

  it("verifies synchronously and refuses if the hash port throws", () => {
    for (const stem of ["native-exact-pins", "metamodel-pins"]) {
      const source = readFileSync(new URL(`../src/sheet-ontology/${stem}.ts`, import.meta.url), "utf8");
      expect(source).not.toMatch(/\b(async|await|Promise)\b/);
    }
    const crypto = { sha256Hex: vi.fn(SYNC.sha256Hex) };
    const verified = resolveNativeExactPin(generic, crypto, { content, declaration });
    expect([Object.isFrozen(verified), "then" in verified]).toEqual([true, false]);
    expect(crypto.sha256Hex.mock.calls.map(([bytes]) => bytes)).toEqual([content, declaration]);
    const throwing = { sha256Hex: () => { throw new Error("no hash port"); } };
    expect(resolveNativeExactPin(generic, throwing, { content, declaration })).toEqual(mismatch);
  });
});

it.each([
  ["generic", GENERIC_0_3_0, "dcc8541be424f3286f0be3294fc20dedffcf6c8decefa4492a676f5cd63207f4", "6e8831e259c15875a70519af6c0051f1d85e8f6b220b27477b0172493ad9863c"],
  ["archimate", ARCHIMATE_0_3_0, "a8464c59558f7003042cdc7b8be83d938c0b35f5ef2df82d177fefad86b8a6bc", "80a5617c0fdc73f18b924f5bd4a26a2e155c30484bdc5494a0fd9bc9f0a4ea9f"],
  ["uml", UML_0_3_0, "d1f57a9d01605497bb65b073d491b4521d862d785a2ec018abaeeeebad1f5bf4", "b0fdc5d7ceb5867acc8c057a18d7ecd70d2a3ab42a158265481f60ec8520ebb2"],
  ["bpmn", BPMN_BUNDLE_0_3_0.profile, "8d69535e7898089d72f32fedf00fdbec94cddc300a088c66240fa6cbfc0c09fc", "f0e3eb0e98d6b3c24d3a7a532b53d2c659efdb8b83cfb0a2e3cb58123782ec25"],
] as const)("verifies the explicit %s@0.3.0 declaration", (metamodel, profile, contentDigest, artifactDigest) => {
  const profileId = `${metamodel}@0.3.0`;
  const identity = { metamodel, namespace: "engram", ref: "0.3.0" };
  const claim = { ...identity, contentDigest, artifactDigest };
  const bytes = {
    content: canonicalBytes(contentDiagramPreimage({ ...profile.declaration, profile: profileId } as DiagramProfileProjection)),
    declaration: canonicalBytes(profile.declaration),
  };
  expect(profile.declaration).toMatchObject({ id: profileId, version: "0.3.0", completeness: "complete" });
  expect(profile).toMatchObject({ contentDigest, artifactDigest });
  expect(resolveNativeExactPin0xy(claim, SYNC, bytes)).toMatchObject({
    ok: true, kind: "verified", pin: { profileId, ref: "0.3.0", contentDigest, artifactDigest },
  });
  expect(resolveNativeExactPin0xy(identity, SYNC)).toMatchObject({
    ok: true, kind: "registry", pin: { profileId, contentDigest, artifactDigest },
  });
  expect(resolveNativeExactPin0xy(claim, SYNC)).toEqual(mismatch);
  expect(resolveNativeExactPin0xy({ ...claim, contentDigest: "0".repeat(64) }, SYNC, bytes)).toEqual(mismatch);
  expect(resolveNativeExactPin0xy({ ...claim, artifactDigest: "0".repeat(64) }, SYNC, bytes)).toEqual(mismatch);
  const forged = bytes.content + " ";
  expect(resolveNativeExactPin0xy({ ...claim, contentDigest: SYNC.sha256Hex(forged) }, SYNC, { ...bytes, content: forged })).toEqual(mismatch);
  expect(resolveNativeExactPin0xy(claim, SYNC, { ...bytes, declaration: bytes.declaration + " " })).toEqual(mismatch);
  expect(resolveNativeExactPin0xy(claim, SYNC, { ...bytes, content: bytes.content + " " })).toEqual(mismatch);
  for (const namespace of ["ds", undefined, 23]) {
    expect(resolveNativeExactPin0xy({ ...claim, namespace: namespace as string }, SYNC, bytes)).toEqual({ ok: false, code: "namespace-mismatch" });
  }
  expect(resolveNativeExactPin0xy({ ...claim, ref: "0.3.1" }, SYNC, bytes)).toEqual({ ok: false, code: "patch-mismatch" });
  for (const ref of ["0.2.0", "2.0.0", "0.3.0\n", "0.03.0", { major: 0, minor: 3 }]) {
    expect(resolveNativeExactPin0xy({ ...claim, ref: ref as string }, SYNC, bytes)).toEqual({ ok: false, code: "unknown-native-pin" });
  }
  expect(resolveNativeExactPin(claim, SYNC, bytes)).toEqual({ ok: false, code: "unknown-native-pin" });
});

it("preserves the external ArchiMate edition in both matrix constraints", () => {
  expect(ARCHIMATE_0_3_0.declaration.constraints).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: "relationship-matrix", matrixId: "archimate-3.2" }),
    expect.objectContaining({ kind: "incident-type-uniformity", matrixId: "archimate-3.2" }),
  ]));
  expect(ARCHIMATE_ENTRY_0_3_0.record.digests.pinsDigest).toBe("bb7ae01a31a58c9ce33ac5b9d7a2f071441f9becd4faca814b9e82350708b235");
});

it("refuses to bind different bytes to a reserved coordinate", () => {
  const reserved = { owner: "engram", family: "generic", namespace: "engram", version: "0.2.0", artifactDigest };
  const replacement = { ...reserved, artifactDigest: GENERIC_0_3_0.artifactDigest };
  expect(() => assertUniqueVersionCoordinates([reserved, replacement])).toThrow(/Different digests/);
  expect(() => assertUniqueVersionCoordinates([reserved, { ...reserved, contentDigest: "0".repeat(64) }])).toThrow(/Different digests/);
  expect(() => assertUniqueVersionCoordinates([reserved, { ...reserved, schemaDigest: "0".repeat(64) }])).toThrow(/Different digests/);
  expect(() => assertUniqueVersionCoordinates([reserved, reserved])).toThrow(/Duplicate version coordinate/);
  expect(() => assertUniqueVersionCoordinates([reserved, { ...replacement, family: "uml" }])).not.toThrow();
  expect(() => assertUniqueVersionCoordinates([{ ...reserved, version: "1.0.0" }])).toThrow(/Invalid version coordinate/);
});

it.each([
  ["0.2.0", ARCHI_0_2_0, "cc9a011c5a3f9186137ee7c838f2592b9131e8c98aef86fdbe4a0cc1f4104587", "2d8ccba9402d5656a581abd9179b023a9a6b2dad393230ed01573e0ddd84a35a"],
  ["0.3.0", ARCHI_0_3_0, "23d5cef90d2ba94067f0a0a31b14284f3b6dc24fa8d5c62025270b0e358e177c", "781e8575455347509898333ac920f626e8d292e74e523b12d1c2d6948a554021"],
] as const)("checks both exact preimages for archi@%s", (ref, profile, contentDigest, artifactDigest) => {
  const claim = { namespace: "engram", metamodel: "archi", ref, contentDigest, artifactDigest };
  const d = profile.declaration;
  const projection = (doc: typeof d) => canonicalBytes(contentDiagramPreimage({ ...doc, profile: doc.id }));
  const bytes = { content: projection(d), declaration: canonicalBytes(d) };
  expect(d).toMatchObject({ id: "archi@" + ref, version: ref, completeness: "complete" });
  expect(profile).toMatchObject({ contentDigest, artifactDigest });
  expect(resolveNativeExactPin0xy(claim, SYNC, bytes)).toMatchObject({ ok: true, kind: "verified", pin: { contentDigest, artifactDigest } });
  for (const ref of ["0.1.0", "1.0.0", "2", "2.0.0"]) {
    expect(resolveNativeExactPin0xy({ ...claim, ref }, SYNC, bytes)).toEqual({ ok: false, code: "unknown-native-pin" });
  }
  expect(resolveNativeExactPin0xy(claim, SYNC, { ...bytes, declaration: canonicalBytes({ ...d, version: "0.9.0" }) })).toEqual(mismatch);
  expect(resolveNativeExactPin0xy(claim, SYNC, { ...bytes, content: projection({ ...d, id: "archi@0.9.0" }) })).toEqual(mismatch);
  expect(d.constraints).toContainEqual(expect.objectContaining({ kind: "relationship-matrix", matrixId: "archi-" + ref }));
  const constraints = d.constraints.map(c => c.kind === "relationship-matrix" ? { ...c, matrixId: "archi-0.9.0" } : c);
  expect(resolveNativeExactPin0xy(claim, SYNC, { ...bytes, content: projection({ ...d, constraints }) })).toEqual(mismatch);
  for (const kind of d.entityTypes) expect(kind.attributes).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: "lifecycle", required: true }),
    expect.objectContaining({ name: "evidence", required: true }),
  ]));
  if (ref === "0.2.0") expect(d.entityTypes).toHaveLength(11);
});
