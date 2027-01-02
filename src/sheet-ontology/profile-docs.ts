// S8a: §4 LLM-readability `docs` builder for native metamodel rows. valueCodec,
// tabTemplate and rowRules are generated (D-09 zero drift: enums, bounds,
// required flags and full type labels live only in the formal
// entityTypes/relationTypes declarations, never duplicated in docs);
// entityTypes/relationTypes are sparse hand-authored overlays (all type ids
// and labels already appear verbatim in the formal block of the same row).
// `docs` is a non-hashed sibling (D-06): the S8a tests prove
// contentDiagramDigest(withDocs) === contentDiagramDigest(withoutDocs).
// archimate@2's commonPatterns-led sparse overlay is lot S8b. The marker schema
// and its YAML cell come from docs-marker.ts, their single source. Zero node:*.
import type { NativeAttributeValue } from "../ontology-guardian/diagram-native-types.js";
import { currentExampleRows, markerCell, markerSchema, markerSchema0xy, type MarkerPin } from "./docs-marker.js";
import { NATIVE_DIAGRAM_PROFILE_PINS, NATIVE_EXACT_PINS_0XY } from "./metamodel-pins.js";
import { fwdSlash } from "../comment-safe.js";

export interface ProfileDocsExample { readonly rows: readonly (readonly string[])[]; readonly title: string; }
export interface ProfileDocsOverlay {
  readonly summary: string;
  readonly entityTypes: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly relationTypes: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  readonly commonPatterns?: readonly Readonly<Record<string, string>>[];
  readonly constraints?: Readonly<Record<string, string>>;
  readonly examples: readonly ProfileDocsExample[];
  readonly antiPatterns: readonly Readonly<Record<string, string>>[];
}

/** D-09: the codec keys are closed by the formal `NativeAttributeValue` kinds, so a new kind breaks the build. */
export type ValueCodecKey =
  | Exclude<NativeAttributeValue["kind"], "text" | "enum" | "reference" | "unknown">
  | "text_enum_reference" | "endpoints" | "unknownAttr";

/** §3.2 bijection table rendered as the closed valueCodec map (identical for every profile). */
const VALUE_CODEC: Readonly<Record<ValueCodecKey, string>> = {
  boolean: "Bare true or false.",
  collection: "YAML sequence [a, b] (decoded by item schema).",
  date: 'Double-quoted ISO string ("2026-12-07").',
  endpoints: "Distinct non-reserved binary roles as <role>: <target>; else endpoints: [{ role, target }]. Never write direction.",
  quantity: "Flow map { value: 5, unit: min } (finite decimal numbers; no .inf/.nan/0x/0o).",
  struct: "Mapping { type: <typedefId>, fields: { <field>: <value> } }.",
  text_enum_reference: 'YAML string; quote if number/bool/null-looking ("123", "true").',
  unknownAttr: "Explicit { $kind: <kind>, ... } required; bare values refused.",
};

/** D-09: every formal kind on the §3.2 table — the total map that makes a new kind a compile error. */
export const KIND_TO_CODEC_KEY: Readonly<Record<NativeAttributeValue["kind"], ValueCodecKey>> = {
  boolean: "boolean", collection: "collection", date: "date", enum: "text_enum_reference",
  quantity: "quantity", reference: "text_enum_reference", struct: "struct", text: "text_enum_reference",
};

/** §1.3/§1.5 row rules every diagram tab shares (generated, never per-profile). */
const ROW_RULES: readonly string[] = [
  "One row per unique entity; reuse by entity:<id> across multiple relation rows.",
  "YAML 1.2 Core mappings only; no anchors (&" + fwdSlash() + "*), no << merge keys, no explicit tags (! or !!).",
  "Optional column 'part' (1, 2, ...) splits any YAML cell > 30,000 UTF-16 chars or > 240 line feeds.",
];

/** §3.3(c): docs keeps its fixed top-level order; nested maps sort UTF-16 ascending, sequences keep author order. */
const sortDeep = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sortDeep) : typeof v === "object" && v !== null
    ? Object.fromEntries(Object.keys(v as Record<string, unknown>).sort().map((k) => [k, sortDeep((v as Record<string, unknown>)[k])]))
    : v;

/** §1.2/§3.3(a): the marker cell a generated tab starts from — docs-marker's schema plus the §1.2 default profileRefs. */
const marker = (pin: MarkerPin, documentId: string): string => markerCell(pin, documentId, [`${pin.metamodel}@${pin.ref.split(".")[0]}`]);

