// node --test scripts/sparx/test/readback-builder-data.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { assertBuilderShape, populate, runInMock, verify } from "../lib/checks.mjs";
import { createEaMock } from "../lib/ea-mock.mjs";
import { HEAD, NECK, RUNTIME, TAIL, asciiLiteral } from "../lib/emit-builder.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { generate, inMemoryPrerequisite } from "../sparx.mjs";
import { FP2, allOk, count, entry, overlay, pair, sample } from "./helpers.mjs";

test("read-back: what the repository silently lost or altered on a successful Update() is reported", () => {
  const g = generate(sample());
  const lost = (persist, pattern) => {
    const { verdict, mock } = runInMock(g.js, { persist });
    assert.match(verdict, /^engram-sparx RESULT: INCOMPLETE /, String(pattern));
    assert.ok(mock.output.some((l) => pattern.test(l)), String(pattern) + "\n" + mock.output.filter((l) => /ERROR/.test(l)).join("\n"));
    return mock;
  };
  const when = (kind, test, change) => (k, state) => (k === kind && test(state) ? { ...state, ...change } : state);
  lost(when("elements", (s) => s.Name === "entite", { Stereotype: "" }), /^ERROR \[readback\] en: is not the Class of the plan: read Type 'Class', Stereotype '', FQStereotype '', StereotypeEx '', MetaType 'Class'; expected Type Class, Stereotype 'entity'$/);
  lost(when("elements", (s) => s.Name === "Groupe", { Type: "Object" }), /^ERROR \[readback\] g1: is not the ArchiMate3::ArchiMate_Grouping of the plan: read Type 'Object', Stereotype 'ArchiMate_Grouping', .*; expected Type Boundary, Stereotype 'ArchiMate_Grouping', FQStereotype 'ArchiMate3::ArchiMate_Grouping', MetaType 'Grouping' \(measured on EA 17.1\)$/);
  lost(when("elements", (s) => s.Name === "Groupe", { Name: "Grou" }), /ERROR \[readback\] g1: name not persisted/);
  lost(when("attributes", (s) => s.Name === "id", { Type: "int" }), /ERROR \[readback\] en\.id: type not persisted/);
  lost(when("attributes", (s) => s.Name === "id", { LowerBound: "0" }), /ERROR \[readback\] en\.id: bounds not persisted/);
  lost(when("attributes", (s) => s.Name === "id", { Stereotype: "" }), /ERROR \[readback\] en\.id: PK \/ FK stereotype not persisted/);
  lost(when("attributes", (s) => s.Name === "libre", { Name: "autre" }), /ERROR \[readback\] en\.libre: attribute not persisted/);
  lost(when("connectorEnds", (s) => s.Aggregation === 1, { Aggregation: 0 }), /^ERROR \[readback\] c7: is not the Association of the plan: read Type 'Association', Stereotype '', FQStereotype '', StereotypeEx '', MetaType 'Association', ends aggregation 0 \/ 0; expected Type Association, no stereotype, ends aggregation 1 \/ 0$/);
  lost(when("connectors", (s) => s.Type === "Realisation", { FQStereotype: "Profil::x" }), /ERROR \[readback\] c4: is not the Realisation of the plan: read Type 'Realisation', Stereotype '', FQStereotype 'Profil::x', /);
  // Notes are content: lost, truncated or altered notes are errors; only the line ends may differ.
  lost(when("elements", (s) => s.Name === "", { Notes: "" }), /ERROR \[readback\] n1: notes not persisted/);
  lost(when("elements", (s) => /owner : x/.test(s.Notes), { Notes: "" }), /ERROR \[readback\] bo: notes not persisted/);
  lost(when("packages", (s) => s.Notes === "Modèle d'essai", { Notes: "Modèle" }), /ERROR \[readback\] root package: notes not persisted/);
  const noted = sample();
  noted.connectors[9].notes = "ligne 1\nligne 2"; noted.elements[5].attributes[0].fk = "autre.id";
  noted.connectors.push({ id: "c11", type: "Relationship", source: "en", target: "en2", sourceCard: "1", targetCard: "2..*" });
  const gn = generate(noted);
  allOk(gn);
  const crlf = (k, s) => (typeof s.Notes === "string" ? { ...s, Notes: s.Notes.replace(/\n/g, "\r\n") } : s);
  assert.match(runInMock(gn.js, { persist: crlf }).verdict, /^engram-sparx RESULT: OK /);
  // A plain association that comes back with a diamond, where the builder set none, is not the association of the plan.
  const diamond = runInMock(gn.js, { persist: when("connectorEnds", (s) => s.Cardinality === "2..*", { Aggregation: 1 }) });
  assert.match(diamond.verdict, /INCOMPLETE/);
  assert.ok(diamond.mock.output.some((l) => /ERROR \[readback\] c11: is not the Association of the plan: .*ends aggregation 0 \/ 1; expected Type Association, no stereotype, ends aggregation 0 \/ 0$/.test(l)));
  const cut = (kind, test) => runInMock(gn.js, { persist: when(kind, test, { Notes: "" }) });
  assert.ok(cut("connectors", (s) => s.Name === "lie").mock.output.some((l) => /ERROR \[readback\] c10: notes not persisted/.test(l)));
  assert.ok(cut("attributes", (s) => /FK -> autre\.id/.test(s.Notes)).mock.output.some((l) => /ERROR \[readback\] en\.id: notes not persisted/.test(l)));
  // A property the repository dropped altogether reads as absent, not as the value the script had set.
  const dropped = (kind, test, key) => (k, s) => { if (k !== kind || !test(s)) return s; const { [key]: gone, ...rest } = s; return rest; };
  lost(dropped("elements", (s) => s.Name === "entite", "Stereotype"), /^ERROR \[readback\] en: is not the Class of the plan: read Type 'Class', Stereotype '', FQStereotype '', StereotypeEx '', MetaType 'Class'; expected Type Class, Stereotype 'entity'$/);
  lost(dropped("attributes", (s) => s.Name === "id", "Type"), /ERROR \[readback\] en\.id: type not persisted/);
  lost(dropped("tags", (s) => s.Value === "bo", "Value"), /ERROR \[readback\] bo: engram_id not persisted exactly once with its value/);
  // The guardian rule is one tagged value: any other one on a created element or connector is an error, named.
  const adds = (kind, test) => (k, s, record) => { if (k === kind && test(s) && !record.$extra) { record.$extra = true; const tv = record.TaggedValues.AddNew("profil", "1"); tv.Update(); } return s; };
  lost(adds("elements", (s) => s.Name === "Groupe"), /ERROR \[readback\] g1: carries tagged value\(s\) other than engram_id: profil/);
  lost(adds("connectors", (s) => s.Name === "lie"), /ERROR \[readback\] c10: carries tagged value\(s\) other than engram_id: profil/);
  lost(when("connectorEnds", (s) => s.Cardinality === "0..*", { Cardinality: "" }), /ERROR \[readback\] c10: multiplicities not persisted/);
  lost(when("connectors", (s) => s.Stereotype === "ArchiMate_Composition", { Stereotype: "", FQStereotype: "" }), /ERROR \[readback\] c2: is not the ArchiMate3::ArchiMate_Composition of the plan: read Type 'Association', Stereotype '', FQStereotype '', /);
  lost(when("connectors", (s) => s.Type === "Generalization", { Type: "Association" }), /ERROR \[readback\] c9: is not the Generalization of the plan: read Type 'Association', /);
  lost(when("tags", (s) => s.Value === "c10", { Value: "c1" }), /ERROR \[readback\] c10: engram_id not persisted exactly once with its value/);
  lost(when("tags", (s) => s.Value === "bo", { Value: "" }), /ERROR \[readback\] bo: engram_id not persisted exactly once with its value/);
  lost(when("diagramObjects", (s) => s.left === 40 && s.top === -40, { ElementID: 2 }), /ERROR \[readback\] d\d\/\S+: is on the diagram 0 time\(s\), expected once/);
  lost(when("diagrams", (s) => /Information Engineering/.test(s.StyleEx), { StyleEx: "" }), /ERROR \[readback\] d2: TConnectorNotation not persisted/);
  // Provenance is checked right after it is written: altered, duplicated or accompanied, the content is not created.
  for (const [persist, pattern] of [
    [when("packageTags", (s) => s.Name === "engram_fingerprint", { Value: FP2 }), /root tagged value engram_fingerprint not persisted exactly once with its value; content not created/],
    [when("packageTags", (s) => s.Name === "engram_fingerprint", { Name: "engram_entry" }), /root tagged value engram_entry not persisted exactly once with its value; content not created/],
    [(k, state, record) => { if (k === "packages" && state.Name.startsWith("Démo")) { const t = record.Element.TaggedValues.AddNew("autre", "1"); t.Update(); } return state; }, /the root package carries 3 tagged value\(s\), exactly 2 expected; content not created/],
  ]) {
    const mock = lost(persist, pattern);
    assert.deepEqual([mock.counts().packages, mock.counts().elements, mock.counts().connectors, mock.counts().diagrams], [1, 0, 0, 0]);
  }
  // Hidden links are cosmetic: one that did not stay hidden is a warning, counted out.
  const membership = generate(fromBundle(entry("EX-CONCEPT")));
  const shown = runInMock(membership.js, { persist: when("diagramLinks", () => true, { IsHidden: false }) });
  assert.match(shown.verdict, /^engram-sparx RESULT: OK - EX-CONCEPT - 0 error\(s\), 9 warning\(s\)/);
  assert.ok(shown.mock.output.some((l) => /hidden diagram links: 0 \/ 9/.test(l)));
  // The mock itself: a value set on a proxy and not saved is not what a fresh read returns.
  const { mock } = runInMock(g.js, {});
  const proxy = mock.saved.elements[0];
  proxy.Notes = "unsaved";
  assert.notEqual(mock.globals.Repository.GetElementByID(proxy.ElementID).Notes, "unsaved");
  assert.equal(proxy.Update(), true);
  assert.equal(mock.globals.Repository.GetElementByID(proxy.ElementID).Notes, "unsaved");
});

