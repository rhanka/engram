// node --test scripts/sparx/test/bundle-and-generic-model.test.mjs
import assert from "node:assert/strict";
import { appendFileSync, cpSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { runInMock } from "../lib/checks.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { generate } from "../sparx.mjs";
import { allOk, count, entry, noteModel, sample, scratch } from "./helpers.mjs";

test("EX-CONCEPT: 12 elements and 17 connectors, modelling convention rules, provenance on the root package only", () => {
  const g = generate(fromBundle(entry("EX-CONCEPT")));
  allOk(g);
  assert.equal(count(g.model.elements, (e) => e.type === "BusinessObject"), 9);
  assert.equal(count(g.model.elements, (e) => e.type === "Grouping"), 3);
  assert.equal(count(g.model.connectors, (c) => c.type === "Aggregation" && c.source.startsWith("grp-")), 9);
  assert.equal(count(g.model.connectors, (c) => c.type === "Association"), 6);
  assert.equal(count(g.model.connectors, (c) => c.type === "Composition"), 2);
  assert.equal(g.model.connectors.length, 17);
  for (const c of g.model.connectors) if (c.type !== "Association") assert.equal(c.sourceCard + c.targetCard, "", c.id);
  for (const e of g.plan.elements) { assert.deepEqual(e.tags, [["engram_id", e.id]]); assert.equal(e.attrs.length, 0); } // bare in the owner's file
  for (const c of g.plan.connectors) { assert.deepEqual(c.tags, [["engram_id", c.id]]); assert.match(c.eaType, /^ArchiMate3::ArchiMate_/); }
  assert.equal(g.plan.diagrams[0].hidden.length, 9);
  assert.doesNotMatch(g.js, /Derived/); // the derived flag is never set
  const fingerprint = JSON.parse(readFileSync(join(entry("EX-CONCEPT"), "bundle/PROVENANCE.json"), "utf8")).fingerprint;
  assert.deepEqual(g.plan.rootTags, [["engram_entry", "EX-CONCEPT"], ["engram_fingerprint", fingerprint]]);
  const { mock } = runInMock(g.js, {});
  assert.deepEqual(mock.saved.packageTags.map((t) => [t.Name, t.Value]), g.plan.rootTags);
  assert.ok(mock.saved.tags.every((t) => t.Name === "engram_id"));
  assert.equal(count([...g.xmi.matchAll(/<tag [^>]*name="(engram_entry|engram_fingerprint)"/g)], () => true), 2);
});

test("EX-ERD: 7 entities, 21 attributes, 6 IE relationships, no DataObject", () => {
  const g = generate(fromBundle(entry("EX-ERD")));
  allOk(g);
  assert.equal(count(g.model.elements, (e) => e.type === "Entity"), 7);
  assert.equal(g.plan.expect.attributes, 21);
  assert.equal(g.model.connectors.length, 6);
  assert.ok(g.plan.elements.every((e) => e.eaType === "Class" && e.stereotype === "entity"));
  assert.ok(g.plan.connectors.every((c) => c.eaType === "Association" && c.sc && c.tc));
  assert.equal(g.plan.diagrams[0].styleValue, "Information Engineering");
  const key = g.plan.elements.find((e) => e.id === "charlieAddress").attrs.find((a) => a.name === "charlieId");
  assert.equal(key.stereotype, "PK,FK");
  assert.match(key.notes, /FK -> charlie\.charlieId/);
});

test("--erd-style table uses EA column flags", () => {
  const g = generate(fromBundle(entry("EX-ERD")), { erdStyle: "table" });
  allOk(g);
  const { mock } = runInMock(g.js, {});
  assert.equal(count(mock.saved.attributes, (a) => a.IsOrdered === true), 7);
  assert.ok(mock.saved.elements.every((e) => e.$createdAs === "Table"));
});

test("bundle adapter: an orphan attribute or an unknown relation type stops the export", () => {
  const dir = scratch();
  cpSync(entry("EX-ERD"), join(dir, "e"), { recursive: true });
  appendFileSync(join(dir, "e/bundle/registries/attributes.csv"), "ghost.x,x,ghost,string,false,,,true,1,,\n");
  assert.throws(() => fromBundle(join(dir, "e")), /attributes without a registry entity: ghost\.x/);
  cpSync(entry("EX-ERD"), join(dir, "f"), { recursive: true });
  appendFileSync(join(dir, "f/bundle/relations.csv"), "alpha,owns,charlie,odd-1,,,,,,,,,\n");
  assert.throws(() => fromBundle(join(dir, "f")), /unsupported relation types.*odd-1 \(owns\)/);
});

test("generic model: packages, nested groupings, mixed connectors, tags folded into notes, untyped attributes", () => {
  const g = generate(sample());
  allOk(g);
  assert.deepEqual(g.model.packages.map((p) => p.id), ["p-top", "p-child"]);
  assert.match(g.warnings.join("\n"), /c2: sourceCard dropped/);
  const types = Object.fromEntries(g.plan.connectors.map((c) => [c.id, c.eaType]));
  assert.deepEqual(types, { c1: "ArchiMate3::ArchiMate_Aggregation", c2: "ArchiMate3::ArchiMate_Composition", c3: "ArchiMate3::ArchiMate_Realization", c4: "Realisation", c5: "NoteLink", c5b: "NoteLink", c6: "ArchiMate3::ArchiMate_Specialization", c7: "Association", c9: "Generalization", c10: "ArchiMate3::ArchiMate_Association" });
  const { mock, verdict } = runInMock(g.js, {});
  assert.match(verdict, /^engram-sparx RESULT: OK - DEMO /);
  const el = (name) => mock.saved.elements.find((e) => e.Name === name);
  // engram_id is the only tagged value; every other tag, empty ones included, is kept in the notes.
  assert.ok(mock.saved.tags.every((t) => t.Name === "engram_id"));
  assert.match(el("Objet d’affaires").Notes, /\[owner : x{300} ; empty : \]/);
  assert.deepEqual([g.plan.expect.connectors, g.plan.expect.noteLinks], [8, 2]);
  assert.equal(mock.saved.connectors.find((c) => c.$createdAs === "Association").ClientEnd.Aggregation, 1);
  assert.equal(mock.saved.elements.find((e) => e.Type === "Note").Notes, "Écart\nÀ confirmer");
  assert.equal(count(mock.saved.attributes, (a) => a.Type === ""), 2); // untyped stays untyped
  // Entity-to-entity specialization: a UML Generalization from the specific to the general entity.
  const gen = mock.saved.connectors.find((c) => c.$createdAs === "Generalization");
  assert.deepEqual([gen.Type, gen.ClientID, gen.SupplierID], ["Generalization", el("sousEntite").ElementID, el("entite").ElementID]);
  // Multiplicities and ends persisted on the association.
  const lie = mock.saved.connectors.find((c) => c.Name === "lie");
  assert.deepEqual([lie.ClientEnd.Cardinality, lie.SupplierEnd.Cardinality, lie.ClientID, lie.SupplierID], ["1", "0..*", el("Objet d’affaires").ElementID, el("constructor").ElementID]);
});

test("note links: the note is always the source, whichever way the model wrote the link", () => {
  const g = generate(sample());
  const { mock } = runInMock(g.js, {});
  const note = mock.saved.elements.find((e) => e.Type === "Note");
  const links = mock.saved.connectors.filter((c) => c.Type === "NoteLink");
  assert.equal(links.length, 2);
  for (const l of links) { assert.equal(l.ClientID, note.ElementID); assert.notEqual(l.SupplierID, note.ElementID); assert.equal(count(l.TaggedValues.all, () => true), 0); }
  assert.deepEqual(g.plan.connectors.find((c) => c.id === "c5b").src, "n1");
});

test("note-centred view is opt-in; it hides only what another diagram shows; hidden links are per diagram", () => {
  // Without opt-in a diagram that holds notes keeps every relationship.
  const plain = generate(noteModel(24));
  allOk(plain);
  assert.deepEqual(plain.plan.diagrams.map((d) => d.hidden.length), [0, 0]);
  // Opt-in by CLI flag or by diagram.layout: same result.
  const g = generate(noteModel(24), { noteViews: ["gaps"] });
  allOk(g);
  assert.deepEqual(generate(noteModel(24, "note-centred")).plan.diagrams, g.plan.diagrams);
  const gaps = g.plan.diagrams.find((d) => d.id === "gaps");
  // 11 realizations are shown by the mapping view, so hidden here. "only-here" and real1 (its target bo1 is not on the
  // mapping view) are on no other diagram: they stay visible.
  assert.equal(gaps.hidden.length, 11);
  assert.ok(!gaps.hidden.includes("only-here") && !gaps.hidden.includes("real1") && gaps.hidden.every((id) => id.startsWith("real")));
  assert.throws(() => generate(noteModel(24), { noteViews: ["nope"] }), /unknown diagram nope/);
  // Layout: 47 objects, notes in two columns between the element columns.
  const at = Object.fromEntries(gaps.objects.map((o) => [o.e, o]));
  const noteColumns = new Set(gaps.objects.filter((o) => o.e.startsWith("n")).map((o) => o.l));
  assert.equal(gaps.objects.length, 47);
  assert.equal(noteColumns.size, 2);
  for (const x of noteColumns) assert.ok(at.bo0.r < x && x < at.do0.l);
  assert.equal(new Set(generate(noteModel(12), { noteViews: ["gaps"] }).plan.diagrams[1].objects.filter((o) => o.e.startsWith("n")).map((o) => o.l)).size, 1); // threshold
  // In the repository: hidden on the note view, and only there.
  const { mock } = runInMock(g.js, {});
  const dg = (name) => mock.saved.diagrams.find((d) => d.Name === name);
  const realIds = new Set(mock.saved.connectors.filter((c) => c.$createdAs.endsWith("Realization")).map((c) => c.ConnectorID));
  assert.equal(mock.saved.diagramLinks.length, 11);
  for (const l of mock.saved.diagramLinks) { assert.equal(l.IsHidden, true); assert.equal(l.$diagram, dg("Écarts")); assert.ok(realIds.has(l.ConnectorID)); }
  // Exactly the connectors the plan lists, each once.
  const idOf = (id) => mock.saved.connectors.find((c) => c.TaggedValues.all[0]?.$db.Value === id).ConnectorID;
  assert.deepEqual(mock.saved.diagramLinks.map((l) => l.$db.ConnectorID).sort(), gaps.hidden.map(idOf).sort());
  assert.equal(count(mock.saved.diagramLinks, (l) => l.$diagram === dg("Correspondance")), 0);
});
