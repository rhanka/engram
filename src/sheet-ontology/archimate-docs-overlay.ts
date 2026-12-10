// S8b: §4 LLM-readability `docs` block for the archimate@2 native metamodel row.
// The 61 concrete element types (plus the abstract `element`) already carry their
// ids and labels verbatim in the formal entityTypes block of that row, so this
// overlay is SPARSE and commonPatterns-led: it describes only the pattern and key
// types. valueCodec, tabTemplate and rowRules stay generated (D-09 zero drift):
// the block re-uses the S8a builder's generated skeleton and only re-pins the
// marker to the archimate@2 pin instead of duplicating that prose. `docs` is a
// non-hashed sibling (D-06). Zero node:* imports.
import { NATIVE_DIAGRAM_PROFILE_PINS } from "./metamodel-pins.js";
import { buildProfileDocs, type ProfileDocsExample, type ProfileDocsOverlay } from "./profile-docs.js";

type Json = Record<string, unknown>;
const PROFILE_ID = "archimate@2";
/** §4: valueCodec, tabTemplate and rowRules are generated once for every profile — identical modulo the pin. */
const GENERATED = buildProfileDocs("generic@2")!;
const PIN = NATIVE_DIAGRAM_PROFILE_PINS.find((p) => p.profileId === PROFILE_ID)!;

/** §3.3(c): nested maps sort UTF-16 ascending; sequences keep author order. */
const sortDeep = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sortDeep) : typeof v === "object" && v !== null
    ? Object.fromEntries(Object.keys(v as Json).sort().map((k) => [k, sortDeep((v as Json)[k])]))
    : v;

/** §1.2: the canonical marker cell an example tab starts from, pinned to the archimate@2 native (metamodel, ref). */
const markerCell = (documentId: string): string => {
  const head = `format: engram.sheet-diagram/1\ndocumentId: ${documentId}\nschemaVersion:\n  major: 1\n  minor: 1`;
  return `${head}\nrevision: 1\nmetamodel: ${PIN.metamodel}\nref: ${PIN.ref}`;
};

const SUMMARY = "ArchiMate 3.2 (archimate@2): 61 element types, 11 relationships and groupingContainment. Pick the element type first; "
  + "its layer follows from it. These docs cover the common patterns.";

const ENTITY_TYPES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "application-component": { desc: "Deployable software unit.", avoid: "Not a runtime or host; use node." },
  "application-interface": { desc: "Access point of a component.", avoid: "Not a screen; use a representation." },
  "application-service": { desc: "Behaviour a component exposes.", avoid: "Not a business service; keep layers apart." },
  "business-actor": { desc: "Human, team or org able to act.", avoid: "Not a system; use application-component." },
  "business-process": { desc: "Behaviour delivering a service.", avoid: "Not code; use application-process." },
  "business-role": { desc: "Responsibility an actor takes on.", avoid: "Not a person; assign an actor." },
  "business-service": { desc: "Behaviour offered to the business.", avoid: "Not the steps; use business-process." },
  "data-object": { desc: "Data the application layer handles.", avoid: "Not a business object; check the layer." },
  "deliverable": { desc: "Result a work package produces.", avoid: "Not the work package." },
  "device": { desc: "Physical hardware inside a node.", avoid: "Not a node; compose it into one." },
  "grouping": { desc: "Groups elements of one view.", avoid: "Never a domain type." },
  "node": { desc: "Resource that hosts software.", avoid: "Not the deployable unit." },
  "work-package": { desc: "Unit of implementation effort.", avoid: "Not a deliverable." },
};

const RELATION_TYPES: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  access: { desc: "Behaviour reads or writes a passive element; set accessMode." },
  assignment: { desc: "Active element carries out behaviour or takes the role." },
  association: { desc: "Link whose meaning is not modelled." },
  composition: { desc: "Whole owns a part that does not outlive it." },
  groupingContainment: { desc: "Grouping contains elements as an acyclic tree." },
  realization: { desc: "Concrete element realises a more abstract one." },
  serving: { desc: "One element offers functionality another consumes." },
};

/** §4: mandatory when the profile's matrix exceeds 50 tuples (archimate-3.2 carries 11,569). */
const COMMON_PATTERNS: readonly Readonly<Record<string, string>>[] = [
  { note: "Actor consumes the service", relation: "serving", source: "business-actor", target: "business-service" },
  { note: "Actor takes the role", relation: "assignment", source: "business-actor", target: "business-role" },
  { note: "Process delivers the service", relation: "serving", source: "business-process", target: "business-service" },
  { note: "Component realises its service", relation: "realization", source: "application-component", target: "application-service" },
  { note: "Component reads or writes data", relation: "access", source: "application-component", target: "data-object" },
  { note: "Interface belongs to component", relation: "composition", source: "application-component", target: "application-interface" },
  { note: "Device composed into the node", relation: "composition", source: "node", target: "device" },
  { note: "Work package gives the deliverable", relation: "realization", source: "work-package", target: "deliverable" },
];

