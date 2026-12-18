// engram.codec-port/0.1 — the key derivations of r5 §2.2 and §5.1.
// An occurrence is addressed by `(viewId, recordRef, n)` and a plan operation by
// `(codec, sectionId, objectKey, step, page)`; `keys-base32` turns a tuple into
// its `k1`/`op1`/`ik1` key. A key is recomputed, never trusted, and two tuples
// under one key are refused (`codec-key-collision`). Owner decision 12/12:
// repeats are designed, not built — `n > 0` is refused with
// `codec-occurrence-repeated`.
import type { CodecDiagnostic, Refused } from "./port.js";
import type { Step } from "./port-plan.js";
import { PLAN_ID_PATTERN } from "./port-check.js";
import type { CheckResult } from "./port-check.js";
import { invalid, refuse } from "./check-internal.js";
import { deriveKey, deriveOccurrenceKey } from "./keys-base32.js";
import type { Keyed } from "./keys-base32.js";

export type { Keyed };

export const OCCURRENCE_KEY_PATTERN = /^k1[a-z2-7]{26}$/;
/** r5 §5.1: an opaque token the host mints for one plan on one destination. */
export const RUN_PATTERN = /^[A-Za-z0-9_-]{22,64}$/;
/** r5 §3: 64 lower-case hex characters of SHA-256. */
export const DIGEST_PATTERN = /^[0-9a-f]{64}$/;
/** r5 §5.1: the six steps of a plan; `attempt` is not part of the identity (M5). */
export const OP_STEPS = Object.freeze(["create", "update", "delete", "adopt", "verify", "pull"] as const);

export interface OccurrenceAddress {
  readonly viewId: string;
  readonly recordRef: string;
  readonly n?: number;
}

export interface KeyedTuple extends OccurrenceAddress {
  readonly key: string;
}

export interface OpIdAddress {
  readonly codec: string;
  readonly sectionId: string;
  readonly objectKey: string;
  readonly step: Step;
  readonly page: number;
}

export interface ExecutionAddress {
  readonly run: string;
  readonly opId: string;
  readonly bodyDigest: string;
}

function nonEmpty(value: unknown, path: string, diagnostics: CodecDiagnostic[]): value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    diagnostics.push(invalid(path, `${path} is a non-empty string`));
    return false;
  }
  return true;
}

function rankOf(n: number | undefined, diagnostics: CodecDiagnostic[], allowRanks: boolean): number {
  const rank = n ?? 0;
  if (!Number.isInteger(rank) || rank < 0) {
    diagnostics.push(invalid("n", "n is an integer from 0"));
    return 0;
  }
  if (rank > 0 && !allowRanks) {
    diagnostics.push({
      kind: "refused",
      code: "codec-occurrence-repeated",
      message: "a rank above 0 is designed, not built: n is 0 in engram.codec-port/0.1",
      path: "n",
    });
  }
  return rank;
}

/** The occurrenceKey of `(viewId, recordRef, n)`, recomputed from the tuple. */
export function occurrenceKey(address: OccurrenceAddress, allowRanks = false): Keyed | Refused {
  const diagnostics: CodecDiagnostic[] = [];
  nonEmpty(address.viewId, "viewId", diagnostics);
  nonEmpty(address.recordRef, "recordRef", diagnostics);
  const rank = rankOf(address.n, diagnostics, allowRanks);
  if (diagnostics.length > 0) return refuse(diagnostics);
  return deriveOccurrenceKey(address.viewId, address.recordRef, rank);
}

/** Recomputes the key of an address: a presented key is checked, never trusted. */
export function verifyOccurrenceKey(key: string, address: OccurrenceAddress, allowRanks = false): CheckResult {
  if (typeof key !== "string" || !OCCURRENCE_KEY_PATTERN.test(key)) {
    return refuse([invalid("key", "key is k1 + 26 base32 characters")]);
  }
  const computed = occurrenceKey(address, allowRanks);
  if (computed.status !== "ok") return computed;
  if (computed.key === key) return { status: "ok" };
  return refuse([{
    kind: "refused",
    code: "codec-key-collision",
    message: "the key is not the one this tuple derives",
    path: "key",
  }]);
}

/** One key per tuple: a second tuple under a key is `codec-key-collision`. */
export function checkKeyTuples(tuples: readonly KeyedTuple[], allowRanks = false): CheckResult {
  const diagnostics: CodecDiagnostic[] = [];
  const byKey = new Map<string, OccurrenceAddress>();
  tuples.forEach((tuple, index) => {
    const verdict = verifyOccurrenceKey(tuple.key, tuple, allowRanks);
    if (verdict.status !== "ok") {
      for (const diagnostic of verdict.diagnostics) {
        diagnostics.push({ ...diagnostic, path: `tuples[${index}].${diagnostic.path ?? "key"}` });
      }
      return;
    }
    const previous = byKey.get(tuple.key);
    if (previous && (previous.viewId !== tuple.viewId || previous.recordRef !== tuple.recordRef
        || (previous.n ?? 0) !== (tuple.n ?? 0))) {
      diagnostics.push({
        kind: "refused",
        code: "codec-key-collision",
        message: "two different occurrence tuples derive this key",
        path: `tuples[${index}].key`,
      });
    } else {
      byKey.set(tuple.key, tuple);
    }
  });
  return diagnostics.length === 0 ? { status: "ok" } : refuse(diagnostics);
}

/** r5 §5.1: `op1` over codec, section, object key, step and page (M5: no attempt). */
export function opIdOf(address: OpIdAddress): Keyed | Refused {
  const diagnostics: CodecDiagnostic[] = [];
  nonEmpty(address.codec, "codec", diagnostics);
  nonEmpty(address.sectionId, "sectionId", diagnostics);
  nonEmpty(address.objectKey, "objectKey", diagnostics);
  if (!(OP_STEPS as readonly unknown[]).includes(address.step)) {
    diagnostics.push(invalid("step", "step is one of the six plan steps"));
  }
  if (!Number.isInteger(address.page) || address.page < 0) {
    diagnostics.push(invalid("page", "page is an integer from 0"));
  }
  if (diagnostics.length > 0) return refuse(diagnostics);
  return deriveKey("op1", [address.codec, address.sectionId, address.objectKey, address.step, address.page]);
}

/** r5 §5.1: `ik1` over run, opId and the digest of the issued body. */
export function idempotencyKeyOf(address: ExecutionAddress): Keyed | Refused {
  const diagnostics: CodecDiagnostic[] = [];
  if (typeof address.run !== "string" || !RUN_PATTERN.test(address.run)) {
    diagnostics.push(invalid("run", "run is 22 to 64 characters of [A-Za-z0-9_-]"));
  }
  if (typeof address.opId !== "string" || !PLAN_ID_PATTERN.test(address.opId)) {
    diagnostics.push(invalid("opId", "opId is op1 + 26 base32 characters"));
  }
  if (typeof address.bodyDigest !== "string" || !DIGEST_PATTERN.test(address.bodyDigest)) {
    diagnostics.push(invalid("bodyDigest", "bodyDigest is 64 lower-case hex characters"));
  }
  if (diagnostics.length > 0) return refuse(diagnostics);
  return deriveKey("ik1", [address.run, address.opId, address.bodyDigest]);
}
