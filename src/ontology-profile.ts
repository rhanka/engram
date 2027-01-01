import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import { isMap, isScalar, isSeq, parseDocument } from "yaml";
import { toJsonValue, type JsonValue } from "./json-value.js";
import type { Sha256Digest } from "./metamodel-contracts.js";
import { isMetamodelV1Tag } from "./metamodel/metamodel-version-tag.js";
import { DATA_MODEL_FORMAT_ERROR, isDataModelFormat, validateDataModelVersion, type FieldPair, type ModelAttribute, type ModelNode, type Names, validateModelAttributes, validateModelClosure, validateModelEnums, validateModelFkEdges, validateModelKeys, validateModelRegistries } from "./model-schemas.js";
import { canonicalBytes, digestOfPreimage } from "./ontology-guardian/canonical.js";
import { fromInternalDigest, semanticProfileDigest, stableForHash, verifyMetamodelDigest } from "./ontology-guardian/digests.js";
import { isRecord, validateRelationCardinality } from "./profile-validate.js";
import { parseFormatVersion } from "./sheet-ontology/format-version.js";
import { parseAnnotationAuthority } from "./annotation-authority/profile.js";

import type {
  ClassHierarchyClass,
  ClassHierarchySpec,
  NormalizedClassHierarchyClass,
  NormalizedClassHierarchySpec,
  NormalizedOntologyProfile,
  NormalizedOntologyEvidencePolicy,
  NormalizedOntologyHierarchySpec,
  NormalizedOntologyInferencePolicy,
  NormalizedOntologyNodeType,
  NormalizedOntologyProfileOutputs,
  NormalizedOntologyRegistrySpec,
  NormalizedOntologyRelationType,
  NormalizedOntologyStatusTransition,
  NormalizedProjectConfig,
  OntologyCitationPolicy,
  OntologyEvidencePolicy,
  OntologyHardeningPolicy,
  OntologyHierarchySpec,
  OntologyInferencePolicy,
  OntologyNodeType,
  OntologyOutputPolicy,
  OntologyProfile,
  OntologyRegistrySpec,
  OntologyRelationType,
  OntologyStatusTransition,
} from "./types.js";
import { compileNormalizerByNodeType, normalizeNodeTypeLinking } from "./entity-normalizer.js";

const DEFAULT_STATUSES = ["candidate", "attached", "needs_review", "validated", "rejected", "superseded"];
const VALID_CITATION_MINIMUMS = new Set(["file", "page", "section", "paragraph"]);
// The authored document preserves omitted defaults and extensions across copies.
const AUTHORED_DOCUMENT = "engram_authored_document";
interface AuthoredProfile {
  readonly document: OntologyProfile;
  readonly digest: Sha256Digest;
}
const authoredProfiles = new WeakMap<object, AuthoredProfile>();

export function deepFreeze<T>(value: T, seen = new WeakSet<object>()): T {
  if (typeof value !== "object" || value === null) return value;
  if (seen.has(value)) return value;
  seen.add(value);
  for (const key of Object.getOwnPropertyNames(value)) {
    const desc = Object.getOwnPropertyDescriptor(value, key);
    if (desc && "value" in desc) deepFreeze(desc.value, seen);
  }
  return Object.freeze(value);
}

// Track C-3.5: node shapes accepted in OntologyNodeType.visual_encoding.shape.
// Keep aligned with OntologyVisualEncodingShape (consumed by the Studio scene).
const VISUAL_ENCODING_SHAPE_LIST = ["dot", "square", "triangle", "box", "diamond", "star", "hexagon"] as const;
const VISUAL_ENCODING_SHAPES = new Set<string>(VISUAL_ENCODING_SHAPE_LIST);
const VISUAL_ENCODING_COLOR_HEX_REGEX = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
// Shape-variant dimensions (additive): hollow-vs-solid fill and bold-vs-normal
// border multiply the 7 base shapes so ~19 node types stay distinguishable.
const VISUAL_ENCODING_FILLS = new Set(["solid", "hollow"]);
const VISUAL_ENCODING_BORDERS = new Set(["normal", "bold"]);

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function asStringArray(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  }
  return typeof value === "string" && value.trim().length > 0 ? [value] : [];
}

function normalizeStringMap<T>(value: unknown): Record<string, T> {
  const record = asRecord(value);
  return Object.fromEntries(
    Object.entries(record).filter(([key, item]) => key.trim().length > 0 && asRecord(item)),
  ) as Record<string, T>;
}

function relationEndpoints(relation: OntologyRelationType, field: "source" | "target"): string[] {
  const normalizedField = field === "source" ? relation.source_types : relation.target_types;
  return normalizedField && normalizedField.length > 0
    ? normalizedField
    : asStringArray(relation[field]);
}

