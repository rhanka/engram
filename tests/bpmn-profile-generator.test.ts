import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  bindingRowFor,
  createProfileRegistry,
  createTypeResolver,
  documentRef,
  entityRef,
  validateDocument,
  validateProfile,
  type AttributeSchema,
  type EndpointTargetKind,
  type Profile,
  type ProfileId,
  type SemanticDocument,
} from "@sentropic/diagram-core";
import { describe, expect, it } from "vitest";
import {
  flattenTypeSlots,
  isSubtypeOf,
  loadBpmnDescriptor,
  SCALAR_TYPES,
  type BpmnDescriptor,
  type DescriptorProperty,
  type DescriptorType,
  type ExcludedSlotsTable,
  type TiersTable,
} from "../src/bpmn-profile/descriptor.js";
import {
  BpmnProfileGenerationError,
  generateProfile,
  type BpmnProfileErrorCode,
  type BpmnProfileTables,
  type ClassesTable,
  type RequiredSlotsTable,
} from "../src/bpmn-profile/profile.js";

const TABLES_DIR = resolve(
  fileURLToPath(new URL("../src/bpmn-profile/tables", import.meta.url)),
);

const EXPECTED_ENUMS: Readonly<Record<string, readonly string[]>> = {
  ProcessType: ["None", "Public", "Private"],
  GatewayDirection: ["Unspecified", "Converging", "Diverging", "Mixed"],
  EventBasedGatewayType: ["Parallel", "Exclusive"],
  RelationshipDirection: ["None", "Forward", "Backward", "Both"],
  ItemKind: ["Physical", "Information"],
  ChoreographyLoopType: ["None", "Standard", "MultiInstanceSequential", "MultiInstanceParallel"],
  AssociationDirection: ["None", "One", "Both"],
  MultiInstanceBehavior: ["None", "One", "All", "Complex"],
  AdHocOrdering: ["Parallel", "Sequential"],
};

const KINDS: readonly EndpointTargetKind[] = ["entity", "port", "relation"];

function readJson<T>(fileName: string): T {
  return JSON.parse(readFileSync(join(TABLES_DIR, fileName), "utf8")) as T;
}

function loadTables(): BpmnProfileTables {
  return {
    tiers: readJson<TiersTable>("tiers.json"),
    excluded: readJson<ExcludedSlotsTable>("excluded-slots.json"),
    classes: readJson<ClassesTable>("classes.json"),
    requiredSlots: readJson<RequiredSlotsTable>("required-slots.json"),
  };
}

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

