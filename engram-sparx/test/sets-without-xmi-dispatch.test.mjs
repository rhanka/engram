// node --test scripts/sparx/test/sets-without-xmi-dispatch.test.mjs
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { assertBuilderShape, rootInventory, setManifest, verify } from "../lib/checks.mjs";
import { parseCsv, toCsv } from "../lib/csv.mjs";
import { fromBundle } from "../lib/from-bundle.mjs";
import { fromViews } from "../lib/from-views.mjs";
import { generate, inMemoryPrerequisite, loadPrerequisite, main } from "../sparx.mjs";
import { plateauViews, rebuild, sysSet } from "./helpers-2.mjs";
import { allOk, entry, publish, quiet, scratch } from "./helpers.mjs";

test("dependent of a set without XMI (M2): absent object, wrong ends; a refusal publishes nothing", async () => {
  const sys = sysSet(), data = assertBuilderShape(sys.js), views = plateauViews();
  const model = fromViews(views).model, fingerprint = sys.plan.fingerprint, references = [{ entry: "EX-APP", fingerprint }];
  const against = (js) => generate(model, { references, prerequisites: [inMemoryPrerequisite({ entry: "EX-APP", js, xmi: null })] });
  const failure = (g) => g.results.filter((r) => !r.ok && /referenced objects are defined/.test(r.check)).map((r) => r.detail);
  allOk(against(sys.js));
  const plan = against(sys.js).plan, hidden = new Set(data.diagrams.flatMap((d) => d.hidden));
  const refEl = plan.elements.find((e) => e.ref && e.type === "ApplicationInterface");
  const refCo = plan.connectors.find((c) => c.ref && c.type === "Composition" && !hidden.has(data.connectors.find((x) => x.tags[0][1] === c.key).id));
  const copy = () => JSON.parse(JSON.stringify(data));
  // An element the root does not create (its engram_id is another one there).
  const noElement = copy(); noElement.elements.find((e) => e.tags[0][1] === refEl.key).tags[0][1] = "elsewhere";
  assert.deepEqual(failure(against(rebuild(noElement))), [`referenced object ${refEl.label} is not created by the builder of EX-APP (a set without XMI)`]);
  // A connector the root does not create.
  const noConnector = copy(); noConnector.connectors = noConnector.connectors.filter((c) => c.tags[0]?.[1] !== refCo.key); noConnector.expect.connectors--; noConnector.expect.tags--;
  assert.deepEqual(failure(against(rebuild(noConnector))), [`referenced object ${refCo.label} is not created by the builder of EX-APP (a set without XMI)`]);
  // The same connector with its ends swapped.
  const swapped = copy(), c = swapped.connectors.find((x) => x.tags[0]?.[1] === refCo.key); [c.src, c.dst] = [c.dst, c.src];
  const from = plan.elements.find((e) => e.id === refCo.src).key, to = plan.elements.find((e) => e.id === refCo.dst).key;
  assert.deepEqual(failure(against(rebuild(swapped))), [`referenced object ${refCo.label} is ArchiMate3::ArchiMate_Composition from ${to} to ${from} in the builder of EX-APP, ArchiMate3::ArchiMate_Composition from ${from} to ${to} expected`]);
  // Through files and the CLI: the wrong ends fail the verification, a root that creates twice fails the loading;
  // either way nothing of the views is written.
  const dir = scratch(), out = join(dir, "out"), empty = join(dir, "layouts");
  mkdirSync(empty);
  publish(sys, out);
  const plant = (js) => {
    writeFileSync(join(out, "EX-APP.js"), js);
    writeFileSync(join(out, "EX-APP.set.json"), JSON.stringify(setManifest("EX-APP", "EX-APP", fingerprint, { "model.json": readFileSync(join(out, "EX-APP.model.json")), js })));
  };
  const run = () => quiet(() => { try { return main(["views", views, "--layouts", empty, "--reference", "EX-APP", "--out", out]); } catch (e) { return e.message; } });
  plant(rebuild(swapped));
  assert.equal(loadPrerequisite(out, "EX-APP").xmi, null);
  assert.equal(await run(), 1);
  assert.deepEqual(readdirSync(out).filter((f) => f.startsWith("plateau-views")), []);
  const double = copy(); double.elements.push({ ...double.elements[0], id: "again" }); double.expect.elements++; double.expect.tags++;
  plant(rebuild(double));
  assert.match(await run(), /regenerate the set \(EX-APP: its builder EX-APP\.js is not a root: the element engram_id \S+ is created twice/);
  assert.deepEqual(readdirSync(out).filter((f) => f.startsWith("plateau-views")), []);
  // The set as generated: published.
  plant(sys.js);
  assert.equal(await run(), 0);
  assert.equal(readdirSync(out).filter((f) => f.startsWith("plateau-views")).length, 3);
});

// Review sparx-views-plateau-f24e7ea round 2 (N4): the end membership of a referenced connector, the hidden links and
// the routes of a root, each refused on its own.
test("sets without XMI (N4): connector ends of the same entry; hidden links and routes a root does not create", () => {
  const sys = sysSet(), data = assertBuilderShape(sys.js);
  const views = fromViews(plateauViews()).model, references = [{ entry: "EX-APP", fingerprint: sys.plan.fingerprint }];
  const prerequisites = [inMemoryPrerequisite({ entry: "EX-APP", js: sys.js, xmi: null })];
  const g = generate(views, { references, prerequisites });
  allOk(g);
  const referenced = (plan) => verify(plan, g.js, null, prerequisites).find((r) => /referenced objects are defined/.test(r.check));
  assert.equal(referenced(g.plan).ok, true);
  const co = g.plan.connectors.find((c) => c.ref && c.owner === "EX-APP");
  const label = (plan, id) => plan.elements.find((e) => e.id === id).label;
  // An end created by this model (a plateau, owned by the views model when EX-MIG is not referenced).
  const created = structuredClone(g.plan), own = created.elements.find((e) => !e.ref);
  created.connectors.find((c) => c.id === co.id).src = own.id;
  assert.deepEqual([referenced(created).ok, referenced(created).detail], [false, `referenced object ${co.label} has the end ${own.label}, which is not an element of EX-APP`]);
  // An end referenced from another entry.
  const other = structuredClone(g.plan), end = other.elements.find((e) => e.id === co.dst);
  end.owner = "EX-MIG";
  assert.deepEqual([referenced(other).ok, referenced(other).detail], [false, `referenced object ${co.label} has the end ${label(other, co.dst)}, which is not an element of EX-APP`]);
  // A root whose diagram hides a link it does not create: refused at loading, before any reference is checked.
  const hidden = JSON.parse(JSON.stringify(data));
  hidden.diagrams[0].hidden.push("ghost"); hidden.expect.hiddenLinks++;
  assert.throws(() => inMemoryPrerequisite({ entry: "EX-APP", js: rebuild(hidden), xmi: null }), /is not a root: diagram dg-archimate hides or routes ghost, which its PLAN does not create/);
  // A route on a link the root does not create (the routes of the views data shape).
  const routed = JSON.parse(JSON.stringify(data));
  routed.diagrams[0].routes = [{ c: data.connectors[0].id, path: "" }, { c: "ghost", path: "" }];
  assert.throws(() => rootInventory(routed), /the builder is not a root: diagram dg-archimate hides or routes ghost, which its PLAN does not create/);
  routed.diagrams[0].routes.pop();
  assert.equal(rootInventory(routed).connectors.size, 34);
});

test("bundle adapter dispatch on the full profile (M1) and a mandatory archimate_type (m1)", () => {
  const dir = scratch();
  // A conceptual bundle that gains an application registry is an ArchiMate profile: every registry is exported.
  cpSync(entry("EX-CONCEPT"), join(dir, "mixed"), { recursive: true });
  const prof = join(dir, "mixed/bundle/profile.yaml"), profile = parseYaml(readFileSync(prof, "utf8"));
  profile.node_types.ApplicationComponent = { registry: "application_components" };
  profile.registries.application_components = { source: "application_components", id_column: "id", label_column: "label", node_type: "ApplicationComponent" };
  writeFileSync(prof, stringifyYaml(profile));
  writeFileSync(join(dir, "mixed/bundle/registries/application_components.csv"), toCsv(["id", "label", "archimate_type", "summary"], [{ id: "ac-1", label: "Composant", archimate_type: "application-component", summary: "" }]));
  const mixed = fromBundle(join(dir, "mixed")), types = (m) => [...new Set(m.elements.map((e) => e.type))];
  assert.deepEqual(types(mixed), ["Grouping", "BusinessObject", "ApplicationComponent"]);
  assert.equal(mixed.elements.length, fromBundle(entry("EX-CONCEPT")).elements.length + 1);
  allOk(generate(mixed));
  // The historical paths keep their entries: EX-CONCEPT conceptual, EX-ERD logical ERD (same model as before).
  assert.deepEqual(types(fromBundle(entry("EX-CONCEPT"))), ["BusinessObject", "Grouping"]);
  assert.deepEqual(types(fromBundle(entry("EX-ERD"))), ["Entity"]);
  // Profiles the historical file detection took for conceptual ones, dropping registries: refused, the types named;
  // EX-ACTORS is an ArchiMate profile since BusinessActor is in the contract (V8 view sets, 2026-12-15).
  const asis = fromBundle(entry("EX-ACTORS"));
  assert.deepEqual(types(asis), ["Grouping", "BusinessActor", "BusinessObject"]);
  const asisSet = generate(asis);
  allOk(asisSet);
  assert.equal(asisSet.xmi, null);
  assert.throws(() => fromBundle(entry("EX-MIXED")), /declares node types this adapter does not cover \(MotivationElement\)/);
  // A registry file outside the profile, a registry of the profile without its file.
  writeFileSync(join(dir, "mixed/bundle/registries/extra.csv"), "id,label\n");
  assert.throws(() => fromBundle(join(dir, "mixed")), /the registry files and bundle\/profile\.yaml disagree \(not in the profile: extra\.csv; missing: none\)/);
  unlinkSync(join(dir, "mixed/bundle/registries/extra.csv"));
  // The link table (docs/specs/entity-links.md) is no registry: skipped by the enumeration, nothing of it exported.
  assert.ok(existsSync(join(dir, "mixed/bundle/registries/links.csv")));
  assert.ok(![...mixed.elements, ...mixed.connectors].some((o) => o.id.startsWith("lien-")));
  unlinkSync(join(dir, "mixed/bundle/registries/application_components.csv"));
  assert.throws(() => fromBundle(join(dir, "mixed")), /not in the profile: none; missing: application_components\.csv/);
  // archimate_type is mandatory in an ArchiMate profile: no column, an empty cell.
  cpSync(entry("EX-APP"), join(dir, "sys"), { recursive: true });
  const ifs = join(dir, "sys/bundle/registries/application_interfaces.csv"), rows = parseCsv(readFileSync(ifs, "utf8"));
  const columns = Object.keys(rows[0]);
  writeFileSync(ifs, toCsv(columns.filter((k) => k !== "archimate_type"), rows));
  assert.throws(() => fromBundle(join(dir, "sys")), /registry application_interfaces: bundle\/registries\/application_interfaces\.csv has no archimate_type column/);
  writeFileSync(ifs, toCsv(columns, rows.map((r, i) => (i ? r : { ...r, archimate_type: "" }))));
  assert.throws(() => fromBundle(join(dir, "sys")), /if-\S+: archimate_type \(empty\) in the registry of ApplicationInterface/);
});