function normalizeRelation(relation: OntologyRelationType): NormalizedOntologyRelationType {
  return {
    ...(typeof relation.description === "string" ? { description: relation.description } : {}),
    ...(isRecord(relation.attributes) ? { attributes: structuredClone(relation.attributes) } : {}),
    source_types: relationEndpoints(relation, "source"),
    target_types: relationEndpoints(relation, "target"),
    requires_evidence: relation.requires_evidence === true,
    assertion_basis: asStringArray(relation.assertion_basis),
    derivation_methods: asStringArray(relation.derivation_methods ?? relation.derivation_method),
  };
}

function normalizeRegistry(registry: OntologyRegistrySpec): NormalizedOntologyRegistrySpec {
  return {
    source: String(registry.source ?? ""),
    id_column: String(registry.id_column ?? ""),
    label_column: String(registry.label_column ?? ""),
    alias_columns: asStringArray(registry.alias_columns),
    node_type: String(registry.node_type ?? ""),
    ...(registry.partition_column ? { partition_column: String(registry.partition_column) } : {}),
    ...(registry.bound_source_path ? { bound_source_path: registry.bound_source_path } : {}),
  };
}

const copyPair = (p: FieldPair): FieldPair => ({ fields: [...p.fields] as Names, targetFields: [...p.targetFields] as Names });
const normalizeRow = (attrs: readonly ModelAttribute[], key: Names, unique?: readonly Names[]) => ({ attributes: attrs.map((a) => ({ ...a, type: Object.fromEntries(Object.entries(a.type).filter(([, v]) => v !== undefined)) as ModelAttribute["type"] })), key: [...key] as Names, ...(unique === undefined ? {} : { unique: unique.map((t) => [...t] as Names) }) });
function normalizeNodeType(
  nodeType: OntologyNodeType,
  sourcePath: string | undefined,
  nodeTypeId: string,
  hasDataModel: boolean,
): NormalizedOntologyNodeType {
  if (hasDataModel && Array.isArray(nodeType.attributes)) {
    const { unique, references, ...rest } = nodeType;
    nodeType = {
      ...rest,
      ...normalizeRow(nodeType.attributes, nodeType.key!, unique),
      ...(references === undefined ? {} : { references: references.map((r) => ({ fields: [...r.fields] as Names, relation: r.relation, targetFields: [...r.targetFields] as Names })) }),
    };
  }
  if (nodeType.linking === undefined) {
    const { linking: _linking, ...withoutLinking } = nodeType;
    return withoutLinking;
  }
  const profileLocation = sourcePath ? { sourcePath } : {};
  return {
    ...nodeType,
    linking: normalizeNodeTypeLinking(
      nodeType.linking,
      profileLocation,
      `node_types.${nodeTypeId}`,
    ),
  };
}

function normalizeCitationPolicy(policy: OntologyCitationPolicy | undefined): Required<OntologyCitationPolicy> {
  const minimum = String(policy?.minimum_granularity ?? "page").toLowerCase();
  return {
    minimum_granularity: VALID_CITATION_MINIMUMS.has(minimum)
      ? minimum as "file" | "page" | "section" | "paragraph"
      : "page",
    require_source_file: policy?.require_source_file ?? true,
    allow_bbox: policy?.allow_bbox ?? "when_available",
  };
}

function normalizeStatusTransition(transition: OntologyStatusTransition): NormalizedOntologyStatusTransition {
  return {
    from_statuses: asStringArray(transition.from_statuses ?? transition.from),
    to_statuses: asStringArray(transition.to_statuses ?? transition.to),
    requires: asStringArray(transition.requires),
  };
}

function normalizeStatusTransitions(value: unknown): NormalizedOntologyStatusTransition[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => normalizeStatusTransition(asRecord(item) as OntologyStatusTransition))
    .filter((transition) => transition.from_statuses.length > 0 && transition.to_statuses.length > 0);
}

function normalizeHardeningPolicy(
  policy: OntologyHardeningPolicy | undefined,
): Required<Omit<OntologyHardeningPolicy, "status_transitions">> & {
  status_transitions: NormalizedOntologyStatusTransition[];
} {
  const statuses = asStringArray(policy?.statuses);
  return {
    statuses: statuses.length > 0 ? statuses : [...DEFAULT_STATUSES],
    default_status: String(policy?.default_status ?? "candidate"),
    promotion_requires: asStringArray(policy?.promotion_requires),
    status_transitions: normalizeStatusTransitions(policy?.status_transitions),
  };
}

function normalizeInferencePolicy(policy: OntologyInferencePolicy | undefined): NormalizedOntologyInferencePolicy {
  return {
    allow_inferred_relations: policy?.allow_inferred_relations ?? true,
    allowed_relation_types: asStringArray(policy?.allowed_relation_types),
    require_evidence_refs: policy?.require_evidence_refs === true,
  };
}