const GENERIC: ProfileDocsOverlay = {
  summary: "Generic boxes-and-lines base (generic@2): node, container, legend entities; link, contains, association relations.",
  entityTypes: {
    node: { desc: "Standalone box carrying the full generic attribute set.", avoid: "Do not invent domain-specific types here; derive a concrete profile instead." },
    container: { desc: "Box that owns children through contains links.", avoid: "Not for reuse; a reused box stays one entity row." },
  },
  relationTypes: {
    link: { desc: "Directed connection between two entities or ports." },
    contains: { desc: "Tree containment; the parent is a container or legend." },
    association: { desc: "Undirected multi-entity grouping (explicit endpoints form)." },
  },
  constraints: { containment: "contains links form an acyclic tree rooted at a container or legend." },
  examples: [{ title: "Node attributes and a link", rows: [
    ["meta", "engram.diagram", marker({ metamodel: "generic", ref: "2.0.0" }, "document:demo-generic")],
    ["entity", "entity:a", "type: node\nattributes:\n  category: demo\n  createdAt: \"2026-12-07\"\n  duration: { value: 30, unit: min }\n  name: Node A\n  owner: entity:b\n  pinned: true\n  state: active\n  tags: [alpha, beta]\n  weight: { value: 5, unit: unit }"],
    ["entity", "entity:b", "type: node\nattributes:\n  name: Node B"],
    ["relation", "relation:r1", "type: link\nsource: entity:a\ntarget: entity:b\nattributes:\n  label: connects"],
  ] }],
  antiPatterns: [{ bad: "Duplicate box for a reused component", fix: "Keep one entity row and add relation rows that cite it.", why: "Violates unique identity (R2)" }],
};

const UML: ProfileDocsOverlay = {
  summary: "UML class model (uml@2): class, interface, package, property, operation, stereotype entities; association, generalization, dependency, packageContainment relations.",
  entityTypes: {
    class: { desc: "Type whose members are separate property/operation entity rows.", avoid: "Do not nest members inside the class row." },
    stereotype: { desc: "Named extension applied through the stereotypes collection.", avoid: "Target type must be permitted by the formal extends enum." },
    multiplicity: { desc: "Abstract lower/upper bound struct used by association ends.", avoid: "Never an entity row; reference it as a struct type." },
  },
  relationTypes: {
    association: { desc: "Typed edge between classes or interfaces with per-end multiplicity and aggregation." },
    generalization: { desc: "is-a edge between classes or interfaces; forms an acyclic dag." },
    dependency: { desc: "Usage edge without structural ownership." },
    packageContainment: { desc: "Tree ownership of entities by a package." },
  },
  constraints: { "uml-generalization": "generalization edges form an acyclic dag.", "uml-package-containment": "packageContainment links form an acyclic tree." },
  examples: [{ title: "Classes with a stereotype and an association", rows: [
    ["meta", "engram.diagram", marker({ metamodel: "uml", ref: "2.0.0" }, "document:demo-uml")],
    ["entity", "entity:order", "type: class\nattributes:\n  abstract: false\n  isStatic: false\n  name: Order\n  stereotypes: [entity:st-1]\n  visibility: public"],
    ["entity", "entity:item", "type: class\nattributes:\n  name: Item\n  visibility: private"],
    ["entity", "entity:st-1", "type: stereotype\nattributes:\n  extends: [class]\n  name: persistent"],
    ["relation", "relation:r1", "type: association\nsource: entity:order\ntarget: entity:item\nattributes:\n  sourceAggregation: none\n  sourceMultiplicity: { type: multiplicity, fields: { lower: { value: 1, unit: unit }, upper: { value: 1, unit: unit } } }\n  targetAggregation: composite\n  targetMultiplicity: { type: multiplicity, fields: { lower: { value: 0, unit: unit }, upper: { value: -1, unit: unit } } }"],
  ] }],
  antiPatterns: [{ bad: "Class members modeled as inline YAML keys", fix: "Add property/operation entity rows and link them.", why: "The sheet models one concept per row" }],
};

