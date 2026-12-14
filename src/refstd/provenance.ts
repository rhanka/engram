// Sector reference-standard engine, lot N2: provenance of a core element and of a bridge row (r3 §3, r4 §3).

export const PROVENANCE_KINDS = Object.freeze(["core-element", "bridge-row"] as const);
export const LINEAGE_INDEPENDENCE = Object.freeze(["independent", "unknown", "target"] as const);
export const PROVENANCE_CODES = Object.freeze([
  "refstd-provenance-invalid",
  "refstd-provenance-authored-from-missing",
  "refstd-provenance-record-missing",
  "refstd-provenance-target-family",
  "refstd-provenance-lineage-missing",
  "refstd-provenance-lineage-unknown",
  "refstd-provenance-lineage-not-independent",
  "refstd-provenance-lineages-insufficient",
] as const);

export type ProvenanceKind = (typeof PROVENANCE_KINDS)[number];
export type LineageIndependence = (typeof LINEAGE_INDEPENDENCE)[number];
export type ProvenanceCode = (typeof PROVENANCE_CODES)[number];

/** The r0 profile's closed node types (r1 §1): each carries a record, or is re-authored (r3 §3). */
export const R0_CORE_TYPES = Object.freeze([
  "Layer", "Standard", "GlossaryTerm", "Capability", "Process", "InformationClass",
  "DataEntity", "DataAttribute", "ProductElement", "Component", "MessageObject",
] as const);

export interface LineageRow { readonly family: string; readonly independence: LineageIndependence; readonly derivedFrom?: string }
export interface ProvenanceCitation { readonly ledgerId: string; readonly locator: string; readonly family: string }
export interface ProvenanceRecord {
  readonly element: string;
  readonly kind: ProvenanceKind;
  readonly authoredFrom?: string;
  readonly citations?: readonly ProvenanceCitation[];
  readonly trainingIndependence?: "unverifiable";
}
export interface ProvenanceContext { readonly lineages: readonly LineageRow[]; readonly requiredElements?: readonly string[] }
export interface ProvenanceOk { readonly status: "ok"; readonly checked: number; readonly elements: readonly string[] }
export interface ProvenanceRefused {
  readonly status: "refused";
  readonly code: ProvenanceCode;
  readonly element: string;
  readonly message: string;
}
export type ProvenanceResult = ProvenanceOk | ProvenanceRefused;

const RECORD_FIELDS = new Set(["element", "kind", "authoredFrom", "citations", "trainingIndependence"]);
const CITATION_FIELDS = new Set(["ledgerId", "locator", "family"]);
const LINEAGE_FIELDS = new Set(["family", "independence", "derivedFrom"]);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const inList = <T extends string>(allowed: readonly T[], v: unknown): v is T =>
  typeof v === "string" && (allowed as readonly string[]).includes(v);
const isText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.trim() !== "unknown";
const refuse = (code: ProvenanceCode, element: string, message: string): ProvenanceRefused =>
  Object.freeze({ status: "refused", code, element, message });
const invalid = (element: string, message: string): ProvenanceRefused => refuse("refstd-provenance-invalid", element, message);

function shapeOf(raw: unknown): ProvenanceRecord | ProvenanceRefused {
  if (!isRecord(raw)) return invalid("", "a provenance record is an object");
  if (!isText(raw.element)) return invalid("", "element must be known text");
  const element = raw.element;
  for (const key of Object.keys(raw)) if (!RECORD_FIELDS.has(key)) return invalid(element, `unknown provenance field: ${key}`);
  if (!inList(PROVENANCE_KINDS, raw.kind)) return invalid(element, "kind is unknown");
  if (raw.trainingIndependence !== undefined && raw.trainingIndependence !== "unverifiable") {
    return invalid(element, "a model-authored element carries training-independence: unverifiable");
  }
  if (raw.citations !== undefined && !Array.isArray(raw.citations)) return invalid(element, "citations must be an array");
  for (const citation of raw.citations ?? []) {
    if (!isRecord(citation)) return invalid(element, "a citation is an object");
    for (const key of Object.keys(citation)) if (!CITATION_FIELDS.has(key)) return invalid(element, `unknown citation field: ${key}`);
    if (!isText(citation.ledgerId) || !isText(citation.locator) || !isText(citation.family)) {
      return invalid(element, "a citation needs a ledgerId, a locator and a family");
    }
  }
  return raw as unknown as ProvenanceRecord;
}

