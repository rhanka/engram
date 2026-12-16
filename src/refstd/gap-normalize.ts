// Input normalization and C1-C5 receipt verification for gap (lot R6).
import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import { sortDiagnostics, type EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import { issueReferenceReceipt } from "./check.js";
import { pushDiag } from "./check-custody.js";
import { REFSTD_PROFILE_ID, makeRefstdDiagnostic } from "./codes.js";
import { checkUniqueIds, parseMultiplicity } from "./rows.js";
import type { Multiplicity } from "./row-types.js";
import type { GapReferenceInput } from "./gap-types.js";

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

// Check and copy the input graph before any validation or hashing can reread it.
export function snapshotInputs<T extends readonly unknown[]>(inputs: T): T {
  const copies = new WeakMap<object, object | null>();
  const copyValue = (value: unknown): unknown => {
    if (value === null || typeof value !== "object") return value;
    const previous = copies.get(value);
    if (previous === null) throw new Error("Cyclic gap input.");
    if (previous !== undefined) return previous;
    const array = Array.isArray(value);
    if (!array && ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
      throw new Error("Gap inputs must contain plain objects.");
    }
    copies.set(value, null);
    const copy: object = array ? [] : Object.create(null);
    const keys = Reflect.ownKeys(value);
    const length = array ? Reflect.get(value, "length") : 0;
    if (array && length !== keys.length - 1) throw new Error("Gap inputs must contain dense arrays.");
    for (const key of keys) {
      if (array && key === "length") continue;
      if (typeof key !== "string" || !Object.getOwnPropertyDescriptor(value, key)?.enumerable ||
          (array && (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= length))) {
        throw new Error("Invalid gap input property.");
      }
      Object.defineProperty(copy, key, { value: copyValue(Reflect.get(value, key)), enumerable: true });
    }
    copies.set(value, copy);
    return copy;
  };
  return inputs.map(copyValue) as unknown as T;
}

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
    const explicitId = str(e.id);
    const subject = explicitId || `org_edge_${i}`;
    const sourceMult = readMult(e.source_multiplicity, `/organisation/edges/${i}/source_multiplicity`, subject, diags);
    const targetMult = readMult(e.target_multiplicity, `/organisation/edges/${i}/target_multiplicity`, subject, diags);
    const content = {
      type: str(e.type) || str(e.relation), source: e.source, target: e.target,
      ...(sourceMult ? { sourceMult } : {}),
      ...(targetMult ? { targetMult } : {}),
    };
    edges.push({ id: explicitId || `org_edge_${digestOfPreimage(content)}`, ...content });
  });
  if (diags.length > 0) return { ok: false, diagnostics: sortDiagnostics(diags) };
  const prof = isObj(org.profile) ? org.profile : null;
  const profileId = str(org.profileId) || str(prof?.id) || "unknown";
  const profileVersion = str(org.profileVersion) || str(prof?.version) || "unknown";
  const sortedNodes = [...nodes].sort((a, b) => cmpCp(a.id, b.id));
  const sortedEdges = [...edges].sort((a, b) =>
    cmpCp(a.type, b.type) || cmpCp(a.source, b.source) || cmpCp(a.target, b.target) ||
    cmpCp(a.id, b.id) || cmpCp(canonicalBytes(a), canonicalBytes(b)),
  );
  const digest = typeof org.digest === "string" && org.digest.trim() !== ""
    ? org.digest
    : digestOfPreimage({ profileId, profileVersion, nodes: sortedNodes, edges: sortedEdges });
  return { ok: true, profileId, profileVersion, digest, nodes: sortedNodes, edges: sortedEdges };
}

export function verifyReferenceReceipt(ref: GapReferenceInput, receipts: readonly unknown[]) {
  const issued = issueReferenceReceipt(ref);
  if (!issued.ok) {
    return { ok: false as const, diagnostics: sortDiagnostics([makeRefstdDiagnostic("refstd-gap-reference-unchecked", REFSTD_PROFILE_ID, "Reference failed C1-C5 checks."), ...issued.diagnostics]) };
  }
  const expected = issued.receipt;
  if (receipts.length === 0 || receipts.some((r) => {
    const pin = isObj(r) ? r.rulesPin : null;
    return !isObj(r) || r.referenceDigest !== expected.referenceDigest || !isObj(pin) ||
      pin.id !== expected.rulesPin.id || pin.version !== expected.rulesPin.version ||
      pin.contentDigest !== expected.rulesPin.contentDigest;
  })) {
    return { ok: false as const, diagnostics: [makeRefstdDiagnostic("refstd-gap-reference-unchecked", REFSTD_PROFILE_ID, "Missing, stale, or invalid C1-C5 reference receipt.")] };
  }
  return { ok: true as const, receipt: expected };
}
