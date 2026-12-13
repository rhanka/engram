import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";
import { checkSemanticShape } from "../src/ontology-guardian/diagram-document-shape.js";
import {
  admitBpmnComparison, deriveComparisonDocument, indexSemanticTree, reconstructSemanticTree,
  type ComparisonBundle,
} from "../src/sheet-ontology/bpmn-comparison/index.js";
import { BINDING, comparisonTree, mutated } from "./bpmn-comparison-tree.js";
import { subProcess, task } from "./bpmn-comparison-fixtures.js";

function bundle(): ComparisonBundle {
  const result = admitBpmnComparison(comparisonTree(), { ...BINDING, matches: [] });
  if (!result.ok) throw new Error(result.diagnostics.map((d) => `${d.code} ${d.path}`).join("\n"));
  return result.bundle;
}

const keysOf = (record: Readonly<Record<string, unknown>>): readonly string[] => Object.keys(record).sort();

describe("BPMN comparison derived records (§3.2, M-A)", () => {
  it("derives the document id, the three record kinds and the containment links", () => {
    const { document } = bundle();
    expect(document.documentId).toBe("document:Definitions_Comparison");
    expect(checkSemanticShape(document)).toBeNull();
    expect(keysOf(document.entities)).toEqual(expect.arrayContaining([
      "entity:Definitions_Comparison", "entity:Process_Before", "entity:Task_Review",
      "entity:0.Process_Before.ioBinding.0", "entity:DataObjectRef_Request",
    ]));
    expect(keysOf(document.ports)).toEqual(["port:DataInput_Request", "port:DataOutput_Result"]);
    expect(keysOf(document.relations)).toEqual(expect.arrayContaining([
      "relation:Flow_Review_Before", "relation:0.Task_Review",
      "relation:0.0.Process_Before.ioBinding.0", "relation:0.DataInput_Request",
    ]));
    expect(document.relations["relation:0.Task_Review"]?.endpoints).toEqual([
      { role: "parent", target: "entity:Process_Before" }, { role: "child", target: "entity:Task_Review" },
    ]);
    expect(document.entities["entity:0.Process_Before.ioBinding.0"]?.type).toBe("bpmn:InputOutputBinding");
  });

  it("gives a port its owner, its native name and its direction", () => {
    const { document } = bundle();
    expect(document.ports["port:DataInput_Request"]).toEqual(expect.objectContaining({
      id: "port:DataInput_Request", type: "bpmn:DataInput", owner: "entity:Io_Before",
      name: "DataInput_Request", direction: "in",
    }));
    expect(document.ports["port:DataInput_Request"]?.attributes["name"]).toEqual({ kind: "text", value: "Request" });
    expect(document.relations["relation:0.DataInput_Request"]?.endpoints).toEqual([
      { role: "parent", target: "entity:Io_Before" }, { role: "child", target: "port:DataInput_Request" },
    ]);
  });

  it("types a several-kind reference by its target kind: entity and port", () => {
    const { document } = bundle();
    const referent = (key: string): unknown => document.relations[key]?.endpoints[1]?.target;
    expect(referent("relation:1.DataAssoc_Request.sourceRef.0")).toBe("entity:DataObjectRef_Request");
    expect(referent("relation:1.DataAssoc_Request.targetRef.0")).toBe("port:DataInput_Request");
    expect(document.relations["relation:1.DataAssoc_Request.targetRef.0"]?.type)
      .toBe("bpmn:DataAssociation.targetRef");
  });

  it("gives a K-3 relation its ends instead of a link, including a relation end", () => {
    const { document } = bundle();
    expect(document.relations["relation:Assoc_Note"]?.endpoints).toEqual([
      { role: "source", target: "entity:Note_Before" }, { role: "target", target: "relation:Flow_Review_Before" },
    ]);
    expect(Object.keys(document.relations).filter((key) => /^relation:1\.Assoc_Note\./.test(key))).toEqual([]);
  });

  it("keeps a single-kind reference as an attribute and a K-3 node's ends as endpoints", () => {
    const { document } = bundle();
    expect(document.entities["entity:DataObjectRef_Request"]?.attributes["dataObjectRef"])
      .toEqual({ kind: "reference", value: "entity:DataObject_Request" });
    expect(document.entities["entity:Lane_Before"]?.attributes["flowNodeRef"])
      .toEqual({ kind: "collection", items: [{ kind: "reference", value: "entity:Task_Review" }] });
    expect(document.relations["relation:Flow_Review_Before"]?.endpoints).toEqual([
      { role: "source", target: "entity:Task_Review" }, { role: "target", target: "entity:Gateway_Approved" },
    ]);
  });

  it("inverts M-A on the canonical bytes of the tree", () => {
    const { document } = bundle();
    expect(canonicalBytes(reconstructSemanticTree(document))).toBe(canonicalBytes(comparisonTree()));
    const semantic = indexSemanticTree(comparisonTree());
    expect(canonicalBytes(reconstructSemanticTree(deriveComparisonDocument(semantic, document.documentId))))
      .toBe(canonicalBytes(comparisonTree()));
  });

  it("reconstructs the document from its own tree, canonical bytes both ways", () => {
    const { document } = bundle();
    const rebuilt = deriveComparisonDocument(indexSemanticTree(reconstructSemanticTree(document)), document.documentId);
    expect(canonicalBytes(rebuilt)).toBe(canonicalBytes(document));
    expect(canonicalBytes(reconstructSemanticTree(rebuilt))).toBe(canonicalBytes(comparisonTree()));
  });

  it("keeps nested containment and its order through both inverses", () => {
    const nested = mutated((roots) => {
      const before = roots[0]!, elements = before.flowElements as Record<string, unknown>[];
      before.flowElements = [...elements, subProcess("Sub_Outer", [
        subProcess("Sub_Inner", [task("Task_Deep", { name: "deep" })]), task("Task_Middle"),
      ])];
    });
    const result = admitBpmnComparison(nested, { ...BINDING, matches: [] });
    if (!result.ok) throw new Error(result.diagnostics.map((fault) => `${fault.code} ${fault.path}`).join("\n"));
    const { document } = result.bundle;
    expect(document.relations["relation:0.Sub_Outer"]?.endpoints).toEqual([
      { role: "parent", target: "entity:Process_Before" }, { role: "child", target: "entity:Sub_Outer" },
    ]);
    expect(document.relations["relation:0.Task_Deep"]?.endpoints).toEqual([
      { role: "parent", target: "entity:Sub_Inner" }, { role: "child", target: "entity:Task_Deep" },
    ]);
    expect(document.relations["relation:0.Task_Deep"]?.attributes["index"]).toEqual({ kind: "quantity", value: 0, unit: "unit" });
    expect(document.relations["relation:0.Task_Middle"]?.attributes["index"]).toEqual({ kind: "quantity", value: 1, unit: "unit" });
    const rebuilt = reconstructSemanticTree(document);
    expect(canonicalBytes(rebuilt)).toBe(canonicalBytes(nested));
    expect(canonicalBytes(deriveComparisonDocument(indexSemanticTree(rebuilt), document.documentId)))
      .toBe(canonicalBytes(document));
  });
});
