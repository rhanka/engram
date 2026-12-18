import { canonicalBytes, digestOfPreimage } from "../../ontology-guardian/canonical.js";
import { deepFreeze, invalid, isRecord, missing, refuse } from "../check-internal.js";
import type { PivotDocument } from "../contract-fields.js";
import { NOTATION_TABLE } from "../notation-table.js";
import { registry, shapesPin } from "./approved.js";
import contract from "./diagram-shapes.v1.json" with { type: "json" };
import { resolveSlot } from "./presets.js";
import { check, checkGeometry, InvalidShapes, same, type ShapesBody } from "./variant-geometry.js";
import type { ReadVariantShapes } from "./variant.js";

const { schema, rules } = deepFreeze(contract);
const unsupported = (path: string) => refuse([{
  kind: "refused", path, code: "codec-contract-unsupported", message: "unapproved variant pin",
}]);

// Only the keyword subset of the pinned schema. All maps have a propertyNames rule.
interface Rule {
  type: string; properties?: Record<string, Rule>; required?: string[];
  additionalProperties?: boolean | Rule; propertyNames?: Rule;
  items?: Rule; minItems?: number; exclusiveMinimum?: number;
  pattern?: string; const?: string; enum?: string[];
}
function validate(rule: Rule, value: unknown, path: string) {
  if (rule.type === "object") {
    check(isRecord(value), path);
    for (const key of rule.required ?? []) check(Object.hasOwn(value, key), path + "." + key);
    for (const [key, item] of Object.entries(value)) {
      if (rule.properties) {
        check(Object.hasOwn(rule.properties, key), path + "." + key);
        validate(rule.properties[key]!, item, path + "." + key);
      } else {
        validate(rule.propertyNames!, key, path);
        validate(rule.additionalProperties as Rule, item, path + "." + key);
      }
    }
  } else if (rule.type === "array") {
    check(Array.isArray(value) && value.length >= rule.minItems!, path);
    value.forEach((p, i) => validate(rule.items!, p, path + "[" + i + "]"));
  } else if (rule.type === "number") {
    check(typeof value === "number" && value > (rule.exclusiveMinimum ?? -Infinity), path);
  } else {
    check(typeof value === "string" && (!rule.pattern || new RegExp(rule.pattern).test(value))
      && (!rule.enum || rule.enum.includes(value)) && (!rule.const || value === rule.const), path);
  }
}

// JSON.parse alone would silently discard duplicate keys, including escaped spellings.
function parse(raw: string) {
  const value = JSON.parse(raw);
  const stack: Set<string>[] = [];
  for (const [token] of raw.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
    if (token === "{") stack.push(new Set());
    else if (token === "}") stack.pop();
    else if (token.endsWith(":")) {
      const key = JSON.parse(token.slice(0, -1)), keys = stack.at(-1)!;
      check(!keys.has(key), "shapes");
      keys.add(key);
    }
  }
  return value;
}

function attributes(values: Readonly<Record<string, unknown>>, path: string) {
  const attrs = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, isRecord(v) ? v.value : v]));
  for (const key of ["layer", "operator", "accessMode", "directed", "strength"]) {
    if (Object.hasOwn(attrs, key)) check(["string", "boolean"].includes(typeof attrs[key]), path + "." + key);
  }
  check(attrs.directed === undefined || typeof attrs.directed === "boolean", path + ".directed");
  const modes = ["read", "write", "read-write", "unspecified"];
  check(attrs.accessMode === undefined || modes.some(v => v === attrs.accessMode), path + ".accessMode");
  return attrs;
}

