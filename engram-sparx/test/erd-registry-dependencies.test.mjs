// node --test scripts/sparx/test/erd-registry-dependencies.test.mjs
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setManifest, sha256, verify } from "../lib/checks.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { normalize } from "../lib/model.mjs";
import { buildPlan } from "../lib/plan.mjs";
import { generate, inMemoryPrerequisite, loadPrerequisite, main } from "../sparx.mjs";
import { FP, FP2, allOk, entry, overlay, publish, scratch } from "./helpers.mjs";

test("bundle adapter: has_attribute and references rows must agree with the attribute registry, both ways", () => {
  const dir = scratch();
  const variant = (name, file, from, to) => {
    cpSync(entry("EX-ERD"), join(dir, name), { recursive: true });
    const path = join(dir, name, "bundle", file), text = readFileSync(path, "utf8");
    assert.ok(text.includes(from), from);
    writeFileSync(path, text.replace(from, to));
    return join(dir, name);
  };
  const row = "alphaName.alphaId,references,alpha.alphaId,";
  assert.throws(() => fromBundle(variant("a", "relations.csv", "alpha,has_attribute,alpha.birthDate,", "charlie,has_attribute,alpha.birthDate,")),
    (e) => /has_attribute from charlie, but the registry puts alpha\.birthDate on alpha/.test(e.message) && /attribute alpha\.birthDate: not exactly one has_attribute row from alpha/.test(e.message));
  assert.throws(() => fromBundle(variant("b", "relations.csv", "alpha,has_attribute,alpha.birthDate,", "fantome,has_attribute,alpha.birthDate,")), /has_attribute from fantome, which is not a registry entity/);
  assert.throws(() => fromBundle(variant("c", "relations.csv", row, "alphaName.alphaId,references,alpha.absent,")),
    (e) => /references to alpha\.absent, which is not a registry attribute/.test(e.message) && /attribute alphaName\.alphaId: not exactly one references row to alpha\.alphaId/.test(e.message));
  assert.throws(() => fromBundle(variant("d", "relations.csv", row, "alphaName.absent,references,alpha.alphaId,")), /references from alphaName\.absent, which is not a registry attribute/);
  assert.throws(() => fromBundle(variant("e", "relations.csv", row, "alphaName.alphaId,references,charlie.charlieId,")), /references charlie\.charlieId, but the registry gives alphaName\.alphaId the foreign key alpha\.alphaId/);
  assert.throws(() => fromBundle(variant("f", "relations.csv", row, "alphaName.nameId,references,alpha.alphaId,")), /but the registry gives alphaName\.nameId the foreign key \(none\)\.\(none\)/);
  assert.throws(() => fromBundle(variant("g", "registries/attributes.csv", ",alpha,alphaId,", ",alpha,absent,")), /foreign key alpha\.absent is not a registry attribute/);
  assert.equal(fromBundle(entry("EX-ERD")).elements.length, 7);
});

test("note view on a diagram with containers: the members drawn inside their grouping keep their link hidden", () => {
  const m = { format: "engram-sparx-model/1", root: { name: "Vue", entry: "VUE", fingerprint: FP },
    elements: [{ id: "g", name: "Groupe", type: "Grouping" }, { id: "bo", name: "Objet", type: "BusinessObject" }, { id: "do", name: "Donnée", type: "DataObject" }, { id: "n", name: "Écart", type: "Note", notes: "x" }],
    connectors: [{ id: "member", type: "Aggregation", source: "g", target: "bo" }, { id: "real", type: "Realization", source: "do", target: "bo" }, { id: "nl", type: "Association", source: "n", target: "bo" }],
    diagrams: [{ id: "d", name: "Écarts", kind: "archimate", layout: "note-centred", elements: ["g", "bo", "do", "n"] }] };
  // The container layout takes precedence over the note-centred one: no other diagram shows "member", it is hidden all the same.
  const g = generate(m);
  allOk(g);
  assert.deepEqual(g.plan.diagrams[0].hidden, ["member"]);
  // Without the grouping the note-centred layout applies: "real" is on no other diagram, it stays visible.
  const flat = generate({ ...m, elements: m.elements.slice(1), connectors: m.connectors.slice(1), diagrams: [{ ...m.diagrams[0], elements: ["bo", "do", "n"] }] });
  assert.deepEqual(flat.plan.diagrams[0].hidden, []);
});

