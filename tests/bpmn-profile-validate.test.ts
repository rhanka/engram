import { describe, expect, it } from "vitest";
import type { BpmnDescriptor, DescriptorProperty, DescriptorType } from "../src/bpmn-profile/descriptor.js";
import {
  BpmnProfileGenerationError,
  type BpmnProfileErrorCode,
  type BpmnProfileTables,
  type ClassesTable,
  type RequiredSlotsTable,
} from "../src/bpmn-profile/profile-types.js";
import { prepareProfileInputs } from "../src/bpmn-profile/profile-validate.js";

function expectCode(fn: () => unknown, code: BpmnProfileErrorCode): void {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(BpmnProfileGenerationError);
  expect((caught as BpmnProfileGenerationError).code).toBe(code);
}

function makeMinimalInputs(overrides?: {
  descriptor?: Partial<BpmnDescriptor>;
  tables?: Partial<BpmnProfileTables>;
}): { descriptor: BpmnDescriptor; tables: BpmnProfileTables } {
  const descriptor: BpmnDescriptor = {
    name: "BPMN20",
    uri: "http://www.omg.org/spec/BPMN/20100524/MODEL",
    prefix: "bpmn",
    xml: { tagAlias: "lowerCase", typePrefix: "t" },
    enumerations: [{ name: "Dir", literalValues: [{ name: "A" }, { name: "B" }] }],
    types: [
      {
        name: "Base",
        isAbstract: true,
        properties: [{ name: "id", type: "String", isAttr: true, isId: true }],
      },
      {
        name: "Item",
        superClass: ["Base"],
        properties: [
          { name: "label", type: "String", isAttr: true },
          { name: "dir", type: "Dir", isAttr: true },
          { name: "peerRef", type: "Item", isReference: true },
        ],
      },
    ],
    ...overrides?.descriptor,
  };
  const tables: BpmnProfileTables = {
    tiers: { core: ["Item"], extended: [], out: [] },
    excluded: { global: [], perType: [] },
    classes: { classes: { "K-1": ["Item"], "K-2": [], "K-3": [], "K-4": [] } },
    requiredSlots: { requiredSlots: [{ slotId: "Item.label", usable: true }] },
    ...overrides?.tables,
  };
  return { descriptor, tables };
}

