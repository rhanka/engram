import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DOMParser, type Element as XmlElement } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";
import {
  flattenTypeSlots,
  loadBpmnDescriptor,
  SCALAR_TYPES,
  type FlattenedSlot,
} from "../src/bpmn-profile/descriptor.js";
import { lowerToSemanticXml } from "../src/bpmn-profile/lower.js";
import { getLowerTables, type BpmnLowerTables } from "../src/bpmn-profile/lower-tables.js";
import { OMG_BPMN_VENDOR_DIR } from "../src/bpmn-profile/pins.js";
import { getTreeIndex } from "../src/bpmn-profile/tree-index.js";
import { validateBpmnTree } from "../src/bpmn-profile/tree-normal-form.js";
import { isContainmentSlot, type BpmnTreeIndex } from "../src/bpmn-profile/tree-types.js";

interface OmgTypePart {
  readonly ctName: string;
  readonly abstract: boolean;
  readonly mixed: boolean;
  readonly attrs: readonly XmlElement[];
  readonly particles: readonly XmlElement[];
}

interface OmgXsdValidator {
  validate(xml: string): readonly string[];
}

function createOmgXsdValidator(): OmgXsdValidator {
  const parser = new DOMParser();
  const elements = new Map<string, XmlElement>();
  const complexTypes = new Map<string, XmlElement>();
  const subGroups = new Map<string, Set<string>>();

  for (const file of ["BPMN20.xsd", "Semantic.xsd"]) {
    const doc = parser.parseFromString(readFileSync(join(OMG_BPMN_VENDOR_DIR, file), "utf8"), "text/xml");
    const children = doc.documentElement?.childNodes ?? [];
    for (let i = 0; i < children.length; i++) {
      const node = children[i];
      if (!node || node.nodeType !== 1) continue;
      const el = node as XmlElement;
      const name = el.getAttribute("name");
      if (!name) continue;
      if (el.tagName === "xsd:element") elements.set(name, el);
      else if (el.tagName === "xsd:complexType") complexTypes.set(name, el);
    }
  }
  for (const [name, el] of elements) {
    let sg = el.getAttribute("substitutionGroup");
    while (sg) {
      const set = subGroups.get(sg) ?? new Set<string>();
      set.add(name);
      subGroups.set(sg, set);
      sg = elements.get(sg)?.getAttribute("substitutionGroup") ?? null;
    }
  }

  const chains = new Map<string, readonly OmgTypePart[] | null>();
  const getChain = (ctName: string): readonly OmgTypePart[] | null => {
    if (chains.has(ctName)) return chains.get(ctName)!;
    const ct = complexTypes.get(ctName);
    if (!ct) { chains.set(ctName, null); return null; }
    let base: string | null = null;
    let holder: XmlElement = ct;
    for (let i = 0; i < ct.childNodes.length; i++) {
      const c = ct.childNodes[i];
      if (c && c.nodeType === 1 && (c as XmlElement).tagName === "xsd:complexContent") {
        for (let j = 0; j < c.childNodes.length; j++) {
          const ext = c.childNodes[j];
          if (ext && ext.nodeType === 1 && (ext as XmlElement).tagName === "xsd:extension") {
            base = (ext as XmlElement).getAttribute("base");
            holder = ext as XmlElement;
          }
        }
      }
    }
    const baseChain = base ? getChain(base) : [];
    if (!baseChain) { chains.set(ctName, null); return null; }
    const attrs: XmlElement[] = [];
    const particles: XmlElement[] = [];
    for (let i = 0; i < holder.childNodes.length; i++) {
      const c = holder.childNodes[i];
      if (!c || c.nodeType !== 1) continue;
      const cel = c as XmlElement;
      if (cel.tagName === "xsd:attribute") attrs.push(cel);
      else if (cel.tagName === "xsd:sequence" || cel.tagName === "xsd:choice") particles.push(cel);
    }
    const res = [...baseChain, {
      ctName,
      abstract: ct.getAttribute("abstract") === "true",
      mixed: ct.getAttribute("mixed") === "true",
      attrs,
      particles,
    }];
    chains.set(ctName, res);
    return res;
  };

  const matchParticle = (
    node: XmlElement,
    children: readonly XmlElement[],
    idx: number,
    localTypes: Map<XmlElement, string>,
  ): number[] => {
    const min = Number(node.getAttribute("minOccurs") || "1");
    const maxAttr = node.getAttribute("maxOccurs") || "1";
    const max = maxAttr === "unbounded" ? Infinity : Number(maxAttr);
    if (node.tagName === "xsd:element") {
      const ref = node.getAttribute("ref");
      const localName = node.getAttribute("name");
      const localType = node.getAttribute("type");
      let count = 0;
      const matches = (el: XmlElement) => ref
        ? (el.localName === ref || (subGroups.get(ref)?.has(el.localName ?? "") ?? false))
        : el.localName === localName;
      while (count < max && idx < children.length && matches(children[idx]!)) {
        if (localType) localTypes.set(children[idx]!, localType);
        idx++;
        count++;
      }
      return count >= min ? [idx] : [];
    }
    const kids: XmlElement[] = [];
    for (let i = 0; i < node.childNodes.length; i++) {
      const c = node.childNodes[i];
      if (!c || c.nodeType !== 1) continue;
      const cel = c as XmlElement;
      if (cel.tagName === "xsd:element" || cel.tagName === "xsd:sequence" || cel.tagName === "xsd:choice") {
        kids.push(cel);
      }
    }
    let positions = [idx];
    const all = min === 0 ? [idx] : [];
    for (let rep = 1; rep <= Math.min(max, children.length - idx + 1); rep++) {
      let nextPos: number[];
      if (node.tagName === "xsd:sequence") {
        let cur = positions;
        for (const k of kids) {
          const step: number[] = [];
          for (const p of cur) step.push(...matchParticle(k, children, p, localTypes));
          cur = [...new Set(step)];
          if (cur.length === 0) break;
        }
        nextPos = cur;
      } else {
        const step: number[] = [];
        for (const p of positions) {
          for (const k of kids) step.push(...matchParticle(k, children, p, localTypes));
        }
        nextPos = [...new Set(step)];
      }
      positions = nextPos;
      if (positions.length === 0) break;
      if (rep >= min) all.push(...positions);
      if (max === 1) break;
    }
    return [...new Set(all)];
  };

  return {
    validate(xml: string): readonly string[] {
      const doc = parser.parseFromString(xml, "text/xml");
      const errors: string[] = [];
      const checkEl = (el: XmlElement, declaredType: string): void => {
        const xsiType = el.getAttribute("xsi:type");
        const effType = xsiType ? xsiType.replace(/^bpmn:/, "") : declaredType;
        const chain = getChain(effType);
        if (!chain) { errors.push(`${el.tagName}: unknown complexType ${effType}`); return; }
        if (xsiType && !chain.some((p) => p.ctName === declaredType)) {
          errors.push(`${el.tagName}: ${effType} does not derive from ${declaredType}`);
        }
        if (chain.at(-1)?.abstract) { errors.push(`${el.tagName}: abstract type ${effType}`); return; }
        const allowedAttrs = new Map<string, XmlElement>();
        for (const part of chain) {
          for (const a of part.attrs) allowedAttrs.set(a.getAttribute("name")!, a);
        }
        for (let i = 0; i < el.attributes.length; i++) {
          const attr = el.attributes[i]!;
          if (attr.name.startsWith("xmlns:") || attr.name === "xsi:type") continue;
          if (!allowedAttrs.has(attr.name)) errors.push(`${el.tagName}: disallowed attr ${attr.name}`);
        }
        for (const [aName, attrEl] of allowedAttrs) {
          if (attrEl.getAttribute("use") === "required" && !el.hasAttribute(aName)) {
            errors.push(`${el.tagName}: missing required attr ${aName}`);
          }
        }
        const childEls: XmlElement[] = [];
        for (let i = 0; i < el.childNodes.length; i++) {
          const c = el.childNodes[i];
          if (!c) continue;
          if (c.nodeType === 1) childEls.push(c as XmlElement);
          else if (c.nodeType === 3 && (c.nodeValue ?? "").trim() !== "" && !chain.some((p) => p.mixed)) {
            errors.push(`${el.tagName}: unexpected text on ${effType}`);
          }
        }
        const localTypes = new Map<XmlElement, string>();
        let positions = [0];
        for (const part of chain) {
          for (const particle of part.particles) {
            const next: number[] = [];
            for (const p of positions) next.push(...matchParticle(particle, childEls, p, localTypes));
            positions = [...new Set(next)];
            if (positions.length === 0) break;
          }
          if (positions.length === 0) break;
        }
        if (!positions.includes(childEls.length)) {
          errors.push(
            `${el.tagName} (${effType}): invalid child sequence [${childEls.map((c) => c.localName).join(", ")}]`,
          );
        }
        for (const child of childEls) {
          const cType = localTypes.get(child) ?? elements.get(child.localName ?? "")?.getAttribute("type");
          if (!cType) { errors.push(`${child.tagName}: no XSD type`); continue; }
          if (cType.startsWith("xsd:") || cType === "tQName") continue;
          checkEl(child, cType);
        }
      };
      const root = doc.documentElement;
      const rootType = root ? elements.get(root.localName ?? "")?.getAttribute("type") : null;
      if (!root || !rootType) return ["missing root definitions element"];
      checkEl(root, rootType);
      return errors;
    },
  };
}

