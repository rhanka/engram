// node --test scripts/sparx/test/view-set-ownership.test.mjs
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { runInMock, verify } from "../lib/checks.mjs";
import { createEaMock } from "../lib/ea-mock.mjs";
import { emitXmi } from "../lib/emit-xmi.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { fromViews } from "../lib/from-views.mjs";
import { normalize } from "../lib/model.mjs";
import { buildPlan, guid } from "../lib/plan.mjs";
import { generate, inMemoryPrerequisite, loadPrerequisite } from "../sparx.mjs";
import { viewDossier } from "./helpers-2.mjs";
import { allOk, entry, publish, sample, scratch } from "./helpers.mjs";

test("view set: what no referenced entry provides is owned by the view model; a relation bound to a referenced entry is only found there", () => {
  const dir = scratch(), views = join(dir, "dossier", "views"), other = join(dir, "autre", "views");
  mkdirSync(views, { recursive: true }); mkdirSync(other, { recursive: true });
  const ind = { id: "alpha", type: "BusinessObject", name: "Alpha", parent: null, engram: { entry: "EX-CONCEPT", id: "bo-alpha" } };
  const ide = { id: "identite", type: "BusinessObject", name: "Bravo", parent: null, engram: { entry: "EX-CONCEPT", id: "bo-bravo" } };
  const per = { id: "person", type: "DataObject", name: "Person", parent: null, engram: { entry: "EX-GAP-B", id: "it-person" } };
  const real = { id: "real-01-person-alpha", type: "Realization", source: "person", target: "alpha", engram: { entry: "EX-GAP-B", id: "real-01" } };
  const viewOf = (...relations) => { writeFileSync(join(views, "v.json"), JSON.stringify({ id: "v", title: "Vue", elements: [ind, ide, per], relations })); return fromViews(views).model; };
  const own = generate(fromBundle(entry("EX-CONCEPT")));
  const references = [{ entry: "EX-CONCEPT", fingerprint: own.plan.fingerprint }];
  const prerequisites = [inMemoryPrerequisite({ entry: "EX-CONCEPT", js: own.js, xmi: own.xmi })];
  // Accepted: a mapping relation bound to an entry that has no import, from its element to a referenced one. Both
  // are owned by the view model: GUID of the view model over "<entry>/<id>", engram_id "<entry>/<id>" (the binding).
  const g = generate(viewOf(real), { references, prerequisites });
  allOk(g);
  const c = g.plan.connectors.find((x) => x.id === "real-01-person-alpha"), p = g.plan.elements.find((x) => x.id === "person");
  assert.deepEqual([c.owner, c.ref, c.src, c.dst, c.guid, c.tags], ["EX-GAP-B", false, "person", "alpha", guid("dossier", "connector", "EX-GAP-B/real-01"), [["engram_id", "EX-GAP-B/real-01"]]]);
  assert.deepEqual([p.ref, p.guid, p.tags], [false, guid("dossier", "element", "EX-GAP-B/it-person"), [["engram_id", "EX-GAP-B/it-person"]]]);
  // Two view models that bind the same foreign relation (and element) never claim one identity: distinct GUIDs.
  writeFileSync(join(other, "v.json"), readFileSync(join(views, "v.json")));
  const second = generate(fromViews(other).model, { references, prerequisites });
  allOk(second);
  const c2 = second.plan.connectors.find((x) => x.id === "real-01-person-alpha"), p2 = second.plan.elements.find((x) => x.id === "person");
  assert.deepEqual([c2.guid, c2.tags, p2.guid], [guid("autre", "connector", "EX-GAP-B/real-01"), c.tags, guid("autre", "element", "EX-GAP-B/it-person")]);
  assert.ok(c2.guid !== c.guid && p2.guid !== p.guid);
  assert.ok(!second.plan.connectors.some((x) => g.plan.connectors.some((y) => y.guid === x.guid && !x.ref)) && !second.plan.elements.some((x) => !x.ref && g.plan.elements.some((y) => y.guid === x.guid)));
  assert.deepEqual([g.plan.expect.connectors, g.plan.expect.refConnectors, g.plan.expect.refElements], [1, 0, 2]);
  const mock = createEaMock({});
  runInMock(own.js, { mock });
  mock.mark();
  assert.match(runInMock(g.js, { mock }).verdict, /^engram-sparx RESULT: OK - dossier /);
  const made = mock.saved.connectors.filter((x) => x.TaggedValues.all[0]?.$db.Value === "EX-GAP-B/real-01");
  const alpha = mock.saved.elements.find((x) => x.Name === "Alpha");
  assert.deepEqual([made.length, made[0]?.SupplierID], [1, alpha.ElementID]); // created once, onto the EX-CONCEPT element
  // Refused: a relation bound to a referenced entry that its import does not have - never created here.
  const absent = generate(viewOf({ id: "absent", type: "Association", source: "identite", target: "alpha", engram: { entry: "EX-CONCEPT", id: "r-absent" } }), { references, prerequisites });
  assert.ok(absent.results.some((r) => !r.ok && /PREREQUISITE MISSING: connector absent of EX-CONCEPT found 0 time/.test(r.detail)));
  assert.ok(absent.results.some((r) => !r.ok && /referenced object .* \(EX-CONCEPT\/r-absent\) is not defined inside the root package of the prerequisite XMI of EX-CONCEPT/.test(r.detail)));
  // Refused: a relation bound to a referenced entry with one end elsewhere.
  assert.throws(() => generate(viewOf({ ...real, engram: { entry: "EX-CONCEPT", id: "real-01" } }), { references }), /connector real-01-person-alpha: owner entry EX-CONCEPT does not own both its ends \(person of EX-GAP-B, alpha of EX-CONCEPT\)/);
  // Refused (R-B): a relation between two referenced elements bound to an entry that is not referenced - it would be
  // the view model's own, new - or to the view model itself.
  assert.throws(() => generate(viewOf({ id: "x", type: "Association", source: "identite", target: "alpha", engram: { entry: "EX-GAP-B", id: "r-x" } }), { references }), /connector x is new but both its ends \(identite, alpha\) are referenced elements/);
  assert.throws(() => generate(viewOf({ id: "x", type: "Association", source: "identite", target: "alpha", engram: { entry: "dossier", id: "r-x" } }), { references }), /connector x is new but both its ends \(identite, alpha\) are referenced elements/);
});

