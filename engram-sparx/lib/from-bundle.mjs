// @ts-check
// Adapter: engram bundle (bundle/registries/*.csv + bundle/relations.csv) -> engram-sparx-model/1.
// Covers the conceptual profile (business_objects + groupings), the logical ERD profile (entities + attributes)
// and the ArchiMate profiles whose node types are all ArchiMate element types of this loader (an application
// profile, an implementation and migration profile). Read-only on the bundle. Rules: the "XMI exporter contract" and "ERD exporter contract" sections of
// the entry READMEs; README "Bundle adapter".
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { parse } from "yaml";
import { parseCsv, parseRows } from "./csv.mjs";
import { ARCHIMATE_RELATIONS, FORMAT } from "./model.mjs";

const RELATION_TYPE = { association: "Association", composition: "Composition", aggregation: "Aggregation", specialization: "Specialization", realization: "Realization" };
// The ArchiMate profiles: every relationship type of the loader between ArchiMate elements (no plain UML counterpart needed).
const ARCHIMATE_RELATION_TYPE = { ...RELATION_TYPE, flow: "Flow", access: "Access", serving: "Serving", triggering: "Triggering", assignment: "Assignment" };
// The registry column archimate_type spells the node type in kebab case (ApplicationComponent: application-component).
const kebab = (type) => type.replace(/[A-Z]/g, (c, i) => (i ? "-" : "") + c.toLowerCase());

/** The link table of a bundle (engram entity links), skipped by the registry enumeration. */
export const LINK_TABLE = "links.csv";

/** The default text of the root package notes; {id} is replaced by the entry id. */
export const BUNDLE_NOTES = "Projection Sparx de l'entrée engram {id} ; source de vérité : engram.";

/**
 * @param {string} entryDir the engram entry directory (entry.yaml, bundle/)
 * @param {{ notes?: string }} [options] notes: the root package notes, {id} replaced by the entry id (default BUNDLE_NOTES)
 */
