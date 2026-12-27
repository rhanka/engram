import { getArchimateAuthority } from "../authoring/archimate-authority.js";
import { isExactSemVer } from "../metamodel/validate-common.js";
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { fromInternalDigest } from "../ontology-guardian/digests.js";
import { isRecord } from "../profile-validate.js";
import type { Extraction, GraphEdge } from "../types.js";
import { validateExtraction } from "../validate.js";
import { checkAttributes, digestPattern, edgeName, fields, nonblank } from "./attributes.js";
import { validateCuts } from "./cuts.js";
import { validateCommunicationShape, type CommunicationProfile } from "./profile.js";

const vocabulary = {
  CommunicationArtifact: ["A", "document"], Audience: ["B", "concept"], GlossaryTerm: ["T", "concept"],
  DomainSubjectRef: ["D", "concept"], Message: ["M", "rationale"], Claim: ["C", "rationale"], EvidenceBinding: ["E", "document"],
  Scenario: ["S", "document"], DiscourseUnit: ["U", "concept"], DeliveryStep: ["P", "document"], Shot: ["H", "document"],
  PresentationObject: ["O", "document"], RightsRecord: ["R", "document"],
} as const;
const minimumTypes = ["CommunicationArtifact", "Audience", "Message", "Claim", "EvidenceBinding", "Scenario", "DiscourseUnit", "DeliveryStep"];
const motivationTypes = new Map([
  ["answers-driver", "driver"], ["serves-goal", "goal"], ["shows-outcome", "outcome"],
  ["offers-value", "value"], ["respects-constraint", "constraint"],
]);
const canonicalKey = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

function validPeriod(value: string): boolean {
  const [start, end, ...extra] = value.split("/");
  return validDate(start) && (end === undefined || (extra.length === 0 && validDate(end) && end > start));
}

function groupEdges(edges: GraphEdge[], endpoint: "source" | "target") {
  const groups = new Map<string, GraphEdge[]>();
  for (const edge of edges) {
    const key = edge[endpoint];
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(edge);
  }
  return (id: string, relation: string) => (groups.get(id) ?? []).filter(edge => edge.relation === relation);
}

function indexGraph({ nodes, edges }: Extraction) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const out = groupEdges(edges, "source"), incoming = groupEdges(edges, "target");
  return {
    byId, out, incoming,
    targets: (id: string, relation: string) => out(id, relation).map(edge => edge.target).filter(target => byId.has(target)),
    ofType: (type: string) => nodes.filter(node => node.node_type === type),
    attrs: (id: string) => byId.has(id) ? fields(byId.get(id)!) : {},
  };
}

export type CommunicationGraph = ReturnType<typeof indexGraph>;

function isLocated(binding: Record<string, unknown>): boolean {
  const { sourceUri, locator, digest } = binding;
  return nonblank(sourceUri) && !/\s/u.test(sourceUri) && URL.canParse(sourceUri) &&
    nonblank(locator) && typeof digest === "string" && digestPattern.test(digest);
}

