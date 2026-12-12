// result-check — the delivery checks of `codec-port-contract` (r4 §4, r5 §5).
// A delivery is refused when it repeats an opId, names an operation the plan
// never held, names a deferred one (it accepts no result), carries a key that is
// not the one issued for its opId, or is malformed. Each outcome is a closed
// shape: its permitted fields are exactly those of `RESULT_FIELDS`, and no other
// field is admitted. Replaying a delivery gives the same verdict, because
// nothing here holds state.
import type { CodecDiagnostic } from "./port.js";
import type { CodecOperation, OpResult, Outcome } from "./port-plan.js";
import { OUTCOMES, RESOLUTIONS, RESULT_FIELDS } from "./port-plan.js";
import { invalid, isRecord, refuse } from "./check-internal.js";
import { IDEMPOTENCY_KEY_PATTERN } from "./port-check.js";
import type { CheckResult, PlanCheckInput } from "./port-check.js";

export function checkResults(plan: PlanCheckInput, results: readonly OpResult[]): CheckResult {
  const diagnostics: CodecDiagnostic[] = [];
  const issued = new Map<string, CodecOperation>();
  for (const operation of plan.operations) if (!issued.has(operation.opId)) issued.set(operation.opId, operation);
  const deferred = new Set(plan.deferred.map((operation) => operation.opId));
  const seen = new Set<string>();
  results.forEach((result, index) => {
    const path = String(`results[${index}]`);
    const value: unknown = result;
    const malformed = readResultShape(value, path, diagnostics);
    if (!isRecord(value)) return;
    if (seen.has(String(value.opId))) {
      diagnostics.push(conflict(`${path}.opId`, `opId appears twice in one delivery: ${String(value.opId)}`));
      return;
    }
    seen.add(String(value.opId));
    if (malformed || typeof value.opId !== "string") return;
    const planned = issued.get(value.opId);
    if (planned) {
      if (value.idempotencyKey !== planned.idempotencyKey) {
        diagnostics.push({
          kind: "refused",
          code: "codec-result-foreign",
          message: "the key is not the one issued for this opId",
          path: `${path}.idempotencyKey`,
        });
      }
      return;
    }
    if (deferred.has(value.opId)) {
      diagnostics.push(conflict(`${path}.opId`, "a deferred operation accepts no result"));
      return;
    }
    diagnostics.push({
      kind: "blocked",
      code: "codec-result-unknown-op",
      message: `no operation holds ${value.opId}`,
      path: `${path}.opId`,
    });
  });
  return diagnostics.length === 0 ? { status: "ok" } : refuse(diagnostics);
}

function conflict(path: string, message: string): CodecDiagnostic {
  return { kind: "blocked", code: "codec-result-conflict", message, path };
}

/** True when the value is not the closed shape of its outcome. */
function readResultShape(value: unknown, path: string, diagnostics: CodecDiagnostic[]): boolean {
  const before = diagnostics.length;
  if (!isRecord(value)) {
    diagnostics.push(invalid(path, "a result is an object"));
    return true;
  }
  if (typeof value.opId !== "string" || value.opId.length === 0) {
    diagnostics.push(invalid(`${path}.opId`, "opId is a non-empty string"));
  }
  if (typeof value.idempotencyKey !== "string" || !IDEMPOTENCY_KEY_PATTERN.test(value.idempotencyKey)) {
    diagnostics.push(invalid(`${path}.idempotencyKey`, "idempotencyKey is ik1 + 26 base32 characters"));
  }
  const outcome = value.outcome;
  if (!(OUTCOMES as readonly unknown[]).includes(outcome)) {
    diagnostics.push(invalid(`${path}.outcome`, "outcome is done, failed, unknown or resolved"));
    return true;
  }
  const permitted = RESULT_FIELDS[outcome as Outcome] as readonly string[];
  for (const key of Object.keys(value)) {
    if (!permitted.includes(key)) {
      diagnostics.push(invalid(`${path}.${key}`, `a ${String(outcome)} result carries no ${key}`));
    }
  }
  if (outcome === "done") {
    if (!Number.isInteger(value.status) || (value.status as number) < 100 || (value.status as number) > 599) {
      diagnostics.push(invalid(`${path}.status`, "status is an integer from 100"));
    }
    if (!Object.hasOwn(value, "response")) {
      diagnostics.push(invalid(`${path}.response`, "a done result carries its response"));
    }
  }
  if (outcome === "failed") {
    if (!Number.isInteger(value.status) || (value.status as number) < 400 || (value.status as number) > 599) {
      diagnostics.push(invalid(`${path}.status`, "a failed result is a rejection status"));
    }
  }
  if (outcome === "resolved") {
    if (!(RESOLUTIONS as readonly unknown[]).includes(value.decision)) {
      diagnostics.push(invalid(`${path}.decision`, "resolution is read-again or abandon"));
    }
    if (!Number.isInteger(value.after) || (value.after as number) < 0) {
      diagnostics.push(invalid(`${path}.after`, "resolved carries the page of the last adoption read"));
    }
  }
  return diagnostics.length > before;
}
