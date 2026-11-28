import {
  createSubtypeLookup, flattenTypeSlots, type BpmnDescriptor, type DescriptorProperty, type DescriptorType,
} from "./descriptor.js";
import { BPMN_MODDLE_VERSION, OMG_BPMN_PINS_SHA256, RESOURCES_DIGEST } from "./pins.js";
import {
  failProfile, parseProfileId, type AttributeSchema, type BpmnProfileTables, type EndpointTargetKind,
  type EntityTypeDeclaration, type PortDirection, type PortTypeDeclaration, type Profile, type ProfileId,
  type RelationRoleDeclaration, type RelationTypeDeclaration,
} from "./profile-types.js";
import { prepareProfileInputs } from "./profile-validate.js";

export {
  BpmnProfileGenerationError, parseProfileId, type BpmnProfileErrorCode, type BpmnProfileTables,
  type ClassesTable, type Profile, type ProfileId, type RequiredSlotsTable,
} from "./profile-types.js";

const COLLECTION_MAX_ITEMS = 10_000;
const KINDS: readonly EndpointTargetKind[] = ["entity", "port", "relation"];
const PORT_DIRS = new Map<string, PortDirection>([["DataInput", "in"], ["DataOutput", "out"]]);
const SCALAR_ATTR = new Map<string, "text" | "boolean">([["String", "text"], ["Boolean", "boolean"]]);
const INDEX_ATTR: AttributeSchema = {
  name: "index", kind: "quantity", required: true, units: ["unit"], integer: true, min: 0,
};

