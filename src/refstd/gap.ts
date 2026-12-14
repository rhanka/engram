// Reference-standard@1 deterministic gap computation (lot R6).
import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import { REFSTD_PROFILE_ID, makeRefstdDiagnostic } from "./codes.js";
import { collectGapFindings } from "./gap-findings.js";
import { cmpCp, isObj, normalizeOrgInstance, orgNodeStatus, refNodeStatus, resolveEffectiveLayers, verifyReferenceReceipt } from "./gap-normalize.js";
import {
  GAP_SCHEMA_V1,
  type GapLayerCounts,
  type GapOptions,
  type GapOrganisationInput,
  type GapOrganisationNodeEntry,
  type GapReferenceInput,
  type GapReferenceNodeEntry,
  type GapResult,
  type OrgGapStatus,
  type RefGapStatus,
  type RefstdGapReport,
} from "./gap-types.js";
import { checkMappings, type MappingRow } from "./mapping.js";
import { REFSTD_RULES_PIN } from "./rules.js";

export * from "./gap-types.js";

const validStrArr = (v: unknown): v is readonly string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

/** Pure deterministic gap between a checked reference standard and an organisation profile instance; never throws. */
export function computeGap(
  reference: GapReferenceInput,
  organisation: GapOrganisationInput,
  mappings: string | readonly MappingRow[],
  opts?: GapOptions,
): GapResult {
  try {
    if (!isObj(reference as unknown) || !Array.isArray(reference.standards) || !Array.isArray(reference.layers) ||
        !Array.isArray(reference.nodes) || !Array.isArray(reference.relations)) {
      return { ok: false, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, "Reference must provide standards, layers, nodes, and relations arrays.")] };
    }
    if (opts !== undefined && !isObj(opts as unknown)) {
      return { ok: false, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, "Options must be an object.")] };
    }
    for (const k of ["reviewedAbsentRefIds", "reviewedRefIds", "reviewedRefLayerIds"] as const) {
      if (opts?.[k] !== undefined && !validStrArr(opts[k])) {
        return { ok: false, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, `Option "${k}" must be an array of strings.`)] };
      }
    }
    const receiptArg = opts?.receipt !== undefined ? opts.receipt : reference.receipt;
    if (opts?.receipt !== undefined && reference.receipt !== undefined &&
        (opts.receipt.referenceDigest !== reference.receipt.referenceDigest || opts.receipt.rulesPin?.contentDigest !== reference.receipt.rulesPin?.contentDigest)) {
      return { ok: false, diagnostics: [makeRefstdDiagnostic("refstd-gap-reference-unchecked", REFSTD_PROFILE_ID, "Conflicting reference receipts supplied.")] };
    }
    const rec = verifyReferenceReceipt(reference as unknown as Record<string, unknown>, receiptArg);
    if (!rec.ok) return rec;
    const org = normalizeOrgInstance(organisation);
    if (!org.ok) return org;
    const checkedMap = checkMappings(mappings, { nodes: reference.nodes, standards: reference.standards });
    if (!checkedMap.ok) return { ok: false, diagnostics: checkedMap.diagnostics };

    const [refNodeMap, refLayerMap, orgNodeMap] = [
      new Map(reference.nodes.map((n) => [n.id, n])),
      new Map(reference.layers.map((l) => [l.id, l])),
      new Map(org.nodes.map((n) => [n.id, n])),
    ];
    const effectiveLayer = resolveEffectiveLayers(reference.nodes, reference.layers, reference.relations);
    const scopeMatches = new Map<string, Set<string>>();
    for (const m of checkedMap.rows) {
      const k = `${m.org_ref}\0${m.reference_standard}\0${m.reference_version}`;
      const s = scopeMatches.get(k) ?? new Set<string>();
      s.add(m.match);
      scopeMatches.set(k, s);
      if (s.has("no-counterpart") && s.size > 1) {
        return { ok: false, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", m.org_ref, `Contradictory no-counterpart and positive mapping for "${m.org_ref}".`)] };
      }
    }
    const unknownScopeIds: { kind: string; id: string }[] = [];
    const reviewedSet = new Set<string>();
    for (const id of [...(opts?.reviewedAbsentRefIds ?? []), ...(opts?.reviewedRefIds ?? [])]) {
      if (refNodeMap.has(id)) reviewedSet.add(id);
      else unknownScopeIds.push({ kind: "unknown-reviewed-ref-id", id });
    }
    const reviewedLayers = new Set<string>();
    for (const lid of opts?.reviewedRefLayerIds ?? []) {
      if (refLayerMap.has(lid)) reviewedLayers.add(lid);
      else unknownScopeIds.push({ kind: "unknown-reviewed-layer-id", id: lid });
    }
    for (const n of reference.nodes) {
      const lyr = effectiveLayer.get(n.id);
      if (lyr && reviewedLayers.has(lyr.id)) reviewedSet.add(n.id);
    }

    const [refMatches, refMappedOrgs, orgMatches, orgMappedRefs] = [new Map<string, string[]>(), new Map<string, Set<string>>(), new Map<string, string[]>(), new Map<string, Set<string>>()];
    for (const m of checkedMap.rows) {
      if (!orgNodeMap.has(m.org_ref)) continue;
      orgMatches.set(m.org_ref, [...(orgMatches.get(m.org_ref) ?? []), m.match]);
      if (m.match === "no-counterpart") continue;
      orgMappedRefs.set(m.org_ref, new Set([...(orgMappedRefs.get(m.org_ref) ?? []), m.reference_ref]));
      refMatches.set(m.reference_ref, [...(refMatches.get(m.reference_ref) ?? []), m.match]);
      refMappedOrgs.set(m.reference_ref, new Set([...(refMappedOrgs.get(m.reference_ref) ?? []), m.org_ref]));
    }

    const refEntries: GapReferenceNodeEntry[] = [...reference.nodes].sort((a, b) => cmpCp(a.id, b.id)).map((n) => {
      const lyr = effectiveLayer.get(n.id);
      return {
        id: n.id, label: n.label, type: n.type, standard: n.standard, version: n.version,
        layer: lyr?.id ?? n.layer, layerKind: lyr?.kind ?? "",
        status: refNodeStatus(n.id, n.evidence, refMatches.get(n.id) ?? [], reviewedSet),
        mappedOrgRefs: [...(refMappedOrgs.get(n.id) ?? [])].sort(cmpCp),
      };
    });
    const orgEntries: GapOrganisationNodeEntry[] = org.nodes.map((n) => ({
      id: n.id, label: n.label, type: n.type, status: orgNodeStatus(orgMatches.get(n.id) ?? []),
      mappedRefRefs: [...(orgMappedRefs.get(n.id) ?? [])].sort(cmpCp),
    }));
    const layers: GapLayerCounts[] = [...reference.layers].sort((a, b) => cmpCp(a.id, b.id)).map((l) => {
      const inLayer = refEntries.filter((n) => n.layer === l.id);
      const count = (s: RefGapStatus): number => inLayer.filter((n) => n.status === s).length;
      const [covered, partial, absent, unmapped, notAssessable] = [count("covered"), count("partial"), count("absent"), count("unmapped"), count("not-assessable")];
      const assessable = inLayer.length - notAssessable;
      return { layerId: l.id, layerLabel: l.label, kind: l.kind, standard: l.standard, total: inLayer.length, covered, partial, absent, unmapped, notAssessable, assessable, coverageRatio: assessable > 0 ? covered / assessable : null };
    });
    const [countRef, countOrg] = [(s: RefGapStatus) => refEntries.filter((n) => n.status === s).length, (s: OrgGapStatus) => orgEntries.filter((n) => n.status === s).length];
    const notAssessable = countRef("not-assessable");
    const findings = collectGapFindings({ refNodes: refNodeMap, refLayers: refLayerMap, effectiveLayer, refRelations: reference.relations, orgNodes: orgNodeMap, orgEdges: org.edges, mappings: checkedMap.rows, unknownScopeIds });
    const sortedMappings = [...checkedMap.rows].sort((a, b) => cmpCp(a.id, b.id));
    const gap: RefstdGapReport = {
      header: {
        schema: GAP_SCHEMA_V1,
        reference: { standards: [...reference.standards].sort((a, b) => cmpCp(a.id, b.id)).map((s) => ({ id: s.id, version: s.version })), digest: rec.receipt.referenceDigest },
        organisation: { profileId: org.profileId, version: org.profileVersion, digest: org.digest },
        mappings: { count: sortedMappings.length, digest: digestOfPreimage(sortedMappings) },
        rules: REFSTD_RULES_PIN,
      },
      summary: {
        reference: { total: refEntries.length, covered: countRef("covered"), partial: countRef("partial"), absent: countRef("absent"), unmapped: countRef("unmapped"), notAssessable, assessable: refEntries.length - notAssessable },
        organisation: { total: orgEntries.length, aligned: countOrg("aligned"), partial: countOrg("partial"), specific: countOrg("specific"), unmapped: countOrg("unmapped") },
      },
      layers, referenceNodes: refEntries, organisationNodes: orgEntries, findings,
    };
    return { ok: true, gap, canonicalBytes: canonicalBytes(gap) };
  } catch (err) {
    return { ok: false, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, err instanceof Error ? err.message : "Gap computation failed.")] };
  }
}
