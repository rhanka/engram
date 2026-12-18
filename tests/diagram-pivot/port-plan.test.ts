import { describe, expect, it } from "vitest";
import { EFFECT_METHOD, EFFECTS, HTTP_METHODS, checkPlan, compareCodePoints } from "../../src/diagram-pivot/codecs.js";
import type { CodecOperation } from "../../src/diagram-pivot/codecs.js";
import { planId, operation, deferred, refusalOf, codesOf, refusedPath } from "./port-helpers.js";

describe("codec-port-contract: plan-check", () => {
  it("accepts a plan whose ready operation depends on a deferred one", () => {
    const reading = deferred({ opId: planId("d") });
    const writing = operation({ opId: planId("e"), dependsOn: [reading.opId] });
    expect(checkPlan({ operations: [writing], deferred: [reading] })).toEqual({ status: "ok" });
  });

  it("refuses an opId twice in one plan", () => {
    const twice = planId("f");
    const result = checkPlan({ operations: [operation({ opId: twice })], deferred: [deferred({ opId: twice })] });
    expect(codesOf(result)).toEqual(["codec-plan-invalid"]);
    expect(refusedPath(result)).toMatch(/deferred\[0\]\.opId/);
  });

  it("refuses an unknown dependency and a planted cycle", () => {
    const unknown = checkPlan({ operations: [operation({ dependsOn: [planId("z")] })], deferred: [] });
    expect(codesOf(unknown)).toEqual(["codec-plan-invalid"]);
    expect(refusedPath(unknown)).toMatch(/operations\[0\]\.dependsOn/);

    const first = operation({ opId: planId("g") });
    const second = operation({ opId: planId("h"), dependsOn: [first.opId] });
    const cyclic = { ...first, dependsOn: [second.opId] };
    const cycle = checkPlan({ operations: [cyclic, second], deferred: [] });
    expect(codesOf(cycle)).toEqual(["codec-plan-invalid"]);

    const self = checkPlan({
      operations: [operation({ opId: planId("i"), dependsOn: [planId("i")] })],
      deferred: [],
    });
    expect(codesOf(self)).toEqual(["codec-plan-invalid"]);
  });

  it("names the cycle members only, never their dependants", () => {
    const first = operation({ opId: planId("g") });
    const second = operation({ opId: planId("h") });
    const cycling = [{ ...first, dependsOn: [second.opId] }, { ...second, dependsOn: [first.opId] }];
    const downstream = operation({ opId: planId("k"), dependsOn: [second.opId] });
    const result = checkPlan({ operations: [...cycling, downstream], deferred: [] });
    expect(codesOf(result)).toEqual(["codec-plan-invalid"]);
    const message = refusalOf(result).diagnostics.find((diagnostic) => diagnostic.message.startsWith("dependency cycle"));
    expect(message).toBeDefined();
    expect(message!.message).toBe(`dependency cycle: ${planId("g")}, ${planId("h")}`);
  });

  it("refuses an operation whose method contradicts its effect", () => {
    const rows: Array<[CodecOperation["effect"], string]> = [
      ["create", "GET"],
      ["read", "POST"],
      ["update", "PUT"],
      ["delete", "PATCH"],
    ];
    for (const [effect, method] of rows) {
      const result = checkPlan({ operations: [operation({ effect, method: method as never })], deferred: [] });
      expect(codesOf(result)).toEqual(["codec-plan-invalid"]);
    }
    expect(EFFECT_METHOD).toEqual({ read: "GET", create: "POST", update: "PATCH", delete: "DELETE" });
    expect([...EFFECTS]).toEqual(["read", "create", "update", "delete"]);
    expect([...HTTP_METHODS]).toEqual(["GET", "POST", "PATCH", "DELETE"]);
  });

  it("refuses an effect or a method outside its closed vocabulary", () => {
    const rows: Array<[Partial<CodecOperation>, string]> = [
      [{ effect: "publish" as never }, "operations[0].effect"],
      [{ method: "PUT" as never }, "operations[0].method"],
      [{ method: undefined as never }, "operations[0].method"],
      [{ effect: "publish" as never, method: undefined as never }, "operations[0].method"],
    ];
    for (const [overrides, path] of rows) {
      const result = refusalOf(checkPlan({ operations: [operation(overrides)], deferred: [] }));
      expect(codesOf(result).every((code) => code === "codec-plan-invalid")).toBe(true);
      expect(result.diagnostics.map((diagnostic) => diagnostic.path)).toContain(path);
    }
    const deferredEffect = checkPlan({ operations: [], deferred: [deferred({ effect: "publish" as never })] });
    expect(codesOf(deferredEffect)).toEqual(["codec-plan-invalid"]);
    expect(refusedPath(deferredEffect)).toBe("deferred[0].effect");
  });

  it("refuses a malformed opId or idempotencyKey", () => {
    const badIds = [`op1${"a".repeat(25)}`, `op1${"a".repeat(27)}`, `op1${"A".repeat(26)}`, `op2${"a".repeat(26)}`, ""];
    for (const opId of badIds) {
      expect(codesOf(checkPlan({ operations: [operation({ opId })], deferred: [] }))).toEqual(["codec-plan-invalid"]);
    }
    const badKeys = ["", "ik1", `ik1${"b".repeat(25)}`, `ik1${"1".repeat(26)}`, `bk1${"b".repeat(26)}`];
    for (const idempotencyKey of badKeys) {
      expect(codesOf(checkPlan({ operations: [operation({ idempotencyKey })], deferred: [] })))
        .toEqual(["codec-plan-invalid"]);
    }
  });

  it("reports every violation in a stable order", () => {
    const twice = planId("j");
    const result = checkPlan({
      operations: [operation({ opId: twice, effect: "delete", method: "POST" })],
      deferred: [deferred({ opId: twice })],
    });
    expect(codesOf(result)).toEqual(["codec-plan-invalid", "codec-plan-invalid"]);
    const paths = refusalOf(result).diagnostics.map((diagnostic) => diagnostic.path ?? "");
    expect(paths.length).toBeGreaterThan(1);
    expect([...paths].sort(compareCodePoints)).toEqual(paths);
  });
});
