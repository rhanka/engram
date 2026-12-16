#!/usr/bin/env node
// @ts-check
// Builds the synthetic test fixtures of the loader from the parameters below: invented ids, names, counts and shapes,
// derived from nothing else. Rewrites test/fixtures/ entirely; run it, then the tests, after a change of parameters.
//   node tools/gen-fixtures.mjs
// Coverage kept: every node type of the bundle adapter's profiles, every relation type, groupings with members,
// foreign keys, sets without XMI, a mixed profile the adapter refuses, and a view set that binds two entries with
// objects drawn in several views.
import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { toCsv } from "../lib/csv.mjs";
import { ARCHIMATE_RELATIONS } from "../lib/model-contract.mjs";
import { archimateRule } from "../lib/model-ea.mjs";

const OUT = resolve(fileURLToPath(new URL("../test/fixtures", import.meta.url)));
const NAMES = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliett", "Kilo", "Lima", "Mike", "November"];
const kebab = (type) => type.replace(/[A-Z]/g, (c, i) => (i ? "-" : "") + c.toLowerCase());
const rows = (prefix, n, type, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${String.fromCharCode(97 + i)}`, label: `${NAMES[(i + from) % NAMES.length]} ${type}`, type }));

// Conceptual profile: business objects, three groupings, associations (one derived) and compositions. Specialization is
// covered by the tests on a copy, the root of EX-CONCEPT carries none.
const CONCEPT = {
  objects: ["alpha", "bravo", "charlie", "echo", "delta", "context", "foxtrot", "golf", "hotel"],
  groupings: { first: ["alpha", "bravo", "charlie"], second: ["echo", "delta", "context"], third: ["foxtrot", "golf", "hotel"] },
  relations: [["alpha", "association", "bravo", "r-alpha-bravo", "holds", "1", "1"], ["alpha", "association", "charlie", "r-alpha-charlie", "reaches", "1", "0..*"],
    ["alpha", "association", "delta", "r-alpha-delta", "belongs to", "0..*", "0..1"], ["delta", "association", "echo", "r-delta-echo", "relates", "1", "1..*"],
    ["context", "association", "alpha", "r-context-alpha", "qualifies", "0..*", "1", "true"], ["alpha", "composition", "foxtrot", "r-alpha-foxtrot", "has", "", ""],
    ["charlie", "composition", "golf", "r-charlie-golf", "has", "", ""], ["hotel", "association", "alpha", "r-hotel-alpha", "", "", ""]],
};
// Logical ERD profile: entity -> [attributes]; an attribute "x>entity" is a foreign key to the first attribute of entity.
const ERD = {
  alpha: ["alphaId", "birthDate", "givenName", "active"], alphaName: ["nameId", "alphaId>alpha", "value"], charlie: ["charlieId", "alphaId>alpha", "kind"],
  charlieAddress: ["charlieId>charlie", "line", "postcode"], delta: ["deltaId", "alphaId>alpha", "startDate"], echo: ["echoId", "deltaId>delta", "amount"], foxtrot: ["foxtrotId", "echoId>echo"],
};
const TYPES = ["string", "date", "code", "boolean", "integer"];
// Application profile: registries and counts; relations as [type, source prefix + letters, target].
const APP = { application_components: ["sys", 12, "ApplicationComponent"], application_interfaces: ["if", 3, "ApplicationInterface"], data_objects: ["do", 8, "DataObject"], sector_roles: ["role", 4, "BusinessObject"], groupings: ["grp", 3, "Grouping"] };
const APP_RELATIONS = [["flow", "sys-a", "sys-b"], ["flow", "sys-b", "sys-c"], ["flow", "sys-c", "sys-d"], ["flow", "sys-a", "sys-e"], ["flow", "sys-e", "sys-f"], ["flow", "sys-g", "sys-a"],
  ["serving", "sys-d", "sys-a"], ["serving", "sys-h", "sys-b"], ["serving", "sys-i", "sys-c"], ["serving", "sys-j", "sys-e"],
  ["access", "sys-a", "do-a", "write"], ["access", "sys-b", "do-b", "read"], ["access", "sys-c", "do-c", "read/write"], ["access", "sys-k", "do-d", "read"], ["access", "sys-l", "do-e", "write"],
  ["composition", "sys-a", "sys-k"], ["realization", "sys-k", "if-c"], ["composition", "sys-b", "if-a"], ["composition", "sys-c", "if-b"],
  ...["a", "b", "c", "d"].map((x) => ["aggregation", "grp-a", `sys-${x}`]), ...["e", "f", "g", "h"].map((x) => ["aggregation", "grp-b", `sys-${x}`]), ...["i", "j"].map((x) => ["aggregation", "grp-c", `sys-${x}`]),
  ["association", "sys-a", "do-f"], ["association", "sys-d", "if-c"], ["association", "sys-e", "role-a"], ["association", "sys-f", "role-b"], ["association", "sys-g", "do-g"]];
// Implementation and migration profile.
const MIG = { plateaus: ["pl", 4, "Plateau"], gaps: ["gap", 3, "Gap"], deliverables: ["dlv", 6, "Deliverable"], implementation_events: ["evt", 4, "ImplementationEvent"], work_packages: ["wp", 10, "WorkPackage"] };
const MIG_RELATIONS = [["triggering", "pl-a", "pl-b"], ["triggering", "pl-b", "pl-c"], ["triggering", "pl-c", "pl-d"],
  ...[["gap-a", "pl-a"], ["gap-a", "pl-b"], ["gap-b", "pl-b"], ["gap-b", "pl-c"], ["gap-c", "pl-c"], ["gap-c", "pl-d"]].map(([s, t]) => ["association", s, t]),
  ["realization", "dlv-analysis", "pl-first", "r-pl-first-dlv-analysis"], ...["b", "c", "d", "e"].map((x, i) => ["realization", `wp-${x}`, `dlv-${"bcde"[i]}`]),
  ["triggering", "evt-a", "wp-a"], ["triggering", "evt-b", "wp-c"], ["triggering", "wp-a", "wp-b"], ["triggering", "wp-c", "wp-d"], ["triggering", "wp-e", "evt-c"],
  ["composition", "wp-f", "wp-g"], ["composition", "wp-f", "wp-h"], ["aggregation", "wp-i", "wp-j"]];

const files = new Map();
const put = (path, text) => files.set(path, text);
const csv = (path, columns, list) => put(path, toCsv(columns, list));
const profile = (id, registries) => [`id: example-${id.toLowerCase()}`, "version: 1", "", "node_types:", ...Object.entries(registries).flatMap(([name, type]) => [`  ${type}:`, `    registry: ${name}`]), "", "registries:",
  ...Object.entries(registries).flatMap(([name, type]) => [`  ${name}:`, `    source: ${name}`, "    id_column: id", "    label_column: label", `    node_type: ${type}`]), ""].join("\n");
const RELATION_COLUMNS = ["source_id", "relation_type", "target_id", "id", "label", "source_multiplicity", "target_multiplicity", "note"];
const NODE_COLUMNS = ["id", "label", "archimate_type", "summary"];
const node = (r) => ({ id: r.id, label: r.label, archimate_type: kebab(r.type), summary: `Synthetic ${r.type} ${r.id}.`, type: r.type });
const relation = ([type, s, t, id], i, note = "") => ({ source_id: s, relation_type: type, target_id: t, id: id ?? `r-${i + 1}`, label: "", note });

/** One entry: entry.yaml, the profile, the registries, the relations, a link table and a PROVENANCE.json over them. */
function entry(id, registries, relations, extra = {}) {
  const base = `ontologies/${id}`, bundle = {};
  bundle["bundle/profile.yaml"] = profile(id, Object.fromEntries(Object.entries(registries).map(([name, r]) => [name, r.type])));
  for (const [name, r] of Object.entries(registries)) bundle[`bundle/registries/${name}.csv`] = toCsv(r.columns ?? NODE_COLUMNS, r.rows);
  bundle["bundle/relations.csv"] = toCsv(relations.columns ?? RELATION_COLUMNS, relations.rows);
  bundle["bundle/registries/links.csv"] = toCsv(["id", "registry", "source_id", "kind", "target", "label"], Object.entries(registries).slice(0, 1)
    .flatMap(([name, r]) => r.rows.slice(0, 2).map((x, i) => ({ id: `link-${i + 1}`, registry: name, source_id: x.id, kind: "external", target: `https://example.invalid/doc-${i + 1}`, label: `Document ${i + 1}` }))));
  Object.assign(bundle, extra);
  const digest = createHash("sha256");
  for (const p of Object.keys(bundle).sort()) digest.update(p).update("\0").update(bundle[p]).update("\0");
  bundle["bundle/PROVENANCE.json"] = JSON.stringify({ fingerprint: `sha256:${digest.digest("hex")}`, fingerprint_method: "path-nul-sha256 over the generated bundle files" }, null, 2) + "\n";
  put(`${base}/entry.yaml`, `id: ${id}\ntitle: Synthetic test entry ${id}\n`);
  for (const [p, text] of Object.entries(bundle)) put(`${base}/${p}`, text);
}
const named = (list) => Object.fromEntries(Object.entries(list).map(([name, [prefix, n, type]], k) => [name, { type, rows: rows(prefix, n, type, k).map(node) }]));

