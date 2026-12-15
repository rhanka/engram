// RED SH2 round 1: the resolver itself stands under the duplicate law of
// erratum E1 (D2 coalesces to one binding, D5 binds nothing), a codec binds its
// own dialect only, discriminants are primitive strings, extenders key
// independently, and a state sealed here reopens through SH1 — one profile.
// RED SH2 round 2: the binding map is keyed by the canonical quadruple only, so
// a state sealing another dialect's key or a non-canonical key is refused at
// sealing and at opening, and the incompatible binding never survives a pass.
import { describe, expect, it } from "vitest";
import { CODEC_STATE_FORMAT } from "../../src/diagram-pivot/codes.js";
import type { CodecState } from "../../src/diagram-pivot/port.js";
import { sealState } from "../../src/diagram-pivot/state.js";
import type { SparxBindingDialect, SparxBindingRef, SparxIdentifier } from "../../src/diagram-pivot/sparx-ids.js";
import { checkDuplicateIds, deriveSourceId, resolveSparxIds, sparxBindingKey } from "../../src/diagram-pivot/sparx-ids.js";
import { bindSparxBindings } from "../../src/diagram-pivot/sparx-bind.js";
import { openSparxState, sealSparxState } from "../../src/diagram-pivot/sparx-state.js";

const xmi = { codec: "xmi", version: "0.1.0" };
const oef = { codec: "oef", version: "0.1.0" };
const baseline = { sectionId: "s1", viewId: "v1", documentDigest: "a".repeat(64), projectionDigest: "b".repeat(64), semanticDigest: "c".repeat(64), viewDigest: "d".repeat(64) };
const bindingRef = (sourceId: string, tool = "Sparx", extender = "ea", dialect: SparxBindingDialect = "xmi-2.5.1"): SparxBindingRef =>
  ({ dialect, tool, extender, sourceId });
const at = (sourceId: string, part: "model" | "extension", pivotKey: string, extra: Partial<SparxIdentifier> = {}): SparxIdentifier =>
  ({ ref: bindingRef(sourceId), part, pivotKey, ...extra });
const stateOf = (result: ReturnType<typeof resolveSparxIds>): CodecState => {
  if (result.status !== "ok") throw new Error(`identifier pass refused: ${JSON.stringify(result.diagnostics)}`);
  return result.state;
};
const boundKeys = (state: CodecState): Record<string, string> =>
  (JSON.parse(state.payload) as { recordBindings: Record<string, string> }).recordBindings;
const stateless = (): CodecState => stateOf(resolveSparxIds({ expect: xmi, presented: [] }));
const statelessOef = (): CodecState => stateOf(resolveSparxIds({ expect: oef, presented: [] }));
const faultsOf = (result: ReturnType<typeof resolveSparxIds>): string[] => {
  if (result.status !== "refused") throw new Error(`expected a refusal, got ${result.status}`);
  return result.diagnostics.map(({ code, path }) => `${code}@${path ?? ""}`);
};
// A state sealed by the spine, as a state written before the key law existed.
const carried = (codec: string, recordBindings: Record<string, string>): CodecState => {
  const sealed = sealState({ codec, version: "0.1.0", body: { format: CODEC_STATE_FORMAT, keys: [], recordBindings, bindings: [], baselines: [] } });
  if (sealed.status !== "ok") throw new Error("fixture state refused at spine seal");
  return sealed.state;
};
const stateFaults = (result: { status: string; diagnostics?: readonly { code: string; path?: string }[] }): string[] =>
  result.status === "refused" ? (result.diagnostics ?? []).map(({ code, path }) => `${code}@${path ?? ""}`) : [`opened:${result.status}`];
const recordedAt = (key: string): string => `codec-state-invalid@state.payload.recordBindings[${JSON.stringify(key)}]`;
const outcomesOf = (result: ReturnType<typeof resolveSparxIds>): string[] => {
  if (result.status !== "ok") throw new Error(`identifier pass refused: ${JSON.stringify(result.diagnostics)}`);
  return result.outcomes.map(({ binding, pivotKey }) => `${binding}:${pivotKey}`);
};

