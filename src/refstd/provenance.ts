// Sector reference-standard engine, lot N2: provenance of a core element and of a bridge row (r3 §3, r4 §3).

export const PROVENANCE_KINDS = Object.freeze(["core-element", "bridge-row"] as const);
export const LINEAGE_INDEPENDENCE = Object.freeze(["independent", "unknown", "target"] as const);
export const PROVENANCE_CODES = Object.freeze([
  "refstd-provenance-invalid", "refstd-provenance-authored-from-missing", "refstd-provenance-record-missing",
  "refstd-provenance-target-family", "refstd-provenance-source-missing", "refstd-provenance-family-mismatch",
  "refstd-provenance-lineage-missing", "refstd-provenance-lineage-cycle", "refstd-provenance-lineage-unknown",
  "refstd-provenance-lineage-not-independent", "refstd-provenance-lineages-insufficient",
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
/** A row of the source ledger: the family the cited ledger id belongs to (r3 §3). */
export interface SourceRef { readonly ledgerId: string; readonly family: string }
export interface ProvenanceCitation { readonly ledgerId: string; readonly locator: string; readonly family: string }
export interface ProvenanceRecord {
  readonly element: string; readonly kind: ProvenanceKind; readonly authoredFrom?: string;
  readonly citations?: readonly ProvenanceCitation[]; readonly trainingIndependence?: "unverifiable";
}
export interface ProvenanceContext { readonly lineages: readonly LineageRow[]; readonly sourceLedger: readonly SourceRef[]; readonly requiredElements?: readonly string[] }
export interface ProvenanceOk { readonly status: "ok"; readonly checked: number; readonly elements: readonly string[] }
export interface ProvenanceRefused { readonly status: "refused"; readonly code: ProvenanceCode; readonly element: string; readonly message: string }
export type ProvenanceResult = ProvenanceOk | ProvenanceRefused;

const RECORD_FIELDS = new Set(["element", "kind", "authoredFrom", "citations", "trainingIndependence"]);
const CITATION_FIELDS = new Set(["ledgerId", "locator", "family"]);
const LINEAGE_FIELDS = new Set(["family", "independence", "derivedFrom"]);
const SOURCE_FIELDS = new Set(["ledgerId", "family"]);
export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const inList = <T extends string>(allowed: readonly T[], v: unknown): v is T => typeof v === "string" && (allowed as readonly string[]).includes(v);
export const isText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.trim() !== "unknown";

/** Runs `work`, closing any hostile read as `closed`: no unhandled throw leaves the engine. */
export function guarded<T>(closed: T, work: () => T): T {
  try { return work(); } catch { return closed; }
}
/** A closed snapshot: data fields only, one descriptor read each, no symbol, hidden or inherited extra. */
export function ownFields(raw: unknown, allowed: ReadonlySet<string>): Record<string, unknown> | null {
  if (!isRecord(raw) || Object.getOwnPropertySymbols(raw).length > 0) return null;
  const fields: Record<string, unknown> = {};
  for (const name of Object.getOwnPropertyNames(raw)) {
    const field = Object.getOwnPropertyDescriptor(raw, name);
    if (field === undefined || !field.enumerable || !("value" in field) || !allowed.has(name)) return null;
    fields[name] = field.value;
  }
  return fields;
}

const refuse = (code: ProvenanceCode, element: string, message: string): ProvenanceRefused => Object.freeze({ status: "refused", code, element, message });
const invalid = (element: string, message: string): ProvenanceRefused => refuse("refstd-provenance-invalid", element, message);

function shapeOf(raw: unknown): ProvenanceRecord | ProvenanceRefused {
  const fields = ownFields(raw, RECORD_FIELDS);
  if (fields === null) return invalid("", "a provenance record is a closed object");
  if (!isText(fields.element)) return invalid("", "element must be known text");
  const element = fields.element;
  if (!inList(PROVENANCE_KINDS, fields.kind)) return invalid(element, "kind is unknown");
  if (fields.trainingIndependence !== undefined && fields.trainingIndependence !== "unverifiable") return invalid(element, "training-independence stays unverifiable");
  if (fields.citations !== undefined && !Array.isArray(fields.citations)) return invalid(element, "citations must be an array");
  for (const citation of fields.citations ?? []) {
    const cited = ownFields(citation, CITATION_FIELDS);
    if (cited === null || !isText(cited.ledgerId) || !isText(cited.locator) || !isText(cited.family)) return invalid(element, "a citation is a closed object with a ledgerId, a locator and a family");
  }
  return fields as unknown as ProvenanceRecord;
}

interface LineageView { readonly row: LineageRow; readonly chain: readonly string[] }

/** Indexes `lineages.csv` over its complete ancestry: a missing ancestor or a cycle refuses the whole table. */
function lineageIndex(rows: unknown): Map<string, LineageView> | ProvenanceRefused {
  if (!Array.isArray(rows)) return invalid("", "lineages must be an array");
  const byFamily = new Map<string, LineageRow>();
  for (const raw of rows) {
    const fields = ownFields(raw, LINEAGE_FIELDS);
    if (fields === null || !isText(fields.family)) return invalid("", "a lineage row is a closed object naming its family");
    if (!inList(LINEAGE_INDEPENDENCE, fields.independence)) return invalid(fields.family, "a lineage independence value is unknown");
    if (fields.derivedFrom !== undefined && !isText(fields.derivedFrom)) return invalid(fields.family, "derivedFrom must be known text");
    if (byFamily.has(fields.family)) return invalid(fields.family, `lineage ${fields.family} is repeated`);
    byFamily.set(fields.family, fields as unknown as LineageRow);
  }
  const index = new Map<string, LineageView>();
  for (const [family, row] of byFamily) {
    const chain = [family];
    let cursor: string | undefined = row.derivedFrom;
    while (cursor !== undefined) {
      if (chain.includes(cursor)) return refuse("refstd-provenance-lineage-cycle", family, `lineage ${family} derives from itself`);
      if (!byFamily.has(cursor)) return refuse("refstd-provenance-lineage-missing", family, `lineage ${cursor} is not in lineages.csv`);
      chain.push(cursor);
      cursor = byFamily.get(cursor)?.derivedFrom;
    }
    index.set(family, { row, chain });
  }
  return index;
}

/** Indexes the source ledger: the family a cited ledger id belongs to is never the citation's own claim. */
function sourceIndex(rows: unknown): Map<string, string> | ProvenanceRefused {
  if (!Array.isArray(rows)) return invalid("", "the source ledger must be an array");
  const index = new Map<string, string>();
  for (const raw of rows) {
    const fields = ownFields(raw, SOURCE_FIELDS);
    if (fields === null || !isText(fields.ledgerId) || !isText(fields.family)) return invalid("", "a source record is a closed object with a ledgerId and a family");
    if (index.has(fields.ledgerId)) return invalid(fields.ledgerId, `source ${fields.ledgerId} is repeated`);
    index.set(fields.ledgerId, fields.family);
  }
  return index;
}

function citationFault(record: ProvenanceRecord, index: Map<string, LineageView>, sources: Map<string, string>): ProvenanceRefused | null {
  const views: LineageView[] = [];
  for (const citation of record.citations ?? []) {
    const owner = sources.get(citation.ledgerId);
    if (owner === undefined) return refuse("refstd-provenance-source-missing", record.element, `source ${citation.ledgerId} is not in the source ledger`);
    if (owner !== citation.family) return refuse("refstd-provenance-family-mismatch", record.element, `source ${citation.ledgerId} belongs to ${owner}, not ${citation.family}`);
    const view = index.get(citation.family);
    if (view === undefined) return refuse("refstd-provenance-lineage-missing", record.element, `lineage ${citation.family} is not in lineages.csv`);
    if (view.chain.some((family) => index.get(family)?.row.independence === "target")) return refuse("refstd-provenance-target-family", record.element, `target family ${citation.family} is never a lineage`);
    if (view.row.independence === "unknown") return refuse("refstd-provenance-lineage-unknown", record.element, `lineage ${citation.family} is unknown and does not count`);
    views.push(view);
  }
  for (const [at, view] of views.entries()) {
    for (const other of views.slice(at + 1)) {
      if (!view.chain.some((family) => other.chain.includes(family))) continue;
      return refuse("refstd-provenance-lineage-not-independent", record.element, `lineages ${view.row.family} and ${other.row.family} are one lineage`);
    }
  }
  if (record.kind === "core-element" && new Set(views.map((view) => view.row.family)).size < 2) {
    return refuse("refstd-provenance-lineages-insufficient", record.element, "a core element needs two independent lineages");
  }
  return null;
}

const authoredFromFault = (record: ProvenanceRecord): ProvenanceRefused | null =>
  isText(record.authoredFrom) ? null : refuse("refstd-provenance-authored-from-missing", record.element, `${record.kind} ${record.element} has no authored_from`);

/** Checks the provenance records of core elements and bridge rows against `lineages.csv` and the source ledger (r3 §3, r4 §3). */
export function checkProvenance(records: readonly unknown[], ctx: ProvenanceContext): ProvenanceResult {
  return guarded<ProvenanceResult>(invalid("", "the provenance request cannot be read"), () => {
    if (!isRecord(ctx)) return invalid("", "context is an object");
    const lineages = lineageIndex(ctx.lineages);
    if ("status" in lineages) return lineages;
    const sources = sourceIndex(ctx.sourceLedger);
    if ("status" in sources) return sources;
    if (!Array.isArray(records)) return invalid("", "records must be an array");
    if (ctx.requiredElements !== undefined && (!Array.isArray(ctx.requiredElements) || !ctx.requiredElements.every(isText))) return invalid("", "requiredElements must be known text");
    const elements: string[] = [];
    for (const raw of records) {
      const record = shapeOf(raw);
      if ("status" in record) return record;
      const fault = authoredFromFault(record) ?? citationFault(record, lineages, sources);
      if (fault !== null) return fault;
      if (elements.includes(record.element)) return invalid(record.element, `the provenance record of ${record.element} is repeated`);
      elements.push(record.element);
    }
    for (const element of ctx.requiredElements ?? []) {
      if (!elements.includes(element)) return refuse("refstd-provenance-record-missing", element, `${element} has no provenance record`);
    }
    return Object.freeze({ status: "ok", checked: elements.length, elements: Object.freeze([...elements].sort()) });
  });
}
