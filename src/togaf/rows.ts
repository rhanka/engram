import { isRecord, validateProfileExtraction } from "../profile-validate.js";
import { assertionIdentityOf } from "../relation-remap.js";
import type { Extraction, GraphNode, NormalizedOntologyProfile } from "../types.js";
import { diagnose, invalidContainer, issue, type Diagnostic } from "./diagnostics.js";
import { effectiveGuidancePolicy, type Policy } from "./policy.js";
import { checkRelations } from "./relations.js";

export interface Binding { binding: string; subjectKey: string; blockId: string }
export interface TogafBundle {
  profile: NormalizedOntologyProfile;
  semantics: {
    ranks: Readonly<Record<string, number>>;
    domains: Readonly<Record<string, string>>;
    policy: Policy;
  };
}
export interface Link { index: number; src: string; tgt: string; relation: string; active: boolean }

const review = ["legacy", "source_file", "source_location", "citations", "evidence_refs", "status",
  "confidence", "confidence_score", "review_status", "confidence_handle", "provenance_handle"];
const nodeKeys = new Set([...review, "node_type", "file_type", "previous_status", "citation_count"]);
const edgeKeys = new Set([...review, "id", "source", "target", "_src", "_tgt", "relation", "evidence_observations"]);
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const legacyValid = (row: Record<string, unknown>) => !("legacy" in row) || typeof row.legacy === "boolean";

function nodeShape(n: GraphNode, profile: NormalizedOntologyProfile) {
  if (!isRecord(n) || !text(n.node_type) || !Object.hasOwn(profile.node_types, n.node_type)) return false;
  const fields = profile.node_types[n.node_type]!.attributes!;
  return legacyValid(n) && Object.keys(n).every(k => nodeKeys.has(k) || fields.some(f => f.name === k))
    && fields.every(({ name, nullable, type }) => {
      const value = n[name];
      if (value === null) return nullable;
      return text(value) && (!("enumRef" in type) || profile.data_model!.enums![type.enumRef]!.values.includes(value));
    });
}

function readLinks(data: Extraction, profile: NormalizedOntologyProfile, findings: Diagnostic[]) {
  const links: Link[] = [];
  data.edges.forEach((e, index) => {
    if (!isRecord(e) || !legacyValid(e) || !Object.keys(e).every(k => edgeKeys.has(k))
      || !text(e.relation) || !Object.hasOwn(profile.relation_types, e.relation)
      || !text(e.source) || !text(e.target) || ("_src" in e && !text(e._src)) || ("_tgt" in e && !text(e._tgt))) {
      findings.push(issue("edges", index, "togaf-shape-invalid"));
      return;
    }
    const active = ["candidate", "validated", "reference"].includes(e.status!);
    links.push({ index, ...assertionIdentityOf(e.source, e.target, e), active });
  });
  return links;
}

function indexNodes(data: Extraction, profile: NormalizedOntologyProfile, bindings: readonly Binding[],
  findings: Diagnostic[], invalid: Set<number>) {
  const ids = new Map<string, number>();
  const lineages = new Set<string>(), elements = new Map<string, string>();
  function reject(i: number, code: "togaf-shape-invalid" | "togaf-identity-invalid") {
    findings.push(issue("nodes", i, code));
    invalid.add(i);
  }
  data.nodes.forEach((n, i) => {
    if (!nodeShape(n, profile)) reject(i, "togaf-shape-invalid");
    if (!text(n?.id)) return;
    if (ids.has(n.id)) {
      reject(i, "togaf-identity-invalid");
      invalid.add(ids.get(n.id)!);
      ids.set(n.id, -1);
    } else ids.set(n.id, i);
    if (invalid.has(i) || !n.lineageId) return;
    const key = JSON.stringify([n.node_type, n.plateauId, n.lineageId]);
    if (lineages.has(key)) reject(i, "togaf-identity-invalid");
    lineages.add(key);
  });
  if (!Array.isArray(bindings)) {
    findings.push(invalidContainer("bindings"));
    return ids;
  }
  for (const [index, row] of bindings.entries()) {
    if (!isRecord(row) || !text(row.binding) || !text(row.subjectKey) || !text(row.blockId)) {
      findings.push(issue("bindings", index, "togaf-shape-invalid"));
      continue;
    }
    const { binding, subjectKey, blockId } = row;
    const i = ids.get(blockId);
    if (i === undefined || invalid.has(i) || !data.nodes[i]!.lineageId) continue;
    const key = JSON.stringify([binding, subjectKey, data.nodes[i]!.plateauId]);
    if (elements.has(key) && elements.get(key) !== blockId) reject(i, "togaf-identity-invalid");
    else elements.set(key, blockId);
  }
  return ids;
}

/** Bind once to the verified release. Each call sees one authorized snapshot of raw observations. */
export function createTogafValidator(bundle: TogafBundle) {
  const { profile, semantics } = bundle;
  const guidancePolicy = effectiveGuidancePolicy(semantics.policy);
  // Native inspection uses dictionary lookups even for undeclared names such as "constructor".
  const nativeProfile = { ...profile, relation_types: Object.assign(Object.create(null), profile.relation_types) };
  return (data: Extraction, bindings: readonly Binding[] = []) => {
    const findings: Diagnostic[] = [], invalid = new Set<number>();
    const native = validateProfileExtraction(data, { profile: nativeProfile });
    if (!isRecord(data)) findings.push(invalidContainer("data"));
    else {
      if (!Array.isArray(data.nodes)) findings.push(invalidContainer("nodes"));
      if (!Array.isArray(data.edges)) findings.push(invalidContainer("edges"));
    }
    if (findings.length) return { ...diagnose(findings), native };
    const ids = indexNodes(data, profile, bindings, findings, invalid);
    const links = readLinks(data, profile, findings);
    checkRelations({ data, profile, semantics, guidancePolicy, ids, links, findings, invalid });
    return { ...diagnose(findings), native };
  };
}
