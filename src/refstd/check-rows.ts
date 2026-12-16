import { parseMultiplicity } from "./rows.js";
import type { LayerRow, NodeRow, RelationRow, StandardRow } from "./row-types.js";
import {
  EVIDENCE_VALUES,
  LAYER_KINDS,
  LICENSE_STATUSES,
  NODE_TYPES,
  RELATION_TYPES,
  STANDARD_KINDS,
  checkAllowedKeys,
  checkCustodyFields,
  licenseWiderThan,
  nonEmpty,
  pushDiag,
} from "./check-custody.js";
import type { EngramDiagnostic } from "../ontology-guardian/diagnostics.js";

export function checkStandardRow(row: StandardRow, idx: number, diags: EngramDiagnostic[]): void {
  const path = `/standards/${idx}`;
  checkAllowedKeys(row, "standard", path, row.id, diags);
  if (!STANDARD_KINDS.has(row.kind)) {
    pushDiag(diags, "refstd-column-invalid", `${path}/kind`, row.id, `Invalid standard kind "${String(row.kind)}".`, { nodeId: row.id });
  }
  if (!nonEmpty(row.sector)) {
    pushDiag(diags, "refstd-column-invalid", `${path}/sector`, row.id, "Standard sector must be non-empty.", { nodeId: row.id });
  }
  checkCustodyFields(row, path, row.id, false, diags, row.id);
}

export function checkLayerRow(
  row: LayerRow,
  idx: number,
  standardIds: ReadonlySet<string>,
  seenLayerKeys: Set<string>,
  diags: EngramDiagnostic[],
): void {
  const path = `/layers/${idx}`;
  checkAllowedKeys(row, "layer", path, row.id, diags);
  if (!standardIds.has(row.standard)) {
    pushDiag(diags, "refstd-column-invalid", `${path}/standard`, row.id, `Unknown standard "${String(row.standard)}".`, { nodeId: row.id });
  }
  if (!LAYER_KINDS.has(row.kind)) {
    pushDiag(diags, "refstd-column-invalid", `${path}/kind`, row.id, `Invalid layer kind "${String(row.kind)}".`, { nodeId: row.id });
  } else if (row.kind === "none") {
    pushDiag(diags, "refstd-layer-membership", `${path}/kind`, row.id, 'Layer kind "none" is reserved for Standard/Layer.', { nodeId: row.id });
  }
  const key = `${row.standard}\0${row.kind}`;
  if (seenLayerKeys.has(key)) {
    pushDiag(diags, "refstd-layer-membership", `${path}/kind`, row.id, `Duplicate layer for standard "${row.standard}" and kind "${row.kind}".`, { nodeId: row.id });
  }
  seenLayerKeys.add(key);
  // Empty status is refused here; invalid nonempty statuses are refused once by checkCustodyFields below.
  if (row.license_status === "") {
    pushDiag(diags, "refstd-column-invalid", `${path}/license_status`, row.id, `Invalid layer license_status "${String(row.license_status)}".`, { nodeId: row.id });
  } else if (LICENSE_STATUSES.has(row.license_status) && row.license_status !== "unverified" && !nonEmpty(row.license_ref)) {
    pushDiag(diags, "refstd-custody-violation", `${path}/license_ref`, row.id, "Layer leaving unverified requires license_ref.", { nodeId: row.id });
  }
  checkCustodyFields(row, path, row.id, false, diags, row.id);
}