function checkArgument(graph: CommunicationGraph, edges: GraphEdge[], delivered: Set<string>, errors: string[], warnings: string[]) {
  const { attrs, byId, ofType, targets } = graph;
  const reached = new Set<string>();
  const evidenceOf = (id: string) => targets(id, "groundedIn")
    .filter(target => byId.get(target)?.node_type === "EvidenceBinding");
  const located = (id: string) => evidenceOf(id).some(target => isLocated(attrs(target)));
  for (const message of ofType("Message")) {
    const claims = targets(message.id, "backedByClaim").filter(id => byId.get(id)?.node_type === "Claim");
    if (!claims.length) errors.push(`${message.id}: message has no backing claim`);
    for (const claim of claims) {
      evidenceOf(claim).forEach(id => reached.add(id));
      if (!located(claim)) errors.push(`${message.id}: backing claim ${claim} has no located, pinned evidence`);
      for (const proof of evidenceOf(claim)) {
        if (!isLocated(attrs(proof))) errors.push(`${claim}: invalid evidence binding ${proof}`);
      }
    }
  }
  for (const { id } of ofType("EvidenceBinding")) {
    if (!reached.has(id)) errors.push(`${id}: evidence is unreachable from any message`);
    else if (!delivered.has(id)) warnings.push(`${id}: reachable evidence is never cited`);
  }

  const authority = getArchimateAuthority().registryPin;
  for (const edge of edges) {
    const stakeholder = edge.relation === "representsStakeholder";
    if (!stakeholder && edge.relation !== "aboutSubject") continue;
    const role = stakeholder ? edge.relation : fields(edge).role;
    if (typeof role !== "string") continue;
    const requiredType = stakeholder ? "stakeholder" : motivationTypes.get(role);
    if (!requiredType) continue;
    if (!stakeholder && byId.get(edge.source)?.node_type !== "Claim") {
      errors.push(`${edge.source}: motivation role ${role} requires a Claim`);
      continue;
    }
    const subject = attrs(edge.target);
    const pin = subject.profilePin as Partial<typeof authority> | undefined;
    if (byId.get(edge.target)?.node_type !== "DomainSubjectRef" || subject.targetKind !== "entity" || subject.targetType !== requiredType ||
        pin?.id !== authority.id || pin.version !== authority.version || pin.contentDigest !== fromInternalDigest(authority.contentDigest)) {
      errors.push(`${edge.source}: ${role} requires an ArchiMate ${requiredType} at ${edge.target}`);
    }
    if (!stakeholder && !located(edge.source)) errors.push(`${edge.source}: ${role} has no located, pinned evidence`);
  }
}

