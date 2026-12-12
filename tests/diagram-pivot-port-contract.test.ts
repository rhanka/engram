import { describe, expect, it } from "vitest";
import {
  CHANGE_LIST_FORMAT,
  CODEC_CONTRACTS,
  CODEC_DIAGNOSTICS,
  CODEC_DIAGNOSTIC_KINDS,
  CODEC_IDS,
  CODEC_PORT_CONTRACT,
  CODEC_REQUEST_FORMAT,
  CODEC_REQUEST_SCHEMA,
  DIAGRAM_FIELDS,
  EFFECT_METHOD,
  PULL_PAGE_BOUND,
  RANK_FIELDS,
  REQUEST_FIELDS,
  checkPlan,
  checkPullPages,
  checkResults,
  codecKindOf,
  compareCodePoints,
  createCodecRegistry,
  listCodecs,
  registerCodec,
  resolveCodec,
  validateCodecRequest,
} from "../src/diagram-pivot/codecs.js";
import type { CodecOperation, DeferredOperation, OpResult, Refused } from "../src/diagram-pivot/codecs.js";

// RED `codec-port-contract` (NOTE-diagram-pivot.r4.md §4, r5 §4, ERRATUM-r5.1):
// the published request schema equals the runtime validator, an unknown field is
// refused, plan and result checks catch duplicate ids, unknown dependencies and
// a cycle, and a pull that would never end is refused. Contract ids stay 0.x
// (owner rule 12/12): a whole-number version is never published.

interface MutableDiagram {
  envelope?: unknown;
  frame?: string;
  ranks?: unknown;
  shapes?: unknown;
}

interface MutableRequest {
  codec?: unknown;
  strict?: unknown;
  diagrams?: Record<string, MutableDiagram> | unknown;
}

function planId(seed: string): string {
  return `op1${seed.padEnd(26, "a").slice(0, 26)}`;
}

function keyOf(seed: string): string {
  return `ik1${seed.padEnd(26, "b").slice(0, 26)}`;
}

function operation(overrides: Partial<CodecOperation> = {}): CodecOperation {
  return {
    opId: planId("b"),
    effect: "create",
    method: "POST",
    path: "/widgets",
    body: { label: "planted" },
    idempotencyKey: keyOf("c"),
    dependsOn: [],
    batchable: false,
    ...overrides,
  };
}

function deferred(overrides: Partial<DeferredOperation> = {}): DeferredOperation {
  return { opId: planId("d"), effect: "read", dependsOn: [], ...overrides };
}

function refusalOf(result: unknown): Refused {
  expect(result).toMatchObject({ status: "refused" });
  return result as Refused;
}

function codesOf(result: unknown): string[] {
  return refusalOf(result).diagnostics.map((diagnostic) => diagnostic.code);
}

function refusedPath(result: unknown): string {
  return refusalOf(result).diagnostics[0]!.path ?? "";
}

function validRequest(): MutableRequest {
  return {
    codec: "carrier-json",
    strict: false,
    diagrams: {
      "section-a": {
        envelope: { format: "engram.envelope/0.1" },
        frame: "engram-scene-px/1",
        ranks: [],
        shapes: { shapes: [] },
      },
    },
  };
}

function diagramOf(request: MutableRequest): MutableDiagram {
  const diagrams = request.diagrams as Record<string, MutableDiagram>;
  const section = diagrams["section-a"];
  if (!section) throw new Error("planted fixture lost its section");
  return section;
}