const ARCHI: ProfileDocsOverlay = {
  summary: "Software/storage components and repos (archi@1). Do NOT model workflow steps here.",
  entityTypes: {
    service: { desc: "Long-running networked capability.", avoid: "Not a user action." },
    store: { desc: "Persisted data with a writer policy.", avoid: "Not a config file; use artifact." },
    component: { desc: "Code unit in a package or system.", avoid: "Not a process; use runtime." },
    runtime: { desc: "Executing process (CLI, daemon, job).", avoid: "Not the machine; use host." },
    package: { desc: "Deployable grouping in a system.", avoid: "Not a repo folder; use repo." },
    actor: { desc: "Human, agent or org.", avoid: "Not a system; use system." },
    host: { desc: "Machine a runtime runs on.", avoid: "Not a process; use runtime." },
    repo: { desc: "Source tree of a package.", avoid: "Not a folder; use package." },
  },
  relationTypes: {
    accesses: { desc: "Reads, appends or writes a store." },
    partOf: { desc: "Belongs to a package or system." },
    runsOn: { desc: "Executes on a host." },
    ownedBy: { desc: "Actor owns a repo or system." },
  },
  commonPatterns: [
    { note: "Service reads or writes a store", relation: "accesses", source: "service", target: "store" },
    { note: "Component in a package", relation: "partOf", source: "component", target: "package" },
    { note: "Runtime runs on a host", relation: "runsOn", source: "runtime", target: "host" },
    { note: "Actor owns a repo", relation: "ownedBy", source: "repo", target: "actor" },
  ],
  constraints: { "archi-composition": "partOf links form an acyclic tree." },
  examples: [{ title: "Service reads a store", rows: [
    ["meta", "engram.diagram", marker({ metamodel: "archi", ref: "1.0.0" }, "document:demo-archi")],
    ["entity", "entity:svc-a", "type: service\nattributes:\n  category: demo\n  evidence: [src/gw.ts:1]\n  lifecycle: current\n  name: Gateway\n  role: Routes traffic"],
    ["entity", "entity:db-1", "type: store\nattributes:\n  category: demo\n  evidence: [src/db.ts:1]\n  form: database\n  lifecycle: current\n  name: Sessions\n  role: Holds sessions\n  writerPolicy: single-writer"],
    ["relation", "relation:r1", "type: accesses\nsource: entity:svc-a\ntarget: entity:db-1\nattributes:\n  evidence: [src/gw.ts:44]\n  label: reads\n  lifecycle: current\n  mode: read"],
  ] }],
  antiPatterns: [
    { bad: "Duplicate box for a reused DB", fix: "Keep one entity row; cite it in relation rows.", why: "Violates unique identity (R2)" },
  ],
};

const OVERLAYS: Readonly<Record<string, ProfileDocsOverlay>> = { "generic@2": GENERIC, "uml@2": UML, "archi@1": ARCHI };

/**
 * §4: the canonical `docs` block of a native profile — the generated valueCodec,
 * tabTemplate (marker pinned to the native (metamodel, ref) pin) and rowRules
 * over the sparse hand-authored overlay, in the §3.3(c) key order with every
 * nested map UTF-16 ascending. Null for profiles without an overlay
 * (archimate@2 is lot S8b; bpmn@2 and the @1 skeletons have none).
 */
export function buildProfileDocs(profileId: string): Readonly<Record<string, unknown>> | null {
  return profileDocs(profileId, false);
}

export function buildProfileDocs0xy(profileId: string): Readonly<Record<string, unknown>> | null {
  return profileDocs(profileId, true);
}

function profileDocs(profileId: string, current: boolean): Readonly<Record<string, unknown>> | null {
  const pin = (current ? NATIVE_EXACT_PINS_0XY : NATIVE_DIAGRAM_PROFILE_PINS).find(p => p.profileId === profileId);
  if (!pin || (current && pin.metamodel === "archi" && pin.ref !== "0.2.0")) return null;
  const sourceId = current ? Object.keys(OVERLAYS).find(id => id.startsWith(pin.metamodel + "@")) ?? "" : profileId;
  const overlay = OVERLAYS[sourceId];
  if (overlay === undefined) return null;
  const tabTemplate = { header: ["type", "key", "value"], marker: sortDeep(current ? markerSchema0xy(pin) : markerSchema(pin)) };
  return {
    summary: current ? overlay.summary.replace(sourceId, pin.profileId) : overlay.summary,
    valueCodec: VALUE_CODEC,
    tabTemplate,
    rowRules: ROW_RULES,
    entityTypes: sortDeep(overlay.entityTypes),
    relationTypes: sortDeep(overlay.relationTypes),
    ...(overlay.commonPatterns === undefined ? {} : { commonPatterns: overlay.commonPatterns.map(sortDeep) }),
    ...(overlay.constraints === undefined ? {} : { constraints: sortDeep(overlay.constraints) }),
    examples: overlay.examples.map(e => sortDeep(current ? { ...e, rows: currentExampleRows(e.rows, pin) } : e) as ProfileDocsExample),
    antiPatterns: overlay.antiPatterns.map(sortDeep),
  };
}
