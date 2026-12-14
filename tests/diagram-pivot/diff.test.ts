// One test per `Change` variant of r4 §4 as amended by r5 §4 and erratum B3,
// plus the untouched file: an empty, verified change list (r1 §"Diff").
import { describe, expect, it } from "vitest";
import { diff } from "../../src/diagram-pivot/diff.js";
import type { DiffSection } from "../../src/diagram-pivot/diff.js";
import type { ObservedObject } from "../../src/diagram-pivot/observation.js";
import type { Change, ImportResult } from "../../src/diagram-pivot/port-change.js";
import {
  KEY_ALPHA,
  KEY_BETA,
  SECTION,
  VIEW,
  alpha,
  beta,
  baselineCarrier,
  link,
  observation,
  section,
  untouched,
} from "./diff-fixtures.js";

function changed(objects: readonly ObservedObject[], sections: readonly DiffSection[] = [section()]): readonly Change[] {
  return changesOf(diff({ codec: "carrier-json", observation: observation(objects), sections }));
}

function changesOf(result: ImportResult): readonly Change[] {
  if (result.status !== "clean" && result.status !== "changed") {
    throw new Error(`not verified: ${JSON.stringify(result.diagnostics)}`);
  }
  return result.changeList.changes;
}

describe("diff: the untouched file (P5)", () => {
  it("gives an empty change list against the bytes it was written from", () => {
    const result = diff({ codec: "carrier-json", observation: observation(untouched()), sections: [section()] });
    expect(result.status).toBe("clean");
    expect(changesOf(result)).toEqual([]);
    if (result.status !== "clean" && result.status !== "changed") throw new Error("unverified");
    const carrier = baselineCarrier();
    expect(result.changeList.format).toBe("engram.diagram-change-list/0.2.0");
    expect(result.changeList.codec).toBe("carrier-json");
    expect(result.changeList.baselines).toEqual([{
      sectionId: SECTION,
      viewId: VIEW,
      documentDigest: carrier.documentDigest,
      projectionDigest: carrier.projectionDigest,
      semanticDigest: carrier.semanticDigest,
      viewDigest: carrier.viewDigest,
      semantic: carrier.semantic,
      view: carrier.view,
    }]);
  });
});

describe("diff: one case per Change variant (P5)", () => {
  it("renamed carries the field and both texts", () => {
    expect(changed([alpha({ text: "Alpha II" }), beta(), link()])).toEqual([{
      sectionId: SECTION, key: KEY_ALPHA, kind: "renamed", ref: "entity:alpha",
      field: "name", before: "Alpha", after: "Alpha II",
    }]);
  });

  it("moved carries the carrier placement and the observed one", () => {
    expect(changed([alpha({ placement: { box: [12, 20, 100, 40] } }), beta(), link()])).toEqual([{
      sectionId: SECTION, key: KEY_ALPHA, kind: "moved", ref: "entity:alpha",
      before: { box: [10, 20, 100, 40] }, after: { box: [12, 20, 100, 40] },
    }]);
  });

  it("reparented is record-scoped and names the parent keys", () => {
    expect(changed([alpha({ parent: "f-beta" }), beta(), link()])).toEqual([{
      sectionId: SECTION, key: KEY_ALPHA, kind: "reparented", ref: "entity:alpha",
      before: null, after: KEY_BETA,
    }]);
  });

  it("restyled compares the style token the baseline recorded", () => {
    const sections = [section(baselineCarrier(), { [KEY_ALPHA]: "fill:neutral" })];
    expect(changed([alpha({ style: "fill:accent" }), beta(), link()], sections)).toEqual([{
      sectionId: SECTION, key: KEY_ALPHA, kind: "restyled", ref: "entity:alpha",
    }]);
  });

  it("deleted names an occurrence the file no longer draws", () => {
    expect(changed([alpha(), link()])).toEqual([{
      sectionId: SECTION, key: KEY_BETA, kind: "deleted", ref: "entity:beta",
    }]);
  });

  it("added carries the text and the parent, under a file-local key", () => {
    const gamma: ObservedObject = { foreignId: "f-gamma", ref: "entity:gamma", text: "Gamma", parent: null };
    expect(changed([...untouched(), gamma])).toEqual([{
      sectionId: SECTION, key: "local:f-gamma", kind: "added", text: "Gamma", parent: null,
    }]);
  });

  it("unsupported names why the object cannot be addressed", () => {
    const changes = changed([{ foreignId: "f-odd" }, ...untouched()]);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ sectionId: SECTION, key: "local:f-odd", kind: "unsupported" });
    expect((changes[0] as { reason: string }).reason.length).toBeGreaterThan(0);
  });
});
