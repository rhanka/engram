// node --test scripts/sparx/test/view-set.test.mjs
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { assertBuilderShape, runInMock } from "../lib/checks.mjs";
import { createEaMock } from "../lib/ea-mock.mjs";
import { HEAD, NECK, RUNTIME, RUNTIME_VIEWS, TAIL, asciiLiteral } from "../lib/emit-builder.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { fromViews } from "../lib/from-views.mjs";
import { normalize } from "../lib/model.mjs";
import { buildPlan, guid } from "../lib/plan.mjs";
import { generate, loadPrerequisite, main } from "../sparx.mjs";
import { allOk, count, entry, publish, quiet, scratch } from "./helpers.mjs";

test("view set: one model, one diagram per view, engram bindings reference what an imported entry owns", async () => {
  const dir = scratch(), views = join(dir, "dossier", "views"), layouts = join(dir, "layouts"), out = join(dir, "out");
  mkdirSync(views, { recursive: true }); mkdirSync(layouts);
  const el = (id, type, name, parent = null, engram) => ({ id, type, name, parent, ...(engram ? { engram } : {}) });
  const write = (name, view) => writeFileSync(join(views, name + ".json"), JSON.stringify(view, null, 1));
  const conceptuel = { id: "conceptuel", title: "Modèle conceptuel", elements: [
    el("z", "Grouping", "Zone"), el("alpha", "BusinessObject", "Alpha", "z", { entry: "EX-CONCEPT", id: "bo-alpha" }), el("identite", "BusinessObject", "Bravo", "z", { entry: "EX-CONCEPT", id: "bo-bravo" }),
    el("do-person", "DataObject", "Person", null, { entry: "EX-B", id: "it-person" }), el("gap-1", "Gap", "Écart 1")],
    relations: [
      { id: "association-alpha--bravo", type: "Association", source: "alpha", target: "identite", label: "holds", engram: { entry: "EX-CONCEPT", id: "r-alpha-bravo" } },
      { id: "real", type: "Realization", source: "do-person", target: "alpha" }, { id: "gap-link", type: "Association", source: "gap-1", target: "do-person" }] };
  const flux = { id: "flux", title: "Les flux", elements: [
    el("z", "Grouping", "Zone"), el("ac", "ApplicationComponent", "Core", "z"), el("af", "ApplicationFunction", "Standardisation"), el("do-person", "DataObject", "Person", "z", { entry: "EX-B", id: "it-person" }), el("gap-1", "Gap", "Écart 1", "z")],
    relations: [{ id: "flow", type: "Flow", source: "ac", target: "af", label: "Messages" }, { id: "acc", type: "Access", source: "af", target: "do-person", accessMode: "write" }] };
  write("conceptuel", conceptuel); write("flux", flux);
  const { model, warnings, files } = fromViews(views);
  assert.deepEqual([model.root.name, model.root.entry, warnings, files.length], ["dossier", "dossier", [], 2]);
  assert.match(model.root.fingerprint, /^sha256:[0-9a-f]{64}$/);
  assert.equal(fromViews(views).model.root.fingerprint, model.root.fingerprint); // the views, by name and content, are the state
  // Shared by id across views: 7 elements, 5 relations; one diagram per view with its own nesting and relations.
  assert.deepEqual(model.elements.map((e) => e.id), ["z", "alpha", "identite", "do-person", "gap-1", "ac", "af"]);
  assert.deepEqual(model.elements.map((e) => e.tags.engram_id ?? null), [null, "EX-CONCEPT/bo-alpha", "EX-CONCEPT/bo-bravo", "EX-B/it-person", null, null, null]);
  // The model id of a connector is its view relation id; a bound one carries its owner's id as engramId.
  assert.deepEqual(model.connectors.map((c) => [c.id, c.entry ?? "", c.accessMode ?? ""]), [["association-alpha--bravo", "EX-CONCEPT", ""], ["real", "", ""], ["gap-link", "", ""], ["flow", "", ""], ["acc", "", "write"]]);
  assert.deepEqual(model.diagrams.map((d) => [d.id, d.name, d.elements.length, d.nesting, d.connectors]), [
    ["conceptuel", "Modèle conceptuel", 5, { alpha: "z", identite: "z" }, ["association-alpha--bravo", "real", "gap-link"]],
    ["flux", "Les flux", 5, { ac: "z", "do-person": "z", "gap-1": "z" }, ["flow", "acc"]]]);
  // Against the EX-CONCEPT import: its two objects and their link are referenced under the shared GUIDs, not re-created;
  // the object of an entry that has no import is owned by the view model (its GUID), tagged "<entry>/<id>" (its
  // binding); the rest belongs to the view model under its view id.
  const own = generate(fromBundle(entry("EX-CONCEPT")));
  publish(own, out);
  const prerequisite = loadPrerequisite(out, "EX-CONCEPT");
  const g = generate(model, { references: [{ entry: "EX-CONCEPT", fingerprint: prerequisite.fingerprint }], prerequisites: [prerequisite] });
  allOk(g);
  const e = Object.fromEntries(g.plan.elements.map((x) => [x.id, x])), c = Object.fromEntries(g.plan.connectors.map((x) => [x.id, x]));
  assert.deepEqual([e.alpha.ref, e.alpha.guid, e.identite.ref, c["association-alpha--bravo"].ref, c["association-alpha--bravo"].guid, c["association-alpha--bravo"].key], [true, guid("EX-CONCEPT", "element", "bo-alpha"), true, true, guid("EX-CONCEPT", "connector", "r-alpha-bravo"), "r-alpha-bravo"]);
  assert.equal(model.connectors[0].engramId, "r-alpha-bravo");
  assert.deepEqual([e["do-person"].ref, e["do-person"].tags, e["do-person"].guid], [false, [["engram_id", "EX-B/it-person"]], guid("dossier", "element", "EX-B/it-person")]);
  assert.equal(model.root.ownership, "model");
  assert.deepEqual([e.z.tags, e.ac.guid, c.real.owner, c.flow.tags], [[["engram_id", "z"]], guid("dossier", "element", "ac"), "dossier", [["engram_id", "flow"]]]);
  assert.deepEqual([g.plan.expect.elements, g.plan.expect.refElements, g.plan.expect.connectors, g.plan.expect.refConnectors, g.plan.expect.diagrams, g.plan.expect.diagramObjects], [5, 2, 4, 1, 2, 10]);
  const mock = createEaMock({});
  runInMock(own.js, { mock });
  const alpha = mock.saved.elements.find((x) => x.Name === "Alpha");
  mock.mark();
  assert.match(runInMock(g.js, { mock }).verdict, /^engram-sparx RESULT: OK - dossier /);
  assert.equal(count(mock.saved.elements, (x) => x.Name === "Alpha"), 1);
  assert.equal(count(mock.since("diagramObjects"), (o) => o.$db.ElementID === alpha.ElementID), 1); // the EX-CONCEPT element, on the view
  // Without the import the builder stops, as for any model with a prerequisite.
  assert.match(runInMock(g.js, {}).verdict, /PREREQUISITE MISSING: no import of EX-CONCEPT/);
  // An unbound link between two referenced elements is the view model's (no owner is inferred from its ends): new,
  // so refused by R-B at planning. Bound to the referenced entry and absent from its import, it is not found there.
  write("flux", { ...flux, elements: [...flux.elements, el("alpha", "BusinessObject", "Alpha", null, { entry: "EX-CONCEPT", id: "bo-alpha" }), el("identite", "BusinessObject", "Bravo", null, { entry: "EX-CONCEPT", id: "bo-bravo" })], relations: [...flux.relations, { id: "inconnu", type: "Association", source: "identite", target: "alpha" }] });
  assert.throws(() => generate(fromViews(views).model, { references: [{ entry: "EX-CONCEPT", fingerprint: prerequisite.fingerprint }], prerequisites: [prerequisite] }), /connector inconnu is new but both its ends \(identite, alpha\) are referenced elements/);
  write("flux", flux);
  // Refused: one id declared differently in two views, a malformed binding, a view that is not one, a repeated view id.
  const refusedSet = (change, pattern) => { change(); assert.throws(() => fromViews(views), pattern); write("conceptuel", conceptuel); write("flux", flux); };
  refusedSet(() => write("flux", { ...flux, elements: flux.elements.map((x) => (x.id === "gap-1" ? { ...x, name: "Autre écart" } : x)) }), /element gap-1 is declared differently in two views/);
  refusedSet(() => write("flux", { ...flux, elements: flux.elements.map((x) => (x.id === "do-person" ? { ...x, engram: undefined } : x)) }), /element do-person is declared differently in two views/);
  refusedSet(() => write("flux", { ...flux, relations: [...flux.relations, { ...conceptuel.relations[1], target: "gap-1" }] }), /relation real is declared differently in two views/);
  refusedSet(() => write("flux", { ...flux, elements: [...flux.elements, el("x", "Gap", "x", null, { entry: "EX-CONCEPT" })] }), /flux\.json: element x: engram must be \{ entry, id \}/);
  refusedSet(() => write("flux", { id: "flux", elements: {} }), /flux\.json: a view is \{ id, title, elements: \[\], relations: \[\] \}/);
  refusedSet(() => write("zz", { ...flux }), /zz\.json: view id flux is used twice/);
  unlinkSync(join(views, "zz.json"));
  assert.throws(() => fromViews(join(dir, "layouts")), /no view \(\*\.json\)/);
  assert.throws(() => generate({ ...model, connectors: [...model.connectors, { id: "bad", type: "Access", source: "do-person", target: "af" }] }), /connector bad: ArchiMate 3\.2 does not allow Access from DataObject to ApplicationFunction/);
  // Positions given by a layout file are used, scaled; a view without one gets a computed layout.
  const nodes = [["z", 0, 0, 800, 400], ["ac", 40, 80, 200, 100], ["do-person", 300, 80, 200, 100], ["gap-1", 560, 80, 200, 100], ["af", 0, 500, 200, 100]].map(([id, x, y, w, h]) => ({ id, x, y, w, h }));
  writeFileSync(join(layouts, "flux.layout.json"), JSON.stringify({ id: "flux", width: 800, height: 600, nodes, edges: [{ id: "flow", points: [[240, 130], [270.4, 130], [270.4, 460], [100, 460], [100, 500]] }, { id: "acc", points: [{ x: 200, y: 550 }, { x: 400, y: 180 }] }] }));
  const placed = fromViews(views, { layouts, scale: 0.5 });
  assert.deepEqual(placed.warnings, []);
  // edges: the line of each relation, scaled like the nodes; a route is its bend points, y negative downwards as EA
  // writes it, and a straight line (two points) is not routed.
  assert.deepEqual(placed.model.diagrams[1].routes, [{ id: "flow", points: [[120, 65], [135.2, 65], [135.2, 230], [50, 230], [50, 250]] }, { id: "acc", points: [[100, 275], [200, 90]] }]);
  const routedPlan = buildPlan(normalize(placed.model).model, { references: [{ entry: "EX-CONCEPT", fingerprint: prerequisite.fingerprint }] });
  assert.deepEqual(routedPlan.diagrams.map((d) => d.routes), [[], [{ c: "flow", path: "135:-65;135:-230;50:-230;" }]]);
  assert.deepEqual([placed.model.diagrams[0].positions, placed.model.diagrams[1].positions.find((p) => p.id === "ac"), placed.files.length], [undefined, { id: "ac", x: 20, y: 40, w: 100, h: 50 }, 3]);
  const laid = buildPlan(normalize(placed.model).model, { references: [{ entry: "EX-CONCEPT", fingerprint: prerequisite.fingerprint }] }).diagrams[1].objects;
  assert.deepEqual(laid.find((o) => o.e === "ac"), { e: "ac", l: 20, r: 120, t: 40, b: 90, z: laid.find((o) => o.e === "ac").z });
  assert.ok(laid.find((o) => o.e === "ac").z < laid.find((o) => o.e === "z").z && laid[0].e === "z");
  const badLayout = (layout, pattern) => { writeFileSync(join(layouts, "flux.layout.json"), JSON.stringify(layout)); assert.throws(() => fromViews(views, { layouts }), pattern); };
  badLayout({ id: "flux", nodes: nodes.slice(1) }, /flux\.layout\.json: nodes must place each element of the view once \(missing: z; not in the view: none\)/);
  badLayout({ id: "flux", nodes: [...nodes, { id: "ailleurs", x: 0, y: 0, w: 1, h: 1 }] }, /missing: none; not in the view: ailleurs/);
  badLayout({ id: "autre", nodes }, /flux\.layout\.json: a layout is \{ id: "flux", width, height, nodes/);
  badLayout({ id: "flux", nodes: nodes.map((n) => ({ ...n, w: -1 })) }, /each node needs x, y >= 0 and w, h > 0/);
  badLayout({ id: "flux", nodes, edges: [{ id: "flow" }] }, /edges must be \[\{ id, points: \[\[x, y\], \.\.\.\] \}\] with two points or more/);
  assert.throws(() => fromViews(views, { layouts, scale: 0 }), /layout scale 0 is not a positive number/);
  writeFileSync(join(layouts, "flux.layout.json"), JSON.stringify({ id: "flux", width: 800, height: 600, nodes }));
  // A plan that routes connectors gets the routing builder: the plain runtime plus one block, and "routes" on every
  // diagram of its data. A plan without routes gets the plain builder, byte for byte.
  const bends = [[240, 130], [270.4, 130], [270.4, 460], [100, 460], [100, 500]];
  writeFileSync(join(layouts, "flux.layout.json"), JSON.stringify({ id: "flux", width: 800, height: 600, nodes, edges: [{ id: "flow", points: bends }] }));
  const routed = generate(fromViews(views, { layouts }).model, { references: [{ entry: "EX-CONCEPT", fingerprint: prerequisite.fingerprint }], prerequisites: [prerequisite] });
  allOk(routed);
  // Every plan of views takes the views runtime, routes or not; the bundle and emit plans keep the plain one.
  assert.ok(routed.js.endsWith(NECK + RUNTIME_VIEWS + TAIL) && !routed.js.endsWith(NECK + RUNTIME + TAIL) && g.js.endsWith(NECK + RUNTIME_VIEWS + TAIL) && own.js.endsWith(NECK + RUNTIME + TAIL));
  const [before, after] = RUNTIME.split("    put(hiddenById, g.id, []);\n");
  // The plain runtime, plus one block; in it, a hidden link reuses the link the diagram already holds.
  const hiddenAdd = '          var dl = dg.DiagramLinks.AddNew("", "");\n          dl.ConnectorID = get(conIdById, g.hidden[j]);\n';
  assert.ok(RUNTIME_VIEWS.startsWith(before) && RUNTIME_VIEWS.endsWith(after.replace(hiddenAdd, "          var dl = linkOf(dg, get(conIdById, g.hidden[j]));\n")) && after.includes(hiddenAdd) && RUNTIME_VIEWS.length > RUNTIME.length);
  assert.deepEqual(assertBuilderShape(routed.js).diagrams.map((d) => d.routes), [[], [{ c: "flow", path: "270:-130;270:-460;100:-460;" }]]);
  assert.deepEqual(assertBuilderShape(g.js).diagrams.map((d) => d.routes), [[], []]);
  assert.ok(!("routes" in assertBuilderShape(own.js).diagrams[0]));
  const world = createEaMock({});
  runInMock(own.js, { mock: world });
  world.mark();
  const ran = runInMock(routed.js, { mock: world });
  assert.match(ran.verdict, /^engram-sparx RESULT: OK - dossier - 0 error\(s\), 0 warning\(s\)/);
  const flowId = world.saved.connectors.find((x) => x.TaggedValues.all[0]?.$db.Value === "flow").ConnectorID;
  assert.deepEqual(world.since("diagramLinks").filter((l) => l.$db.Path !== "").map((l) => [l.$diagram.Name, l.$db.ConnectorID, l.$db.Path, l.$db.LineStyle, l.$db.IsHidden]), [["Les flux", flowId, "270:-130;270:-460;100:-460;", 3, false]]);
  assert.ok(world.output.some((l) => /diagram 'Les flux': 1 routed link\(s\) of 1, read back \(cosmetic\)/.test(l)));
  // Cosmetic: a route EA refuses is a warning, the import is complete.
  const refusing = createEaMock({ failUpdate: (kind, o) => kind === "diagramLinks" && o.Path !== "" });
  runInMock(own.js, { mock: refusing });
  const warned = runInMock(routed.js, { mock: refusing });
  assert.match(warned.verdict, /^engram-sparx RESULT: OK - dossier - 0 error\(s\), 1 warning\(s\)/);
  assert.ok(refusing.output.some((l) => /WARN  \[route-link\] flux\/flow: Update\(\) returned false for diagram link path/.test(l)));
  // The two builders do not mix: routes in the data of the plain one, or the plain data under the views runtime, are refused.
  const plainData = assertBuilderShape(own.js), routedData = assertBuilderShape(routed.js);
  const wrapped = (data, runtime) => HEAD + asciiLiteral(data) + NECK + runtime + TAIL;
  assert.throws(() => assertBuilderShape(wrapped(routedData, RUNTIME)), /PLAN\.diagrams\[0\] has the keys \[.*routes\]/);
  assert.throws(() => assertBuilderShape(wrapped(plainData, RUNTIME_VIEWS)), /PLAN\.diagrams\[0\] has the keys/);
  assert.throws(() => assertBuilderShape(wrapped({ ...routedData, diagrams: routedData.diagrams.map((d) => ({ ...d, routes: d.routes.map((r) => ({ ...r, path: "1:2;x" })) })) }, RUNTIME_VIEWS)), /route of flow is not "x:y;" points/);
  // Refused in a layout: an edge that is not a relation of the view, or listed twice; in a model: a route without
  // positions, of a connector the diagram does not show, or with fewer than two points.
  badLayout({ id: "flux", nodes, edges: [{ id: "real", points: [[0, 0], [1, 1]] }] }, /each edge must be a relation of the view, once \(not relations of the view: real\)/);
  badLayout({ id: "flux", nodes, edges: [{ id: "flow", points: [[0, 0], [1, 1]] }, { id: "flow", points: [[0, 0], [1, 1]] }] }, /each edge must be a relation of the view, once/);
  badLayout({ id: "flux", nodes, edges: [{ id: "flow", points: [[0, 0]] }] }, /edges must be \[\{ id, points: \[\[x, y\], \.\.\.\] \}\] with two points or more/);
  const routedModel = fromViews(views).model;
  const badRoute = (change, pattern) => { const x = JSON.parse(JSON.stringify(routedModel)); change(x.diagrams[1]); assert.throws(() => normalize(x), pattern); };
  badRoute((d) => { d.routes = [{ id: "flow", points: [[0, 0], [1, 1]] }]; }, /diagram flux: routes need positions/);
  badRoute((d) => { d.positions = nodes; d.routes = [{ id: "real", points: [[0, 0], [1, 1]] }]; }, /diagram flux: route of real, which is not a connector shown on the diagram/);
  badRoute((d) => { d.positions = nodes; d.routes = [{ id: "flow", points: [[0, 0]] }]; }, /diagram flux: route of flow is not two or more \[x, y\] points/);
  badRoute((d) => { d.positions = nodes; d.routes = [{ id: "flow", points: [[0, 0], [1, 1]] }, { id: "flow", points: [[0, 0], [1, 1]] }]; }, /diagram flux: a connector is routed twice/);
  writeFileSync(join(layouts, "flux.layout.json"), JSON.stringify({ id: "flux", width: 800, height: 600, nodes, edges: [{ id: "flow", points: bends }] }));
  // The command line: views -> a set of three files (no XMI: the views features are not implemented by the XMI
  // emitter, the JS builder is the import path), against the prerequisite in the output directory.
  assert.equal(await quiet(() => main(["views", views, "--reference", "EX-CONCEPT", "--layouts", layouts, "--out", out])), 0);
  assert.deepEqual(readdirSync(out).filter((n) => n.startsWith("dossier.")).sort(), ["dossier.js", "dossier.model.json", "dossier.set.json"]);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(out, "dossier.set.json"), "utf8")).files), ["dossier.model.json", "dossier.js"]);
  const manifest = JSON.parse(readFileSync(join(out, "dossier.set.json"), "utf8"));
  assert.deepEqual([manifest.entry, manifest.fingerprint, Object.keys(manifest.requires)], ["dossier", placed.model.root.fingerprint, ["EX-CONCEPT"]]);
  assert.deepEqual(JSON.parse(readFileSync(join(out, "dossier.model.json"), "utf8")).diagrams[1].positions.length, 5);
  // The views and the layouts are inputs: the output directory may not sit inside either.
  assert.throws(() => main(["views", views, "--out", join(views, "out")]), /is inside the input/);
  assert.throws(() => main(["views", views, "--layouts", layouts, "--out", join(layouts, "out")]), /is inside the input/);
});