describe("codec-port-contract: contract identifiers stay 0.x", () => {
  it("publishes 0.x semver ids only", () => {
    const ids = [CODEC_PORT_CONTRACT, CODEC_REQUEST_FORMAT, CHANGE_LIST_FORMAT];
    expect(ids).toEqual([...new Set(ids)]);
    for (const id of ids) expect(id).toMatch(/^engram\.[a-z][a-z-]*\/0\.\d+$/);
    expect(CODEC_PORT_CONTRACT).toBe("engram.codec-port/0.1");
    expect(CODEC_REQUEST_FORMAT).toBe("engram.codec-request/0.1");
    expect(CHANGE_LIST_FORMAT).toBe("engram.diagram-change-list/0.1");
  });

  it("carries one frozen contract map naming the same three ids", () => {
    expect(Object.isFrozen(CODEC_CONTRACTS)).toBe(true);
    expect(new Set(Object.values(CODEC_CONTRACTS)))
      .toEqual(new Set([CODEC_PORT_CONTRACT, CODEC_REQUEST_FORMAT, CHANGE_LIST_FORMAT]));
    for (const id of Object.values(CODEC_CONTRACTS)) expect(id).not.toMatch(/\/[1-9]\d*$/);
  });

  it("declares the closed built-in codec ids of r5 §4.1", () => {
    expect(Object.isFrozen(CODEC_IDS)).toBe(true);
    expect([...CODEC_IDS].sort()).toEqual([
      "carrier-json",
      "drawio",
      "mural",
      "mural-import",
      "oef",
      "office-svg",
      "pptx",
      "xmi",
    ]);
  });
});

describe("codec-port-contract: closed diagnostic inventory", () => {
  const r3Table: Record<string, string> = {
    "codec-unknown": "refused",
    "codec-contract-unsupported": "refused",
    "codec-kind-mismatch": "refused",
    "codec-frame-unsupported": "refused",
    "codec-input-missing": "refused",
    "codec-input-invalid": "refused",
    "graph-codec-out-of-scope": "refused",
    "codec-strict": "refused",
    "codec-content-unfit": "refused",
    "codec-state-invalid": "refused",
    "codec-state-version": "refused",
    "codec-read-too-large": "refused",
    "codec-read-too-deep": "refused",
    "codec-read-too-many": "refused",
    "codec-read-ratio": "refused",
    "codec-read-forbidden": "refused",
    "codec-read-malformed": "refused",
    "codec-carrier-missing": "unverified",
    "codec-carrier-mismatch": "unverified",
    "codec-binding-missing": "unverified",
    "codec-carrier-conflict": "changed",
    "codec-result-unknown-op": "blocked",
    "codec-adoption-ambiguous": "blocked",
    "codec-remote-drift": "blocked",
  };

  it("keeps the closed r3 §2 table, one kind per code", () => {
    for (const [code, kind] of Object.entries(r3Table)) {
      expect(codecKindOf(code as never)).toBe(kind);
    }
  });

  it("adds the names this lot raises, each with its design kind", () => {
    const raised: Record<string, string> = {
      "codec-duplicate": "refused",
      "codec-plan-invalid": "refused",
      "codec-result-foreign": "refused",
      "codec-result-conflict": "blocked",
      "codec-pull-loop": "blocked",
      "codec-key-collision": "refused",
      "codec-occurrence-repeated": "refused",
      "codec-occurrence-unresolved": "refused",
      "codec-run-reused": "refused",
      "codec-binding-conflict": "unverified",
      "codec-instance-indistinct": "unverified",
      "codec-outcome-unresolved": "blocked",
    };
    for (const [code, kind] of Object.entries(raised)) expect(codecKindOf(code as never)).toBe(kind);
  });

  it("is a closed, frozen, duplicate-free list", () => {
    expect(Object.isFrozen(CODEC_DIAGNOSTICS)).toBe(true);
    expect(Object.isFrozen(CODEC_DIAGNOSTIC_KINDS)).toBe(true);
    const codes = CODEC_DIAGNOSTICS.map((entry) => entry.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const entry of CODEC_DIAGNOSTICS) {
      expect(CODEC_DIAGNOSTIC_KINDS).toContain(entry.kind);
      expect(entry.code).toMatch(/^[a-z][a-z0-9-]*$/);
    }
    expect([...CODEC_DIAGNOSTIC_KINDS]).toEqual(["refused", "unverified", "changed", "blocked"]);
  });
});

