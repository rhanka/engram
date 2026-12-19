import { getTreeIndex, resolveNodeType } from "./tree-index.js";
import {
  checkFlowEnds,
  checkIdStability,
  checkRootOrder,
  computeFlowMaps,
  type FlowMaps,
} from "./tree-normal-order.js";
import {
  MAX_CONTAINMENT_DEPTH,
  MAX_DOCUMENT_NODES,
  isContainmentSlot,
  isPlainObject,
  type BpmnTreeRuleCode,
  type TreeFinding,
  type TreeTypeInfo,
  type TreeValidationOptions,
  type TreeValidationResult,
} from "./tree-types.js";
import { validateTreeStructure } from "./tree-validate.js";

export interface NormalFormValidationOptions extends TreeValidationOptions {
  readonly previousTree?: unknown;
}

/** Validates a BPMN semantic tree against normal form rules N-1 to N-7 (§4.4). */
export function validateTreeNormalForm(
  tree: unknown,
  options?: NormalFormValidationOptions,
): TreeValidationResult {
  const index = getTreeIndex(options);
  const findings: TreeFinding[] = [];
  const emit = (code: BpmnTreeRuleCode, path: string, message: string): void => {
    findings.push({ code, level: "error", path, message });
  };
  const ancestors = new Set<object>();
  let nodeCount = 0;

  const checkNodeRules = (node: Record<string, unknown>, info: TreeTypeInfo, path: string, maps?: FlowMaps): void => {
    for (const d of info.defaults) {
      if (!Object.hasOwn(node, d.name) || node[d.name] === undefined) {
        emit("N-1", `${path}.${d.name}`, `default not explicit on ${d.declaringType}.${d.name}`);
      }
    }
    // Semantic.xsd declares tDocumentation@id optional; a Documentation alone may omit it (M-A4 keys it by parent and position).
    if (info.idSlot) {
      if ((!Object.hasOwn(node, info.idSlot.name) || node[info.idSlot.name] === undefined) && info.name !== "Documentation") {
        emit("N-2", `${path}.${info.idSlot.name}`, "id-bearing element requires an id");
      }
    } else if (Object.hasOwn(node, "id")) {
      emit("N-2", `${path}.id`, "value without identity must not carry id");
    }
    if (index.isSubtype(info.name, "FlowNode")) checkFlowEnds(node, path, emit, maps);
    for (const [name, slot] of info.slots) {
      if (!Object.hasOwn(node, name)) continue;
      const val = node[name];
      if (slot.isMany && Array.isArray(val) && val.length === 0) {
        emit("N-1", `${path}.${name}`, "empty array must be omitted");
      }
      if (slot.type !== "String") continue;
      for (const item of slot.isMany && Array.isArray(val) ? val : [val]) {
        if (typeof item !== "string") continue;
        if (item.length === 0) emit("N-7", `${path}.${name}`, "empty string is not allowed");
        else if (!slot.isAttr && item.trim().length === 0) emit("N-7", `${path}.${name}`, "blank element text");
      }
    }
  };

  const visit = (node: unknown, path: string, depth: number, maps?: FlowMaps): void => {
    if (!isPlainObject(node) || depth > MAX_CONTAINMENT_DEPTH || ancestors.has(node)) return;
    if (++nodeCount > MAX_DOCUMENT_NODES) return;
    ancestors.add(node);
    if (Object.hasOwn(node, "$attrs")) emit("N-4", `${path}.$attrs`, "$attrs is not allowed in normal form");
    if (Object.hasOwn(node, "$body") || Object.hasOwn(node, "$children")) emit("N-4", path, "generic element");
    for (const k of Object.keys(node)) {
      if (k === "xmlns" || k.startsWith("xmlns:") || k === "xsi:type") emit("N-4", `${path}.${k}`, `XML ${k}`);
    }
    if (typeof node["$type"] === "string" && !node["$type"].startsWith(`${index.prefix}:`)) {
      emit("N-4", `${path}.$type`, `generic type ${node["$type"]}`);
    }
    const res = resolveNodeType(node, index);
    if (res.kind === "valid" && res.info) {
      checkNodeRules(node, res.info, path, maps);
      const ownMaps = res.info.slots.has("flowElements") ? computeFlowMaps(node, index) : undefined;
      for (const [name, slot] of res.info.slots) {
        if (!isContainmentSlot(slot, index.enums) || !Object.hasOwn(node, name)) continue;
        const val = node[name];
        const childMaps = name === "flowElements" ? ownMaps : undefined;
        if (slot.isMany && Array.isArray(val)) {
          for (let i = 0; i < val.length; i++) visit(val[i], `${path}.${name}[${i}]`, depth + 1, childMaps);
        } else if (!slot.isMany) {
          visit(val, `${path}.${name}`, depth + 1, undefined);
        }
      }
    }
    ancestors.delete(node);
  };

  visit(tree, "$", 0, undefined);
  checkRootOrder(tree, index, emit);
  if (options?.previousTree !== undefined) checkIdStability(tree, options.previousTree, index, emit);
  return { valid: findings.length === 0, findings };
}

/** Validates a BPMN semantic tree against both S-1..S-11 and N-1..N-7 rules. */
export function validateBpmnTree(tree: unknown, options?: NormalFormValidationOptions): TreeValidationResult {
  const index = getTreeIndex(options);
  const shared: NormalFormValidationOptions = options?.previousTree !== undefined
    ? { index, previousTree: options.previousTree }
    : { index };
  const structural = validateTreeStructure(tree, shared);
  const normalForm = validateTreeNormalForm(tree, shared);
  const findings = [...structural.findings, ...normalForm.findings];
  return { valid: findings.length === 0, findings };
}
