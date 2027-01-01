import { nodeType } from "./graphAdapter.js";

// Top-level fields used by Studio or reserved for engine metadata.
const studioFields = new Set([
  "attributes",
  "id", "label", "title", "name", "node_type", "type", "file_type",
  "community", "community_name", "status", "confidence", "source_file", "source_location",
  "description", "rationale", "citations", "citation_count",
  "x", "y", "fx", "fy", "fixed", "weight", "shape", "group", "fill", "border", "forceBoxLabel",
  "t", "t_end", "activity", "activity_score", "change_count", "churn", "git_churn",
  "ontology_status", "profile_id", "profile_version", "profile_hash",
  "confidence_handle", "provenance_handle", "evidence_refs", "canonical_id",
  "registry_id", "registry_partition", "registry_record_id", "registry_refs",
  "ontology_node_kind", "ontology_class_id",
  "community_node_kind", "community_key", "type_node_kind", "type_name",
  "collapsed", "hidden_node_count", "internal_edge_count",
]);

function propertyLabel(key) {
  return key.replaceAll("_", " ");
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasValue(value) {
  if (Array.isArray(value)) return value.some(hasValue);
  if (isRecord(value)) return Object.values(value).some(hasValue);
  if (typeof value === "string") return value.trim().length > 0;
  return typeof value === "boolean" || Number.isFinite(value);
}

// Values below the displayed level keep their place without exposing their contents.
function inlineValue(value) {
  if (!hasValue(value)) return null;
  return typeof value === "object" ? "…" : String(value);
}

function listValue(values) {
  return values.map(inlineValue).filter((item) => item !== null).join(", ") || null;
}

function propertyValue(value) {
  if (Array.isArray(value)) return listValue(value);
  if (isRecord(value)) {
    const lines = Object.entries(value).flatMap(([key, child]) => {
      const inline = Array.isArray(child) ? listValue(child) : inlineValue(child);
      return inline === null ? [] : [`${propertyLabel(key)}: ${inline}`];
    });
    return lines.join("\n") || null;
  }
  return inlineValue(value);
}

function propertyRows(entries) {
  return entries.flatMap(([key, value]) => {
    const formatted = propertyValue(value);
    return formatted === null ? [] : [{ label: propertyLabel(key), value: formatted }];
  });
}

export function entityProperties(node, displayedType = nodeType(node)) {
  if (!isRecord(node)) return [];
  const attributes = isRecord(node.attributes) ? Object.entries(node.attributes) : [];
  const fields = Object.entries(node).filter(([key, value]) => {
    if (key === "kind" && typeof value === "string" && value.trim() === displayedType) return false;
    return !studioFields.has(key);
  });
  const attributeRows = propertyRows(attributes);
  const attributeKeys = new Set(attributeRows.map((row) => JSON.stringify(row)));
  const fieldRows = propertyRows(fields).filter((row) => !attributeKeys.has(JSON.stringify(row)));
  return [...attributeRows, ...fieldRows];
}
