import { canonDecimal, compareDecimal, digestOfPreimage, type ModelAttribute, type NormalizedOntologyProfile } from "../authoring/index.js";
import type { FragranceProposalChange } from "./proposal-schema.js";
import { FRAGRANCE_PARTITIONS } from "./semantics.js";

type Partition = keyof typeof FRAGRANCE_PARTITIONS;
type Declaration = Extract<FragranceProposalChange, {
  op: "addConcept" | "addRelationType" | "addValueSet" | "addScale" | "addAttributeType";
}>;
type Term =
  | { kind: "class"; partition: Partition; definition?: string }
  | { kind: "relation"; definition?: string }
  | { kind: "nativeAttribute"; definition?: string }
  | ({ kind: "value" } & Extract<Declaration, { termKind: "value" }>)
  | ({ kind: "valueSet" } & Extract<Declaration, { op: "addValueSet" }>)
  | ({ kind: "scale" } & Extract<Declaration, { op: "addScale" }>)
  | ({ kind: "attribute" } & Extract<Declaration, { op: "addAttributeType" }>);

export type Vocabulary = ReadonlyMap<string, Term>;
type Report = (field: string, reason: string) => void;

export function publishedDefinitionDigest(terms: Vocabulary, termId: string): string | undefined {
  const definition = terms.get(termId)?.definition;
  return definition === undefined ? undefined : digestOfPreimage(definition);
}

export function declaration(change: FragranceProposalChange): Term | undefined {
  switch (change.op) {
    case "addConcept": return change.termKind === "class" ? { ...change, kind: "class" } : { ...change, kind: "value" };
    case "addRelationType": return { ...change, kind: "relation" };
    case "addValueSet": return { ...change, kind: "valueSet" };
    case "addScale": return { ...change, kind: "scale" };
    case "addAttributeType": return { ...change, kind: "attribute" };
    default: return undefined;
  }
}

export function nativeVocabulary(profile: NormalizedOntologyProfile): Map<string, Term> {
  const terms = new Map<string, Term>();
  for (const [partition, members] of Object.entries(FRAGRANCE_PARTITIONS)) {
    for (const id of members) terms.set(id, { kind: "class", partition: partition as Partition });
  }
  for (const id of Object.keys(profile.relation_types)) terms.set(id, { kind: "relation" });
  for (const node of Object.values(profile.node_types)) {
    if (!Array.isArray(node.attributes)) continue;
    for (const attribute of node.attributes) {
      if (!terms.has(attribute.name)) terms.set(attribute.name, { kind: "nativeAttribute" });
    }
  }
  return terms;
}

type Lookup = (id: string) => Term | undefined;
type Fact = Extract<FragranceProposalChange, { op: "proposePublicFact" | "proposeSupplementaryFact" }>;

function matchesNativeAttribute(attribute: ModelAttribute, value: unknown): boolean {
  if (value === null) return attribute.nullable;
  const { type } = attribute;
  // The frozen profile currently publishes only string attributes.
  return "kind" in type && (type.kind === "string" || type.kind === "text") && typeof value === "string"
    && value.length >= (type.minLength ?? 0) && value.length <= (type.maxLength ?? Infinity);
}

function matchesScale(scale: Extract<Term, { kind: "scale" }>, value: unknown, lookup: Lookup): boolean {
  if (typeof value !== "string") return false;
  const spec = scale.scaleSpec;
  if (spec.kind === "categorical") {
    const member = lookup(value);
    return member?.kind === "value" && member.valueSetId === spec.valueSetId;
  }
  const decimal = canonDecimal(value, true);
  return decimal !== null && compareDecimal(decimal, canonDecimal(spec.minimum, true)!) >= 0
    && compareDecimal(decimal, canonDecimal(spec.maximum, true)!) <= 0;
}