describe("sparx identifier law — review round 1", () => {
  it("r1_refuses two correctly derived equal identifiers instead of deriving both", () => {
    const derivedFrom = ["archimate:element:e1", "login"];
    const sourceId = deriveSourceId("xmi-2.5.1", derivedFrom);
    const presented = [at(sourceId, "model", "rec-1", { derivedFrom }), at(sourceId, "model", "rec-2", { derivedFrom })];
    expect(presented.map((one) => deriveSourceId(one.ref.dialect, one.derivedFrom ?? []))).toEqual([sourceId, sourceId]);
    expect(faultsOf(resolveSparxIds({ expect: xmi, presented }))).toEqual(["codec-duplicate-id@presented[0]"]);
  });

  it("r1_coalesces D2: one model and one extension occurrence bind once, to the model pivot", () => {
    const result = resolveSparxIds({ expect: xmi, prior: stateless(), presented: [at("ID-01", "extension", "ext-1"), at("ID-01", "model", "rec-7")] });
    expect(outcomesOf(result)).toEqual(["created:rec-7"]);
    expect(result).toMatchObject({ status: "ok", created: 1, reused: 0, derived: 0 });
    expect(boundKeys(stateOf(result))).toEqual({ [sparxBindingKey(bindingRef("ID-01"))]: "rec-7" });
  });

  it("r1_excludes D5: a lone extension occurrence binds nothing and is reported unbound", () => {
    const result = resolveSparxIds({ expect: xmi, prior: stateless(), presented: [at("ID-01", "extension", "ext-1")] });
    expect(outcomesOf(result)).toEqual(["unbound:ext-1"]);
    expect(result).toMatchObject({ status: "ok", created: 0, reused: 0, derived: 0 });
    expect(boundKeys(stateOf(result))).toEqual({});
  });

  it("r1_refuses each codec to its own dialect: exchange-3.1 in xmi, xmi-2.5.1 in oef", () => {
    const exchange = { ...at("ID-01", "model", "rec-7"), ref: bindingRef("ID-01", "Sparx", "ea", "exchange-3.1") };
    expect(faultsOf(resolveSparxIds({ expect: xmi, prior: stateless(), presented: [exchange] }))).toEqual(["codec-input-invalid@presented[0].ref.dialect"]);
    expect(faultsOf(resolveSparxIds({ expect: oef, prior: statelessOef(), presented: [at("ID-01", "model", "rec-7")] }))).toEqual(["codec-input-invalid@presented[0].ref.dialect"]);
    const foreign = { ...at("F-01", "model", "rec-7"), ref: bindingRef("F-01", "Sparx", "ea", "exchange-3.1") };
    expect(resolveSparxIds({ expect: oef, prior: statelessOef(), presented: [foreign] })).toMatchObject({ status: "ok", created: 1 });
  });

  it("r1_requires primitive string discriminants before the membership check", () => {
    const arrayPart = { ...at("ID-01", "extension", "ext-1"), part: ["model"] } as unknown as SparxIdentifier;
    const arrayDialect = { ...at("ID-01", "model", "rec-7"), ref: { ...bindingRef("ID-01"), dialect: ["xmi-2.5.1"] } } as unknown as SparxIdentifier;
    expect(faultsOf(resolveSparxIds({ expect: xmi, prior: stateless(), presented: [arrayPart] }))).toEqual(["codec-input-invalid@presented[0].part"]);
    expect(faultsOf(resolveSparxIds({ expect: xmi, prior: stateless(), presented: [arrayDialect] }))).toEqual(["codec-input-invalid@presented[0].ref.dialect"]);
    expect(checkDuplicateIds([arrayPart])).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-input-invalid", path: "identifiers[0].part" }] });
  });

  it("r1_reopens its state through SH1, opens an SH1 state, and keeps the map on rebind", () => {
    const bound = stateOf(resolveSparxIds({ expect: xmi, prior: stateless(), presented: [at("ID-01", "model", "rec-7")] }));
    expect(openSparxState(bound, xmi)).toMatchObject({ status: "ok", body: { recordBindings: { [sparxBindingKey(bindingRef("ID-01"))]: "rec-7" } } });
    const sealed = sealSparxState({ codec: "xmi", version: "0.1.0", bindings: [], baselines: [baseline], recordBindings: { [sparxBindingKey(bindingRef("ID-09"))]: "rec-9" } });
    const sh1 = sealed.status === "ok" ? sealed.state : undefined;
    expect(resolveSparxIds({ expect: xmi, prior: sh1, presented: [at("ID-01", "model", "rec-7")] })).toMatchObject({ status: "ok", created: 1 });
    expect(openSparxState(sh1, xmi)).toMatchObject({ status: "ok", body: { recordBindings: { [sparxBindingKey(bindingRef("ID-09"))]: "rec-9" } } });
    expect(bindSparxBindings(sh1, { codec: "xmi", sectionId: "s1", viewId: "v1" }, [], [baseline])).toMatchObject({
      status: "ok", body: { recordBindings: { [sparxBindingKey(bindingRef("ID-09"))]: "rec-9" } },
    });
  });

  it("r1_keys two extenders independently: one sourceId, two quadruples, one pivot", () => {
    const under = (extender: string): SparxIdentifier => ({ ...at("ID-01", "model", "rec-7"), ref: bindingRef("ID-01", "Sparx", extender) });
    const first = resolveSparxIds({ expect: xmi, prior: stateless(), presented: [under("ea"), under("other")] });
    expect(first).toMatchObject({ status: "ok", created: 2, reused: 0 });
    expect(boundKeys(stateOf(first))).toEqual({
      [sparxBindingKey(bindingRef("ID-01", "Sparx", "ea"))]: "rec-7",
      [sparxBindingKey(bindingRef("ID-01", "Sparx", "other"))]: "rec-7",
    });
    const again = resolveSparxIds({ expect: xmi, prior: stateOf(first), presented: [under("ea"), under("other")] });
    expect(again).toMatchObject({ status: "ok", created: 0, reused: 2 });
  });

  it("r2_refuses a state sealing another dialect's key, at sealing and at opening", () => {
    const exchange = sparxBindingKey(bindingRef("ID-01", "Sparx", "ea", "exchange-3.1"));
    const xmiKey = sparxBindingKey(bindingRef("ID-01"));
    expect(sealSparxState({ codec: "xmi", version: "0.1.0", bindings: [], baselines: [], recordBindings: { [exchange]: "rec-7" } }))
      .toMatchObject({ status: "refused", diagnostics: [{ code: "codec-state-invalid" }] });
    expect(sealSparxState({ codec: "oef", version: "0.1.0", bindings: [], baselines: [], recordBindings: { [xmiKey]: "rec-7" } }))
      .toMatchObject({ status: "refused", diagnostics: [{ code: "codec-state-invalid" }] });
    expect(stateFaults(openSparxState(carried("xmi", { [exchange]: "rec-7" }), xmi))).toEqual([recordedAt(exchange)]);
    expect(stateFaults(resolveSparxIds({ expect: xmi, prior: carried("xmi", { [exchange]: "rec-7" }), presented: [] }))).toEqual([recordedAt(exchange)]);
    expect(stateFaults(openSparxState(carried("oef", { [xmiKey]: "rec-7" }), oef))).toEqual([recordedAt(xmiKey)]);
  });

  it("r2_refuses a non-canonical binding key and keeps the canonical one", () => {
    const key = sparxBindingKey(bindingRef("ID-01"));
    expect(openSparxState(carried("xmi", { [key]: "rec-7" }), xmi)).toMatchObject({ status: "ok", body: { recordBindings: { [key]: "rec-7" } } });
    const malformed = ["ID-01", key.slice(0, -1), key.replace("5:ID-01", "5:ID-012"), key.replace("9:xmi-2.5.1", "09:xmi-2.5.1")];
    for (const bad of malformed) expect(stateFaults(openSparxState(carried("xmi", { [bad]: "rec-7" }), xmi))).toEqual([recordedAt(bad)]);
    expect(stateFaults(sealSparxState({ codec: "xmi", version: "0.1.0", bindings: [], baselines: [], recordBindings: { "ID-01": "rec-7" } }))).toEqual([recordedAt("ID-01")]);
  });
});
