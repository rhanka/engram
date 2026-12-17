// L6 — the D3 join and the D5 verdict vocabulary: one case per status, per B4 case, and the sort order.
import { expect, it } from "vitest";
import { occurrenceKey } from "../../src/diagram-pivot/keys.js";
import type { PivotElement, PivotRelation } from "../../src/diagram-pivot/contract-fields.js";
import type { PivotMetadataEntry } from "../../src/diagram-pivot/metadata-fields.js";
import type { SparxCarrierEnvelope, SparxRecordKind } from "../../src/diagram-pivot/sparx-carrier.js";
import { sealSparxCarrier } from "../../src/diagram-pivot/sparx-carrier-seal.js";
import type { SparxCarrierTags } from "../../src/diagram-pivot/sparx-carrier-tags.js";
import { planXmiCarrier } from "../../src/diagram-pivot/sparx-carrier-xmi.js";
import { verifySparxProjection } from "../../src/diagram-pivot/sparx-carrier-verify.js";

const el = (entity: string, name: string): PivotElement => ({ entity, profile: "archimate@2", type: "application-component", name, attributes: {}, parts: [] });
const cx = (relation: string, source: string, target: string): PivotRelation => ({
  relation, profile: "archimate@2", type: "flow", name: "flows", attributes: {},
  ends: [{ role: "source", entity: source }, { role: "target", entity: target }],
});
const meta = (kind: SparxRecordKind, ref: string, fields: object): PivotMetadataEntry =>
  ({ subject: `${kind === "element" ? "entity" : "relation"}/${ref}`, kind: kind === "element" ? "entity" : "relation", fields, provenance: {} }) as PivotMetadataEntry;
const tagged = (id: string, hash: string): SparxCarrierTags => ({ ids: [{ name: "engram_id", value: id }], hashes: [{ name: "engram_hash", value: hash }] });

interface Fixture { readonly carrier: SparxCarrierEnvelope; readonly tags: ReadonlyMap<string, SparxCarrierTags> }

/** The seal side of one model: the L4 writer's own opt-in plan — D3 keys, D4-normalised hashes, envelope, tags. */
function sealed(elements: readonly PivotElement[], relations: readonly PivotRelation[], metadata: readonly PivotMetadataEntry[] = []): Fixture {
  const planned = planXmiCarrier({ elements, relations, metadata });
  if (planned.status !== "ok") throw new Error(JSON.stringify(planned.diagnostics));
  const { envelope, tagsByRef } = planned.plan;
  return { carrier: envelope, tags: new Map([...tagsByRef].map(([ref, row]) => [ref, tagged(row.engram_id, row.engram_hash)] as const)) };
}

const ELEMENTS = [el("el-1", "Alpha"), el("el-2", "Beta")], RELATIONS = [cx("cx-1", "el-1", "el-2")];
const BASE = sealed(ELEMENTS, RELATIONS);
const base = (patch: Partial<Parameters<typeof verifySparxProjection>[0]>) =>
  verifySparxProjection({ carrier: BASE.carrier, tags: BASE.tags, elements: ELEMENTS, relations: RELATIONS, ...patch });
const NOT_COVERED = "notCovered metadata.provenance, metadata.promotedKeys, metadata.descriptionSync, geometry, placements, view.membership";

it("reads an untouched projection as every record present, exit 0", () => {
  const report = base({});
  expect(report.status).toBe("ok");
  expect(report.counts).toEqual({ present: 3, missing: 0, extra: 0, "hash-mismatch": 0 });
  expect(report.exitCode).toBe(0);
  expect(report.text).toContain(`present=3 missing=0 extra=0 hash-mismatch=0\ncarrier ${BASE.carrier.envelopeDigest}\n${NOT_COVERED}`);
  expect(report.text.split("\n")[0]).toMatch(/^present (?:element|connector) k1[a-z2-7]{26} \S/);
});

it("reports a carrier row no observed record claims as missing, exit 1", () => {
  const report = base({ elements: [ELEMENTS[0]!], relations: [] });
  expect(report.counts).toEqual({ present: 1, missing: 2, extra: 0, "hash-mismatch": 0 });
  expect(report.lines.filter((line) => line.status === "missing").map((line) => line.name)).toEqual(["Beta", "flows"]);
  expect(report.exitCode).toBe(1);
});

