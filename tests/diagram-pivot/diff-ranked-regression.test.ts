import { describe, expect, it } from "vitest";
import { canonicalBytes, digestOfPreimage, sha256Hex } from "../../src/ontology-guardian/canonical.js";
import { CODEC_STATE_FORMAT } from "../../src/diagram-pivot/codes.js";
import { diff } from "../../src/diagram-pivot/diff.js";
import { deriveKey } from "../../src/diagram-pivot/keys-base32.js";
import { localKey } from "../../src/diagram-pivot/diff-repeats.js";
import type { ObservedObject } from "../../src/diagram-pivot/observation.js";
import {
  KEY_ALPHA, KEY_LINK, NODE_ALPHA, SECTION, VIEW, alpha, baselineCarrier, beta, link, observation, section, untouched,
  viewDocument,
} from "./diff-fixtures.js";

const ref = "entity:alpha";
const foreignId = "f-alpha-repeat";
const ranked = deriveKey("k1", [VIEW, ref, 1]);
if (ranked.status !== "ok") throw new Error("ranked fixture key");
const key = ranked.key;

function rankedCarrier(target = NODE_ALPHA) {
  const { carrierDigest, ...body } = baselineCarrier();
  const occurrence = `occurrence:${key}`;
  const originalView = viewDocument();
  const view = {
    ...originalView,
    nodes: [...originalView.nodes, occurrence],
    edges: originalView.edges.map((edge) => ({
      ...edge, ends: [{ ...edge.ends[0], occurrence: target }, edge.ends[1]],
    })),
  };
  const ranks = [{ recordRef: ref, live: [0, 1], highWater: 1 }];
  const tuple = { viewId: VIEW, recordRef: ref, n: 1, key };
  const placements = { ...body.placements, [key]: { box: [40, 20, 100, 40] } };
  const next = {
    ...body, view: canonicalBytes(view), ranks, placements,
    viewDigest: digestOfPreimage([view, ranks]), geometryDigest: digestOfPreimage(placements),
    tuples: [tuple, ...body.tuples],
    ledger: [body.ledger![0], { ...tuple, foreignId, retired: false }, ...body.ledger!.slice(1)],
  };
  return { ...next, carrierDigest: digestOfPreimage(next) };
}

function run(objects: readonly ObservedObject[], carrier: unknown = baselineCarrier()) {
  return diff({ codec: "carrier-json", observation: observation(objects), sections: [section(carrier)] });
}

const copy = alpha({ foreignId: "f-alpha-copy" });
const repeat = alpha({ foreignId, tag: foreignId, placement: { box: [40, 20, 100, 40] } });

describe("ranked occurrences", () => {
  it("deletes only the missing baselined repeat", () => {
    expect(run(untouched(), rankedCarrier())).toMatchObject({
      status: "changed", changeList: { changes: [{ sectionId: SECTION, key, kind: "deleted", ref }] },
    });
  });

  it("compares the repeat's own placement and accepts it before the original", () => {
    const carrier = rankedCarrier();
    expect(run([repeat, ...untouched()], carrier).status).toBe("clean");
    const moved = { ...repeat, placement: { box: [80, 20, 100, 40] } } satisfies ObservedObject;
    const forward = run([moved, ...untouched()], carrier);
    expect(forward).toMatchObject({
      status: "changed", changeList: { changes: [{
        sectionId: SECTION, key, kind: "moved", ref, before: repeat.placement, after: moved.placement,
      }] },
    });
    expect(JSON.stringify(forward)).toBe(JSON.stringify(run([...untouched(), moved], carrier)));
  });

  it("resolves the view's local id for a baselined ranked end", () => {
    const ends = [{ role: "source", foreignId }, { role: "target", foreignId: "f-beta" }];
    expect(run([repeat, alpha(), beta(), link({ ends })], rankedCarrier(`occurrence:${key}`)).status).toBe("clean");
    expect(run([repeat, alpha(), beta(), link({ ends })], rankedCarrier())).toMatchObject({
      status: "changed", changeList: { changes: [{ kind: "reconnected", role: "source", before: KEY_ALPHA, after: key }] },
    });
  });

  it("requires a binding for an existing ranked occurrence", () => {
    const { carrierDigest, ledger, ...body } = rankedCarrier();
    const carrier = { ...body, carrierDigest: digestOfPreimage(body) };
    expect(run([repeat, ...untouched()], carrier)).toMatchObject({
      status: "unverified", changeList: null, diagnostics: [{ code: "codec-binding-missing", key }],
    });

    const { viewId, documentDigest, projectionDigest, semanticDigest, viewDigest } = carrier;
    const payload = canonicalBytes({
      format: CODEC_STATE_FORMAT, keys: [], recordBindings: {}, bindings: ledger,
      baselines: [{ sectionId: SECTION, viewId, documentDigest, projectionDigest, semanticDigest, viewDigest }],
    });
    const state = { codec: "carrier-json", version: "0.1.0", payload, digest: sha256Hex(payload) };
    expect(diff({
      codec: state.codec, state, observation: observation([repeat, ...untouched()]), sections: [section(carrier)],
    }).status).toBe("clean");
  });

  it("verifies the ranked tuple keys and the original carrier seal", () => {
    const { carrierDigest, ...body } = rankedCarrier();
    const [first, ...rest] = body.tuples;
    const forged = { ...body, tuples: [{ ...first, key: KEY_ALPHA }, ...rest] };
    const ranks = [{ recordRef: ref, live: [0], highWater: 1 }];
    const retired = { ...body, ranks, viewDigest: digestOfPreimage([JSON.parse(body.view), ranks]) };
    for (const carrier of [
      { ...body, carrierDigest: "0".repeat(64) },
      { ...forged, carrierDigest: digestOfPreimage(forged) },
      { ...retired, carrierDigest: digestOfPreimage(retired) },
    ]) {
      expect(run([repeat, ...untouched()], carrier)).toMatchObject({
        status: "unverified", changeList: null, diagnostics: [{ code: "codec-carrier-mismatch" }],
      });
    }
  });

  it("identifies the copied rank when its tag names a ranked foreign id", () => {
    const copiedRepeat = { ...repeat, foreignId: "f-ranked-copy" };
    expect(run([copiedRepeat, repeat, ...untouched()], rankedCarrier())).toMatchObject({
      status: "changed", changeList: { changes: [{ kind: "duplicate", of: key, foreignId: copiedRepeat.foreignId }] },
    });
  });

  it("reports the same duplicate when a copy comes before the original", () => {
    const forward = run([copy, ...untouched()]);
    expect(forward).toMatchObject({
      status: "changed", changeList: { changes: [{ kind: "duplicate", key: localKey(copy.foreignId), of: KEY_ALPHA }] },
    });
    expect(JSON.stringify(forward)).toBe(JSON.stringify(run([...untouched(), copy])));
  });

  it("can reconnect to a copy by its assigned local key", () => {
    const ends = [{ role: "source", foreignId: copy.foreignId }];
    expect(run([copy, alpha(), beta(), link({ ends })])).toMatchObject({
      status: "changed", changeList: { changes: [
        { kind: "reconnected", key: KEY_LINK, role: "source", before: KEY_ALPHA, after: localKey(copy.foreignId) },
        { kind: "duplicate", of: KEY_ALPHA },
      ] },
    });
  });
});
