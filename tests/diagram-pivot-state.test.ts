import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";
import {
  CODEC_REQUEST_SCHEMA,
  CODEC_STATE_FORMAT,
  REQUEST_FIELDS,
  STATE_FIELDS,
  checkResultKey,
  checkRunNotReused,
  codecKindOf,
  openState,
  sealState,
  sealedKeyFor,
  validateCodecRequest,
} from "../src/diagram-pivot/codecs.js";
import type { Baseline, CodecState, CodecStateBody, Refused } from "../src/diagram-pivot/codecs.js";

// RED `codec-state` (NOTE-diagram-pivot.r3.md §3 guarantee 3, r5 §2.6/§4,
// ERRATUM-r5.1 M5): the state seals a canonical payload under its digest; one
// changed byte is `codec-state-invalid`, another codec's state is refused, an
// older codec version is read and a newer one gives `codec-state-version`. The
// state carries the run and the sealed keys of the execution identity, the
// binding ledger and the baseline digests; the prior state's run is never
// reused (`codec-run-reused`). The request's own `state` is E1's
// `request-state.ts`: this suite pins that the seal it checks is this one.

const OCCURRENCE = "k1ynfzf4hgxc3msuueynevyfpsde";
const OP_ID = "op1s2ud7doog6uhffxvcqrydwiobb";
const KEY = "ik1grid6eapduhxnq3w7uqrfa7js2";
const KEY_ALT = "ik1b7eanxznomfrohytqeb56m2epr";
const BODY_DIGEST = "a7c3b7744baec3bf474ba6be78e38858965e4b88b240ba2f06642335f6d22ccf";
const SEALED_KEY = { opId: OP_ID, idempotencyKey: KEY, bodyDigest: BODY_DIGEST };
const RUN = "run-token-0123456789ab";
const RUN_ALT = "run-token-ba9876543210zz";
const D1 = "a".repeat(64);
const D2 = "b".repeat(64);
const D3 = "c".repeat(64);
const D4 = "d".repeat(64);

function baseline(overrides: Partial<Baseline> = {}): Baseline {
  return {
    sectionId: "section-a",
    viewId: "view-1",
    documentDigest: D1,
    projectionDigest: D2,
    semanticDigest: D3,
    viewDigest: D4,
    ...overrides,
  };
}

function body(overrides: Partial<CodecStateBody> = {}): CodecStateBody {
  return {
    format: CODEC_STATE_FORMAT,
    run: RUN,
    keys: [SEALED_KEY],
    recordBindings: {},
    bindings: [{ foreignId: "f-1", key: OCCURRENCE, viewId: "view-1", recordRef: "ent-1", n: 0, retired: false }],
    baselines: [baseline()],
    ...overrides,
  };
}

const EXPECT = { codec: "planted-file", version: "0.1.0" };

function refusalOf(result: unknown): Refused {
  expect(result).toMatchObject({ status: "refused" });
  return result as Refused;
}

function codesOf(result: unknown): string[] {
  return refusalOf(result).diagnostics.map((diagnostic) => diagnostic.code);
}

