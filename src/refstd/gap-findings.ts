// F1-F6 findings, layer resolution, and node status for reference-standard@1 (lot R6).
import { LAYER_KINDS, NODE_TYPES, RELATION_TYPES } from "./check-custody.js";
import { cmpCp, type NormOrgEdge, type NormOrgNode } from "./gap-normalize.js";
import type { GapFinding, GapFindingCode, OrgGapStatus, RefGapStatus } from "./gap-types.js";
import type { MappingRow } from "./mapping-types.js";
import type { LayerRow, Multiplicity, NodeRow, RelationRow } from "./row-types.js";
import { checkRelationAllowed, nodeTypeAllowedInLayer } from "./rules.js";

const normDef = (s: string): string => s.trim().replace(/\s+/g, " ");
const multDiffers = (a?: Multiplicity, b?: Multiplicity): boolean => a !== undefined && b !== undefined && (a.min !== b.min || a.max !== b.max);

export interface GapFindingsParams {
  readonly refNodes: ReadonlyMap<string, NodeRow>;
  readonly refLayers: ReadonlyMap<string, LayerRow>;
  readonly effectiveLayer: ReadonlyMap<string, LayerRow>;
  readonly refRelations: readonly RelationRow[];
  readonly orgNodes: ReadonlyMap<string, NormOrgNode>;
  readonly orgEdges: readonly NormOrgEdge[];
  readonly mappings: readonly MappingRow[];
  readonly unknownScopeIds: readonly { readonly kind: string; readonly id: string }[];
}

export function collectGapFindings(params: GapFindingsParams): readonly GapFinding[] {
  const findings: GapFinding[] = [];
  const add = (code: GapFindingCode, kind: string, subjectRef: string, relatedRefs: readonly string[], message: string): void => {
    findings.push({ code, kind, subjectRef, relatedRefs: [...relatedRefs].sort(cmpCp), message });
  };
  for (const u of params.unknownScopeIds) add("F1", u.kind, u.id, [], `Unknown ${u.kind} "${u.id}".`);

  const orgToRefIds = new Map<string, string[]>();
  const refToOrgIds = new Map<string, string[]>();
  const sameRefToOrgs = new Map<string, string[]>();
  for (const m of params.mappings) {
    const oNode = params.orgNodes.get(m.org_ref);
    if (!oNode) { add("F1", "unknown-org-id", m.id, [m.org_ref], `Mapping "${m.id}" cites unknown org_ref "${m.org_ref}".`); continue; }
    if (m.match === "no-counterpart") continue;
    const rNode = params.refNodes.get(m.reference_ref);
    if (!rNode) { add("F1", "unknown-ref-id", m.id, [m.reference_ref], `Mapping "${m.id}" cites unknown reference_ref "${m.reference_ref}".`); continue; }
    orgToRefIds.set(oNode.id, [...(orgToRefIds.get(oNode.id) ?? []), rNode.id]);
    refToOrgIds.set(rNode.id, [...(refToOrgIds.get(rNode.id) ?? []), oNode.id]);
    if (m.match === "same") sameRefToOrgs.set(rNode.id, [...(sameRefToOrgs.get(rNode.id) ?? []), oNode.id]);
    if (oNode.definition.trim() !== "" && rNode.definition.trim() !== "" && normDef(oNode.definition) !== normDef(rNode.definition)) {
      add("F2", "diverging-definitions", m.id, [oNode.id, rNode.id], `Definitions diverge between "${oNode.id}" and "${rNode.id}".`);
    }
    const rLayer = params.effectiveLayer.get(rNode.id);
    if (rLayer && oNode.type !== "" && NODE_TYPES.has(oNode.type) && !nodeTypeAllowedInLayer(oNode.type, rLayer.kind)) {
      add("F6", "type-layer-disallowed", oNode.id, [rNode.id, rLayer.id], `Type "${oNode.type}" is disallowed in layer kind "${rLayer.kind}".`);
    }
  }
  for (const oNode of params.orgNodes.values()) {
    const kind = oNode.layerKind || params.refLayers.get(oNode.layer)?.kind || (LAYER_KINDS.has(oNode.layer) ? oNode.layer : "");
    if (kind !== "" && oNode.type !== "" && NODE_TYPES.has(oNode.type) && !nodeTypeAllowedInLayer(oNode.type, kind)) {
      add("F6", "type-layer-disallowed", oNode.id, [kind], `Organisation type "${oNode.type}" is disallowed in layer kind "${kind}".`);
    }
  }
  for (const [refId, orgIds] of sameRefToOrgs) {
    const uniq = [...new Set(orgIds)].sort(cmpCp);
    if (uniq.length > 1) add("F5", "duplicate-same-mapping", refId, uniq, `Reference "${refId}" has "same" mappings from multiple org nodes.`);
  }
  const orgEdgeKey = new Map<string, NormOrgEdge[]>();
  for (const e of params.orgEdges) {
    if (!params.orgNodes.has(e.source)) add("F1", "unknown-org-id", e.id, [e.source], `Edge "${e.id}" cites unknown source "${e.source}".`);
    if (!params.orgNodes.has(e.target)) add("F1", "unknown-org-id", e.id, [e.target], `Edge "${e.id}" cites unknown target "${e.target}".`);
    const k = `${e.type}\0${e.source}\0${e.target}`;
    orgEdgeKey.set(k, [...(orgEdgeKey.get(k) ?? []), e]);
    const [oSrc, oTgt] = [params.orgNodes.get(e.source), params.orgNodes.get(e.target)];
    if (!oSrc || !oTgt || !RELATION_TYPES.has(e.type)) continue;
    if (NODE_TYPES.has(oSrc.type) && NODE_TYPES.has(oTgt.type)) {
      if (!checkRelationAllowed(e.type, oSrc.type, oTgt.type).allowed) {
        add("F4", "relation-domain-range-conflict", e.id, [oSrc.id, oTgt.id], `Edge "${e.id}" violates "${e.type}" domain/range (${oSrc.type} -> ${oTgt.type}).`);
      }
      continue;
    }
    for (const rSrcId of orgToRefIds.get(oSrc.id) ?? []) {
      for (const rTgtId of orgToRefIds.get(oTgt.id) ?? []) {
        const [rSrc, rTgt] = [params.refNodes.get(rSrcId), params.refNodes.get(rTgtId)];
        if (rSrc && rTgt && !checkRelationAllowed(e.type, rSrc.type, rTgt.type).allowed) {
          add("F4", "relation-domain-range-conflict", e.id, [rSrc.id, rTgt.id], `Edge "${e.id}" conflicts with "${e.type}" endpoints (${rSrc.type} -> ${rTgt.type}).`);
        }
      }
    }
  }
  for (const r of params.refRelations) {
    if (r.type === "in_layer" || r.type === "has_layer") continue;
    const oSrcs = [...new Set(refToOrgIds.get(r.source) ?? [])].sort(cmpCp);
    const oTgts = [...new Set(refToOrgIds.get(r.target) ?? [])].sort(cmpCp);
    for (const oSrc of oSrcs) {
      for (const oTgt of oTgts) {
        const matches = orgEdgeKey.get(`${r.type}\0${oSrc}\0${oTgt}`) ?? [];
        if (matches.length === 0) {
          add("F4", "relation-missing", r.id, [oSrc, oTgt], `Missing "${r.type}" relation between "${oSrc}" and "${oTgt}" for "${r.id}".`);
        } else {
          for (const oe of matches) {
            if (multDiffers(oe.sourceMult, r.source_multiplicity) || multDiffers(oe.targetMult, r.target_multiplicity)) {
              add("F3", "multiplicity-conflict", r.id, [oe.id, oSrc, oTgt], `Multiplicity conflict on "${r.id}" vs "${oe.id}".`);
            }
          }
        }
      }
    }
  }
  return findings.sort((a, b) =>
    cmpCp(a.code, b.code) || cmpCp(a.kind, b.kind) || cmpCp(a.subjectRef, b.subjectRef) ||
    cmpCp(a.relatedRefs.join("\0"), b.relatedRefs.join("\0")) || cmpCp(a.message, b.message),
  );
}

