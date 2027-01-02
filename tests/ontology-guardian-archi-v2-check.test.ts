// archi@2 core A-rules on F2 (PLAN C1): one mutation per rule, RFC 6901 paths, sorted output.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkArchi2, type Archi2CheckOptions } from "../src/ontology-guardian/archi2-check.js";
import { ARCHI2_DOSSIER_DESCRIPTOR, ARCHI_DOSSIER_DESCRIPTOR_0_1_0 } from "../src/ontology-guardian/archi2-rules.js";
import { ARCHI2_VERBS } from "../src/ontology-guardian/archi2-verbs.js";
const load = (): any => JSON.parse(readFileSync(new URL("../tests/fixtures/archi2/mandat-v2/document.json", import.meta.url), "utf8"));
const options = (extra: Partial<Archi2CheckOptions> = {}): Archi2CheckOptions =>
  ({ verbs: ARCHI2_VERBS, language: "fr", rules: ARCHI2_DOSSIER_DESCRIPTOR, ...extra });
const run = (edit: (doc: any) => void, extra: Partial<Archi2CheckOptions> = {}) => {
  const doc = load();
  edit(doc);
  return checkArchi2(doc, options(extra)).map((x) => `${x.code} @ ${x.path}`).join(" | ");
};
const link = (id: string, type: string, s: string, t: string, attributes: object = {}) =>
  ({ id, profile: "archi@2", type, endpoints: [{ role: "source", target: s }, { role: "target", target: t }], attributes });
const put = (d: any, relation: any): void => Object.assign(d.relations, { [relation.id]: relation });
const repo = (d: any, id: string, value: string): void => Object.assign(d.entities[id].attributes, { managingRepo: { kind: "text", value } });
const dropRel = (d: any, id: string): void => void delete d.relations[id];
const retype = (d: any, id: string, value: string): void => Object.assign(d.entities[id], { type: value });
const ref = (value: string): ((doc: any) => void) => (d) => Object.assign(d.relations["relation:df3"].attributes, { dataEntityRef: { kind: "text", value } });
const foreign = (d: any): void =>
  [...Object.values(d.entities), ...Object.values(d.relations)].forEach((record: any) => Object.assign(record, { profile: "archimate@2" }));
const seq = (...edits: readonly ((doc: any) => void)[]): ((doc: any) => void) => (d) => edits.forEach((edit) => edit(d));
const CMP = "entity:fn-verify";
const PKG = "entity:pkg-guard";
const SVC = "entity:svc-signer";
const OIDC = "entity:svc-oidc";
const STORE = "entity:store-mem";
const APPEND = { mode: { kind: "enum", value: "append" } };
const STRICT = { rules: { presetSelections: { ...ARCHI2_DOSSIER_DESCRIPTOR.presetSelections, componentParentRequired: "Strict 1..1" } } };
const paired = (d: any): void => ["d1", "d2"].forEach((id) => put(d, link(id, "deployedAs", PKG, SVC)));
const CMP3 = "entity:cmp-deep";
const HOST = "entity:rt-host";
const CYC = "entity:cmp-cycle";
const node = (id: string, type: string, name: string): any =>
  ({ id, profile: "archi@2", type, attributes: { name: { kind: "text", value: name }, managingRepo: { kind: "text", value: "engram" } } });
const edge = (id: string, type: string, source: string, target: string): any =>
  ({ id, profile: "archi@2", type, endpoints: [{ role: "source", target: source }, { role: "target", target: target }], attributes: {} });
