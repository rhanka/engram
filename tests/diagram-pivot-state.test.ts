import { describe, expect, it } from "vitest";
import { CODEC_STATE_FORMAT, codecKindOf, openState, sealState } from "../src/diagram-pivot/codecs.js";
import { baseline, body, EXPECT, refusalOf, codesOf, sha256Of, sealed, opened } from "./diagram-pivot/state-helpers.js";

// RED `codec-state` (NOTE-diagram-pivot.r3.md §3 guarantee 3, r5 §2.6/§4,
// ERRATUM-r5.1 M5): the state seals a canonical payload under its digest; one
// changed byte is `codec-state-invalid`, another codec's state is refused, an
// older codec version is read and a newer one gives `codec-state-version`. The
// state carries the run and the sealed keys of the execution identity, the
// binding ledger and the baseline digests; the prior state's run is never
// reused (`codec-run-reused`). The request's own `state` is E1's
// `request-state.ts`: this suite pins that the seal it checks is this one.

describe("codec-state: the seal", () => {
  it("publishes a 0.x state contract and a 64-hex digest of the canonical payload", () => {
    expect(CODEC_STATE_FORMAT).toBe("engram.codec-state/0.1");
    expect(CODEC_STATE_FORMAT).toMatch(/^engram\.[a-z][a-z-]*\/0\.\d+$/);
    const state = sealed();
    expect(state).toMatchObject({ codec: "planted-file", version: "0.1.0" });
    expect(state.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(state.payload.startsWith("{")).toBe(true);
    expect(state.digest).toBe(sha256Of(state.payload));
    expect(state.payload).toBe(sealed().payload);
    expect(state.digest).toBe(sealed().digest);
    expect(Object.isFrozen(state)).toBe(true);
  });

  it("opens to a value-equal body", () => {
    const original = body();
    expect(opened(sealed(original))).toEqual(original);
  });

  it("refuses one changed byte and a changed digest", () => {
    const state = sealed();
    const changedPayload = { ...state, payload: state.payload.replace("\"format\"", "\"format \"") };
    expect(codesOf(openState(changedPayload, EXPECT))).toEqual(["codec-state-invalid"]);
    const lastDigit = state.digest.endsWith("0") ? "1" : "0";
    const changedDigest = { ...state, digest: `${state.digest.slice(0, -1)}${lastDigit}` };
    expect(codesOf(openState(changedDigest, EXPECT))).toEqual(["codec-state-invalid"]);
  });

  it("refuses a payload that is not RFC 8785 canonical, even under its own digest", () => {
    const state = sealed();
    const spaced = state.payload.replace(",\"", ", \"");
    expect(spaced).not.toBe(state.payload);
    // The digest is recomputed over the spaced bytes: the seal holds, and the
    // refusal is the canonical check itself, not the digest check.
    const forged = { ...state, payload: spaced, digest: sha256Of(spaced) };
    expect(forged.digest).not.toBe(state.digest);
    const refusal = refusalOf(openState(forged, EXPECT));
    expect(refusal.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["codec-state-invalid"]);
    expect(refusal.diagnostics[0]!.path).toBe("state.payload");
  });

  it("refuses another codec's state and a malformed seal", () => {
    const state = sealed();
    const foreign = refusalOf(openState(state, { ...EXPECT, codec: "other-codec" }));
    expect(foreign.diagnostics[0]!.code).toBe("codec-state-invalid");
    expect(foreign.diagnostics[0]!.path).toBe("state.codec");
    expect(codesOf(openState({ ...state, payload: 42 } as never, EXPECT)))
      .toEqual(["codec-state-invalid"]);
    expect(codesOf(openState({ ...state, extra: true } as never, EXPECT)))
      .toEqual(["codec-state-invalid"]);
    expect(codesOf(openState("sealed" as never, EXPECT))).toEqual(["codec-state-invalid"]);
  });

  it("reads an older codec version and refuses a newer one", () => {
    expect(openState(sealed(), { codec: "planted-file", version: "0.2.0" })).toMatchObject({ status: "ok" });
    expect(openState(sealed(), { codec: "planted-file", version: "0.1.0" })).toMatchObject({ status: "ok" });
    const newer = refusalOf(openState(sealed(), { codec: "planted-file", version: "0.0.9" }));
    expect(newer.diagnostics[0]!.code).toBe("codec-state-version");
    expect(newer.diagnostics[0]!.path).toBe("state.version");
    const future = { ...sealed(), version: "1.0.0" };
    expect(codesOf(openState(future, { codec: "planted-file", version: "0.9.0" }))).toEqual(["codec-state-version"]);
    expect(codesOf(openState({ ...sealed(), version: "v1" }, EXPECT)))
      .toEqual(["codec-state-invalid"]);
  });

  it("requires an expected version for semantic opening", () => {
    expect(openState(sealed(), { codec: EXPECT.codec } as never)).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-input-invalid", path: "expect.version" }],
    });
  });

  it("compares adjacent version components above the safe integer range", () => {
    const older = "0.9007199254740992.0";
    const newer = "0.9007199254740993.0";
    const state = sealed();
    expect(openState({ ...state, version: older }, { ...EXPECT, version: newer })).toMatchObject({ status: "ok" });
    expect(codesOf(openState({ ...state, version: newer }, { ...EXPECT, version: older })))
      .toEqual(["codec-state-version"]);
  });

  it("refuses another state format by version", () => {
    const result = sealState({
      codec: "planted-file",
      version: "0.1.0",
      body: body({ format: "engram.codec-state/0.2" as never }),
    });
    expect(codesOf(result)).toEqual(["codec-state-version"]);
    expect(codecKindOf("codec-state-version")).toBe("refused");
  });
});
