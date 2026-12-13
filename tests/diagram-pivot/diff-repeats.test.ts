// `diff-repeats` (r5 §2.6/§2.7, erratum B3): a copy is the object whose id
// differs from its tag's, and a deleted repeat is found by foreign id.
import { describe, expect, it } from "vitest";
import { diff } from "../../src/diagram-pivot/diff.js";
import type { ObservedObject } from "../../src/diagram-pivot/observation.js";
import type { Change, ImportResult } from "../../src/diagram-pivot/port-change.js";
import { KEY_ALPHA, SECTION, alpha, beta, link, observation, section, untouched } from "./diff-fixtures.js";

const COPY: ObservedObject = { foreignId: "f-alpha-copy", tag: "f-alpha", ref: "entity:alpha", text: "Alpha" };

function changed(objects: readonly ObservedObject[]): readonly Change[] {
  return changesOf(diff({ codec: "carrier-json", observation: observation(objects), sections: [section()] }));
}

function changesOf(result: ImportResult): readonly Change[] {
  if (result.status !== "clean" && result.status !== "changed") {
    throw new Error(`not verified: ${JSON.stringify(result.diagnostics)}`);
  }
  return result.changeList.changes;
}

describe("diff-repeats (P5)", () => {
  it("a copied repeat is one duplicate of the original's key", () => {
    expect(changed([...untouched(), COPY])).toEqual([{
      sectionId: SECTION, key: "local:f-alpha-copy", kind: "duplicate",
      ref: "entity:alpha", of: KEY_ALPHA, foreignId: "f-alpha-copy",
    }]);
  });

  it("a new object of a drawn record is a duplicate too, never an added", () => {
    const made: ObservedObject = { foreignId: "f-alpha-new", ref: "entity:alpha", text: "Alpha" };
    expect(changed([...untouched(), made]).map((change) => change.kind)).toEqual(["duplicate"]);
  });

  it("a deleted repeat leaves one deleted occurrence and one duplicate survivor", () => {
    expect(changed([COPY, beta(), link()])).toEqual([
      { sectionId: SECTION, key: KEY_ALPHA, kind: "deleted", ref: "entity:alpha" },
      {
        sectionId: SECTION, key: "local:f-alpha-copy", kind: "duplicate",
        ref: "entity:alpha", of: KEY_ALPHA, foreignId: "f-alpha-copy",
      },
    ]);
  });

  it("the same file in another order gives the same bytes", () => {
    const forward = diff({ codec: "carrier-json", observation: observation([...untouched(), COPY]), sections: [section()] });
    const backward = diff({ codec: "carrier-json", observation: observation([COPY, ...untouched()].reverse()), sections: [section()] });
    expect(changesOf(backward)).toEqual(changesOf(forward));
  });
});
