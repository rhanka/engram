// `reconnected` and `detached` (r4 §4, r5 §4 end keys, erratum B3): a glued end
// that moves between occurrences of records, or comes unglued.
import { describe, expect, it } from "vitest";
import { diff } from "../../src/diagram-pivot/diff.js";
import type { ObservedObject } from "../../src/diagram-pivot/observation.js";
import type { Change, ImportResult } from "../../src/diagram-pivot/port-change.js";
import { KEY_ALPHA, KEY_BETA, KEY_LINK, SECTION, alpha, beta, link, observation, section } from "./diff-fixtures.js";

function changed(objects: readonly ObservedObject[]): readonly Change[] {
  return changesOf(diff({ codec: "carrier-json", observation: observation(objects), sections: [section()] }));
}

function changesOf(result: ImportResult): readonly Change[] {
  if (result.status !== "clean" && result.status !== "changed") {
    throw new Error(`not verified: ${JSON.stringify(result.diagnostics)}`);
  }
  return result.changeList.changes;
}

describe("diff-ends (P5)", () => {
  it("reconnected carries the end role and both end keys", () => {
    const ends = [{ role: "source", foreignId: "f-beta" }, { role: "target", foreignId: "f-beta" }];
    expect(changed([alpha(), beta(), link({ ends })])).toEqual([{
      sectionId: SECTION, key: KEY_LINK, kind: "reconnected", ref: "relation:link",
      role: "source", before: KEY_ALPHA, after: KEY_BETA,
    }]);
  });

  it("detached carries the role and the key it was glued to", () => {
    const ends = [{ role: "source", foreignId: "f-alpha" }, { role: "target", foreignId: null }];
    expect(changed([alpha(), beta(), link({ ends })])).toEqual([{
      sectionId: SECTION, key: KEY_LINK, kind: "detached", ref: "relation:link", role: "target", before: KEY_BETA,
    }]);
  });

  it("an end glued to an object that draws no record is unsupported, never invented", () => {
    const odd: ObservedObject = { foreignId: "f-odd" };
    const ends = [{ role: "source", foreignId: "f-odd" }, { role: "target", foreignId: "f-beta" }];
    const changes = changed([alpha(), beta(), odd, link({ ends })]);
    expect(changes.map((change) => [change.key, change.kind])).toEqual([
      [KEY_LINK, "unsupported"],
      ["local:f-odd", "unsupported"],
    ]);
    expect((changes[1] as { reason: string }).reason.length).toBeGreaterThan(0);
  });
});