/** Generates the §3.11 diagram-core Profile declaration from the BPMN descriptor and L1b tables. */
export function generateProfile(desc: BpmnDescriptor, tables: BpmnProfileTables, profileId?: ProfileId): Profile {
  const { id, name, version } = parseProfileId(profileId);
  const { enumMap, exclGlobal, exclPer, outSet, reqSet, classOf, usable } = prepareProfileInputs(desc, tables);
  const qname = (local: string): string => `${desc.prefix}:${local}`;
  const containmentId = qname("containment");
  const kindOf = (n: string): EndpointTargetKind =>
    classOf.get(n) === "K-2" ? "port" : classOf.get(n) === "K-3" ? "relation" : "entity";
  const kindsOf = (list: readonly DescriptorType[]) => KINDS.filter((k) => list.some((u) => kindOf(u.name) === k));
  const isSubtype = createSubtypeLookup(desc);
  const usableSub = (t: string) => t === "Element" ? usable : usable.filter((u) => isSubtype(u.name, t));
  const mkRole = (role: string, targets: EndpointTargetKind[], entityTypes?: string[]): RelationRoleDeclaration =>
    ({ role, cardinality: { min: 1, max: 1 }, targets, ...(entityTypes ? { entityTypes } : {}) });
  const targetRole = (role: string, type: string) => {
    const targets = kindsOf(usableSub(type));
    return mkRole(role, targets, targets.includes("entity") && type !== "Element" ? [qname(type)] : undefined);
  };
  const holderRole = (role: string, declType: string, holders: readonly DescriptorType[]) => {
    const targets = kindsOf(holders);
    const ent = holders.filter((u) => kindOf(u.name) === "entity");
    const allEnt = usableSub(declType).filter((u) => kindOf(u.name) === "entity");
    return mkRole(role, targets, targets.includes("entity")
      ? (ent.length === allEnt.length ? [qname(declType)] : ent.map((u) => qname(u.name))) : undefined);
  };
  const skipSlot = (owner: string, p: DescriptorProperty) => p.isVirtual || p.isId
    || exclGlobal.has(`${owner}.${p.name}`)
    || (owner === "FlowNode" && (p.name === "incoming" || p.name === "outgoing"));
  const isK3Endpoint = (holder: string, name: string) =>
    classOf.get(holder) === "K-3" && (name === "sourceRef" || name === "targetRef");
  const toAttr = (declType: string, p: DescriptorProperty, holder = declType): AttributeSchema | undefined => {
    const slot = `${declType}.${p.name}`;
    if (skipSlot(declType, p) || isK3Endpoint(holder, p.name)) return undefined;
    const req = reqSet.has(slot) ? { required: true as const } : {};
    const scalar = SCALAR_ATTR.get(p.type);
    if (scalar) return { name: p.name, kind: scalar, ...req };
    if (p.type === "Integer") return { name: p.name, kind: "quantity", units: ["unit"], integer: true, ...req };
    const enumVals = enumMap.get(p.type);
    if (enumVals) return { name: p.name, kind: "enum", values: enumVals, ...req };
    if (!p.isReference) return undefined;
    const sub = usableSub(p.type);
    const kinds = kindsOf(sub);
    if (kinds.length !== 1) return undefined;
    const ref = {
      kind: "reference" as const,
      refKind: kinds[0]!,
      ...(kinds[0] === "entity"
        ? (p.type !== "Element" ? { targetTypes: [qname(p.type)] } : {})
        : { targetTypes: sub.map((u) => qname(u.name)) }),
    };
    return p.isMany
      ? { name: p.name, kind: "collection", item: ref, maxItems: COLLECTION_MAX_ITEMS, ...req }
      : { name: p.name, ...ref, ...req };
  };
  const entityTypes: EntityTypeDeclaration[] = [];
  const portTypes: PortTypeDeclaration[] = [];
  const k3Relations: RelationTypeDeclaration[] = [];
  const slotRelations: RelationTypeDeclaration[] = [];
  const relSlots = new Set<string>();
  for (const t of desc.types) {
    const cls = classOf.get(t.name);
    if (cls === "K-2" || cls === "K-3") {
      const flat = flattenTypeSlots(desc, t.name);
      const attrs = flat.flatMap((s) => toAttr(s.declaringType, s, t.name) ?? []);
      if (cls === "K-2") {
        const dir = PORT_DIRS.get(t.name) ?? failProfile("UNKNOWN_PORT_DIRECTION", `no direction for ${t.name}`);
        portTypes.push({ id: qname(t.name), label: t.name, directions: [dir], attributes: attrs });
      } else {
        const isEnd = (s: (typeof flat)[number], endName: string) => s.name === endName && s.isReference
          && !s.isMany && !skipSlot(s.declaringType, s);
        const src = flat.find((s) => isEnd(s, "sourceRef"));
        const tgt = flat.find((s) => isEnd(s, "targetRef"));
        if (!src || !tgt) failProfile("MISSING_K3_ENDPOINT", `${t.name} requires sourceRef and targetRef`);
        const roles = [targetRole("source", src!.type), targetRole("target", tgt!.type)];
        if (!roles[0]!.targets.length || !roles[1]!.targets.length) {
          failProfile("MISSING_K3_ENDPOINT", `${t.name} endpoint has no usable targets`);
        }
        k3Relations.push({ id: qname(t.name), label: t.name, direction: "directed", attributes: attrs, roles });
      }
    } else {
      entityTypes.push({
        id: qname(t.name), label: t.name, attributes: (t.properties ?? []).flatMap((p) => toAttr(t.name, p) ?? []),
        ...(t.isAbstract || outSet.has(t.name) ? { abstract: true } : {}),
        ...(t.superClass?.length ? { supertypes: t.superClass.map(qname) } : {}),
      });
    }
    for (const p of t.properties ?? []) {
      const slot = `${t.name}.${p.name}`;
      if (skipSlot(t.name, p)) continue;
      const allHolders = usable.filter((u) => !isK3Endpoint(u.name, p.name) &&
        flattenTypeSlots(desc, u.name).some((s) => s.declaringType === t.name && s.name === p.name));
      const targets = allHolders.length ? kindsOf(usableSub(p.type)) : [];
      if (!targets.length || (p.isReference && targets.length === 1)) continue;
      relSlots.add(slot);
      const holders = allHolders.filter((u) => !exclPer.has(`${u.name}|${slot}`));
      if (!holders.length) continue;
      const [rA, rB] = p.isReference ? ["holder", "referent"] : ["parent", "child"];
      slotRelations.push({
        id: qname(slot), label: qname(slot), direction: "directed", attributes: [INDEX_ATTR],
        roles: [holderRole(rA, t.name, holders), targetRole(rB, p.type)],
        ...(p.isReference ? {} : { hierarchy: { id: containmentId, shape: "tree", parentRole: rA, childRole: rB } }),
      });
    }
  }
  const usableNames = new Set(usable.map((u) => u.name));
  for (const e of tables.excluded.perType) {
    if (!relSlots.has(e.slot) || !usableNames.has(e.type)
      || !flattenTypeSlots(desc, e.type).some((s) => `${s.declaringType}.${s.name}` === e.slot)) {
      failProfile("INVALID_TABLES", `perType exclusion ${e.type}|${e.slot} must target a held relation slot`);
    }
  }
  const hasCont = slotRelations.some((r) => r.hierarchy !== undefined);
  return {
    id, name, version, completeness: "complete", entityTypes, portTypes,
    relationTypes: [...k3Relations, ...slotRelations],
    constraints: hasCont ? [{ kind: "acyclic-hierarchy", hierarchyId: containmentId }] : [],
    limits: { maxEndpointsPerRelation: 2 },
    notes: [
      `descriptor:bpmn-moddle@${BPMN_MODDLE_VERSION}:${RESOURCES_DIGEST}`,
      `schema:omg-bpmn@2010-05-01:${OMG_BPMN_PINS_SHA256}`,
      `tiers:core=${tables.tiers.core.length},extended=${tables.tiers.extended.length},out=${tables.tiers.out.length}`,
      `excluded:global=${tables.excluded.global.length},perType=${tables.excluded.perType.length}`,
      `ruleSheet:${id}/rules/1`,
    ],
  };
}
