import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { sortDiagnostics, type EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import { makeRefstdDiagnostic, REFSTD_PROFILE_ID } from "./codes.js";
import { checkUniqueIds, parseLayerRows, parseNodeRows, parseRelationRows, parseStandardRows } from "./rows.js";
import type { LayerRow, NodeRow, RelationRow, StandardRow } from "./row-types.js";
import { REFSTD_RULES_DESCRIPTOR, REFSTD_RULES_PIN, checkRelationAllowed, nodeTypeAllowedInLayer } from "./rules.js";
import { LAYER_KINDS, NODE_TYPES, RELATION_TYPES, pushDiag, type RefstdCheckInput, type RefstdCsvInput, type RefstdReceiptResult } from "./check-custody.js";
import { snapshotRefstdInput } from "./check-snapshot.js";
import { checkLayerRow, checkNodeRow, checkRelationCustody, checkStandardRow } from "./check-rows.js";

export type { ReferenceReceipt, RefstdCheckInput, RefstdCsvInput, RefstdReceiptResult } from "./check-custody.js";

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const byId = <T extends { readonly id: string }>(rows: readonly T[]): T[] => [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

function groupRels(relations: readonly RelationRow[], type: string, keyFn: (r: RelationRow) => string): Map<string, RelationRow[]> {
  const m = new Map<string, RelationRow[]>();
  for (const r of relations) if (r.type === type) m.set(keyFn(r), [...(m.get(keyFn(r)) ?? []), r]);
  return m;
}

function resolveMembership(
  nodes: readonly NodeRow[],
  layerMap: ReadonlyMap<string, LayerRow>,
  nodeMap: ReadonlyMap<string, NodeRow>,
  relations: readonly RelationRow[],
  diags: EngramDiagnostic[],
): Map<string, LayerRow> {
  const inLayerBySrc = groupRels(relations, "in_layer", (r) => r.source);
  const hasAttrByTgt = groupRels(relations, "has_attribute", (r) => r.target);
  const effective = new Map<string, LayerRow>();
  nodes.forEach((n, i) => {
    const path = `/nodes/${i}`;
    if (n.type === "DataAttribute") return;
    if (n.type === "Standard" || n.type === "Layer") return pushDiag(diags, "refstd-layer-membership", path, n.id, `Type "${n.type}" belongs in standards/layers.`, { nodeId: n.id });
    const ins = inLayerBySrc.get(n.id) ?? [];
    if (ins.length !== 1) return pushDiag(diags, "refstd-layer-membership", path, n.id, `Node "${n.id}" must have one in_layer (found ${ins.length}).`, { nodeId: n.id });
    const layer = layerMap.get(ins[0]!.target);
    if (!layer) return pushDiag(diags, "refstd-layer-membership", path, n.id, `in_layer target "${ins[0]!.target}" is not a Layer.`, { nodeId: n.id });
    effective.set(n.id, layer);
    if (layer.standard !== n.standard) pushDiag(diags, "refstd-layer-membership", path, n.id, `Layer "${layer.id}" is in "${layer.standard}", not "${n.standard}".`, { nodeId: n.id });
    if (LAYER_KINDS.has(layer.kind) && !nodeTypeAllowedInLayer(n.type, layer.kind)) pushDiag(diags, "refstd-layer-membership", path, n.id, `Layer "${layer.kind}" disallows "${n.type}".`, { nodeId: n.id });
    if (n.layer !== "" && n.layer !== layer.id) pushDiag(diags, "refstd-layer-membership", `${path}/layer`, n.id, `Node layer "${n.layer}" disagrees with "${layer.id}".`, { nodeId: n.id });
  });
  nodes.forEach((n, i) => {
    if (n.type !== "DataAttribute") return;
    const path = `/nodes/${i}`;
    const owners = hasAttrByTgt.get(n.id) ?? [];
    if (owners.length !== 1) return pushDiag(diags, "refstd-layer-membership", path, n.id, `DataAttribute "${n.id}" must have one owner (found ${owners.length}).`, { nodeId: n.id });
    const owner = nodeMap.get(owners[0]!.source);
    if (!owner) return pushDiag(diags, "refstd-layer-membership", path, n.id, `DataAttribute owner "${owners[0]!.source}" not found.`, { nodeId: n.id });
    if (owner.standard !== n.standard) pushDiag(diags, "refstd-layer-membership", path, n.id, `Owner "${owner.id}" is in "${owner.standard}", not "${n.standard}".`, { nodeId: n.id });
    const ownerLayer = effective.get(owner.id);
    if (ownerLayer) {
      effective.set(n.id, ownerLayer);
      if (n.layer !== "" && n.layer !== ownerLayer.id) pushDiag(diags, "refstd-layer-membership", `${path}/layer`, n.id, `DataAttribute layer "${n.layer}" disagrees with "${ownerLayer.id}".`, { nodeId: n.id });
    }
  });
  for (const [layerId, rels] of groupRels(relations, "has_layer", (r) => r.target)) {
    const layer = layerMap.get(layerId);
    if (rels.length > 1) pushDiag(diags, "refstd-layer-membership", "/relations", layerId, `Layer "${layerId}" has multiple has_layer edges.`);
    for (const r of rels) if (layer && r.source !== layer.standard) pushDiag(diags, "refstd-layer-membership", "/relations", r.id, `has_layer "${r.source}" disagrees with "${layer.standard}".`);
  }
  return effective;
}

/** Run C1-C5 over an already-snapshotted plain input; returns sorted closed diagnostics. */
function runCheck(input: RefstdCheckInput): readonly EngramDiagnostic[] {
    const { standards, layers, nodes, relations } = input;
    const dupes = checkUniqueIds([...standards, ...layers, ...nodes, ...relations], "registry");
    if (dupes.length > 0) return dupes;

    const standardMap = new Map<string, StandardRow>(standards.map((s) => [s.id, s]));
    const layerMap = new Map<string, LayerRow>(layers.map((l) => [l.id, l]));
    const nodeMap = new Map<string, NodeRow>(nodes.map((n) => [n.id, n]));
    const standardIds = new Set(standardMap.keys());
    const diags: EngramDiagnostic[] = [];
    const seenLayerKeys = new Set<string>();
    standards.forEach((s, i) => checkStandardRow(s, i, diags));
    layers.forEach((l, i) => checkLayerRow(l, i, standardIds, seenLayerKeys, diags));
    const effective = resolveMembership(nodes, layerMap, nodeMap, relations, diags);
    nodes.forEach((n, i) => checkNodeRow(n, i, standardIds, effective.get(n.id), diags));
    const sliceSet = input.sliceNodeIds ? new Set(input.sliceNodeIds) : null;
    const endOf = (id: string): readonly [string, string] | null =>
      standardMap.has(id) ? ["Standard", id] : layerMap.has(id) ? ["Layer", layerMap.get(id)!.standard] : nodeMap.has(id) ? [nodeMap.get(id)!.type, nodeMap.get(id)!.standard] : null;
    relations.forEach((rel, i) => {
      checkRelationCustody(rel, i, nodeMap, effective, sliceSet, diags);
      if (!RELATION_TYPES.has(rel.type)) return;
      const [src, tgt] = [endOf(rel.source), endOf(rel.target)];
      if (!src || !tgt) {
        pushDiag(diags, "refstd-input-invalid", `/relations/${i}`, rel.id, `Unresolved endpoint on "${rel.id}".`, { edgeIndex: i });
        return;
      }
      if (NODE_TYPES.has(src[0]) && NODE_TYPES.has(tgt[0])) {
        const adm = checkRelationAllowed(rel.type, src[0], tgt[0]);
        if (!adm.allowed) pushDiag(diags, adm.code, `/relations/${i}`, rel.id, adm.reason, { edgeIndex: i });
        else if (rel.type !== "in_layer" && rel.type !== "has_layer" && rel.type !== "has_attribute" && src[1] !== tgt[1]) {
          pushDiag(diags, "refstd-relation-layer-disallowed", `/relations/${i}`, rel.id, `Relation "${rel.id}" crosses standards "${src[1]}" -> "${tgt[1]}".`, { edgeIndex: i });
        }
      }
    });
    return sortDiagnostics(diags);
}

/** Pure C1-C5 checker for reference-standard@1; returns sorted closed EngramDiagnostic errors, never throws. */
export function checkReferenceStandard(input: RefstdCheckInput): readonly EngramDiagnostic[] {
  try {
    const snap = snapshotRefstdInput(input);
    return snap.ok ? runCheck(snap.input) : [snap.diagnostic];
  } catch (err) {
    return [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, err instanceof Error ? err.message : "Check failed.")];
  }
}

/** Run C1-C5 and issue a deterministic { referenceDigest, rulesPin } receipt when clean. */
export function issueReferenceReceipt(input: RefstdCheckInput): RefstdReceiptResult {
  try {
    const snap = snapshotRefstdInput(input);
    if (!snap.ok) return { ok: false, diagnostics: [snap.diagnostic] };
    const diagnostics = runCheck(snap.input);
    if (diagnostics.length > 0) return { ok: false, diagnostics: diagnostics.map((d) => ({ ...d })) };
    const s = snap.input;
    const referenceDigest = digestOfPreimage({
      profile: REFSTD_RULES_DESCRIPTOR.profile, rulesPin: REFSTD_RULES_PIN,
      standards: byId(s.standards), layers: byId(s.layers), nodes: byId(s.nodes), relations: byId(s.relations),
    });
    return { ok: true, diagnostics: [], receipt: { referenceDigest, rulesPin: { ...REFSTD_RULES_PIN } } };
  } catch (err) {
    return { ok: false, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, err instanceof Error ? err.message : "Receipt failed.")] };
  }
}