function checkProperty(change: Fact, field: string, profile: NormalizedOntologyProfile, lookup: Lookup, report: Report): void {
  const typeId = change.subject.kind === "new" ? change.subject.typeId : undefined;
  const attribute = lookup(field);
  if (attribute?.kind === "attribute") {
    if (typeId !== undefined && attribute.ownerTypes.length > 0 && !attribute.ownerTypes.includes(typeId)) {
      report("predicate.field", `${field} is not declared for ${typeId}`);
    }
    const scale = lookup(attribute.scaleId);
    if (scale?.kind !== "scale" || !matchesScale(scale, change.value, lookup)) {
      report("value", `does not match the scale for ${field}`);
    }
    return;
  }
  const owners = typeId === undefined ? Object.values(profile.node_types) : [profile.node_types[typeId]];
  const attributes = owners.flatMap((owner) =>
    Array.isArray(owner?.attributes) ? owner.attributes.filter(({ name }) => name === field) : [],
  );
  if (!attributes.length) report("predicate.field", `${field} does not resolve to an attribute`);
  else if (!attributes.every((schema) => matchesNativeAttribute(schema, change.value))) {
    report("value", `does not match the native attribute schema for ${field}`);
  }
}

export function checkTermReferences(
  change: FragranceProposalChange,
  published: Vocabulary,
  earlier: Vocabulary,
  profile: NormalizedOntologyProfile,
  report: Report,
): void {
  const lookup: Lookup = (id) => earlier.get(id) ?? published.get(id);
  function reference<K extends Term["kind"]>(field: string, id: string, kind: K, partition?: Partition) {
    const term = lookup(id);
    if (!term) report(field, `${id} does not resolve to a ${kind}`);
    else if (term.kind !== kind) report(field, `${id} is ${term.kind}, expected ${kind}`);
    else {
      if (partition && "partition" in term && partition !== term.partition && partition !== "shared" && term.partition !== "shared") {
        report(field, `${id} belongs to ${term.partition}, incompatible with ${partition}`);
      }
      return term as Extract<Term, { kind: K }>;
    }
    return undefined;
  }
  switch (change.op) {
    case "addConcept": {
      if (change.termKind !== "value") break;
      const set = reference("valueSetId", change.valueSetId, "valueSet", change.partition);
      if (set?.ordering === "ordinal" && change.rank === undefined) report("rank", "required for ordinal values");
      if (set?.ordering === "nominal" && change.rank !== undefined) report("rank", "forbidden for nominal values");
      break;
    }
    case "addRelationType":
      for (const field of ["fromTypes", "toTypes"] as const) {
        change[field].forEach((id, index) => reference(`${field}[${index}]`, id, "class"));
      }
      break;
    case "addScale":
      if (change.scaleSpec.kind === "categorical") reference("scaleSpec.valueSetId", change.scaleSpec.valueSetId, "valueSet", change.partition);
      break;
    case "addAttributeType":
      change.ownerTypes.forEach((id, index) => reference(`ownerTypes[${index}]`, id, "class", change.partition));
      reference("scaleId", change.scaleId, "scale", change.partition);
      break;
    case "amendDefinition": {
      const digest = publishedDefinitionDigest(published, change.termId);
      if (digest === undefined) report("termId", `${change.termId} has no published definition`);
      else if (digest !== change.previousDefinitionDigest) {
        report("previousDefinitionDigest", "does not match the canonical digest of the current definition");
      }
      break;
    }
    case "deprecateTerm":
      if (!lookup(change.termId)) report("termId", `${change.termId} does not resolve to a term`);
      change.replacementTermIds.forEach((id, index) => {
        if (!lookup(id)) report(`replacementTermIds[${index}]`, `${id} does not resolve to a term`);
      });
      break;
    case "proposePublicFact":
    case "proposeSupplementaryFact":
      if (change.subject.kind === "new") reference("subject.typeId", change.subject.typeId, "class");
      if (change.predicate.kind === "relation") reference("predicate.typeId", change.predicate.typeId, "relation");
      else checkProperty(change, change.predicate.field, profile, lookup, report);
      break;
  }
}
