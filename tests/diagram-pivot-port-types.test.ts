// Codec port type-level proof: every `@ts-expect-error` below must fail
// compilation when a closed shape drifts. Checked by
// `tsc --noEmit -p tsconfig.diagram-pivot-types.json`; vitest runs this file for
// its runtime assertions only.
import { describe, expect, it } from "vitest";
import { EFFECT_METHOD, RESULT_FIELDS, checkPullPages } from "../src/diagram-pivot/codecs.js";
import type {
  ApplyResult,
  ChangeList,
  CodecDescriptor,
  CodecDiagnostic,
  CodecOperation,
  CodecPort,
  CodecReport,
  CodecRequest,
  CodecState,
  ExportDone,
  ImportResult,
  OpResult,
  PatchDraft,
  Plan,
  Refused,
} from "../src/diagram-pivot/codecs.js";

const state: CodecState = { codec: "carrier-json", version: "0.1.0", payload: "{}", digest: "a".repeat(64) };
const report: CodecReport = { formalPivot: "full", fit: "not-applicable", dispositions: [] };
const operation: CodecOperation = {
  opId: `op1${"a".repeat(26)}`,
  effect: "create",
  method: "POST",
  path: "/widgets",
  idempotencyKey: `ik1${"b".repeat(26)}`,
  dependsOn: [],
  batchable: false,
};
const base = { state, next: [], blocked: [] };
const ids = { opId: operation.opId, idempotencyKey: operation.idempotencyKey };

// M1: a completion carries its report, and nothing else carries one.
const completion: ApplyResult = { ...base, status: "done", report };
const running: ApplyResult = { ...base, status: "running" };
const blockedApply: ApplyResult = { ...base, status: "blocked" };
// @ts-expect-error a completion without its report is not a completion
const completionWithoutReport: ApplyResult = { ...base, status: "done" };
// @ts-expect-error a running apply carries no report
const runningWithReport: ApplyResult = { ...base, status: "running", report };
// @ts-expect-error no other status completes an apply
const otherStatus: ApplyResult = { ...base, status: "finished" };

// M4: the diagnostic type pairs each closed code with its one kind.
const refusedForeign: CodecDiagnostic = { kind: "refused", code: "codec-result-foreign", message: "" };
const blockedLoop: CodecDiagnostic = { kind: "blocked", code: "codec-pull-loop", message: "" };
// @ts-expect-error codec-pull-loop is blocked, never refused
const wrongKind: CodecDiagnostic = { kind: "refused", code: "codec-pull-loop", message: "" };
// @ts-expect-error an unlisted code is not a diagnostic
const inventedCode: CodecDiagnostic = { kind: "refused", code: "codec-invented", message: "" };
// @ts-expect-error a diagnostic of the inventory always carries its message
const missingMessage: CodecDiagnostic = { kind: "refused", code: "codec-result-foreign" };

// B3: each outcome is closed in the type, as it is in `RESULT_FIELDS`.
const done: OpResult = { ...ids, outcome: "done", status: 201, response: {} };
const failed: OpResult = { ...ids, outcome: "failed", status: 404 };
const unknownOutcome: OpResult = { ...ids, outcome: "unknown" };
const resolved: OpResult = { ...ids, outcome: "resolved", decision: "read-again", after: 0 };
// @ts-expect-error an unknown outcome carries no status
const unknownWithStatus: OpResult = { ...ids, outcome: "unknown", status: 200 };
// @ts-expect-error a failed outcome carries no response
const failedWithResponse: OpResult = { ...ids, outcome: "failed", status: 404, response: {} };
// @ts-expect-error a resolved outcome carries no status
const resolvedWithStatus: OpResult = { ...ids, outcome: "resolved", decision: "abandon", after: 0, status: 200 };
// @ts-expect-error a done outcome carries no decision
const doneWithDecision: OpResult = { ...ids, outcome: "done", status: 201, response: {}, decision: "abandon" };

// B1: the request carries the prior state of the lineage, optionally.
const requestWithState: CodecRequest = {
  codec: "carrier-json",
  diagrams: { "section-a": { envelope: {}, frame: "engram-scene-px/1", ranks: [] } },
  state,
};
const requestWithoutState: CodecRequest = { codec: "carrier-json", diagrams: {} };
// @ts-expect-error a prior state is a CodecState, not an opaque value
const badState: CodecRequest = { codec: "carrier-json", diagrams: {}, state: "sealed" };

// M6: the page bound is contractual, not a parameter a caller may raise.
const inBound = checkPullPages([1, 2]);
// @ts-expect-error checkPullPages takes no bound argument
const raisedBound = checkPullPages([1], 1000);

