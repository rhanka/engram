// Top-level fields already consumed by the panel, canvas, or Studio controls.
const studioFields = new Set([
  "attributes",
  "id", "label", "title", "name", "node_type", "type", "kind", "file_type",
  "community", "community_name", "status", "confidence", "source_file", "source_location",
  "description", "rationale", "citations", "citation_count",
  "x", "y", "fx", "fy", "fixed", "weight", "shape", "group", "fill", "border", "forceBoxLabel",
  "t", "t_end", "activity", "activity_score", "change_count", "churn", "git_churn",
  "registry_record_id", "ontology_node_kind", "ontology_class_id",
  "community_node_kind", "community_key", "type_node_kind", "type_name",
  "collapsed", "hidden_node_count", "internal_edge_count",
]);

function propertyLabel(key) {
  return key.replaceAll("_", " ");
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Values below the displayed level keep their place without exposing their contents.
function inlineValue(value) {
  if (Array.isArray(value)) return value.length ? "…" : null;
  if (isRecord(value)) return Object.keys(value).length ? "…" : null;
  if (typeof value === "string") return value.trim() ? value : null;
  if (typeof value === "number" || typeof value === "boolean") return value;
  return null;
}

function propertyLines(value) {
  if (Array.isArray(value)) {
    const items = value.map(inlineValue).filter((item) => item !== null);
    return items.length ? [items.join(", ")] : [];
  }
  if (isRecord(value)) {
    return Object.entries(value).flatMap(([key, child]) => {
      const inline = inlineValue(child);
      return inline === null ? [] : [`${propertyLabel(key)}: ${inline}`];
    });
  }
  const inline = inlineValue(value);
  return inline === null ? [] : [inline];
}

export function entityProperties(node) {
  if (!isRecord(node)) return [];
  const attributes = isRecord(node.attributes) ? Object.entries(node.attributes) : [];
  const fields = Object.entries(node).filter(([key]) => !studioFields.has(key));
  return [...attributes, ...fields].flatMap(([key, value]) => {
    const lines = propertyLines(value);
    return lines.length ? [{ label: propertyLabel(key), lines }] : [];
  });
}
