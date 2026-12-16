import { expect, it } from "vitest";
import { admit } from "../../src/refstd/gate.js";
import { claimNode, clearance, digest, fixture, hash, identity, kinds, list, nodes, receipt, registry, scopedPins, source } from "./gate-fixture.js";

it.each(kinds)("refuses a missing %s receipt", (kind) => {
  const input = fixture();
  const receipts = { ...input.receipts };
  delete receipts[kind];
  expect(admit({ ...input, receipts })).toMatchObject({ ok: false, code: "refstd-gate-receipt-missing", kind });
});
it("refuses a clearance signed without an opinion digest", () => {
  const input = fixture({ root: registry, clearances: [clearance(registry, false)] });
  expect(admit(input)).toMatchObject({ ok: false, code: "refstd-closure-refused", node: registry.id });
});
it("refuses an uncleared code list even with a cleared registry and claim", () => {
  const input = fixture({ clearances: [clearance(registry), clearance(claimNode)] });
  expect(admit(input)).toMatchObject({ ok: false, code: "refstd-closure-refused", node: list.id });
});
it("refuses a signed receipt for a former source-manifest digest", () => {
  const input = fixture();
  const stale = receipt("L1", { artefact: claimNode.contentDigest, "sources-ledger": digest([source]), "source-manifest": hash("former") }, input.annexes.L1);
  expect(admit({ ...input, receipts: { ...input.receipts, L1: stale } })).toMatchObject({ ok: false, code: "refstd-receipt-input-mismatch", kind: "L1" });
});
it("refuses an external standard id embedded in engine sources", () => {
  const engineSources = [{ path: "engine.ts", text: `const standard = "${identity.standard}";` }];
  expect(admit({ ...fixture(), engineSources })).toMatchObject({ ok: false, code: "refstd-gate-external-id", node: "engine.ts" });
});
it("refuses a registry record with process permission alone", () => {
  const input = fixture({ root: registry, clearances: [] });
  expect(admit({ ...input, nodes: nodes.map((node) => node.kind === "source" ? { ...node, publish: "no" } : node) }))
    .toMatchObject({ ok: false, code: "refstd-closure-refused", node: registry.id });
});

it("admits a complete signed claim and its cleared registry", () => {
  expect(admit(fixture())).toMatchObject({ ok: true, root: claimNode.id });
  expect(admit(fixture({ root: registry }))).toMatchObject({ ok: true, root: registry.id });
});
it("refuses a claim that leaves a pinned code list outside its closure", () => {
  const input = fixture();
  const reduced = { ...claimNode, deps: [registry.id] };
  expect(admit({ ...input, nodes: [reduced, list, registry, source] }))
    .toMatchObject({ ok: false, code: "refstd-gate-claim-mismatch" });
});
it("refuses a signed negative verdict", () => {
  const input = fixture();
  const negative = receipt("G1", scopedPins, input.annexes.G1, "fail");
  expect(admit({ ...input, receipts: { ...input.receipts, G1: negative } }))
    .toMatchObject({ ok: false, code: "refstd-gate-receipt-refused", kind: "G1" });
});
it("returns a closed result on hostile input", () => {
  expect(admit(new Proxy(fixture(), {}))).toMatchObject({ ok: false, code: "refstd-gate-invalid" });
});
it("holds catalogue admission pending G0 licence closure", () => {
  expect(admit({ ...fixture(), destination: "catalogue" })).toMatchObject({ ok: false, code: "refstd-gate-catalogue-pending" });
});