const CONSTRAINTS: Readonly<Record<string, string>> = {
  "archimate-3.2": "Every relation must be a tuple of the pinned ArchiMate 3.2 matrix.",
  "archimate-grouping": "groupingContainment links form an acyclic tree.",
};

const EXAMPLES: readonly ProfileDocsExample[] = [
  { title: "Actor role and service", rows: [
    ["meta", "engram.diagram", markerCell("document:actor-demo")],
    ["entity", "entity:actor", "type: business-actor\nattributes:\n  layer: business\n  name: Claims clerk"],
    ["entity", "entity:role", "type: business-role\nattributes:\n  layer: business\n  name: Intake"],
    ["relation", "relation:r1", "type: assignment\nsource: entity:actor\ntarget: entity:role"],
    ["entity", "entity:svc", "type: business-service\nattributes:\n  layer: business\n  name: Claim intake"],
    ["relation", "relation:r2", "type: serving\nsource: entity:actor\ntarget: entity:svc"],
  ] },
  { title: "Component service and data", rows: [
    ["meta", "engram.diagram", markerCell("document:app-demo")],
    ["entity", "entity:comp", "type: application-component\nattributes:\n  layer: application\n  name: Price engine"],
    ["entity", "entity:svc", "type: application-service\nattributes:\n  layer: application\n  name: Pricing"],
    ["relation", "relation:r1", "type: realization\nsource: entity:comp\ntarget: entity:svc"],
    ["entity", "entity:data", "type: data-object\nattributes:\n  layer: application\n  name: Price list"],
    ["relation", "relation:r2", "type: access\nsource: entity:comp\ntarget: entity:data\nattributes:\n  accessMode: read-write"],
  ] },
  { title: "Device in a node", rows: [
    ["meta", "engram.diagram", markerCell("document:tech-demo")],
    ["entity", "entity:node", "type: node\nattributes:\n  layer: technology\n  name: App server"],
    ["entity", "entity:device", "type: device\nattributes:\n  layer: technology\n  name: Rack unit"],
    ["relation", "relation:r1", "type: composition\nsource: entity:node\ntarget: entity:device"],
    ["relation", "relation:r2", "type: association\nsource: entity:node\ntarget: entity:device\nattributes:\n  directed: true"],
  ] },
];

const ANTI_PATTERNS: readonly Readonly<Record<string, string>>[] = [
  { bad: "A business service modelled as an application-service", fix: "One type per layer; add a second row.", why: "One element carries one type." },
  { bad: "Grouping used as a domain element", fix: "Give the element its real type.", why: "Grouping adds no semantics." },
];

export const ARCHIMATE_V2_DOCS_OVERLAY: ProfileDocsOverlay = {
  summary: SUMMARY,
  entityTypes: ENTITY_TYPES,
  relationTypes: RELATION_TYPES,
  commonPatterns: COMMON_PATTERNS,
  constraints: CONSTRAINTS,
  examples: EXAMPLES,
  antiPatterns: ANTI_PATTERNS,
};

/**
 * §4: the canonical `docs` block of archimate@2 — the generated valueCodec,
 * tabTemplate (marker re-pinned to the archimate@2 native pin) and rowRules over
 * the sparse commonPatterns-led overlay, in the §3.3(c) key order with every
 * nested map UTF-16 ascending. Deterministic and side-effect free: the S8a
 * builder stays the single producer of the generated prose (D-09).
 */
export function buildArchimateDocs(): Readonly<Record<string, unknown>> {
  const marker = { ...((GENERATED["tabTemplate"] as Json)["marker"] as Json), metamodel: PIN.metamodel, ref: PIN.ref };
  return {
    summary: SUMMARY,
    valueCodec: GENERATED["valueCodec"],
    tabTemplate: { header: ["type", "key", "value"], marker },
    rowRules: GENERATED["rowRules"],
    entityTypes: sortDeep(ENTITY_TYPES),
    relationTypes: sortDeep(RELATION_TYPES),
    commonPatterns: COMMON_PATTERNS.map(sortDeep),
    constraints: sortDeep(CONSTRAINTS),
    examples: EXAMPLES.map((e) => sortDeep(e) as ProfileDocsExample),
    antiPatterns: ANTI_PATTERNS.map(sortDeep),
  };
}
