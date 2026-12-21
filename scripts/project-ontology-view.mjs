// Pure projector: parsed ontology profile + semantics + discovery -> OntologyDetailViewV1 + edition counts.

const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const toList = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : typeof v === "string" ? [v] : []);
const zipFk = (f, t) => (Array.isArray(f) && Array.isArray(t) ? f.map((sourceAttr, i) => ({ sourceAttr, targetAttr: t[i] })) : []);

function formatLogicalType(type) {
  if (!isPlain(type)) return "unknown";
  if (typeof type.enumRef === "string") return `enumRef:${type.enumRef}`;
  if (type.kind === "decimal") return `decimal(${type.precision},${type.scale})`;
  return typeof type.kind === "string" ? type.kind : "unknown";
}

function buildPartitions(semantics) {
  const partitions = [], memberPartition = new Map();
  if (isPlain(semantics?.partitions)) {
    for (const [id, members] of Object.entries(semantics.partitions)) {
      const nodeTypeIds = toList(members);
      partitions.push({ id, nodeTypeIds });
      for (const nodeId of nodeTypeIds) if (!memberPartition.has(nodeId)) memberPartition.set(nodeId, id);
    }
  } else if (isPlain(semantics?.domains)) {
    for (const [nodeId, domain] of Object.entries(semantics.domains)) {
      if (typeof domain === "string") memberPartition.set(nodeId, domain);
    }
  }
  return { partitions, memberPartition };
}

function uniqueSingleColumns(node) {
  const cols = new Set();
  if (Array.isArray(node?.key) && node.key.length === 1 && typeof node.key[0] === "string") cols.add(node.key[0]);
  for (const tuple of Array.isArray(node?.unique) ? node.unique : []) {
    if (Array.isArray(tuple) && tuple.length === 1 && typeof tuple[0] === "string") cols.add(tuple[0]);
  }
  return cols;
}

function projectNodes(rawNodes, memberPartition) {
  const fkIndex = new Map(), attrNullable = new Map();
  const nodeTypes = Object.entries(rawNodes).map(([nodeId, rawNode]) => {
    const node = isPlain(rawNode) ? rawNode : {};
    const uniqueCols = uniqueSingleColumns(node), nullMap = new Map();
    const attributes = Array.isArray(node.attributes) ? node.attributes.map((attr) => {
      nullMap.set(attr.name, attr.nullable === true);
      const out = { name: attr.name, logicalType: formatLogicalType(attr.type), required: attr.nullable === false };
      if (uniqueCols.has(attr.name)) out.unique = true;
      if (isPlain(attr.type) && typeof attr.type.enumRef === "string") out.enumRef = attr.type.enumRef;
      return out;
    }) : [];
    attrNullable.set(nodeId, nullMap);
    for (const ref of Array.isArray(node.references) ? node.references : []) {
      if (isPlain(ref) && typeof ref.relation === "string") fkIndex.set(ref.relation, { sourceNodeId: nodeId, ref });
    }
    const entry = { id: nodeId };
    if (typeof node.label === "string" && node.label.length > 0) entry.label = node.label;
    if (Array.isArray(node.aliases)) entry.aliases = toList(node.aliases);
    if (memberPartition.has(nodeId)) entry.domainOrPartition = memberPartition.get(nodeId);
    entry.primaryKey = toList(node.key);
    entry.attributes = attributes;
    return entry;
  });
  return { nodeTypes, fkIndex, attrNullable };
}

