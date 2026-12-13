import { describe, expect, it } from "vitest";
import { CODEC_STATE_FORMAT } from "../../src/diagram-pivot/codes.js";
import { diff } from "../../src/diagram-pivot/diff.js";
import type { DiffSection } from "../../src/diagram-pivot/diff.js";
import type { ObservedObject } from "../../src/diagram-pivot/observation.js";
import { sealState } from "../../src/diagram-pivot/state.js";
import { toPivot } from "../../src/diagram-pivot/to-pivot.js";
import {
  KEY_ALPHA, KEY_BETA, alpha, baselineCarrier, beta, link, observation, placements,
  section, semanticSubgraph, untouched,
} from "./diff-fixtures.js";
import { makeEnvelope } from "./to-pivot-fixtures.js";

function run(objects: readonly ObservedObject[], baseline: DiffSection = section()) {
  return diff({ codec: "carrier-json", observation: observation(objects), sections: [baseline] });
}

describe("observed facts", () => {
  const observedPlacement = placements();
  delete observedPlacement[KEY_ALPHA];

  it.each([
    ["unknown parent", [alpha({ parent: "missing-parent" }), beta(), link()], section()],
    ["text without a name", [alpha(), beta(), link({ text: "Edited" })], section(baselineCarrier({ semanticSubgraph: {
      ...semanticSubgraph(), relations: semanticSubgraph().relations.map(({ id, ends }) => ({ id, ends })),
    } }))],
    ["placement without a baseline", untouched(), section(baselineCarrier({ placements: observedPlacement }))],
    ["style without a baseline", [alpha({ style: "fill:accent" }), beta(), link()], section()],
  ] as const)("reports %s as unverified", (_name, objects, baseline) => {
    expect(run(objects, baseline)).toMatchObject({
      status: "unverified", changeList: null, diagnostics: [{ kind: "unverified" }],
    });
  });

  it("keeps an omitted parent distinct from an explicit null", () => {
    const baseline = { ...section(), parents: { [KEY_ALPHA]: KEY_BETA } };
    expect(run(untouched(), baseline).status).toBe("clean");
    expect(run([alpha({ parent: null }), beta(), link()], baseline)).toMatchObject({
      status: "changed", changeList: { changes: [{ kind: "reparented", key: KEY_ALPHA, before: KEY_BETA, after: null }] },
    });
  });

  it("records an end glued for a role absent from the baseline", () => {
    const ends = [{ role: "extra", foreignId: "f-beta" }];
    expect(run([alpha(), beta(), link({ ends })])).toMatchObject({
      status: "changed", changeList: { changes: [{ kind: "reconnected", role: "extra", before: null, after: KEY_BETA }] },
    });
  });

  it("emits identical bytes when both the observed objects and end roles are reversed", () => {
    const ends = [{ role: "target", foreignId: "f-alpha" }, { role: "source", foreignId: "f-beta" }];
    const forward = run([alpha(), beta(), link({ ends })]);
    const reverse = run([link({ ends: [...ends].reverse() }), beta(), alpha()]);
    expect(forward.changeList?.changes).toMatchObject([{ role: "source" }, { role: "target" }]);
    expect(JSON.stringify(forward)).toBe(JSON.stringify(reverse));
  });
});

describe("codec-baseline provenance", () => {
  const objects = [alpha({ text: "Edited" }), beta(), link()];

  it("rejects observation and carrier codecs independently", () => {
    const wrongObservation = diff({
      codec: "carrier-json", observation: observation(objects, { codec: "drawio" }), sections: [section()],
    });
    const wrongCarrier = run(objects, section(baselineCarrier({ codec: "drawio" })));
    for (const result of [wrongObservation, wrongCarrier]) {
      expect(result).toMatchObject({
        status: "unverified", changeList: null, diagnostics: [{ code: "codec-carrier-mismatch" }],
      });
    }
  });

  it("requires a supplied state to attest to the requested section", () => {
    const sealed = sealState({ codec: "carrier-json", version: "0.1.0", body: {
      format: CODEC_STATE_FORMAT, keys: [], recordBindings: {}, bindings: [],
      baselines: [{ ...baselineCarrierDigests(), sectionId: "other-section" }],
    } });
    if (sealed.status !== "ok") throw new Error("fixture state");
    expect(diff({
      codec: "carrier-json", observation: observation(objects), sections: [section()], state: sealed.state,
    })).toMatchObject({
      status: "unverified", changeList: null, diagnostics: [{ code: "codec-carrier-missing" }],
    });
  });

  it.each(["pin", "projectionDigestSha256"])("refuses projection without %s", (field) => {
    const envelope = makeEnvelope();
    delete envelope[field];
    expect(toPivot(envelope)).toMatchObject({ status: "refused", diagnostics: [{ kind: "refused", path: field }] });
  });
});

function baselineCarrierDigests() {
  const { viewId, documentDigest, projectionDigest, semanticDigest, viewDigest } = baselineCarrier();
  return { viewId, documentDigest, projectionDigest, semanticDigest, viewDigest };
}
