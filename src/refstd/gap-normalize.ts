// Input normalization, layer resolution, and C1-C5 receipt verification for gap (lot R6).
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { sortDiagnostics, type EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import { issueReferenceReceipt, type ReferenceReceipt } from "./check.js";
import { pushDiag } from "./check-custody.js";
import { REFSTD_PROFILE_ID, makeRefstdDiagnostic } from "./codes.js";
import { checkUniqueIds, parseMultiplicity } from "./rows.js";
import type { LayerRow, Multiplicity, NodeRow, RelationRow } from "./row-types.js";
import type { OrgGapStatus, RefGapStatus } from "./gap-types.js";
import { REFSTD_RULES_PIN } from "./rules.js";

export interface NormOrgNode {
  readonly id: string;
  readonly label: string;
  readonly type: string;
  readonly layer: string;
  readonly layerKind: string;
  readonly definition: string;
}

export interface NormOrgEdge {
  readonly id: string;
  readonly type: string;
  readonly source: string;
  readonly target: string;
  readonly sourceMult?: Multiplicity;
  readonly targetMult?: Multiplicity;
}

export type NormOrgResult =
  | { readonly ok: true; readonly profileId: string; readonly profileVersion: string; readonly digest: string; readonly nodes: readonly NormOrgNode[]; readonly edges: readonly NormOrgEdge[] }
  | { readonly ok: false; readonly diagnostics: readonly EngramDiagnostic[] };

export const cmpCp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
export const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

function readMult(raw: unknown, path: string, subj: string, diags: EngramDiagnostic[]): Multiplicity | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw === "string") {
    const p = parseMultiplicity(raw);
    if (p.ok) return p.multiplicity;
    pushDiag(diags, "refstd-column-invalid", path, subj, p.reason);
    return undefined;
  }
  if (isObj(raw) && typeof raw.raw === "string") {
    const p = parseMultiplicity(raw.raw);
    if (p.ok && p.multiplicity && p.multiplicity.min === raw.min && p.multiplicity.max === raw.max) return p.multiplicity;
  }
  pushDiag(diags, "refstd-column-invalid", path, subj, "Invalid multiplicity on organisation edge.");
  return undefined;
}

export function normalizeOrgInstance(org: unknown): NormOrgResult {
  if (!isObj(org) || !Array.isArray(org.nodes)) {
    return { ok: false, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", "organisation", "Organisation must be an object with a nodes array.")] };
  }
  const diags: EngramDiagnostic[] = [];
  const nodes: NormOrgNode[] = [];
  org.nodes.forEach((n, i) => {
    if (!isObj(n) || typeof n.id !== "string" || n.id.trim() === "") {
      pushDiag(diags, "refstd-input-invalid", `/organisation/nodes/${i}`, `org_node_${i}`, "Organisation node must have non-empty string id.");
      return;
    }
    const label = typeof n.label === "string" && n.label.trim() !== "" ? n.label : n.id;
    nodes.push({ id: n.id, label, type: str(n.type) || str(n.node_type), layer: str(n.layer), layerKind: str(n.layerKind), definition: str(n.definition) });
  });
  diags.push(...checkUniqueIds(nodes, "organisation-nodes"));
  const rawEdges = org.edges ?? org.relations ?? [];
  if (!Array.isArray(rawEdges)) {
    return { ok: false, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", "organisation", "Organisation edges must be an array.")] };
  }
  const edges: NormOrgEdge[] = [];
  rawEdges.forEach((e, i) => {
    if (!isObj(e) || typeof e.source !== "string" || typeof e.target !== "string") {
      pushDiag(diags, "refstd-input-invalid", `/organisation/edges/${i}`, `org_edge_${i}`, "Organisation edge requires string source and target.");
      return;
    }
    const id = typeof e.id === "string" && e.id !== "" ? e.id : `org_edge_${i}`;
    const sourceMult = readMult(e.source_multiplicity, `/organisation/edges/${i}/source_multiplicity`, id, diags);
    const targetMult = readMult(e.target_multiplicity, `/organisation/edges/${i}/target_multiplicity`, id, diags);
    edges.push({
      id, type: str(e.type) || str(e.relation), source: e.source, target: e.target,
      ...(sourceMult ? { sourceMult } : {}),
      ...(targetMult ? { targetMult } : {}),
    });
  });
  if (diags.length > 0) return { ok: false, diagnostics: sortDiagnostics(diags) };
  const prof = isObj(org.profile) ? org.profile : null;
  const profileId = str(org.profileId) || str(prof?.id) || "unknown";
  const profileVersion = str(org.profileVersion) || str(prof?.version) || "unknown";
  const sortedNodes = [...nodes].sort((a, b) => cmpCp(a.id, b.id));
  const sortedEdges = [...edges].sort((a, b) => cmpCp(a.type, b.type) || cmpCp(a.source, b.source) || cmpCp(a.target, b.target) || cmpCp(a.id, b.id));
  const digest = typeof org.digest === "string" && org.digest.trim() !== ""
    ? org.digest
    : digestOfPreimage({ profileId, profileVersion, nodes: sortedNodes, edges: sortedEdges });
  return { ok: true, profileId, profileVersion, digest, nodes: sortedNodes, edges: sortedEdges };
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

export function verifyReferenceReceipt(ref: Record<string, unknown>, receipt: unknown): { readonly ok: true; readonly receipt: ReferenceReceipt } | { readonly ok: false; readonly diagnostics: readonly EngramDiagnostic[] } {
  const issued = issueReferenceReceipt({
    standards: ref.standards as never, layers: ref.layers as never,
    nodes: ref.nodes as never, relations: ref.relations as never,
    ...(ref.rulesPin !== undefined ? { rulesPin: ref.rulesPin as never } : {}),
    ...(ref.sliceNodeIds !== undefined ? { sliceNodeIds: ref.sliceNodeIds as never } : {}),
  });
  if (!issued.ok) {
    return { ok: false, diagnostics: sortDiagnostics([makeRefstdDiagnostic("refstd-gap-reference-unchecked", REFSTD_PROFILE_ID, "Reference failed C1-C5 checks."), ...issued.diagnostics]) };
  }
  const r = isObj(receipt) ? receipt : null;
  const pin = r && isObj(r.rulesPin) ? r.rulesPin : null;
  const pinOk = pin !== null && pin.id === REFSTD_RULES_PIN.id && pin.version === REFSTD_RULES_PIN.version && pin.contentDigest === REFSTD_RULES_PIN.contentDigest;
  if (!r || typeof r.referenceDigest !== "string" || !pinOk || r.referenceDigest !== issued.receipt.referenceDigest) {
    return { ok: false, diagnostics: [makeRefstdDiagnostic("refstd-gap-reference-unchecked", REFSTD_PROFILE_ID, "Missing, stale, or invalid C1-C5 reference receipt.")] };
  }
  return { ok: true, receipt: issued.receipt };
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