const words = (id) => id[0].toUpperCase() + id.slice(1);
entry("EX-CONCEPT", {
  business_objects: { type: "BusinessObject", rows: CONCEPT.objects.map((o) => ({ id: `bo-${o}`, label: words(o), archimate_type: "business-object", summary: `Synthetic business object ${o}.` })) },
  groupings: { type: "Grouping", rows: Object.keys(CONCEPT.groupings).map((g) => ({ id: `grp-${g}`, label: `${words(g)} group`, archimate_type: "grouping", summary: `Synthetic grouping ${g}.` })) },
}, { columns: [...RELATION_COLUMNS, "is_derived"], rows: [...CONCEPT.relations.map(([s, type, t, id, label, sm, tm, derived]) => ({ source_id: `bo-${s}`, relation_type: type, target_id: `bo-${t}`, id, label, source_multiplicity: sm, target_multiplicity: tm, note: "", is_derived: derived ?? "false" })),
  ...Object.entries(CONCEPT.groupings).flatMap(([g, members]) => members.map((m) => ({ source_id: `grp-${g}`, relation_type: "aggregation", target_id: `bo-${m}`, id: `g-${g}-${m}`, label: "", note: "" })))] });

const attributes = Object.entries(ERD).flatMap(([e, list]) => list.map((a, i) => {
  const [label, fk] = a.split(">");
  return { id: `${e}.${label}`, label, entity_id: e, data_type: TYPES[(i + e.length) % TYPES.length], pk: String(i === 0), fk_entity: fk ?? "", fk_attribute: fk ? ERD[fk][0] : "", nullable: String(i > 1), ordinal: String(i + 1) };
}));
const fks = attributes.filter((a) => a.fk_entity);
entry("EX-ERD", {
  entities: { type: "LogicalEntity", columns: ["id", "label", "definition"], rows: Object.keys(ERD).map((e) => ({ id: e, label: words(e), definition: `Synthetic entity ${e}.` })) },
  attributes: { type: "LogicalAttribute", columns: ["id", "label", "entity_id", "data_type", "pk", "fk_entity", "fk_attribute", "nullable", "ordinal"], rows: attributes },
}, { columns: ["source_id", "relation_type", "target_id", "id", "label", "source_cardinality", "target_cardinality", "fk_attribute"], rows: [
  ...attributes.map((a, i) => ({ source_id: a.entity_id, relation_type: "has_attribute", target_id: a.id, id: `ha-${i + 1}` })),
  ...fks.map((a, i) => ({ source_id: a.id, relation_type: "references", target_id: `${a.fk_entity}.${a.fk_attribute}`, id: `fk-${i + 1}` })),
  ...fks.map((a, i) => ({ source_id: a.entity_id, relation_type: "relationship", target_id: a.fk_entity, id: `rel-${i + 1}`, label: `refers to ${a.fk_entity}`, source_cardinality: "0..*", target_cardinality: "1", fk_attribute: a.label }))] });

