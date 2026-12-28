import { getArchimateAuthority } from "../authoring/archimate-authority.js";
import { isExactSemVer, SHA256_DIGEST_RE } from "../metamodel/validate-common.js";
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { fromInternalDigest } from "../ontology-guardian/digests.js";
import { isRecord } from "../profile-validate.js";
import type { Extraction, GraphEdge } from "../types.js";
import { edgeName, fields, nonblank, validDate, validLocation } from "./attributes.js";
import { validateCuts } from "./cuts.js";
import { checkCommunicationShape, type CommunicationProfile } from "./profile.js";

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
  return (id: string, relation?: string) => (groups.get(id) ?? []).filter(edge => relation === undefined || edge.relation === relation);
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
  return validLocation(sourceUri) && nonblank(locator) && typeof digest === "string" && SHA256_DIGEST_RE.test(digest);
}

function checkArgument(graph: CommunicationGraph, edges: GraphEdge[], delivered: Set<string>, errors: string[], warnings: string[]) {
  const { attrs, byId, ofType, targets } = graph;
  const reached = new Set<string>();
  const evidenceOf = (id: string) => targets(id, "groundedIn")
    .filter(target => byId.get(target)?.node_type === "EvidenceBinding");
  const located = (id: string) => evidenceOf(id).some(target => isLocated(attrs(target)));
  const invention = (id: string) => {
    const claim = attrs(id);
    return claim.epistemicStatus === "illustrative" && isRecord(claim.quantity) && !Object.hasOwn(claim, "truthValue");
  };
  for (const { id } of ofType("Claim")) {
    if (!invention(id) && !located(id)) errors.push(`${id}: comm-quantity-provenance requires located, pinned evidence`);
    for (const proof of evidenceOf(id)) {
      if (!isLocated(attrs(proof))) errors.push(`${id}: invalid evidence binding ${proof}`);
    }
  }
  for (const message of ofType("Message")) {
    const claims = targets(message.id, "backedByClaim").filter(id => byId.get(id)?.node_type === "Claim");
    if (!claims.length) errors.push(`${message.id}: message has no backing claim`);
    if (!claims.some(located)) errors.push(`${message.id}: comm-unsupported-message requires a grounded backing claim`);
    for (const claim of claims) {
      evidenceOf(claim).forEach(id => reached.add(id));
      if (!invention(claim) && !located(claim)) errors.push(`${message.id}: backing claim ${claim} has no located, pinned evidence`);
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
  const { baseErrors, errors } = checkCommunicationShape(input, profile);
  const warnings: string[] = [];
  if (baseErrors.length) return { errors: baseErrors, warnings };

  const extraction = input as Extraction;
  const graph = indexGraph(extraction);
  const { incoming, ofType } = graph;
  const ids = new Set<string>(), keys = new Set<string>(), triples = new Set<string>(), orders = new Set<unknown>();
  const artifacts = ofType("CommunicationArtifact");
  const namespace = artifacts[0] && fields(artifacts[0]).namespace;
  const instanceFile = artifacts[0]?.source_file;

  if (artifacts.length !== 1) errors.push("CommunicationArtifact: expected exactly one node");
  for (const type of minimumTypes.slice(1)) if (!ofType(type).length) errors.push(`${type}: expected at least one node`);
  if (!ofType("Message").some(node => fields(node).priority === "core")) errors.push("Message: expected at least one core message");
  for (const node of extraction.nodes) {
    const { id, label, node_type: type = "", source_file } = node;
    const data = fields(node);
    if (ids.has(id)) errors.push(`${id}: duplicate node ID`);
    ids.add(id);
    if (typeof type !== "string" || !Object.hasOwn(vocabulary, type)) continue;
    const [prefix, defaultFile] = vocabulary[type as keyof typeof vocabulary];
    const file = type === "PresentationObject" && data.kind === "image" ? "image" : defaultFile;
    if (node.file_type !== file) errors.push(`${id}: expected file_type ${file}`);
    if (!nonblank(label) || !nonblank(source_file)) errors.push(`${id}: label and source_file must be nonblank`);
    else if (instanceFile && source_file !== instanceFile) errors.push(`${id}: source_file differs from the artifact's instance file`);
    const ownerRelation = type === "DeliveryStep" ? "hasStep" : type === "Shot" ? "hasShot" : undefined;
    const owners = ownerRelation ? incoming(id, ownerRelation) : [];
    if (nonblank(namespace) && nonblank(data.localKey) && (!ownerRelation || owners.length === 1)) {
      const key = owners.length ? [owners[0]!.source, data.localKey] : [data.localKey];
      const expected = prefix + ":" + digestOfPreimage(["communication@0", namespace, type, key]).slice(0, 32);
      if (expected !== id) errors.push(`${id}: expected stable ID ${expected}`);
      if (keys.has(expected)) errors.push(`${id}: duplicate localKey ${data.localKey} for ${type}`);
      keys.add(expected);
    }
    if (type === "Message" && typeof data.order === "number") {
      if (orders.has(data.order)) errors.push(`${id}: duplicate message order ${data.order}`);
      orders.add(data.order);
    }
    if (type === "Claim") {
      if (Object.hasOwn(data, "truthValue") === Object.hasOwn(data, "quantity")) errors.push(`${id}: expected exactly one of truthValue and quantity`);
      for (const field of ["subjectKey", "predicate", "scope"]) {
        const value = data[field];
        if (typeof value !== "string" || !canonicalKey.test(value)) errors.push(`${id}: ${field} must be a canonical key`);
      }
      if (typeof data.period !== "string" || !validPeriod(data.period)) errors.push(`${id}: period must be a valid ISO date or increasing date range`);
    }
    if (type === "EvidenceBinding" && nonblank(data.sourceUri) && !validLocation(data.sourceUri)) {
      errors.push(`${id}: sourceUri must be a URI with a path`);
    }
    if (type === "CommunicationArtifact" && Array.isArray(data.languages) && new Set(data.languages).size !== data.languages.length) {
      errors.push(`${id}: languages must be distinct`);
    }
    if (type === "Audience") for (const rate of ["readingWpm", "listeningWpm"]) {
      if (data[rate] === 0) errors.push(`${id}: ${rate} must be positive`);
    }
    if (type === "DomainSubjectRef") {
      if (data.targetKind === "entity" && !nonblank(data.targetType)) errors.push(`${id}: entity requires targetType`);
      if (isRecord(data.profilePin) && !isExactSemVer(data.profilePin.version)) errors.push(`${id}: profilePin.version must be an exact version`);
    }
    if (type === "Scenario" && !validDate(data.releaseDate)) errors.push(`${id}: releaseDate must be a valid ISO date`);
    if (type === "PresentationObject") {
      if (data.kind === "chart" && data.form === undefined) errors.push(`${id}: chart requires form`);
      if (data.kind === "audio" && data.role === undefined) errors.push(`${id}: audio requires role`);
      if (data.kind !== "audio" && data.sourceAnimated === undefined) errors.push(`${id}: visual requires sourceAnimated`);
      if (data.kind === "interactive" && (data.action === undefined || data.staticResult === undefined)) {
        errors.push(`${id}: interactive object requires action and staticResult`);
      }
    }
  }

  for (const edge of extraction.edges) {
    if (typeof edge.relation !== "string") continue;
    const name = edgeName(edge);
    const triple = JSON.stringify([edge.source, edge.relation, edge.target]);
    if (triples.has(triple)) errors.push(`${name}: duplicate edge`);
    triples.add(triple);
    if (!nonblank(edge.source_file)) errors.push(`${name}: source_file must be nonblank`);
    else if (instanceFile && edge.source_file !== instanceFile) errors.push(`${name}: source_file differs from the artifact's instance file`);
    const points = fields(edge).points;
    if (edge.relation === "fedBy" && Array.isArray(points)) points.forEach((point, index) => {
      if (!isRecord(point)) return;
      for (const field of ["measure", "scope"]) {
        const value = point[field];
        if (typeof value !== "string" || !canonicalKey.test(value)) errors.push(`${name}: points[${index}].${field} must be a canonical key`);
      }
      if (typeof point.period !== "string" || !validPeriod(point.period)) errors.push(`${name}: points[${index}].period must be a valid ISO date or increasing date range`);
    });
  }

  const delivered = validateCuts(graph, errors);
  checkArgument(graph, extraction.edges, delivered, errors, warnings);
  return { errors: [...new Set(errors)], warnings };
}
