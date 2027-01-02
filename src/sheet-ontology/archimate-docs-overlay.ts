// S8b: §4 LLM-readability `docs` block for the archimate@2 native metamodel row.
// The 61 concrete element types (plus the abstract `element`) already carry their
// ids and labels verbatim in the formal entityTypes block of that row, so this
// overlay is SPARSE and commonPatterns-led: it describes only the pattern and key
// types. valueCodec, tabTemplate and rowRules stay generated (D-09 zero drift):
// the block re-uses the S8a builder's generated skeleton and re-pins the marker to
// the archimate@2 pin instead of duplicating that prose, while the marker literal
// itself lives only in docs-marker.ts. `docs` is a non-hashed sibling (D-06).
// Zero node:* imports.
// M1 (S9 cycle): registering ARCHIMATE_V2_DOCS_OVERLAY in profile-docs.ts closes the
// runtime cycle profile-docs <-> archimate-docs-overlay, so the builder must not run
// while either module loads — it would read OVERLAYS inside its temporal dead zone.
// This module therefore calls it inside buildArchimateDocs() only, and S9 must either
// import profile-docs here as `import type` and let buildProfileDocs("archimate@2")
// assemble the block, or resolve OVERLAYS lazily in profile-docs.ts.
import { currentExampleRows, markerCell, markerSchema, markerSchema0xy } from "./docs-marker.js";
import { NATIVE_DIAGRAM_PROFILE_PINS, NATIVE_EXACT_PINS_0XY } from "./metamodel-pins.js";
import { buildProfileDocs, type ProfileDocsExample, type ProfileDocsOverlay } from "./profile-docs.js";

type Json = Record<string, unknown>;
/** M2: every table below is held to the overlay field contract it feeds, not to a widened map. */
type Field<K extends keyof ProfileDocsOverlay> = NonNullable<ProfileDocsOverlay[K]>;
const PROFILE_ID = "archimate@2";

/** §3.3(c): nested maps sort UTF-16 ascending; sequences keep author order. */
const sortDeep = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sortDeep) : typeof v === "object" && v !== null
    ? Object.fromEntries(Object.keys(v as Json).sort().map((k) => [k, sortDeep((v as Json)[k])]))
    : v;

/** M2: `docs` is shared derived data — no caller may mutate a value another caller reads. */
const freezeDeep = <T>(v: T): T => {
  if (typeof v === "object" && v !== null) for (const child of Object.values(v as Json)) freezeDeep(child);
  return typeof v === "object" && v !== null ? Object.freeze(v) as T : v;
};

/** M1: the pin is read on demand — `metamodel-pins.ts` never imports this module, so it cannot join the S9 cycle. */
const pin = (): (typeof NATIVE_DIAGRAM_PROFILE_PINS)[number] => {
  const found = NATIVE_DIAGRAM_PROFILE_PINS.find((p) => p.profileId === PROFILE_ID);
  if (found === undefined) throw new Error(`no native diagram pin for ${PROFILE_ID}`);
  return found;
};

const SUMMARY = "ArchiMate 3.2 (archimate@2): 61 element types, 11 relationships and groupingContainment. Pick the element type first; "
  + "its layer follows from it. These docs cover the common patterns.";

const ENTITY_TYPES: Field<"entityTypes"> = {
  "application-component": { desc: "Deployable software unit.", avoid: "Not a runtime or host; use node." },
  "application-interface": { desc: "Access point of a component.", avoid: "Not a screen; use a representation." },
  "application-service": { desc: "Behaviour a component exposes.", avoid: "Not a business service; keep layers apart." },
  "business-actor": { desc: "Human, team or org able to act.", avoid: "Not a system; use application-component." },
  "business-process": { desc: "Behaviour delivering a service.", avoid: "Model code with an application-process element." },
  "business-role": { desc: "Responsibility an actor takes on.", avoid: "Not a person; assign an actor." },
  "business-service": { desc: "Behaviour offered to the business.", avoid: "Model the steps with a business-process element." },
  "data-object": { desc: "Data the application layer handles.", avoid: "Not a business object; check the layer." },
  "deliverable": { desc: "Result a work package produces.", avoid: "Not the work package." },
  "device": { desc: "Physical hardware inside a node.", avoid: "Not a node; compose it into one." },
  "grouping": { desc: "Groups elements of one view.", avoid: "Never a domain type." },
  "node": { desc: "Resource that hosts software.", avoid: "Not the deployable unit." },
  "work-package": { desc: "Unit of implementation effort.", avoid: "Not a deliverable." },
};

const RELATION_TYPES: Field<"relationTypes"> = {
  access: { desc: "Behaviour reads or writes a passive element; set accessMode." },
  assignment: { desc: "Active element carries out behaviour or takes the role." },
  association: { desc: "Link whose meaning is not modelled." },
  composition: { desc: "Whole owns a part that does not outlive it." },
  groupingContainment: { desc: "Grouping contains elements as an acyclic tree." },
  realization: { desc: "Concrete element realises a more abstract one." },
  serving: { desc: "One element offers functionality another consumes." },
};