function normalizeEvidencePolicy(policy: OntologyEvidencePolicy | undefined): NormalizedOntologyEvidencePolicy {
  const minRefs = typeof policy?.min_refs === "number" && Number.isFinite(policy.min_refs)
    ? Math.max(0, Math.floor(policy.min_refs))
    : 0;
  return {
    require_evidence_refs: policy?.require_evidence_refs === true,
    min_refs: minRefs,
    node_types: asStringArray(policy?.node_types),
    relation_types: asStringArray(policy?.relation_types),
  };
}

function normalizeHierarchy(hierarchy: OntologyHierarchySpec): NormalizedOntologyHierarchySpec {
  return {
    registry: String(hierarchy.registry ?? ""),
    parent_column: String(hierarchy.parent_column ?? ""),
    child_column: String(hierarchy.child_column ?? ""),
    relation_type: String(hierarchy.relation_type ?? ""),
    parent_node_type: String(hierarchy.parent_node_type ?? ""),
    child_node_type: String(hierarchy.child_node_type ?? ""),
  };
}

function normalizeHierarchies(value: unknown): Record<string, NormalizedOntologyHierarchySpec> {
  return Object.fromEntries(
    Object.entries(normalizeStringMap<OntologyHierarchySpec>(value)).map(([id, hierarchy]) => [
      id,
      normalizeHierarchy(hierarchy),
    ]),
  );
}

function normalizeClassHierarchyClass(value: ClassHierarchyClass): NormalizedClassHierarchyClass {
  const parent = value.parent;
  return {
    parent: typeof parent === "string" && parent.trim().length > 0 ? parent.trim() : null,
    label: typeof value.label === "string" && value.label.trim().length > 0 ? value.label.trim() : null,
    member_node_types: asStringArray(value.member_node_types),
    member_hierarchies: asStringArray(value.member_hierarchies),
  };
}

function normalizeClassHierarchy(spec: ClassHierarchySpec): NormalizedClassHierarchySpec {
  const classes = normalizeStringMap<ClassHierarchyClass>(spec.classes);
  return {
    relation_type:
      typeof spec.relation_type === "string" && spec.relation_type.trim().length > 0
        ? spec.relation_type.trim()
        : "subclass_of",
    membership_relation_type:
      typeof spec.membership_relation_type === "string" && spec.membership_relation_type.trim().length > 0
        ? spec.membership_relation_type.trim()
        : "has_instance",
    classes: Object.fromEntries(
      Object.entries(classes).map(([name, klass]) => [name, normalizeClassHierarchyClass(klass)]),
    ),
  };
}

/** EVOL 2.c — normalize the optional `class_hierarchies` profile block. */
function normalizeClassHierarchies(
  value: unknown,
): Record<string, NormalizedClassHierarchySpec> {
  return Object.fromEntries(
    Object.entries(normalizeStringMap<ClassHierarchySpec>(value)).map(([id, spec]) => [
      id,
      normalizeClassHierarchy(spec),
    ]),
  );
}

function relationExports(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === "string") return item;
      const record = asRecord(item);
      return typeof record.relation_type === "string" ? record.relation_type : "";
    })
    .filter((item) => item.trim().length > 0);
}

function normalizeOutputs(outputs: unknown): NormalizedOntologyProfileOutputs {
  const outputRecord = asRecord(outputs);
  const ontology = asRecord(outputRecord.ontology) as OntologyOutputPolicy;
  const wiki = asRecord(ontology.wiki);
  return {
    ontology: {
      enabled: ontology.enabled === true,
      artifact_schema: typeof ontology.artifact_schema === "string" && ontology.artifact_schema.trim()
        ? ontology.artifact_schema
        : "engram_ontology_outputs_v1",
      canonical_node_types: asStringArray(ontology.canonical_node_types),
      source_node_types: asStringArray(ontology.source_node_types),
      occurrence_node_types: asStringArray(ontology.occurrence_node_types),
      alias_fields: asStringArray(ontology.alias_fields),
      relation_exports: relationExports(ontology.relation_exports),
      wiki: {
        enabled: wiki.enabled === true,
        page_node_types: asStringArray(wiki.page_node_types),
        include_backlinks: wiki.include_backlinks === true,
        include_source_snippets: wiki.include_source_snippets === true,
      },
    },
  };
}

