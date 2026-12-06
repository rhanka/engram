// Lot E2: field pin eligibility, D2 B pairing, Table B transitions and field JSON-LD (§4.1–4.2).
import { readFileSync } from "node:fs"; import { describe, expect, it } from "vitest";
import { ANNOTATION_TRUST_CORPUS_FIXTURES } from "../src/annotation-trust/corpus.js";
import { exportStreamJsonLd } from "../src/annotation-trust/export.js"; import { parseEntry } from "../src/annotation-trust/parse.js";
import { PREFIXES, PROFILE_PIN, TEMPLATE_REF } from "../src/annotation-trust/profile.js";
import { reduceEntries } from "../src/annotation-trust/reduce.js"; import type { Pin } from "../src/ontology-guardian/types.js";
import type { Entry, Exposure, Human, Value } from "../src/annotation-trust/types.js";
import { digestOfPreimage, sha256Hex } from "../src/ontology-guardian/canonical.js";
const D = "a".repeat(64), schema = { id: "synthetic-field-schema", version: "1.0.0", contentDigest: D };
const idPin = { ...schema, id: "other-field-schema" }, digestPin = { ...schema, contentDigest: "b".repeat(64) };
const stream = { scopeRef: "s", subjectRef: "office[0]", slot: "office.street" };
const fv = (value: string | null, field = "office.street", s: Pin = schema): Value => ({ kind: "field", schema: s, field, value });
const env = (n: number, replacesHuman: number | null) => ({ stream, template: TEMPLATE_REF, profile: PROFILE_PIN,
  pinsDigest: D, resultDigest: D, revision: n, expectedRevision: n - 1, replacesHuman, commandDigest: D,
  contentDigest: D, requestId: `77777777-7777-4777-8777-${String(n).padStart(12, "0")}` as Entry["requestId"],
  recorderRef: "rec", policyRef: "pol", authorityReceiptRef: "auth", recordedAt: `2026-11-24T00:00:0${n}Z`,
  evidence: { citations: [], evidenceRefs: [] }, subjectVersion: "sv1" });
const pipeline = { kind: "ai", actorRef: "p", model: "m", channel: "pipeline", modelVersion: "mv", promptDigest: D, runRef: "r" } as const;
const select: Human = { kind: "human", actorRef: "rev", receiptRef: "rc", channel: "ui-select" };
const shown = (...s: number[]): Exposure => ({ proposal: "shown", shown: s });
const ai = (n: number, value = fv("1 Rue A")): Entry => ({ ...env(n, null), actor: pipeline, action: { kind: "assert", value } });
const hu = (n: number, action: Entry["action"], exposure = shown(1), head: number | null = null): Entry => ({ ...env(n, head),
  actor: { ...select, channel: action.kind === "confirm" ? "ui-thumbs" : "ui-select" }, exposure, action }) as Entry;
const seal = ({ contentDigest: _d, ...r }: Entry) => parseEntry({ ...r, contentDigest: digestOfPreimage(r) });
const reduce = (es: Entry[], at: { fieldSchema?: Pin | null; field?: string } = { fieldSchema: schema,
  field: "office.street" }) => reduceEntries(es.map(seal), { stream, subjectVersion: "sv1", vocabulary: null, ...at });