const appRelations = APP_RELATIONS.map(([type, s, t, mode], i) => relation([type, s, t], i, mode ? `access = ${mode}` : ""));
entry("EX-APP", named(APP), { rows: appRelations });
const migRelations = MIG_RELATIONS.map(([type, s, t, id], i) => relation([type, s, t, id], i));
const mig = named(MIG);
mig.plateaus.rows[0] = { ...mig.plateaus.rows[0], id: "pl-first" };
mig.deliverables.rows[0] = { ...mig.deliverables.rows[0], id: "dlv-analysis" };
for (const r of migRelations) for (const end of ["source_id", "target_id"]) r[end] = r[end] === "pl-a" ? "pl-first" : r[end] === "dlv-a" ? "dlv-analysis" : r[end];
entry("EX-MIG", mig, { rows: migRelations }, { "bundle/cross_relations.csv": toCsv(["source_ref", "relation_type", "target_ref", "id", "label", "note"], [{ source_ref: "EX-MIG/wp-a", relation_type: "realization", target_ref: "EX-APP/sys-a", id: "xr-1", label: "", note: "Kept in engram, not exported." }]) });
entry("EX-ACTORS", named({ groupings: ["grp", 2, "Grouping"], business_actors: ["act", 4, "BusinessActor"], business_objects: ["bo", 5, "BusinessObject"] }),
  { rows: [["aggregation", "grp-a", "act-a"], ["aggregation", "grp-a", "act-b"], ["aggregation", "grp-b", "act-c"], ["association", "act-a", "bo-a"], ["association", "act-b", "bo-b"], ["association", "act-c", "bo-c"], ["association", "act-d", "bo-d"],
    ["composition", "act-c", "act-d"], ["specialization", "act-d", "act-a"], ["specialization", "bo-e", "bo-a"], ["assignment", "grp-b", "act-d"]].map((r, i) => relation(r, i)) });