export function resolveEffectiveLayers(nodes: readonly NodeRow[], layers: readonly LayerRow[], relations: readonly RelationRow[]): ReadonlyMap<string, LayerRow> {
  const layerMap = new Map(layers.map((l) => [l.id, l]));
  const effective = new Map<string, LayerRow>();
  for (const r of relations) {
    if (r.type === "in_layer" && layerMap.has(r.target)) effective.set(r.source, layerMap.get(r.target)!);
  }
  for (const r of relations) {
    if (r.type === "has_attribute" && effective.has(r.source)) effective.set(r.target, effective.get(r.source)!);
  }
  for (const n of nodes) {
    if (!effective.has(n.id) && n.layer && layerMap.has(n.layer)) effective.set(n.id, layerMap.get(n.layer)!);
  }
  return effective;
}

export function refNodeStatus(id: string, evidence: string, matches: readonly string[], reviewedAbsent: ReadonlySet<string>): RefGapStatus {
  if (evidence === "not-found") return "not-assessable";
  if (matches.some((m) => m === "same" || m === "org-broader")) return "covered";
  if (matches.some((m) => m === "org-narrower" || m === "partial")) return "partial";
  return reviewedAbsent.has(id) ? "absent" : "unmapped";
}

export function orgNodeStatus(matches: readonly string[]): OrgGapStatus {
  if (matches.includes("same")) return "aligned";
  if (matches.some((m) => m === "org-broader" || m === "org-narrower" || m === "partial")) return "partial";
  if (matches.includes("no-counterpart")) return "specific";
  return "unmapped";
}
