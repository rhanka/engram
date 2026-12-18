import { describe, expect, it } from "vitest";
import { RESULT_FIELDS, checkResults, codecKindOf } from "../../src/diagram-pivot/codecs.js";
import type { OpResult } from "../../src/diagram-pivot/codecs.js";
import { planId, operation, deferred, refusalOf, codesOf, refusedPath } from "./port-helpers.js";

describe("codec-port-contract: closed result shapes", () => {
  const planned = operation({ opId: planId("k"), effect: "create", method: "POST" });
  const input = { operations: [planned], deferred: [] };
  const base = { opId: planned.opId, idempotencyKey: planned.idempotencyKey };
  const done: OpResult = { ...base, outcome: "done", status: 201, response: { id: "widget-1" } };
  const failed: OpResult = { ...base, outcome: "failed", status: 404 };
  const unknownOutcome: OpResult = { ...base, outcome: "unknown" };
  const resolved: OpResult = { ...base, outcome: "resolved", decision: "read-again", after: 0 };

  it("accepts each outcome with exactly its permitted fields", () => {
    for (const result of [done, failed, unknownOutcome, resolved]) {
      expect(checkResults(input, [result]), result.outcome).toEqual({ status: "ok" });
    }
    expect([...RESULT_FIELDS.done]).toEqual(["idempotencyKey", "opId", "outcome", "response", "status"]);
    expect([...RESULT_FIELDS.failed]).toEqual(["idempotencyKey", "opId", "outcome", "status"]);
    expect([...RESULT_FIELDS.unknown]).toEqual(["idempotencyKey", "opId", "outcome"]);
    expect([...RESULT_FIELDS.resolved]).toEqual(["after", "decision", "idempotencyKey", "opId", "outcome"]);
  });

  it("refuses a field its outcome does not permit", () => {
    const cases: Array<[OpResult, string]> = [
      [{ ...done, retry: 1 } as unknown as OpResult, "results[0].retry"],
      [{ ...unknownOutcome, status: 200 } as unknown as OpResult, "results[0].status"],
      [{ ...unknownOutcome, response: {} } as unknown as OpResult, "results[0].response"],
      [{ ...failed, response: {} } as unknown as OpResult, "results[0].response"],
      [{ ...resolved, status: 200 } as unknown as OpResult, "results[0].status"],
      [{ ...resolved, decision: "absent" } as unknown as OpResult, "results[0].decision"],
    ];
    for (const [result, path] of cases) {
      const refusal = refusalOf(checkResults(input, [result]));
      expect(codesOf(refusal)).toContain("codec-input-invalid");
      expect(refusal.diagnostics.map((diagnostic) => diagnostic.path)).toContain(path);
    }
  });

  it("refuses a result that is not an object, without throwing", () => {
    for (const value of [null, "done", [], 42]) {
      const run = (): unknown => checkResults(input, [value as unknown as OpResult]);
      expect(run, String(value)).not.toThrow();
      const refusal = refusalOf(run());
      expect(codesOf(refusal)).toEqual(["codec-input-invalid"]);
      expect(refusal.diagnostics[0]!.path).toBe("results[0]");
    }
  });

  it("refuses an opId twice in one delivery", () => {
    const result = checkResults(input, [done, { ...done }]);
    expect(codesOf(result)).toEqual(["codec-result-conflict"]);
    expect(codecKindOf("codec-result-conflict")).toBe("blocked");
  });

  it("refuses a result for an operation the plan never held", () => {
    const foreign = { ...done, opId: planId("z") };
    expect(codesOf(checkResults(input, [foreign]))).toEqual(["codec-result-unknown-op"]);
  });

  it("refuses a result for a deferred operation, which accepts none", () => {
    const reading = deferred({ opId: planId("m") });
    const result = checkResults({ operations: [], deferred: [reading] }, [{ ...base, opId: reading.opId, outcome: "unknown" }]);
    expect(codesOf(result)).toEqual(["codec-result-conflict"]);
  });

  it("refuses a key that is not the one issued for its opId", () => {
    const foreignKey = { ...done, idempotencyKey: `ik1${"d".repeat(26)}` };
    const result = checkResults(input, [foreignKey]);
    expect(codesOf(result)).toEqual(["codec-result-foreign"]);
    expect(codecKindOf("codec-result-foreign")).toBe("refused");
  });

  it("refuses the removed `absent` decision and a resolved without its page", () => {
    const absent = { ...base, outcome: "resolved", decision: "absent", after: 0 } as unknown as OpResult;
    expect(codesOf(checkResults(input, [absent]))).toEqual(["codec-input-invalid"]);
    expect(refusedPath(checkResults(input, [absent]))).toBe("results[0].decision");

    const withoutPage = { ...base, outcome: "resolved", decision: "read-again" } as unknown as OpResult;
    expect(codesOf(checkResults(input, [withoutPage]))).toEqual(["codec-input-invalid"]);
    expect(refusedPath(checkResults(input, [withoutPage]))).toBe("results[0].after");
  });

  it("refuses a malformed outcome, status or response", () => {
    const cases: OpResult[] = [
      { ...done, outcome: "failed", status: 42 } as OpResult,
      { ...base, outcome: "done", status: 200 } as OpResult,
      { ...base, idempotencyKey: "", outcome: "unknown" } as OpResult,
      { ...done, outcome: "landed" } as unknown as OpResult,
      { ...base, outcome: "failed", status: 200 } as OpResult,
    ];
    for (const result of cases) {
      const codes = codesOf(checkResults(input, [result]));
      expect(codes.length).toBeGreaterThan(0);
      expect(codes.every((code) => code === "codec-input-invalid")).toBe(true);
    }
  });

  it("validates a replayed delivery to the same verdict", () => {
    const first = checkResults(input, [done]);
    const second = checkResults(input, [{ ...done }]);
    expect(first).toEqual({ status: "ok" });
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});
