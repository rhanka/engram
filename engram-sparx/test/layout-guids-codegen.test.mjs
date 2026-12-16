// node --test scripts/sparx/test/layout-guids-codegen.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { assertBuilderShape, parseEs, runInMock, verify } from "../lib/checks.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { layoutDiagram } from "../lib/layout.mjs";
import { normalize } from "../lib/model.mjs";
import { guid } from "../lib/plan.mjs";
import { generate } from "../sparx.mjs";
import { allOk, count, entry, noteModel, sample } from "./helpers.mjs";

test("layout: siblings never overlap, members sit inside their grouping, containers behind", () => {
  for (const [input, opts] of [[fromBundle(entry("EX-CONCEPT")), {}], [fromBundle(entry("EX-ERD")), {}], [sample(), {}], [noteModel(24), {}], [noteModel(24), { noteCentred: true }]]) {
    const { model } = normalize(input);
    for (const d of model.diagrams) {
      const { objects, parentOf } = layoutDiagram(d, model, opts);
      assert.equal(objects.length, d.elements.length);
      const by = new Map(objects.map((o) => [o.id, o]));
      for (const o of objects) {
        assert.ok(o.l >= 0 && o.t >= 0 && o.r > o.l && o.b > o.t, o.id);
        const parent = by.get(parentOf.get(o.id));
        if (parent) assert.ok(o.l > parent.l && o.r < parent.r && o.t > parent.t && o.b < parent.b && o.z < parent.z, `${o.id} inside ${parent.id}`);
        for (const p of objects) {
          if (p === o || parentOf.get(p.id) !== parentOf.get(o.id)) continue;
          assert.ok(o.r <= p.l || p.r <= o.l || o.b <= p.t || p.b <= o.t, `${d.id}: ${o.id} overlaps ${p.id}`);
        }
      }
    }
  }
});