function buildX9Trees(index: BpmnTreeIndex): {
  readonly trees: ReadonlyMap<string, Record<string, unknown>>;
  readonly totalNonIdSlotsSet: number;
} {
  const usable = [...index.typeMap.keys()];
  const pathFromDefs = new Map<string, readonly { owner: string; slot: FlattenedSlot; child: string }[]>([
    ["Definitions", []],
  ]);
  const queue = ["Definitions"];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    const info = index.typeMap.get(cur)!;
    for (const s of info.slots.values()) {
      if (!isContainmentSlot(s, index.enums)) continue;
      for (const u of usable) {
        if ((s.type === "Element" || index.isSubtype(u, s.type)) && !pathFromDefs.has(u)) {
          pathFromDefs.set(u, [...pathFromDefs.get(cur)!, { owner: cur, slot: s, child: u }]);
          queue.push(u);
        }
      }
    }
  }

  const trees = new Map<string, Record<string, unknown>>();
  let totalNonIdSlotsSet = 0;

  for (const targetType of usable) {
    let seq = 1;
    const freshId = (p: string) => `${p}_${seq++}`;
    const pool = new Map<string, string>();

    const pickTarget = (refType: string): string => {
      if (refType === "Element" || refType === "BaseElement") return pool.get("Task")!;
      if (pool.has(refType)) return pool.get(refType)!;
      const cand = usable.find((u) => index.isSubtype(u, refType) && index.typeMap.get(u)!.idSlot !== undefined)!;
      return pool.get(cand)!;
    };

    const makeMin = (tName: string): Record<string, unknown> => {
      const info = index.typeMap.get(tName)!;
      const node: Record<string, unknown> = { $type: `${index.prefix}:${tName}` };
      if (info.idSlot) node[info.idSlot.name] = freshId(tName);
      for (const d of info.defaults) node[d.name] = d.default;
      for (const { slot, minOccurs } of info.required) {
        if (Object.hasOwn(node, slot.name)) continue;
        node[slot.name] = makeVal(slot, minOccurs);
      }
      return node;
    };

    const makeVal = (slot: FlattenedSlot, count = 1): unknown => {
      if (slot.isReference) {
        const id = pickTarget(slot.type);
        return slot.isMany ? Array.from({ length: count }, () => id) : id;
      }
      if (slot.type === "String") return slot.isMany ? Array.from({ length: count }, () => "val") : "val";
      if (slot.type === "Boolean") return slot.isMany ? Array.from({ length: count }, () => true) : true;
      if (slot.type === "Integer") return slot.isMany ? Array.from({ length: count }, () => 1) : 1;
      if (!SCALAR_TYPES.has(slot.type) && index.enums.has(slot.type)) {
        const lit = [...index.enums.get(slot.type)!][0]!;
        return slot.isMany ? Array.from({ length: count }, () => lit) : lit;
      }
      const childType = slot.type === "Element"
        ? "Documentation"
        : usable.find((u) => index.isSubtype(u, slot.type))!;
      return slot.isMany ? Array.from({ length: count }, () => makeMin(childType)) : makeMin(childType);
    };

    const reg = (t: string, n: Record<string, unknown>) => {
      if (typeof n["id"] === "string" && !pool.has(t)) pool.set(t, n["id"]);
      return n;
    };

    const msg = reg("Message", makeMin("Message"));
    const sig = reg("Signal", makeMin("Signal"));
    const err = reg("Error", makeMin("Error"));
    const esc = reg("Escalation", makeMin("Escalation"));
    const itemDef = reg("ItemDefinition", makeMin("ItemDefinition"));
    const ep = reg("EndPoint", makeMin("EndPoint"));
    const ds = reg("DataStore", makeMin("DataStore"));
    const resParam = reg("ResourceParameter", {
      $type: "bpmn:ResourceParameter", id: freshId("RP"), isRequired: false,
    });
    const resource = reg("Resource", {
      $type: "bpmn:Resource", id: freshId("Res"), name: "R", resourceParameters: [resParam],
    });
    const catVal = reg("CategoryValue", { $type: "bpmn:CategoryValue", id: freshId("CV"), value: "CV" });
    const cat = reg("Category", { $type: "bpmn:Category", id: freshId("Cat"), categoryValue: [catVal] });
    const corrKey = reg("CorrelationKey", { $type: "bpmn:CorrelationKey", id: freshId("CK") });
    const part = reg("Participant", { $type: "bpmn:Participant", id: freshId("Part") });
    const task = reg("Task", {
      $type: "bpmn:Task", id: freshId("Task"), isForCompensation: false, startQuantity: 1, completionQuantity: 1,
    });
    const linkEv = reg("LinkEventDefinition", {
      $type: "bpmn:LinkEventDefinition", id: freshId("LED"), name: "L",
    });
    const startEv = reg("StartEvent", {
      $type: "bpmn:StartEvent", id: freshId("SE"), isInterrupting: true, parallelMultiple: false,
      eventDefinitions: [linkEv],
    });
    const sf = reg("SequenceFlow", {
      $type: "bpmn:SequenceFlow", id: freshId("SF"), sourceRef: startEv["id"], targetRef: task["id"],
    });
    startEv["outgoing"] = [sf["id"]];
    task["incoming"] = [sf["id"]];
    const dObj = reg("DataObject", { $type: "bpmn:DataObject", id: freshId("DO"), isCollection: false });
    const di = reg("DataInput", { $type: "bpmn:DataInput", id: freshId("DI"), isCollection: false });
    const dout = reg("DataOutput", { $type: "bpmn:DataOutput", id: freshId("DOu"), isCollection: false });
    const inSet = reg("InputSet", { $type: "bpmn:InputSet", id: freshId("IS"), dataInputRefs: [di["id"]] });
    const outSetEl = reg("OutputSet", { $type: "bpmn:OutputSet", id: freshId("OS"), dataOutputRefs: [dout["id"]] });
    task["ioSpecification"] = reg("InputOutputSpecification", {
      $type: "bpmn:InputOutputSpecification", id: freshId("IO"),
      dataInputs: [di], dataOutputs: [dout], inputSets: [inSet], outputSets: [outSetEl],
    });
    const proc = reg("Process", {
      $type: "bpmn:Process", id: freshId("Proc"), isExecutable: false, isClosed: false, processType: "None",
      flowElements: [startEv, task, sf, dObj],
    });
    const op = reg("Operation", {
      $type: "bpmn:Operation", id: freshId("Op"), name: "op", inMessageRef: msg["id"],
    });
    const iface = reg("Interface", {
      $type: "bpmn:Interface", id: freshId("If"), name: "if", operations: [op],
    });
    const corrProp = reg("CorrelationProperty", {
      $type: "bpmn:CorrelationProperty", id: freshId("CP"),
      correlationPropertyRetrievalExpression: [{
        $type: "bpmn:CorrelationPropertyRetrievalExpression",
        id: freshId("CPRE"),
        messageRef: msg["id"],
        messagePath: { $type: "bpmn:FormalExpression", id: freshId("FE"), body: "x" },
      }],
    });
    const conv = reg("Conversation", { $type: "bpmn:Conversation", id: freshId("Conv") });
    const mf = reg("MessageFlow", {
      $type: "bpmn:MessageFlow", id: freshId("MF"), sourceRef: part["id"], targetRef: task["id"],
    });
    const collab = reg("Collaboration", {
      $type: "bpmn:Collaboration", id: freshId("Col"), isClosed: false,
      participants: [part], messageFlows: [mf], conversations: [conv], correlationKeys: [corrKey],
    });
    const defs: Record<string, unknown> = {
      $type: "bpmn:Definitions",
      id: freshId("Definitions"),
      targetNamespace: "https://example.org/x9",
      expressionLanguage: "http://www.w3.org/1999/XPath",
      typeLanguage: "http://www.w3.org/2001/XMLSchema",
      rootElements: [collab, proc, msg, sig, err, esc, itemDef, ep, ds, resource, cat, iface, corrProp],
    };
    for (const u of usable) {
      if (!pool.has(u)) {
        const found = usable.find((x) => index.isSubtype(x, u) && pool.has(x));
        if (found) pool.set(u, pool.get(found)!);
      }
    }
    reg("Activity", task);
    reg("FlowNode", task);
    reg("BaseElement", task);
    reg("EventDefinition", linkEv);
    reg("InteractionNode", part);
    reg("ItemAwareElement", dObj);
    reg("ConversationNode", conv);

    const targetInfo = index.typeMap.get(targetType)!;
    const targetNode: Record<string, unknown> = targetType === "Definitions"
      ? defs
      : {
        $type: `bpmn:${targetType}`,
        ...(targetInfo.idSlot ? { [targetInfo.idSlot.name]: freshId(`Target_${targetType}`) } : {}),
      };

    const dropChoice = new Set<string>();
    for (const grp of targetInfo.groups) {
      for (const branch of grp.branches.slice(1)) {
        for (const slotName of branch) dropChoice.add(slotName);
      }
    }

    if (targetType !== "Definitions") {
      const chain = pathFromDefs.get(targetType)!;
      let parent = defs;
      for (let i = 0; i < chain.length - 1; i++) {
        const step = chain[i]!;
        if (!Object.hasOwn(parent, step.slot.name)) {
          const nextNode = makeMin(step.child);
          parent[step.slot.name] = step.slot.isMany ? [nextNode] : nextNode;
          parent = nextNode;
        } else {
          const curVal = parent[step.slot.name];
          const list = step.slot.isMany ? (curVal as Record<string, unknown>[]) : [curVal as Record<string, unknown>];
          const found = list.find((x) => x["$type"] === `bpmn:${step.child}`);
          if (found) {
            parent = found;
          } else {
            const nextNode = makeMin(step.child);
            if (step.slot.isMany) (curVal as Record<string, unknown>[]).push(nextNode);
            else parent[step.slot.name] = nextNode;
            parent = nextNode;
          }
        }
      }
      const last = chain.at(-1)!;
      if (last.slot.name === "resourceParameterBindings" && !Object.hasOwn(parent, "resourceRef")) {
        parent["resourceRef"] = resource["id"];
      }
      if (last.slot.isMany) {
        if (!Array.isArray(parent[last.slot.name])) parent[last.slot.name] = [];
        (parent[last.slot.name] as unknown[]).push(targetNode);
      } else {
        parent[last.slot.name] = targetNode;
      }
      if (index.isSubtype(targetType, "FlowNode") && last.slot.name === "flowElements") {
        const loopSf = {
          $type: "bpmn:SequenceFlow", id: freshId("SF_Loop"), sourceRef: targetNode["id"], targetRef: targetNode["id"],
        };
        (parent["flowElements"] as unknown[]).push(loopSf);
        targetNode["incoming"] = [loopSf["id"]];
        targetNode["outgoing"] = [loopSf["id"]];
      }
    }

    for (const s of targetInfo.slots.values()) {
      if (dropChoice.has(s.name)) continue;
      if (!s.isId) totalNonIdSlotsSet++;
      if (Object.hasOwn(targetNode, s.name) || s.name === "incoming" || s.name === "outgoing") continue;
      targetNode[s.name] = makeVal(s, 1);
    }

    const rank = (el: unknown) => {
      const lt = ((el as Record<string, unknown>)["$type"] as string).slice(5);
      return index.isSubtype(lt, "Collaboration") ? 0 : index.isSubtype(lt, "Process") ? 1 : 2;
    };
    (defs["rootElements"] as unknown[]).sort((a, b) => rank(a) - rank(b));

    const syncN3 = (node: Record<string, unknown>): void => {
      const lt = (node["$type"] as string).slice(5);
      const info = index.typeMap.get(lt);
      if (!info) return;
      if (Array.isArray(node["flowElements"])) {
        const expIn = new Map<string, string[]>();
        const expOut = new Map<string, string[]>();
        for (const el of node["flowElements"] as Record<string, unknown>[]) {
          const elt = (el["$type"] as string).slice(5);
          if (index.isSubtype(elt, "SequenceFlow")) {
            const id = el["id"] as string;
            const src = el["sourceRef"] as string;
            const tgt = el["targetRef"] as string;
            expOut.set(src, [...(expOut.get(src) ?? []), id]);
            expIn.set(tgt, [...(expIn.get(tgt) ?? []), id]);
          }
        }
        for (const el of node["flowElements"] as Record<string, unknown>[]) {
          const elt = (el["$type"] as string).slice(5);
          if (index.isSubtype(elt, "FlowNode")) {
            const id = el["id"] as string;
            const inc = expIn.get(id) ?? [];
            const out = expOut.get(id) ?? [];
            if (inc.length > 0) el["incoming"] = inc; else delete el["incoming"];
            if (out.length > 0) el["outgoing"] = out; else delete el["outgoing"];
          }
        }
      }
      for (const [sName, slot] of info.slots) {
        if (!isContainmentSlot(slot, index.enums) || !Object.hasOwn(node, sName)) continue;
        const val = node[sName];
        const items = slot.isMany ? (val as Record<string, unknown>[]) : [val as Record<string, unknown>];
        for (const child of items) syncN3(child);
      }
    };
    syncN3(defs);
    trees.set(targetType, defs);
  }
  return { trees, totalNonIdSlotsSet };
}

