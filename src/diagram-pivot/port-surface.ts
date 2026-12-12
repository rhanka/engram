// engram.codec-port/0.1 — the entry surface every codec implements.
// Design: NOTE-diagram-pivot.r4.md §4 (r5 §4 amendments). Pure, no I/O.
import type { CodecDescriptor, CodecRequest, CodecState, CodecReport, HostFile, Refused } from "./port.js";
import type { ApplyResult, OpResult, Plan } from "./port-plan.js";
import type { ChangeList, ImportResult, PatchDraft } from "./port-change.js";

export type ExportDone = {
  readonly status: "ok";
  readonly files: readonly HostFile[];
  readonly state: CodecState;
  readonly report: CodecReport;
};

export interface CodecPort {
  readonly listCodecs: () => readonly CodecDescriptor[];
  readonly exportFiles: (request: CodecRequest) => Refused | ExportDone;
  readonly planOperations: (request: CodecRequest & { readonly run: string }) => Refused | Plan;
  readonly planPull: (input: {
    readonly codec: string;
    readonly state: CodecState;
    readonly run: string;
  }) => Refused | Plan;
  readonly applyResults: (state: CodecState, results: readonly OpResult[]) => ApplyResult;
  readonly importFile: (input: {
    readonly codec: string;
    readonly bytes: Uint8Array;
    readonly state?: CodecState;
  }) => ImportResult;
  readonly importPulled: (input: {
    readonly codec: string;
    readonly state: CodecState;
    readonly pulled: readonly { readonly opId: string; readonly response: unknown }[];
  }) => ImportResult;
  readonly buildPatch: (input: { readonly changeList: ChangeList; readonly state?: CodecState }) => PatchDraft;
}
