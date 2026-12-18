import {
  BpmnLoweringError,
  escapeXmlAttr,
  escapeXmlText,
  formatXmlScalar,
  getLowerTables,
  lowerFirst,
  resolveChildTag,
  type LowerToSemanticXmlOptions,
  type LowerToSemanticXmlResult,
  type LoweringDiagnostic,
} from "./lower-tables.js";
import { XSI_XML_NAMESPACE } from "./nx.js";
import { getTreeIndex, resolveNodeType } from "./tree-index.js";
import { validateBpmnTree } from "./tree-normal-form.js";
import { isContainmentSlot } from "./tree-types.js";

/** Lowers a valid BPMN semantic tree to deterministic semantic BPMN 2.0 XML (W-1..W-7, L-1..L-7). */
export function lowerToSemanticXml(
  tree: unknown,
  options?: LowerToSemanticXmlOptions,
): LowerToSemanticXmlResult {
  const index = getTreeIndex(options);
  const validation = validateBpmnTree(
    tree,
    options?.previousTree !== undefined ? { index, previousTree: options.previousTree } : { index },
  );
  if (!validation.valid) {
    const first = validation.findings[0]!;
    throw new BpmnLoweringError(first.code, first.message, validation.findings);
  }
  const tables = getLowerTables(options);
  const rootNode = tree as Record<string, unknown>;
  const diagnostics: readonly LoweringDiagnostic[] = options?.collectWarnings
    ? options.collectWarnings(rootNode, index).filter((d) => d.level === "warn")
    : [];

  let usesXsi = false;

  const renderElement = (
    node: Record<string, unknown>,
    tag: string,
    depth: number,
    inline: boolean,
    xsiType?: string,
  ): string => {
    const localType = resolveNodeType(node, index).localType!;
    const info = index.typeMap.get(localType)!;
    const attrs: string[] = [];
    if (xsiType !== undefined) {
      attrs.push(`xsi:type="${escapeXmlAttr(xsiType)}"`);
      usesXsi = true;
    }
    let bodyText: string | undefined;
    for (const slot of info.slots.values()) {
      if (!Object.hasOwn(node, slot.name)) continue;
      const val = node[slot.name];
      if (slot.isAttr) {
        attrs.push(`${slot.name}="${escapeXmlAttr(formatXmlScalar(val as string | boolean | number))}"`);
      } else if (slot.isBody) {
        bodyText = formatXmlScalar(val as string | boolean | number);
      }
    }
    const order = tables.childOrderByType.get(localType);
    if (!order) {
      throw new BpmnLoweringError("MISSING_CHILD_ORDER", `no schema child order for ${localType}`);
    }
    const orderSet = new Set(order);
    for (const slot of info.slots.values()) {
      if (!slot.isAttr && !slot.isBody && Object.hasOwn(node, slot.name) && !orderSet.has(slot.name)) {
        throw new BpmnLoweringError(
          "UNMAPPED_CHILD_SLOT",
          `no schema child position for ${localType}.${slot.name}`,
        );
      }
    }

    const hasText = bodyText !== undefined;
    const childInline = inline || hasText;
    const childPad = childInline ? "" : "  ".repeat(depth + 1);
    const children: string[] = [];
    for (const name of order) {
      if (!Object.hasOwn(node, name)) continue;
      const slot = info.slots.get(name)!;
      const rawVal = node[name];
      const items = slot.isMany ? (rawVal as unknown[]) : [rawVal];
      if (!isContainmentSlot(slot, index.enums)) {
        const cTag = `${index.prefix}:${slot.name}`;
        for (const item of items) {
          const text = escapeXmlText(formatXmlScalar(item as string | boolean | number));
          children.push(`${childPad}<${cTag}>${text}</${cTag}>`);
        }
      } else {
        for (const item of items) {
          const childObj = item as Record<string, unknown>;
          const childLocal = resolveNodeType(childObj, index).localType!;
          const { tag: cTag, xsiType: cXsi } = resolveChildTag(slot, childLocal, tables, index.prefix);
          children.push(renderElement(childObj, cTag, depth + 1, childInline, cXsi));
        }
      }
    }

    if (depth === 0) {
      const nsAttrs = [`xmlns:${index.prefix}="${escapeXmlAttr(tables.nsUri)}"`];
      if (usesXsi) nsAttrs.push(`xmlns:xsi="${XSI_XML_NAMESPACE}"`);
      attrs.unshift(...nsAttrs);
    }
    const pad = inline ? "" : "  ".repeat(depth);
    const attrStr = attrs.length > 0 ? ` ${attrs.join(" ")}` : "";
    if (children.length === 0 && !hasText) return `${pad}<${tag}${attrStr} />`;
    if (hasText) return `${pad}<${tag}${attrStr}>${children.join("")}${escapeXmlText(bodyText!)}</${tag}>`;
    if (inline) return `${pad}<${tag}${attrStr}>${children.join("")}</${tag}>`;
    return `${pad}<${tag}${attrStr}>\n${children.join("\n")}\n${pad}</${tag}>`;
  };

  const rootLocal = resolveNodeType(rootNode, index).localType!;
  const rootTag = `${index.prefix}:${lowerFirst(rootLocal)}`;
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n${renderElement(rootNode, rootTag, 0, false)}\n`;
  return { xml, diagnostics };
}