test("XMI: a views model is refused (the JS builder is its import path); the three existing kinds keep their XMI", () => {
  const { views, dir } = viewDossier();
  const g = generate(fromViews(views).model);
  allOk(g);
  assert.equal(g.xmi, null);
  assert.deepEqual(g.plan.xmiUnsupported, ["model ownership (root.ownership)", "the element types ApplicationComponent, ApplicationFunction", "the relationship types Flow, Access", "explicit diagram membership (nesting, connectors)"]);
  assert.throws(() => emitXmi(g.plan), /the XMI export does not implement model ownership \(root\.ownership\); .*: use the JS builder \(dossier\.js\) for this model/);
  assert.ok(g.results.some((r) => r.ok && /^no XMI for this model \(model ownership/.test(r.check)));
  assert.ok(!g.results.some((r) => /^xmi /.test(r.check)));
  // A plan the XMI emitter implements may not go without its XMI.
  const own = generate(fromBundle(entry("EX-CONCEPT")));
  assert.deepEqual(own.plan.xmiUnsupported, []);
  assert.ok(verify(own.plan, own.js, null).some((r) => !r.ok && /the plan is one the XMI emitter implements: its XMI is missing/.test(r.detail)));
  // Each feature of the views alone is enough to refuse the XMI.
  const one = (change) => { const m = sample(); change(m); return buildPlan(normalize(m).model, {}).xmiUnsupported; };
  assert.equal(one((m) => { m.root.ownership = "model"; }).length, 1);
  assert.equal(one((m) => { m.diagrams[0].connectors = []; }).length, 1);
  // Publication: three files, the manifest lists two; a <name>.xmi of an earlier generation stops it, named, kept.
  const out = join(dir, "out");
  publish(g, out);
  assert.deepEqual(readdirSync(out).sort(), ["dossier.js", "dossier.model.json", "dossier.set.json"]);
  writeFileSync(join(out, "dossier.xmi"), "old");
  assert.throws(() => publish(g, out), /dossier\.xmi is left from an earlier generation, and this generation has no XMI .*: delete it and run again; nothing was written/);
  assert.equal(readFileSync(join(out, "dossier.xmi"), "utf8"), "old");
  unlinkSync(join(out, "dossier.xmi"));
  // A views set is not a prerequisite.
  assert.throws(() => loadPrerequisite(out, "dossier"), /reference dossier: .*dossier\.model\.json is a views model \(root\.ownership\), which has no XMI and is not a prerequisite/);
});

test("view set refusals: unknown element type, conflicting bindings, malformed layouts, a layout outside its directory", () => {
  const { views, layouts, view, nodes, writeView, writeLayout, dir } = viewDossier();
  // Unknown element type: refused by the model, by name.
  writeView({ ...view, elements: [...view.elements, { id: "x", type: "Location", name: "X", parent: null }] });
  assert.throws(() => generate(fromViews(views).model), /element x: unknown type Location/);
  // Conflicting bindings: one view relation id bound to two identities in two views; one identity under two view
  // relation ids; one element bound in a view and unbound in another.
  const second = (v) => writeFileSync(join(views, "autre.json"), JSON.stringify(v));
  const bound = (entry, id) => ({ ...view, relations: [{ ...view.relations[0], engram: { entry, id } }, view.relations[1]] });
  writeView(bound("O-X", "r-1")); second({ ...bound("O-X", "r-2"), id: "autre" });
  assert.throws(() => fromViews(views), /flux\.json: relation flow is bound to O-X\/r-1 here and to O-X\/r-2 in another view/);
  writeView(bound("O-X", "r-1")); second({ ...bound("O-X", "r-1"), id: "autre", relations: [{ ...view.relations[0], id: "flow-y", engram: { entry: "O-X", id: "r-1" } }] });
  assert.throws(() => fromViews(views), /relation O-X\/r-1 is declared differently in two views/);
  writeView({ ...view, elements: view.elements.map((e) => (e.id === "do" ? { ...e, engram: { entry: "O-X", id: "do-1" } } : e)) }); second({ ...view, id: "autre" });
  assert.throws(() => fromViews(views), /element do is declared differently in two views/);
  unlinkSync(join(views, "autre.json")); writeView(view);
  // Malformed layouts, each refused on its own.
  const badLayout = (layout, pattern) => { writeLayout(layout); assert.throws(() => fromViews(views, { layouts }), pattern); };
  badLayout([], /a layout is \{ id: "flux", width, height, nodes/);
  badLayout({ id: "flux", nodes: {} }, /a layout is \{ id: "flux"/);
  badLayout({ id: "flux", nodes: [null, ...nodes] }, /nodes must place each element of the view once/);
  badLayout({ id: "flux", nodes, edges: {} }, /edges must be \[\{ id, points/);
  badLayout({ id: "flux", nodes, edges: [{ id: "flow", points: [[0, 0], ["a", 1]] }] }, /edges must be \[\{ id, points/);
  writeFileSync(join(layouts, "flux.layout.json"), "{");
  assert.throws(() => fromViews(views, { layouts }), /flux\.layout\.json: not JSON/);
  unlinkSync(join(layouts, "flux.layout.json"));
  // Containment after path resolution: a view id that leads out of the layout directory, or a layout that is a link.
  writeView({ ...view, id: "../escape" });
  writeFileSync(join(dir, "escape.layout.json"), JSON.stringify({ id: "../escape", nodes }));
  assert.throws(() => fromViews(views, { layouts }), /flux\.json: view id "\.\.\/escape" would read the layout .*escape\.layout\.json, outside the layout directory/);
  writeView(view);
  writeFileSync(join(dir, "elsewhere.json"), JSON.stringify({ id: "flux", nodes }));
  symlinkSync(join(dir, "elsewhere.json"), join(layouts, "flux.layout.json"));
  assert.throws(() => fromViews(views, { layouts }), /flux\.layout\.json: a layout is a regular file directly in the layout directory .*\(a symbolic link is refused, dangling or not\)/);
  unlinkSync(join(layouts, "flux.layout.json"));
  // A dangling link is not an absent layout: refused too.
  symlinkSync(join(dir, "nowhere.json"), join(layouts, "flux.layout.json"));
  assert.throws(() => fromViews(views, { layouts }), /flux\.layout\.json: a layout is a regular file directly in the layout directory .*\(a symbolic link is refused, dangling or not\)/);
  unlinkSync(join(layouts, "flux.layout.json"));
  // Every file read is listed, views and resolved layouts: the command line hands them all to the output checks.
  writeLayout({ id: "flux", nodes });
  assert.deepEqual(fromViews(views, { layouts }).files, [join(views, "flux.json"), join(layouts, "flux.layout.json")]);
});