entry("EX-MIXED", named({ application_components: ["app", 2, "ApplicationComponent"], motivation_elements: ["mot", 1, "MotivationElement"] }), { rows: [relation(["association", "app-a", "mot-a"], 0)] });

// The plateau view set: EX-APP objects nested in their groupings, EX-MIG plateaus and gaps; several objects in several views.
const app = Object.fromEntries(Object.values(named(APP)).flatMap((r) => r.rows).map((r) => [r.id, r]));
const migNodes = Object.fromEntries(Object.values(mig).flatMap((r) => r.rows).map((r) => [r.id, r]));
const VIEWS = [["grp-a", "sys-a", "sys-b", "sys-c", "sys-d", "if-a", "if-b", "pl-first"], ["grp-b", "sys-e", "sys-f", "sys-g", "sys-a", "pl-b"], ["sys-a", "sys-b", "sys-h", "sys-i", "sys-j", "sys-k", "if-c", "sys-d"],
  ["pl-first", "pl-b", "gap-a"], ["pl-b", "pl-c", "gap-b"], ["pl-c", "pl-d", "gap-c", "grp-c", "sys-i", "sys-j"]];
const parents = Object.fromEntries(APP_RELATIONS.filter((r) => r[0] === "aggregation").map(([, g, m]) => [m, g]));
VIEWS.forEach((ids, k) => {
  const bound = (id) => (app[id] ? { entry: "EX-APP", id } : { entry: "EX-MIG", id });
  const elements = ids.map((id) => ({ id, type: (app[id] ?? migNodes[id]).type, name: (app[id] ?? migNodes[id]).label, parent: ids.includes(parents[id]) ? parents[id] : null, engram: bound(id) }));
  const relations = [...appRelations.map((r) => ["EX-APP", r]), ...migRelations.map((r) => ["EX-MIG", r])].filter(([, r]) => ids.includes(r.source_id) && ids.includes(r.target_id) && r.relation_type !== "access")
    .map(([e, r]) => ({ id: `${e.toLowerCase()}.${r.id}`, type: words(r.relation_type), source: r.source_id, target: r.target_id, engram: { entry: e, id: r.id } }));
  put(`plateau-views/view-${k + 1}.json`, JSON.stringify({ id: `view-${k + 1}`, title: `View ${k + 1}`, elements, relations }, null, 2) + "\n");
});
// The type-coverage view set EX-TYPES: every element type and every relationship type of the loader's ArchiMate table,
// across business, motivation, application and implementation layers; each relation checked against the table here.
const T = (type, k = "a") => `t-${kebab(type)}-${k}`;
const TYPE_RELATIONS = [["Composition", "ApplicationComponent", "ApplicationInterface"], ["Aggregation", "Grouping", "BusinessObject"], ["Aggregation", "Grouping", "DataObject"],
  ["Aggregation", "BusinessCollaboration", "BusinessRole"], ["Assignment", "BusinessActor", "BusinessRole"], ["Assignment", "BusinessInterface", "BusinessService"],
  ["Assignment", "ApplicationComponent", "ApplicationFunction"], ["Realization", "DataObject", "BusinessObject"], ["Realization", "BusinessProcess", "BusinessService"],
  ["Realization", "Deliverable", "Plateau"], ["Realization", "WorkPackage", "Deliverable"], ["Realization", "Outcome", "Goal"], ["Realization", "BusinessProcess", "Capability"],
  ["Serving", "BusinessService", "BusinessActor"], ["Serving", "ApplicationInterface", "BusinessRole"], ["Serving", "Capability", "ValueStream"],
  ["Access", "BusinessProcess", "BusinessObject"], ["Access", "ApplicationFunction", "DataObject"], ["Access", "BusinessProcess", "Contract"],
  ["Influence", "Driver", "Goal"], ["Influence", "Assessment", "Goal"], ["Influence", "Constraint", "Goal"], ["Triggering", "ImplementationEvent", "WorkPackage"],
  ["Triggering", "BusinessFunction", "BusinessProcess"], ["Flow", "BusinessFunction", "BusinessProcess", "b"], ["Specialization", "Principle", "Principle", "b"],
  ["Association", "Stakeholder", "Driver"], ["Association", "Value", "Capability"], ["Association", "Gap", "Plateau"], ["Association", "Principle", "Goal"]];
