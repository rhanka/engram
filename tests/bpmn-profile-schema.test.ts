import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BPMN_PROFILE_ID_0_3_0 } from "../src/bpmn-profile/pins-constants.js";
import {
  loadBpmnDescriptor,
  type ExcludedSlotsTable,
  type TiersTable,
} from "../src/bpmn-profile/descriptor.js";
import {
  deriveRequiredAndChoices,
  deriveSchemaTables,
  loadOmgSchema,
} from "../src/bpmn-profile/xsd.js";

const TABLES_DIR = resolve(
  fileURLToPath(new URL("../src/bpmn-profile/tables", import.meta.url)),
);

function readJson<T>(fileName: string): T {
  return JSON.parse(readFileSync(join(TABLES_DIR, fileName), "utf8")) as T;
}

describe("bpmn@2 OMG schema reader and schema-derived tables (L1b-2)", () => {
  const descriptor = loadBpmnDescriptor();
  const tiers = readJson<TiersTable>("tiers.json");
  const excluded = readJson<ExcludedSlotsTable>("excluded-slots.json");
  const schema = loadOmgSchema();
  const tables = deriveSchemaTables(schema, descriptor, tiers, excluded);

  const reqTable = readJson<ReturnType<typeof deriveRequiredAndChoices>>("required-slots.json");
  const slotNamedTable = readJson<typeof tables.slotNamed>("slot-named-slots.json");
  const childOrderTable = readJson<typeof tables.childOrder>("child-order.json");
  const carriersTable = readJson<typeof tables.schemaCarriers>("schema-carriers.json");

  it("derives the 0.3.0 schema tables from the same OMG sources", () => {
    const currentTiers = { ...tiers, profileId: BPMN_PROFILE_ID_0_3_0 };
    const currentExcluded = { ...excluded, profileId: BPMN_PROFILE_ID_0_3_0 };
    expect(deriveRequiredAndChoices(schema, descriptor, currentTiers, BPMN_PROFILE_ID_0_3_0))
      .toEqual({ ...reqTable, profileId: BPMN_PROFILE_ID_0_3_0 });
    const current = deriveSchemaTables(schema, descriptor, currentTiers, currentExcluded, BPMN_PROFILE_ID_0_3_0);
    expect(current.slotNamed).toEqual({ ...slotNamedTable, profileId: BPMN_PROFILE_ID_0_3_0 });
    expect(current.childOrder).toEqual({ ...childOrderTable, profileId: BPMN_PROFILE_ID_0_3_0 });
    expect(current.schemaCarriers).toEqual({ ...carriersTable, profileId: BPMN_PROFILE_ID_0_3_0 });
  });

  it("parses BPMN20.xsd and Semantic.xsd into 135 elements and 135 complexTypes", () => {
    expect(schema.elements.size).toBe(135);
    expect(schema.complexTypes.size).toBe(135);
  });

  it("regenerates required-slots.json (50 required slots + 2 exclusive groups, §4.2)", () => {
    const regenerated = deriveRequiredAndChoices(schema, descriptor, tiers);
    expect(regenerated).toEqual(reqTable);
    expect(regenerated.counts).toEqual({
      total: 50,
      usable: 45,
      core: 15,
      extended: 30,
      out: 5,
      exclusiveGroups: 2,
    });
    expect(regenerated.exclusiveGroups).toEqual([
      {
        declaringType: "ResourceRole",
        location: "Semantic.xsd:1317",
        branches: [["resourceRef", "resourceParameterBindings"], ["resourceAssignmentExpression"]],
      },
      {
        declaringType: "TimerEventDefinition",
        location: "Semantic.xsd:1520",
        branches: [["timeDate"], ["timeDuration"], ["timeCycle"]],
      },
    ]);
  });

  it("regenerates slot-named-slots.json (25 slot-named = 21 flagged + 4 local, W-2)", () => {
    expect(tables.slotNamed).toEqual(slotNamedTable);
    expect(tables.slotNamed.counts).toEqual({
      usableContainment: 85,
      slotNamed: 25,
      flagged: 21,
      localSchema: 4,
      typeNamed: 60,
      typeMatchesSlotName: 16,
      mixed: 0,
    });
    const local = tables.slotNamed.slotNamed
      .filter((entry) => entry.rule === "local-schema-element")
      .map((entry) => entry.slotId);
    expect(local).toEqual([
      "CorrelationPropertyRetrievalExpression.messagePath",
      "CorrelationPropertyBinding.dataPath",
      "ComplexBehaviorDefinition.condition",
      "ComplexBehaviorDefinition.event",
    ]);
  });

  it("regenerates child-order.json (108 usable types and 8 static inversions, W-4)", () => {
    expect(tables.childOrder).toEqual(childOrderTable);
    expect(tables.childOrder.usableTypeCount).toBe(108);
    expect(Object.keys(tables.childOrder.byType)).toHaveLength(108);
    expect(tables.childOrder.staticInversions).toHaveLength(8);
    const affected = new Set(
      tables.childOrder.staticInversions
        .filter((inv) => inv.first !== "TimerEventDefinition.timeCycle")
        .flatMap((inv) => inv.affectedTypes),
    );
    expect(affected.size).toBe(10);
    const linkOrder = tables.childOrder.byType["LinkEventDefinition"]!;
    expect(linkOrder.indexOf("source")).toBeLessThan(linkOrder.indexOf("target"));
    const procOrder = tables.childOrder.byType["Process"]!;
    expect(procOrder.indexOf("supportedInterfaceRef")).toBeLessThan(
      procOrder.indexOf("ioSpecification"),
    );
  });

  it("regenerates schema-carriers.json over all 1,203 non-virtual cells (X-6)", () => {
    expect(tables.schemaCarriers).toEqual(carriersTable);
    expect(tables.schemaCarriers.counts).toEqual({
      concreteTypes: 120,
      nonVirtualCells: 1203,
      rawCarriers: { attribute: 374, containment: 527, element: 141, body: 3, none: 158 },
      activeCarriers: { attribute: 374, containment: 410, element: 137, body: 3, none: 279 },
      usableCarriers: { attribute: 350, containment: 371, element: 122, body: 3, none: 0 },
      uncovered: 0,
    });
    for (const cell of tables.schemaCarriers.cells) {
      expect(
        cell.active !== "none" || cell.status === "excluded" || cell.status === "out",
        `${cell.type}.${cell.slot}`,
      ).toBe(true);
    }
  });

  it("detects schema mutants on required attributes, choices, local elements, and order", () => {
    const mutAttr = structuredClone(schema);
    const defs = mutAttr.complexTypes.get("tDefinitions")!;
    defs.attrs.find((attr) => attr.attrs["name"] === "targetNamespace")!.attrs["use"] = "optional";
    expect(deriveRequiredAndChoices(mutAttr, descriptor, tiers).counts.total).toBe(49);

    const mutNoChoice = structuredClone(schema);
    const timer = mutNoChoice.complexTypes.get("tTimerEventDefinition")!;
    timer.particles = timer.particles.flatMap((p) => p.children);
    expect(deriveRequiredAndChoices(mutNoChoice, descriptor, tiers).counts.exclusiveGroups).toBe(1);

    const mutNoLocal = structuredClone(schema);
    const cpre = mutNoLocal.complexTypes.get("tCorrelationPropertyRetrievalExpression")!;
    const msgEl = cpre.particles[0]!.children.find((c) => c.attrs["name"] === "messagePath")!;
    delete msgEl.attrs["name"];
    msgEl.attrs["ref"] = "formalExpression";
    expect(
      deriveSchemaTables(mutNoLocal, descriptor, tiers, excluded).slotNamed.counts.localSchema,
    ).toBe(3);

    const mutOrder = structuredClone(schema);
    const link = mutOrder.complexTypes.get("tLinkEventDefinition")!;
    link.particles[0]!.children.reverse();
    const mutCo = deriveSchemaTables(mutOrder, descriptor, tiers, excluded).childOrder;
    expect(mutCo.byType["LinkEventDefinition"]!.indexOf("target")).toBeLessThan(
      mutCo.byType["LinkEventDefinition"]!.indexOf("source"),
    );

    const mutNoSub = structuredClone(schema);
    mutNoSub.subGroups.delete("flowElement");
    expect(
      deriveSchemaTables(mutNoSub, descriptor, tiers, excluded).schemaCarriers.counts
        .usableCarriers.containment,
    ).toBeLessThan(371);
  });
});
