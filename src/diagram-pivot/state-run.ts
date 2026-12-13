// engram.codec-port/0.1 — the run sealed in a state (ERRATUM-r5.1 M5).
// One `run` belongs to one plan on one bound destination; it is sealed in the
// state, so a later plan of the same lineage reusing it is `codec-run-reused`.
// Each accepted operation's idempotency key is sealed for its `opId`: a result
// whose key is not sealed is `codec-result-foreign`, state unchanged.
import type { CodecDiagnostic } from "./port.js";
import type { CheckResult } from "./port-check.js";
import { invalid, refuse } from "./check-internal.js";
import { RUN_PATTERN } from "./keys.js";
import type { CodecStateBody } from "./state.js";

/** The key sealed for an `opId`, or undefined when nothing was sealed. */
export function sealedKeyFor(body: CodecStateBody, opId: string): string | undefined {
  return body.keys.find((entry) => entry.opId === opId)?.idempotencyKey;
}

/** Refuses a result whose key is not the one this state sealed for its opId. */
export function checkResultKey(
  body: CodecStateBody,
  result: { readonly opId: string; readonly idempotencyKey: string },
): CheckResult {
  const sealed = sealedKeyFor(body, result.opId);
  if (sealed !== undefined && sealed === result.idempotencyKey) return { status: "ok" };
  const message = sealed === undefined
    ? `no key is sealed for ${result.opId}`
    : "the key is not the one sealed for this opId";
  return refuse([{ kind: "refused", code: "codec-result-foreign", message, path: "idempotencyKey" }]);
}

/** Refuses the prior state's run: a run belongs to one plan on one destination. */
export function checkRunNotReused(prior: CodecStateBody | undefined, run: string): CheckResult {
  const diagnostics: CodecDiagnostic[] = [];
  if (typeof run !== "string" || !RUN_PATTERN.test(run)) {
    diagnostics.push(invalid("run", "run is 22 to 64 characters of [A-Za-z0-9_-]"));
  }
  if (diagnostics.length === 0 && prior !== undefined && prior.run === run) {
    diagnostics.push({
      kind: "refused",
      code: "codec-run-reused",
      message: "the prior state already holds this run",
      path: "run",
    });
  }
  return diagnostics.length === 0 ? { status: "ok" } : refuse(diagnostics);
}
