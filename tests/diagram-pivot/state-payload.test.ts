import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../../src/ontology-guardian/canonical.js";
import { openState, sealState } from "../../src/diagram-pivot/codecs.js";
import { BODY_DIGEST, SEALED_KEY, D1, baseline, body, EXPECT, refusalOf, codesOf, sha256Of, sealed } from "./state-helpers.js";

describe("codec-state: what the payload holds", () => {
  it("refuses a malformed sealed key, baseline or binding", () => {
    expect(codesOf(sealState({
      codec: "planted-file", version: "0.1.0",
      body: body({ keys: [{ ...SEALED_KEY, idempotencyKey: "ik1short" }] }),
    }))).toEqual(["codec-state-invalid"]);
    expect(codesOf(sealState({
      codec: "planted-file", version: "0.1.0",
      body: body({ baselines: [baseline({ documentDigest: D1.toUpperCase() })] }),
    }))).toEqual(["codec-state-invalid"]);
    expect(codesOf(sealState({
      codec: "planted-file", version: "0.1.0",
      body: body({ baselines: [baseline({ sectionId: "section-b" }), baseline()] }),
    }))).toEqual(["codec-state-invalid"]);
    expect(codesOf(sealState({
      codec: "planted-file", version: "0.1.0",
      body: body({ baselines: [baseline(), baseline()] }),
    }))).toEqual(["codec-state-invalid"]);
    const repeated = sealState({
      codec: "planted-file", version: "0.1.0",
      body: body({ bindings: [{ ...body().bindings[0]!, n: 1 }] }),
    });
    expect(codesOf(repeated)).toEqual(["codec-occurrence-repeated"]);
    const collided = sealState({
      codec: "planted-file", version: "0.1.0",
      body: body({ bindings: [{ ...body().bindings[0]!, key: "k1" + "a".repeat(26) }] }),
    });
    expect(codesOf(collided)).toEqual(["codec-key-collision"]);
  });

  it("refuses an unknown field in the body, at its own path", () => {
    const result = sealState({
      codec: "planted-file",
      version: "0.1.0",
      body: { ...body(), extra: true } as never,
    });
    expect(codesOf(result)).toEqual(["codec-state-invalid"]);
    expect(refusalOf(result).diagnostics[0]!.path).toBe("state.payload.extra");
  });

  it.each([
    ["keys", { keys: [{ ...SEALED_KEY, extra: true }] }, "keys[0].extra", "codec-state-invalid"],
    ["bindings", { bindings: [{ ...body().bindings[0]!, extra: true }] }, "bindings[0].extra", "codec-input-invalid"],
    ["baselines", { baselines: [{ ...baseline(), extra: true }] }, "baselines[0].extra", "codec-state-invalid"],
    ["record bindings", { recordBindings: { "element-1": { ref: "ent-1" } } }, 'recordBindings["element-1"]', "codec-state-invalid"],
  ] as const)("refuses unknown nested fields in %s on seal and open", (_name, overrides, path, code) => {
    const value = body(overrides as never);
    const payload = canonicalBytes(value);
    const diagnostic = { code, path: `state.payload.${path}` };
    expect(refusalOf(sealState({ ...EXPECT, body: value })).diagnostics).toMatchObject([diagnostic]);
    expect(refusalOf(openState({ ...EXPECT, payload, digest: sha256Of(payload) }, EXPECT)).diagnostics)
      .toMatchObject([diagnostic]);
  });

  it.each(["documentDigest", "projectionDigest", "semanticDigest", "viewDigest"] as const)(
    "refuses a malformed %s independently on seal and open",
    (field) => {
      const value = body({ baselines: [baseline({ [field]: "A".repeat(64) })] });
      const payload = canonicalBytes(value);
      const diagnostic = { code: "codec-state-invalid", path: `state.payload.baselines[0].${field}` };
      expect(refusalOf(sealState({ ...EXPECT, body: value })).diagnostics).toMatchObject([diagnostic]);
      expect(refusalOf(openState({ ...EXPECT, payload, digest: sha256Of(payload) }, EXPECT)).diagnostics)
        .toMatchObject([diagnostic]);
    },
  );

  it("refuses a malformed bodyDigest independently on seal and open", () => {
    const value = body({ keys: [{ ...SEALED_KEY, bodyDigest: BODY_DIGEST.toUpperCase() }] });
    const payload = canonicalBytes(value);
    const diagnostic = { code: "codec-state-invalid", path: "state.payload.keys[0].bodyDigest" };
    expect(refusalOf(sealState({ ...EXPECT, body: value })).diagnostics).toMatchObject([diagnostic]);
    expect(refusalOf(openState({ ...EXPECT, payload, digest: sha256Of(payload) }, EXPECT)).diagnostics)
      .toMatchObject([diagnostic]);
  });

  it("refuses a malformed outer digest before comparing the seal", () => {
    expect(refusalOf(openState({ ...sealed(), digest: "A".repeat(64) }, EXPECT)).diagnostics).toMatchObject([
      { code: "codec-state-invalid", path: "state.digest", message: "digest is 64 lower-case hex characters" },
    ]);
  });
});
