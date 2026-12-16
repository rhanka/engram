// node --test scripts/sparx/test/root-sets-without-xmi.test.mjs
import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { assertBuilderShape, builderRuntime, rootInventory, xmiMissingTypes } from "../lib/checks.mjs";
import { HEAD, NECK, RELEASED_RUNTIMES, RUNTIME, TAIL } from "../lib/emit-builder.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { fromViews } from "../lib/from-views.mjs";
import { generate, inMemoryPrerequisite, loadPrerequisite, main } from "../sparx.mjs";
import { rebuild, sysSet } from "./helpers-2.mjs";
import { FP, allOk, count, entry, publish, quiet, scratch } from "./helpers.mjs";

// The plateau views (views/plateau-views, compiled by scripts/views-gen.mjs) and the two entries they bind:
// EX-APP (application profile) and EX-MIG (implementation and migration profile).
test("bundle adapter, ArchiMate profiles: EX-APP and EX-MIG; a set without XMI by construction", () => {
  const sys = fromBundle(entry("EX-APP"));
  const types = (m) => Object.entries(m.elements.reduce((n, e) => ({ ...n, [e.type]: (n[e.type] ?? 0) + 1 }), {}));
  assert.deepEqual(types(sys), [["Grouping", 3], ["ApplicationComponent", 12], ["ApplicationInterface", 3], ["DataObject", 8], ["BusinessObject", 4]]);
  assert.deepEqual([sys.connectors.length, sys.diagrams.map((d) => [d.id, d.elements.length])], [34, [["dg-archimate", 30]]]);
  // The access mode stays in the note, as the registry writes it.
  const access = sys.connectors.filter((c) => c.type === "Access");
  assert.ok(access.length > 0 && access.every((c) => c.accessMode === undefined) && access.some((c) => c.notes.includes("access = write")));
  const g = generate(sys);
  allOk(g);
  assert.equal(g.xmi, null);
  assert.deepEqual(g.plan.xmiUnsupported, ["the element types ApplicationComponent, ApplicationInterface", "the relationship types Flow, Serving, Access"]);
  assert.equal(g.plan.views, false); // a bundle plan: the plain runtime
  assert.ok(g.results.some((r) => r.ok && /^no XMI for this model \(the element types ApplicationComponent, ApplicationInterface; the relationship types /.test(r.check)));
  // Implementation and migration: the five node types; the deliverable realizes the plateau (the relation keeps its id).
  const mig = fromBundle(entry("EX-MIG"));
  assert.deepEqual(types(mig), [["Plateau", 4], ["Gap", 3], ["Deliverable", 6], ["ImplementationEvent", 4], ["WorkPackage", 10]]);
  assert.equal(mig.connectors.length, 22); // cross_relations.csv is not exported
  assert.deepEqual(mig.connectors.filter((c) => c.id === "r-pl-first-dlv-analysis").map((c) => [c.source, c.type, c.target]), [["dlv-analysis", "Realization", "pl-first"]]);
  const m = generate(mig);
  allOk(m);
  assert.equal(m.xmi, null);
  // The aggregation it replaced is what the table refuses.
  const aggregated = { ...mig, connectors: mig.connectors.map((c) => (c.id === "r-pl-first-dlv-analysis" ? { ...c, type: "Aggregation", source: "pl-first", target: "dlv-analysis" } : c)) };
  assert.throws(() => generate(aggregated), /connector r-pl-first-dlv-analysis: ArchiMate 3\.2 does not allow Aggregation from Plateau to Deliverable/);
  // What the adapter refuses: a row whose archimate_type contradicts its registry, a relation type it does not know.
  const dir = scratch();
  cpSync(entry("EX-APP"), join(dir, "a"), { recursive: true });
  const ifs = join(dir, "a/bundle/registries/application_interfaces.csv");
  writeFileSync(ifs, readFileSync(ifs, "utf8").replace(",application-interface,", ",application-component,"));
  assert.throws(() => fromBundle(join(dir, "a")), /not an ArchiMate profile this adapter covers:\n- if-\S+: archimate_type application-component in the registry of ApplicationInterface/);
  cpSync(entry("EX-MIG"), join(dir, "b"), { recursive: true });
  const rel = join(dir, "b/bundle/relations.csv");
  writeFileSync(rel, readFileSync(rel, "utf8").replace(",triggering,", ",influence,"));
  assert.throws(() => fromBundle(join(dir, "b")), /unsupported relation types: r-\S+ \(influence\)/);
});

test("plateau views: --reference resolves EX-APP and EX-MIG; sets without XMI as prerequisites", async () => {
  const dir = scratch(), out = join(dir, "out"), empty = join(dir, "layouts");
  mkdirSync(empty);
  const views = fileURLToPath(new URL("./fixtures/plateau-views", import.meta.url));
  const sys = generate(fromBundle(entry("EX-APP")));
  publish(sys, out);
  assert.deepEqual(readdirSync(out).sort(), ["EX-APP.js", "EX-APP.model.json", "EX-APP.set.json"]);
  const loaded = loadPrerequisite(out, "EX-APP");
  assert.equal(loaded.xmi, null);
  assert.deepEqual(Object.keys(loaded.set.files), ["EX-APP.model.json", "EX-APP.js"]);
  // The CLI command of the plateau views: every bound object of EX-APP is referenced, the rest owned by the model.
  assert.equal(await quiet(() => main(["views", views, "--layouts", empty, "--reference", "EX-APP", "--out", out])), 0);
  const model = JSON.parse(readFileSync(join(out, "plateau-views.model.json"), "utf8"));
  assert.equal(model.root.ownership, "model");
  assert.deepEqual(model.root.references.map((r) => r.entry), ["EX-APP"]);
  const v = generate(fromViews(views, { layouts: empty }).model, { references: [{ entry: "EX-APP", fingerprint: loaded.fingerprint }], prerequisites: [loaded] });
  allOk(v);
  const e = v.plan.expect;
  assert.deepEqual([e.elements, e.refElements, e.connectors, e.refConnectors, e.diagrams, e.diagramObjects], [7, 17, 9, 22, 6, 34]);
  // What stays owned by the views model is the migration content: plateaus, gaps and their relations.
  assert.deepEqual([...new Set(v.plan.elements.filter((x) => !x.ref).map((x) => `${x.owner} ${x.type}`))].sort(), ["EX-MIG Gap", "EX-MIG Plateau"]);
  assert.ok(v.plan.elements.filter((x) => !x.ref).every((x) => x.tags[0][1] === `EX-MIG/${x.key}`));
  assert.ok(v.results.some((r) => r.ok && /or created by the builder of an owner set without XMI$/.test(r.check)));
  // An XMI next to a set without XMI is not of its generation; an XMI-capable set without its XMI is incomplete.
  writeFileSync(join(out, "EX-APP.xmi"), "<xmi/>");
  assert.throws(() => loadPrerequisite(out, "EX-APP"), /regenerate the set \(EX-APP: an XMI \(EX-APP\.xmi\), although the plan of its builder uses ApplicationComponent, .*which the XMI emitter does not implement/);
  unlinkSync(join(out, "EX-APP.xmi"));
  const ind = generate(fromBundle(entry("EX-CONCEPT")));
  assert.throws(() => inMemoryPrerequisite({ entry: "EX-CONCEPT", js: ind.js, xmi: null }), /regenerate the set \(EX-CONCEPT: no XMI \(EX-CONCEPT\.xmi\), and the plan of its builder is one the XMI emitter implements\)/);
  // A referenced object must be what the builder of the set without XMI creates: same creation type, same ends.
  const retyped = fromViews(views, { layouts: empty }).model;
  retyped.elements.find((x) => x.type === "ApplicationInterface").type = "ApplicationComponent";
  const wrong = generate(retyped, { references: [{ entry: "EX-APP", fingerprint: loaded.fingerprint }], prerequisites: [inMemoryPrerequisite({ entry: "EX-APP", js: sys.js, xmi: null })] });
  assert.match(wrong.results.find((r) => !r.ok).detail, /referenced object EX-APP\/if-\S+ is created as ArchiMate3::ArchiMate_ApplicationInterface by the builder of EX-APP, ArchiMate3::ArchiMate_ApplicationComponent expected/);
  // A dependent that has an XMI cannot reference a set without XMI: its XMI would point at objects no XMI defines.
  const role = sys.model.elements.find((x) => x.type === "BusinessObject");
  const emitted = { format: "engram-sparx-model/1", root: { name: "E", entry: "E", fingerprint: FP }, elements: [{ id: "mine", name: "Mien", type: "BusinessObject" }, { id: role.id, name: role.name, type: "BusinessObject", tags: { engram_id: `EX-APP/${role.id}` } }], connectors: [{ id: "c1", type: "Association", source: "mine", target: role.id }], diagrams: [] };
  const dependent = generate(emitted, { references: [{ entry: "EX-APP", fingerprint: loaded.fingerprint }], prerequisites: [loaded] });
  assert.notEqual(dependent.xmi, null);
  assert.match(dependent.results.find((r) => !r.ok).detail, /the prerequisite EX-APP has no XMI: the XMI of this model would point at objects no XMI defines/);
  // Both entries referenced, the reference option repeated: the views model creates its 9 diagrams only.
  publish(generate(fromBundle(entry("EX-MIG"))), out);
  const mig = loadPrerequisite(out, "EX-MIG");
  assert.equal(mig.xmi, null);
  assert.equal(await quiet(() => main(["views", views, "--layouts", empty, "--reference", "EX-APP", "--reference", "EX-MIG", "--out", out])), 0);
  assert.deepEqual(JSON.parse(readFileSync(join(out, "plateau-views.model.json"), "utf8")).root.references.map((r) => r.entry), ["EX-APP", "EX-MIG"]);
  const both = generate(fromViews(views, { layouts: empty }).model, { references: [{ entry: "EX-APP", fingerprint: loaded.fingerprint }, { entry: "EX-MIG", fingerprint: mig.fingerprint }], prerequisites: [loaded, mig] });
  allOk(both);
  const b = both.plan.expect;
  assert.deepEqual([b.elements, b.refElements, b.connectors, b.refConnectors, b.diagrams, b.diagramObjects], [0, 24, 0, 31, 6, 34]);
  assert.deepEqual([count(both.plan.elements, (x) => x.owner === "EX-MIG"), count(both.plan.connectors, (x) => x.owner === "EX-MIG")], [7, 9]);
});

test("root sets without XMI (B1): the root PLAN is validated whatever needs says; a views builder needs its XMI", () => {
  const sys = sysSet(), data = assertBuilderShape(sys.js);
  const inventory = rootInventory(data);
  assert.deepEqual([inventory.elements.size, inventory.connectors.size, inventory.byId.size], [30, 34, 30]);
  const copy = () => JSON.parse(JSON.stringify(data));
  const refused = (d, pattern) => assert.throws(() => inMemoryPrerequisite({ entry: "EX-APP", js: rebuild(d), xmi: null }), pattern);
  // The engram_id names are guaranteed by the closed schema of every builder (assertExecutable): another tag name, two
  // tags on a model connector, a tag on a note link are refused before any PLAN is used.
  const renamed = copy(); renamed.elements[0].tags[0][0] = "other_id";
  assert.throws(() => assertBuilderShape(rebuild(renamed)), /PLAN\.elements\[0\]\.tags\[0\] is not an engram_id tagged value/);
  const twice = copy(); twice.connectors[0].tags.push(["engram_id", "x"]);
  assert.throws(() => assertBuilderShape(rebuild(twice)), /does not carry exactly one engram_id/);
  // References, with an empty needs: refused, elements or connectors.
  const refs = copy(); refs.refs.push({ id: "x", entry: "EX-CONCEPT", key: "bo-alpha" });
  assert.deepEqual(refs.needs, []);
  refused(refs, /is not a root: its PLAN references 1 element\(s\) and 0 connector\(s\) and needs 0 entries; a root creates everything it holds/);
  const refConnectors = copy(); refConnectors.refConnectors.push({ id: "y", entry: "EX-CONCEPT", src: data.elements[0].id, dst: data.elements[1].id, key: "r-1", eaType: "ArchiMate3::ArchiMate_Flow", base: ["Dependency"], stereotype: "ArchiMate_Flow", srcAgg: 0, dstAgg: 0 });
  refused(refConnectors, /references 0 element\(s\) and 1 connector\(s\)/);
  // The types that decide "no XMI" are those of the creations only: a referenced flow does not count.
  assert.deepEqual(xmiMissingTypes({ elements: [{ eaType: "ArchiMate3::ArchiMate_BusinessObject" }], connectors: [{ eaType: "ArchiMate3::ArchiMate_Association" }], refs: [], refConnectors: [{ eaType: "ArchiMate3::ArchiMate_Flow" }] }), []);
  assert.deepEqual(xmiMissingTypes(data), ["ApplicationComponent", "ApplicationInterface", "Flow", "Serving", "Access"]);
  // One creation per engram_id, unique ids, resolved ends, counts that are the arrays'.
  const double = copy(); double.elements.push({ ...double.elements[5], id: "copy-of-5" }); double.expect.elements++; double.expect.tags++;
  refused(double, new RegExp(`the element engram_id ${data.elements[5].tags[0][1]} is created twice \\(${data.elements[5].id}, copy-of-5\\)`));
  const doubleConnector = copy(); doubleConnector.connectors.push({ ...doubleConnector.connectors[3], id: "copy-of-c3" }); doubleConnector.expect.connectors++; doubleConnector.expect.tags++;
  refused(doubleConnector, /the connector engram_id \S+ is created twice/);
  const sameId = copy(); sameId.connectors[0].id = sameId.elements[0].id;
  refused(sameId, new RegExp(`the id ${data.elements[0].id} is given twice in its PLAN`));
  const dangling = copy(); dangling.connectors[0].src = "ghost";
  refused(dangling, /connector \S+ has the end ghost, which its PLAN does not create/);
  const shown = copy(); shown.diagrams[0].objects[0].e = "ghost";
  refused(shown, /diagram dg-archimate shows ghost, which its PLAN does not create/);
  const counted = copy(); counted.expect.connectors++;
  refused(counted, /its PLAN expects 35 connectors, its arrays hold 34/);
  // A builder of the views runtime is never a set without XMI (nor would one of a released runtime be).
  const views = generate({ format: "engram-sparx-model/1", root: { name: "V", entry: "V", fingerprint: FP }, elements: [{ id: "a", name: "A", type: "ApplicationComponent" }, { id: "b", name: "B", type: "ApplicationComponent" }], connectors: [{ id: "f", type: "Flow", source: "a", target: "b" }], diagrams: [{ id: "d", name: "D", kind: "archimate", elements: ["a", "b"], nesting: {}, connectors: ["f"] }] });
  allOk(views);
  assert.deepEqual([builderRuntime(views.js), views.xmi], ["views", null]);
  assert.throws(() => inMemoryPrerequisite({ entry: "V", js: views.js, xmi: null }), /regenerate the set \(V: no XMI \(V\.xmi\), and its builder carries the views runtime: only a plain bundle or emit plan may have no XMI\)/);
  // The roots that have an XMI pass the same root validation.
  const ind = generate(fromBundle(entry("EX-CONCEPT")));
  assert.equal(rootInventory(assertBuilderShape(ind.js)).elements.size, 12);
  assert.equal(inMemoryPrerequisite({ entry: "EX-CONCEPT", js: ind.js, xmi: ind.xmi }).entry, "EX-CONCEPT");
});