function lineageIndex(rows: unknown): Map<string, LineageRow> | ProvenanceRefused {
  if (!Array.isArray(rows)) return invalid("", "lineages must be an array");
  const index = new Map<string, LineageRow>();
  for (const raw of rows) {
    if (!isRecord(raw)) return invalid("", "a lineage row is an object");
    if (!isText(raw.family)) return invalid("", "a lineage family is known text");
    if (!inList(LINEAGE_INDEPENDENCE, raw.independence)) return invalid(raw.family, "a lineage independence value is unknown");
    for (const key of Object.keys(raw)) if (!LINEAGE_FIELDS.has(key)) return invalid(raw.family, `unknown lineage field: ${key}`);
    if (raw.derivedFrom !== undefined && !isText(raw.derivedFrom)) return invalid(raw.family, "derivedFrom must be known text");
    if (index.has(raw.family)) return invalid(raw.family, `lineage ${raw.family} is repeated`);
    index.set(raw.family, raw as unknown as LineageRow);
  }
  return index;
}

function reaches(index: Map<string, LineageRow>, from: string, to: string): boolean {
  const seen = new Set<string>();
  let cursor: string | undefined = from;
  while (cursor !== undefined && !seen.has(cursor)) {
    if (cursor === to) return true;
    seen.add(cursor);
    cursor = index.get(cursor)?.derivedFrom;
  }
  return false;
}

function derivesFromTarget(index: Map<string, LineageRow>, family: string): boolean {
  const seen = new Set<string>();
  let cursor: string | undefined = family;
  while (cursor !== undefined && !seen.has(cursor)) {
    if (index.get(cursor)?.independence === "target") return true;
    seen.add(cursor);
    cursor = index.get(cursor)?.derivedFrom;
  }
  return false;
}

function citationFault(record: ProvenanceRecord, index: Map<string, LineageRow>): ProvenanceRefused | null {
  const families: string[] = [];
  for (const citation of record.citations ?? []) {
    const row = index.get(citation.family);
    if (row === undefined) return refuse("refstd-provenance-lineage-missing", record.element, `lineage ${citation.family} is not in lineages.csv`);
    if (derivesFromTarget(index, citation.family)) return refuse("refstd-provenance-target-family", record.element, `target family ${citation.family} is never a lineage`);
    if (row.independence === "unknown") return refuse("refstd-provenance-lineage-unknown", record.element, `lineage ${citation.family} is unknown and does not count`);
    families.push(citation.family);
  }
  for (const [at, family] of families.entries()) {
    for (const other of families.slice(at + 1)) {
      if (reaches(index, family, other) || reaches(index, other, family)) {
        return refuse("refstd-provenance-lineage-not-independent", record.element, `lineages ${family} and ${other} are one lineage`);
      }
    }
  }
  if (record.kind === "core-element" && new Set(families).size < 2) {
    return refuse("refstd-provenance-lineages-insufficient", record.element, "a core element needs two independent lineages");
  }
  return null;
}

function authoredFromFault(record: ProvenanceRecord): ProvenanceRefused | null {
  if (isText(record.authoredFrom)) return null;
  return refuse("refstd-provenance-authored-from-missing", record.element, `${record.kind} ${record.element} has no authored_from`);
}

/** Checks the provenance records of core elements and bridge rows against `lineages.csv` (r3 §3, r4 §3). */
export function checkProvenance(records: readonly unknown[], ctx: ProvenanceContext): ProvenanceResult {
  if (!isRecord(ctx)) return invalid("", "context is an object");
  const index = lineageIndex(ctx.lineages);
  if ("status" in index) return index;
  if (!Array.isArray(records)) return invalid("", "records must be an array");
  if (ctx.requiredElements !== undefined && (!Array.isArray(ctx.requiredElements) || !ctx.requiredElements.every(isText))) {
    return invalid("", "requiredElements must be known text");
  }
  const elements: string[] = [];
  for (const raw of records) {
    const shaped = shapeOf(raw);
    if ("status" in shaped) return shaped;
    const fault = authoredFromFault(shaped) ?? citationFault(shaped, index);
    if (fault !== null) return fault;
    if (elements.includes(shaped.element)) return invalid(shaped.element, `the provenance record of ${shaped.element} is repeated`);
    elements.push(shaped.element);
  }
  for (const element of ctx.requiredElements ?? []) {
    if (elements.includes(element)) continue;
    return refuse("refstd-provenance-record-missing", element, `${element} has no provenance record`);
  }
  return Object.freeze({ status: "ok", checked: elements.length, elements: Object.freeze([...elements].sort()) });
}