const add = (...entities: readonly any[]): ((doc: any) => void) => (d) => entities.forEach((entity) => Object.assign(d.entities, { [entity.id]: entity }));
const partOf = (d: any, id: string, source: string, target: string): void => put(d, edge(id, "partOf", source, target));
describe("archi@2 core A-rules (C1)", () => {
  it("passes F2 unmutated, its flat variant and foreign records; one code per mutated rule, sorted; guards input", () => {
    expect([run(() => undefined), run((d) => dropRel(d, "relation:p1")), run(foreign)]).toEqual(["", "", ""]);
    expect(checkArchi2({} as never, options()).map((x) => `${x.code} @ ${x.path}`)).toEqual(["archi-input-invalid @ "]);
    const guards = [{ language: "de" }, { verbs: {} }, { rules: {} }, { rules: { presetSelections: {} } }];
    expect(guards.map((e) => run(() => undefined, e as never))).toEqual(Array(4).fill("archi-input-invalid @ "));
    expect(run((d) => repo(d, CMP, "h2a"))).toBe(`archi-source-conflict @ /entities/${CMP}`);
    expect(run((d) => dropRel(d, "relation:m1"))).toBe(`archi-footer-missing @ /entities/${SVC}`);
    expect(run(seq((d) => dropRel(d, "relation:m1"), (d) => retype(d, SVC, "capability")))).toBe(`archi-footer-missing @ /entities/${SVC}`);
    expect(run((d) => put(d, link("df5", "accesses", OIDC, STORE, APPEND)))).toBe(`archi-single-writer @ /entities/${STORE}`);
    expect(run((d) => put(d, link("x1", "executes", SVC, CMP)))).toBe("archi-execution-unbound @ /relations/x1");
    const elsewhere = seq(add(node("entity:pkg-other", "package", "other")), (d) => put(d, edge("d1", "deployedAs", "entity:pkg-other", SVC)));
    expect(run(seq((d) => put(d, link("x1", "executes", SVC, CMP)), elsewhere))).toBe("archi-execution-unbound @ /relations/x1");
    expect(run((d) => dropRel(d, "relation:p1"), STRICT)).toBe(`archi2-parent-required @ /entities/${CMP}`);
    expect(run(paired)).toBe(`archi2-cardinality-violation @ /entities/${SVC}`);
    expect(run(seq((d) => retype(d, SVC, "computeNode"), paired))).toBe(`archi2-cardinality-violation @ /entities/${SVC}`);
    expect(run((d) => retype(d, SVC, "api"))).toBe(`archi2-cardinality-violation @ /entities/${SVC}`);
    expect(run(ref("absent"))).toBe("archi2-ref-unresolved @ /relations/relation:df3");
    const ghost = seq((d) => Object.assign(d.entities[STORE], { type: "dataEntity", profile: "archimate@2" }), ref(STORE));
    expect(run(ghost)).toBe("archi2-ref-unresolved @ /relations/relation:df3");
    expect(run(seq(ref(STORE), foreign))).toBe("");
    const both = seq((d) => repo(d, CMP, "h2a"), (d) => put(d, link("x1", "executes", SVC, CMP)));
    expect(run(both)).toBe(`archi-execution-unbound @ /relations/x1 | archi-source-conflict @ /entities/${CMP}`);
  });
});
describe("archi@2 partOf walk (C1b)", () => {
  it("reaches the package three partOf hops above a component", () => {
    const three = seq(
      add(node(CMP3, "component", "deep-verify"), node("entity:rt-x", "runtime", "host-x"), node("entity:rt-y", "runtime", "host-y")),
      (d) => partOf(d, "p2", CMP3, "entity:rt-x"),
      (d) => partOf(d, "p3", "entity:rt-x", "entity:rt-y"),
      (d) => partOf(d, "p4", "entity:rt-y", PKG),
    );
    expect(run(three, STRICT)).toBe("");
  });
  it("stops on a partOf cycle above the component and finds the package past it", () => {
    const cycle = seq(
      add(node(CYC, "component", "cycle-verify"), node("entity:cyc-a", "runtime", "cyc-a"), node("entity:cyc-b", "runtime", "cyc-b")),
      (d) => partOf(d, "p2", CYC, "entity:cyc-a"),
      (d) => partOf(d, "p3", "entity:cyc-a", "entity:cyc-b"),
      (d) => partOf(d, "p4", "entity:cyc-b", "entity:cyc-a"),
      (d) => partOf(d, "p5", "entity:cyc-b", PKG),
    );
    expect(run(cycle, STRICT)).toBe(`archi-footer-missing @ /entities/${CYC}`);
  });
  it("binds an execution through a diamond whose shared ancestor is the package", () => {
    const mid = "entity:mid";
    const diamond = seq(
      add(node(HOST, "runtime", "host-d"), node("entity:sub-a", "runtime", "sub-a")),
      add(node("entity:sub-b", "runtime", "sub-b"), node(mid, "runtime", "mid")),
      (d) => partOf(d, "p2", HOST, "entity:sub-a"),
      (d) => partOf(d, "p3", HOST, "entity:sub-b"),
      (d) => partOf(d, "p4", "entity:sub-a", mid),
      (d) => partOf(d, "p5", "entity:sub-b", mid),
      (d) => partOf(d, "p6", mid, PKG),
      (d) => put(d, edge("d1", "deployedAs", PKG, SVC)),
      (d) => put(d, edge("x1", "executes", SVC, HOST)),
    );
    expect(run(diamond)).toBe("");
  });
  it("visits each shared ancestor once across a diamond lattice", () => {
    const levels = 24;
    const pair = (i: number): readonly string[] => [`entity:l${i}a`, `entity:l${i}b`];
    const web = (d: any): void => {
      for (let i = 0; i < levels; i += 1) {
        for (const from of pair(i)) {
          for (const to of i === levels - 1 ? [PKG] : pair(i + 1)) {
            partOf(d, `${from}>${to}`, from, to);
          }
        }
      }
    };
    const nodes = Array.from({ length: levels }, (_, i) => pair(i)).flat().map((id) => node(id, "runtime", id.slice(7)));
    const lattice = seq(
      add(...nodes, node(HOST, "runtime", "host-web")),
      (d) => pair(0).forEach((p) => partOf(d, `${HOST}>${p}`, HOST, p)),
      web,
      (d) => put(d, edge("d1", "deployedAs", PKG, SVC)),
      (d) => put(d, edge("x1", "executes", SVC, HOST)),
    );
    expect(run(lattice)).toBe("");
  });
});

it("checks qualified referenceModel names against the current exact pins", () => {
  const current = load();
  current.schemaVersion = "0.2.0";
  current.profileRefs = ["archi@0.3.0"];
  for (const row of [...Object.values(current.entities), ...Object.values(current.relations)] as { profile: string }[]) {
    if (row.profile === "archi@2") row.profile = "archi@0.3.0";
  }
  const currentOptions = options({ rules: ARCHI_DOSSIER_DESCRIPTOR_0_1_0 });
  const diagnostics = () => checkArchi2(current, currentOptions).filter((d) => d.path.includes("/attributes/referenceModel/"));
  const ref = current.entities[CMP].attributes.referenceModel = {
    kind: "collection", items: ["archimate", "generic@0.3.0"].map((value) => ({ kind: "text", value })),
  };
  expect(diagnostics()).toEqual([]);
  ref.items.push({ kind: "text", value: "archimate@2" }, { kind: "text", value: "generic@0.3.1" });
  expect(diagnostics().map(({ code }) => code)).toEqual(["archi2-ref-unresolved", "archi2-ref-unresolved"]);
});