const TYPE_VIEWS = [["Business and motivation", /^(Business|Contract|Capability|ValueStream|Value|Driver|Stakeholder|Goal|Outcome|Principle|Assessment|Constraint)/],
  ["Application and data", /^(Application|DataObject|BusinessObject|BusinessRole|Grouping)/], ["Implementation and migration", /^(Plateau|Gap|Deliverable|WorkPackage|ImplementationEvent)/]];
const typeElements = new Map(ARCHIMATE_RELATIONS.elements.map((t, i) => [T(t), { id: T(t), type: t, name: `${NAMES[i % NAMES.length]} ${t}` }]));
typeElements.set(T("Principle", "b"), { id: T("Principle", "b"), type: "Principle", name: "Second Principle" });
typeElements.set(T("BusinessProcess", "b"), { id: T("BusinessProcess", "b"), type: "BusinessProcess", name: "Second BusinessProcess" });
const typeRelations = TYPE_RELATIONS.map(([type, s, t, k], i) => {
  const why = archimateRule(type, s, t);
  if (why) throw new Error(why);
  return { id: `tr-${i + 1}`, type, source: T(s, k && s === t ? k : "a"), target: T(t, k ?? "a"), label: type === "Access" ? "" : `${type.toLowerCase()} ${i + 1}` };
});
const missing = ARCHIMATE_RELATIONS.relations.filter((r) => !TYPE_RELATIONS.some((x) => x[0] === r));
if (missing.length) throw new Error(`EX-TYPES covers no ${missing.join(", ")}`);
TYPE_VIEWS.forEach(([title, pick], k) => {
  const elements = [...typeElements.values()].filter((e) => pick.test(e.type)).map((e) => ({ ...e, parent: null }));
  const ids = new Set(elements.map((e) => e.id));
  const relations = typeRelations.filter((r) => ids.has(r.source) && ids.has(r.target));
  put(`type-views/EX-TYPES/views/view-${k + 1}.json`, JSON.stringify({ id: `types-${k + 1}`, title, elements, relations }, null, 2) + "\n");
});
put("catalog.yaml", "# Synthetic catalog: marks ontologies/ as an ontologies tree for the output safety checks.\nentries: []\n");

rmSync(OUT, { recursive: true, force: true });
for (const [p, text] of files) { mkdirSync(dirname(join(OUT, p)), { recursive: true }); writeFileSync(join(OUT, p), text); }
console.log(`${files.size} fixture files written to ${OUT}`);