function findDuplicateKey(node: unknown, path = ""): string | undefined {
  if (isMap(node)) { const seen = new Set<string>(); for (const { key, value } of node.items) { const name = isScalar(key) ? String(key.value) : String(key), next = path ? `${path}.${name}` : name; if (seen.has(name)) return next || "profile"; seen.add(name); const nested = findDuplicateKey(value, next); if (nested !== undefined) return nested; } }
  else if (isSeq(node)) for (let i = 0; i < node.items.length; i++) { const nested = findDuplicateKey(node.items[i], `${path}[${i}]`); if (nested !== undefined) return nested; }
  return undefined;
}
export function parseOntologyProfile(raw: string | Record<string, unknown>, sourcePath?: string): OntologyProfile {
  if (typeof raw !== "string") return asRecord(raw) as OntologyProfile;
  const trimmed = raw.trim();
  const isJson = extname(sourcePath ?? "").toLowerCase() === ".json" || trimmed.startsWith("{"), source = trimmed || "{}";
  const rawParsed = isJson ? JSON.parse(source) : undefined, doc = parseDocument(source, { uniqueKeys: false, ...(isJson ? { schema: "json" } : {}) });
  if (!isJson && doc.errors.length > 0) throw doc.errors[0];
  const dup = findDuplicateKey(doc.contents); if (dup !== undefined) throw Object.assign(new Error(`${dup} duplicates an earlier key`), { path: dup });
  const parsed = isJson ? rawParsed : doc.toJS();
  const document = asRecord(parsed);
  if (Object.hasOwn(document, AUTHORED_DOCUMENT)) {
    throw new Error(`${AUTHORED_DOCUMENT} is reserved for verified runtime profiles`);
  }
  return document as OntologyProfile;
}