const roles = (es: Entry[]) => reduce(es).pairs.map((p) => [p.ai.revision, p.human, p.role]);
const confirm1 = hu(2, { kind: "confirm", judged: 1 });
const correct1 = (v: Value = fv(null)) => hu(2, { kind: "correct", judged: 1, value: v });
describe("E2 field pin eligibility", () => {
  it("keeps a field value eligible under its schema pin, with or without a field name", () => {
    expect(reduce([ai(1)])).toMatchObject({ trust: "provisional", effective: { value: fv("1 Rue A") } });
    expect(reduce([ai(1)], { fieldSchema: schema })).toMatchObject({ trust: "provisional" });
    expect(reduce([ai(1), confirm1])).toMatchObject({ trust: "trusted", effective: { revision: 1 } });
  });
  it.each([
    ["missing fieldSchema", {}], ["null fieldSchema", { fieldSchema: null }],
    ["mismatched fieldSchema pin", { fieldSchema: { ...schema, version: "2.0.0" }, field: "office.street" }],
    ["fieldSchema pin with another id", { fieldSchema: idPin }], ["fieldSchema pin with another digest", { fieldSchema: digestPin }],
    ["wrong field name", { fieldSchema: schema, field: "office.city" }], ["empty field name", { fieldSchema: schema, field: "" }],
  ])("withholds under a %s", (_name, at) => {
    expect(reduce([ai(1)], at)).toMatchObject({ trust: "withheld", effective: null });
    expect(reduce([ai(1), confirm1], at)).toMatchObject({ trust: "withheld", effective: null });
  });
});
describe("E2 field equality and D2 B pairing", () => {
  it("pairs confirm as anchored, correct as known-error and a prior not-shown assert as blind", () => {
    expect(roles([ai(1), confirm1])).toStrictEqual([[1, 2, "anchored"]]);
    expect(reduce([ai(1), correct1()]).pairs[0]).toMatchObject({ role: "known-error", humanValue: fv(null) });
    const blind = [hu(1, { kind: "assert", value: fv("1 Rue A") }, { proposal: "not-shown" }), ai(2)];
    expect(roles(blind)).toStrictEqual([[2, 1, "blind"]]);
    expect(reduce(blind)).toMatchObject({ trust: "trusted", effective: { revision: 1 } });
    const assertAs = (v: Value) => roles([ai(1), hu(2, { kind: "assert", value: v })]);
    expect([fv("1 Rue A"), fv("1 Rue A", "office.city"), fv("1 Rue A", "office.street", idPin)].map(assertAs))
      .toStrictEqual([[[1, 2, "anchored"]], [[1, 2, "known-error"]], [[1, 2, "known-error"]]]);
  });
  it.each([
    ["the same value", fv("1 Rue A"), fv("1 Rue A"), /needs a different value/],
    ["absence to absence", fv(null), fv(null), /needs a different value/],
    ["another schema pin", fv("1 Rue A"), fv("2 Rue B", "office.street", { ...schema, version: "2.0.0" }), /keeps its target.s pin/],
    ["another schema id", fv("1 Rue A"), fv("2 Rue B", "office.street", idPin), /keeps its target's pin/],
    ["another schema digest", fv("1 Rue A"), fv("2 Rue B", "office.street", digestPin), /keeps its target's pin/],
    ["another field name", fv("1 Rue A"), fv("2 Rue B", "office.city"), /keeps its target's pin/],
  ])("refuses a correct from %s", (_name, from, to, msg) => {
    expect(() => reduce([ai(1, from), correct1(to)])).toThrow(msg);
  });
});
describe("E2 Table B supersede and inquiry transitions", () => {
  it.each([
    ["uncertain", { kind: "uncertain", judged: 1 }, "uncertain"],
    ["needs-elicitation", { kind: "needs-elicitation", judged: 1, question: "Which floor?" }, "awaiting-elicitation"],
  ] as const)("%s keeps human null, then a decision uses replacesHuman null", (_k, inquiry, state) => {
    const open = [ai(1), hu(2, inquiry)];
    expect(reduce(open)).toMatchObject({ human: null, trust: "withheld", ai: { validation: state } });
    expect(reduce([...open, hu(3, { kind: "confirm", judged: 1 })])).toMatchObject({ trust: "trusted" });
    expect(roles([...open, hu(3, { kind: "correct", judged: 1, value: fv("2 Rue B") })])).toStrictEqual([[1, 3, "known-error"]]);
    expect(() => reduce([...open, hu(3, { kind: "confirm", judged: 1 }, shown(1), 2)])).toThrow(/replacesHuman/);
    expect(() => reduce([ai(1), confirm1, hu(3, inquiry)])).toThrow(/unlisted transition/);
    expect(() => reduce([ai(1), correct1(), hu(3, inquiry)])).toThrow(/unlisted transition/);
  });
  it("confirm is superseded by correct or reject judging aiRev with replacesHuman d", () => {
    const fix = reduce([ai(1), confirm1, hu(3, { kind: "correct", judged: 1, value: fv("2 Rue B") }, shown(1), 2)]);
    expect(fix).toMatchObject({ trust: "trusted", human: { action: "correct" }, effective: { revision: 3 } });
    expect(fix.pairs.map((p) => p.role)).toStrictEqual(["known-error"]);
    const veto = reduce([ai(1), confirm1, hu(3, { kind: "reject", judged: 1, reason: "contradicted" }, shown(1), 2)]);
    expect(veto).toMatchObject({ trust: "withheld", human: { kind: "veto", decision: 3 },
      pairs: [{ ai: { revision: 1 }, human: 3, role: "known-error", humanValue: { rejected: "contradicted" } }] });
  });
  it("a veto is superseded by an assert with replacesHuman d", () => {
    const veto = hu(2, { kind: "reject", judged: 1, reason: "contradicted" });
    const r = reduce([ai(1), veto, hu(3, { kind: "assert", value: fv(null) }, shown(1), 2)]);
    expect(r).toMatchObject({ trust: "trusted", human: { action: "assert" }, effective: { value: fv(null) } });
    expect(r.pairs.map((p) => [p.ai.revision, p.human, p.role, p.humanValue])).toStrictEqual([[1, 3, "known-error", fv(null)]]);
    expect(() => reduce([ai(1), veto, hu(3, { kind: "confirm", judged: 1 }, shown(1), 2)])).toThrow();
  });
  it("a correct is superseded by a correct judging d, never the terminal aiRev", () => {
    const next = (j: number) => hu(3, { kind: "correct", judged: j, value: fv("1 Rue A") }, shown(1, 2), 2);
    expect(reduce([ai(1), correct1(), next(2)])).toMatchObject({ trust: "trusted", effective: { revision: 3 } });
    expect(roles([ai(1), correct1(), next(2)])).toStrictEqual([[1, 3, "anchored"]]);
    expect(() => reduce([ai(1), correct1(), next(1)])).toThrow(/unlisted transition/);
  });
});
describe("E2 field JSON-LD 1.1 export", () => {
  it("describes present values with a TextualBody and absent values without one", () => {
    const es = [ai(1), correct1()].map(seal), doc = exportStreamJsonLd(es);
    const node = (id: string) => doc["@graph"].find((n) => n["@id"] === id);
    expect(doc["@context"]).toStrictEqual({ "@version": 1.1, ...PREFIXES });
    expect(`${PREFIXES.oa}describing`).toBe("http://www.w3.org/ns/oa#describing");
    expect(node("_:ann-1")).toMatchObject({ "oa:motivatedBy": { "@id": "oa:describing" },
      "oa:hasTarget": { "@id": "_:sv-sv1" }, "prov:wasInvalidatedBy": { "@id": "_:act-2" } });
    expect(node("_:ann-1")?.["oa:hasBody"]).toStrictEqual({ "@type": "oa:TextualBody", "rdf:value": "1 Rue A",
      schema, field: "office.street" });
    expect(node("_:ann-2")).toMatchObject({ "oa:motivatedBy": { "@id": "oa:describing" },
      "prov:wasDerivedFrom": { "@id": "_:ann-1" } });
    expect(node("_:ann-2")?.["oa:hasBody"]).toStrictEqual({ absent: true, schema, field: "office.street" });
    expect((node("_:ann-1")?.["oa:hasBody"] as { schema: Pin }).schema).not.toBe((es[0]!.action as { value: { schema: Pin } }).value.schema);
  });
  it("leaves worked-correction.jsonld unchanged", () => {
    const pin = ANNOTATION_TRUST_CORPUS_FIXTURES.find((f) => f.path.endsWith("worked-correction.jsonld"))!;
    expect(sha256Hex(readFileSync(pin.path, "utf8"))).toBe(pin.sha256);
  });
});
describe("E5a2 field-scoped stale veto", () => {
  const sv = (e: Entry, subjectVersion: string): Entry => ({ ...e, subjectVersion }), cls = (code: string): Value => ({ kind: "class", vocabulary: schema, code });
  const veto2 = hu(2, { kind: "reject", judged: 1, reason: "contradicted" });
  const rej4 = (head: number | null, v = "sv2") => sv(hu(4, { kind: "reject", judged: 3, reason: "contradicted" }, shown(1, 3), head), v);
  const at = (es: Entry[], subjectVersion: string) => reduceEntries(es.map(seal), { stream, subjectVersion, vocabulary: null, fieldSchema: schema, field: "office.street" });
  it("lets a later-version reject replace a field veto, whatever the read subjectVersion", () => {
    const es = [ai(1), veto2, sv(ai(3, fv("2 Rue B")), "sv2"), rej4(2)];
    for (const v of ["sv1", "sv2", "sv3"]) expect(at(es, v).human).toMatchObject({ kind: "veto", decision: 4, judged: { revision: 3 } });
    expect(() => at([...es.slice(0, 3), rej4(null)], "sv2")).toThrow(/must set replacesHuman to 2/);
    const doc = exportStreamJsonLd(es.map(seal)), inv = (id: string) => doc["@graph"].find((n) => n["@id"] === id)?.["prov:wasInvalidatedBy"];
    expect([inv("_:ann-1"), inv("_:ann-3")]).toStrictEqual([{ "@id": "_:act-2" }, { "@id": "_:act-4" }]);
  });
  it("keeps a same-version field veto and every class veto persistent", () => {
    const same = [ai(1), veto2, ai(3, fv("2 Rue B"))];
    expect(at([...same, rej4(null, "sv1")], "sv1").human).toMatchObject({ kind: "veto", decision: 2 });
    expect(() => at([...same, rej4(2, "sv1")], "sv1")).toThrow(/must set replacesHuman to null/);
    const klass = [ai(1, cls("a")), veto2, sv(ai(3, cls("b")), "sv2")];
    expect(reduceEntries([...klass, rej4(null)].map(seal), { stream, subjectVersion: "sv2", vocabulary: schema }).human).toMatchObject({ kind: "veto", decision: 2 });
    expect(() => reduceEntries([...klass, rej4(2)].map(seal), { stream, subjectVersion: "sv2", vocabulary: schema })).toThrow(/must set replacesHuman to null/);
  });
});