it("reports an untagged record as extra under its positional key", () => {
  const report = base({ elements: [...ELEMENTS, el("model/packagedElement/9", "Gamma")] });
  expect(report.counts).toEqual({ present: 3, missing: 0, extra: 1, "hash-mismatch": 0 });
  expect(report.lines.filter((line) => line.status === "extra").map((line) => line.engram_id)).toEqual(["model/packagedElement/9"]);
});

it("reports a renamed record as hash-mismatch, never present", () => {
  const report = base({ elements: [ELEMENTS[0]!, { ...ELEMENTS[1]!, name: "Beta renamed" }] });
  expect(report.counts).toEqual({ present: 2, missing: 0, extra: 0, "hash-mismatch": 1 });
  expect(report.lines.find((line) => line.status === "hash-mismatch")?.name).toBe("Beta renamed");
});

it("reports a tag agreeing with the record but not with the carrier row as hash-mismatch", () => {
  const record = el("el-1", "Alpha"), truth = sealed([record], []).tags.get("el-1")!;
  const wrong = sealSparxCarrier({ semanticSubgraph: { entities: [{ id: "el-1", name: "Alpha" }], relations: [] }, rows: [{ recordRef: "el-1", kind: "element", engram_hash: "a".repeat(64) }] });
  if (wrong.status !== "ok") throw new Error(JSON.stringify(wrong.diagnostics));
  const report = verifySparxProjection({ carrier: wrong.envelope, tags: new Map([["el-1", truth]]), elements: [record], relations: [] });
  expect(report.counts).toEqual({ present: 0, missing: 0, extra: 0, "hash-mismatch": 1 });
});

it("prints carrier-missing before every row when no carrier is embedded", () => {
  const report = base({ carrier: undefined });
  expect([report.status, report.lines.length, report.exitCode]).toEqual(["carrier-missing", 0, 2]);
  expect(report.text.split("\n")[0]).toBe("carrier-missing");
  expect(report.text).toContain(NOT_COVERED);
});

it("reports a tampered envelope as carrier-unverified, with no row verdicts", () => {
  const rows = BASE.carrier.rows.map((row, index) => (index === 0 ? { ...row, engram_hash: "0".repeat(64) } : row));
  const report = base({ carrier: { ...BASE.carrier, rows } });
  expect([report.status, report.lines.length, report.exitCode]).toEqual(["carrier-unverified", 0, 2]);
  expect(report.text.split("\n")[0]).toBe("carrier-unverified");
  expect(report.text).toContain(NOT_COVERED);
});

it("reports two records sharing one engram_id as two hash-mismatches, the row not missing", () => {
  const twin = el("model/packagedElement/7", "Alpha copy");
  const report = base({ tags: new Map([...BASE.tags, [twin.entity, BASE.tags.get("el-1")!]]), elements: [ELEMENTS[0]!, twin], relations: [] });
  expect(report.counts).toEqual({ present: 0, missing: 2, extra: 0, "hash-mismatch": 2 });
});

it("reports a malformed engram_id as one hash-mismatch under its positional key", () => {
  const report = base({
    tags: new Map([...BASE.tags, ["model/packagedElement/8", tagged("k1oops", "a".repeat(64))]]),
    elements: [...ELEMENTS, el("model/packagedElement/8", "Gamma")],
  });
  expect(report.counts).toEqual({ present: 3, missing: 0, extra: 0, "hash-mismatch": 1 });
  expect(report.lines.find((line) => line.status === "hash-mismatch")?.engram_id).toBe("model/packagedElement/8");
});

it("reports a well-formed id joining no tuple as hash-mismatch", () => {
  const stray = occurrenceKey({ viewId: "sparx-model/elsewhere", recordRef: "el-9", n: 0 });
  if (stray.status !== "ok") throw new Error("fixture key");
  const report = base({
    tags: new Map([...BASE.tags, ["model/packagedElement/8", tagged(stray.key, "a".repeat(64))]]),
    elements: [...ELEMENTS, el("model/packagedElement/8", "Gamma")],
  });
  expect([report.counts["hash-mismatch"], report.lines.find((line) => line.status === "hash-mismatch")?.engram_id]).toEqual([1, stray.key]);
});