test("builder data: closed schema, canonical form, and bound to the verified plan", () => {
  const g = generate(sample());
  const wrap = (literal) => HEAD + literal + NECK + RUNTIME + TAIL;
  const data = assertBuilderShape(g.js);
  assert.equal(wrap(asciiLiteral(data)), g.js);
  for (const root of ["[]", "null", '"x"', "1"]) assert.throws(() => assertBuilderShape(wrap(root)), /PLAN data: PLAN is not an object/, root);
  // Duplicate keys, JavaScript-only syntax, another key order: not the canonical JSON form.
  assert.throws(() => assertBuilderShape(g.js.replace('{\n "name": ', '{\n "name": "x",\n "name": ')), /not in canonical form/);
  assert.throws(() => assertBuilderShape(g.js.replace('{\n "name": ', "{\n 'name': ")), /is not JSON data/);
  assert.throws(() => assertBuilderShape(g.js.replace('{\n "name": ', '{\n get "name"() { return 1; }, "x": ')), /is not JSON data/);
  const { name, ...rest } = data;
  assert.throws(() => assertBuilderShape(wrap(asciiLiteral({ ...rest, name }))), /PLAN has the keys \[entry, .*, name\], expected exactly \[name, entry, /);
  // Unknown, missing or mistyped members, at any depth.
  const edited = (change) => { const copy = JSON.parse(JSON.stringify(data)); change(copy); return wrap(asciiLiteral(copy)); };
  assert.throws(() => assertBuilderShape(edited((d) => { d.extra = 1; })), /PLAN has the keys/);
  assert.throws(() => assertBuilderShape(wrap(asciiLiteral(data).replace('{\n "name": ', '{\n "__proto__": {},\n "name": '))), /PLAN has the keys \[__proto__, name/);
  assert.throws(() => assertBuilderShape(edited((d) => { delete d.elements[0].notes; })), /PLAN\.elements\[0\] has the keys/);
  assert.throws(() => assertBuilderShape(edited((d) => { d.expect.elements = "8"; })), /PLAN\.expect\.elements is not an integer/);
  assert.throws(() => assertBuilderShape(edited((d) => { d.diagrams[0].objects[0].l = 1.5; })), /objects\[0\]\.l is not an integer/);
  assert.throws(() => assertBuilderShape(edited((d) => { d.elements[0].tags.push(["owner", "x"]); })), /PLAN\.elements\[0\]\.tags is not an array of 1/);
  assert.throws(() => assertBuilderShape(edited((d) => { d.elements[0].tags[0][0] = "owner"; })), /is not an engram_id tagged value/);
  assert.throws(() => assertBuilderShape(edited((d) => { d.elements[0].tags[0][1] = "x".repeat(256); })), /is longer than 255 characters/);
  assert.throws(() => assertBuilderShape(edited((d) => { d.rootTags[1][1] = "sha256:nope"; })), /PLAN\.rootTags is not engram_entry \+ engram_fingerprint of the entry/);
  assert.throws(() => assertBuilderShape(edited((d) => { d.rootTags.push(["autre", "1"]); })), /PLAN\.rootTags is not an array of 2/);
  assert.throws(() => assertBuilderShape(edited((d) => { d.connectors.find((c) => c.link).tags.push(["engram_id", "x"]); })), /does not carry exactly one engram_id \(none on a note link\)/);
  // Well-formed data that is not the plan's: the shape passes, the binding check fails, and nothing is executed.
  const other = edited((d) => { d.elements[0].name = "Autre"; });
  assertBuilderShape(other);
  const results = verify(g.plan, other, g.xmi);
  assert.deepEqual(results.filter((r) => !r.ok && !/mock run/.test(r.check)).map((r) => r.check), ["js is the canonical emission of the verified plan"]);
  assert.ok(results.filter((r) => /mock run/.test(r.check)).every((r) => !r.ok && /not run/.test(r.detail)));
});

test("R-B, both orientations: a new link may start from or end on a referenced element; rollback removes it", () => {
  const { own, references } = pair();
  const model = overlay();
  model.connectors.push({ id: "assoc-out", type: "Association", source: "bo-delta", target: "do-person" }); // referenced -> created
  const g = generate(model, { references, prerequisites: [inMemoryPrerequisite({ entry: "EX-CONCEPT", js: own.js, xmi: own.xmi })] });
  allOk(g); // real-1 is created -> referenced: both orientations pass the rehearsal, non-interference and rollback included
  const mock = createEaMock({});
  populate(mock);
  runInMock(own.js, { mock });
  const grows = (o, k) => o === mock.selected && k === "Packages";
  const before = new Set(Object.values(mock.saved).flat()), state = mock.snapshot(undefined, grows);
  const live = (el) => count(el.Connectors.all, (c) => c.$saved && !c.$deleted);
  const deltaRef = mock.saved.elements.find((e) => e.Name === "Delta"), outgoing = live(deltaRef);
  mock.mark();
  assert.match(runInMock(g.js, { mock }).verdict, /^engram-sparx RESULT: OK - EX-GAP /);
  const mine = new Set(mock.since("elements").map((e) => e.ElementID));
  const ends = Object.fromEntries(mock.since("connectors").map((c) => [c.TaggedValues.all[0]?.$db.Value ?? "note link", [mine.has(c.$db.ClientID), mine.has(c.$db.SupplierID)]]));
  assert.deepEqual(ends, { "real-1": [true, false], "assoc-out": [false, true], "note link": [true, false] });
  assert.equal(live(deltaRef), outgoing + 1); // listed by the existing element it starts from, which is not a change to that element
  // Every pre-existing record is as it was, connector lists apart.
  const loose = (o, k) => grows(o, k) || k === "Connectors";
  mock.deletePackage(mock.since("packages")[0]);
  assert.equal(live(deltaRef), outgoing);
  assert.equal(count(mock.since("connectors"), (c) => !c.$deleted), 0);
  assert.equal(mock.snapshot(undefined, grows), state);
  assert.equal(mock.snapshot((o) => before.has(o), loose), mock.snapshot((o) => before.has(o), loose));
});
