import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { originalEnvelope } from "../../src/diagram-pivot/pptx/baseline.js";
import { attach } from "../../src/diagram-pivot/pptx/carriers.js";
import type { SectionRecord } from "../../src/diagram-pivot/pptx/contracts.js";
import { sealCustomPart } from "../../src/diagram-pivot/pptx/custom-part.js";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
import { readXml } from "../../src/diagram-pivot/xml-read.js";
import { fixture, tagged } from "./pptx-sealing-fixtures.js";

const hash = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

it("recovers two original baselines, context, pins and both hashes independently of their P5 carriers", () => {
  const fixtures = [fixture("a"), fixture("b", 322)];
  const part = sealCustomPart(fixtures.map(f => tagged(f).record));
  assert(!("status" in part));
  const xml = readXml(part.bytes);
  assert(xml.status === "ok");
  const records: SectionRecord[] = JSON.parse(xml.root.children.join("")).body.records;
  expect(records).toHaveLength(2);
  for (const [i, { original, context, sectionId, carrier }] of records.entries()) {
    const { diagram, bindings } = fixtures[i]!;
    const { semantic, view, ...expected } = diagram.source;
    expect(sectionId).toBe(bindings.slot.sectionId);
    expect(context).toEqual(expected);
    const documentDigest = diagram.pivot.digests.document;
    const projectionDigest = diagram.pivot.digests.projection[diagram.viewId];
    expect(carrier).toMatchObject({ documentDigest, projectionDigest, viewId: diagram.viewId });
    expect(original).toEqual({
      sectionId, viewId: diagram.viewId, semantic, view, documentDigest, projectionDigest,
      semanticDigest: hash(semantic), viewDigest: hash(canonicalBytes([JSON.parse(view), diagram.ranks])),
    });
    expect(original.semanticDigest).not.toBe(carrier.semanticDigest);
    expect(original.viewDigest).not.toBe(carrier.viewDigest);
    expect(JSON.parse(original.semantic).extensions).toEqual([{ note: "outside P5" }]);
    expect(JSON.parse(original.view).presentation.camera.zoom).toBe(1.25);
    const recovery = originalEnvelope(original, context, carrier.ranks);
    assert(recovery.status === "ok");
    expect(recovery.original).toEqual(original);
    const restored = toPivot(recovery.envelope);
    expect(restored).toMatchObject({ status: "ok", pivot: diagram.pivot });
  }
});

it("refuses noncanonical original bytes, the wrong source view or a missing pin", () => {
  const { diagram, drawing, bindings } = fixture();
  const source = diagram.source;
  for (const changed of [{ ...source, semantic: source.semantic + " " }, { ...source, view: "{" }, fixture("other").diagram.source]) {
    expect(attach(drawing, bindings, { ...diagram, source: changed })).toMatchObject({ status: "refused" });
  }
  const differentCommit = { ...source, commitOid: "sha1:" + "b".repeat(40) };
  expect(attach(drawing, bindings, { ...diagram, source: differentCommit })).toMatchObject({ status: "refused" });
  const pivot = { ...diagram.pivot, digests: { ...diagram.pivot.digests, projection: {} } };
  expect(attach(drawing, bindings, { ...diagram, pivot })).toMatchObject({ status: "refused" });
});