test("dependencies: file-backed roots only - in-memory prerequisites are for rehearsal, nested prerequisites are refused", () => {
  const dir = scratch();
  const [setA, setB] = [generate(fromBundle(entry("EX-CONCEPT"))), generate(fromBundle(entry("EX-CONCEPT")), { logFile: true })];
  allOk(setA); allOk(setB);
  assert.equal(setA.plan.fingerprint, setB.plan.fingerprint); // one bundle state, two generations
  assert.notEqual(setA.js, setB.js);
  const refs = [{ entry: "EX-CONCEPT", fingerprint: setA.plan.fingerprint }];
  // Rehearsal: two texts held in memory verify a dependent model - every check runs - but that generation is not published.
  const rehearsed = generate(overlay(), { references: refs, prerequisites: [inMemoryPrerequisite({ entry: "EX-CONCEPT", js: setA.js, xmi: setA.xmi })] });
  allOk(rehearsed);
  assert.ok(rehearsed.results.some((r) => /^mock run \(package selected\)/.test(r.check) && r.ok));
  assert.throws(() => publish(rehearsed, dir), /this generation was verified against in-memory prerequisites \(EX-CONCEPT\): it is a rehearsal and is not published\. Load each prerequisite from its published files \(loadPrerequisite\) and generate again; nothing was written$/);
  assert.ok(!existsSync(dir) || readdirSync(dir).length === 0);
  // In memory, a builder of one generation and the XMI of another agree on entry and fingerprint: accepted for a
  // rehearsal, which is why nothing published may rest on it.
  const crossed = generate(overlay(), { references: refs, prerequisites: [inMemoryPrerequisite({ entry: "EX-CONCEPT", js: setB.js, xmi: setA.xmi })] });
  assert.throws(() => publish(crossed, dir), /it is a rehearsal and is not published/);
  // Published: against the set read from files. Its manifest names the exact generation of what it depends on.
  publish(setA, dir);
  const a = loadPrerequisite(dir, "EX-CONCEPT");
  assert.equal(a.set.requires, undefined); // a root has no "requires"
  const gap = generate(overlay(), { references: refs, prerequisites: [a] });
  allOk(gap);
  publish(gap, dir);
  const manifest = JSON.parse(readFileSync(join(dir, "EX-GAP.set.json"), "utf8"));
  assert.deepEqual(manifest.requires, { "EX-CONCEPT": { fingerprint: a.fingerprint, files: a.set.files } });
  assert.deepEqual(Object.keys(manifest.requires["EX-CONCEPT"].files), ["EX-CONCEPT.model.json", "EX-CONCEPT.js", "EX-CONCEPT.xmi"]);
  assert.equal(manifest.requires["EX-CONCEPT"].files["EX-CONCEPT.js"], sha256(setA.js)); // what the operator compares in step 1b
  // A regenerated prerequisite of the same fingerprint is another generation: the dependent's manifest shows it.
  publish(setB, dir);
  assert.notEqual(loadPrerequisite(dir, "EX-CONCEPT").set.files["EX-CONCEPT.js"], manifest.requires["EX-CONCEPT"].files["EX-CONCEPT.js"]);
  // Nested prerequisites are refused: a dependent model is never a prerequisite, from files or in memory...
  const nested = /nested prerequisites are not supported: EX-GAP is itself a dependent model \(it requires EX-CONCEPT\) and cannot be used as a prerequisite\. Reference only entries that have no prerequisite of their own$/;
  assert.throws(() => loadPrerequisite(dir, "EX-GAP"), nested);
  assert.throws(() => inMemoryPrerequisite({ entry: "EX-GAP", js: gap.js, xmi: gap.xmi }), nested);
  // ... through the CLI as well: a model that references the dependent entry is not generated.
  const top = { format: "engram-sparx-model/1", root: { name: "Vue", entry: "TOP", fingerprint: FP2 }, elements: [{ id: "do-person", name: "Person", type: "DataObject", tags: { engram_id: "EX-GAP/do-person" } }, { id: "x", name: "x", type: "DataObject" }], connectors: [{ id: "l", type: "Association", source: "x", target: "do-person" }], diagrams: [] };
  writeFileSync(join(dir, "top.json"), JSON.stringify(top));
  const before = readdirSync(dir).sort();
  assert.throws(() => main(["emit", join(dir, "top.json"), "--reference", "EX-GAP", "--out", join(dir)]), nested);
  assert.deepEqual(readdirSync(dir).sort(), before);
  // ... and at the verification boundary, whichever of the three says so: the manifest, the builder, the model file.
  const plan = buildPlan(normalize(top).model, { references: [{ entry: "EX-GAP", fingerprint: gap.plan.fingerprint }] });
  const texts = { modelText: readFileSync(join(dir, "EX-GAP.model.json"), "utf8"), js: gap.js, xmi: gap.xmi };
  const checked = (set, t = texts) => verify(plan, "", "", [{ entry: "EX-GAP", ...t, set }]).find((r) => /^prerequisite EX-GAP: /.test(r.check)).detail;
  assert.match(checked(manifest), nested);
  const { requires, ...bare } = manifest;
  assert.match(checked(bare), nested); // "requires" removed from the manifest: the builder and the model file still require EX-CONCEPT
  assert.match(checked({ ...bare, requires: {} }), /nested prerequisites are not supported: EX-GAP is itself a dependent model/);
  // The two declarations taken one at a time, on the artefacts of a real root (EX-CONCEPT), with a manifest that
  // describes the files exactly, so that nothing else can be what refuses them.
  const rootDir = join(dir, "racine");
  mkdirSync(rootDir);
  const rootTexts = { "model.json": readFileSync(join(dir, "EX-CONCEPT.model.json"), "utf8"), js: readFileSync(join(dir, "EX-CONCEPT.js"), "utf8"), xmi: readFileSync(join(dir, "EX-CONCEPT.xmi"), "utf8") };
  const writeRoot = (texts, manifest) => { for (const ext of ["model.json", "js", "xmi"]) writeFileSync(join(rootDir, "EX-CONCEPT." + ext), texts[ext]); writeFileSync(join(rootDir, "EX-CONCEPT.set.json"), JSON.stringify(manifest)); };
  const rootManifest = (texts) => setManifest("EX-CONCEPT", "EX-CONCEPT", setB.plan.fingerprint, texts);
  writeRoot(rootTexts, rootManifest(rootTexts));
  assert.equal(loadPrerequisite(rootDir, "EX-CONCEPT").fingerprint, setB.plan.fingerprint); // the untouched copy loads
  // 1. Only the manifest says it: an empty "requires". Model file, builder and XMI are those of the root.
  writeRoot(rootTexts, { ...rootManifest(rootTexts), requires: {} });
  assert.throws(() => loadPrerequisite(rootDir, "EX-CONCEPT"), /nested prerequisites are not supported: EX-CONCEPT is itself a dependent model \(it requires other sets\) and cannot be used as a prerequisite/);
  // 2. Only the model file says it: a non-empty root.references. The builder and the XMI are unchanged, the manifest
  //    has no "requires" and gives the hash of the edited model file.
  const edited = JSON.parse(rootTexts["model.json"]);
  edited.root.references = [{ entry: "EX-ELSE", fingerprint: FP2 }];
  const withReference = { ...rootTexts, "model.json": JSON.stringify(edited, null, 2) + "\n" };
  writeRoot(withReference, rootManifest(withReference));
  assert.equal(JSON.parse(readFileSync(join(rootDir, "EX-CONCEPT.set.json"), "utf8")).files["EX-CONCEPT.model.json"], sha256(withReference["model.json"]));
  assert.equal(readFileSync(join(rootDir, "EX-CONCEPT.js"), "utf8"), setB.js);
  assert.throws(() => loadPrerequisite(rootDir, "EX-CONCEPT"), /nested prerequisites are not supported: EX-CONCEPT is itself a dependent model \(it requires EX-ELSE\) and cannot be used as a prerequisite/);
  // ... each one refused by verify() as well.
  const asRoot = (texts, set) => verify(gap.plan, gap.js, gap.xmi, [{ entry: "EX-CONCEPT", js: texts.js, xmi: texts.xmi, modelText: texts["model.json"], set }]).find((r) => /^prerequisite EX-CONCEPT: /.test(r.check));
  assert.equal(asRoot(rootTexts, rootManifest(rootTexts)).ok, true);
  assert.match(asRoot(rootTexts, { ...rootManifest(rootTexts), requires: {} }).detail, /nested prerequisites are not supported: EX-CONCEPT is itself a dependent model \(it requires other sets\)/);
  assert.match(asRoot(withReference, rootManifest(withReference)).detail, /nested prerequisites are not supported: EX-CONCEPT is itself a dependent model \(it requires EX-ELSE\)/);
  // A model may depend on several roots, each loaded from its files.
  publish(generate(fromBundle(entry("EX-ERD"))), dir);
  const [rootA, rootB] = [loadPrerequisite(dir, "EX-CONCEPT"), loadPrerequisite(dir, "EX-ERD")];
  const two = overlay();
  two.elements.push({ id: "alpha", package: "pk", name: "alpha", type: "Entity", tags: { engram_id: "EX-ERD/alpha" }, attributes: [] });
  two.connectors.push({ id: "real-2", type: "Realization", source: "do-person", target: "alpha" });
  const both = generate(two, { name: "DEUX", references: [{ entry: "EX-CONCEPT", fingerprint: rootA.fingerprint }, { entry: "EX-ERD", fingerprint: rootB.fingerprint }], prerequisites: [rootA, rootB] });
  allOk(both);
  publish(both, dir);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "DEUX.set.json"), "utf8")).requires, { "EX-CONCEPT": { fingerprint: rootA.fingerprint, files: rootA.set.files }, "EX-ERD": { fingerprint: rootB.fingerprint, files: rootB.set.files } });
});