/** Parse CSV tables via R3 and run C1-C5 checks; never throws. */
export function checkReferenceStandardCsv(input: RefstdCsvInput): readonly EngramDiagnostic[] {
  try {
    if (!isObj(input)) return [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, "CSV input must be an object.")];
    const descs = Object.getOwnPropertyDescriptors(input);
    for (const key of Reflect.ownKeys(input)) {
      const d = typeof key === "string" ? descs[key] : undefined;
      if (d === undefined || !d.enumerable || !("value" in d)) return [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, "CSV input carries a symbol, non-enumerable, or accessor property.")];
    }
    const val = (k: string): unknown => descs[k]?.value;
    const [s, l, n, r] = [parseStandardRows(val("standardsCsv")), parseLayerRows(val("layersCsv")), parseNodeRows(val("nodesCsv")), parseRelationRows(val("relationsCsv"))];
    const parseDiags = [...s.diagnostics, ...l.diagnostics, ...n.diagnostics, ...r.diagnostics];
    if (parseDiags.length > 0) return sortDiagnostics(parseDiags);
    return checkReferenceStandard({
      standards: s.rows, layers: l.rows, nodes: n.rows, relations: r.rows,
      ...(val("rulesPin") !== undefined ? { rulesPin: val("rulesPin") as RefstdCheckInput["rulesPin"] } : {}),
      ...(val("sliceNodeIds") !== undefined ? { sliceNodeIds: val("sliceNodeIds") as RefstdCheckInput["sliceNodeIds"] } : {}),
    });
  } catch (err) {
    return [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, err instanceof Error ? err.message : "CSV check failed.")];
  }
}