describe("bpmn@2 descriptor and table validation (L1c-2)", () => {
  it("indexes valid inputs, diamond DAGs, virtual/excluded unknown slots, and usable booleans", () => {
    const valid = makeMinimalInputs();
    const prep = prepareProfileInputs(valid.descriptor, valid.tables);
    expect(prep.enumMap.get("Dir")).toEqual(["A", "B"]);
    expect([...prep.reqSet]).toEqual(["Item.label"]);
    expect(prep.usable.map((u) => u.name)).toEqual(["Item"]);

    const withVirtAndFalseReq = makeMinimalInputs({
      descriptor: {
        types: [
          {
            name: "Base",
            isAbstract: true,
            properties: [{ name: "id", type: "String", isId: true }],
          },
          {
            name: "Child",
            superClass: [],
            properties: [],
          },
          {
            name: "DataInput",
            properties: [{ name: "id", type: "String", isId: true }],
          },
          {
            name: "Flow",
            properties: [
              { name: "id", type: "String", isId: true },
              { name: "sourceRef", type: "Item", isReference: true },
              { name: "targetRef", type: "Item", isReference: true },
            ],
          },
          {
            name: "Item",
            isAbstract: false,
            superClass: ["Base"],
            properties: [
              { name: "label", type: "String" },
              { name: "count", type: "Integer" },
              { name: "flag", type: "Boolean" },
              { name: "any", type: "Element", isReference: true, isMany: true },
              { name: "child", type: "Child", isReference: false },
              { name: "virtReal", type: "Real", isVirtual: true },
              { name: "virtBad", type: "unknown", isVirtual: true },
              { name: "exclReal", type: "Real" },
              { name: "exclBad", type: "unknown" },
            ],
          },
          {
            name: "OutOnly",
            properties: undefined,
          } as unknown as DescriptorType,
        ],
      },
      tables: {
        tiers: { core: ["Item", "DataInput"], extended: ["Child", "Flow"], out: ["OutOnly"] },
        excluded: {
          global: [{ slot: "Item.exclReal" }, { slot: "Item.exclBad" }],
          perType: [{ type: "Item", slot: "Item.child" }],
        },
        classes: {
          classes: {
            "K-1": ["Item", "OutOnly"],
            "K-2": ["DataInput"],
            "K-3": ["Flow"],
            "K-4": ["Child"],
          },
        },
        requiredSlots: { requiredSlots: [{ slotId: "Item.label", usable: false }] },
      },
    });
    const prep2 = prepareProfileInputs(withVirtAndFalseReq.descriptor, withVirtAndFalseReq.tables);
    expect([...prep2.reqSet]).toEqual([]);
    expect([...prep2.exclPer]).toEqual(["Item|Item.child"]);
    expect([...prep2.outSet]).toEqual(["OutOnly"]);
    expect(prep2.usable.map((u) => u.name)).toEqual(["Child", "DataInput", "Flow", "Item"]);

    // 32-level diamond DAG completes quickly without stack overflow or exponential blowup
    const ladderTypes: DescriptorType[] = [{ name: "L0", isAbstract: true }];
    for (let i = 1; i <= 32; i++) {
      ladderTypes.push({ name: `A${i}`, isAbstract: true, superClass: [`L${i - 1}`] });
      ladderTypes.push({ name: `B${i}`, isAbstract: true, superClass: [`L${i - 1}`] });
      ladderTypes.push({
        name: `L${i}`,
        isAbstract: i < 32,
        superClass: [`A${i}`, `B${i}`],
      });
    }
    const ladder = makeMinimalInputs({
      descriptor: { enumerations: [], types: ladderTypes },
      tables: {
        tiers: { core: ["L32"], extended: [], out: [] },
        classes: { classes: { "K-1": ["L32"], "K-2": [], "K-3": [], "K-4": [] } },
        requiredSlots: { requiredSlots: [] },
      },
    });
    expect(prepareProfileInputs(ladder.descriptor, ladder.tables).usable.map((u) => u.name)).toEqual([
      "L32",
    ]);
  });

  it("refuses malformed descriptors, reserved/colliding names, and supertype cycles (m1, checks 4 & 8)", () => {
    const valid = makeMinimalInputs();
    for (const badDesc of [null, undefined, "unknown"]) {
      expectCode(() => prepareProfileInputs(badDesc as unknown as BpmnDescriptor, valid.tables),
        "INVALID_DESCRIPTOR");
    }
    for (const badPrefix of [null, undefined, "", 123]) {
      expectCode(() => prepareProfileInputs(
        { ...valid.descriptor, prefix: badPrefix as unknown as string }, valid.tables),
      "INVALID_DESCRIPTOR");
    }
    for (const key of ["types", "enumerations"] as const) {
      for (const bad of [null, undefined, "unknown"]) {
        expectCode(() => prepareProfileInputs({ ...valid.descriptor, [key]: bad }, valid.tables),
          "INVALID_DESCRIPTOR");
      }
    }

    // Enumerations: null entry, non-string/empty name, reserved name, duplicate, malformed literalValues
    for (const badEnum of [
      null,
      { name: null, literalValues: [] },
      { name: 123, literalValues: [] },
      { name: "", literalValues: [] },
      { name: "Dir", literalValues: null },
      { name: "Dir", literalValues: "unknown" },
      { name: "Element", literalValues: [] },
      { name: "String", literalValues: [] },
      { name: "Dir", literalValues: [null] },
      { name: "Dir", literalValues: [{ name: null }] },
      { name: "Dir", literalValues: [{ name: 123 }] },
      { name: "Dir", literalValues: [{ name: "" }] },
    ]) {
      expectCode(() => prepareProfileInputs(
        { ...valid.descriptor, enumerations: [badEnum as unknown as BpmnDescriptor["enumerations"][number]] },
        valid.tables), "INVALID_DESCRIPTOR");
    }
    const dupEnum = makeMinimalInputs();
    dupEnum.descriptor.enumerations.push({ name: "Dir", literalValues: [{ name: "C" }] });
    expectCode(() => prepareProfileInputs(dupEnum.descriptor, dupEnum.tables), "DUPLICATE_ENUMERATION");

    // Descriptor types: null entry, non-string/empty name, reserved/enum collision, duplicate, bad flags/arrays
    for (const badType of [
      null,
      { name: null, isAbstract: true },
      { name: 123, isAbstract: true },
      { name: "", isAbstract: true },
      { name: "Element", isAbstract: true },
      { name: "Boolean", isAbstract: true },
      { name: "Dir", isAbstract: true },
    ]) {
      expectCode(() => prepareProfileInputs(
        { ...valid.descriptor, types: [badType as unknown as DescriptorType, ...valid.descriptor.types.slice(1)] },
        valid.tables), "INVALID_DESCRIPTOR");
    }
    const dupType = makeMinimalInputs();
    dupType.descriptor.types.push({ name: "Item", superClass: ["Base"] });
    expectCode(() => prepareProfileInputs(dupType.descriptor, dupType.tables), "DUPLICATE_TYPE");

    for (const badVal of [null, "unknown"]) {
      const mAbs = makeMinimalInputs();
      mAbs.descriptor.types[0]!.isAbstract = badVal as unknown as boolean;
      expectCode(() => prepareProfileInputs(mAbs.descriptor, mAbs.tables), "INVALID_DESCRIPTOR");

      const mSuper = makeMinimalInputs();
      mSuper.descriptor.types[1]!.superClass = badVal as unknown as string[];
      expectCode(() => prepareProfileInputs(mSuper.descriptor, mSuper.tables), "INVALID_DESCRIPTOR");

      const mProps = makeMinimalInputs();
      mProps.descriptor.types[1]!.properties = badVal as unknown as DescriptorProperty[];
      expectCode(() => prepareProfileInputs(mProps.descriptor, mProps.tables), "INVALID_DESCRIPTOR");

      for (const flag of ["isMany", "isReference", "isVirtual", "isId"] as const) {
        const mFlag = makeMinimalInputs();
        (mFlag.descriptor.types[1]!.properties![0]! as unknown as Record<string, unknown>)[flag] = badVal;
        expectCode(() => prepareProfileInputs(mFlag.descriptor, mFlag.tables), "INVALID_DESCRIPTOR");
      }
    }

    // Properties: null, non-string/empty name, Real, unknown/non-string/object-coercible type
    for (const badProp of [
      null,
      { name: null, type: "String" },
      { name: 123, type: "String" },
      { name: "", type: "String" },
    ]) {
      const mProp = makeMinimalInputs();
      mProp.descriptor.types[1]!.properties![0] = badProp as unknown as DescriptorProperty;
      expectCode(() => prepareProfileInputs(mProp.descriptor, mProp.tables), "INVALID_DESCRIPTOR");
    }
    for (const badType of ["unknown", null, undefined, 123, { toString: () => "String" }]) {
      const mSlot = makeMinimalInputs();
      mSlot.descriptor.types[1]!.properties![0]!.type = badType as unknown as string;
      expectCode(() => prepareProfileInputs(mSlot.descriptor, mSlot.tables), "UNKNOWN_SLOT_TYPE");
    }
    const realSlot = makeMinimalInputs();
    realSlot.descriptor.types[1]!.properties![0]!.type = "Real";
    expectCode(() => prepareProfileInputs(realSlot.descriptor, realSlot.tables), "UNSUPPORTED_SCALAR_TYPE");

    // Supertypes: non-string, unknown, K-2/K-3 symmetric, self-cycle and 2-node cycle
    const nonStrSuper = makeMinimalInputs();
    nonStrSuper.descriptor.types[1]!.superClass = [null as unknown as string];
    expectCode(() => prepareProfileInputs(nonStrSuper.descriptor, nonStrSuper.tables), "INVALID_DESCRIPTOR");

    const unknownSuper = makeMinimalInputs();
    unknownSuper.descriptor.types[1]!.superClass = ["unknown"];
    expectCode(() => prepareProfileInputs(unknownSuper.descriptor, unknownSuper.tables), "UNKNOWN_SUPERTYPE");

    const portSuper = makeMinimalInputs({
      descriptor: {
        types: [
          { name: "DataInput", properties: [{ name: "id", type: "String", isId: true }] },
          { name: "SubPort", superClass: ["DataInput"] },
        ],
      },
      tables: {
        tiers: { core: ["DataInput", "SubPort"], extended: [], out: [] },
        classes: { classes: { "K-1": ["SubPort"], "K-2": ["DataInput"], "K-3": [], "K-4": [] } },
        requiredSlots: { requiredSlots: [] },
      },
    });
    expectCode(() => prepareProfileInputs(portSuper.descriptor, portSuper.tables), "INVALID_SUPERTYPE_CLASS");

    const relSuper = makeMinimalInputs({
      descriptor: {
        types: [
          { name: "Node", properties: [{ name: "id", type: "String", isId: true }] },
          {
            name: "SequenceFlow",
            properties: [
              { name: "id", type: "String", isId: true },
              { name: "sourceRef", type: "Node", isReference: true },
              { name: "targetRef", type: "Node", isReference: true },
            ],
          },
          { name: "SubFlow", superClass: ["SequenceFlow"] },
        ],
      },
      tables: {
        tiers: { core: ["Node", "SequenceFlow", "SubFlow"], extended: [], out: [] },
        classes: { classes: { "K-1": ["Node", "SubFlow"], "K-2": [], "K-3": ["SequenceFlow"], "K-4": [] } },
        requiredSlots: { requiredSlots: [] },
      },
    });
    expectCode(() => prepareProfileInputs(relSuper.descriptor, relSuper.tables), "INVALID_SUPERTYPE_CLASS");

    const selfCycle = makeMinimalInputs({
      descriptor: { types: [{ name: "Base", isAbstract: true, superClass: ["Base"] }, { name: "Item" }] },
      tables: { requiredSlots: { requiredSlots: [] } },
    });
    expectCode(() => prepareProfileInputs(selfCycle.descriptor, selfCycle.tables), "SUPERTYPE_CYCLE");

    const twoCycle = makeMinimalInputs({
      descriptor: {
        types: [
          { name: "A", isAbstract: true, superClass: ["B"] },
          { name: "B", isAbstract: true, superClass: ["A"] },
          { name: "Item" },
        ],
      },
      tables: { requiredSlots: { requiredSlots: [] } },
    });
    expectCode(() => prepareProfileInputs(twoCycle.descriptor, twoCycle.tables), "SUPERTYPE_CYCLE");
  });

  it("refuses malformed tables, array entries, non-boolean usable, and mismatches (m1, checks 4, 8, 9)", () => {
    const valid = makeMinimalInputs();
    for (const badTables of [null, undefined, "unknown"]) {
      expectCode(() => prepareProfileInputs(valid.descriptor, badTables as unknown as BpmnProfileTables),
        "INVALID_TABLES");
    }
    for (const key of ["tiers", "excluded", "classes", "requiredSlots"] as const) {
      for (const bad of [null, undefined, "unknown"]) {
        expectCode(() => prepareProfileInputs(valid.descriptor, { ...valid.tables, [key]: bad }), "INVALID_TABLES");
      }
    }
    for (const badArr of [null, "unknown"]) {
      expectCode(() => prepareProfileInputs(valid.descriptor,
        { ...valid.tables, tiers: { ...valid.tables.tiers, core: badArr as unknown as string[] } }),
      "INVALID_TABLES");
      expectCode(() => prepareProfileInputs(valid.descriptor,
        { ...valid.tables, tiers: { ...valid.tables.tiers, extended: badArr as unknown as string[] } }),
      "INVALID_TABLES");
      expectCode(() => prepareProfileInputs(valid.descriptor,
        { ...valid.tables, tiers: { ...valid.tables.tiers, out: badArr as unknown as string[] } }),
      "INVALID_TABLES");
      expectCode(() => prepareProfileInputs(valid.descriptor, {
        ...valid.tables,
        excluded: { ...valid.tables.excluded, global: badArr as unknown as { slot: string }[] },
      }), "INVALID_TABLES");
      expectCode(() => prepareProfileInputs(valid.descriptor, {
        ...valid.tables,
        excluded: { ...valid.tables.excluded, perType: badArr as unknown as { type: string; slot: string }[] },
      }), "INVALID_TABLES");
      expectCode(() => prepareProfileInputs(valid.descriptor,
        { ...valid.tables, classes: { classes: badArr as unknown as ClassesTable["classes"] } }),
      "INVALID_TABLES");
      for (const k of ["K-1", "K-2", "K-3", "K-4"] as const) {
        expectCode(() => prepareProfileInputs(valid.descriptor, {
          ...valid.tables,
          classes: { classes: { ...valid.tables.classes.classes, [k]: badArr as unknown as string[] } },
        }), "INVALID_TABLES");
      }
      expectCode(() => prepareProfileInputs(valid.descriptor, {
        ...valid.tables,
        requiredSlots: { requiredSlots: badArr as unknown as RequiredSlotsTable["requiredSlots"] },
      }), "INVALID_TABLES");
    }

    // Array item shapes in tiers, classes, excluded, requiredSlots (probe2 & probe6)
    expectCode(() => prepareProfileInputs(valid.descriptor, {
      ...valid.tables,
      tiers: { core: [null as unknown as string], extended: [], out: [] },
    }), "INVALID_TABLES");
    expectCode(() => prepareProfileInputs(valid.descriptor, {
      ...valid.tables,
      classes: { classes: { "K-1": [null as unknown as string], "K-2": [], "K-3": [], "K-4": [] } },
    }), "INVALID_TABLES");
    for (const badGlobal of [null, { slot: null }, { slot: 123 }]) {
      expectCode(() => prepareProfileInputs(valid.descriptor, {
        ...valid.tables,
        excluded: { global: [badGlobal as unknown as { slot: string }], perType: [] },
      }), "INVALID_TABLES");
    }
    for (const badPer of [null, { type: null, slot: "Item.label" }, { type: "Item", slot: null }]) {
      expectCode(() => prepareProfileInputs(valid.descriptor, {
        ...valid.tables,
        excluded: { global: [], perType: [badPer as unknown as { type: string; slot: string }] },
      }), "INVALID_TABLES");
    }
    for (const badReq of [
      null,
      { slotId: null, usable: true },
      { slotId: "Item.label", usable: "unknown" },
      { slotId: "Item.label", usable: null },
      { slotId: "Item.label", usable: undefined },
      { slotId: "Item.label", usable: 1 },
    ]) {
      expectCode(() => prepareProfileInputs(valid.descriptor, {
        ...valid.tables,
        requiredSlots: { requiredSlots: [badReq as unknown as { slotId: string; usable: boolean }] },
      }), "INVALID_TABLES");
    }

    // Partition mismatches & unknown excluded/required slot references
    const twoConcrete = makeMinimalInputs({
      descriptor: { types: [{ name: "Item" }, { name: "Other" }] },
      tables: {
        tiers: { core: ["Item", "Other"], extended: [], out: [] },
        classes: { classes: { "K-1": ["Item", "Other"], "K-2": [], "K-3": [], "K-4": [] } },
        requiredSlots: { requiredSlots: [] },
      },
    });
    for (const badTiers of [
      { core: [], extended: [], out: [] },
      { core: ["Item"], extended: ["Item"], out: [] },
      { core: ["Item", "Base"], extended: [], out: [] },
      { core: ["unknown"], extended: [], out: [] },
      { core: ["Item", "unknown"], extended: [], out: [] },
    ]) {
      expectCode(() => prepareProfileInputs(valid.descriptor, { ...valid.tables, tiers: badTiers }),
        "TIER_PARTITION_MISMATCH");
    }
    expectCode(() => prepareProfileInputs(twoConcrete.descriptor, {
      ...twoConcrete.tables,
      tiers: { core: ["Item", "Item"], extended: [], out: [] },
    }), "TIER_PARTITION_MISMATCH");

    for (const badClasses of [
      { "K-1": [], "K-2": [], "K-3": [], "K-4": [] },
      { "K-1": ["Item"], "K-2": ["Item"], "K-3": [], "K-4": [] },
      { "K-1": ["Item", "Base"], "K-2": [], "K-3": [], "K-4": [] },
      { "K-1": ["unknown"], "K-2": [], "K-3": [], "K-4": [] },
      { "K-1": ["Item", "unknown"], "K-2": [], "K-3": [], "K-4": [] },
    ]) {
      expectCode(() => prepareProfileInputs(valid.descriptor, { ...valid.tables, classes: { classes: badClasses } }),
        "CLASS_PARTITION_MISMATCH");
    }
    expectCode(() => prepareProfileInputs(twoConcrete.descriptor, {
      ...twoConcrete.tables,
      classes: { classes: { "K-1": ["Item", "Item"], "K-2": [], "K-3": [], "K-4": [] } },
    }), "CLASS_PARTITION_MISMATCH");

    expectCode(() => prepareProfileInputs(valid.descriptor,
      { ...valid.tables, requiredSlots: { requiredSlots: [{ slotId: "Item.missing", usable: true }] } }),
    "UNKNOWN_REQUIRED_SLOT");
    expectCode(() => prepareProfileInputs(valid.descriptor,
      { ...valid.tables, excluded: { global: [{ slot: "Item.missing" }], perType: [] } }),
    "UNKNOWN_EXCLUDED_SLOT");
    expectCode(() => prepareProfileInputs(valid.descriptor,
      { ...valid.tables, excluded: { global: [], perType: [{ type: "Missing", slot: "Item.label" }] } }),
    "UNKNOWN_EXCLUDED_SLOT");
    expectCode(() => prepareProfileInputs(valid.descriptor,
      { ...valid.tables, excluded: { global: [], perType: [{ type: "Item", slot: "Item.missing" }] } }),
    "UNKNOWN_EXCLUDED_SLOT");
  });
});