export function validateOntologyProfile(profile: OntologyProfile): string[] {
  try {
    parseAnnotationAuthority(profile);
  } catch (error) {
    return [String(error)];
  }
  const header = profile.data_model;
  if (header !== undefined) {
    if (!isRecord(profile)) return ["profile must be an object"];
    if (!isRecord(header)) return ["data_model must be an object"];
    if (!isDataModelFormat(header.format)) return [DATA_MODEL_FORMAT_ERROR];
    const unknownKey = Object.keys(header).find((key) => key !== "format" && key !== "enums");
    if (unknownKey !== undefined) return [`data_model.${unknownKey} is not allowed`];
    if (header.enums !== undefined && !isRecord(header.enums)) return ["data_model.enums must be an object"];
    if (profile.metamodel_version !== undefined) return ["metamodel_version is not allowed with data_model"];
    const versionErrors = validateDataModelVersion(header.format, profile.version);
    if (versionErrors.length > 0) return versionErrors;
    const closureErrors = validateModelClosure(profile as Record<string, unknown>); if (closureErrors.length > 0) return closureErrors;
  }

  const errors: string[] = [];
  if (Object.hasOwn(profile, AUTHORED_DOCUMENT)) {
    let verified = false;
    try {
      verified = resolveAuthoredProfile(profile) !== undefined;
    } catch {
      // Invalid detached provenance is reported as a validation error.
    }
    if (!verified) errors.push(`${AUTHORED_DOCUMENT} is reserved for verified runtime profiles`);
  }
  const nodeTypes = normalizeStringMap<OntologyNodeType>(profile.node_types);
  const relationTypes = normalizeStringMap<OntologyRelationType>(profile.relation_types);
  const registries = normalizeStringMap<OntologyRegistrySpec>(profile.registries);
  const outputs = normalizeOutputs(profile.outputs);
  const hardening = normalizeHardeningPolicy(profile.hardening);
  const inferencePolicy = normalizeInferencePolicy(profile.inference_policy);
  const evidencePolicy = normalizeEvidencePolicy(profile.evidence_policy);
  const hierarchies = normalizeHierarchies(profile.hierarchies);
  const knownNodeTypes = new Set(Object.keys(nodeTypes));
  const knownRelationTypes = new Set(Object.keys(relationTypes));
  const knownRegistries = new Set(Object.keys(registries));
  const knownStatuses = new Set(hardening.statuses);
  const model = profile.data_model;
  if (model !== undefined && isDataModelFormat(model.format)) {
    const enums = Object.assign(Object.create(null), model.enums);
    errors.push(...validateModelEnums(model.enums, "data_model.enums"));
    const start = errors.length;
    const modelNodes = nodeTypes as Record<string, ModelNode>;
    for (const [nodeTypeId, nodeType] of Object.entries(modelNodes)) {
      const attrErrors = validateModelAttributes(nodeType.attributes, enums, `node_types.${nodeTypeId}.attributes`);
      errors.push(...attrErrors, ...(attrErrors.length === 0 ? validateModelKeys({ attributes: nodeType.attributes!, key: nodeType.key, unique: nodeType.unique }, `node_types.${nodeTypeId}`) : []));
    }
    if (errors.length === start) errors.push(...validateModelFkEdges(modelNodes, relationTypes, relationEndpoints, enums), ...validateModelRegistries(modelNodes, registries));
  }

  if (typeof profile.id !== "string" || profile.id.trim().length === 0) {
    errors.push("id is required");
  }
  if (profile.version === undefined || String(profile.version).trim().length === 0) {
    errors.push("version is required");
  }
  if (knownNodeTypes.size === 0) {
    errors.push("node_types must contain at least one node type");
  }
  if (isMetamodelV1Tag(profile.metamodel_version) && profile.presentation !== undefined &&
    !isRecord(profile.presentation)) {
    errors.push("presentation must be an object");
  }
  if (!knownStatuses.has(hardening.default_status)) {
    errors.push(`hardening.default_status references unknown status ${hardening.default_status}`);
  }

  // Track C-3.5: validate optional visual_encoding (shape + color_hex, plus the
  // additive fill / border variant dimensions) per node type.
  for (const [nodeTypeId, nodeType] of Object.entries(nodeTypes)) {
    if (nodeType.registry !== undefined) {
      const registryId = typeof nodeType.registry === "string" ? (model ? nodeType.registry : nodeType.registry.trim()) : "";
      const registry = registryId && Object.hasOwn(registries, registryId) ? registries[registryId] : undefined;
      if (!registry) {
        errors.push(`node_types.${nodeTypeId}.registry references unknown registry ${String(nodeType.registry)}`);
      } else if (registry.node_type !== nodeTypeId) {
        errors.push(
          `node_types.${nodeTypeId}.registry ${registryId} has node_type ${String(registry.node_type)}, expected ${nodeTypeId}`,
        );
      }
    }

    const visual = (nodeType as { visual_encoding?: unknown }).visual_encoding;
    if (visual === undefined || visual === null) continue;
    if (typeof visual !== "object" || Array.isArray(visual)) {
      errors.push(`node_types.${nodeTypeId}.visual_encoding must be an object`);
      continue;
    }
    const ve = visual as { shape?: unknown; color_hex?: unknown; fill?: unknown; border?: unknown };
    if (ve.fill !== undefined && !VISUAL_ENCODING_FILLS.has(String(ve.fill))) {
      errors.push(
        `node_types.${nodeTypeId}.visual_encoding.fill must be one of solid, hollow (got ${String(ve.fill)})`,
      );
    }
    if (ve.border !== undefined && !VISUAL_ENCODING_BORDERS.has(String(ve.border))) {
      errors.push(
        `node_types.${nodeTypeId}.visual_encoding.border must be one of normal, bold (got ${String(ve.border)})`,
      );
    }
    if (ve.shape !== undefined) {
      const shape = String(ve.shape);
      if (!VISUAL_ENCODING_SHAPES.has(shape)) {
        errors.push(
          `node_types.${nodeTypeId}.visual_encoding.shape must be one of ${VISUAL_ENCODING_SHAPE_LIST.join(", ")} (got ${shape})`,
        );
      }
    }
    // color_hex is INERT in the static studio (the renderer colors by
    // community/group, not per-node-type) but is still FORMAT-validated so a
    // malformed value is flagged. See OntologyVisualEncoding.color_hex.
    if (ve.color_hex !== undefined) {
      const color = String(ve.color_hex);
      if (!VISUAL_ENCODING_COLOR_HEX_REGEX.test(color)) {
        errors.push(
          `node_types.${nodeTypeId}.visual_encoding.color_hex must match /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/ (got ${color})`,
        );
      }
    }
  }

  for (const [relationId, relation] of Object.entries(relationTypes)) {
    if (isMetamodelV1Tag(profile.metamodel_version)) {
      errors.push(...validateRelationCardinality(relation.cardinality, `relation_types.${relationId}.cardinality`));
    }
    const sourceTypes = relationEndpoints(relation, "source");
    const targetTypes = relationEndpoints(relation, "target");
    if (sourceTypes.length === 0) {
      errors.push(`relation_types.${relationId}.source is required`);
    }
    if (targetTypes.length === 0) {
      errors.push(`relation_types.${relationId}.target is required`);
    }
    for (const source of sourceTypes) {
      if (!knownNodeTypes.has(source)) {
        errors.push(`relation_types.${relationId}.source references unknown node type ${source}`);
      }
    }
    for (const target of targetTypes) {
      if (!knownNodeTypes.has(target)) {
        errors.push(`relation_types.${relationId}.target references unknown node type ${target}`);
      }
    }
  }

  hardening.status_transitions.forEach((transition, index) => {
    for (const status of transition.from_statuses) {
      if (!knownStatuses.has(status)) {
        errors.push(`hardening.status_transitions[${index}].from references unknown status ${status}`);
      }
    }
    for (const status of transition.to_statuses) {
      if (!knownStatuses.has(status)) {
        errors.push(`hardening.status_transitions[${index}].to references unknown status ${status}`);
      }
    }
  });

  for (const relationType of inferencePolicy.allowed_relation_types) {
    if (!knownRelationTypes.has(relationType)) {
      errors.push(`inference_policy.allowed_relation_types references unknown relation type ${relationType}`);
    }
  }

  for (const nodeType of evidencePolicy.node_types) {
    if (!knownNodeTypes.has(nodeType)) {
      errors.push(`evidence_policy.node_types references unknown node type ${nodeType}`);
    }
  }
  for (const relationType of evidencePolicy.relation_types) {
    if (!knownRelationTypes.has(relationType)) {
      errors.push(`evidence_policy.relation_types references unknown relation type ${relationType}`);
    }
  }

  for (const [hierarchyId, hierarchy] of Object.entries(hierarchies)) {
    if (!hierarchy.registry) {
      errors.push(`hierarchies.${hierarchyId}.registry is required`);
    } else if (!knownRegistries.has(hierarchy.registry)) {
      errors.push(`hierarchies.${hierarchyId}.registry references unknown registry ${hierarchy.registry}`);
    }
    if (!hierarchy.parent_column) {
      errors.push(`hierarchies.${hierarchyId}.parent_column is required`);
    }
    if (!hierarchy.child_column) {
      errors.push(`hierarchies.${hierarchyId}.child_column is required`);
    }
    if (!hierarchy.relation_type) {
      errors.push(`hierarchies.${hierarchyId}.relation_type is required`);
    } else if (!knownRelationTypes.has(hierarchy.relation_type)) {
      errors.push(`hierarchies.${hierarchyId}.relation_type references unknown relation type ${hierarchy.relation_type}`);
    }
    if (!hierarchy.parent_node_type) {
      errors.push(`hierarchies.${hierarchyId}.parent_node_type is required`);
    } else if (!knownNodeTypes.has(hierarchy.parent_node_type)) {
      errors.push(`hierarchies.${hierarchyId}.parent_node_type references unknown node type ${hierarchy.parent_node_type}`);
    }
    if (!hierarchy.child_node_type) {
      errors.push(`hierarchies.${hierarchyId}.child_node_type is required`);
    } else if (!knownNodeTypes.has(hierarchy.child_node_type)) {
      errors.push(`hierarchies.${hierarchyId}.child_node_type references unknown node type ${hierarchy.child_node_type}`);
    }
  }

  for (const [registryId, registry] of Object.entries(registries)) {
    if (typeof registry.source !== "string" || registry.source.trim().length === 0) {
      errors.push(`registries.${registryId}.source is required`);
    }
    if (typeof registry.id_column !== "string" || registry.id_column.trim().length === 0) {
      errors.push(`registries.${registryId}.id_column is required`);
    }
    if (typeof registry.label_column !== "string" || registry.label_column.trim().length === 0) {
      errors.push(`registries.${registryId}.label_column is required`);
    }
    if (typeof registry.node_type !== "string" || registry.node_type.trim().length === 0) {
      errors.push(`registries.${registryId}.node_type is required`);
    } else if (!knownNodeTypes.has(registry.node_type)) {
      errors.push(`registries.${registryId}.node_type references unknown node type ${registry.node_type}`);
    }
  }

  for (const nodeType of outputs.ontology.canonical_node_types) {
    if (!knownNodeTypes.has(nodeType)) {
      errors.push(`outputs.ontology.canonical_node_types references unknown node type ${nodeType}`);
    }
  }
  for (const nodeType of outputs.ontology.source_node_types) {
    if (!knownNodeTypes.has(nodeType)) {
      errors.push(`outputs.ontology.source_node_types references unknown node type ${nodeType}`);
    }
  }
  for (const nodeType of outputs.ontology.occurrence_node_types) {
    if (!knownNodeTypes.has(nodeType)) {
      errors.push(`outputs.ontology.occurrence_node_types references unknown node type ${nodeType}`);
    }
  }
  for (const nodeType of outputs.ontology.wiki.page_node_types) {
    if (!knownNodeTypes.has(nodeType)) {
      errors.push(`outputs.ontology.wiki.page_node_types references unknown node type ${nodeType}`);
    }
  }
  for (const relationType of outputs.ontology.relation_exports) {
    if (!knownRelationTypes.has(relationType)) {
      errors.push(`outputs.ontology.relation_exports references unknown relation type ${relationType}`);
    }
  }

  return errors;
}