describe("codec-port-contract: published schema equals the runtime validator", () => {
  it("shares its id with the request contract", () => {
    expect(CODEC_REQUEST_SCHEMA.$id).toBe(CODEC_REQUEST_FORMAT);
    expect(CODEC_REQUEST_SCHEMA.$id).toMatch(/\/0\.\d+$/);
  });

  it("declares exactly the validated fields at every level", () => {
    expect(Object.keys(CODEC_REQUEST_SCHEMA.properties).sort()).toEqual([...REQUEST_FIELDS].sort());
    const diagram = CODEC_REQUEST_SCHEMA.properties.diagrams.additionalProperties;
    expect(Object.keys(diagram.properties).sort()).toEqual([...DIAGRAM_FIELDS].sort());
    const rank = diagram.properties.ranks.items;
    expect(Object.keys(rank.properties).sort()).toEqual([...RANK_FIELDS].sort());
    expect(CODEC_REQUEST_SCHEMA.additionalProperties).toBe(false);
    expect(diagram.additionalProperties).toBe(false);
    expect(rank.additionalProperties).toBe(false);
  });

  it("requires codec and diagrams, and envelope, frame, ranks", () => {
    expect([...CODEC_REQUEST_SCHEMA.required].sort()).toEqual(["codec", "diagrams"]);
    const diagram = CODEC_REQUEST_SCHEMA.properties.diagrams.additionalProperties;
    expect([...diagram.required].sort()).toEqual(["envelope", "frame", "ranks"]);
    expect([...diagram.properties.ranks.items.required].sort()).toEqual([...RANK_FIELDS].sort());
  });

  it("accepts a valid request and returns it unchanged", () => {
    const request = validRequest();
    const result = validateCodecRequest(request);
    expect(result).toMatchObject({ status: "ok" });
    if (result.status !== "ok") throw new Error("unreachable");
    expect(result.request).toBe(request);
  });

  it("accepts an explicit rank that retires a lower rank", () => {
    const request = validRequest();
    diagramOf(request).ranks = [{ recordRef: "ent-1", live: [0, 2], highWater: 2 }];
    expect(validateCodecRequest(request)).toMatchObject({ status: "ok" });
  });

  it("refuses an unknown field at every level", () => {
    const atRequest = { ...validRequest(), strictness: true };
    expect(codesOf(validateCodecRequest(atRequest))).toEqual(["codec-input-invalid"]);
    expect(refusedPath(validateCodecRequest(atRequest))).toBe("strictness");

    const atDiagram = validRequest();
    diagramOf(atDiagram).shapes = undefined;
    (diagramOf(atDiagram) as unknown as Record<string, unknown>).composition = {};
    const diagramResult = refusalOf(validateCodecRequest(atDiagram));
    expect(diagramResult.diagnostics[0]!.path).toBe("diagrams.section-a.composition");

    const atRank = validRequest();
    diagramOf(atRank).ranks = [{ recordRef: "ent-1", live: [0, 2], highWater: 2, retired: true }];
    const rankResult = refusalOf(validateCodecRequest(atRank));
    expect(rankResult.diagnostics[0]!.path).toBe("diagrams.section-a.ranks[0].retired");
  });

  it("refuses a missing required input by name", () => {
    expect(codesOf(validateCodecRequest({ codec: "carrier-json" }))).toEqual(["codec-input-missing"]);
    expect(codesOf(validateCodecRequest({ codec: "carrier-json", diagrams: {} }))).toEqual(["codec-input-missing"]);
    for (const field of ["envelope", "frame", "ranks"] as const) {
      const request = validRequest();
      delete diagramOf(request)[field];
      const result = refusalOf(validateCodecRequest(request));
      expect(result.diagnostics[0]!.code).toBe("codec-input-missing");
      expect(result.diagnostics[0]!.path).toBe(`diagrams.section-a.${field}`);
    }
  });

  it("refuses a malformed value at every level", () => {
    const cases: Array<[unknown, string]> = [
      [null, ""],
      [[], ""],
      [{ codec: 42, diagrams: { "section-a": {} } }, "codec"],
      [{ codec: "", diagrams: {} }, "codec"],
      [{ codec: "carrier-json", strict: "yes", diagrams: validRequest().diagrams }, "strict"],
      [{ codec: "carrier-json", diagrams: [] }, "diagrams"],
      [{ codec: "carrier-json", diagrams: { "section-a": "x" } }, "diagrams.section-a"],
    ];
    for (const [value, path] of cases) {
      const result = refusalOf(validateCodecRequest(value));
      expect(result.diagnostics[0]!.code).toBe("codec-input-invalid");
      expect(result.diagnostics[0]!.path).toBe(path);
    }
  });

  it("refuses an incoherent rank set", () => {
    const invalidRanks: unknown[] = [
      [{ recordRef: "ent-1", live: [0, 1], highWater: 0 }],
      [{ recordRef: "ent-1", live: [0, 1], highWater: 1 }, { recordRef: "ent-1", live: [2], highWater: 2 }],
      [{ recordRef: "ent-2", live: [0, 1], highWater: 1 }, { recordRef: "ent-1", live: [0, 1], highWater: 1 }],
      [{ recordRef: "", live: [0, 1], highWater: 1 }],
      [{ recordRef: "ent-1", live: [-1, 0], highWater: 0 }],
      [{ recordRef: "ent-1", live: [1, 0], highWater: 1 }],
      [{ recordRef: "ent-1", live: [0, 0], highWater: 0 }],
      [{ recordRef: "ent-1", live: [0, 1.5], highWater: 2 }],
      [{ recordRef: "ent-1", live: [], highWater: -2 }],
      [{ recordRef: "ent-1", live: [], highWater: 0.5 }],
      [{ recordRef: "ent-1" }],
      ["ent-1"],
    ];
    for (const ranks of invalidRanks) {
      const request = validRequest();
      diagramOf(request).ranks = ranks;
      const result = refusalOf(validateCodecRequest(request));
      expect(result.diagnostics[0]!.code).toBe("codec-input-invalid");
      expect(result.diagnostics[0]!.path).toMatch(/^diagrams\.section-a\.ranks/);
    }
  });

  it("omits the default rank entry (live [0], highWater 0)", () => {
    const request = validRequest();
    diagramOf(request).ranks = [{ recordRef: "ent-1", live: [0], highWater: 0 }];
    expect(codesOf(validateCodecRequest(request))).toEqual(["codec-input-invalid"]);
  });

  it("reports the same diagnostics twice (pure validator)", () => {
    const first = validateCodecRequest({ codec: 42, diagrams: {}, extra: 1 });
    const second = validateCodecRequest({ codec: 42, diagrams: {}, extra: 1 });
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(refusalOf(first).diagnostics.length).toBeGreaterThan(1);
  });
});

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
    const paths = refusalOf(result).diagnostics.map((diagnostic) => diagnostic.path ?? "");
    expect(paths.length).toBeGreaterThan(1);
    expect([...paths].sort(compareCodePoints)).toEqual(paths);
  });
});