function projectRelations(rawRels, fkIndex, attrNullable) {
  let expandedRelationPairs = 0;
  const relationTypes = Object.entries(rawRels).map(([relId, rawRel]) => {
    const rel = isPlain(rawRel) ? rawRel : {}, fk = fkIndex.get(relId);
    const isJoinTable = !fk && Array.isArray(rel.attributes) && isPlain(rel.endpoints);
    const sourceNodeTypeIds = fk ? [fk.sourceNodeId] : toList(rel.source ?? rel.source_types);
    const targetNodeTypeIds = toList(rel.target ?? rel.target_types);
    expandedRelationPairs += sourceNodeTypeIds.length * targetNodeTypeIds.length;
    const entry = { id: relId, kind: fk ? "foreign-key" : isJoinTable ? "join-table" : "profile-relation", sourceNodeTypeIds, targetNodeTypeIds };
    const relName = [rel.name, rel.label].find((v) => typeof v === "string" && v.length > 0);
    if (relName !== undefined) entry.name = relName;
    if (fk) {
      entry.fkColumns = zipFk(fk.ref.fields, fk.ref.targetFields);
      const nullMap = attrNullable.get(fk.sourceNodeId);
      if (nullMap && Array.isArray(fk.ref.fields)) entry.required = fk.ref.fields.every((f) => nullMap.get(f) === false);
    } else if (isJoinTable) {
      entry.manyToMany = true;
      entry.fkColumns = [...zipFk(rel.endpoints.source?.fields, rel.endpoints.source?.targetFields), ...zipFk(rel.endpoints.target?.fields, rel.endpoints.target?.targetFields)];
    }
    if (rel.cardinality !== undefined) entry.cardinality = structuredClone(rel.cardinality);
    return entry;
  });
  return { relationTypes, expandedRelationPairs };
}

function lifecycleFields(meta) {
  if (meta.lifecycle === "deprecated") {
    return { lifecycle: "deprecated", deprecatedReason: meta.deprecatedReason, deprecatedAt: meta.deprecatedAt, ...(meta.supersededBy ? { supersededBy: structuredClone(meta.supersededBy) } : {}) };
  }
  return meta.lifecycle === "superseded" ? { lifecycle: "superseded", supersededBy: structuredClone(meta.supersededBy) } : { lifecycle: meta.lifecycle };
}

/** Project declared profile facts only; never fabricate cardinalities, labels, or presentation fields. */
export function projectOntologyView({ profile, semantics, discovery, meta }) {
  const { partitions, memberPartition } = buildPartitions(semantics);
  const { nodeTypes, fkIndex, attrNullable } = projectNodes(isPlain(profile?.node_types) ? profile.node_types : {}, memberPartition);
  const { relationTypes, expandedRelationPairs } = projectRelations(isPlain(profile?.relation_types) ? profile.relation_types : {}, fkIndex, attrNullable);
  const rawEnums = isPlain(profile?.data_model?.enums) ? profile.data_model.enums : {};
  const rawHierarchies = isPlain(profile?.class_hierarchies) ? profile.class_hierarchies : {};
  const enums = Object.entries(rawEnums).map(([id, def]) => ({ id, values: toList(def?.values) }));
  const classHierarchies = Object.entries(rawHierarchies).map(([id, spec]) => ({ id, ...structuredClone(spec) }));
  const view = {
    format: "sentropic.ontology-view/v1", id: meta.id, pinId: meta.pinId, canonicalRef: meta.canonicalRef,
    title: meta.title, description: meta.description, ontologyVersion: meta.ontologyVersion,
    rawProfileVersion: meta.rawProfileVersion,
    ...(typeof profile?.default_language === "string" && profile.default_language.length > 0 ? { defaultLanguage: profile.default_language } : {}),
    ...lifecycleFields(meta), licence: "MIT",
    grammarFormat: String(profile?.data_model?.format ?? profile?.metamodel_version ?? "engram.profile/v0"),
    digests: meta.digests, provenanceRef: meta.provenanceRef, dependencies: meta.dependencies,
    classHierarchies, partitions, nodeTypes, relationTypes, enums,
    discoveryProfile: isPlain(discovery) ? structuredClone(discovery) : null,
  };
  const counts = { nodeTypes: nodeTypes.length, relationTypes: relationTypes.length, expandedRelationPairs, enums: enums.length, partitions: partitions.length };
  return { view, counts };
}