function resolveAuthoredProfile(profile: Pick<OntologyProfile, "metamodel_version">): AuthoredProfile | undefined {
  if (!isMetamodelV1Tag(profile?.metamodel_version)) return undefined;
  const cached = authoredProfiles.get(profile);
  if (cached !== undefined) return cached;
  if (!Object.hasOwn(profile, AUTHORED_DOCUMENT)) return undefined;

  const projected = toJsonValue(profile);
  if (!projected.ok || !isRecord(projected.value)) {
    throw new Error("Invalid metamodel v1 runtime profile or authored document");
  }
  const { [AUTHORED_DOCUMENT]: document, ...runtime } = projected.value;
  if (!isRecord(document) || !isMetamodelV1Tag(document.metamodel_version) ||
      Object.hasOwn(document, AUTHORED_DOCUMENT)) {
    throw new Error("Invalid metamodel v1 authored document");
  }
  const authored = document as OntologyProfile;
  const digest = semanticProfileDigest(authored);
  const sourcePath = typeof runtime.sourcePath === "string" ? runtime.sourcePath : undefined;
  const expected = toJsonValue(buildRuntimeProfile(authored, sourcePath, digest));
  if (!expected.ok ||
      (runtime.profile_hash !== undefined && runtime.profile_hash !== digest) ||
      canonicalBytes(stableForHash(runtime)) !== canonicalBytes(stableForHash(expected.value))) {
    throw new Error("Metamodel v1 runtime profile does not match its authored document");
  }
  return { document: authored, digest };
}

