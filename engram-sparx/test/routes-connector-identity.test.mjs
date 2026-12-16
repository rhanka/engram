// node --test scripts/sparx/test/routes-connector-identity.test.mjs
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { assertBuilderShape, runInMock } from "../lib/checks.mjs";
import { createEaMock } from "../lib/ea-mock.mjs";
import { HEAD, NECK, RUNTIME, RUNTIME_VIEWS, TAIL, asciiLiteral } from "../lib/emit-builder.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { fromViews } from "../lib/from-views.mjs";
import { normalize } from "../lib/model.mjs";
import { assertConnectorIdentities, buildPlan, guid } from "../lib/plan.mjs";
import { generate } from "../sparx.mjs";
import { viewDossier } from "./helpers-2.mjs";
import { FP, FP2, allOk, entry, pair } from "./helpers.mjs";

test("routes: an asymmetric routed connector read back after Refresh; links reused; malformed routing builders refused", () => {
  const { views, layouts, nodes, writeLayout } = viewDossier();
  // Asymmetric bend points: a mirrored or transposed path would not read back as written.
  writeLayout({ id: "flux", nodes, edges: [{ id: "flow", points: [[120, 30], [137, 30], [137, 95], [251, 95], [251, 230], [300, 230]] }, { id: "acc", points: [[300, 260], [60, 400]] }] });
  const g = generate(fromViews(views, { layouts }).model);
  allOk(g);
  const path = "137:-30;137:-95;251:-95;251:-230;";
  assert.deepEqual(g.plan.diagrams[0].routes, [{ c: "flow", path }]);
  const mock = createEaMock({});
  const { verdict } = runInMock(g.js, { mock });
  assert.match(verdict, /^engram-sparx RESULT: OK - dossier - 0 error\(s\), 0 warning\(s\)/);
  assert.ok(mock.output.some((l) => /diagram 'Les flux': 1 routed link\(s\) of 1, read back \(cosmetic\)/.test(l)));
  // After reopening (a fresh diagram, Refresh): the stored path is the one written, on the flow connector.
  const flowId = mock.saved.connectors.find((x) => x.TaggedValues.all[0].$db.Value === "flow").ConnectorID;
  const fresh = mock.globals.Repository.GetDiagramByID(mock.saved.diagrams[0].DiagramID).DiagramLinks;
  fresh.Refresh();
  assert.deepEqual(Array.from({ length: fresh.Count }, (_, i) => fresh.GetAt(i)).map((l) => [l.ConnectorID, l.Path, l.LineStyle]), [[flowId, path, 3]]);
  // A repository that stores another path (mirrored here) is reported by the read-back, as a warning (cosmetic).
  const mirrored = createEaMock({ persist: (kind, state) => (kind === "diagramLinks" && state.Path ? { ...state, Path: state.Path.replace(/:-/g, ":") } : state) });
  const r = runInMock(g.js, { mock: mirrored });
  assert.match(r.verdict, /^engram-sparx RESULT: OK - dossier - 0 error\(s\), 1 warning\(s\)/);
  assert.ok(mirrored.output.some((l) => /WARN  \[route-readback\] flux\/flow: the diagram holds the path '137:30;137:95;251:95;251:230;' with LineStyle 3, expected the path '137:-30;/.test(l)));
  assert.ok(mirrored.output.some((l) => /0 routed link\(s\) of 1, read back/.test(l)));
  // A repository that already holds a link per connector shown: the routed link reuses it, no second link is made.
  const auto = createEaMock({ autoLinks: true });
  assert.match(runInMock(g.js, { mock: auto }).verdict, /^engram-sparx RESULT: OK - dossier - 0 error\(s\), 0 warning\(s\)/);
  const links = auto.saved.diagramLinks.filter((l) => !l.$deleted).map((l) => l.$db);
  assert.equal(links.length, new Set(links.map((l) => l.ConnectorID)).size);
  assert.deepEqual(links.filter((l) => l.Path !== "").map((l) => [l.ConnectorID, l.Path]), [[flowId, path]]);
  // m1: the routing builder refuses a route twice, of an unknown connector, with an end off the diagram, or hidden.
  const data = assertBuilderShape(g.js);
  const wrapped = (change) => { const d = JSON.parse(JSON.stringify(data)); change(d.diagrams[0], d); return HEAD + asciiLiteral(d) + NECK + RUNTIME_VIEWS + TAIL; };
  assert.throws(() => assertBuilderShape(wrapped((d) => { d.routes.push({ ...d.routes[0] }); })), /PLAN data: PLAN\.diagrams flux routes a connector twice/);
  assert.throws(() => assertBuilderShape(wrapped((d) => { d.routes[0].c = "nope"; })), /route of nope, which is not a connector of the plan/);
  assert.throws(() => assertBuilderShape(wrapped((d) => { d.objects = d.objects.filter((o) => o.e !== "ac"); })), /route of flow, whose two ends are not both on the diagram/);
  assert.throws(() => assertBuilderShape(wrapped((d) => { d.hidden.push("flow"); })), /route of flow, a connector the diagram hides/);
});

test("views builders reuse the diagram links a repository already holds, with routes or without; legacy builders unchanged", () => {
  const { views, layouts, view, nodes, writeLayout } = viewDossier();
  // A second view lists the flow only: the access is hidden there.
  writeFileSync(join(views, "partiel.json"), JSON.stringify({ ...view, id: "partiel", title: "Partiel", relations: [view.relations[0]] }));
  const run = (g) => {
    const mock = createEaMock({ autoLinks: true });
    const { verdict } = runInMock(g.js, { mock });
    const idOf = (id) => mock.saved.connectors.find((x) => x.TaggedValues.all[0].$db.Value === id).ConnectorID;
    const links = (name) => mock.saved.diagramLinks.filter((l) => !l.$deleted && l.$diagram.Name === name).map((l) => l.$db);
    return { verdict, mock, idOf, links };
  };
  for (const withRoutes of [false, true]) {
    if (withRoutes) writeLayout({ id: "partiel", nodes, edges: [{ id: "flow", points: [[120, 30], [200, 30], [200, 230], [300, 230]] }] }, "partiel.layout.json");
    const g = generate(fromViews(views, { layouts }).model);
    allOk(g);
    assert.ok(g.js.endsWith(NECK + RUNTIME_VIEWS + TAIL), "a views builder, routes or not");
    assert.equal(g.plan.diagrams.find((d) => d.id === "partiel").routes.length, withRoutes ? 1 : 0);
    const { verdict, idOf, links } = run(g);
    assert.match(verdict, /^engram-sparx RESULT: OK - dossier - 0 error\(s\), 0 warning\(s\)/, String(withRoutes));
    // One link per connector on each diagram: the hidden access and the routed flow reuse the link the repository made.
    for (const name of ["Les flux", "Partiel"]) assert.equal(links(name).length, new Set(links(name).map((l) => l.ConnectorID)).size, name);
    assert.deepEqual(links("Partiel").map((l) => [l.ConnectorID, l.IsHidden, l.Path !== ""]).sort(), [[idOf("flow"), false, withRoutes], [idOf("acc"), true, false]].sort());
    assert.deepEqual(links("Les flux").filter((l) => l.IsHidden), []);
  }
  // The builders of the bundle and emit paths keep the plain runtime, byte for byte.
  assert.ok(generate(fromBundle(entry("EX-CONCEPT"))).js.endsWith(NECK + RUNTIME + TAIL));
});

test("routing read-back checks the path and the line style", () => {
  const { views, layouts, nodes, writeLayout } = viewDossier();
  writeLayout({ id: "flux", nodes, edges: [{ id: "flow", points: [[120, 30], [137, 30], [137, 95], [300, 230]] }] });
  const g = generate(fromViews(views, { layouts }).model);
  const plain = createEaMock({ persist: (kind, state) => (kind === "diagramLinks" && state.Path ? { ...state, LineStyle: 0 } : state) });
  const r = runInMock(g.js, { mock: plain });
  assert.match(r.verdict, /^engram-sparx RESULT: OK - dossier - 0 error\(s\), 1 warning\(s\)/);
  assert.ok(plain.output.some((l) => /WARN  \[route-readback\] flux\/flow: the diagram holds the path '137:-30;137:-95;' with LineStyle 0, expected the path '137:-30;137:-95;' with LineStyle 3/.test(l)));
  assert.ok(plain.output.some((l) => /0 routed link\(s\) of 1, read back/.test(l)));
});

test("view relations are indexed by (entry, id): one id under two entries is two connectors", () => {
  const { views, view } = viewDossier();
  const flowX = { ...view.relations[0], id: "flow-x", engram: { entry: "O-X", id: "r-1" } };
  const flowY = { ...view.relations[0], id: "flow-y", engram: { entry: "O-Y", id: "r-1" } };
  writeFileSync(join(views, "flux.json"), JSON.stringify({ ...view, relations: [flowX, flowY, view.relations[1]] }));
  const { model } = fromViews(views);
  assert.deepEqual(model.connectors.map((c) => [c.id, c.entry ?? "", c.engramId ?? ""]), [["flow-x", "O-X", "r-1"], ["flow-y", "O-Y", "r-1"], ["acc", "", ""]]);
  const g = generate(model);
  allOk(g);
  const c = Object.fromEntries(g.plan.connectors.map((x) => [x.id, x]));
  assert.deepEqual([c["flow-x"].guid, c["flow-x"].tags, c["flow-y"].guid, c["flow-y"].tags], [guid("dossier", "connector", "O-X/r-1"), [["engram_id", "O-X/r-1"]], guid("dossier", "connector", "O-Y/r-1"), [["engram_id", "O-Y/r-1"]]]);
  assert.deepEqual(g.plan.diagrams[0].hidden, []);
  // Still refused: one identity under two view ids, and an engramId that is not an id.
  writeFileSync(join(views, "flux.json"), JSON.stringify({ ...view, relations: [flowX, { ...flowY, engram: flowX.engram }] }));
  assert.throws(() => fromViews(views), /relation O-X\/r-1 is declared differently in two views/);
  assert.throws(() => normalize({ ...model, connectors: [{ ...model.connectors[0], engramId: "a/b" }] }), /connector flow-x: engramId "a\/b" is not a non-empty id without "\/"/);
});

test("connector identity: unique once ownership is resolved, across created and referenced connectors", () => {
  // Views path: an unbound relation r-1 and a relation bound to the view model's own entry under that id are two
  // view relations (two keys in the adapter) but one identity once the owner is resolved: refused, both named.
  const { views, view } = viewDossier();
  const r1 = { ...view.relations[0], id: "r-1" }, alias = (entry) => ({ ...view.relations[0], id: "alias", engram: { entry, id: "r-1" } });
  const relations = (...list) => { writeFileSync(join(views, "flux.json"), JSON.stringify({ ...view, relations: [...list, view.relations[1]] })); return fromViews(views).model; };
  assert.throws(() => generate(relations(r1, alias("dossier"))), /connector identity collision: view relation r-1 \(created by dossier\) and view relation alias \(created by dossier\) resolve to the same identity dossier\/r-1; one identity is one connector/);
  // The root entry overridden (--entry): the collision follows the effective entry, not the dossier name.
  assert.throws(() => generate(relations(r1, alias("O-OVR")), { entry: "O-OVR" }), /connector identity collision: view relation r-1 \(created by O-OVR\) and view relation alias \(created by O-OVR\) resolve to the same identity O-OVR\/r-1/);
  // Distinct identities are accepted: bound to the dossier name under an overridden entry, alias is a foreign binding
  // owned by the model ("dossier/r-1"); bound to another entry, likewise.
  for (const [model, options, seed] of [[relations(r1, alias("dossier")), { entry: "O-OVR" }, ["O-OVR", "dossier/r-1"]], [relations(r1, alias("O-X")), {}, ["dossier", "O-X/r-1"]]]) {
    const g = generate(model, options);
    allOk(g);
    const c = Object.fromEntries(g.plan.connectors.map((x) => [x.id, x]));
    assert.deepEqual([c["r-1"].guid, c["r-1"].tags, c.alias.guid, c.alias.tags], [guid(g.plan.entry, "connector", "r-1"), [["engram_id", "r-1"]], guid(seed[0], "connector", seed[1]), [["engram_id", seed[1]]]]);
  }
  // Direct model input: an engramId equal to another connector's id under the same owner, the root entry given by
  // root.entry or overridden.
  const pair = (second, root = {}) => ({ format: "engram-sparx-model/1", root: { name: "T", fingerprint: FP, ...root }, elements: [{ id: "s", name: "S", type: "BusinessObject" }, { id: "t", name: "T", type: "BusinessObject" }],
    connectors: [{ id: "r-1", type: "Association", source: "s", target: "t" }, { id: "alias", type: "Association", source: "s", target: "t", ...second }], diagrams: [] });
  assert.throws(() => generate(pair({ engramId: "r-1" })), /connector identity collision: connector r-1 \(created by T\) and connector alias \(created by T\) resolve to the same identity T\/r-1/);
  assert.throws(() => generate(pair({ entry: "O-ROOT", engramId: "r-1" }, { entry: "O-ROOT" })), /connector r-1 \(created by O-ROOT\) and connector alias \(created by O-ROOT\) resolve to the same identity O-ROOT\/r-1/);
  assert.throws(() => generate(pair({ entry: "O-OVR", engramId: "r-1" }), { entry: "O-OVR" }), /resolve to the same identity O-OVR\/r-1/);
  allOk(generate(pair({ engramId: "r-2" })));
  allOk(generate(pair({ engramId: "r-2" }), { entry: "O-OVR" }));
  // Two connectors resolving to one identity of a referenced import: refused, both named as referenced.
  const refs = [{ entry: "EX-CONCEPT", fingerprint: FP2 }];
  const bound = { entry: "EX-CONCEPT", engramId: "r-alpha-bravo", type: "Association", source: "ind", target: "ide" };
  const referencing = (...connectors) => normalize({ format: "engram-sparx-model/1", root: { name: "T", fingerprint: FP }, elements: [{ id: "ind", name: "Alpha", type: "BusinessObject", tags: { engram_id: "EX-CONCEPT/bo-alpha" } }, { id: "ide", name: "Bravo", type: "BusinessObject", tags: { engram_id: "EX-CONCEPT/bo-bravo" } }], connectors, diagrams: [] }).model;
  assert.throws(() => buildPlan(referencing({ id: "a", ...bound }, { id: "b", ...bound }), { references: refs }), /connector identity collision: connector a \(referenced, found in the import of EX-CONCEPT\) and connector b \(referenced, found in the import of EX-CONCEPT\) resolve to the same identity EX-CONCEPT\/r-alpha-bravo/);
  assert.equal(buildPlan(referencing({ id: "a", ...bound }), { references: refs }).connectors[0].ref, true);
  // A created connector and a referenced one: the resolution never makes them meet (an owner that is referenced makes
  // the connector referenced; a created one is seeded and read in this model's import), so the guard is shown on
  // resolved identities directly - each face refused, and the same bare engram_id in two imports accepted.
  const created = { id: "flow-own", owner: "EX-CONCEPT", key: "r-1", ref: false, seed: ["dossier", "EX-CONCEPT/r-1"], engramId: "EX-CONCEPT/r-1" };
  const referenced = { id: "flow-ref", owner: "EX-CONCEPT", key: "r-1", ref: true, seed: ["EX-CONCEPT", "r-1"], engramId: "r-1" };
  assert.throws(() => assertConnectorIdentities([referenced, created], "dossier", "view relation"), /connector identity collision: view relation flow-ref \(referenced, found in the import of EX-CONCEPT\) and view relation flow-own \(created by dossier\) resolve to the same identity EX-CONCEPT\/r-1/);
  assert.throws(() => assertConnectorIdentities([referenced, { ...created, owner: "dossier", seed: ["EX-CONCEPT", "r-1"] }], "dossier"), /resolve to the same GUID seed \["EX-CONCEPT","connector","r-1"\]/);
  assert.throws(() => assertConnectorIdentities([referenced, { ...created, owner: "dossier", key: "EX-CONCEPT-r-1" }], "dossier"), /connector flow-ref \(referenced, found in the import of EX-CONCEPT\) and connector flow-own \(created by dossier\) resolve to the same engram_id EX-CONCEPT\/r-1/);
  const own = { id: "r-1", owner: "dossier", key: "r-1", ref: false, seed: ["dossier", "r-1"], engramId: "r-1" };
  assert.doesNotThrow(() => assertConnectorIdentities([referenced, own, { ...created, id: "flow-x", owner: "O-X", seed: ["dossier", "O-X/r-1"], engramId: "O-X/r-1" }], "dossier"));
  // A note link carries no engram_id: compared on its identity and GUID seed only.
  assert.doesNotThrow(() => assertConnectorIdentities([own, { id: "n", owner: "dossier", key: "n", ref: false, seed: ["dossier", "n"], engramId: null }], "dossier"));
});
