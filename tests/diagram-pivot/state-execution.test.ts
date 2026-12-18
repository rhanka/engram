import { describe, expect, it } from "vitest";
import { checkResultKey, checkRunNotReused, codecKindOf, sealState, sealedKeyFor } from "../../src/diagram-pivot/codecs.js";
import {
  OP_ID, KEY, KEY_ALT, SEALED_KEY, RUN, RUN_ALT, D1, body, EXPECT, refusalOf, codesOf,
} from "./state-helpers.js";

describe("codec-state: what the payload holds", () => {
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