function freezeAuthoredProfile(profile: NormalizedOntologyProfile, authored: AuthoredProfile): NormalizedOntologyProfile {
  const normalized = deepFreeze({
    ...profile,
    profile_hash: authored.digest,
    [AUTHORED_DOCUMENT]: authored.document,
  });
  authoredProfiles.set(normalized, authored);
  return normalized;
}

export function hashOntologyProfile(
  profile: OntologyProfile | NormalizedOntologyProfile | Omit<NormalizedOntologyProfile, "profile_hash">,
): string {
  if (isMetamodelV1Tag(profile.metamodel_version)) {
    return resolveAuthoredProfile(profile)?.digest ?? semanticProfileDigest(profile);
  }
  const h = createHash("sha256");
  // Legacy normalization historically omitted relation descriptions. Keep that
  // hash preimage while exposing the descriptions to extraction prompts.
  const relationTypes = profile.relation_types;
  const hashProfile = relationTypes === undefined ? profile : {
    ...profile,
    relation_types: Object.fromEntries(Object.entries(relationTypes).map(([id, relation]) => {
      const { description: _description, ...semantic } = relation;
      return [id, semantic];
    })),
  };
  h.update(JSON.stringify(stableForHash(hashProfile)));
  return h.digest("hex");
}

export function getAuthoredOntologyProfile(profile: OntologyProfile): OntologyProfile {
  const authored = resolveAuthoredProfile(profile);
  return authored === undefined ? profile : structuredClone(authored.document);
}

/** Verify an index pin using the profile's original hash preimage. */
export function verifyOntologyProfilePin(raw: unknown, ref: string, digest: string):
  | { readonly ok: true; readonly projection: JsonValue }
  | { readonly ok: false; readonly code: "invalid-profile" | "digest-mismatch" } {
  const invalid = { ok: false, code: "invalid-profile" } as const;
  const mismatch = { ok: false, code: "digest-mismatch" } as const;
  try {
    if (!isRecord(raw) || !["number", "string"].includes(typeof raw.version)) return invalid;
    const profile: OntologyProfile = raw;
    const version = String(profile.version);
    if (ref !== `${profile.id}@${version}`) return invalid;
    const parsed = parseFormatVersion(version);
    const legacy = /^(?:1|2(?:\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*))?)$/.test(version);
    if (version.trim() !== version || (!parsed.ok && !legacy)) return invalid;
    const authored = profile.metamodel_version === undefined ? undefined : getAuthoredOntologyProfile(profile);
    const document = authored ?? buildRuntimeProfile(profile);
    if (authored !== undefined) {
      if (validateOntologyProfile(authored).length > 0 || (authored.presentation !== undefined && !isRecord(authored.presentation))) return invalid;
      const verified = verifyMetamodelDigest(authored, digest as Sha256Digest);
      if (!verified.ok) return verified.code === "unsupported-metamodel-version" || verified.code === "invalid-profile" ? invalid : mismatch;
    } else if (document.profile_hash !== digest) return mismatch;
    const projection = toJsonValue(stableForHash(document));
    return projection.ok ? deepFreeze({ ok: true, projection: projection.value } as const) : invalid;
  } catch { return invalid; }
}

export function hashOntologyPresentation(profile: NormalizedOntologyProfile): Sha256Digest {
  const nodeVisualEncoding = Object.fromEntries(
    Object.entries(profile.node_types).map(([id, node]) => [id, node.visual_encoding ?? null]),
  );
  const projection = toJsonValue({
    node_visual_encoding: nodeVisualEncoding,
    presentation: profile.presentation ?? null,
  });
  if (!projection.ok) throw new Error(`Invalid presentation JSON at ${projection.path}: ${projection.reason}`);
  return fromInternalDigest(digestOfPreimage(projection.value));
}