// M7: the published surface is exactly the eight methods of r5 §4.
type Published = "applyResults" | "buildPatch" | "exportFiles" | "importFile" | "importPulled"
  | "listCodecs" | "planOperations" | "planPull";
const surface: Record<keyof CodecPort, true> = {
  applyResults: true,
  buildPatch: true,
  exportFiles: true,
  importFile: true,
  importPulled: true,
  listCodecs: true,
  planOperations: true,
  planPull: true,
};
const extraKeys: Record<Exclude<keyof CodecPort, Published>, never> = {};
// @ts-expect-error the port has no proposePatch (that verdict is `buildPatch`)
const notAMethod: keyof CodecPort = "proposePatch";
const declared: readonly (keyof CodecPort)[] = [
  "applyResults",
  "buildPatch",
  "exportFiles",
  "importFile",
  "importPulled",
  "listCodecs",
  "planOperations",
  "planPull",
];

// M7: each method is verified signature by signature, not by name. `Identical` is
// stricter than assignability: it fails on a parameter added, dropped, widened or
// made optional, and on a parameterless function, whose tuple is `[]`. It cannot
// detect a parameter *rename*: parameter names are not part of a function type,
// so tuple equality is blind to them by construction, and nothing here claims it.
type Identical<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Assert<T extends true> = T;

type ListCodecsArgs = Assert<Identical<Parameters<CodecPort["listCodecs"]>, []>>;
type ListCodecsReturn = Assert<Identical<ReturnType<CodecPort["listCodecs"]>, readonly CodecDescriptor[]>>;

type ExportFilesArgs = Assert<Identical<Parameters<CodecPort["exportFiles"]>, [CodecRequest]>>;
type ExportFilesReturn = Assert<Identical<ReturnType<CodecPort["exportFiles"]>, Refused | ExportDone>>;

type PlanOperationsArgs = Assert<Identical<Parameters<CodecPort["planOperations"]>, [CodecRequest & { readonly run: string }]>>;
type PlanOperationsReturn = Assert<Identical<ReturnType<CodecPort["planOperations"]>, Refused | Plan>>;

type PlanPullArgs = Assert<Identical<Parameters<CodecPort["planPull"]>, [
  { readonly codec: string; readonly state: CodecState; readonly run: string },
]>>;
type PlanPullReturn = Assert<Identical<ReturnType<CodecPort["planPull"]>, Refused | Plan>>;

type ApplyResultsArgs = Assert<Identical<Parameters<CodecPort["applyResults"]>, [CodecState, readonly OpResult[]]>>;
type ApplyResultsReturn = Assert<Identical<ReturnType<CodecPort["applyResults"]>, ApplyResult>>;

type ImportFileArgs = Assert<Identical<Parameters<CodecPort["importFile"]>, [
  { readonly codec: string; readonly bytes: Uint8Array; readonly state?: CodecState },
]>>;
type ImportFileReturn = Assert<Identical<ReturnType<CodecPort["importFile"]>, ImportResult>>;

type ImportPulledArgs = Assert<Identical<Parameters<CodecPort["importPulled"]>, [
  {
    readonly codec: string;
    readonly state: CodecState;
    readonly pulled: readonly { readonly opId: string; readonly response: unknown }[];
  },
]>>;
type ImportPulledReturn = Assert<Identical<ReturnType<CodecPort["importPulled"]>, ImportResult>>;

type BuildPatchArgs = Assert<Identical<Parameters<CodecPort["buildPatch"]>, [
  { readonly changeList: ChangeList; readonly state?: CodecState },
]>>;
type BuildPatchReturn = Assert<Identical<ReturnType<CodecPort["buildPatch"]>, PatchDraft>>;

// A parameterless function is not the published signature of a method that takes
// an argument: `Parameters` of it is the empty tuple, and `[]` is not that tuple.
// @ts-expect-error exportFiles takes the request
type ExportFilesIsNotParameterless = Assert<Identical<Parameters<() => Refused | ExportDone>, Parameters<CodecPort["exportFiles"]>>>;
// @ts-expect-error planOperations takes the request and its run
type PlanOperationsIsNotParameterless = Assert<Identical<Parameters<() => Refused | Plan>, Parameters<CodecPort["planOperations"]>>>;
// @ts-expect-error planPull takes its input record
type PlanPullIsNotParameterless = Assert<Identical<Parameters<() => Refused | Plan>, Parameters<CodecPort["planPull"]>>>;
// @ts-expect-error applyResults takes the state and the results
type ApplyResultsIsNotParameterless = Assert<Identical<Parameters<() => ApplyResult>, Parameters<CodecPort["applyResults"]>>>;
// @ts-expect-error importFile takes its input record
type ImportFileIsNotParameterless = Assert<Identical<Parameters<() => ImportResult>, Parameters<CodecPort["importFile"]>>>;
// @ts-expect-error importPulled takes its input record
type ImportPulledIsNotParameterless = Assert<Identical<Parameters<() => ImportResult>, Parameters<CodecPort["importPulled"]>>>;
// @ts-expect-error buildPatch takes its input record
type BuildPatchIsNotParameterless = Assert<Identical<Parameters<() => PatchDraft>, Parameters<CodecPort["buildPatch"]>>>;

