import { expect } from "vitest";
import { createHash } from "node:crypto";
import { CODEC_STATE_FORMAT, openState, sealState } from "../../src/diagram-pivot/codecs.js";
import type { Baseline, CodecState, CodecStateBody, Refused } from "../../src/diagram-pivot/codecs.js";

export const OCCURRENCE = "k1ynfzf4hgxc3msuueynevyfpsde";
export const OP_ID = "op1s2ud7doog6uhffxvcqrydwiobb";
export const KEY = "ik1grid6eapduhxnq3w7uqrfa7js2";
export const KEY_ALT = "ik1b7eanxznomfrohytqeb56m2epr";
export const BODY_DIGEST = "a7c3b7744baec3bf474ba6be78e38858965e4b88b240ba2f06642335f6d22ccf";
export const SEALED_KEY = { opId: OP_ID, idempotencyKey: KEY, bodyDigest: BODY_DIGEST };
export const RUN = "run-token-0123456789ab";
export const RUN_ALT = "run-token-ba9876543210zz";
export const D1 = "a".repeat(64);
export const D2 = "b".repeat(64);
export const D3 = "c".repeat(64);
export const D4 = "d".repeat(64);

export function baseline(overrides: Partial<Baseline> = {}): Baseline {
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

export function body(overrides: Partial<CodecStateBody> = {}): CodecStateBody {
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

export const EXPECT = { codec: "planted-file", version: "0.1.0" };

export function refusalOf(result: unknown): Refused {
  expect(result).toMatchObject({ status: "refused" });
  return result as Refused;
}

export function codesOf(result: unknown): string[] {
  return refusalOf(result).diagnostics.map((diagnostic) => diagnostic.code);
}

export function sha256Of(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function sealed(state?: CodecStateBody): CodecState {
  const result = sealState({ ...EXPECT, body: state ?? body() });
  expect(result).toMatchObject({ status: "ok" });
  if (result.status !== "ok") throw new Error("unreachable");
  return result.state;
}

export function opened(state: CodecState): CodecStateBody {
  const result = openState(state, EXPECT);
  expect(result).toMatchObject({ status: "ok" });
  if (result.status !== "ok") throw new Error("unreachable");
  return result.body;
}