// §4: mandatory when the profile's matrix exceeds 50 tuples (archimate-3.2 carries 11,569).
// B2: directions and types follow the ArchiMate 3.2 relationship table (§A.1, pinned here as the
// archimate-3.2 matrix of `diagram-matrix-data.ts`) and §5.2 serving, where the source is the
// element that provides — "one element provides its functionality to another": the business
// service is the source and the actor consuming it the target, while a business process realizes
// the service it delivers (§5.1 structural relationships, realization).
const COMMON_PATTERNS: Field<"commonPatterns"> = [
  { note: "Actor consumes the service", relation: "serving", source: "business-service", target: "business-actor" },
  { note: "Actor takes the role", relation: "assignment", source: "business-actor", target: "business-role" },
  { note: "Process delivers the service", relation: "realization", source: "business-process", target: "business-service" },
  { note: "Component realises its service", relation: "realization", source: "application-component", target: "application-service" },
  { note: "Component reads or writes data", relation: "access", source: "application-component", target: "data-object" },
  { note: "Interface belongs to component", relation: "composition", source: "application-component", target: "application-interface" },
  { note: "Device composed into the node", relation: "composition", source: "node", target: "device" },
  { note: "Work package gives the deliverable", relation: "realization", source: "work-package", target: "deliverable" },
];

const CONSTRAINTS: Field<"constraints"> = {
  "archimate-3.2": "Every relation must be a tuple of the pinned ArchiMate 3.2 matrix.",
  "archimate-grouping": "groupingContainment links form an acyclic tree.",
};

const EXAMPLES: Field<"examples"> = [
  { title: "Actor role and service", rows: [
    ["meta", "engram.diagram", markerCell(pin(), "document:actor-demo")],
    ["entity", "entity:actor", "type: business-actor\nattributes:\n  layer: business\n  name: Claims clerk"],
    ["entity", "entity:role", "type: business-role\nattributes:\n  layer: business\n  name: Intake"],
    ["relation", "relation:r1", "type: assignment\nsource: entity:actor\ntarget: entity:role"],
    ["entity", "entity:svc", "type: business-service\nattributes:\n  layer: business\n  name: Claim intake"],
    ["relation", "relation:r2", "type: serving\nsource: entity:svc\ntarget: entity:actor"],
  ] },
  { title: "Component service and data", rows: [
    ["meta", "engram.diagram", markerCell(pin(), "document:app-demo")],
    ["entity", "entity:comp", "type: application-component\nattributes:\n  layer: application\n  name: Price engine"],
    ["entity", "entity:svc", "type: application-service\nattributes:\n  layer: application\n  name: Pricing"],
    ["relation", "relation:r1", "type: realization\nsource: entity:comp\ntarget: entity:svc"],
    ["entity", "entity:data", "type: data-object\nattributes:\n  layer: application\n  name: Price list"],
    ["relation", "relation:r2", "type: access\nsource: entity:comp\ntarget: entity:data\nattributes:\n  accessMode: read-write"],
  ] },
  { title: "Device in a node", rows: [
    ["meta", "engram.diagram", markerCell(pin(), "document:tech-demo")],
    ["entity", "entity:node", "type: node\nattributes:\n  layer: technology\n  name: App server"],
    ["entity", "entity:device", "type: device\nattributes:\n  layer: technology\n  name: Rack unit"],
    ["relation", "relation:r1", "type: composition\nsource: entity:node\ntarget: entity:device"],
    ["relation", "relation:r2", "type: association\nsource: entity:node\ntarget: entity:device\nattributes:\n  directed: true"],
  ] },
];

const ANTI_PATTERNS: Field<"antiPatterns"> = [
  { bad: "A business service modelled as an application-service", fix: "One type per layer; add a second row.", why: "One element carries one type." },
  { bad: "Grouping used as a domain element", fix: "Give the element its real type.", why: "Grouping adds no semantics." },
];

export const ARCHIMATE_V2_DOCS_OVERLAY: ProfileDocsOverlay = freezeDeep({
  summary: SUMMARY,
  entityTypes: ENTITY_TYPES,
  relationTypes: RELATION_TYPES,
  commonPatterns: COMMON_PATTERNS,
  constraints: CONSTRAINTS,
  examples: EXAMPLES,
  antiPatterns: ANTI_PATTERNS,
});

/**
 * §4: the canonical `docs` block of archimate@2 — the generated valueCodec,
 * tabTemplate (marker re-pinned to the archimate@2 native pin) and rowRules over
 * the sparse commonPatterns-led overlay, in the §3.3(c) key order with every
 * nested map UTF-16 ascending. Deterministic and side-effect free: the S8a
 * builder stays the single producer of the generated prose (D-09).
 */
export function buildArchimateDocs(): Readonly<Record<string, unknown>> {
  return archimateDocs(false);
}

export function buildArchimateDocs0xy(): Readonly<Record<string, unknown>> {
  return archimateDocs(true);
}

function archimateDocs(current: boolean): Readonly<Record<string, unknown>> {
  const selected = current ? NATIVE_EXACT_PINS_0XY.find(profile => profile.metamodel === "archimate")! : pin();
  const generated = buildProfileDocs("generic@2");
  if (generated === null) throw new Error("generic@2 has no generated docs skeleton");
  const template = generated["tabTemplate"] as Json;
  return freezeDeep({
    summary: current ? SUMMARY.replace(PROFILE_ID, selected.profileId) : SUMMARY,
    valueCodec: generated["valueCodec"],
    tabTemplate: sortDeep({ ...template, marker: current ? markerSchema0xy(selected) : markerSchema(selected) }) as Json,
    rowRules: generated["rowRules"],
    entityTypes: sortDeep(ENTITY_TYPES),
    relationTypes: sortDeep(RELATION_TYPES),
    commonPatterns: COMMON_PATTERNS.map(sortDeep),
    constraints: sortDeep(CONSTRAINTS),
    examples: EXAMPLES.map(e => sortDeep(current ? { ...e, rows: currentExampleRows(e.rows, selected) } : e) as ProfileDocsExample),
    antiPatterns: ANTI_PATTERNS.map(sortDeep),
  });
}
