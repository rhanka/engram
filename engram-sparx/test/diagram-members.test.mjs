// node --test scripts/sparx/test/diagram-members.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { runInMock } from "../lib/checks.mjs";
import { normalize } from "../lib/model.mjs";
import { generate } from "../sparx.mjs";
import { allOk, archi } from "./helpers.mjs";

test("diagram members of the contract: nesting, listed connectors, given positions", () => {
  const elements = [["g1", "Grouping"], ["g2", "Grouping"], ["a", "ApplicationComponent"], ["b", "ApplicationFunction"], ["c", "ApplicationFunction"]];
  const connectors = [{ id: "ab", type: "Flow", source: "a", target: "b" }, { id: "bc", type: "Triggering", source: "b", target: "c" }, { id: "ac", type: "Flow", source: "a", target: "c" }];
  const all = elements.map(([id]) => id);
  const m = archi(elements, connectors, [
    { id: "v1", name: "Vue 1", kind: "archimate", elements: all, nesting: { a: "g1", b: "g2", c: "g2", g2: "g1" }, connectors: ["ab"] },
    { id: "v2", name: "Vue 2", kind: "archimate", elements: ["g1", "a", "b", "c"], nesting: { b: "g1" }, connectors: ["bc", "ac"], positions: [{ id: "g1", x: 10, y: 20, w: 400, h: 300 }, { id: "b", x: 30.4, y: 60.6, w: 100, h: 50 }, { id: "a", x: 500, y: 20, w: 120, h: 60 }, { id: "c", x: 500, y: 200, w: 120, h: 60 }] },
    { id: "v3", name: "Vue 3", kind: "archimate", elements: ["a", "b", "c"] },
  ]);
  const g = generate(m);
  allOk(g);
  const [v1, v2, v3] = g.plan.diagrams;
  // Computed layout: a child sits inside its parent, on any depth, and in front of it; nesting is per diagram.
  const at = Object.fromEntries(v1.objects.map((o) => [o.e, o]));
  for (const [child, parent] of Object.entries(m.diagrams[0].nesting)) assert.ok(at[child].l > at[parent].l && at[child].r < at[parent].r && at[child].t > at[parent].t && at[child].b < at[parent].b && at[child].z < at[parent].z, child + " inside " + parent);
  assert.ok(at.b.r <= at.c.l || at.c.r <= at.b.l || at.b.b <= at.c.t || at.c.b <= at.b.t); // siblings do not overlap
  assert.equal(v1.objects[0].e, "g1"); // containers are created first
  // Given positions are used as they are (rounded), containers behind.
  const p = Object.fromEntries(v2.objects.map((o) => [o.e, o]));
  assert.deepEqual([p.g1.l, p.g1.t, p.g1.r, p.g1.b], [10, 20, 410, 320]);
  assert.deepEqual([p.b.l, p.b.t, p.b.r, p.b.b], [30, 61, 130, 111]);
  assert.ok(p.b.z < p.g1.z);
  // A diagram that lists its connectors shows those only; one that does not shows them all.
  assert.deepEqual([v1.hidden.sort(), v2.hidden, v3.hidden], [["ac", "bc"], ["ab"], []]);
  const { mock } = runInMock(g.js, {});
  const idOf = (id) => mock.saved.connectors.find((c) => c.TaggedValues.all[0].$db.Value === id).ConnectorID;
  const hiddenOn = (name) => mock.saved.diagramLinks.filter((l) => l.$diagram.Name === name && l.$db.IsHidden).map((l) => l.$db.ConnectorID).sort();
  assert.deepEqual([hiddenOn("Vue 1"), hiddenOn("Vue 2"), hiddenOn("Vue 3")], [[idOf("bc"), idOf("ac")].sort(), [idOf("ab")], []]);
  const object = mock.saved.diagramObjects.find((o) => o.$diagram.Name === "Vue 2" && o.$db.ElementID === mock.saved.elements.find((e) => e.Name === "b").ElementID).$db;
  // As in EA: given positive to AddNew, top and bottom are stored negative.
  assert.deepEqual([object.left, object.right, object.top, object.bottom], [30, 130, -61, -111]);
  // Explicit membership is authoritative: no nesting inferred from a grouping's aggregation and nothing hidden by the
  // layout (implicit nesting, note-centred proposal), so visibility is the same with computed and given positions.
  const explicit = archi([...elements, ["nt", "Note"]], [...connectors, { id: "g1a", type: "Aggregation", source: "g1", target: "a" }, { id: "nl", type: "Association", source: "nt", target: "a" }], [
    { id: "computed", name: "Calculée", kind: "archimate", elements: ["g1", "a", "b"], nesting: {}, connectors: ["g1a", "ab"] },
    { id: "given", name: "Donnée", kind: "archimate", elements: ["g1", "a", "b"], nesting: {}, connectors: ["g1a", "ab"], positions: [{ id: "g1", x: 0, y: 0, w: 100, h: 50 }, { id: "a", x: 200, y: 0, w: 100, h: 50 }, { id: "b", x: 400, y: 0, w: 100, h: 50 }] },
    { id: "notes", name: "Notes", kind: "archimate", layout: "note-centred", elements: ["a", "b", "nt"], connectors: ["ab", "nl"] },
    { id: "implicit", name: "Implicite", kind: "archimate", elements: ["g1", "a", "b"] },
    { id: "notes-implicit", name: "Notes implicites", kind: "archimate", layout: "note-centred", elements: ["a", "b", "nt"] },
  ]);
  const [computed, given, notes, implicit, notesImplicit] = generate(explicit).plan.diagrams;
  assert.deepEqual([computed.hidden, given.hidden, notes.hidden], [[], [], []]);
  const box = Object.fromEntries(computed.objects.map((o) => [o.e, o]));
  assert.ok(!(box.a.l > box.g1.l && box.a.r < box.g1.r && box.a.t > box.g1.t && box.a.b < box.g1.b), "a is not drawn inside g1 by inference");
  // Without explicit membership, as before: the member drawn inside its grouping has its link hidden, and the
  // note-centred view hides the model connectors another diagram shows.
  assert.deepEqual([implicit.hidden, notesImplicit.hidden], [["g1a"], ["ab"]]);
  // Refused: nesting or connectors naming something that is not on the diagram, cycles, incomplete or bad positions.
  const bad = (change, pattern) => { const x = JSON.parse(JSON.stringify(m)); change(x.diagrams); assert.throws(() => normalize(x), pattern); };
  bad((d) => { d[2].nesting = { a: "g1" }; }, /diagram v3: nesting a in g1 names an element that is not on the diagram/);
  bad((d) => { d[0].nesting = { g1: "g2", g2: "g1" }; }, /diagram v1: nesting cycle through g/);
  bad((d) => { d[2].connectors = ["nope"]; }, /diagram v3: unknown connector nope/);
  bad((d) => { d[1].connectors = ["bc", "bc"]; }, /diagram v2: a connector is listed twice/);
  bad((d) => { d[2].elements = ["a", "b"]; d[2].connectors = ["ac"]; }, /diagram v3: connector ac has an end that is not on the diagram/);
  bad((d) => { d[1].positions.pop(); }, /diagram v2: positions must give each element of the diagram once \(3 given for 4 elements\)/);
  bad((d) => { d[1].positions[0].w = 0; }, /diagram v2: position of g1 is not x, y >= 0 and w, h > 0/);
  bad((d) => { d[1].layout = "note-centred"; }, /diagram v2: positions and layout "note-centred" exclude each other/);
});