export function validateCommunication(input: unknown, profile: CommunicationProfile) {
  const base = validateExtraction(input);
  const warnings: string[] = [];
  if (base.length) return { errors: base, warnings };

  const extraction = input as Extraction;
  const graph = indexGraph(extraction);
  const { byId, incoming, ofType } = graph;
  const errors = new Set(validateCommunicationShape(input, profile));
  const attributeErrors: string[] = [];
  const other: string[] = [];
  const ids = new Set<string>(), keys = new Set<string>(), triples = new Set<string>(), orders = new Set<unknown>();
  const artifacts = ofType("CommunicationArtifact");
  const namespace = artifacts[0] && fields(artifacts[0]).namespace;
  const instanceFile = artifacts[0]?.source_file;
  const typeOf = (id: string) => byId.get(id)?.node_type;

  if (artifacts.length !== 1) other.push("CommunicationArtifact: expected exactly one node");
  for (const type of minimumTypes.slice(1)) if (!ofType(type).length) other.push(`${type}: expected at least one node`);
  if (!ofType("Message").some(node => fields(node).priority === "core")) other.push("Message: expected at least one core message");
  for (const node of extraction.nodes) {
    const { id, label, node_type: type = "", source_file } = node;
    const data = fields(node);
    if (ids.has(id)) other.push(`${id}: duplicate node ID`);
    ids.add(id);
    if (typeof type !== "string" || !Object.hasOwn(vocabulary, type)) continue;
    const [prefix, defaultFile] = vocabulary[type as keyof typeof vocabulary];
    const file = type === "PresentationObject" && data.kind === "image" ? "image" : defaultFile;
    if (node.file_type !== file) other.push(`${id}: expected file_type ${file}`);
    if (!nonblank(label) || !nonblank(source_file)) other.push(`${id}: label and source_file must be nonblank`);
    else if (instanceFile && source_file !== instanceFile) other.push(`${id}: source_file differs from the artifact's instance file`);
    const ownerRelation = type === "DeliveryStep" ? "hasStep" : type === "Shot" ? "hasShot" : undefined;
    const owners = ownerRelation ? incoming(id, ownerRelation) : [];
    if (nonblank(namespace) && nonblank(data.localKey) && (!ownerRelation || owners.length === 1)) {
      const key = owners.length ? [owners[0]!.source, data.localKey] : [data.localKey];
      const expected = prefix + ":" + digestOfPreimage(["communication@0", namespace, type, key]).slice(0, 32);
      if (expected !== id) other.push(`${id}: expected stable ID ${expected}`);
      if (keys.has(expected)) other.push(`${id}: duplicate localKey ${data.localKey} for ${type}`);
      keys.add(expected);
    }
    attributeErrors.push(...checkAttributes(node.attributes, profile.template.node_types[type]?.attributes ?? {}, typeOf)
      .map(message => `${id}: ${message}`));
    if (type === "Message" && typeof data.order === "number") {
      if (orders.has(data.order)) other.push(`${id}: duplicate message order ${data.order}`);
      orders.add(data.order);
    }
    if (type === "Claim") {
      if (Object.hasOwn(data, "truthValue") === Object.hasOwn(data, "quantity")) other.push(`${id}: expected exactly one of truthValue and quantity`);
      for (const field of ["subjectKey", "predicate", "scope"]) {
        const value = data[field];
        if (typeof value !== "string" || !canonicalKey.test(value)) other.push(`${id}: ${field} must be a canonical key`);
      }
      if (typeof data.period !== "string" || !validPeriod(data.period)) other.push(`${id}: period must be a valid ISO date or increasing date range`);
    }
    if (type === "CommunicationArtifact" && Array.isArray(data.languages) && new Set(data.languages).size !== data.languages.length) {
      other.push(`${id}: languages must be distinct`);
    }
    if (type === "Audience") for (const rate of ["readingWpm", "listeningWpm"]) {
      if (data[rate] === 0) other.push(`${id}: ${rate} must be positive`);
    }
    if (type === "DomainSubjectRef") {
      if (data.targetKind === "entity" && !nonblank(data.targetType)) other.push(`${id}: entity requires targetType`);
      if (isRecord(data.profilePin) && !isExactSemVer(data.profilePin.version)) other.push(`${id}: profilePin.version must be an exact version`);
    }
    if (type === "Scenario" && !validDate(data.releaseDate)) other.push(`${id}: releaseDate must be a valid ISO date`);
    if (type === "PresentationObject") {
      if (data.kind === "chart" && data.form === undefined) other.push(`${id}: chart requires form`);
      if (data.kind === "audio" && data.role === undefined) other.push(`${id}: audio requires role`);
      if (data.kind !== "audio" && data.sourceAnimated === undefined) other.push(`${id}: visual requires sourceAnimated`);
      if (data.kind === "interactive" && (data.action === undefined || data.staticResult === undefined)) {
        other.push(`${id}: interactive object requires action and staticResult`);
      }
    }
  }

  for (const edge of extraction.edges) {
    if (typeof edge.relation !== "string") continue;
    const name = edgeName(edge);
    const triple = JSON.stringify([edge.source, edge.relation, edge.target]);
    if (triples.has(triple)) other.push(`${name}: duplicate edge`);
    triples.add(triple);
    if (!nonblank(edge.source_file)) other.push(`${name}: source_file must be nonblank`);
    else if (instanceFile && edge.source_file !== instanceFile) other.push(`${name}: source_file differs from the artifact's instance file`);
    attributeErrors.push(...checkAttributes(edge.attributes, profile.template.relation_types?.[edge.relation]?.attributes ?? {}, typeOf)
      .map(message => `${name}: ${message}`));
    const points = fields(edge).points;
    if (edge.relation === "fedBy" && Array.isArray(points)) points.forEach((point, index) => {
      if (!isRecord(point)) return;
      for (const field of ["measure", "scope"]) {
        const value = point[field];
        if (typeof value !== "string" || !canonicalKey.test(value)) other.push(`${name}: points[${index}].${field} must be a canonical key`);
      }
      if (typeof point.period !== "string" || !validPeriod(point.period)) other.push(`${name}: points[${index}].period must be a valid ISO date or increasing date range`);
    });
  }

  const delivered = validateCuts(graph, other);
  checkArgument(graph, extraction.edges, delivered, other, warnings);
  for (const error of [...attributeErrors, ...other]) errors.add(error);
  return { errors: [...errors], warnings };
}
