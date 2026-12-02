import { describe, expect, it, vi } from "vitest";
import {
  BPMN_DI_ROOT_XMLNS,
  BPMN_ROOT_XMLNS,
  BPMN_XML_NAMESPACE,
  XSI_XML_NAMESPACE,
  normalizeXmlTree,
} from "../src/bpmn-profile/nx.js";

describe("bpmn@2 NX-1..NX-4 XML normal-form helpers (L2c)", () => {
  it("exports pinned root namespace maps and strips NX-1 root declarations + NX-3 empty $attrs", () => {
    expect(BPMN_XML_NAMESPACE).toBe("http://www.omg.org/spec/BPMN/20100524/MODEL");
    expect(XSI_XML_NAMESPACE).toBe("http://www.w3.org/2001/XMLSchema-instance");
    expect(BPMN_ROOT_XMLNS).toStrictEqual({
      "xmlns:bpmn": "http://www.omg.org/spec/BPMN/20100524/MODEL",
      "xmlns:xsi": "http://www.w3.org/2001/XMLSchema-instance",
    });
    expect(BPMN_DI_ROOT_XMLNS).toStrictEqual({
      "xmlns:bpmndi": "http://www.omg.org/spec/BPMN/20100524/DI",
      "xmlns:dc": "http://www.omg.org/spec/DD/20100524/DC",
      "xmlns:di": "http://www.omg.org/spec/DD/20100524/DI",
    });

    const input = {
      $type: "bpmn:Definitions",
      id: "Defs_1",
      $attrs: {
        "xmlns:bpmn": BPMN_XML_NAMESPACE,
        "xmlns:xsi": XSI_XML_NAMESPACE,
      },
      rootElements: [
        {
          $type: "bpmn:Process",
          id: "Proc_1",
          isExecutable: false,
        },
      ],
    };
    const snap = structuredClone(input);
    expect(normalizeXmlTree(input)).toStrictEqual({
      $type: "bpmn:Definitions",
      id: "Defs_1",
      rootElements: [
        {
          $type: "bpmn:Process",
          id: "Proc_1",
          isExecutable: false,
        },
      ],
    });
    expect(input).toStrictEqual(snap);
  });

  it("strips matching NX-2 xsi:type on root and nested elements while keeping mismatches and NX-4 attrs", () => {
    const input = {
      $type: "bpmn:Definitions",
      id: "Defs_1",
      $attrs: {
        "xmlns:bpmn": BPMN_XML_NAMESPACE,
        "xsi:type": "bpmn:tDefinitions",
        "xmlns:acme": "urn:example:acme",
      },
      rootElements: [
        {
          $type: "bpmn:Process",
          id: "Proc_1",
          $attrs: {
            "xmlns:bpmn": BPMN_XML_NAMESPACE,
            "xmlns:xsi": XSI_XML_NAMESPACE,
          },
          flowElements: [
            {
              $type: "bpmn:UserTask",
              id: "UT_1",
              $attrs: {
                "xsi:type": "bpmn:tTask",
                "data-origin": "x",
              },
            },
            {
              $type: "bpmn:SequenceFlow",
              id: "SF_1",
              conditionExpression: {
                $type: "bpmn:FormalExpression",
                id: "FE_1",
                $attrs: { "xsi:type": "bpmn:tFormalExpression" },
                body: "x > 1",
              },
            },
            {
              $type: "bpmn:SequenceFlow",
              id: "SF_2",
              conditionExpression: {
                $type: "bpmn:Expression",
                id: "EX_1",
                $attrs: { "xsi:type": "bpmn:tExpression" },
                body: "plain",
              },
            },
          ],
        },
      ],
    };

    expect(normalizeXmlTree(input)).toStrictEqual({
      $type: "bpmn:Definitions",
      id: "Defs_1",
      $attrs: { "xmlns:acme": "urn:example:acme" },
      rootElements: [
        {
          $type: "bpmn:Process",
          id: "Proc_1",
          $attrs: {
            "xmlns:bpmn": BPMN_XML_NAMESPACE,
            "xmlns:xsi": XSI_XML_NAMESPACE,
          },
          flowElements: [
            {
              $type: "bpmn:UserTask",
              id: "UT_1",
              $attrs: {
                "xsi:type": "bpmn:tTask",
                "data-origin": "x",
              },
            },
            {
              $type: "bpmn:SequenceFlow",
              id: "SF_1",
              conditionExpression: {
                $type: "bpmn:FormalExpression",
                id: "FE_1",
                body: "x > 1",
              },
            },
            {
              $type: "bpmn:SequenceFlow",
              id: "SF_2",
              conditionExpression: {
                $type: "bpmn:Expression",
                id: "EX_1",
                body: "plain",
              },
            },
          ],
        },
      ],
    });
  });

  it("keeps wrong root namespace URIs, default xmlns, non-bpmn types, generic elements, and bad $attrs", () => {
    const wrongUri = {
      $type: "bpmn:Definitions",
      id: "D1",
      $attrs: {
        "xmlns:bpmn": "urn:wrong:bpmn",
        "xmlns:xsi": "urn:wrong:xsi",
        xmlns: BPMN_XML_NAMESPACE,
      },
      $children: [{ $type: "acme:Custom", id: "C1", $attrs: { "xsi:type": "bpmn:tCustom" } }],
      nonPlainType: { $type: "acme:Thing", $attrs: { "xsi:type": "bpmn:tThing" } },
      emptyPrefixType: { $type: "bpmn:", $attrs: { "xsi:type": "bpmn:t" } },
      nonObjAttrs: { $type: "bpmn:Task", $attrs: "bad" },
    };
    expect(normalizeXmlTree(wrongUri)).toStrictEqual(wrongUri);
    expect(normalizeXmlTree(null)).toBeNull();
    expect(normalizeXmlTree("plain")).toBe("plain");
    expect(normalizeXmlTree({ $type: "bpmn:Definitions", $attrs: {} })).toStrictEqual({
      $type: "bpmn:Definitions",
    });

    const cyc: Record<string, unknown> = { $type: "bpmn:Definitions" };
    cyc["self"] = cyc;
    let caught: unknown;
    try {
      normalizeXmlTree(cyc);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe("cyclic object in normalizeXmlTree");
  });

  it("supports B-L DI root namespace extension without relaxing core NX-1/NX-4 guards", () => {
    const layoutTree = {
      $type: "bpmn:Definitions",
      id: "Defs_1",
      $attrs: {
        "xmlns:bpmn": BPMN_XML_NAMESPACE,
        "xmlns:xsi": XSI_XML_NAMESPACE,
        "xmlns:bpmndi": "http://www.omg.org/spec/BPMN/20100524/DI",
        "xmlns:dc": "http://www.omg.org/spec/DD/20100524/DC",
        "xmlns:di": "http://www.omg.org/spec/DD/20100524/DI",
      },
      rootElements: [
        {
          $type: "bpmn:Process",
          id: "Proc_1",
          $attrs: { "xmlns:bpmndi": "http://www.omg.org/spec/BPMN/20100524/DI" },
        },
      ],
    };

    expect(normalizeXmlTree(layoutTree, { extraRootXmlns: BPMN_DI_ROOT_XMLNS })).toStrictEqual({
      $type: "bpmn:Definitions",
      id: "Defs_1",
      rootElements: [
        {
          $type: "bpmn:Process",
          id: "Proc_1",
          $attrs: { "xmlns:bpmndi": "http://www.omg.org/spec/BPMN/20100524/DI" },
        },
      ],
    });

    const guardedOverride = {
      $type: "bpmn:Definitions",
      id: "Defs_1",
      $attrs: {
        "xmlns:bpmn": "urn:override-attempt",
        "xmlns:bpmndi": "urn:wrong-di",
        "data-origin": "x",
      },
    };
    expect(normalizeXmlTree(guardedOverride, {
      extraRootXmlns: {
        ...BPMN_DI_ROOT_XMLNS,
        "xmlns:bpmn": "urn:override-attempt",
        "data-origin": "x",
      },
    })).toStrictEqual(guardedOverride);

    const dateVal = new Date(0);
    const withDateAndProto = JSON.parse("{\"$type\":\"bpmn:Definitions\",\"__proto__\":{\"a\":1}}") as Record<
      string,
      unknown
    >;
    withDateAndProto["date"] = dateVal;
    const normDate = normalizeXmlTree(withDateAndProto);
    expect(normDate["date"]).toBe(dateVal);
    expect(Object.hasOwn(normDate, "__proto__")).toBe(true);
    expect(normalizeXmlTree({ $type: "bpmn:Definitions", $attrs: dateVal })["$attrs"]).toBe(dateVal);

    const nullNode = Object.assign(Object.create(null) as Record<string, unknown>, {
      $type: "bpmn:Definitions",
      $attrs: Object.assign(Object.create(null) as Record<string, unknown>, {
        "xmlns:bpmn": BPMN_XML_NAMESPACE,
        keep: "1",
      }),
    });
    expect(normalizeXmlTree(nullNode)).toStrictEqual({
      $type: "bpmn:Definitions",
      $attrs: { keep: "1" },
    });
  });

  it("kills L2c nx survivors: DAG, top-level array, xsi override, prototype keys (C-L2c-m2)", () => {
    const shared = { $type: "bpmn:Task", id: "T_Shared" };
    const dag = { $type: "bpmn:Definitions", id: "D_Dag", a: shared, b: shared, list: [shared] };
    expect(normalizeXmlTree(dag)).toStrictEqual({
      $type: "bpmn:Definitions",
      id: "D_Dag",
      a: { $type: "bpmn:Task", id: "T_Shared" },
      b: { $type: "bpmn:Task", id: "T_Shared" },
      list: [{ $type: "bpmn:Task", id: "T_Shared" }],
    });

    const topArray = [{
      $type: "bpmn:Process", id: "P_Top", $attrs: { "xmlns:bpmn": BPMN_XML_NAMESPACE },
    }];
    expect(normalizeXmlTree(topArray)).toStrictEqual([{
      $type: "bpmn:Process", id: "P_Top", $attrs: { "xmlns:bpmn": BPMN_XML_NAMESPACE },
    }]);

    const xsiOverride = {
      $type: "bpmn:Definitions",
      id: "Defs_1",
      $attrs: { "xmlns:xsi": "urn:override-attempt", "data-origin": "x" },
    };
    expect(normalizeXmlTree(xsiOverride, {
      extraRootXmlns: {
        ...BPMN_DI_ROOT_XMLNS,
        "xmlns:xsi": "urn:override-attempt",
        "data-origin": "x",
      },
    })).toStrictEqual(xsiOverride);

    const protoRoot = {
      $type: "bpmn:Definitions",
      id: "D_Proto",
      $attrs: { "xmlns:bpmn": BPMN_XML_NAMESPACE, toString: Object.prototype.toString },
    };
    expect(normalizeXmlTree(protoRoot)).toStrictEqual({
      $type: "bpmn:Definitions",
      id: "D_Proto",
      $attrs: { toString: Object.prototype.toString },
    });

    const inheritedExtra = Object.create({ "xmlns:inherited": "urn:inh" }) as Record<string, string>;
    const inheritedRoot = {
      $type: "bpmn:Definitions",
      id: "D_Inh",
      $attrs: { "xmlns:inherited": "urn:inh" },
    };
    expect(normalizeXmlTree(inheritedRoot, { extraRootXmlns: inheritedExtra })).toStrictEqual(inheritedRoot);
  });

  it("imports nothing from @sentropic/diagram-core at runtime", async () => {
    vi.resetModules();
    vi.doMock("@sentropic/diagram-core", () => {
      throw new Error("diagram-core requested at runtime");
    });
    try {
      const mod = await import("../src/bpmn-profile/nx.js");
      expect(mod.normalizeXmlTree({
        $type: "bpmn:Definitions",
        $attrs: { "xmlns:bpmn": BPMN_XML_NAMESPACE },
      })).toStrictEqual({ $type: "bpmn:Definitions" });
    } finally {
      vi.doUnmock("@sentropic/diagram-core");
      vi.resetModules();
    }
  });
});
