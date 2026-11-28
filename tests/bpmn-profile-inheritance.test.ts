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
});