describe("bpmn@2 diagram-core Profile generator (L1c-3, §3.11)", () => {
  const descriptor = loadBpmnDescriptor();
  const tables = loadTables();
  const profile: Profile = generateProfile(descriptor, tables);

  it("produces literal Profile metadata, counts, constraints, limits, and §2.2 notes", () => {
    expect(profile.id).toBe("bpmn@2");
    expect(profile.name).toBe("bpmn");
    expect(profile.version).toBe(2);
    expect(profile.completeness).toBe("complete");
    expect(profile.limits).toEqual({ maxEndpointsPerRelation: 2 });
    expect(profile.constraints).toEqual([
      { kind: "acyclic-hierarchy", hierarchyId: "bpmn:containment" },
    ]);
    expect(profile.notes).toEqual([
      "descriptor:bpmn-moddle@10.3.1:2c117c6928ba7c37e075d3a2684ea897f8b10fac68c3255fcb78dbecff12e308",
      "schema:omg-bpmn@2010-05-01:5c416ff8517768ed041832378b0ecd8b61a9276b5bf8c5e265b13d35f51fd712",
      "tiers:core=70,extended=38,out=12",
      "excluded:global=16,perType=2",
      "ruleSheet:bpmn@2/rules/1",
    ]);
    expect(profile.entityTypes).toHaveLength(131);
    expect(profile.entityTypes.filter((t) => t.abstract === true)).toHaveLength(29);
    expect(profile.entityTypes.filter((t) => t.abstract !== true)).toHaveLength(102);
    expect(profile.portTypes).toHaveLength(2);
    expect(profile.relationTypes).toHaveLength(96);

    const k3 = profile.relationTypes.filter(
      (r) => r.hierarchy === undefined && r.roles.some((role) => role.role === "source"),
    );
    const containment = profile.relationTypes.filter((r) => r.hierarchy !== undefined);
    const refRels = profile.relationTypes.filter(
      (r) => r.hierarchy === undefined && r.roles.some((role) => role.role === "holder"),
    );
    expect(k3).toHaveLength(4);
    expect(containment).toHaveLength(85);
    expect(refRels).toHaveLength(7);

    // §3.11: container and foldable are not set yet on any entity type.
    for (const entity of profile.entityTypes) {
      expect(entity.container).toBeUndefined();
      expect(entity.foldable).toBeUndefined();
    }
  });

  it("validates cleanly with diagram-core validateProfile (X-3) and has no struct or date", () => {
    expect(validateProfile(profile, "scoped-constraints@1")).toEqual([]);
    expect(validateProfile(profile, "legacy-constraints@1")).toEqual([]);

    const profileV1: Profile = generateProfile(descriptor, tables, "bpmn@1");
    expect(profileV1.id).toBe("bpmn@1");
    expect(profileV1.version).toBe(1);
    expect(validateProfile(profileV1, "scoped-constraints@1")).toEqual([]);

    const row = bindingRowFor(profile, "scoped-constraints@1");
    expect(row).toEqual({
      profileId: "bpmn@2",
      profilePin: {
        id: "bpmn@2",
        version: 2,
        contentDigest: "c03a1571360e3bc5502b3569a644412fbb6469e92eaa70ccad50b29873a22547",
      },
      declarationAdapter: "scoped-constraints@1",
    });

    const registry = createProfileRegistry([profile, profileV1]);
    const docV2: SemanticDocument = {
      documentId: documentRef("Defs_1"),
      schemaVersion: { major: 1, minor: 1 },
      revision: 0,
      profileRefs: ["bpmn@2"],
      typeDefinitions: {},
      entities: {
        "entity:Defs_1": {
          id: entityRef("Defs_1"),
          profile: "bpmn@2",
          type: "bpmn:Definitions",
          attributes: { targetNamespace: { kind: "text", value: "urn:test" } },
        },
      },
      relations: {},
      ports: {},
      resources: {},
      extensions: [],
    };
    expect(validateDocument(docV2, {
      registry,
      bindings: { schemaVersion: "1", rows: [row] },
    })).toEqual([]);

    const docV1: SemanticDocument = {
      ...docV2,
      profileRefs: ["bpmn@1"],
      entities: {
        "entity:Defs_1": { ...docV2.entities["entity:Defs_1"]!, profile: "bpmn@1" },
      },
    };
    const v1Diags = validateDocument(docV1, {
      registry,
      bindings: { schemaVersion: "1", rows: [bindingRowFor(profileV1, "scoped-constraints@1")] },
    });
    expect(v1Diags.map((d) => d.code)).toEqual(["type-definition-conflict"]);

    const allSchemas: AttributeSchema[] = [
      ...profile.entityTypes.flatMap((t) => t.attributes),
      ...profile.portTypes.flatMap((t) => t.attributes ?? []),
      ...profile.relationTypes.flatMap((t) => t.attributes ?? []),
    ];
    const attrKinds: Record<string, number> = {};
    for (const schema of allSchemas) {
      expect(schema.kind).not.toBe("struct");
      expect(schema.kind).not.toBe("date");
      if (schema.kind === "collection") {
        expect(schema.item.kind).not.toBe("struct");
        expect(schema.item.kind).not.toBe("date");
        const key = `collection<${schema.item.kind}>`;
        attrKinds[key] = (attrKinds[key] ?? 0) + 1;
      } else {
        attrKinds[schema.kind] = (attrKinds[schema.kind] ?? 0) + 1;
      }
    }
    expect(attrKinds).toEqual({
      text: 69,
      reference: 52,
      "collection<reference>": 24,
      enum: 9,
      boolean: 23,
      quantity: 98,
    });
  });

  it("is pure and deterministic without mutating inputs or post-resolution profiles", () => {
    const descSnap = structuredClone(descriptor);
    const tablesSnap = structuredClone(tables);
    const pA = generateProfile(descriptor, tables);
    const pB = generateProfile(descriptor, tables, undefined);
    expect(pA).toEqual(pB);
    expect(descriptor).toEqual(descSnap);
    expect(tables).toEqual(tablesSnap);

    // Build a separate profile to change notes; verify digest and resolver stability.
    const withExtraNote: Profile = { ...pA, notes: [...pA.notes, "extra-note"] };
    expect(bindingRowFor(withExtraNote, "scoped-constraints@1").profilePin.contentDigest).toBe(
      bindingRowFor(pA, "scoped-constraints@1").profilePin.contentDigest,
    );
    const emptyDoc: SemanticDocument = {
      documentId: documentRef("D1"),
      schemaVersion: { major: 1, minor: 1 },
      revision: 0,
      profileRefs: ["bpmn@2"],
      typeDefinitions: {},
      entities: {},
      relations: {},
      ports: {},
      resources: {},
      extensions: [],
    };
    const resolver = createTypeResolver(emptyDoc);
    const resA = resolver.resolve(pA, "bpmn:UserTask");
    expect(resA.ok).toBe(true);
    if (resA.ok) {
      expect(resA.resolved.ancestry).toEqual([
        "bpmn:UserTask",
        "bpmn:Task",
        "bpmn:InteractionNode",
        "bpmn:Activity",
        "bpmn:FlowNode",
        "bpmn:FlowElement",
        "bpmn:BaseElement",
      ]);
    }
  });

  it("satisfies forward and reverse B-T bijection for all 137 types, 9 enums, and every slot", () => {
    const entityMap = new Map(profile.entityTypes.map((t) => [t.id, t]));
    const portMap = new Map(profile.portTypes.map((t) => [t.id, t]));
    const relMap = new Map(profile.relationTypes.map((t) => [t.id, t]));
    const descTypes = new Map(descriptor.types.map((t) => [t.name, t]));
    const outSet = new Set(tables.tiers.out);
    const k2Set = new Set(tables.classes.classes["K-2"]);
    const k3Set = new Set(tables.classes.classes["K-3"]);
    const exclGlobal = new Set(tables.excluded.global.map((e) => e.slot));
    const exclPerType = new Set(tables.excluded.perType.map((e) => `${e.type}|${e.slot}`));
    const usableReq = new Set(
      tables.requiredSlots.requiredSlots.filter((r) => r.usable).map((r) => r.slotId),
    );
    const outReq = new Set(
      tables.requiredSlots.requiredSlots.filter((r) => !r.usable).map((r) => r.slotId),
    );
    const usableTypes = descriptor.types.filter((t) => !t.isAbstract && !outSet.has(t.name));
    const classOf = new Map<string, string>();
    for (const [cls, names] of Object.entries(tables.classes.classes)) {
      for (const n of names) classOf.set(n, cls);
    }
    const kindOf = (n: string): EndpointTargetKind => {
      const k = classOf.get(n);
      return k === "K-2" ? "port" : k === "K-3" ? "relation" : "entity";
    };
    const kindsOf = (list: readonly DescriptorType[]): EndpointTargetKind[] =>
      KINDS.filter((k) => list.some((u) => kindOf(u.name) === k));
    const usableSub = (tName: string): DescriptorType[] =>
      tName === "Element" ? usableTypes : usableTypes.filter((u) => isSubtypeOf(descriptor, u.name, tName));

    const expectedAttrFor = (declType: string, p: DescriptorProperty): AttributeSchema | undefined => {
      const slotId = `${declType}.${p.name}`;
      if (p.isVirtual || p.isId || exclGlobal.has(slotId)
        || (declType === "FlowNode" && (p.name === "incoming" || p.name === "outgoing"))) return undefined;
      const req = usableReq.has(slotId) ? { required: true as const } : {};
      if (p.type === "String") return { name: p.name, kind: "text", ...req };
      if (p.type === "Boolean") return { name: p.name, kind: "boolean", ...req };
      if (p.type === "Integer") return { name: p.name, kind: "quantity", units: ["unit"], integer: true, ...req };
      const enumVals = EXPECTED_ENUMS[p.type];
      if (enumVals) return { name: p.name, kind: "enum", values: [...enumVals], ...req };
      if (!p.isReference || (k3Set.has(declType) && (p.name === "sourceRef" || p.name === "targetRef"))) {
        return undefined;
      }
      const sub = usableSub(p.type);
      const kinds = kindsOf(sub);
      if (kinds.length !== 1) return undefined;
      const ref = {
        kind: "reference" as const,
        refKind: kinds[0]!,
        ...(kinds[0] === "entity"
          ? (p.type !== "Element" ? { targetTypes: [`bpmn:${p.type}`] } : {})
          : { targetTypes: sub.map((u) => `bpmn:${u.name}`) }),
      };
      return p.isMany
        ? { name: p.name, kind: "collection", item: ref, maxItems: 10000, ...req }
        : { name: p.name, ...ref, ...req };
    };

    const expectedIndex: AttributeSchema = {
      name: "index",
      kind: "quantity",
      required: true,
      units: ["unit"],
      integer: true,
      min: 0,
    };

    // 1. Type bijection in both directions (137 = 131 + 2 + 4).
    const k3Ids = new Set(tables.classes.classes["K-3"].map((n) => `bpmn:${n}`));
    for (const t of descriptor.types) {
      const qid = `bpmn:${t.name}`;
      if (k2Set.has(t.name)) {
        expect(portMap.has(qid), qid).toBe(true);
        expect(entityMap.has(qid), qid).toBe(false);
        expect(relMap.has(qid), qid).toBe(false);
      } else if (k3Set.has(t.name)) {
        expect(relMap.has(qid), qid).toBe(true);
        expect(entityMap.has(qid), qid).toBe(false);
        expect(portMap.has(qid), qid).toBe(false);
      } else {
        const ent = entityMap.get(qid);
        expect(ent, qid).toBeDefined();
        expect(portMap.has(qid), qid).toBe(false);
        expect(relMap.has(qid), qid).toBe(false);
        expect(ent!.label).toBe(t.name);
        expect(ent!.abstract).toBe(t.isAbstract || outSet.has(t.name) ? true : undefined);
        expect(ent!.supertypes).toEqual(
          t.superClass?.length ? t.superClass.map((s) => `bpmn:${s}`) : undefined,
        );
      }
    }

    // 2. Enumeration bijection against literal EXPECTED_ENUMS map (all 9 enumerations).
    const seenEnums = new Set<string>();
    const allAttrs: { owner: string; schema: AttributeSchema }[] = [
      ...profile.entityTypes.flatMap((t) => t.attributes.map((s) => ({ owner: t.id, schema: s }))),
      ...profile.portTypes.flatMap((t) => (t.attributes ?? []).map((s) => ({ owner: t.id, schema: s }))),
      ...profile.relationTypes.flatMap((t) => (t.attributes ?? []).map((s) => ({ owner: t.id, schema: s }))),
    ];
    for (const { owner, schema } of allAttrs) {
      if (schema.kind !== "enum") continue;
      const declType = descTypes.get(owner.slice("bpmn:".length));
      const slot = declType
        ? flattenTypeSlots(descriptor, declType.name).find((p) => p.name === schema.name)
        : undefined;
      expect(slot, `${owner}.${schema.name}`).toBeDefined();
      expect(EXPECTED_ENUMS[slot!.type], slot!.type).toBeDefined();
      expect(schema.values).toEqual(EXPECTED_ENUMS[slot!.type]);
      seenEnums.add(slot!.type);
    }
    expect(seenEnums.size).toBe(9);
    expect([...seenEnums].sort()).toEqual(Object.keys(EXPECTED_ENUMS).sort());

    // 3. Port types & all 4 K-3 relation types flattened attributes and roles as literals.
    expect(portMap.get("bpmn:DataInput")).toEqual({
      id: "bpmn:DataInput",
      label: "DataInput",
      directions: ["in"],
      attributes: [
        { name: "itemSubjectRef", kind: "reference", refKind: "entity", targetTypes: ["bpmn:ItemDefinition"] },
        { name: "name", kind: "text" },
        { name: "isCollection", kind: "boolean" },
      ],
    });
    expect(portMap.get("bpmn:DataOutput")).toEqual({
      id: "bpmn:DataOutput",
      label: "DataOutput",
      directions: ["out"],
      attributes: [
        { name: "itemSubjectRef", kind: "reference", refKind: "entity", targetTypes: ["bpmn:ItemDefinition"] },
        { name: "name", kind: "text" },
        { name: "isCollection", kind: "boolean" },
      ],
    });
    expect(relMap.get("bpmn:SequenceFlow")).toEqual({
      id: "bpmn:SequenceFlow",
      label: "SequenceFlow",
      direction: "directed",
      roles: [
        { role: "source", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["bpmn:FlowNode"] },
        { role: "target", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["bpmn:FlowNode"] },
      ],
      attributes: [
        { name: "name", kind: "text" },
        {
          name: "categoryValueRef",
          kind: "collection",
          item: { kind: "reference", refKind: "entity", targetTypes: ["bpmn:CategoryValue"] },
          maxItems: 10000,
        },
        { name: "isImmediate", kind: "boolean" },
      ],
    });
    expect(relMap.get("bpmn:MessageFlow")).toEqual({
      id: "bpmn:MessageFlow",
      label: "MessageFlow",
      direction: "directed",
      roles: [
        { role: "source", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["bpmn:InteractionNode"] },
        { role: "target", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["bpmn:InteractionNode"] },
      ],
      attributes: [
        { name: "name", kind: "text" },
        { name: "messageRef", kind: "reference", refKind: "entity", targetTypes: ["bpmn:Message"] },
      ],
    });
    expect(relMap.get("bpmn:ConversationLink")).toEqual({
      id: "bpmn:ConversationLink",
      label: "ConversationLink",
      direction: "directed",
      roles: [
        { role: "source", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["bpmn:InteractionNode"] },
        { role: "target", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["bpmn:InteractionNode"] },
      ],
      attributes: [{ name: "name", kind: "text" }],
    });
    expect(relMap.get("bpmn:Association")).toEqual({
      id: "bpmn:Association",
      label: "Association",
      direction: "directed",
      roles: [
        {
          role: "source",
          cardinality: { min: 1, max: 1 },
          targets: ["entity", "port", "relation"],
          entityTypes: ["bpmn:BaseElement"],
        },
        {
          role: "target",
          cardinality: { min: 1, max: 1 },
          targets: ["entity", "port", "relation"],
          entityTypes: ["bpmn:BaseElement"],
        },
      ],
      attributes: [
        { name: "associationDirection", kind: "enum", values: ["None", "One", "Both"] },
      ],
    });

    // 4. Forward per-slot carrier bijection (including childRole, holder/referent, and exact attribute schemas).
    for (const ut of usableTypes) {
      const flat = flattenTypeSlots(descriptor, ut.name);
      for (const s of flat) {
        const slotId = `${s.declaringType}.${s.name}`;
        if (s.isVirtual || exclGlobal.has(slotId) || exclPerType.has(`${ut.name}|${slotId}`)) {
          const contRel = relMap.get(`bpmn:${slotId}`);
          if (contRel && exclPerType.has(`${ut.name}|${slotId}`)) {
            const pRole = contRel.roles.find((r) => r.role === "parent")!;
            expect(pRole.entityTypes!.includes(`bpmn:${ut.name}`)).toBe(false);
          }
          continue;
        }
        if (s.isId || (s.declaringType === "FlowNode" && (s.name === "incoming" || s.name === "outgoing"))) {
          const holderEnt = entityMap.get(`bpmn:${s.declaringType}`);
          expect(holderEnt?.attributes.some((a) => a.name === s.name)).toBe(false);
          continue;
        }
        const isScalar = SCALAR_TYPES.has(s.type) || s.type in EXPECTED_ENUMS;
        if (!isScalar && !s.isReference) {
          const r = relMap.get(`bpmn:${slotId}`);
          expect(r, slotId).toBeDefined();
          expect(r!.direction).toBe("directed");
          expect(r!.hierarchy).toEqual({
            id: "bpmn:containment",
            shape: "tree",
            parentRole: "parent",
            childRole: "child",
          });
          expect(r!.attributes).toEqual([expectedIndex]);
          const parentRole = r!.roles.find((role) => role.role === "parent")!;
          const childRole = r!.roles.find((role) => role.role === "child")!;
          expect(parentRole.cardinality).toEqual({ min: 1, max: 1 });
          expect(parentRole.targets.includes(kindOf(ut.name))).toBe(true);
          if (kindOf(ut.name) === "entity" && parentRole.entityTypes) {
            const validParent = parentRole.entityTypes.some((et) =>
              isSubtypeOf(descriptor, ut.name, et.slice("bpmn:".length)),
            );
            expect(validParent, `${ut.name} in ${slotId}`).toBe(true);
          }
          const expChildKinds = kindsOf(usableSub(s.type));
          expect(childRole).toEqual({
            role: "child",
            cardinality: { min: 1, max: 1 },
            targets: expChildKinds,
            ...(expChildKinds.includes("entity") ? { entityTypes: [`bpmn:${s.type}`] } : {}),
          });
          continue;
        }
        if (s.isReference) {
          const targets = usableSub(s.type);
          const kinds = kindsOf(targets);
          if (k3Set.has(ut.name) && (s.name === "sourceRef" || s.name === "targetRef")) {
            const r = relMap.get(`bpmn:${ut.name}`)!;
            const roleName = s.name === "sourceRef" ? "source" : "target";
            expect(r.roles.find((role) => role.role === roleName)).toEqual({
              role: roleName,
              cardinality: { min: 1, max: 1 },
              targets: kinds,
              ...(kinds.includes("entity") && s.type !== "Element" ? { entityTypes: [`bpmn:${s.type}`] } : {}),
            });
            continue;
          }
          if (kinds.length > 1) {
            const r = relMap.get(`bpmn:${slotId}`);
            expect(r, slotId).toBeDefined();
            expect(r!.direction).toBe("directed");
            expect(r!.hierarchy).toBeUndefined();
            expect(r!.attributes).toEqual([expectedIndex]);
            const holderRole = r!.roles.find((role) => role.role === "holder")!;
            const referentRole = r!.roles.find((role) => role.role === "referent")!;
            expect(holderRole.cardinality).toEqual({ min: 1, max: 1 });
            expect(holderRole.targets.includes(kindOf(ut.name))).toBe(true);
            if (kindOf(ut.name) === "entity" && holderRole.entityTypes) {
              expect(holderRole.entityTypes.some((et) =>
                isSubtypeOf(descriptor, ut.name, et.slice("bpmn:".length)),
              )).toBe(true);
            }
            expect(referentRole).toEqual({
              role: "referent",
              cardinality: { min: 1, max: 1 },
              targets: kinds,
              ...(kinds.includes("entity") && s.type !== "Element" ? { entityTypes: [`bpmn:${s.type}`] } : {}),
            });
            continue;
          }
        }
        const holder = k2Set.has(ut.name)
          ? portMap.get(`bpmn:${ut.name}`)!
          : k3Set.has(ut.name)
            ? relMap.get(`bpmn:${ut.name}`)!
            : entityMap.get(`bpmn:${s.declaringType}`)!;
        const attr = (holder.attributes ?? []).find((a) => a.name === s.name);
        expect(attr, `${ut.name}:${slotId}`).toEqual(expectedAttrFor(s.declaringType, s));
      }
    }

    // 4b. Reverse bijection: every entity, port, relation, and declared attribute maps back to descriptor slots.
    for (const ent of profile.entityTypes) {
      const tName = ent.id.slice("bpmn:".length);
      const dt = descTypes.get(tName);
      expect(dt, ent.id).toBeDefined();
      expect(k2Set.has(tName) || k3Set.has(tName), ent.id).toBe(false);
      for (const attr of ent.attributes) {
        const prop = dt!.properties?.find((p) => p.name === attr.name);
        expect(prop, `${ent.id}.${attr.name}`).toBeDefined();
        expect(attr).toEqual(expectedAttrFor(tName, prop!));
      }
    }
    for (const port of profile.portTypes) {
      const tName = port.id.slice("bpmn:".length);
      expect(k2Set.has(tName), port.id).toBe(true);
      const flat = flattenTypeSlots(descriptor, tName);
      for (const attr of port.attributes ?? []) {
        const slot = flat.find((s) => s.name === attr.name);
        expect(slot, `${port.id}.${attr.name}`).toBeDefined();
        expect(attr).toEqual(expectedAttrFor(slot!.declaringType, slot!));
      }
    }
    for (const rel of profile.relationTypes) {
      if (k3Ids.has(rel.id)) {
        const tName = rel.id.slice("bpmn:".length);
        expect(k3Set.has(tName), rel.id).toBe(true);
        const flat = flattenTypeSlots(descriptor, tName);
        for (const attr of rel.attributes ?? []) {
          const slot = flat.find((s) => s.name === attr.name);
          expect(slot, `${rel.id}.${attr.name}`).toBeDefined();
          expect(slot!.name).not.toBe("sourceRef");
          expect(slot!.name).not.toBe("targetRef");
          expect(attr).toEqual(expectedAttrFor(slot!.declaringType, slot!));
        }
      } else {
        const raw = rel.id.slice("bpmn:".length);
        const dot = raw.indexOf(".");
        expect(dot).toBeGreaterThan(0);
        const declName = raw.slice(0, dot);
        const propName = raw.slice(dot + 1);
        const prop = descTypes.get(declName)?.properties?.find((p) => p.name === propName);
        expect(prop, rel.id).toBeDefined();
        expect(prop!.isVirtual, rel.id).toBeFalsy();
        expect(exclGlobal.has(raw), rel.id).toBe(false);
        expect(prop!.isId, rel.id).toBeFalsy();
        expect(declName === "FlowNode" && (propName === "incoming" || propName === "outgoing")).toBe(false);
        expect(SCALAR_TYPES.has(prop!.type) || prop!.type in EXPECTED_ENUMS).toBe(false);
        expect(k3Set.has(declName) && (propName === "sourceRef" || propName === "targetRef")).toBe(false);
        expect(rel.attributes).toEqual([expectedIndex]);
        if (rel.hierarchy !== undefined) {
          expect(prop!.isReference, rel.id).toBeFalsy();
        } else {
          expect(prop!.isReference, rel.id).toBe(true);
          expect(kindsOf(usableSub(prop!.type)).length, rel.id).toBeGreaterThan(1);
        }
      }
    }

    // 5. Special cases & symmetric pairs: per-type exclusion, G-9 replaces, out-tier required,
    // Element/multi-kind refRels, Integer, port/relation refs, non-entity containment parents/children.
    const docParent = relMap.get("bpmn:BaseElement.documentation")!.roles.find((r) => r.role === "parent")!;
    expect(docParent.targets).toEqual(["entity", "port", "relation"]);
    expect(docParent.entityTypes).toHaveLength(98);
    expect(docParent.entityTypes!.includes("bpmn:Definitions")).toBe(false);
    expect(docParent.entityTypes!.includes("bpmn:Documentation")).toBe(false);

    const fecFlow = relMap.get("bpmn:FlowElementsContainer.flowElements")!;
    expect(fecFlow.roles.find((r) => r.role === "parent")!.entityTypes).toEqual([
      "bpmn:SubProcess",
      "bpmn:AdHocSubProcess",
      "bpmn:Transaction",
    ]);
    expect(relMap.get("bpmn:Process.flowElements")!.roles.find((r) => r.role === "parent")!.entityTypes)
      .toEqual(["bpmn:Process"]);

    expect(relMap.get("bpmn:SequenceFlow.conditionExpression")!.roles).toEqual([
      { role: "parent", cardinality: { min: 1, max: 1 }, targets: ["relation"] },
      { role: "child", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["bpmn:Expression"] },
    ]);
    expect(relMap.get("bpmn:Collaboration.messageFlows")!.roles).toEqual([
      { role: "parent", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["bpmn:Collaboration"] },
      { role: "child", cardinality: { min: 1, max: 1 }, targets: ["relation"] },
    ]);
    expect(relMap.get("bpmn:ThrowEvent.dataInputs")!.roles).toEqual([
      { role: "parent", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["bpmn:ThrowEvent"] },
      { role: "child", cardinality: { min: 1, max: 1 }, targets: ["port"] },
    ]);
    expect(relMap.get("bpmn:ItemAwareElement.dataState")!.roles).toEqual([
      {
        role: "parent",
        cardinality: { min: 1, max: 1 },
        targets: ["entity", "port"],
        entityTypes: ["bpmn:ItemAwareElement"],
      },
      { role: "child", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["bpmn:DataState"] },
    ]);

    for (const slotName of ["bpmn:Relationship.source", "bpmn:Relationship.target"]) {
      expect(relMap.get(slotName)!.roles).toEqual([
        { role: "holder", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["bpmn:Relationship"] },
        { role: "referent", cardinality: { min: 1, max: 1 }, targets: ["entity", "port", "relation"] },
      ]);
    }
    for (const slotName of ["bpmn:DataAssociation.sourceRef", "bpmn:DataAssociation.targetRef"]) {
      expect(relMap.get(slotName)!.roles).toEqual([
        { role: "holder", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["bpmn:DataAssociation"] },
        {
          role: "referent",
          cardinality: { min: 1, max: 1 },
          targets: ["entity", "port"],
          entityTypes: ["bpmn:ItemAwareElement"],
        },
      ]);
    }
    expect(relMap.get("bpmn:Lane.partitionElementRef")!.roles).toEqual([
      { role: "holder", cardinality: { min: 1, max: 1 }, targets: ["entity"], entityTypes: ["bpmn:Lane"] },
      {
        role: "referent",
        cardinality: { min: 1, max: 1 },
        targets: ["entity", "port", "relation"],
        entityTypes: ["bpmn:BaseElement"],
      },
    ]);
    for (const slotName of [
      "bpmn:MultiInstanceLoopCharacteristics.loopDataInputRef",
      "bpmn:MultiInstanceLoopCharacteristics.loopDataOutputRef",
    ]) {
      expect(relMap.get(slotName)!.roles).toEqual([
        {
          role: "holder",
          cardinality: { min: 1, max: 1 },
          targets: ["entity"],
          entityTypes: ["bpmn:MultiInstanceLoopCharacteristics"],
        },
        {
          role: "referent",
          cardinality: { min: 1, max: 1 },
          targets: ["entity", "port"],
          entityTypes: ["bpmn:ItemAwareElement"],
        },
      ]);
    }

    expect(entityMap.get("bpmn:Definitions")!.attributes.find((a) => a.name === "targetNamespace"))
      .toEqual({ name: "targetNamespace", kind: "text", required: true });
    expect(entityMap.get("bpmn:Definitions")!.attributes.find((a) => a.name === "name"))
      .toEqual({ name: "name", kind: "text" });
    expect(entityMap.get("bpmn:ParticipantMultiplicity")!.attributes).toEqual([
      { name: "minimum", kind: "quantity", units: ["unit"], integer: true },
      { name: "maximum", kind: "quantity", units: ["unit"], integer: true },
    ]);
    expect(entityMap.get("bpmn:InputSet")!.attributes.find((a) => a.name === "dataInputRefs")).toEqual({
      name: "dataInputRefs",
      kind: "collection",
      item: { kind: "reference", refKind: "port", targetTypes: ["bpmn:DataInput"] },
      maxItems: 10000,
    });
    expect(entityMap.get("bpmn:OutputSet")!.attributes.find((a) => a.name === "dataOutputRefs")).toEqual({
      name: "dataOutputRefs",
      kind: "collection",
      item: { kind: "reference", refKind: "port", targetTypes: ["bpmn:DataOutput"] },
      maxItems: 10000,
    });
    expect(entityMap.get("bpmn:MessageFlowAssociation")!.attributes.find((a) => a.name === "innerMessageFlowRef"))
      .toEqual({
        name: "innerMessageFlowRef",
        kind: "reference",
        refKind: "relation",
        targetTypes: ["bpmn:MessageFlow"],
        required: true,
      });

    // Tier-out required slots must NOT have required: true.
    for (const slotId of outReq) {
      const [decl, prop] = slotId.split(".") as [string, string];
      const attr = entityMap.get(`bpmn:${decl}`)?.attributes.find((a) => a.name === prop);
      if (attr) expect(attr.required, slotId).toBeUndefined();
    }
    // Unused containment / out refRel / excluded / derived slots must NOT exist as relationTypes.
    for (const absRel of [
      "bpmn:ExtensionDefinition.extensionAttributeDefinitions",
      "bpmn:ExtensionElements.values",
      "bpmn:ExtensionElements.valueRef",
      "bpmn:ChoreographyActivity.correlationKeys",
      "bpmn:CallChoreography.participantAssociations",
      "bpmn:SubChoreography.artifacts",
      "bpmn:Activity.boundaryEventRefs",
      "bpmn:Lane.partitionElement",
      "bpmn:Collaboration.choreographyRef",
      "bpmn:FlowNode.incoming",
      "bpmn:FlowNode.outgoing",
    ]) {
      expect(relMap.has(absRel), absRel).toBe(false);
    }
    // Descriptor defaults are NOT stored on attribute schemas (N-1).
    for (const { schema } of allAttrs) {
      expect("default" in schema).toBe(false);
    }
  });

  it("handles synthetic fixtures, M1 validateProfile/validateDocument, and kills m2 survivors", () => {
    const base = makeMinimalInputs();
    const defProf: Profile = generateProfile(base.descriptor, base.tables);
    expect(defProf.id).toBe("bpmn@2");
    expect(defProf.constraints).toEqual([]);
    expect(validateProfile(defProf, "scoped-constraints@1")).toEqual([]);
    expect(generateProfile(base.descriptor, base.tables, undefined).id).toBe("bpmn@2");

    // m2 (CM10, CM24): non-default profileId with ., _, - reflected in id, name, version, and notes.
    const alt: Profile = generateProfile(base.descriptor, base.tables, "alt_v1.0-rc@9");
    expect(alt.id).toBe("alt_v1.0-rc@9");
    expect(alt.name).toBe("alt_v1.0-rc");
    expect(alt.version).toBe(9);
    expect(alt.notes).toEqual([
      "descriptor:bpmn-moddle@10.3.1:2c117c6928ba7c37e075d3a2684ea897f8b10fac68c3255fcb78dbecff12e308",
      "schema:omg-bpmn@2010-05-01:5c416ff8517768ed041832378b0ecd8b61a9276b5bf8c5e265b13d35f51fd712",
      "tiers:core=1,extended=0,out=0",
      "excluded:global=0,perType=0",
      "ruleSheet:alt_v1.0-rc@9/rules/1",
    ]);
    expect(validateProfile(alt, "scoped-constraints@1")).toEqual([]);

    // Optional fields: absent vs undefined vs empty [] vs non-default prefix / prototype-named enum
    const noOpt = makeMinimalInputs({
      descriptor: { types: [{ name: "Leaf" }] },
      tables: {
        tiers: { core: ["Leaf"], extended: [], out: [] },
        classes: { classes: { "K-1": ["Leaf"], "K-2": [], "K-3": [], "K-4": [] } },
        requiredSlots: { requiredSlots: [] },
      },
    });
    const noOptProf: Profile = generateProfile(noOpt.descriptor, noOpt.tables);
    expect(noOptProf.entityTypes).toEqual([{ id: "bpmn:Leaf", label: "Leaf", attributes: [] }]);
    expect(validateProfile(noOptProf, "scoped-constraints@1")).toEqual([]);

    const withUndef = makeMinimalInputs({
      descriptor: {
        types: [
          {
            name: "Leaf",
            isAbstract: undefined,
            superClass: undefined,
            properties: undefined,
          } as unknown as DescriptorType,
        ],
      },
      tables: {
        tiers: { core: ["Leaf"], extended: [], out: [] },
        classes: { classes: { "K-1": ["Leaf"], "K-2": [], "K-3": [], "K-4": [] } },
        requiredSlots: { requiredSlots: [] },
      },
    });
    const withUndefProf: Profile = generateProfile(withUndef.descriptor, withUndef.tables);
    expect(withUndefProf.entityTypes).toEqual([{ id: "bpmn:Leaf", label: "Leaf", attributes: [] }]);
    expect(validateProfile(withUndefProf, "scoped-constraints@1")).toEqual([]);

    // m2 (CM12, CM14, CM18), m1 #7 (custom prefix), M1 (entity-only Element ref + validateDocument)
    const customPrefixAndSlots = makeMinimalInputs({
      descriptor: {
        prefix: "acme",
        enumerations: [{ name: "toString", literalValues: [{ name: "X" }] }],
        types: [
          {
            name: "Base",
            isAbstract: true,
            properties: [{ name: "id", type: "String", isAttr: true, isId: true }],
          },
          {
            name: "Item",
            isAbstract: false,
            superClass: [],
            properties: [
              { name: "label", type: "String", isAttr: true, isId: false, isVirtual: false },
              { name: "protoEnum", type: "toString", isAttr: true },
              { name: "incoming", type: "String", isAttr: true },
              { name: "outgoing", type: "String", isAttr: true },
              { name: "sourceRef", type: "Item", isReference: true },
              { name: "targetRef", type: "Item", isReference: true },
              { name: "anyRef", type: "Element", isReference: true },
              { name: "peers", type: "Item", isReference: true, isMany: true },
              { name: "virt", type: "String", isVirtual: true },
              { name: "virtReal", type: "Real", isVirtual: true },
              { name: "virtCont", type: "Item", isVirtual: true },
              { name: "nested", type: "Child", isReference: false },
            ],
          },
          {
            name: "Child",
            superClass: ["Base"],
            properties: [{ name: "outOnly", type: "String" }],
          },
        ],
      },
      tables: {
        tiers: { core: ["Item"], extended: [], out: ["Child"] },
        classes: { classes: { "K-1": ["Item", "Child"], "K-2": [], "K-3": [], "K-4": [] } },
        requiredSlots: {
          requiredSlots: [
            { slotId: "Item.label", usable: true },
            { slotId: "Child.outOnly", usable: false },
          ],
        },
      },
    });
    const customProf: Profile = generateProfile(
      customPrefixAndSlots.descriptor,
      customPrefixAndSlots.tables,
    );
    expect(validateProfile(customProf, "scoped-constraints@1")).toEqual([]);
    expect(customProf.constraints).toEqual([]);
    expect(customProf.entityTypes.find((t) => t.id === "acme:Item")).toEqual({
      id: "acme:Item",
      label: "Item",
      attributes: [
        { name: "label", kind: "text", required: true },
        { name: "protoEnum", kind: "enum", values: ["X"] },
        { name: "incoming", kind: "text" },
        { name: "outgoing", kind: "text" },
        { name: "sourceRef", kind: "reference", refKind: "entity", targetTypes: ["acme:Item"] },
        { name: "targetRef", kind: "reference", refKind: "entity", targetTypes: ["acme:Item"] },
        { name: "anyRef", kind: "reference", refKind: "entity" },
        {
          name: "peers",
          kind: "collection",
          item: { kind: "reference", refKind: "entity", targetTypes: ["acme:Item"] },
          maxItems: 10000,
        },
      ],
    });
    expect(customProf.entityTypes.find((t) => t.id === "acme:Child")).toEqual({
      id: "acme:Child",
      label: "Child",
      abstract: true,
      supertypes: ["acme:Base"],
      attributes: [{ name: "outOnly", kind: "text" }],
    });
    expect(customProf.relationTypes).toEqual([]);

    // M1: entity-only Element reference validates in validateDocument.
    const elDoc: SemanticDocument = {
      documentId: documentRef("ElDoc"),
      schemaVersion: { major: 1, minor: 1 },
      revision: 0,
      profileRefs: ["bpmn@2"],
      typeDefinitions: {},
      entities: {
        "entity:I1": {
          id: entityRef("I1"),
          profile: "bpmn@2",
          type: "acme:Item",
          attributes: {
            label: { kind: "text", value: "one" },
            anyRef: { kind: "reference", value: "entity:I2" },
          },
        },
        "entity:I2": {
          id: entityRef("I2"),
          profile: "bpmn@2",
          type: "acme:Item",
          attributes: { label: { kind: "text", value: "two" } },
        },
      },
      relations: {},
      ports: {},
      resources: {},
      extensions: [],
    };
    expect(validateDocument(elDoc, {
      registry: createProfileRegistry([customProf]),
      bindings: { schemaVersion: "1", rows: [bindingRowFor(customProf, "scoped-constraints@1")] },
    })).toEqual([]);

    // Multi-kind reference relation with ZERO containment relations emits empty constraints and validates cleanly.
    const refRelOnly = makeMinimalInputs({
      descriptor: {
        enumerations: [],
        types: [
          {
            name: "DataInput",
            properties: [{ name: "id", type: "String", isId: true }],
          },
          {
            name: "Holder",
            properties: [
              { name: "id", type: "String", isId: true },
              { name: "anyRef", type: "Element", isReference: true },
            ],
          },
        ],
      },
      tables: {
        tiers: { core: ["DataInput", "Holder"], extended: [], out: [] },
        classes: { classes: { "K-1": ["Holder"], "K-2": ["DataInput"], "K-3": [], "K-4": [] } },
        requiredSlots: { requiredSlots: [] },
      },
    });
    const refRelProf: Profile = generateProfile(refRelOnly.descriptor, refRelOnly.tables);
    expect(refRelProf.constraints).toEqual([]);
    expect(refRelProf.relationTypes.map((r) => r.id)).toEqual(["bpmn:Holder.anyRef"]);
    expect(validateProfile(refRelProf, "scoped-constraints@1")).toEqual([]);

    // Containment relation whose only holder is excluded via perType is omitted without failing validateProfile.
    const allExcludedHolder = makeMinimalInputs({
      descriptor: {
        enumerations: [],
        types: [
          { name: "Child" },
          { name: "Holder", properties: [{ name: "child", type: "Child" }] },
        ],
      },
      tables: {
        tiers: { core: ["Child", "Holder"], extended: [], out: [] },
        classes: { classes: { "K-1": [], "K-2": [], "K-3": [], "K-4": ["Child", "Holder"] } },
        excluded: { global: [], perType: [{ type: "Holder", slot: "Holder.child" }] },
        requiredSlots: { requiredSlots: [] },
      },
    });
    const exclProf: Profile = generateProfile(allExcludedHolder.descriptor, allExcludedHolder.tables);
    expect(exclProf.relationTypes).toEqual([]);
    expect(exclProf.constraints).toEqual([]);
    expect(validateProfile(exclProf, "scoped-constraints@1")).toEqual([]);
  });

  it("refuses port, K-3 endpoint, and perType exclusion defects symmetrically (m1 probes 3 & 7)", () => {
    const valid = makeMinimalInputs();
    expectCode(() => generateProfile(valid.descriptor, valid.tables, null as unknown as ProfileId),
      "INVALID_PROFILE_ID");
    expectCode(() => generateProfile(null as unknown as BpmnDescriptor, valid.tables), "INVALID_DESCRIPTOR");
    expectCode(() => generateProfile(valid.descriptor, null as unknown as BpmnProfileTables), "INVALID_TABLES");

    // K-2 unknown port direction (including prototype key "toString")
    for (const portName of ["CustomPort", "toString"]) {
      const badPort = makeMinimalInputs({
        descriptor: {
          types: [{ name: portName, properties: [{ name: "id", type: "String", isId: true }] }],
        },
        tables: {
          tiers: { core: [portName], extended: [], out: [] },
          classes: { classes: { "K-1": [], "K-2": [portName], "K-3": [], "K-4": [] } },
          requiredSlots: { requiredSlots: [] },
        },
      });
      expectCode(() => generateProfile(badPort.descriptor, badPort.tables), "UNKNOWN_PORT_DIRECTION");
    }

    // Symmetric K-3 endpoint defects (missing, isMany, non-ref, virtual, excluded.global, tier-out targets)
    const makeK3 = (
      flowProps: DescriptorProperty[],
      opts?: { outTypes?: string[]; globalExcl?: string[] },
    ) => makeMinimalInputs({
      descriptor: {
        types: [
          { name: "Node", properties: [{ name: "id", type: "String", isId: true }] },
          { name: "OutNode", properties: [{ name: "id", type: "String", isId: true }] },
          { name: "Flow", properties: [{ name: "id", type: "String", isId: true }, ...flowProps] },
        ],
      },
      tables: {
        tiers: { core: ["Node", "Flow"], extended: [], out: opts?.outTypes ?? ["OutNode"] },
        excluded: { global: (opts?.globalExcl ?? []).map((slot) => ({ slot })), perType: [] },
        classes: { classes: { "K-1": ["Node", "OutNode"], "K-2": [], "K-3": ["Flow"], "K-4": [] } },
        requiredSlots: { requiredSlots: [] },
      },
    });
    const k3Cases: { props: DescriptorProperty[]; globalExcl?: string[] }[] = [
      { props: [{ name: "targetRef", type: "Node", isReference: true }] },
      { props: [{ name: "sourceRef", type: "Node", isReference: true }] },
      {
        props: [
          { name: "sourceRef", type: "Node", isReference: true, isMany: true },
          { name: "targetRef", type: "Node", isReference: true },
        ],
      },
      {
        props: [
          { name: "sourceRef", type: "Node", isReference: true },
          { name: "targetRef", type: "Node", isReference: true, isMany: true },
        ],
      },
      {
        props: [
          { name: "sourceRef", type: "Node", isReference: false },
          { name: "targetRef", type: "Node", isReference: true },
        ],
      },
      {
        props: [
          { name: "sourceRef", type: "Node", isReference: true },
          { name: "targetRef", type: "Node", isReference: false },
        ],
      },
      {
        props: [
          { name: "sourceRef", type: "Node", isReference: true, isVirtual: true },
          { name: "targetRef", type: "Node", isReference: true },
        ],
      },
      {
        props: [
          { name: "sourceRef", type: "Node", isReference: true },
          { name: "targetRef", type: "Node", isReference: true, isVirtual: true },
        ],
      },
      {
        props: [
          { name: "sourceRef", type: "Node", isReference: true },
          { name: "targetRef", type: "Node", isReference: true },
        ],
        globalExcl: ["Flow.sourceRef"],
      },
      {
        props: [
          { name: "sourceRef", type: "Node", isReference: true },
          { name: "targetRef", type: "Node", isReference: true },
        ],
        globalExcl: ["Flow.targetRef"],
      },
      {
        props: [
          { name: "sourceRef", type: "OutNode", isReference: true },
          { name: "targetRef", type: "Node", isReference: true },
        ],
      },
      {
        props: [
          { name: "sourceRef", type: "Node", isReference: true },
          { name: "targetRef", type: "OutNode", isReference: true },
        ],
      },
    ];
    for (const c of k3Cases) {
      const m = makeK3(c.props, c.globalExcl ? { globalExcl: c.globalExcl } : undefined);
      expectCode(() => generateProfile(m.descriptor, m.tables), "MISSING_K3_ENDPOINT");
    }

    // m1 probe3: excluded.perType cannot target scalar attrs, ref attrs, unheld slots, or abstract/out holders
    for (const badPer of [
      { type: "Item", slot: "Item.label" },
      { type: "Item", slot: "Item.peerRef" },
    ]) {
      expectCode(() => generateProfile(valid.descriptor, {
        ...valid.tables,
        excluded: { global: [], perType: [badPer] },
      }), "INVALID_TABLES");
    }

    const perTypeMatrix = makeMinimalInputs({
      descriptor: {
        enumerations: [],
        types: [
          { name: "Child" },
          { name: "Base", isAbstract: true, properties: [{ name: "child", type: "Child" }] },
          { name: "Item", superClass: ["Base"] },
          { name: "OutItem", superClass: ["Base"] },
          { name: "Other" },
        ],
      },
      tables: {
        tiers: { core: ["Child", "Item", "Other"], extended: [], out: ["OutItem"] },
        classes: { classes: { "K-1": [], "K-2": [], "K-3": [], "K-4": ["Child", "Item", "OutItem", "Other"] } },
        requiredSlots: { requiredSlots: [] },
      },
    });
    for (const badPer of [
      { type: "Base", slot: "Base.child" },
      { type: "OutItem", slot: "Base.child" },
      { type: "Other", slot: "Base.child" },
    ]) {
      expectCode(() => generateProfile(perTypeMatrix.descriptor, {
        ...perTypeMatrix.tables,
        excluded: { global: [], perType: [badPer] },
      }), "INVALID_TABLES");
    }
  });
});
