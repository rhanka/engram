// S2b: canonical YAML 1.2 Core cell emitter (§3.3: version 1.2, schema core,
// indent 2, lineWidth 100, singleQuote false, LF, no trailing newline, flow
// only for quantity maps and scalar sequences rendering <= 80 chars).
// Zero `node:*` imports. Key order is the caller's job: insertion order is
// preserved here. yaml-cell.ts never imports this module.
import { Document, Scalar, isMap, isScalar, isSeq, visit } from "yaml";
import { canonicalJsonBytes } from "./yaml-cell.js";

const FLOW_LIMIT = 80;

function isQuantityMap(candidate: unknown): boolean {
  if (!isMap(candidate)) return false;
  const keys = candidate.items.map((pair) => (isScalar(pair.key) ? pair.key.value : null));
  if (keys.length === 2) return keys.includes("value") && keys.includes("unit");
  if (keys.length !== 3 || !keys.includes("$kind") || !keys.includes("value") || !keys.includes("unit")) return false;
  const kind = candidate.items.find((pair) => isScalar(pair.key) && pair.key.value === "$kind");
  return kind !== undefined && isScalar(kind.value) && kind.value.value === "quantity";
}

function flowLength(candidate: unknown): number {
  if (!isSeq(candidate)) return FLOW_LIMIT + 1;
  const probe = new Document(candidate.clone());
  if (isSeq(probe.contents)) probe.contents.flow = true;
  const text = probe.toString({ indent: 2, lineWidth: 100, singleQuote: false, flowCollectionPadding: false });
  return text.endsWith("\n") ? text.length - 1 : text.length;
}

export function stringifyYamlCell(value: unknown): string {
  canonicalJsonBytes(value);
  const doc = new Document(value, { version: "1.2", schema: "core", aliasDuplicateObjects: false });
  visit(doc, {
    Node(_key, node) {
      if (isScalar(node) && typeof node.value === "string" && node.value.endsWith("\n\n")) node.type = Scalar.QUOTE_DOUBLE;
      if (isScalar(node) && typeof node.value === "number" && Object.is(node.value, -0)) node.value = 0;
      if (isMap(node)) {
        for (const pair of node.items) {
          if (isScalar(pair.key) && pair.key.value === "<<") pair.key.type = Scalar.QUOTE_DOUBLE;
        }
        if (isQuantityMap(node)) node.flow = true;
      }
      return undefined;
    },
  });
  visit(doc, { Node(_k, node) { if (isSeq(node) && node.items.every((i) => isScalar(i)) && flowLength(node) <= FLOW_LIMIT) node.flow = true; return undefined; } });
  const text = doc.toString({ indent: 2, lineWidth: 100, singleQuote: false, flowCollectionPadding: false });
  return text.endsWith("\n") ? text.slice(0, -1) : text;
}