function project(body: ShapesBody, pivot: PivotDocument) {
  const { viewId } = body.placement;
  const view = pivot.views.find(v => v.view === viewId);
  check(view, "shapes.body.placement.viewId");
  const { entry, documentId, revision } = pivot.source;
  const source = { entry, documentId, revision, documentDigest: pivot.digests.document,
    projectionDigest: pivot.digests.projection[viewId] };
  check(same(body.source, source), "shapes.body.source");
  check(pivot.format === rules.pivot && view.nodes.length > 0, "pivot");
  const elements = new Map(pivot.elements.map(e => [e.entity, e]));
  const nodes = Object.fromEntries(view.nodes.map(({ occurrence, entity, collapsed }) => {
    const item = elements.get(entity)!;
    const row = NOTATION_TABLE.rows.find(r => r.profile === item.profile && r.type === item.type);
    const path = "pivot.nodes." + occurrence;
    check(!collapsed && item.profile === rules.profile && /^entity:[a-zA-Z0-9][\w.-]*$/.test(entity), path);
    check(row && "shape" in row, path);
    const { layer, operator } = attributes(item.attributes, path);
    check(layer === undefined || layer === row.layerToken, path + ".layer");
    check(row.role === "notation-junction" ? operator === "and" || operator === "or" : operator === undefined, path + ".operator");
    const base = { entity, layer: row.layerToken, shape: row.shape };
    return [occurrence, operator ? { ...base, variant: operator } : base];
  }));
  check(same(body.nodes, nodes), "shapes.body.nodes");

  const labels: string[] = [];
  const relations = new Map(pivot.relations.map(r => [r.relation, r]));
  const edges = Object.fromEntries(view.edges.map(({ occurrence, relation, ends }) => {
    const item = relations.get(relation)!;
    const path = "pivot.edges." + occurrence;
    const row = NOTATION_TABLE.rows.find(r => r.profile === item.profile && r.type === item.type);
    check(item.profile === rules.profile && /^relation:[a-zA-Z0-9][\w.-]*$/.test(relation), path);
    check(row && "encoding" in row && row.encoding === "arrow", path);
    const attrs = attributes(item.attributes, path);
    const tips = [row.startEnd, row.endEnd].map(slot => resolveSlot(slot, attrs));
    if (item.name || tips.some(t => rules.compensationEnds.includes(t))) labels.push(occurrence);
    function owner(role: string) {
      const end = ends.find(e => e.role === role), model = item!.ends.find(e => e.role === role);
      check(end && model && model.part === undefined && nodes[end.occurrence]?.entity === model.entity, path + "." + role);
      return end.occurrence;
    }
    return [occurrence, { relation, source: owner("source"), target: owner("target") }];
  }));
  check(same(body.edges, edges), "shapes.body.edges");
  for (const { zone, members } of view.zones ?? []) {
    check(members.length && !Object.hasOwn(edges, zone), "pivot.zones." + zone);
  }
  checkGeometry(body, view, labels);
}

export const readVariantShapes: ReadVariantShapes = (shapes, pivot, frame) => {
  if (frame !== rules.frame) return refuse([{
    kind: "refused", code: "codec-frame-unsupported", path: "frame", message: "expected slide-16:9",
  }]);
  if (shapes == null) return refuse([missing("shapes", "expected diagram shapes")]);
  try {
    const value = JSON.parse(canonicalBytes(typeof shapes === "string" ? parse(shapes) : shapes));
    check(isRecord(value), "shapes");
    if (!value.pin || !same(value.pin, shapesPin)) return unsupported("shapes.pin");
    validate(schema, value, "shapes");
    const { pin, contentDigest } = value, body = value.body as ShapesBody;
    check(contentDigest === digestOfPreimage({ pin, body }), "shapes.contentDigest");
    const { placement, themePin } = body;
    if (themePin && !registry.some(r => same(r.pin, themePin))) return unsupported("shapes.body.themePin");
    project(body, pivot);
    return { status: "ok", placement, ...(themePin && { themePin }) };
  } catch (error) {
    const path = error instanceof InvalidShapes ? error.message : "shapes";
    return refuse([invalid(path, "invalid diagram-shapes v1 input")]);
  }
};
