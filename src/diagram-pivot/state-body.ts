// engram.codec-port/0.1 — the sealed state body validators (r5 §2.6/§3).
// The body carries the run, the sealed keys of the execution identity (M5), the
// binding ledger and the baseline digests. Every fault is `codec-state-invalid`
// at its own path under `state.payload`; a repeated execution key is the ledger
// collision the body cannot hold.
import { CODEC_STATE_FORMAT } from "./codes.js";
import type { CodecDiagnostic } from "./port.js";
import { IDEMPOTENCY_KEY_PATTERN, PLAN_ID_PATTERN } from "./port-check.js";
import { compareCodePoints } from "./order.js";
import { isRecord } from "./check-internal.js";
import { DIGEST_PATTERN, RUN_PATTERN } from "./keys.js";
import { readLedger } from "./ledger.js";

const BODY_FIELDS = Object.freeze(["baselines", "bindings", "format", "keys", "run"] as const);
const KEY_FIELDS = Object.freeze(["idempotencyKey", "opId"] as const);
const BASELINE_FIELDS = Object.freeze([
  "documentDigest",
  "projectionDigest",
  "sectionId",
  "semanticDigest",
  "viewDigest",
  "viewId",
] as const);

/** A body fault: the state's own closed code, at the faulting path. */
export function stateInvalid(path: string, message: string): CodecDiagnostic {
  return { kind: "refused", code: "codec-state-invalid", message, path };
}

export function nonEmpty(value: unknown, path: string, diagnostics: CodecDiagnostic[]): value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    diagnostics.push(stateInvalid(path, `${path} is a non-empty string`));
    return false;
  }
  return true;
}

/** A closed level of the body: a field its table does not name is refused. */
export function unknownFields(
  value: Record<string, unknown>,
  fields: readonly string[],
  base: string,
  diagnostics: CodecDiagnostic[],
): void {
  for (const field of Object.keys(value)) {
    if (!fields.includes(field)) diagnostics.push(stateInvalid(`${base}.${field}`, `unknown field: ${field}`));
  }
}

function readSealedKeys(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (!Array.isArray(value)) {
    diagnostics.push(stateInvalid(path, "keys is an array of sealed keys"));
    return;
  }
  const seen = new Set<string>();
  const sealedKeys: string[] = [];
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
    } else if (sealedKeys.includes(key)) {
      diagnostics.push({
        kind: "refused",
        code: "codec-key-collision",
        message: `two opIds sealed under one key: ${key}`,
        path: `${at}.idempotencyKey`,
      });
    } else {
      sealedKeys.push(key);
    }
  });
}

function readBaselines(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (!Array.isArray(value)) {
    diagnostics.push(stateInvalid(path, "baselines is an array"));
    return;
  }
  let previous: string | undefined;
  value.forEach((candidate, index) => {
    const at = `${path}[${index}]`;
    if (!isRecord(candidate)) {
      diagnostics.push(stateInvalid(at, "a baseline is an object"));
      return;
    }
    unknownFields(candidate, BASELINE_FIELDS, at, diagnostics);
    const sectionId = candidate.sectionId;
    if (typeof sectionId !== "string" || sectionId.trim().length === 0) {
      diagnostics.push(stateInvalid(`${at}.sectionId`, "sectionId is a non-empty string"));
    } else if (previous !== undefined && compareCodePoints(previous, sectionId) >= 0) {
      diagnostics.push(stateInvalid(`${at}.sectionId`, "baselines are ordered by sectionId, once each"));
    } else {
      previous = sectionId;
    }
    if (typeof candidate.viewId !== "string" || candidate.viewId.trim().length === 0) {
      diagnostics.push(stateInvalid(`${at}.viewId`, "viewId is a non-empty string"));
    }
    for (const field of ["documentDigest", "projectionDigest", "semanticDigest", "viewDigest"] as const) {
      if (typeof candidate[field] !== "string" || !DIGEST_PATTERN.test(candidate[field] as string)) {
        diagnostics.push(stateInvalid(`${at}.${field}`, `${field} is 64 lower-case hex characters`));
      }
    }
  });
}

/** Every body fault under `base`, the path prefix the payload carries. */
export function bodyDiagnostics(value: unknown, base: string): CodecDiagnostic[] {
  const diagnostics: CodecDiagnostic[] = [];
  if (!isRecord(value)) {
    diagnostics.push(stateInvalid(base, "the payload is a canonical JSON object"));
    return diagnostics;
  }
  unknownFields(value, BODY_FIELDS, base, diagnostics);
  if (value.format !== CODEC_STATE_FORMAT) {
    diagnostics.push({
      kind: "refused",
      code: "codec-state-version",
      message: `a state payload carries ${CODEC_STATE_FORMAT}`,
      path: `${base}.format`,
    });
  }
  if (typeof value.run !== "string" || !RUN_PATTERN.test(value.run)) {
    diagnostics.push(stateInvalid(`${base}.run`, "run is 22 to 64 characters of [A-Za-z0-9_-]"));
  }
  readSealedKeys(value.keys, `${base}.keys`, diagnostics);
  const ledger = readLedger(value.bindings, `${base}.bindings`);
  if (ledger.status !== "ok") diagnostics.push(...ledger.diagnostics);
  readBaselines(value.baselines, `${base}.baselines`, diagnostics);
  return diagnostics;
}