describe("bpmn@2 X-9 108 full-slot instances and descriptor-order control (L2b)", () => {
  it("validates, lowers, and OMG-XSD-verifies all 108 usable types holding 734 slots", () => {
    const index = getTreeIndex();
    const xsd = createOmgXsdValidator();
    const { trees, totalNonIdSlotsSet } = buildX9Trees(index);
    expect(trees.size).toBe(108);
    expect(totalNonIdSlotsSet).toBe(734);

    for (const [typeName, tree] of trees) {
      expect(validateBpmnTree(tree), `${typeName} validateBpmnTree`).toStrictEqual({ valid: true, findings: [] });
      const res1 = lowerToSemanticXml(tree);
      const res2 = lowerToSemanticXml(tree);
      expect(res1.diagnostics, typeName).toStrictEqual([]);
      expect(res1.xml, `${typeName} deterministic`).toBe(res2.xml);
      expect(xsd.validate(res1.xml), `${typeName} XSD`).toStrictEqual([]);
    }
  });

  it("reproduces the exact 10 XSD child-order failures under G-10 descriptor order", () => {
    const index = getTreeIndex();
    const desc = loadBpmnDescriptor();
    const xsd = createOmgXsdValidator();
    const { trees } = buildX9Trees(index);

    const g10Order = new Map<string, readonly string[]>();
    for (const typeName of index.typeMap.keys()) {
      const info = index.typeMap.get(typeName)!;
      const g10 = flattenTypeSlots(desc, typeName)
        .filter((s) => info.slots.has(s.name) && !s.isAttr && !s.isBody)
        .map((s) => s.name);
      g10Order.set(typeName, Object.freeze(g10));
    }
    const baseTables = getLowerTables();
    const descriptorTables: BpmnLowerTables = Object.freeze({
      ...baseTables,
      childOrderByType: g10Order,
    });

    const failedTypes: string[] = [];
    for (const [typeName, tree] of trees) {
      const ctrl = lowerToSemanticXml(tree, { lowerTables: descriptorTables });
      if (xsd.validate(ctrl.xml).length > 0) failedTypes.push(typeName);
    }
    expect(failedTypes).toStrictEqual([
      "GlobalTask",
      "Process",
      "GlobalManualTask",
      "GlobalUserTask",
      "LinkEventDefinition",
      "OutputSet",
      "DataStoreReference",
      "DataObjectReference",
      "GlobalScriptTask",
      "GlobalBusinessRuleTask",
    ]);
    expect(getLowerTables().childOrderByType).toBe(baseTables.childOrderByType);
  });
});
