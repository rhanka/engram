// engram.codec-port/0.1 — the sealed state body validators (r5 §2.6/§3).
// The body carries baseline digests, record bindings and an occurrence ledger.
// Remote states also seal the run and execution keys.
import { CODEC_STATE_FORMAT } from "./codes.js";
import type { CodecDiagnostic } from "./port.js";
import { compareCodePoints } from "./order.js";
import { isRecord } from "./check-internal.js";
import { DIGEST_PATTERN, RUN_PATTERN } from "./keys.js";
import { checkLedger } from "./ledger.js";
import { readSealedKeys } from "./state-keys.js";
import { nonEmpty, stateInvalid, unknownFields } from "./state-shape.js";

const BODY_FIELDS = Object.freeze(["baselines", "bindings", "format", "keys", "recordBindings", "run"] as const);
const BASELINE_FIELDS = Object.freeze([
  "documentDigest",
  "projectionDigest",
  "sectionId",
  "semanticDigest",
  "viewDigest",
  "viewId",
] as const);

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
export function bodyDiagnostics(value: unknown, base: string, allowRanks = false): CodecDiagnostic[] {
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
  const run = typeof value.run === "string" && RUN_PATTERN.test(value.run) ? value.run : undefined;
  if (value.run === undefined && Array.isArray(value.keys) && value.keys.length > 0) {
    diagnostics.push(stateInvalid(`${base}.run`, "execution keys require a run"));
  } else if (value.run !== undefined && run === undefined) {
    diagnostics.push(stateInvalid(`${base}.run`, "run is 22 to 64 characters of [A-Za-z0-9_-]"));
  }
  readSealedKeys(value.keys, `${base}.keys`, run, diagnostics);
  const recordBindings = `${base}.recordBindings`;
  if (!isRecord(value.recordBindings)) {
    diagnostics.push(stateInvalid(recordBindings, "recordBindings maps foreign element IDs to record refs"));
  } else {
    for (const [foreignId, ref] of Object.entries(value.recordBindings)) {
      const path = `${recordBindings}[${JSON.stringify(foreignId)}]`;
      nonEmpty(foreignId, path, diagnostics);
      nonEmpty(ref, path, diagnostics);
    }
  }
  const ledger = checkLedger(value.bindings, `${base}.bindings`, allowRanks);
  if (ledger.status !== "ok") diagnostics.push(...ledger.diagnostics);
  readBaselines(value.baselines, `${base}.baselines`, diagnostics);
  return diagnostics;
}
