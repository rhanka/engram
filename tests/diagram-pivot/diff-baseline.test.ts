// `codec-baseline` for the parts the diff owns (r5 §3): a missing baseline is
// `unverified`, carried bytes failing a verified digest or a state naming other
// digests are `unverified`, a malformed read is refused by name, and two runs
// are byte-equal.
import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { CODEC_STATE_FORMAT } from "../../src/diagram-pivot/codes.js";
import { diff } from "../../src/diagram-pivot/diff.js";
import type { DiffSection } from "../../src/diagram-pivot/diff.js";
import type { ObservedObject } from "../../src/diagram-pivot/observation.js";
import type { CodecState } from "../../src/diagram-pivot/port.js";
import type { ImportResult } from "../../src/diagram-pivot/port-change.js";
import { sealState } from "../../src/diagram-pivot/state.js";
import { SECTION, VIEW, alpha, baselineCarrier, beta, link, observation, section, untouched, viewDocument } from "./diff-fixtures.js";

function run(
  objects: readonly ObservedObject[],
  sections: readonly DiffSection[] = [section()],
  state?: CodecState,
): ImportResult {
  const requested = { codec: "carrier-json", observation: observation(objects), sections };
  return diff(state === undefined ? requested : { ...requested, state });
}

function codes(result: ImportResult): readonly string[] {
  return result.diagnostics.map((diagnostic) => diagnostic.code);
}

function otherDigestState(): CodecState {
  const nine = "9".repeat(64);
  const sealed = sealState({
    codec: "carrier-json",
    version: "0.1.0",
    body: {
      format: CODEC_STATE_FORMAT,
      keys: [],
      recordBindings: {},
      bindings: [],
      baselines: [{
        sectionId: SECTION, viewId: VIEW,
        documentDigest: nine, projectionDigest: nine, semanticDigest: nine, viewDigest: nine,
      }],
    },
  });
  if (sealed.status !== "ok") throw new Error(`fixture state: ${JSON.stringify(sealed.diagnostics)}`);
  return sealed.state;
}

describe("diff: the baseline (P5)", () => {
  it("gives unverified, never an empty list, when no baseline is supplied", () => {
    const result = run(untouched(), []);
    expect(result.status).toBe("unverified");
    expect(result.changeList).toBeNull();
    expect(codes(result)).toContain("codec-carrier-missing");
  });

  it("gives unverified when the carried bytes fail a verified digest", () => {
    const carrier = baselineCarrier();
    const result = run(untouched(), [section({ ...carrier, view: `${carrier.view} ` })]);
    expect(result.status).toBe("unverified");
    expect(codes(result)).toContain("codec-carrier-mismatch");
  });

  it("gives unverified when the view draws a record the tuples do not key", () => {
    const result = run(untouched(), [section(baselineCarrier({ tuples: [] }))]);
    expect(result.status).toBe("unverified");
    expect(codes(result)).toContain("codec-binding-missing");
  });

  it("does not infer the identity of an opaque node from tuple order", () => {
    const view = viewDocument();
    const carrier = baselineCarrier({ viewDocument: { ...view, nodes: ["opaque-node", view.nodes[1]!] } });
    expect(run(untouched(), [section(carrier)])).toMatchObject({
      status: "unverified", changeList: null, diagnostics: [{ code: "codec-binding-missing", path: "view.nodes[0]" }],
    });
  });

  it("gives unverified when the sealed view names another view id", () => {
    const carrier = baselineCarrier({ viewDocument: { ...viewDocument(), viewId: "other-view" } });
    expect(run(untouched(), [section(carrier)])).toMatchObject({
      status: "unverified", changeList: null, diagnostics: [{ code: "codec-carrier-mismatch", path: "view.viewId" }],
    });
  });

  it("gives unverified when the prior state names other digests", () => {
    const result = run(untouched(), [section()], otherDigestState());
    expect(result.status).toBe("unverified");
    expect(codes(result)).toContain("codec-carrier-mismatch");
  });

  it("refuses a malformed observation by name, never by throwing", () => {
    const result = diff({ codec: "carrier-json", observation: observation(untouched(), { objects: "nope" }), sections: [section()] });
    expect(result.status).toBe("refused");
    expect(result.changeList).toBeNull();
    expect(codes(result).length).toBeGreaterThan(0);
    expect(codes(result).every((code) => code === "codec-input-invalid")).toBe(true);
  });

  it("refuses a file whose frame the baseline does not share", () => {
    const result = diff({
      codec: "carrier-json",
      observation: observation(untouched(), { frame: "engram-scene-pt/1" }),
      sections: [section()],
    });
    expect(result.status).toBe("refused");
    expect(codes(result)).toContain("codec-frame-unsupported");
  });

  it("gives equal bytes on two runs", () => {
    const objects = [alpha({ text: "Alpha II" }), beta(), link({ ends: [{ role: "source", foreignId: "f-beta" }] })];
    expect(canonicalBytes(run(objects))).toBe(canonicalBytes(run(objects)));
  });
});