export function checkNodeRow(
  row: NodeRow,
  idx: number,
  standardIds: ReadonlySet<string>,
  effectiveLayer: LayerRow | undefined,
  diags: EngramDiagnostic[],
): void {
  const path = `/nodes/${idx}`;
  checkAllowedKeys(row, "node", path, row.id, diags);
  if (!standardIds.has(row.standard)) {
    pushDiag(diags, "refstd-column-invalid", `${path}/standard`, row.id, `Unknown standard "${String(row.standard)}".`, { nodeId: row.id });
  }
  if (!NODE_TYPES.has(row.type)) {
    pushDiag(diags, "refstd-column-invalid", `${path}/type`, row.id, `Invalid node type "${String(row.type)}".`, { nodeId: row.id });
  }
  checkCustodyFields(row, path, row.id, true, diags, row.id);
  if (row.type === "DataAttribute" && row.license_status === "unverified") {
    pushDiag(diags, "refstd-custody-violation", `${path}/license_status`, row.id, "DataAttribute is forbidden under license_status unverified.", { nodeId: row.id });
  }
  if (effectiveLayer && LICENSE_STATUSES.has(row.license_status) && LICENSE_STATUSES.has(effectiveLayer.license_status)) {
    if (licenseWiderThan(row.license_status, effectiveLayer.license_status)) {
      pushDiag(diags, "refstd-custody-violation", `${path}/license_status`, row.id, `Node license_status "${row.license_status}" is wider than layer "${effectiveLayer.license_status}".`, { nodeId: row.id });
    }
  }
}

export function checkRelationCustody(
  rel: RelationRow,
  idx: number,
  nodeMap: ReadonlyMap<string, NodeRow>,
  effectiveLayerByNode: ReadonlyMap<string, LayerRow>,
  sliceSet: ReadonlySet<string> | null,
  diags: EngramDiagnostic[],
): void {
  const path = `/relations/${idx}`;
  const extra = { edgeIndex: idx };
  checkAllowedKeys(rel, "relation", path, rel.id, diags);
  if (!RELATION_TYPES.has(rel.type)) pushDiag(diags, "refstd-column-invalid", `${path}/type`, rel.id, `Invalid relation type "${String(rel.type)}".`, extra);
  if (!nonEmpty(rel.version)) pushDiag(diags, "refstd-column-invalid", `${path}/version`, rel.id, "Relation version must be non-empty.", extra);
  if (!EVIDENCE_VALUES.has(rel.evidence)) {
    pushDiag(diags, "refstd-column-invalid", `${path}/evidence`, rel.id, `Invalid relation evidence "${String(rel.evidence)}".`, extra);
  } else if (rel.evidence !== "not-found" && !nonEmpty(rel.source_ref)) {
    pushDiag(diags, "refstd-source-ref-missing", `${path}/source_ref`, rel.id, "Relation source_ref is required unless not-found.", extra);
  }
  const endUnverified =
    nodeMap.get(rel.source)?.license_status === "unverified" ||
    nodeMap.get(rel.target)?.license_status === "unverified" ||
    effectiveLayerByNode.get(rel.source)?.license_status === "unverified" ||
    effectiveLayerByNode.get(rel.target)?.license_status === "unverified";
  for (const [col, mult] of [["source_multiplicity", rel.source_multiplicity], ["target_multiplicity", rel.target_multiplicity]] as const) {
    if (mult === undefined) continue;
    if (rel.type !== "associates") {
      pushDiag(diags, "refstd-column-invalid", `${path}/${col}`, rel.id, `Multiplicity is only allowed on associates, got "${rel.type}".`, extra);
    } else {
      const parsed = parseMultiplicity(mult.raw);
      if (!parsed.ok || !parsed.multiplicity || parsed.multiplicity.min !== mult.min || parsed.multiplicity.max !== mult.max) {
        pushDiag(diags, "refstd-column-invalid", `${path}/${col}`, rel.id, "Invalid relation multiplicity.", extra);
      }
    }
    if (endUnverified) pushDiag(diags, "refstd-custody-violation", `${path}/${col}`, rel.id, "Multiplicity is forbidden under license_status unverified.", extra);
  }
  if (rel.type === "has_attribute" && endUnverified) {
    pushDiag(diags, "refstd-custody-violation", path, rel.id, "has_attribute is forbidden under license_status unverified.", extra);
  }
  if (sliceSet && endUnverified && (!sliceSet.has(rel.source) || !sliceSet.has(rel.target))) {
    pushDiag(diags, "refstd-custody-violation", path, rel.id, "Unverified structural relation goes outside sliceNodeIds.", extra);
  }
}
