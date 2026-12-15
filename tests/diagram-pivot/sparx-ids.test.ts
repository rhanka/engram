// RED SH2: a tool identifier binding is keyed by (dialect, tool, extender,
// sourceId) and lives only in the sealed state (erratum E2, plan SH2). A
// rename keeps its binding; a regenerated identifier fails closed with
// `codec-binding-conflict`; a foreign identifier with no binding and no state
// is refused; a deterministically derived identifier is accepted without
// either, is recomputed byte-identical, and creates no binding; two tools'
// identical source ids for one subject never collide.
import { describe, expect, it } from "vitest";
import type { CodecState } from "../../src/diagram-pivot/port.js";
import type { SparxBindingRef, SparxIdentifier } from "../../src/diagram-pivot/sparx-ids.js";
import { deriveSourceId, resolveSparxIds, sparxBindingKey } from "../../src/diagram-pivot/sparx-ids.js";

const xmi = { codec: "xmi", version: "0.1.0" };
const bindingRef = (sourceId: string, tool = "Sparx", extender = "ea"): SparxBindingRef =>
  ({ dialect: "xmi-2.5.1", tool, extender, sourceId });
const model = (sourceId: string, pivotKey = "rec-7", extra: Partial<SparxIdentifier> = {}): SparxIdentifier =>
  ({ ref: bindingRef(sourceId), part: "model", pivotKey, ...extra });
function stateOf(result: ReturnType<typeof resolveSparxIds>): CodecState {
  if (result.status !== "ok") throw new Error(`identifier pass refused: ${JSON.stringify(result.diagnostics)}`);
  return result.state;
}
const boundKeys = (state: CodecState): Record<string, string> =>
  (JSON.parse(state.payload) as { recordBindings: Record<string, string> }).recordBindings;
// A binding lives only in the sealed state, so the first pass of a lineage needs
// one: an empty state is sealed from no presented identifier and binds nothing.
const stateless = (): CodecState => stateOf(resolveSparxIds({ expect: xmi, presented: [] }));

describe("sparx identifier law (SH2)", () => {
  it("keeps the binding of a renamed identifier, state byte-identical", () => {
    const first = stateOf(resolveSparxIds({
      expect: xmi, prior: stateless(), presented: [model("ID-01", "rec-7", { name: "Login" })],
    }));
    expect(boundKeys(first)).toEqual({ [sparxBindingKey(bindingRef("ID-01"))]: "rec-7" });
    const renamed = resolveSparxIds({
      expect: xmi, prior: first, presented: [model("ID-01", "rec-7", { name: "Sign-in" })],
    });
    expect(renamed).toMatchObject({ status: "ok", created: 0, reused: 1, derived: 0 });
    const state = stateOf(renamed);
    expect(state.payload).toBe(first.payload);
    expect(state.digest).toBe(first.digest);
    expect(boundKeys(state)).toEqual({ [sparxBindingKey(bindingRef("ID-01"))]: "rec-7" });
  });

  it("fails closed with codec-binding-conflict when the identifier is regenerated", () => {
    const bound = stateOf(resolveSparxIds({ expect: xmi, prior: stateless(), presented: [model("ID-01")] }));
    expect(resolveSparxIds({ expect: xmi, prior: bound, presented: [model("ID-02")] })).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-binding-conflict", kind: "unverified" }],
    });
    expect(resolveSparxIds({ expect: xmi, prior: bound, presented: [model("ID-01", "rec-8")] })).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-binding-conflict" }],
    });
  });

  it("refuses a foreign identifier with no binding and no state, and binds it with state", () => {
    expect(resolveSparxIds({ expect: xmi, presented: [model("ID-01")] })).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-binding-missing", kind: "unverified" }],
    });
    const empty = stateless();
    expect(boundKeys(empty)).toEqual({});
    expect(resolveSparxIds({ expect: xmi, prior: empty, presented: [model("ID-01")] })).toMatchObject({
      status: "ok", created: 1, reused: 0, derived: 0,
    });
  });

  it("accepts a derived identifier with no state, recomputes it byte-identically, binds nothing", () => {
    const derivedFrom = ["archimate:element:e1", "login"];
    const sourceId = deriveSourceId("xmi-2.5.1", derivedFrom);
    expect(deriveSourceId("xmi-2.5.1", derivedFrom)).toBe(sourceId);
    const presented = [model(sourceId, "rec-7", { derivedFrom })];
    const first = resolveSparxIds({ expect: xmi, presented });
    expect(first).toMatchObject({ status: "ok", created: 0, reused: 0, derived: 1 });
    const state = stateOf(first);
    expect(boundKeys(state)).toEqual({});
    const again = resolveSparxIds({ expect: xmi, prior: state, presented });
    expect(again).toMatchObject({ status: "ok", created: 0, reused: 0, derived: 1 });
    expect(stateOf(again).payload).toBe(state.payload);
  });

  it("does not exempt a derived identifier whose recomputed value differs from the presented one", () => {
    const derivedFrom = ["archimate:element:e1", "login"];
    const mismatched = [model("ID-99", "rec-7", { derivedFrom })];
    expect(mismatched[0]?.ref.sourceId).not.toBe(deriveSourceId("xmi-2.5.1", derivedFrom));
    expect(resolveSparxIds({ expect: xmi, presented: mismatched })).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-binding-missing" }],
    });
    expect(resolveSparxIds({ expect: xmi, prior: stateless(), presented: mismatched })).toMatchObject({
      status: "ok", created: 1, derived: 0,
    });
  });

  it("binds two tools' identical identifiers for one subject without collision", () => {
    const presented = [model("ID-01"), { ...model("ID-01"), ref: bindingRef("ID-01", "OtherTool") }];
    const first = resolveSparxIds({ expect: xmi, prior: stateless(), presented });
    expect(first).toMatchObject({ status: "ok", created: 2, reused: 0 });
    const state = stateOf(first);
    const bindings = boundKeys(state);
    expect(Object.values(bindings)).toEqual(["rec-7", "rec-7"]);
    expect(Object.keys(bindings).sort()).toEqual([sparxBindingKey(bindingRef("ID-01")), sparxBindingKey(bindingRef("ID-01", "OtherTool"))].sort());
    expect(resolveSparxIds({ expect: xmi, prior: state, presented })).toMatchObject({
      status: "ok", created: 0, reused: 2,
    });
  });

  it("refuses a binding outside the two frozen dialects", () => {
    const odd = { ...model("ID-01"), ref: { ...bindingRef("ID-01"), dialect: "xmi-2.0" } } as unknown as SparxIdentifier;
    expect(resolveSparxIds({ expect: xmi, presented: [odd] })).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-input-invalid", path: "presented[0].ref.dialect" }],
    });
  });
});
