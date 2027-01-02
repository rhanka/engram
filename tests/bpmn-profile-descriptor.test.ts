import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BPMN_PROFILE_ID_0_3_0 } from "../src/bpmn-profile/pins-constants.js";
import {
  computeDescriptorStats,
  deriveClasses,
  deriveSlotCarriers,
  flattenTypeSlots,
  loadBpmnDescriptor,
  type BpmnDescriptor,
  type ExcludedSlotsTable,
  type TiersTable,
} from "../src/bpmn-profile/descriptor.js";

const TABLES_DIR = resolve(
  fileURLToPath(new URL("../src/bpmn-profile/tables", import.meta.url)),
);

it("keeps one on-disk source for both BPMN profiles", () => {
  expect(existsSync(join(TABLES_DIR, "0.3.0"))).toBe(false);
});

function readJson<T>(fileName: string): T {
  return JSON.parse(readFileSync(join(TABLES_DIR, fileName), "utf8")) as T;
}

describe("bpmn@2 descriptor reader and descriptor-only tables (L1b-1)", () => {
  const descriptor = loadBpmnDescriptor();
  const tiers = readJson<TiersTable & { counts: Record<string, number> }>("tiers.json");
  const excluded = readJson<
    ExcludedSlotsTable & { counts: Record<string, number>; virtual: string[] }
  >("excluded-slots.json");
  const classesTable = readJson<ReturnType<typeof deriveClasses>>("classes.json");
  const carriersTable = readJson<ReturnType<typeof deriveSlotCarriers>>("slot-carriers.json");

  it("derives the 0.3.0 descriptor tables from the unchanged external descriptor", () => {
    const currentTiers = { ...tiers, profileId: BPMN_PROFILE_ID_0_3_0 };
    const currentExcluded = { ...excluded, profileId: BPMN_PROFILE_ID_0_3_0 };
    const currentClasses = deriveClasses(descriptor, currentTiers, BPMN_PROFILE_ID_0_3_0);
    expect(currentClasses).toEqual({ ...classesTable, profileId: BPMN_PROFILE_ID_0_3_0 });
    expect(deriveSlotCarriers(descriptor, currentTiers, currentExcluded, currentClasses))
      .toEqual({ ...carriersTable, profileId: BPMN_PROFILE_ID_0_3_0 });
  });

  it("matches literal §3.1 descriptor counts, replaces, and flagged slot lists", () => {
    const stats = computeDescriptorStats(descriptor);
    expect(stats.types).toBe(137);
    expect(stats.abstract).toBe(17);
    expect(stats.concrete).toBe(120);
    expect(stats.concreteWithId).toBe(114);
    expect(stats.enumerations).toBe(9);
    expect(stats.ownProperties).toBe(318);
    expect(stats.isAttr).toBe(167);
    expect(stats.isMany).toBe(102);
    expect(stats.isReference).toBe(113);
    expect(stats.isReferenceMany).toBe(43);
    expect(stats.defaults).toBe(30);
    expect(stats.isVirtual).toBe(10);
    expect(stats.isBody).toBe(2);
    expect(stats.multiSuper).toBe(13);
    expect(stats.isId).toBe(1);
    expect(stats.redefines).toBe(0);
    expect(stats.scalarTypes).toEqual({ String: 71, Boolean: 23, Integer: 6, Real: 0 });
    expect(stats.elementTypedSlots).toBe(4);
    expect(stats.externalTypedSlots).toBe(1);
    expect(stats.nonVirtualCells).toBe(1203);
    expect(stats.replaces).toEqual([
      "Process.laneSets->FlowElementsContainer#laneSets",
      "Process.flowElements->FlowElementsContainer#flowElements",
    ]);
    expect(stats.xsiTypeSlots).toHaveLength(15);
    expect(stats.propertySlots).toHaveLength(6);
    expect(stats.typesWithoutSuperClass).toEqual([
      "BaseElement",
      "Extension",
      "ExtensionDefinition",
      "ExtensionAttributeDefinition",
      "ExtensionElements",
      "InputOutputBinding",
      "InteractionNode",
      "Import",
    ]);
    expect(stats.typesWithoutId).toEqual([
      "Extension",
      "ExtensionDefinition",
      "ExtensionAttributeDefinition",
      "ExtensionElements",
      "InputOutputBinding",
      "InteractionNode",
      "Import",
    ]);
  });

  it("implements G-9 replaces and G-10 depth-first supertype flattening without duplicates", () => {
    const processSlots = flattenTypeSlots(descriptor, "Process");
    expect(processSlots).toHaveLength(21);
    const names = processSlots.map((slot) => slot.name);
    expect(new Set(names).size).toBe(21);
    expect(processSlots.find((slot) => slot.name === "laneSets")?.declaringType).toBe("Process");
    expect(processSlots.find((slot) => slot.name === "flowElements")?.declaringType).toBe(
      "Process",
    );
    expect(names.indexOf("laneSets")).toBeGreaterThan(names.indexOf("properties"));
    expect(names.indexOf("flowElements")).toBeGreaterThan(names.indexOf("laneSets"));
    const subSlots = flattenTypeSlots(descriptor, "SubProcess").map((slot) => slot.name);
    expect(subSlots.indexOf("loopCharacteristics")).toBeLessThan(subSlots.indexOf("laneSets"));
    for (const type of descriptor.types.filter((entry) => !entry.isAbstract)) {
      const flattened = flattenTypeSlots(descriptor, type.name);
      expect(new Set(flattened.map((slot) => slot.name)).size, type.name).toBe(flattened.length);
    }
  });

  it("verifies tiers.json partitions the 120 concrete types (70 + 38 + 12)", () => {
    const concreteNames = new Set(
      descriptor.types.filter((entry) => !entry.isAbstract).map((entry) => entry.name),
    );
    expect(tiers.counts).toEqual({ core: 70, extended: 38, out: 12, total: 120 });
    expect(tiers.core).toHaveLength(70);
    expect(tiers.extended).toHaveLength(38);
    expect(tiers.out).toHaveLength(12);
    const combined = [...tiers.core, ...tiers.extended, ...tiers.out];
    expect(new Set(combined)).toEqual(concreteNames);
    expect(new Set(combined).size).toBe(120);
  });

  it("verifies excluded-slots.json against descriptor virtual and own slots (§3.8)", () => {
    const stats = computeDescriptorStats(descriptor);
    expect(excluded.counts).toEqual({ global: 16, virtual: 10, perType: 2 });
    expect(excluded.virtual).toEqual(stats.virtualSlots);
    const ownSlotIds = new Set(
      descriptor.types.flatMap((type) =>
        (type.properties ?? []).map((prop) => `${type.name}.${prop.name}`),
      ),
    );
    for (const entry of excluded.global) {
      expect(ownSlotIds.has(entry.slot), entry.slot).toBe(true);
    }
    expect(excluded.perType.map((entry) => `${entry.type}|${entry.slot}`)).toEqual([
      "Definitions|BaseElement.documentation",
      "Documentation|BaseElement.documentation",
    ]);
  });

  it("regenerates classes.json from descriptor and satisfies K-1..K-4 invariants", () => {
    const regenerated = deriveClasses(descriptor, tiers);
    expect(regenerated).toEqual(classesTable);
    expect(regenerated.counts).toEqual({
      concrete: { "K-1": 108, "K-2": 2, "K-3": 4, "K-4": 6, total: 120 },
      usable: { "K-1": 100, "K-2": 2, "K-3": 4, "K-4": 2, total: 108 },
    });
    expect(regenerated.classes["K-2"]).toEqual(["DataInput", "DataOutput"]);
    expect(regenerated.classes["K-3"]).toEqual([
      "ConversationLink",
      "SequenceFlow",
      "MessageFlow",
      "Association",
    ]);
    expect(regenerated.classes["K-4"]).toEqual([
      "Extension",
      "ExtensionDefinition",
      "ExtensionAttributeDefinition",
      "ExtensionElements",
      "InputOutputBinding",
      "Import",
    ]);
    // Side condition DC-9 & §3.11: no type has a K-2 or K-3 supertype
    const portAndRel = new Set([...regenerated.classes["K-2"], ...regenerated.classes["K-3"]]);
    for (const type of descriptor.types) {
      for (const sup of type.superClass ?? []) {
        expect(portAndRel.has(sup), `${type.name}->${sup}`).toBe(false);
      }
    }
  });

  it("regenerates slot-carriers.json over all 318 own properties (§3.11)", () => {
    const regenerated = deriveSlotCarriers(descriptor, tiers, excluded, classesTable);
    expect(regenerated).toEqual(carriersTable);
    expect(regenerated.counts).toEqual({
      "record-key": 1,
      "scalar-attribute": 106,
      "reference-attribute": 73,
      endpoint: 8,
      "containment-relation": 90,
      "reference-relation": 8,
      derived: 2,
      none: 30,
      total: 318,
    });
    expect(regenerated.referenceAttributeKinds).toEqual({ entity: 60, port: 6, relation: 7 });
    expect(regenerated.containmentCounts).toEqual({ declared: 85, unused: 5 });
    expect(regenerated.referenceRelationCounts).toEqual({ declared: 7, out: 1 });
  });

  it("detects descriptor mutants on G-9 replaces, K-1..K-4 predicates, and Element carriers", () => {
    const mutNoReplaces = structuredClone(descriptor) as BpmnDescriptor;
    const procType = mutNoReplaces.types.find((type) => type.name === "Process")!;
    for (const prop of procType.properties ?? []) delete prop.replaces;
    expect(flattenTypeSlots(mutNoReplaces, "Process")).toHaveLength(23);

    const mutNoId = structuredClone(descriptor) as BpmnDescriptor;
    const baseType = mutNoId.types.find((type) => type.name === "BaseElement")!;
    delete baseType.properties!.find((prop) => prop.name === "id")!.isId;
    expect(deriveClasses(mutNoId, tiers).counts.concrete["K-4"]).toBe(118);

    const mutManySeq = structuredClone(descriptor) as BpmnDescriptor;
    const seqType = mutManySeq.types.find((type) => type.name === "SequenceFlow")!;
    seqType.properties!.find((prop) => prop.name === "sourceRef")!.isMany = true;
    expect(deriveClasses(mutManySeq, tiers).counts.concrete["K-3"]).toBe(3);

    const mutSingleDataAssoc = structuredClone(descriptor) as BpmnDescriptor;
    const daType = mutSingleDataAssoc.types.find((type) => type.name === "DataAssociation")!;
    delete daType.properties!.find((prop) => prop.name === "sourceRef")!.isMany;
    expect(deriveClasses(mutSingleDataAssoc, tiers).counts.concrete["K-3"]).toBe(7);

    const mutRelSource = structuredClone(descriptor) as BpmnDescriptor;
    const relType = mutRelSource.types.find((type) => type.name === "Relationship")!;
    relType.properties!.find((prop) => prop.name === "source")!.type = "FlowNode";
    const mutCarriers = deriveSlotCarriers(mutRelSource, tiers, excluded, classesTable);
    expect(mutCarriers.counts["reference-relation"]).toBe(7);
    expect(mutCarriers.referenceAttributeKinds.entity).toBe(61);
  });
});