function buildRuntimeProfile(profile: OntologyProfile, sourcePath?: string, authoredDigest?: Sha256Digest): NormalizedOntologyProfile {
  const errors = validateOntologyProfile(profile);
  if (errors.length > 0) {
    throw new Error(`Invalid ontology profile:\n${errors.map((item) => `  - ${item}`).join("\n")}`);
  }

  const { data_model } = profile;
  const v1 = isMetamodelV1Tag(profile.metamodel_version);
  const authority = parseAnnotationAuthority(profile);
  const nodeTypes = normalizeStringMap<OntologyNodeType>(profile.node_types);
  const relationTypes = normalizeStringMap<OntologyRelationType>(profile.relation_types);
  const registries = normalizeStringMap<OntologyRegistrySpec>(profile.registries);
  const hardening = normalizeHardeningPolicy(profile.hardening);
  const runtime: Omit<NormalizedOntologyProfile, "profile_hash"> = {
    ...(authority === undefined ? {} : { annotation_authority: authority }),
    id: profile.id!,
    version: String(profile.version),
    ...(data_model === undefined ? {} : { data_model: {
      format: data_model.format, ...(data_model.enums === undefined ? {} : { enums: data_model.enums }),
    } }),
    ...(v1 ? {
      metamodel_version: profile.metamodel_version,
      ...(profile.presentation === undefined ? {} : { presentation: profile.presentation }),
    } : {}),
    default_language: profile.default_language ?? "en",
    ...(sourcePath ? { sourcePath: resolve(sourcePath) } : profile.sourcePath ? { sourcePath: profile.sourcePath } : {}),
    node_types: Object.fromEntries(
      Object.entries(nodeTypes).map(([id, nodeType]) => [id, normalizeNodeType(nodeType, sourcePath ?? profile.sourcePath, id, data_model !== undefined)]),
    ),
    relation_types: Object.fromEntries(
      Object.entries(relationTypes).map(([id, relation]) => [id, {
        ...normalizeRelation(relation),
        ...((v1 || data_model !== undefined) && relation.cardinality !== undefined ? { cardinality: structuredClone(relation.cardinality) } : {}),
        ...(data_model !== undefined && Array.isArray(relation.attributes) ? { ...normalizeRow(relation.attributes, relation.key!, relation.unique), endpoints: { source: copyPair(relation.endpoints!.source), target: copyPair(relation.endpoints!.target) } } : {}),
      }]),
    ),
    registries: Object.fromEntries(
      Object.entries(registries).map(([id, registry]) => [id, normalizeRegistry(registry)]),
    ),
    citation_policy: normalizeCitationPolicy(profile.citation_policy),
    hardening,
    inference_policy: normalizeInferencePolicy(profile.inference_policy),
    evidence_policy: normalizeEvidencePolicy(profile.evidence_policy),
    hierarchies: normalizeHierarchies(profile.hierarchies),
    class_hierarchies: normalizeClassHierarchies(profile.class_hierarchies),
    outputs: normalizeOutputs(profile.outputs),
  };

  const normalized = { ...runtime, profile_hash: authoredDigest ?? hashOntologyProfile(runtime) };
  if (v1) normalized.presentation_hash = hashOntologyPresentation(normalized);
  return normalized;
}

export function normalizeOntologyProfile(profile: OntologyProfile, sourcePath?: string): NormalizedOntologyProfile {
  const v1 = profile.data_model === undefined && isMetamodelV1Tag(profile.metamodel_version);
  const authored = v1
    ? resolveAuthoredProfile(profile) ?? { digest: semanticProfileDigest(profile), document: structuredClone(profile) }
    : undefined;
  const runtime = buildRuntimeProfile(v1 ? structuredClone(profile) : profile, sourcePath, authored?.digest);
  // Resolve module exports while the profile is loaded. Registry-key-specific
  // checks happen later in loadProfileRegistries, before corpus scanning.
  compileNormalizerByNodeType(runtime);
  return authored === undefined ? runtime : freezeAuthoredProfile(runtime, authored);
}

export function bindOntologyProfile(
  profile: NormalizedOntologyProfile,
  projectConfig: NormalizedProjectConfig,
): NormalizedOntologyProfile {
  const v1 = isMetamodelV1Tag(profile.metamodel_version);
  const authored = resolveAuthoredProfile(profile);
  if (v1 && authored === undefined) throw new Error("Metamodel v1 runtime profile requires its authored document");
  const registries: Record<string, NormalizedOntologyRegistrySpec> = {};
  for (const [registryId, registry] of Object.entries(profile.registries)) {
    const bound = projectConfig.inputs.registrySources[registry.source];
    if (!bound) {
      throw new Error(
        `registries.${registryId}.source references unknown project registry source ${registry.source}`,
      );
    }
    registries[registryId] = {
      ...registry,
      bound_source_path: bound,
    };
  }
  if (authored !== undefined) return freezeAuthoredProfile(structuredClone({ ...profile, registries }), authored);

  const boundProfile = { ...profile, registries };
  boundProfile.profile_hash = hashOntologyProfile(boundProfile);
  return boundProfile;
}

export function loadOntologyProfile(
  profilePath: string,
  options: { projectConfig?: NormalizedProjectConfig } = {},
): NormalizedOntologyProfile {
  const resolved = resolve(profilePath);
  const raw = readFileSync(resolved, "utf-8");
  const normalized = normalizeOntologyProfile(parseOntologyProfile(raw, resolved), resolved);
  return options.projectConfig ? bindOntologyProfile(normalized, options.projectConfig) : normalized;
}
