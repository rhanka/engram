import { canonDecimal, compareDecimal } from "../authoring/index.js";
import type { FragranceProposal, FragranceProposalChange } from "./proposal-schema.js";

type Report = (path: string, reason: string) => void;

function resolvesPointer(value: unknown, pointer: string): boolean {
  if (pointer === "") return true;
  for (const segment of pointer.slice(1).split("/")) {
    const key = segment.replace(/~1/g, "/").replace(/~0/g, "~");
    if (value === null || typeof value !== "object" || !Object.hasOwn(value, key)) return false;
    if (Array.isArray(value) && !/^(0|[1-9][0-9]*)$/.test(key)) return false;
    value = (value as Record<string, unknown>)[key];
  }
  return true;
}

function checkCardinality(card: { min: number; max: number | "unbounded" }, path: string, report: Report): void {
  if (typeof card.max === "number" && card.max < card.min) report(path, "max must be greater than or equal to min");
}

function checkInference(assertion: Extract<FragranceProposalChange, { op: "proposeInference" }>["assertion"], report: Report): void {
  const graphPin = (ref: { graphId: string; releasePin: string }) => JSON.stringify([ref.graphId, ref.releasePin]);
  const assertionKey = (ref: { graphId: string; releasePin: string; assertionId: string }) =>
    JSON.stringify([ref.graphId, ref.releasePin, ref.assertionId]);
  const dependencies = new Set(assertion.derivedFrom.map(assertionKey));
  for (const [index, ref] of assertion.evidence.entries()) {
    if (!dependencies.has(assertionKey(ref))) report(`assertion.evidence[${index}]`, "evidence must appear in derivedFrom");
  }
  const required = new Set(assertion.derivedFrom.map(graphPin));
  const pins = new Set(assertion.inputPins.map(graphPin));
  if (pins.size !== assertion.inputPins.length || pins.size !== required.size || [...required].some((pin) => !pins.has(pin))) {
    report("assertion.inputPins", "must cover exactly the releases referenced by derivedFrom");
  }
  if (assertion.assertionType === "InferredCompositionAssertion") {
    if (assertion.estimate.kind === "probability" && assertion.calibrationRef === "uncalibrated") {
      report("assertion.calibrationRef", "probability requires a calibration reference");
    }
    if (assertion.evidence.some(({ type }) => type === "perception_capacity" || type === "sensory_measurement")) {
      report("assertion.evidence", "composition inference requires composition evidence types");
    }
  } else if (assertion.perceptId !== undefined && assertion.detectionState !== "detected") {
    report("assertion.perceptId", "requires detectionState detected");
  }
}

function checkRegistration(
  change: Extract<FragranceProposalChange, { op: "proposeSourceRelease" | "amendSourceRelease" }>,
  earlierReleases: Set<string>,
  report: Report,
): void {
  const { draft } = change;
  checkSet(draft.requestedUses, "draft.requestedUses", report);
  const coverageKeys = draft.coverage.map((entry, index) => {
    const path = `draft.coverage[${index}]`;
    for (const field of ["records", "fields", "operations"] as const) checkSet(entry[field], `${path}.${field}`, report);
    return JSON.stringify([entry.records, entry.fields, entry.operations].map((values) => [...values].sort()));
  });
  checkSet(coverageKeys, "draft.coverage", report);
  if (draft.registrationMode === "requested_import") {
    if (draft.requestedUses.length === 0) report("draft.requestedUses", "requested import requires a requested use");
    if (draft.coverage.length === 0) report("draft.coverage", "requested import requires coverage");
  } else {
    if (draft.coverage.length !== 0) report("draft.coverage", "registration mode requires empty coverage");
    if (draft.requestedUses.length !== 1 || draft.requestedUses[0] !== "bib-only") {
      report("draft.requestedUses", "registration mode requires exactly bib-only");
    }
  }
  const upstream = draft.upstreamSources.state === "resolved" ? draft.upstreamSources.refs : [];
  upstream.forEach((ref, index) => {
    if (ref.kind === "new" && !earlierReleases.has(ref.localKey)) report(`draft.upstreamSources.refs[${index}]`, "must reference an earlier local source release");
  });
  const previous = draft.previousReleaseId;
  if (typeof previous === "object" && previous.kind === "new" && !earlierReleases.has(previous.localKey)) {
    report("draft.previousReleaseId", "must reference an earlier local source release");
  }
  if (draft.sourceReleaseId.kind === "new") earlierReleases.add(draft.sourceReleaseId.localKey);
  for (const [index, evidence] of draft.metadataEvidence.entries()) {
    if (!resolvesPointer(change, evidence.targetPath)) report(`draft.metadataEvidence[${index}].targetPath`, "does not resolve within the operation");
  }
}

