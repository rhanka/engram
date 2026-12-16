// RED SH1: the oef and xmi descriptors enter the closed registry, and the
// sparx state shape is closed. An unknown id is refused by name, a descriptor
// field the closed shape does not name is refused, and a state carrying an
// opaque payload field is refused: tool identifiers live only in state
// bindings, extensions live only in the graph document (plan section 0, SH1).
import { describe, expect, it } from "vitest";
import { createCodecRegistry } from "../../src/diagram-pivot/codecs.js";
import { OEF_DESCRIPTOR as ENTRY_OEF } from "../../src/diagram-pivot/codecs.js";
import { CODEC_STATE_FORMAT } from "../../src/diagram-pivot/codes.js";
import { idempotencyKeyOf, occurrenceKey, opIdOf } from "../../src/diagram-pivot/keys.js";
import type { Baseline } from "../../src/diagram-pivot/port.js";
import type { LedgerEntry } from "../../src/diagram-pivot/ledger.js";
import { OEF_DESCRIPTOR, XMI_DESCRIPTOR, registerSparxCodecs } from "../../src/diagram-pivot/sparx-descriptors.js";
import { openSparxState, sealSparxState, validateSparxStateBody } from "../../src/diagram-pivot/sparx-state.js";
import { sealState } from "../../src/diagram-pivot/state.js";

const baseline = (viewId = "v1"): Baseline => ({
  sectionId: "s1", viewId, documentDigest: "a".repeat(64), projectionDigest: "b".repeat(64),
  semanticDigest: "c".repeat(64), viewDigest: "d".repeat(64),
});
function entry(foreignId: string, recordRef: string, viewId = "v1"): LedgerEntry {
  const key = occurrenceKey({ viewId, recordRef });
  if (key.status !== "ok") throw new Error("fixture key refused");
  return { foreignId, key: key.key, viewId, recordRef, n: 0, retired: false };
}
const seals = (bindings: readonly LedgerEntry[]) =>
  sealSparxState({ codec: "oef", version: "0.1.0", bindings, baselines: [baseline()] });

describe("sparx registry (SH1)", () => {
  it("registers oef and xmi in the closed registry and refuses an unknown id", () => {
    expect(ENTRY_OEF).toBe(OEF_DESCRIPTOR);
    const registry = createCodecRegistry();
    expect(registry.resolve("drawio")).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-unknown", path: "codec" }] });
    expect(registerSparxCodecs(registry)).toMatchObject({ status: "ok" });
    expect(registry.list().map((d) => d.id)).toEqual(["oef", "xmi"]);
    const oef = registry.resolve("oef");
    const xmi = registry.resolve("xmi");
    if (oef.status !== "ok" || xmi.status !== "ok") throw new Error("sparx descriptor refused at registration");
    expect(oef.descriptor).toMatchObject({ id: "oef", contract: "engram.codec-port/0.1", repeats: true, pivot: "full", directions: ["import", "export"] });
    expect(xmi.descriptor).toMatchObject({ id: "xmi", contract: "engram.codec-port/0.1", repeats: true, pivot: "none", directions: ["import", "export"] });
    // A file codec declares no create capability (port.ts: absent for a file codec).
    expect(Object.hasOwn(oef.descriptor, "create")).toBe(false);
    expect(Object.hasOwn(xmi.descriptor, "create")).toBe(false);
    expect(Object.isFrozen(OEF_DESCRIPTOR)).toBe(true);
    expect(Object.isFrozen(XMI_DESCRIPTOR)).toBe(true);
    expect(registry.resolve("sparx-unknown")).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-unknown" }] });
  });

  it("refuses a descriptor field the closed shape does not name", () => {
    const registry = createCodecRegistry();
    const result = registry.register({ ...OEF_DESCRIPTOR, vendor: "sparx" } as never);
    expect(result).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-input-invalid", path: "vendor" }] });
    expect(registry.list()).toEqual([]);
  });

  it("r1_refuses an opaque extension on the original seal input", () => {
    const validSeal = { codec: "oef", version: "0.1.0", bindings: [entry("tool-guid-1", "rec-1")], baselines: [baseline()] };
    const withExtension = { ...validSeal, extensions: ["opaque"] };
    expect(sealSparxState(withExtension)).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-state-invalid", path: "state.extensions" }],
    });
  });

  it("refuses a state carrying an opaque payload field", () => {
    const sealed = seals([entry("tool-guid-1", "rec-1")]);
    if (sealed.status !== "ok") throw new Error("sparx state refused at seal");
    const expectState = { codec: "oef", version: "0.1.0" };
    expect(openSparxState(sealed.state, expectState)).toMatchObject({ status: "ok", body: { bindings: [{ foreignId: "tool-guid-1" }] } });
    const withPayload = { ...sealed.state, extensions: ["opaque-payload"] };
    expect(openSparxState(withPayload, expectState)).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-state-invalid", path: "state.extensions" }],
    });
    const bodyDiags = validateSparxStateBody(
      { format: CODEC_STATE_FORMAT, bindings: [], baselines: [], extensions: ["opaque-payload"] }, "state.payload", "oef");
    expect(bodyDiags).toMatchObject([{ code: "codec-state-invalid", path: "state.payload.extensions" }]);
    // A generic sealed body with run and keys is valid spine state but not sparx state:
    // bindings, baselines and the record-binding map are the only payload fields a
    // sparx state holds.
    const run = "run-sparx-lineage-000001";
    const opId = opIdOf({ codec: "oef", sectionId: "s1", objectKey: "rec-1", step: "create", page: 0 });
    if (opId.status !== "ok") throw new Error("generic fixture opId refused");
    const idem = idempotencyKeyOf({ run, opId: opId.key, bodyDigest: "e".repeat(64) });
    if (idem.status !== "ok") throw new Error("generic fixture key refused");
    const generic = sealState({ codec: "oef", version: "0.1.0", body: {
      format: CODEC_STATE_FORMAT, run,
      keys: [{ opId: opId.key, idempotencyKey: idem.key, bodyDigest: "e".repeat(64) }],
      recordBindings: {}, bindings: [], baselines: [],
    } });
    if (generic.status !== "ok") throw new Error("generic fixture state refused at seal");
    const genericOpened = openSparxState(generic.state, expectState);
    expect(genericOpened).toMatchObject({ status: "refused" });
    if (genericOpened.status !== "refused") throw new Error("generic body opened as sparx state");
    expect(genericOpened.diagnostics[0]).toMatchObject({ code: "codec-state-invalid", path: "state.payload.keys" });
    expect(genericOpened.diagnostics.every((d) => d.code === "codec-state-invalid")).toBe(true);
  });
});