type SignatureChecks = [
  ListCodecsArgs, ListCodecsReturn,
  ExportFilesArgs, ExportFilesReturn,
  PlanOperationsArgs, PlanOperationsReturn,
  PlanPullArgs, PlanPullReturn,
  ApplyResultsArgs, ApplyResultsReturn,
  ImportFileArgs, ImportFileReturn,
  ImportPulledArgs, ImportPulledReturn,
  BuildPatchArgs, BuildPatchReturn,
];
const signatureChecks: SignatureChecks = [
  true, true, true, true, true, true, true, true,
  true, true, true, true, true, true, true, true,
];

// A port that must satisfy the interface: a missing or widened method fails here.
const port: CodecPort = {
  listCodecs: () => [],
  exportFiles: (request: CodecRequest): Refused => ({ status: "refused", diagnostics: [] }),
  planOperations: (): Refused => ({ status: "refused", diagnostics: [] }),
  planPull: (): Refused => ({ status: "refused", diagnostics: [] }),
  applyResults: (): ApplyResult => ({ ...base, status: "running" }),
  importFile: () => ({ status: "refused", changeList: null, diagnostics: [] }),
  importPulled: () => ({ status: "refused", changeList: null, diagnostics: [] }),
  buildPatch: () => ({ verdict: "nothing", baselines: [], ops: [], lines: [], diagnostics: [] }),
};
// A parameterless function satisfies a method by assignability, but it is not
// callable with the published tuple: `listCodecs` takes no argument at all.
const parameterlessListCodecs = (): readonly CodecDescriptor[] => [];
// @ts-expect-error listCodecs takes no argument
const listCodecsWithArgument = parameterlessListCodecs("carrier-json");
const plan: Plan = { status: "ok", operations: [operation], deferred: [], state, report };
const descriptor: CodecDescriptor = {
  id: "planted",
  name: "Planted",
  version: "0.1.0",
  contract: "engram.codec-port/0.1",
  directions: ["export"],
  needsShapes: false,
  pivot: "full",
  graphical: "native",
  repeats: false,
};

describe("codec port type-level proof", () => {
  it("holds the closed shapes at runtime", () => {
    expect(completion.status).toBe("done");
    expect(running.status).toBe("running");
    expect(blockedApply.status).toBe("blocked");
    expect(plan.status).toBe("ok");
    expect(descriptor.id).toBe("planted");
    expect(port.listCodecs()).toEqual([]);
    expect(EFFECT_METHOD.create).toBe("POST");
    expect([...RESULT_FIELDS.unknown]).toEqual(["idempotencyKey", "opId", "outcome"]);
  });

  it("declares the eight published methods", () => {
    expect(declared).toHaveLength(8);
    expect(Object.keys(surface).sort()).toEqual([...declared].sort());
    expect(extraKeys).toEqual({});
    expect(notAMethod).toBe("proposePatch");
  });

  it("establishes each published signature, tuple then return", () => {
    expect(signatureChecks).toHaveLength(16);
    expect(signatureChecks.every(Boolean)).toBe(true);
    expect(listCodecsWithArgument).toEqual([]);
  });

  it("keeps every planted value usable", () => {
    expect([done.outcome, failed.outcome, unknownOutcome.outcome, resolved.outcome])
      .toEqual(["done", "failed", "unknown", "resolved"]);
    expect([unknownWithStatus, failedWithResponse, resolvedWithStatus, doneWithDecision].length).toBe(4);
    expect([requestWithState, requestWithoutState, badState].length).toBe(3);
    expect([refusedForeign, blockedLoop, wrongKind, inventedCode, missingMessage].length).toBe(5);
    expect([completionWithoutReport, runningWithReport, otherStatus].length).toBe(3);
    expect(inBound).toEqual({ status: "ok" });
    expect(raisedBound).toBeDefined();
  });
});