describe("codec-port-contract: result checks", () => {
  const planned = operation({ opId: planId("k"), effect: "create", method: "POST" });
  const done: OpResult = {
    opId: planned.opId,
    idempotencyKey: planned.idempotencyKey,
    outcome: "done",
    status: 201,
    response: { id: "widget-1" },
  };
  const input = { operations: [planned], deferred: [] };

  it("accepts a result naming an issued operation", () => {
    expect(checkResults(input, [done])).toEqual({ status: "ok" });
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

  it("refuses a key that is not the one issued for its opId", () => {
    const foreignKey = { ...done, idempotencyKey: `ik1${"d".repeat(26)}` };
    const result = checkResults(input, [foreignKey]);
    expect(codesOf(result)).toEqual(["codec-result-foreign"]);
    expect(codecKindOf("codec-result-foreign")).toBe("refused");
  });

  it("refuses the removed `absent` decision and a resolved without its page", () => {
    const absent = { ...done, outcome: "resolved", decision: "absent", after: 0 } as unknown as OpResult;
    expect(codesOf(checkResults(input, [absent]))).toEqual(["codec-input-invalid"]);
    expect(refusedPath(checkResults(input, [absent]))).toBe("results[0].decision");

    const resolved = { ...done, outcome: "resolved", decision: "read-again" } as unknown as OpResult;
    expect(codesOf(checkResults(input, [resolved]))).toEqual(["codec-input-invalid"]);
    expect(refusedPath(checkResults(input, [resolved]))).toBe("results[0].after");

    const withPage = { ...done, outcome: "resolved", decision: "read-again", after: 0 } as OpResult;
    expect(checkResults(input, [withPage])).toEqual({ status: "ok" });
  });

  it("refuses a malformed outcome, status or response", () => {
    const cases: OpResult[] = [
      { ...done, outcome: "failed", status: 42 } as OpResult,
      { opId: done.opId, idempotencyKey: done.idempotencyKey, outcome: "done", status: 200 } as OpResult,
      { opId: done.opId, idempotencyKey: "", outcome: "unknown" } as OpResult,
      { ...done, outcome: "landed" } as unknown as OpResult,
    ];
    for (const result of cases) {
      expect(codesOf(checkResults(input, [result]))).toEqual(["codec-input-invalid"]);
    }
  });

  it("validates a replayed delivery to the same verdict", () => {
    const first = checkResults(input, [done]);
    const second = checkResults(input, [{ ...done }]);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});

describe("codec-port-contract: a pull that never ends", () => {
  it("accepts pages issued in order from the first", () => {
    expect(checkPullPages([])).toEqual({ status: "ok" });
    expect(checkPullPages([1])).toEqual({ status: "ok" });
    expect(checkPullPages([1, 2, 3])).toEqual({ status: "ok" });
  });

  it("refuses a gap, a repeat and a page before 1", () => {
    for (const pages of [[2], [1, 3], [1, 1], [0]]) {
      const result = checkPullPages(pages);
      expect(codesOf(result)).toEqual(["codec-pull-loop"]);
      expect(codecKindOf("codec-pull-loop")).toBe("blocked");
    }
  });

  it("passes at the bound and refuses one page over", () => {
    expect(PULL_PAGE_BOUND).toBe(500);
    const atBound = Array.from({ length: PULL_PAGE_BOUND }, (_unused, index) => index + 1);
    expect(checkPullPages(atBound)).toEqual({ status: "ok" });
    expect(codesOf(checkPullPages([...atBound, PULL_PAGE_BOUND + 1]))).toEqual(["codec-pull-loop"]);
  });
});

describe("codec-port-contract: published entry surface", () => {
  it("exposes the E1 functions and closed tables from the entry module", () => {
    const published: Record<string, unknown> = {
      CHANGE_LIST_FORMAT,
      CODEC_CONTRACTS,
      CODEC_DIAGNOSTICS,
      CODEC_DIAGNOSTIC_KINDS,
      CODEC_IDS,
      CODEC_PORT_CONTRACT,
      CODEC_REQUEST_FORMAT,
      CODEC_REQUEST_SCHEMA,
      DIAGRAM_FIELDS,
      EFFECT_METHOD,
      PULL_PAGE_BOUND,
      RANK_FIELDS,
      REQUEST_FIELDS,
      checkPlan,
      checkPullPages,
      checkResults,
      codecKindOf,
      compareCodePoints,
      createCodecRegistry,
      listCodecs,
      registerCodec,
      resolveCodec,
      validateCodecRequest,
    };
    for (const [name, value] of Object.entries(published)) {
      expect(value, name).toBeDefined();
    }
    expect(published.checkPlan).toBeTypeOf("function");
    expect(published.createCodecRegistry).toBeTypeOf("function");
    expect(Object.isFrozen(published.EFFECT_METHOD)).toBe(true);
  });

  it("sorts strings by Unicode code point, not UTF-16 unit", () => {
    expect(compareCodePoints("\uFFFD", "\u{1F600}")).toBeLessThan(0);
    expect(compareCodePoints("\u{1F600}", "\uFFFD")).toBeGreaterThan(0);
    expect(compareCodePoints("aaa", "aab")).toBeLessThan(0);
    expect(compareCodePoints("same", "same")).toBe(0);
  });
});