function sha256Of(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function sealed(state?: CodecStateBody): CodecState {
  const result = sealState({ ...EXPECT, body: state ?? body() });
  expect(result).toMatchObject({ status: "ok" });
  if (result.status !== "ok") throw new Error("unreachable");
  return result.state;
}

function opened(state: CodecState): CodecStateBody {
  const result = openState(state, EXPECT);
  expect(result).toMatchObject({ status: "ok" });
  if (result.status !== "ok") throw new Error("unreachable");
  return result.body;
}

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

describe("codec-state: what the payload holds", () => {
  it("round-trips record bindings beside the occurrence ledger", () => {
    const original = { ...body(), recordBindings: { "element-1": "ent-1", "element-2": "ent-2" } };
    expect(opened(sealed(original))).toEqual(original);
  });

  it("seals file state without a run", () => {
    const { run: _run, ...file } = body({ keys: [] });
    expect(opened(sealed(file))).toEqual(file);
  });

  it("requires a run for execution keys", () => {
    const { run: _run, ...file } = body();
    const result = sealState({ ...EXPECT, body: file });
    expect(refusalOf(result).diagnostics).toMatchObject([{ code: "codec-state-invalid", path: "state.payload.run" }]);
  });

  const conflicts = [
    ["contradictory live bindings", false, false, "f-2"],
    ["a retired key rebound", true, false, "f-2"],
    ["a retired key rebound and retired again", true, true, "f-2"],
    ["duplicate retired foreign IDs", true, true, "f-1"],
  ] as const;

  it.each(conflicts)("refuses %s on seal", (_name, firstRetired, secondRetired, foreignId) => {
    const entry = body().bindings[0]!;
    const invalidBody = body({
      bindings: [{ ...entry, retired: firstRetired }, { ...entry, foreignId, retired: secondRetired }],
    });
    expect(codesOf(sealState({ ...EXPECT, body: invalidBody }))).toEqual(["codec-binding-conflict"]);
  });

  it.each(conflicts)("propagates %s as a binding conflict on import", (_name, firstRetired, secondRetired, foreignId) => {
    const entry = body().bindings[0]!;
    const invalidBody = body({
      bindings: [{ ...entry, retired: firstRetired }, { ...entry, foreignId, retired: secondRetired }],
    });
    // Valid canonical bytes and digest isolate the semantic import check.
    const payload = canonicalBytes(invalidBody);
    const imported = openState({ ...EXPECT, payload, digest: sha256Of(payload) }, EXPECT);
    expect(codesOf(imported)).toEqual(["codec-binding-conflict"]);
  });

  it("refuses a lone surrogate in a foreign ID", () => {
    const entry = { ...body().bindings[0]!, foreignId: "\ud800" };
    expect(sealState({ ...EXPECT, body: body({ bindings: [entry] }) })).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-state-invalid", path: "state.payload" }],
    });
  });

  it("seals the run, the sealed keys, the binding ledger and the baselines", () => {
    const state = sealed(body({ run: RUN_ALT, keys: [{ ...body().keys[0]!, idempotencyKey: KEY_ALT }] }));
    const read = opened(state);
    expect(read.run).toBe(RUN_ALT);
    expect(read.keys).toEqual([{ ...body().keys[0]!, idempotencyKey: KEY_ALT }]);
    expect(read.bindings).toEqual(body().bindings);
    expect(read.baselines).toEqual([baseline()]);
  });

  it("refuses a key from another run even with the original body digest", () => {
    const result = sealState({ ...EXPECT, body: body({ run: RUN_ALT }) });
    expect(refusalOf(result).diagnostics).toMatchObject([
      { code: "codec-state-invalid", path: "state.payload.keys[0].idempotencyKey" },
    ]);
  });

  it("refuses a key from another body digest even with the original run", () => {
    const result = sealState({ ...EXPECT, body: body({ keys: [{ ...SEALED_KEY, bodyDigest: D1 }] }) });
    expect(refusalOf(result).diagnostics).toMatchObject([
      { code: "codec-state-invalid", path: "state.payload.keys[0].idempotencyKey" },
    ]);
  });

  it("refuses a malformed run, an unsorted key list or a repeated opId", () => {
    expect(codesOf(sealState({ codec: "planted-file", version: "0.1.0", body: body({ run: "short" }) })))
      .toEqual(["codec-state-invalid"]);
    expect(codesOf(sealState({
      codec: "planted-file",
      version: "0.1.0",
      body: body({ keys: [SEALED_KEY, { ...SEALED_KEY, opId: "op1" + "a".repeat(26), idempotencyKey: KEY_ALT }] }),
    }))).toEqual(["codec-state-invalid"]);
    expect(codesOf(sealState({
      codec: "planted-file",
      version: "0.1.0",
      body: body({ keys: [SEALED_KEY, { ...SEALED_KEY, idempotencyKey: KEY_ALT }] }),
    }))).toEqual(["codec-state-invalid"]);
  });

  it("refuses two opIds sealed under one key", () => {
    const second = `op1${"z".repeat(26)}`;
    const result = sealState({
      codec: "planted-file",
      version: "0.1.0",
      body: body({ keys: [SEALED_KEY, { ...SEALED_KEY, opId: second }] }),
    });
    expect(codesOf(result)).toEqual(["codec-key-collision"]);
  });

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

describe("codec-state: the execution identity inside the state (M5)", () => {
  it("reads the key sealed for an opId", () => {
    expect(sealedKeyFor(body(), OP_ID)).toBe(KEY);
    expect(sealedKeyFor(body(), `op1${"c".repeat(26)}`)).toBeUndefined();
  });

  it("refuses a result key the state did not seal for its opId", () => {
    expect(checkResultKey(body(), { opId: OP_ID, idempotencyKey: KEY })).toMatchObject({ status: "ok" });
    const foreign = refusalOf(checkResultKey(body(), { opId: OP_ID, idempotencyKey: KEY_ALT }));
    expect(foreign.diagnostics[0]!.code).toBe("codec-result-foreign");
    expect(codesOf(checkResultKey(body(), { opId: `op1${"c".repeat(26)}`, idempotencyKey: KEY })))
      .toEqual(["codec-result-foreign"]);
    expect(codecKindOf("codec-result-foreign")).toBe("refused");
  });

  it("refuses the prior state's run", () => {
    const reused = refusalOf(checkRunNotReused(body(), RUN));
    expect(reused.diagnostics[0]!.code).toBe("codec-run-reused");
    expect(reused.diagnostics[0]!.path).toBe("run");
    expect(checkRunNotReused(body(), RUN_ALT)).toMatchObject({ status: "ok" });
    expect(checkRunNotReused(undefined, RUN)).toMatchObject({ status: "ok" });
    expect(codesOf(checkRunNotReused(body(), "short"))).toEqual(["codec-input-invalid"]);
  });
});

describe("codec-state: the request carries the prior state (r5 §4)", () => {
  it("declares state at the request level, in E1's field table and schema", () => {
    expect([...REQUEST_FIELDS]).toEqual(["codec", "diagrams", "state", "strict"]);
    expect([...STATE_FIELDS]).toEqual(["codec", "digest", "payload", "version"]);
    expect(CODEC_REQUEST_SCHEMA.properties).toHaveProperty("state");
    expect(CODEC_REQUEST_SCHEMA.properties.state.required).toEqual([...STATE_FIELDS]);
    expect(Object.isFrozen(CODEC_REQUEST_SCHEMA.properties.state)).toBe(true);
  });

  it("accepts a request with a valid state", () => {
    const request = {
      codec: "carrier-json",
      strict: false,
      state: sealed() as unknown,
      diagrams: { "section-a": { envelope: {}, frame: "engram-scene-px/1", ranks: [] } },
    };
    expect(validateCodecRequest(request)).toMatchObject({ status: "ok" });
  });

  it("refuses a malformed state by name", () => {
    const diagrams = { "section-a": { envelope: {}, frame: "engram-scene-px/1", ranks: [] } };
    const cases: Array<[unknown, string, string]> = [
      [42, "state", "codec-input-invalid"],
      [{ ...sealed(), digest: "not-a-digest" }, "state.digest", "codec-input-invalid"],
      [{ ...sealed(), payload: undefined }, "state.payload", "codec-input-missing"],
      [{ ...sealed(), extra: true }, "state.extra", "codec-input-invalid"],
    ];
    for (const [state, path, code] of cases) {
      const result = validateCodecRequest({ codec: "carrier-json", diagrams, state });
      expect(codesOf(result)).toEqual([code]);
      expect(refusalOf(result).diagnostics[0]!.path).toBe(path);
    }
  });
});
