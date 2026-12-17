// L6 fix r1 — the refused read as its own integrity outcome (D5), and the three legs the r1 review
// found unproven: the tag's own hash leg, the positional-key → recordRef rebuild, an unjoinable end.
import { expect, it } from "vitest";
import type { PivotElement, PivotRelation } from "../../src/diagram-pivot/contract-fields.js";
import type { SparxCarrierEnvelope } from "../../src/diagram-pivot/sparx-carrier.js";
import type { SparxCarrierTags } from "../../src/diagram-pivot/sparx-carrier-tags.js";
import { planXmiCarrier } from "../../src/diagram-pivot/sparx-carrier-xmi.js";
import { verifySparxProjection } from "../../src/diagram-pivot/sparx-carrier-verify.js";
import type { SparxVerifyInput } from "../../src/diagram-pivot/sparx-carrier-verify.js";

const el = (entity: string, name: string): PivotElement => ({ entity, profile: "archimate@2", type: "application-component", name, attributes: {}, parts: [] });
const cx = (relation: string, source: string, target: string): PivotRelation => ({
  relation, profile: "archimate@2", type: "flow", name: "flows", attributes: {},
  ends: [{ role: "source", entity: source }, { role: "target", entity: target }],
});
const tagged = (id: string, hash: string): SparxCarrierTags => ({ ids: [{ name: "engram_id", value: id }], hashes: [{ name: "engram_hash", value: hash }] });

interface Fixture { readonly carrier: SparxCarrierEnvelope; readonly tags: ReadonlyMap<string, SparxCarrierTags> }

/** The seal side is the L4 writer's own opt-in plan, so no fixture can seal a non-normal form. */
function sealed(elements: readonly PivotElement[], relations: readonly PivotRelation[]): Fixture {
  const planned = planXmiCarrier({ elements, relations });
  if (planned.status !== "ok") throw new Error(JSON.stringify(planned.diagnostics));
  const { envelope, tagsByRef } = planned.plan;
  return { carrier: envelope, tags: new Map([...tagsByRef].map(([ref, row]) => [ref, tagged(row.engram_id, row.engram_hash)] as const)) };
}

const ELEMENTS = [el("el-1", "Alpha"), el("el-2", "Beta")], RELATIONS = [cx("cx-1", "el-1", "el-2")];
const BASE = sealed(ELEMENTS, RELATIONS);
const NOT_COVERED = "notCovered metadata.provenance, metadata.promotedKeys, metadata.descriptionSync, geometry, placements, view.membership";
const project = (patch: Partial<SparxVerifyInput>) =>
  verifySparxProjection({ carrier: BASE.carrier, tags: BASE.tags, elements: ELEMENTS, relations: RELATIONS, ...patch });

it("reads an unreadable projection as refused, distinct from carrier-unverified", () => {
  const report = verifySparxProjection({ carrier: BASE.carrier, elements: "no", relations: [] } as unknown as SparxVerifyInput);
  expect([report.status, report.exitCode, report.lines.length]).toEqual(["refused", 2, 0]);
  expect(report.status).not.toBe("carrier-unverified");
  expect(report.text.split("\n")[0]).toBe("refused");
  expect(report.text).toContain(NOT_COVERED);
  expect(report.diagnostics.map((one) => [one.kind, one.code, one.path])).toEqual([["refused", "codec-input-invalid", "projection"]]);
  // the projection is read before the carrier, so an unreadable side is refused even with no carrier at all.
  expect(verifySparxProjection({ elements: null, relations: [] } as unknown as SparxVerifyInput).status).toBe("refused");
});

it("reads a throw inside the join as refused, never carrier-unverified", () => {
  const tags = { get(): SparxCarrierTags { throw new Error("unreadable carrier tags"); } } as unknown as ReadonlyMap<string, SparxCarrierTags>;
  const report = project({ tags });
  expect([report.status, report.exitCode, report.lines.length]).toEqual(["refused", 2, 0]);
  expect(report.text.split("\n")[0]).toBe("refused");
});

it("reads a record whose engram_hash tag alone disagrees as hash-mismatch", () => {
  const truth = BASE.tags.get("el-1")!, hash = truth.hashes[0]!.value;
  const altered: SparxCarrierTags = { ids: truth.ids, hashes: [{ name: "engram_hash", value: `${hash[0] === "a" ? "b" : "a"}${hash.slice(1)}` }] };
  const report = project({ tags: new Map<string, SparxCarrierTags>([...BASE.tags, ["el-1", altered]]) });
  expect(report.counts).toEqual({ present: 2, missing: 0, extra: 0, "hash-mismatch": 1 });
  expect(report.lines.find((line) => line.status === "hash-mismatch")?.engram_id).toBe(truth.ids[0]!.value);
  expect(report.exitCode).toBe(1);
});

it("joins observed positional keys that differ from the sealed recordRefs, all present", () => {
  const elements = [el("model/packagedElement/1", "Alpha"), el("model/packagedElement/2", "Beta")];
  const relations = [cx("model/relations/3", "model/packagedElement/1", "model/packagedElement/2")];
  const tags = new Map<string, SparxCarrierTags>([
    ["model/packagedElement/1", BASE.tags.get("el-1")!],
    ["model/packagedElement/2", BASE.tags.get("el-2")!],
    ["model/relations/3", BASE.tags.get("cx-1")!],
  ]);
  const report = verifySparxProjection({ carrier: BASE.carrier, tags, elements, relations });
  expect(report.counts).toEqual({ present: 3, missing: 0, extra: 0, "hash-mismatch": 0 });
  expect(report.exitCode).toBe(0);
  expect(report.lines.every((line) => /^k1/.test(line.engram_id))).toBe(true);
});

it("reads a validly tagged connector whose end element is untagged as hash-mismatch", () => {
  const untagged: SparxCarrierTags = { ids: [], hashes: [] };
  const report = project({ tags: new Map<string, SparxCarrierTags>([...BASE.tags, ["el-1", untagged]]) });
  // el-1 is extra (no tag), its own carrier row is missing, el-2 is present, and cx-1's source end
  // names an element no tag can join, so the connector is one hash-mismatch with its row consumed.
  expect(report.counts).toEqual({ present: 1, missing: 1, extra: 1, "hash-mismatch": 1 });
  expect(report.lines.filter((line) => line.kind === "connector").map((line) => line.status)).toEqual(["hash-mismatch"]);
  expect(report.exitCode).toBe(1);
});
