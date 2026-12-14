import { makeRefstdDiagnostic, type RefstdDiagnosticCode } from "./codes.js";
import { CLOSED_TABLE_COLUMNS, type LayerRow, type NodeRow, type RegistryTableKind, type RelationRow, type StandardRow } from "./row-types.js";
import { REFSTD_RULES_DESCRIPTOR } from "./rules.js";
import type { EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import type { Pin } from "../ontology-guardian/types.js";

export interface RefstdCheckInput {
  readonly standards: readonly StandardRow[];
  readonly layers: readonly LayerRow[];
  readonly nodes: readonly NodeRow[];
  readonly relations: readonly RelationRow[];
  readonly rulesPin?: Pin;
  readonly sliceNodeIds?: readonly string[];
}

export interface RefstdCsvInput {
  readonly standardsCsv: unknown;
  readonly layersCsv: unknown;
  readonly nodesCsv: unknown;
  readonly relationsCsv: unknown;
  readonly rulesPin?: Pin;
  readonly sliceNodeIds?: readonly string[];
}

export interface ReferenceReceipt {
  readonly referenceDigest: string;
  readonly rulesPin: Pin;
}

export type RefstdReceiptResult =
  | { readonly ok: true; readonly diagnostics: readonly []; readonly receipt: ReferenceReceipt }
  | { readonly ok: false; readonly diagnostics: readonly EngramDiagnostic[] };

export const STANDARD_KINDS = new Set<string>(REFSTD_RULES_DESCRIPTOR.standardKinds);
export const LAYER_KINDS = new Set<string>(Object.keys(REFSTD_RULES_DESCRIPTOR.layerKinds));
export const NODE_TYPES = new Set<string>(Object.values(REFSTD_RULES_DESCRIPTOR.layerKinds).flat());
export const LICENSE_STATUSES = new Set<string>(REFSTD_RULES_DESCRIPTOR.licenseStatuses);
export const SOURCE_ACCESS = new Set<string>(REFSTD_RULES_DESCRIPTOR.sourceAccessValues);
export const EVIDENCE_VALUES = new Set<string>(REFSTD_RULES_DESCRIPTOR.evidenceValues);
export const RELATION_TYPES = new Set<string>(Object.keys(REFSTD_RULES_DESCRIPTOR.relationMatrix));

const ALLOWED_COLS: Readonly<Record<RegistryTableKind, ReadonlySet<string>>> = {
  node: new Set(CLOSED_TABLE_COLUMNS.node),
  standard: new Set(CLOSED_TABLE_COLUMNS.standard),
  layer: new Set(CLOSED_TABLE_COLUMNS.layer),
  relation: new Set(CLOSED_TABLE_COLUMNS.relation),
};

export const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
export const strOf = (v: unknown): string => (typeof v === "string" ? v : "");

export function pushDiag(
  diags: EngramDiagnostic[],
  code: RefstdDiagnosticCode,
  path: string,
  subjectRef: string,
  message: string,
  extra?: { readonly nodeId?: string; readonly edgeIndex?: number },
): void {
  diags.push(makeRefstdDiagnostic(code, subjectRef, message, { path, ...extra }));
}

export function checkAllowedKeys(row: object, kind: RegistryTableKind, path: string, subjectRef: string, diags: EngramDiagnostic[]): void {
  const allowed = ALLOWED_COLS[kind];
  for (const key of Object.keys(row)) {
    if (!allowed.has(key)) pushDiag(diags, "refstd-column-invalid", `${path}/${key}`, subjectRef, `Foreign column "${key}" is not allowed.`);
  }
}

export function licenseWiderThan(nodeStatus: string, layerStatus: string): boolean {
  if (nodeStatus === "unverified" || layerStatus === "open") return false;
  if (layerStatus === "unverified") return true;
  return nodeStatus !== layerStatus;
}

export function checkCustodyFields(
  row: { version?: unknown; source_access?: unknown; license_status?: unknown; evidence?: unknown; source_ref?: unknown; definition?: unknown },
  path: string,
  subjectRef: string,
  requireAll: boolean,
  diags: EngramDiagnostic[],
  nodeId?: string,
): void {
  const extra = nodeId !== undefined ? { nodeId } : undefined;
  const ver = row.version;
  const acc = row.source_access;
  const lic = row.license_status;
  const ev = row.evidence;
  const ref = strOf(row.source_ref);
  const def = strOf(row.definition);

  if ((requireAll || ver !== "") && !nonEmpty(ver)) {
    pushDiag(diags, "refstd-column-invalid", `${path}/version`, subjectRef, "Column version must be non-empty.", extra);
  }
  if ((requireAll || acc !== "") && (typeof acc !== "string" || !SOURCE_ACCESS.has(acc))) {
    pushDiag(diags, "refstd-column-invalid", `${path}/source_access`, subjectRef, `Invalid source_access "${String(acc)}".`, extra);
  }
  if ((requireAll || lic !== "") && (typeof lic !== "string" || !LICENSE_STATUSES.has(lic))) {
    pushDiag(diags, "refstd-column-invalid", `${path}/license_status`, subjectRef, `Invalid license_status "${String(lic)}".`, extra);
  }
  if ((requireAll || ev !== "") && (typeof ev !== "string" || !EVIDENCE_VALUES.has(ev))) {
    pushDiag(diags, "refstd-column-invalid", `${path}/evidence`, subjectRef, `Invalid evidence "${String(ev)}".`, extra);
  }
  if (def.trim().length > 0) {
    if (ev !== "read") pushDiag(diags, "refstd-custody-violation", `${path}/definition`, subjectRef, 'Only evidence "read" may carry a definition.', extra);
    if (lic === "unverified" || lic === "interface") {
      pushDiag(diags, "refstd-custody-violation", `${path}/definition`, subjectRef, `Definition is forbidden under license_status "${String(lic)}".`, extra);
    }
  }
  if ((requireAll || ev !== "") && ev !== "not-found" && ref.trim().length === 0) {
    pushDiag(diags, "refstd-source-ref-missing", `${path}/source_ref`, subjectRef, "source_ref is required unless evidence is not-found.", extra);
  }
}
