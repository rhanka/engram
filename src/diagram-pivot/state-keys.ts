import type { CodecDiagnostic } from "./port.js";
import { IDEMPOTENCY_KEY_PATTERN, PLAN_ID_PATTERN } from "./port-check.js";
import { compareCodePoints } from "./order.js";
import { isRecord } from "./check-internal.js";
import { DIGEST_PATTERN, idempotencyKeyOf } from "./keys.js";
import { stateInvalid, unknownFields } from "./state-shape.js";
import type { SealedKey } from "./state.js";

const KEY_FIELDS = ["bodyDigest", "idempotencyKey", "opId"] as const;

export function readSealedKeys(value: unknown, path: string, run: string | undefined, diagnostics: CodecDiagnostic[]): void {
  if (!Array.isArray(value)) {
    diagnostics.push(stateInvalid(path, "keys is an array of sealed keys"));
    return;
  }
  const before = diagnostics.length;
  const seen = new Set<string>();
  const sealedKeys = new Set<string>();
  let previousOpId: string | undefined;
  value.forEach((candidate, index) => {
    const at = `${path}[${index}]`;
    if (!isRecord(candidate)) {
      diagnostics.push(stateInvalid(at, "a sealed key is an object"));
      return;
    }
    unknownFields(candidate, KEY_FIELDS, at, diagnostics);
    const opId = candidate.opId;
    if (typeof opId !== "string" || !PLAN_ID_PATTERN.test(opId)) {
      diagnostics.push(stateInvalid(`${at}.opId`, "opId is op1 + 26 base32 characters"));
    } else if (seen.has(opId)) {
      diagnostics.push(stateInvalid(`${at}.opId`, `opId appears twice: ${opId}`));
    } else {
      if (previousOpId !== undefined && compareCodePoints(previousOpId, opId) > 0) {
        diagnostics.push(stateInvalid(`${at}.opId`, "keys are ordered by opId"));
      }
      previousOpId = opId;
      seen.add(opId);
    }
    const key = candidate.idempotencyKey;
    if (typeof key !== "string" || !IDEMPOTENCY_KEY_PATTERN.test(key)) {
      diagnostics.push(stateInvalid(`${at}.idempotencyKey`, "idempotencyKey is ik1 + 26 base32 characters"));
    } else if (sealedKeys.has(key)) {
      diagnostics.push({
        kind: "refused",
        code: "codec-key-collision",
        message: `two opIds sealed under one key: ${key}`,
        path: `${at}.idempotencyKey`,
      });
    } else {
      sealedKeys.add(key);
    }
    if (typeof candidate.bodyDigest !== "string" || !DIGEST_PATTERN.test(candidate.bodyDigest)) {
      diagnostics.push(stateInvalid(`${at}.bodyDigest`, "bodyDigest is 64 lower-case hex characters"));
    }
  });
  if (run === undefined || diagnostics.length !== before) return;
  for (const [index, entry] of (value as SealedKey[]).entries()) {
    const derived = idempotencyKeyOf({ run, opId: entry.opId, bodyDigest: entry.bodyDigest });
    if (derived.status !== "ok" || derived.key !== entry.idempotencyKey) {
      diagnostics.push(stateInvalid(`${path}[${index}].idempotencyKey`, "idempotencyKey must derive from the run, opId and bodyDigest"));
    }
  }
}