test("GUIDs: canonical (entry, kind, id) tuple, unique, owner conflicts refused", () => {
  assert.equal(guid("EX-CONCEPT", "element", "bo-alpha"), guid("EX-CONCEPT", "element", "bo-alpha"));
  assert.match(guid("EX-CONCEPT", "element", "bo-alpha"), /^[0-9A-F]{8}-[0-9A-F]{4}-5[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/);
  assert.notEqual(guid("A/B", "element", "c"), guid("A", "element", "B/c")); // no boundary ambiguity
  assert.notEqual(guid("A", "element", "x"), guid("A", "connector", "x")); // kinds are separate namespaces
  assert.notEqual(guid("A", "element", "e.a"), guid("A", "attribute", "e", "a"));
  assert.notEqual(guid("A", "attribute", "e.a", "b"), guid("A", "attribute", "e", "a.b")); // element id and attribute name are two parts
  assert.throws(() => guid("A", "attribute", "e.a"), /identified by 2 string/);
  assert.throws(() => guid("A", "element", "e", "a"), /identified by 1 string/);
  assert.throws(() => guid("A", "thing", "x"), /unknown kind/);
  const a = generate(fromBundle(entry("EX-CONCEPT"))), b = generate(fromBundle(entry("EX-CONCEPT")));
  assert.equal(a.js, b.js);
  assert.equal(a.xmi, b.xmi);
  const twice = sample();
  twice.elements.push({ id: "bo-alias", name: "Alias", type: "BusinessObject", tags: { engram_id: "DEMO/bo" } });
  assert.throws(() => generate(twice), /GUID collision: element bo-alias \(DEMO\/bo\) and element bo \(DEMO\/bo\)/);
  const torn = sample();
  torn.elements[2].entry = "OTHER"; torn.elements[2].tags.engram_id = "DEMO/bo";
  assert.throws(() => generate(torn), /element bo: entry OTHER contradicts engram_id DEMO\/bo/);
  const nameless = sample(); delete nameless.root.entry;
  assert.throws(() => generate(nameless), /is not an engram entry id/);
  const unsigned = sample(); delete unsigned.root.fingerprint;
  assert.throws(() => generate(unsigned), /fingerprint .* is required/);
});

test("invalid models are refused with every violation listed", () => {
  const bad = sample();
  bad.connectors.push({ id: "c1", type: "Flux", source: "nope", target: "bo", sourceCard: "*" });
  bad.elements.push({ id: 7, name: "x", type: "BusinessObject" });
  bad.elements[5].attributes.push({ name: "id", type: "" });
  bad.contract = "engram-sparx-model/2";
  assert.throws(() => normalize(bad), (e) => /duplicate id c1/.test(e.message) && /unknown type Flux/.test(e.message) && /unknown source nope/.test(e.message)
    && /bare "\*"/.test(e.message) && /id must be a non-empty string \(got 7\)/.test(e.message) && /attribute id is declared twice/.test(e.message) && /contract is engram-sparx-model\/2/.test(e.message));
  assert.throws(() => normalize({ ...sample(), format: null }), /format is null/);
});

test("generated code: model text never leaves the data literal; a tampered builder is refused and not executed", () => {
  const g = generate(sample()); // the root name tries to close the comment and delete a model
  allOk(g);
  assert.ok(!g.js.slice(0, g.js.indexOf("var PLAN")).includes("DeleteAt"));
  assert.equal(count(parseEs(g.js, 5).body, () => true), 1);
  const comments = [];
  parseEs(g.js, 5, { onComment: comments });
  assert.ok(comments.every((c) => !/D\\u00e9mo|DeleteAt|DEMO/.test(c.value)));
  const { mock } = runInMock(g.js, {});
  assert.equal(mock.saved.packages[2].Name.startsWith("Démo */ Repository.Models.DeleteAt(0,false); /* (import "), true);
  // Code smuggled into the literal, a comment in it, or an altered runtime: all refused.
  for (const tampered of [g.js.replace('"name": ', '"name": Repository.Models.DeleteAt(0, false) + '), g.js.replace('"expect": {', '/* x */ "expect": {'), g.js.replace("var CFG = {", "Repository.Models.DeleteAt(0, false); var CFG = {"), `${g.js}Repository.Models.DeleteAt(0, false);\n`]) {
    assert.throws(() => assertBuilderShape(tampered));
    const results = verify(g.plan, tampered, g.xmi);
    assert.ok(results.filter((r) => /mock run/.test(r.check)).every((r) => !r.ok && /not run: the static checks failed/.test(r.detail)));
  }
  // Ids that are JavaScript built-in property names resolve like any other id.
  const odd = sample();
  for (const e of odd.elements) if (e.id === "bo2") e.id = "__proto__";
  for (const c of odd.connectors) { if (c.source === "bo2") c.source = "__proto__"; if (c.target === "bo2") c.target = "__proto__"; }
  odd.elements.push({ id: "constructor", name: "c", type: "BusinessObject" }, { id: "toString", name: "t", type: "BusinessObject" });
  odd.connectors.push({ id: "hasOwnProperty", type: "Association", source: "constructor", target: "toString" });
  odd.diagrams[0].elements = odd.diagrams[0].elements.map((id) => (id === "bo2" ? "__proto__" : id));
  allOk(generate(odd));
});

test("builder failures are loud at every persistence stage", () => {
  const g = generate(sample());
  for (const kind of ["packageTags", "elements", "attributes", "tags", "connectors", "diagrams", "diagramObjects"]) {
    const add = runInMock(g.js, { failOn: (k) => k === kind });
    assert.match(add.verdict, /^engram-sparx RESULT: INCOMPLETE /, `AddNew ${kind}`);
    assert.match(add.verdict, /first error: ERROR \[/);
    const upd = runInMock(g.js, { failUpdate: (k) => k === kind });
    assert.match(upd.verdict, /^engram-sparx RESULT: INCOMPLETE .*Update\(\) returned false/, `Update ${kind}`);
  }
  // A sub-package, a connector end, a note link, the IE notation: each one alone makes the result INCOMPLETE.
  assert.match(runInMock(g.js, { failOn: (k, name) => k === "packages" && name === "Enfant" }).verdict, /INCOMPLETE/);
  const ends = runInMock(g.js, { failUpdate: (k) => k === "connectorEnds" });
  assert.match(ends.verdict, /INCOMPLETE/);
  assert.ok(ends.mock.output.some((l) => /ERROR \[connector-details\] c10: Update\(\) returned false for source end \(injected Update failure/.test(l)));
  const link = runInMock(g.js, { failOn: (k, name, type) => k === "connectors" && type === "NoteLink" });
  assert.match(link.verdict, /INCOMPLETE/);
  assert.ok(link.mock.output.some((l) => /note links: 0 \/ 2 +<-- MISMATCH/.test(l)));
  const notation = runInMock(g.js, { failUpdate: (k, o) => k === "diagrams" && o.$saved && /Information Engineering/.test(o.StyleEx) });
  assert.match(notation.verdict, /INCOMPLETE/);
  assert.ok(notation.mock.output.some((l) => /ERROR \[diagram-notation\] d2/.test(l)));
  // Nothing half-reported: one failed element takes its links and diagram objects with it, each named.
  const own = generate(fromBundle(entry("EX-CONCEPT")));
  const { verdict, mock } = runInMock(own.js, { failOn: (kind, name) => kind === "elements" && name === "Alpha" });
  assert.match(verdict, /^engram-sparx RESULT: INCOMPLETE - EX-CONCEPT - \d+ error/);
  const ownElements = own.model.elements.length, untouched = count(own.model.connectors, (c) => c.source !== "bo-alpha" && c.target !== "bo-alpha");
  assert.ok(untouched > 0 && untouched < own.model.connectors.length);
  assert.equal(mock.counts().elements, ownElements - 1);
  assert.equal(mock.counts().connectors, untouched); // only the links that do not touch Alpha
  assert.ok(mock.output.some((l) => /ERROR \[connector\] r-alpha-bravo/.test(l)));
  assert.ok(mock.output.some((l) => new RegExp(`elements: ${ownElements - 1} / ${ownElements} +<-- MISMATCH`).test(l)));
  const dead = runInMock(own.js, { failOn: (kind, name) => kind === "packages" && name.startsWith("EX-CONCEPT") });
  assert.match(dead.verdict, /INCOMPLETE.*no root package created/);
  // The root exists but cannot carry its provenance: the content is not created.
  const untagged = runInMock(own.js, { failOn: (kind) => kind === "packageTags" });
  assert.deepEqual([untagged.mock.counts().packages, untagged.mock.counts().elements], [1, 0]);
});
