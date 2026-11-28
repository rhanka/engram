import { validateProfile } from "@sentropic/diagram-core";
import { describe, expect, it } from "vitest";
import { createSubtypeLookup, isSubtypeOf, type BpmnDescriptor, type DescriptorType }
  from "../src/bpmn-profile/descriptor.js";
import { BpmnProfileGenerationError, generateProfile, type BpmnProfileTables } from "../src/bpmn-profile/profile.js";

function inputs(types: DescriptorType[], relations: string[] = [], ports: string[] = []):
  [BpmnDescriptor, BpmnProfileTables] {
  const concrete = types.filter((type) => !type.isAbstract).map((type) => type.name);
  const entities = concrete.filter((name) => !relations.includes(name) && !ports.includes(name));
  return [
    { name: "Process", prefix: "p", uri: "urn:p", xml: { tagAlias: "lowerCase", typePrefix: "t" },
      types, enumerations: [] },
    { tiers: { core: concrete, extended: [], out: [] }, excluded: { global: [], perType: [] },
      classes: { classes: { "K-1": entities, "K-2": ports, "K-3": relations, "K-4": [] } },
      requiredSlots: { requiredSlots: [] } },
  ];
}

describe("BPMN inheritance and slot carriers", () => {
  it("resolves a negative subtype query across 32 diamonds within a fixed edge-read budget", () => {
    let reads = 0;
    const parents = ["Root"];
    // Charge the shared edge even when a lookup holds a reference to the parents array.
    Object.defineProperty(parents, 0, { get() {
      if (++reads > 128) throw new Error("shared edge visited more than 128 times");
      return "Root";
    } });
    const types: DescriptorType[] = [{ name: "Root", isAbstract: true },
      { name: "Join0", isAbstract: true, superClass: parents }, { name: "Other" }];
    for (let i = 1; i <= 32; i++) {
      types.push({ name: `Left${i}`, isAbstract: true, superClass: [`Join${i - 1}`] });
      types.push({ name: `Right${i}`, isAbstract: true, superClass: [`Join${i - 1}`] });
      types.push({ name: `Join${i}`, isAbstract: true, superClass: [`Left${i}`, `Right${i}`] });
    }
    const leaf = { name: "Leaf", superClass: ["Join32"], properties: [
      { name: "peer", type: "Other", isReference: true },
    ] };
    const [desc, tables] = inputs([...types, leaf]);
    expect(isSubtypeOf(desc, "Leaf", "Other")).toBe(false);
    expect(isSubtypeOf(desc, "Leaf", "Right1")).toBe(true);
    expect(isSubtypeOf(desc, "Leaf", "Root")).toBe(true);
    expect(generateProfile(desc, tables).entityTypes.at(-1)?.attributes).toStrictEqual([
      { name: "peer", kind: "reference", refKind: "entity", targetTypes: ["p:Other"] },
    ]);
    const lookup = createSubtypeLookup(desc);
    expect(lookup("Leaf", "Left1")).toBe(true);
    const firstWalk = reads;
    expect(lookup("Leaf", "Other")).toBe(false);
    expect(reads - firstWalk).toBe(0);
    leaf.superClass = ["Other"];
    expect(isSubtypeOf(desc, "Leaf", "Root")).toBe(false);
    expect(isSubtypeOf(desc, "Leaf", "Other")).toBe(true);
  });

  it("omits record keys and both derived FlowNode slots even for targets of several kinds", () => {
    const profile = generateProfile(...inputs([
      { name: "FlowNode", properties: [
        { name: "id", type: "FlowNode", isId: true },
        { name: "incoming", type: "Element", isReference: true, isMany: true },
        { name: "outgoing", type: "Element", isReference: true, isMany: true },
      ] },
      { name: "DataInput" },
      { name: "Other", properties: [{ name: "incoming", type: "Element", isReference: true }] },
    ], [], ["DataInput"]));
    expect(profile.entityTypes[0]?.attributes).toStrictEqual([]);
    expect(profile.relationTypes.map((relation) => relation.id)).toStrictEqual(["p:Other.incoming"]);
    expect(profile.constraints).toStrictEqual([]);
    expect(validateProfile(profile, "scoped-constraints@1")).toStrictEqual([]);
  });

  it("carries inherited K-3 endpoints only as roles while preserving ordinary entity references", () => {
    const profile = generateProfile(...inputs([
      { name: "Node" },
      { name: "Connection", isAbstract: true, properties: [
        { name: "sourceRef", type: "Node", isReference: true },
        { name: "targetRef", type: "Node", isReference: true },
        { name: "label", type: "String" },
      ] },
      { name: "Link", superClass: ["Connection"], properties: [{ name: "enabled", type: "Boolean" }] },
      { name: "EntityConnection", superClass: ["Connection"] },
    ], ["Link"]));
    expect(profile.relationTypes).toStrictEqual([{
      id: "p:Link", label: "Link", direction: "directed",
      roles: [
        { role: "source", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["p:Node"] },
        { role: "target", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["p:Node"] },
      ],
      attributes: [{ name: "label", kind: "text" }, { name: "enabled", kind: "boolean" }],
    }]);
    expect(profile.entityTypes.find((type) => type.id === "p:Connection")?.attributes).toStrictEqual([
      { name: "sourceRef", kind: "reference", refKind: "entity", targetTypes: ["p:Node"] },
      { name: "targetRef", kind: "reference", refKind: "entity", targetTypes: ["p:Node"] },
      { name: "label", kind: "text" },
    ]);
    expect(validateProfile(profile, "scoped-constraints@1")).toStrictEqual([]);
  });

  it("restricts a multi-kind endpoint slot relation to holders that use it as a reference", () => {
    const profile = generateProfile(...inputs([
      { name: "Node" },
      { name: "Connection", isAbstract: true, properties: [
        { name: "sourceRef", type: "Element", isReference: true },
        { name: "targetRef", type: "Node", isReference: true },
      ] },
      { name: "Link", superClass: ["Connection"] },
      { name: "EntityConnection", superClass: ["Connection"] },
    ], ["Link"]));
    expect(profile.relationTypes.map((relation) => relation.id)).toStrictEqual(["p:Link", "p:Connection.sourceRef"]);
    expect(profile.relationTypes[1]?.roles).toStrictEqual([
      { role: "holder", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["p:Connection"] },
      { role: "referent", cardinality: { min: 1, max: 1 }, targets: ["entity", "relation"] },
    ]);
    expect(validateProfile(profile, "scoped-constraints@1")).toStrictEqual([]);
  });

  it("refuses duplicate own names before filtering virtual or excluded slots", () => {
    const [desc, tables] = inputs([{ name: "Node", properties: [
      { name: "name", type: "String" }, { name: "name", type: "Boolean", isVirtual: true },
    ] }]);
    for (const global of [[], [{ slot: "Node.name" }]]) {
      const generate = () => generateProfile(desc, { ...tables, excluded: { global, perType: [] } });
      expect(generate).toThrowError(BpmnProfileGenerationError);
      expect(generate).toThrowError(/^INVALID_DESCRIPTOR: duplicate property Node\.name$/);
    }
  });
});
