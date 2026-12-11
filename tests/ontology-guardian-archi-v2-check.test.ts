// archi@2 core A-rules on F2 (PLAN C1): one mutation per rule, RFC 6901 paths, sorted output.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkArchi2, type Archi2CheckOptions } from "../src/ontology-guardian/archi2-check.js";
import { ARCHI2_DOSSIER_DESCRIPTOR } from "../src/ontology-guardian/archi2-rules.js";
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