export function fromBundle(entryDir, { notes = BUNDLE_NOTES } = {}) {
  const dir = resolve(entryDir);
  const csv = (rel) => (existsSync(join(dir, rel)) ? parseCsv(readFileSync(join(dir, rel), "utf8")) : null);
  const entryFile = join(dir, "entry.yaml");
  const id = (existsSync(entryFile) ? parse(readFileSync(entryFile, "utf8")).id : null) ?? basename(dir);
  const root = { name: id, entry: id, notes: notes.replaceAll("{id}", () => id) };
  const relations = csv("bundle/relations.csv") ?? [];
  const provenanceFile = join(dir, "bundle/PROVENANCE.json");
  root.fingerprint = existsSync(provenanceFile) ? String(JSON.parse(readFileSync(provenanceFile, "utf8")).fingerprint ?? "") : "";
  const tags = (engramId) => ({ engram_id: engramId }); // engram_id is the only tagged value (guardian rule)

  // Dispatch on the FULL profile (bundle/profile.yaml), so that no registry is left out silently. A profile file that
  // exists must be a mapping with a non-empty `registries` mapping, each registry a mapping with its node_type (and a
  // source, if any, that is a name): an empty, null or malformed profile is refused, never taken for an absent one.
  // Every declaration resolves to one registry file (source, or the registry name, + ".csv"): two declarations on one
  // file are refused. The registry files of the bundle must be exactly those files, then the node types of EVERY
  // declaration decide:
  // - conceptual: business objects (business_objects.csv), groupings (groupings.csv) optional - the historical path;
  // - logical ERD: logical entities (entities.csv), logical attributes (attributes.csv) optional - the historical path;
  // - ArchiMate: every node type an ArchiMate element type of this loader, whatever the registry names;
  // - anything else is refused, naming the node types this adapter does not cover.
  // Only a bundle WITHOUT profile.yaml keeps the historical detection by file (business_objects.csv, then entities.csv).
  const profileFile = join(dir, "bundle/profile.yaml");
  const mapping = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const profile = existsSync(profileFile) ? parse(readFileSync(profileFile, "utf8")) : undefined;
  const registries = Object.entries(mapping(profile?.registries) ? profile.registries : {});
  let kind = null;
  if (profile !== undefined) {
    const malformed = registries.filter(([, r]) => !mapping(r) || typeof r.node_type !== "string" || !r.node_type || (r.source !== undefined && (typeof r.source !== "string" || !r.source))).map(([name]) => name);
    if (!mapping(profile) || !registries.length || malformed.length) throw new Error(`${id}: bundle/profile.yaml exists but is not a profile with registry declarations (${!mapping(profile) ? "not a mapping" : !registries.length ? "no registries" : `registries without a node_type or with an invalid source: ${malformed.join(", ")}`}): nothing is exported`);
    const declarations = registries.map(([name, r]) => ({ name, file: `${r.source ?? name}.csv`, type: r.node_type }));
    const shared = [...new Set(declarations.map((d) => d.file))].map((file) => declarations.filter((d) => d.file === file)).filter((ds) => ds.length > 1);
    if (shared.length) throw new Error(`${id}: bundle/profile.yaml declares several registries on one file (${shared.map((ds) => `${ds[0].file}: ${ds.map((d) => `${d.name} (${d.type})`).join(", ")}`).join("; ")}): nothing is exported`);
    const declared = new Set(declarations.map((d) => d.file));
    // links.csv is the link table of the bundle (engram entity links: "readers enumerating entity registries must
    // skip this file"), not an entity registry: it is not declared in profile.yaml and nothing of it is exported.
    const regDir = join(dir, "bundle/registries"), files = existsSync(regDir) ? readdirSync(regDir).filter((f) => f.endsWith(".csv") && (f !== LINK_TABLE || declared.has(f))).sort() : [];
    const undeclared = files.filter((f) => !declared.has(f)), missing = [...declared].filter((f) => !files.includes(f));
    if (undeclared.length || missing.length) throw new Error(`${id}: the registry files and bundle/profile.yaml disagree (not in the profile: ${undeclared.join(", ") || "none"}; missing: ${missing.join(", ") || "none"}): nothing is exported`);
    const within = (allowed, required) => declarations.some((d) => d.file === required && d.type === allowed[required]) && declarations.every((d) => allowed[d.file] === d.type);
    if (within({ "business_objects.csv": "BusinessObject", "groupings.csv": "Grouping" }, "business_objects.csv")) kind = "conceptual";
    else if (within({ "entities.csv": "LogicalEntity", "attributes.csv": "LogicalAttribute" }, "entities.csv")) kind = "erd";
    else if (declarations.every((d) => ARCHIMATE_RELATIONS.elements.includes(d.type))) kind = "archimate";
    else throw new Error(`${dir}: bundle/profile.yaml declares node types this adapter does not cover (${[...new Set(declarations.map((d) => d.type))].filter((t) => !ARCHIMATE_RELATIONS.elements.includes(t)).join(", ")}): it covers the conceptual profile (BusinessObject, Grouping), the logical ERD profile (LogicalEntity, LogicalAttribute) and the ArchiMate profiles of the element types of this loader (${ARCHIMATE_RELATIONS.elements.join(", ")}); nothing is exported`);
  } else kind = existsSync(join(dir, "bundle/registries/business_objects.csv")) ? "conceptual" : existsSync(join(dir, "bundle/registries/entities.csv")) ? "erd" : null;

  const objects = kind === "conceptual" ? csv("bundle/registries/business_objects.csv") : null;
  if (objects) {
    const groupings = csv("bundle/registries/groupings.csv") ?? [];
    const element = (type) => (r) => ({ id: r.id, package: null, name: r.label, type, notes: r.summary, tags: tags(r.id), attributes: [] });
    const elements = [...objects.map(element("BusinessObject")), ...groupings.map(element("Grouping"))];
    const connectors = relations.map((r) => {
      const type = RELATION_TYPE[r.relation_type];
      if (!type) throw new Error(`${id}: relation ${r.id} has unsupported type ${r.relation_type}`);
      // is_derived stays registry metadata: EA would draw "/" on a derived end, which the modelling convention does not use.
      return { id: r.id, type, source: r.source_id, target: r.target_id, name: r.label, sourceCard: r.source_multiplicity, targetCard: r.target_multiplicity, notes: r.note };
    });
    const diagrams = [{ id: "dg-archimate", package: null, name: `${id} (ArchiMate)`, kind: "archimate", elements: [...groupings, ...objects].map((r) => r.id) }];
    return { format: FORMAT, root, packages: [], elements, connectors, diagrams };
  }

  const entities = kind === "erd" ? csv("bundle/registries/entities.csv") : null;
  if (entities) {
    // An attribute's ordinal is its rank in its entity: it becomes the order of the entity's attributes in the plan,
    // and their pos in EA. A missing, non-numeric or repeated one would leave that order to the CSV, so each ordinal
    // is a finite integer and unique within its entity - anything else stops the export, naming the attributes.
    const declared = csv("bundle/registries/attributes.csv") ?? [];
    const ordinalOf = (a) => (/^[+-]?\d+$/.test(String(a.ordinal ?? "").trim()) ? Number(a.ordinal) : Number.NaN);
    const unnumbered = declared.filter((a) => !Number.isInteger(ordinalOf(a)));
    if (unnumbered.length) throw new Error(`${id}: attributes without a finite integer ordinal: ${unnumbered.map((a) => `${a.id} (${a.ordinal ? JSON.stringify(a.ordinal) : "none"})`).join(", ")}`);
    const ranked = new Map(), ties = [];
    for (const a of declared) {
      const at = `${a.entity_id} ${ordinalOf(a)}`;
      if (ranked.has(at)) ties.push(`${ranked.get(at)} and ${a.id} (${ordinalOf(a)} on ${a.entity_id})`);
      else ranked.set(at, a.id);
    }
    if (ties.length) throw new Error(`${id}: attributes sharing an ordinal within their entity: ${ties.join("; ")}`);
    const attributes = declared.slice().sort((a, b) => ordinalOf(a) - ordinalOf(b));
    // Nothing is dropped silently: an attribute without its entity or an unknown relation type stops the export.
    const known = new Set(entities.map((e) => e.id));
    const orphans = attributes.filter((a) => !known.has(a.entity_id)).map((a) => a.id);
    if (orphans.length) throw new Error(`${id}: attributes without a registry entity: ${orphans.join(", ")}`);
    const odd = relations.filter((r) => !["relationship", "has_attribute", "references"].includes(r.relation_type)).map((r) => `${r.id} (${r.relation_type})`);
    if (odd.length) throw new Error(`${id}: unsupported relation types in an entity bundle: ${odd.join(", ")}`);
    // has_attribute and references rows mirror the attribute registry: both ends must exist and agree with it, in
    // both directions (a row without its registry line, a registry line without its row).
    const attributeById = new Map(attributes.map((a) => [a.id, a]));
    const problems = [];
    const rows = (type) => relations.filter((r) => r.relation_type === type);
    const once = (type, key) => { const n = rows(type).filter((r) => r.source_id + " " + r.target_id === key).length; return n === 1; };
    for (const r of rows("has_attribute")) {
      const target = attributeById.get(r.target_id);
      if (!known.has(r.source_id)) problems.push(`${r.id}: has_attribute from ${r.source_id}, which is not a registry entity`);
      if (!target) problems.push(`${r.id}: has_attribute to ${r.target_id}, which is not a registry attribute`);
      else if (target.entity_id !== r.source_id) problems.push(`${r.id}: has_attribute from ${r.source_id}, but the registry puts ${r.target_id} on ${target.entity_id}`);
    }
    for (const a of attributes) if (!once("has_attribute", a.entity_id + " " + a.id)) problems.push(`attribute ${a.id}: not exactly one has_attribute row from ${a.entity_id}`);
    for (const r of rows("references")) {
      const source = attributeById.get(r.source_id), target = attributeById.get(r.target_id);
      if (!source) problems.push(`${r.id}: references from ${r.source_id}, which is not a registry attribute`);
      if (!target) problems.push(`${r.id}: references to ${r.target_id}, which is not a registry attribute`);
      if (source && target && (source.fk_entity !== target.entity_id || source.fk_attribute !== target.label)) problems.push(`${r.id}: references ${r.target_id}, but the registry gives ${r.source_id} the foreign key ${source.fk_entity || "(none)"}.${source.fk_attribute || "(none)"}`);
    }
    for (const a of attributes) {
      if (!a.fk_entity && !a.fk_attribute) continue;
      const target = attributes.find((x) => x.entity_id === a.fk_entity && x.label === a.fk_attribute);
      if (!target) problems.push(`attribute ${a.id}: foreign key ${a.fk_entity}.${a.fk_attribute} is not a registry attribute`);
      else if (!once("references", a.id + " " + target.id)) problems.push(`attribute ${a.id}: not exactly one references row to ${target.id}`);
    }
    if (problems.length) throw new Error(`${id}: relations.csv and attributes.csv disagree:\n- ${problems.join("\n- ")}`);
    const elements = entities.map((e) => ({
      id: e.id, package: null, name: e.label, type: "Entity", notes: e.definition, tags: tags(e.id),
      attributes: attributes.filter((a) => a.entity_id === e.id).map((a) => ({
        name: a.label, type: a.data_type, notes: "", pk: a.pk === "true",
        fk: a.fk_entity ? `${a.fk_entity}.${a.fk_attribute}` : false, nullable: a.nullable === "true",
      })),
    }));
    // has_attribute and references rows are carried by the attributes themselves (FK flag + target).
    const connectors = relations.filter((r) => r.relation_type === "relationship").map((r) => ({
      id: r.id, type: "Relationship", source: r.source_id, target: r.target_id, name: r.label,
      sourceCard: r.source_cardinality, targetCard: r.target_cardinality, notes: r.fk_attribute ? `FK : ${r.fk_attribute}` : "",
    }));
    const diagrams = [{ id: "dg-erd", package: null, name: `${id} (ERD IE)`, kind: "erd", elements: entities.map((e) => e.id) }];
    return { format: FORMAT, root, packages: [], elements, connectors, diagrams };
  }
  // ArchiMate profile: bundle/profile.yaml maps each registry to a node type; every node type must be an ArchiMate
  // element type of this loader, and each row must say the same in its archimate_type column. Groupings first (drawn
  // behind their members), then the registries in profile order. Not exported, by contract: the lifecycle and
  // interpretation columns (kept in engram) and bundle/cross_relations.csv (relations to other entries).
  if (kind === "archimate") {
    const problems = [];
    const rows = registries.map(([name, r]) => {
      const list = csv(`bundle/registries/${r.source ?? name}.csv`);
      if (!list) problems.push(`registry ${name}: bundle/registries/${r.source ?? name}.csv is missing`);
      // archimate_type is mandatory in an ArchiMate profile: the header must carry the column even when the registry has
      // no row, and a missing column or an empty cell is refused like a wrong one.
      if (list && !(parseRows(readFileSync(join(dir, `bundle/registries/${r.source ?? name}.csv`), "utf8"))[0] ?? []).includes("archimate_type")) problems.push(`registry ${name}: bundle/registries/${r.source ?? name}.csv has no archimate_type column`);
      else for (const row of list ?? []) if (row.archimate_type !== kebab(r.node_type)) problems.push(`${row.id}: archimate_type ${row.archimate_type || "(empty)"} in the registry of ${r.node_type}, ${kebab(r.node_type)} required`);
      return { type: r.node_type, list: list ?? [] };
    }).sort((a, b) => (b.type === "Grouping") - (a.type === "Grouping"));
    const odd = relations.filter((r) => !ARCHIMATE_RELATION_TYPE[r.relation_type]).map((r) => `${r.id} (${r.relation_type})`);
    if (odd.length) problems.push(`unsupported relation types: ${odd.join(", ")}`);
    if (problems.length) throw new Error(`${id}: the bundle is not an ArchiMate profile this adapter covers:\n- ${problems.join("\n- ")}`);
    const elements = rows.flatMap(({ type, list }) => list.map((r) => ({ id: r.id, package: null, name: r.label, type, notes: r.summary, tags: tags(r.id), attributes: [] })));
    // The access mode stays in the relation note, verbatim, as the registry writes it: it is not interpreted here.
    const connectors = relations.map((r) => ({ id: r.id, type: ARCHIMATE_RELATION_TYPE[r.relation_type], source: r.source_id, target: r.target_id, name: r.label, sourceCard: r.source_multiplicity, targetCard: r.target_multiplicity, notes: r.note }));
    const diagrams = [{ id: "dg-archimate", package: null, name: `${id} (ArchiMate)`, kind: "archimate", elements: elements.map((e) => e.id) }];
    return { format: FORMAT, root, packages: [], elements, connectors, diagrams };
  }
  throw new Error(`${dir}: no bundle/registries/business_objects.csv or entities.csv, and bundle/profile.yaml is not an ArchiMate profile of the element types of this loader (${ARCHIMATE_RELATIONS.elements.join(", ")}): this adapter does not cover the entry`);
}