function checkSet(values: readonly string[], path: string, report: Report): void {
  if (new Set(values).size !== values.length) report(path, "must contain unique entries");
}

export function checkProposalConstraints(proposal: FragranceProposal, report: Report): void {
  const factIds = new Set<string>();
  const assertionIds = new Set<string>();
  const earlierReleases = new Set<string>();
  const localEntities = new Map<string, string>();
  const relationsToLocalEntities: { key: string; path: string }[] = [];
  for (const [index, change] of proposal.changes.entries()) {
    const at: Report = (path, reason) => report(`changes[${index}].${path}`, reason);
    const { externalFacts, op, ...payload } = change;
    for (const [factIndex, fact] of externalFacts.entries()) {
      const prefix = `externalFacts[${factIndex}]`;
      if (factIds.has(fact.factId)) at(`${prefix}.factId`, "duplicate fact ID within proposal");
      factIds.add(fact.factId);
      if (!resolvesPointer(payload, fact.targetPath)) at(`${prefix}.targetPath`, "does not resolve within the operation payload");
      checkSet(fact.coverage.fields, `${prefix}.coverage.fields`, at);
      checkSet(fact.coverage.operations, `${prefix}.coverage.operations`, at);
    }
    if ("assertionKey" in change && assertionIds.has(change.assertionKey)) {
      at("assertionKey", "duplicate assertion key within proposal");
    }
    switch (change.op) {
      case "addRelationType":
        checkCardinality(change.outgoingCardinality, "outgoingCardinality", at);
        checkCardinality(change.incomingCardinality, "incomingCardinality", at);
        break;
      case "addAttributeType":
        checkCardinality(change.cardinality, "cardinality", at);
        break;
      case "addScale": {
        const spec = change.scaleSpec;
        if (spec.kind !== "numeric") break;
        if (compareDecimal(canonDecimal(spec.minimum, true)!, canonDecimal(spec.maximum, true)!) > 0) at("scaleSpec.maximum", "must be greater than or equal to minimum");
        if (spec.step !== undefined && compareDecimal(canonDecimal(spec.step, true)!, "0") <= 0) at("scaleSpec.step", "must be positive");
        break;
      }
      case "proposeSourceRelease":
      case "amendSourceRelease":
        checkRegistration(change, earlierReleases, at);
        break;
      case "proposePublicFact":
      case "proposeSupplementaryFact": {
        if (!externalFacts.some((fact) => fact.requestedUse === "content")) {
          at("externalFacts", "public factual assertions require content evidence");
        }
        const { subject, value } = change;
        if (subject.kind === "new") {
          const typeId = localEntities.get(subject.localKey);
          if (typeId !== undefined && typeId !== subject.typeId) at("subject.typeId", "inconsistent type for local entity key");
          localEntities.set(subject.localKey, subject.typeId);
        }
        if (change.predicate.kind === "relation" && value && typeof value === "object" &&
          "kind" in value && value.kind === "local" && "localKey" in value && typeof value.localKey === "string") {
          relationsToLocalEntities.push({ key: value.localKey, path: `changes[${index}].value.localKey` });
        }
        for (const [dependency, ref] of change.derivedFrom.entries()) {
          if ("kind" in ref && ref.kind === "local" && !assertionIds.has(ref.assertionKey)) {
            at(`derivedFrom[${dependency}].assertionKey`, "must reference an earlier local assertion");
          }
        }
        break;
      }
      case "proposeInference":
        checkInference(change.assertion, at);
        break;
    }
    if ("assertionKey" in change) assertionIds.add(change.assertionKey);
  }
  for (const { key, path } of relationsToLocalEntities) {
    if (!localEntities.has(key)) report(path, "does not resolve to a local entity");
  }
}
