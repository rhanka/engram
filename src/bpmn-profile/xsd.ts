import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SCALAR_TYPES, flattenTypeSlots, createSubtypeLookup,
  type BpmnDescriptor, type ExcludedSlotsTable, type TiersTable } from "./descriptor.js";
import { OMG_BPMN_VENDOR_DIR } from "./pins.js";
import { BPMN_PROFILE_ID, type BpmnProfileIdentity } from "./pins-constants.js";
type Dict = Record<string, string>;
export interface XsdNode { tag: string; attrs: Dict; loc: string; children: XsdNode[]; }
export interface OmgSchema { elements: Map<string, XsdNode>; subGroups: Map<string, Set<string>>;
  typeToElements: Map<string, string[]>; complexTypes: Map<string, { abstract: boolean; mixed: boolean;
    base: string | null; attrs: XsdNode[]; particles: XsdNode[] }>; }
const aid = (a: Dict) => (a["name"] ?? a["ref"])!;
function parseXml(src: string, file: string): XsdNode {
  const root: XsdNode = { tag: "ROOT", attrs: {}, loc: "", children: [] }, stack = [root];
  for (let m: RegExpExecArray | null, re = /<\?[\s\S]*?\?>|<(\/?)([\w:]+)([^>]*?)(\/?)>/g; (m = re.exec(src)); ) {
    if (m[0].startsWith("<?") || m[1]) { if (m[1]) stack.pop(); continue; }
    const n: XsdNode = { tag: m[2]!, attrs: Object.fromEntries([...m[3]!.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)]
      .map((a) => [a[1]!, a[2]!])), loc: `${file}:${src.slice(0, m.index).split(/\r?\n/).length}`, children: [] };
    stack.at(-1)!.children.push(n); if (!m[4]) stack.push(n);
  }
  return root.children[0]!;
}
/** Loads and parses BPMN20.xsd and Semantic.xsd without external XML dependencies. */
export function loadOmgSchema(xsdDir: string = OMG_BPMN_VENDOR_DIR): OmgSchema {
  const elements = new Map<string, XsdNode>(), complexTypes: OmgSchema["complexTypes"] = new Map(),
    subGroups = new Map<string, Set<string>>(), typeToElements = new Map<string, string[]>(),
    kids = (n: XsdNode, ...t: string[]) => n.children.filter((x) => t.includes(x.tag));
  for (const f of ["BPMN20.xsd", "Semantic.xsd"])
    for (const c of parseXml(readFileSync(join(xsdDir, f), "utf8"), f).children) {
      const name = c.attrs["name"]; if (!name) continue;
      if (c.tag === "xsd:element") { const t = c.attrs["type"]; elements.set(name, c);
        if (t) typeToElements.set(t, [...(typeToElements.get(t) ?? []), name]);
      } else if (c.tag === "xsd:complexType") {
        const ext = kids(c, "xsd:complexContent")[0]?.children.find((x) => x.tag === "xsd:extension"), cp = ext ?? c;
        complexTypes.set(name, { abstract: c.attrs["abstract"] === "true", mixed: c.attrs["mixed"] === "true",
          base: ext?.attrs["base"] ?? null, attrs: kids(cp, "xsd:attribute"),
          particles: kids(cp, "xsd:sequence", "xsd:choice") });
      }
    }
  for (const { attrs: a } of elements.values())
    for (let c: string | undefined = a["substitutionGroup"]; c; c = elements.get(c)?.attrs["substitutionGroup"])
      subGroups.set(c, (subGroups.get(c) ?? new Set()).add(a["name"]!));
  return { elements, complexTypes, subGroups, typeToElements };
}
function flattenXsd(s: OmgSchema, n: string): { attrs: Dict[]; elems: Dict[]; mixed: boolean } | null {
  const ct = s.complexTypes.get(n), b = ct?.base ? flattenXsd(s, ct.base) : { attrs: [], elems: [], mixed: false };
  if (!ct || !b) return null;
  const col = (x: XsdNode): Dict[] => x.tag === "xsd:element" ? [x.attrs] : x.children.flatMap(col);
  return { attrs: [...b.attrs, ...ct.attrs.map((a) => a.attrs)],
    elems: [...b.elems, ...ct.particles.flatMap(col)], mixed: b.mixed || ct.mixed };
}
/** Derives the 50 required slots and 2 exclusive choice groups from the OMG schema (§4.2). */
export function deriveRequiredAndChoices(
  schema: OmgSchema, desc: BpmnDescriptor, tiers: TiersTable, profileId: BpmnProfileIdentity = BPMN_PROFILE_ID,
) {
  const isSubtype = createSubtypeLookup(desc);
  const coreSet = new Set(tiers.core), usable = [...tiers.core, ...tiers.extended], els = schema.elements;
  const match = (dn: string, xn: string) => (desc.types.find((t) => t.name === dn)?.properties ?? []).find((p) =>
    p.name === xn || p.name === `${xn}s` || (p.isMany && p.type === els.get(xn)?.attrs["type"]?.slice(1)))?.name ?? xn;
  const reqs: { slotId: string; xsdName: string; kind: "attribute" | "element"; minOccurs: number;
    tierGroup: "core" | "extended" | "out"; usable: boolean; location: string }[] = [],
    groups: { declaringType: string; location: string; branches: string[][] }[] = [];
  const col = (dn: string, n: XsdNode): string[] => n.tag === "xsd:element" ? [match(dn, aid(n.attrs))]
    : n.tag === "xsd:sequence" ? n.children.flatMap((c) => col(dn, c)) : [];
  for (const [ctName, ct] of schema.complexTypes) {
    const dn = ctName.slice(1), sub = usable.filter((u) => isSubtype(u, dn)),
      tg = !sub.length ? "out" : sub.some((u) => coreSet.has(u)) ? "core" : "extended";
    const add = (xsdName: string, kind: "attribute" | "element", minOccurs: number, location: string) => reqs.push({
      slotId: `${dn}.${match(dn, xsdName)}`, xsdName, kind, minOccurs, tierGroup: tg, usable: tg !== "out", location });
    const walk = (n: XsdNode, inC: boolean): void => n.tag === "xsd:sequence" ? n.children.forEach((c) => walk(c, inC))
      : n.tag === "xsd:choice" ? (groups.push({ declaringType: dn, location: n.loc,
        branches: n.children.map((ch) => col(dn, ch)) }), n.children.forEach((c) => walk(c, true)))
      : n.tag === "xsd:element" && !inC && Number(n.attrs["minOccurs"] ?? 1) >= 1
        ? void add(aid(n.attrs), "element", Number(n.attrs["minOccurs"] ?? 1), n.loc) : undefined;
    ct.attrs.filter((a) => a.attrs["use"] === "required").forEach((a) => add(aid(a.attrs), "attribute", 1, a.loc));
    ct.particles.forEach((p) => walk(p, false));
  }
  const cnt = (g: string) => reqs.filter((r) => r.tierGroup === g).length, core = cnt("core"), ext = cnt("extended");
  return { profileId, counts: { total: reqs.length, usable: core + ext, core, extended: ext,
    out: reqs.length - core - ext, exclusiveGroups: groups.length }, requiredSlots: reqs, exclusiveGroups: groups };
}
/** Derives W-2 slot-named slots, W-4 child order, and X-6 schema carriers in one pass. */
export function deriveSchemaTables(schema: OmgSchema, desc: BpmnDescriptor,
  tiers: TiersTable, excluded: ExcludedSlotsTable, profileId: BpmnProfileIdentity = BPMN_PROFILE_ID) {
  const isSubtype = createSubtypeLookup(desc);
  type C = "attribute" | "containment" | "element" | "body" | "none";
  const outSet = new Set(tiers.out), enums = new Set(desc.enumerations.map((e) => e.name)),
    concrete = desc.types.filter((t) => !t.isAbstract), excl = new Set([
      ...excluded.global.map((e) => e.slot), ...excluded.perType.map((e) => `${e.type}|${e.slot}`)]);
  const findPos = (elems: Dict[], st: string): number => concrete.filter((c) => isSubtype(c.name, st))
    .flatMap((u) => schema.typeToElements.get(`t${u.name}`) ?? []).reduce((a, en) => a >= 0 ? a : elems.findIndex(
      (e) => e["ref"] && (e["ref"] === en || schema.subGroups.get(e["ref"])?.has(en))), -1);
  const cells: { type: string; slot: string; raw: C; active: C; status: "usable" | "excluded" | "out" }[] = [],
    byType: Record<string, string[]> = {}, invMap = new Map<string, string[]>(),
    cont = new Map<string, { name: string; type: string; ser: string | undefined; m: number }>();
  for (const t of concrete) {
    const xsd = flattenXsd(schema, `t${t.name}`), isOut = outSet.has(t.name),
      posList: { name: string; id: string; g10: number; pos: number }[] = [];
    for (const s of flattenTypeSlots(desc, t.name).filter((x) => !x.isVirtual)) {
      const slot = `${s.declaringType}.${s.name}`, isEx = excl.has(slot) || excl.has(`${t.name}|${slot}`),
        ser = s.xml?.serialize, isFlag = ser === "xsi:type" || ser === "property";
      let raw: C = "none", pos = -1;
      if (xsd && s.isBody && xsd.mixed) raw = "body";
      else if (xsd && s.isAttr && xsd.attrs.some((a) => a["name"] === s.name)) raw = "attribute";
      else if (xsd && !s.isAttr && !s.isBody) {
        const byS = xsd.elems.findIndex((e) => aid(e) === s.name), el = xsd.elems[byS],
          refVal = s.isReference || SCALAR_TYPES.has(s.type) || enums.has(s.type);
        if (refVal && byS >= 0) [raw, pos] = ["element", byS];
        else if (!refVal && el && (isFlag || !el["name"] || !schema.complexTypes.get(el["type"] ?? "")?.abstract))
          [raw, pos] = ["containment", el["name"] || isFlag ? byS : findPos(xsd.elems, s.type)];
        else if (!refVal && !el && !isFlag && (pos = findPos(xsd.elems, s.type)) >= 0) raw = "containment";
      }
      if (!isOut && !isEx && !s.isAttr && !s.isBody) posList.push({ name: s.name, id: slot, g10: posList.length, pos });
      const active = isEx ? "none" : raw, status = isEx ? "excluded" : isOut ? "out" : "usable";
      if (status === "usable" && raw === "containment" && xsd) cont.set(slot, { name: s.name, type: s.type, ser,
        m: (cont.get(slot)?.m ?? 0) | (xsd.elems.some((e) => e["name"] === s.name) ? 1 : 2) });
      cells.push({ type: t.name, slot, raw, active, status });
    }
    if (isOut) continue;
    for (const [i, a] of posList.entries()) for (const b of posList.slice(i + 1)) if (a.pos > b.pos)
      invMap.set(`${a.id}|${b.id}`, [...(invMap.get(`${a.id}|${b.id}`) ?? []), t.name]);
    byType[t.name] = [...posList].sort((a, b) => a.pos - b.pos || a.g10 - b.g10).map((x) => x.name);
  }
  const sn: { slotId: string; rule: string }[] = [],
    tn: { slotId: string; tagName: string; matchesSlotName: boolean }[] = [];
  for (const t of desc.types) for (const p of t.properties ?? []) {
    const id = `${t.name}.${p.name}`, r = cont.get(id); if (!r) continue;
    if (r.ser || (r.m & 1)) sn.push({ slotId: id, rule: r.ser ? `flagged:${r.ser}` : "local-schema-element" });
    else { const tagName = r.type[0]!.toLowerCase() + r.type.slice(1);
      tn.push({ slotId: id, tagName, matchesSlotName: tagName === r.name }); }
  }
  const tally = (rows: typeof cells, k: "raw" | "active") => rows.reduce(
    (a, c) => (a[c[k]]++, a), { attribute: 0, containment: 0, element: 0, body: 0, none: 0 });
  const useC = tally(cells.filter((c) => c.status === "usable"), "active"),
    f = sn.filter((x) => x.rule.startsWith("flagged:")).length, pid = profileId;
  return { slotNamed: { profileId: pid, counts: { usableContainment: sn.length + tn.length, slotNamed: sn.length,
    flagged: f, localSchema: sn.length - f, typeNamed: tn.length, typeMatchesSlotName: tn.filter(
      (x) => x.matchesSlotName).length, mixed: [...cont.values()].filter((r) => !r.ser && r.m === 3).length },
  slotNamed: sn, typeNamed: tn }, childOrder: { profileId: pid, usableTypeCount: concrete.length - tiers.out.length,
    byType, staticInversions: [...invMap].map(([k, a]) => ({ first: k.split("|")[0]!,
      second: k.split("|")[1]!, affectedTypes: a })) }, schemaCarriers: { profileId: pid, counts: {
    concreteTypes: concrete.length, nonVirtualCells: cells.length, rawCarriers: tally(cells, "raw"),
    activeCarriers: tally(cells, "active"), usableCarriers: useC, uncovered: useC.none }, cells } };
}
