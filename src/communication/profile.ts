import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { MetamodelTemplateDocument } from "../metamodel/types.js";
import { validateTemplateAgainstMetamodel } from "../metamodel/validate.js";
import { getAuthoredOntologyProfile, normalizeOntologyProfile, parseOntologyProfile } from "../ontology-profile.js";
import { toInternalDigest } from "../ontology-guardian/digests.js";
import { validateProfileExtraction } from "../profile-validate.js";
import type { Extraction } from "../types.js";
import { checkAttributes, edgeName } from "./attributes.js";

const partitionRanks = { framing: 1, argument: 2, delivery: 4 } as const;
type Partition = keyof typeof partitionRanks;

export function loadCommunicationProfile(
  directory: URL,
  raw = readFileSync(new URL("profile.yaml", directory), "utf8"),
  sidecar = readFileSync(new URL("semantics.json", directory), "utf8"),
) {
  const checked = validateTemplateAgainstMetamodel(raw);
  if (checked.status !== "accepted") throw new Error(JSON.stringify(checked.diagnostics));
  const authoredProfile = parseOntologyProfile(raw);
  const profile = normalizeOntologyProfile(authoredProfile, fileURLToPath(new URL("profile.yaml", directory)));
  const template = getAuthoredOntologyProfile(authoredProfile) as unknown as MetamodelTemplateDocument;
  const semantics = JSON.parse(sidecar);
  if (template.lineage !== "engram" || template.id !== "communication" || template.version !== "0.1.0" ||
      semantics?.schema !== "engram.communication-semantics/0.1.0" || semantics.status !== "draft" ||
      semantics.profilePin?.id !== template.id || semantics.profilePin.version !== template.version ||
      semantics.profilePin.contentDigest !== toInternalDigest(checked.templateDigestSha256)) {
    throw new Error("Communication semantics pin mismatch");
  }
  const ranks = new Map<string, number>();
  for (const partition of Object.keys(partitionRanks) as Partition[]) {
    const group = semantics.partitions?.[partition];
    if (group?.rank !== partitionRanks[partition] || !Array.isArray(group.types)) throw new Error("Invalid communication partition");
    for (const type of group.types) {
      if (typeof type !== "string" || !Object.hasOwn(template.node_types, type) || ranks.has(type)) {
        throw new Error("Invalid or duplicate communication partition type");
      }
      ranks.set(type, group.rank);
    }
  }
  if (ranks.size !== Object.keys(template.node_types).length) throw new Error("Incomplete communication partitions");
  return { profile, template, semantics, ranks };
}

export type CommunicationProfile = ReturnType<typeof loadCommunicationProfile>;

export function validateCommunicationShape(input: unknown, state: CommunicationProfile): string[] {
  return checkCommunicationShape(input, state).errors;
}

export function checkCommunicationShape(input: unknown, state: CommunicationProfile) {
  const base = validateProfileExtraction(input, {
    profile: state.profile, metamodelTemplate: state.template, validateAttributes: false,
  });
  if (base.baseErrors.length) return { baseErrors: base.baseErrors, errors: base.baseErrors };
  const { nodes, edges } = input as Extraction;
  const errors = base.issues.map(issue => issue.nodeId ? `${issue.nodeId}: ${issue.message}` : issue.message);
  const types = new Map(nodes.map(node => [node.id, typeof node.node_type === "string" ? node.node_type : ""]));
  const typeOf = (id: string) => types.get(id);
  for (const node of nodes) {
    const type = types.get(node.id)!;
    if (!state.ranks.has(type)) {
      errors.push(`${node.id}: unknown communication type ${type}`);
      continue;
    }
    errors.push(...checkAttributes(node.attributes, state.template.node_types[type]?.attributes ?? {}, typeOf)
      .map(message => {
        const code = message.startsWith("states") ? "comm-state-sequence "
          : /^quantity[. ]/.test(message) ? "comm-quantity " : "";
        return `${node.id}: ${code}${message}`;
      }));
  }
  const declarations = state.template.relation_types ?? {};
  for (const edge of edges) {
    const relationName = typeof edge.relation === "string" ? edge.relation : "<invalid relation>";
    const name = edgeName(edge, relationName);
    const source = state.ranks.get(types.get(edge.source) ?? "");
    const target = state.ranks.get(types.get(edge.target) ?? "");
    if (!types.has(edge.source) || !types.has(edge.target)) errors.push(`${name}: endpoints must be local`);
    if (source !== undefined && target !== undefined && source < target) errors.push(`${name}: rank ${source} cannot target rank ${target}`);
    const relation = Object.hasOwn(declarations, relationName) ? declarations[relationName] : undefined;
    if (!relation) errors.push(`${name}: unknown communication relation`);
    errors.push(...checkAttributes(edge.attributes, relation?.attributes ?? {}, typeOf)
      .map(message => {
        const code = relationName === "shows" && /^(projection|visibleParts|selection|highlight|intent|crop|view)\b/.test(message)
          ? "comm-framing "
          : relationName === "illustrates" && message.startsWith("parts") ? "comm-part-binding "
          : relationName === "fedBy" && /^points\[\d+\]\.(value|unit)\b/.test(message) ? "comm-quantity " : "";
        return `${name}: ${code}${message}`;
      }));
  }
  return { baseErrors: base.baseErrors, errors };
}