it("reports a kind clash against the joined semantic entry as hash-mismatch", () => {
  const report = base({ tags: new Map([...BASE.tags, ["el-1", BASE.tags.get("cx-1")!]]), relations: [] });
  expect(report.counts).toEqual({ present: 1, missing: 1, extra: 0, "hash-mismatch": 1 });
});

it("reports a hash-only record as one hash-mismatch, its row missing, never extra", () => {
  const pair = sealed(ELEMENTS, []), only: SparxCarrierTags = { ids: [], hashes: pair.tags.get("el-2")!.hashes };
  const report = verifySparxProjection({ carrier: pair.carrier, tags: new Map([...pair.tags, ["el-2", only]]), elements: ELEMENTS, relations: [] });
  expect(report.counts).toEqual({ present: 1, missing: 1, extra: 0, "hash-mismatch": 1 });
  expect(report.lines.find((line) => line.status === "hash-mismatch")?.engram_id).toBe("el-2");
});

it("reports two conflicting engram_id values under the positional key, consuming no row", () => {
  const pair = sealed(ELEMENTS, []);
  const both: SparxCarrierTags = { ids: [pair.tags.get("el-1")!.ids[0]!, pair.tags.get("el-2")!.ids[0]!], hashes: pair.tags.get("el-2")!.hashes };
  const report = verifySparxProjection({ carrier: pair.carrier, tags: new Map([...pair.tags, ["el-2", both]]), elements: ELEMENTS, relations: [] });
  expect(report.counts).toEqual({ present: 1, missing: 1, extra: 0, "hash-mismatch": 1 });
  expect(report.lines.find((line) => line.status === "hash-mismatch")?.engram_id).toBe("el-2");
});

it("sorts keyed lines by engram_id, then the positional block by key", () => {
  const three = [el("el-1", "Alpha"), el("el-2", "Beta"), el("el-3", "Gamma")], model = sealed(three, []);
  const keys = three.map((one) => model.tags.get(one.entity)!.ids[0]!.value);
  const report = verifySparxProjection({
    carrier: model.carrier, tags: model.tags, relations: [],
    elements: [three[2]!, el("model/packagedElement/9", "Nine"), three[0]!, el("model/packagedElement/10", "Ten"), three[1]!],
  });
  expect(report.counts).toEqual({ present: 3, missing: 0, extra: 2, "hash-mismatch": 0 });
  expect(report.lines.map((line) => line.engram_id)).toEqual([...[...keys].sort(), "model/packagedElement/10", "model/packagedElement/9"]);
});

it("hashes the metadata facet and drops the writer-forced stereotype when told to", () => {
  const forced = "ArchiMate_ApplicationComponent", model = sealed([ELEMENTS[0]!], [], [meta("element", "el-1", { alias: "A1", stereotype: forced })]);
  const verify = (fields: object, told = true) => verifySparxProjection({
    carrier: model.carrier, tags: model.tags, elements: [ELEMENTS[0]!], relations: [],
    metadata: [meta("element", "el-1", fields)], ...(told ? { forcedStereotypeFor: () => forced } : {}),
  });
  expect([
    verify({ alias: "A1", stereotype: forced }).counts.present,
    verify({ alias: "A1", stereotype: forced }, false).counts["hash-mismatch"],
    verify({ alias: "A2", stereotype: forced }).counts["hash-mismatch"],
  ]).toEqual([1, 1, 1]);
});

it("seals a facet holding only the writer-forced stereotype as no metadata at all", () => {
  const forced = "ArchiMate_ApplicationComponent", model = sealed([ELEMENTS[0]!], [], [meta("element", "el-1", { stereotype: forced })]);
  const observed = (stereotype: string) => verifySparxProjection({
    carrier: model.carrier, tags: model.tags, elements: [ELEMENTS[0]!], relations: [],
    metadata: [meta("element", "el-1", { stereotype })], forcedStereotypeFor: () => forced,
  });
  expect([observed(forced).status, observed(forced).counts.present, observed("Custom").counts["hash-mismatch"]]).toEqual(["ok", 1, 1]);
});
