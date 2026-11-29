import { describe, expect, it } from "vitest";
import { getTreeIndex } from "../src/bpmn-profile/tree-index.js";
import {
  BpmnLoweringError,
  createLowerTables,
  escapeXmlAttr,
  escapeXmlText,
  formatXmlScalar,
  getLowerTables,
  lowerFirst,
  resolveChildTag,
  type LowerTablesInputs,
} from "../src/bpmn-profile/lower-tables.js";

describe("bpmn@2 lowering tables, escaping, and tag resolution (L2b-1)", () => {
  it("builds immutable cached tables and honours custom inputs without mutating them", () => {
    const tables = getLowerTables();
    expect(getLowerTables()).toBe(tables);
    expect(tables.nsUri).toBe("http://www.omg.org/spec/BPMN/20100524/MODEL");
    expect(tables.typePrefix).toBe("t");
    expect(tables.childOrderByType.size).toBe(108);
    expect([...tables.localSchemaSlots]).toStrictEqual([
      "CorrelationPropertyRetrievalExpression.messagePath",
      "CorrelationPropertyBinding.dataPath",
      "ComplexBehaviorDefinition.condition",
      "ComplexBehaviorDefinition.event",
    ]);
    expect(Object.isFrozen(tables)).toBe(true);
    for (const [typeName, order] of tables.childOrderByType) {
      expect(Object.isFrozen(order), typeName).toBe(true);
    }

    const mutableOrder = ["first", "second"];
    const customInputs: LowerTablesInputs = {
      descriptor: {
        name: "Custom",
        uri: "urn:custom",
        prefix: "acme",
        xml: { tagAlias: "lowerCase", typePrefix: "x" },
        enumerations: [],
        types: [],
      },
      childOrder: { byType: { Definitions: mutableOrder } },
      slotNamed: { slotNamed: [{ slotId: "Definitions.item", rule: "local-schema-element" }] },
    };
    const custom = createLowerTables(customInputs);
    expect(custom.nsUri).toBe("urn:custom");
    expect(custom.typePrefix).toBe("x");
    expect(Object.isFrozen(custom.childOrderByType.get("Definitions"))).toBe(true);
    expect(Object.isFrozen(mutableOrder)).toBe(false);
    expect([...custom.localSchemaSlots]).toStrictEqual(["Definitions.item"]);
    expect(getLowerTables({ lowerTables: custom })).toBe(custom);
    expect(getLowerTables({ lowerInputs: customInputs }).nsUri).toBe("urn:custom");
    expect(getLowerTables({
      inputs: {
        descriptor: customInputs.descriptor!,
        tiers: { core: [], extended: [], out: [] },
        excluded: { global: [], perType: [] },
        requiredSlots: { requiredSlots: [], exclusiveGroups: [] },
      },
    }).nsUri).toBe("urn:custom");

    const err = new BpmnLoweringError("S-1", "bad tree");
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("BpmnLoweringError");
    expect(err.code).toBe("S-1");
    expect(err.message).toBe("S-1: bad tree");
    expect(err.findings).toStrictEqual([]);
  });

  it("escapes W-7 XML text and attribute values and formats scalars deterministically", () => {
    expect(escapeXmlText("a & b < c > d \"q\"\t\n\r")).toBe("a &amp; b &lt; c &gt; d \"q\"\t\n&#xD;");
    expect(escapeXmlAttr("a & b < c > d \"q\"\t\n\r")).toBe("a &amp; b &lt; c &gt; d &quot;q&quot;&#x9;&#xA;&#xD;");
    expect(formatXmlScalar(false)).toBe("false");
    expect(formatXmlScalar(true)).toBe("true");
    expect(formatXmlScalar(0)).toBe("0");
    expect(formatXmlScalar(-0)).toBe("0");
    expect(formatXmlScalar(42)).toBe("42");
    expect(formatXmlScalar(-7)).toBe("-7");
    expect(formatXmlScalar("")).toBe("");
    expect(formatXmlScalar("ok")).toBe("ok");
    expect(lowerFirst("UserTask")).toBe("userTask");
  });

  it("resolves W-2 slot-named vs type-named tags and W-5 xsi:type", () => {
    const index = getTreeIndex();
    const tables = getLowerTables();

    const ioSpecSlot = index.typeMap.get("Task")!.slots.get("ioSpecification")!;
    expect(resolveChildTag(ioSpecSlot, "InputOutputSpecification", tables, "bpmn")).toStrictEqual({
      tag: "bpmn:ioSpecification",
    });

    const condSlot = index.typeMap.get("SequenceFlow")!.slots.get("conditionExpression")!;
    expect(resolveChildTag(condSlot, "Expression", tables, "bpmn")).toStrictEqual({
      tag: "bpmn:conditionExpression",
    });
    expect(resolveChildTag(condSlot, "FormalExpression", tables, "bpmn")).toStrictEqual({
      tag: "bpmn:conditionExpression",
      xsiType: "bpmn:tFormalExpression",
    });

    const msgPathSlot = index.typeMap.get("CorrelationPropertyRetrievalExpression")!.slots.get("messagePath")!;
    expect(resolveChildTag(msgPathSlot, "FormalExpression", tables, "bpmn")).toStrictEqual({
      tag: "bpmn:messagePath",
    });
    const dataPathSlot = index.typeMap.get("CorrelationPropertyBinding")!.slots.get("dataPath")!;
    expect(resolveChildTag(dataPathSlot, "FormalExpression", tables, "bpmn")).toStrictEqual({
      tag: "bpmn:dataPath",
    });
    const cbdCondSlot = index.typeMap.get("ComplexBehaviorDefinition")!.slots.get("condition")!;
    expect(resolveChildTag(cbdCondSlot, "FormalExpression", tables, "bpmn")).toStrictEqual({
      tag: "bpmn:condition",
    });
    const cbdEventSlot = index.typeMap.get("ComplexBehaviorDefinition")!.slots.get("event")!;
    expect(resolveChildTag(cbdEventSlot, "ImplicitThrowEvent", tables, "bpmn")).toStrictEqual({
      tag: "bpmn:event",
    });

    const flowElSlot = index.typeMap.get("Process")!.slots.get("flowElements")!;
    expect(resolveChildTag(flowElSlot, "UserTask", tables, "bpmn")).toStrictEqual({
      tag: "bpmn:userTask",
    });

    const emptyLocal = createLowerTables({
      slotNamed: { slotNamed: [] },
    });
    expect(resolveChildTag(ioSpecSlot, "InputOutputSpecification", emptyLocal, "bpmn")).toStrictEqual({
      tag: "bpmn:ioSpecification",
    });
    expect(resolveChildTag(condSlot, "FormalExpression", emptyLocal, "bpmn")).toStrictEqual({
      tag: "bpmn:conditionExpression",
      xsiType: "bpmn:tFormalExpression",
    });
    expect(resolveChildTag(cbdEventSlot, "ImplicitThrowEvent", emptyLocal, "bpmn")).toStrictEqual({
      tag: "bpmn:implicitThrowEvent",
    });
  });
});
