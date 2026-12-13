// engram.codec-port/0.1 — observation shapes: change lists and patch drafts.
// Design: NOTE-diagram-pivot.r4.md §4/§6, r5 §4 (baseline bytes, placement,
// change-list format), ERRATUM-r5.1 B3 (occurrence-addressed keys).
import { CHANGE_LIST_FORMAT } from "./codes.js";
import type { Baseline, BaselineBytes, CodecState, Diags } from "./port.js";

export type ChangeListFormat = typeof CHANGE_LIST_FORMAT;

/** engram-scene-px/1 through the carrier's frame inverse (r5 §6). */
export type Placement =
  | { readonly box: readonly [number, number, number, number] }
  | { readonly waypoints: readonly (readonly [number, number])[] };

export type ChangeKind =
  | "renamed"
  | "moved"
  | "reparented"
  | "reconnected"
  | "detached"
  | "restyled"
  | "deleted"
  | "added"
  | "duplicate"
  | "unsupported";

type ChangeHeader = { readonly sectionId: string; readonly key: string };

export type Change = ChangeHeader &
  (
    | { readonly kind: "renamed"; readonly ref: string; readonly field: "name" | "label"; readonly before: string; readonly after: string }
    | { readonly kind: "moved"; readonly ref: string; readonly before: Placement; readonly after: Placement }
    | { readonly kind: "reparented"; readonly ref: string; readonly before: string | null; readonly after: string | null }
    | { readonly kind: "reconnected"; readonly ref: string; readonly role: string; readonly before: string | null; readonly after: string }
    | { readonly kind: "detached"; readonly ref: string; readonly role: string; readonly before: string }
    | { readonly kind: "restyled"; readonly ref: string }
    | { readonly kind: "deleted"; readonly ref: string }
    | { readonly kind: "duplicate"; readonly ref: string; readonly of: string; readonly foreignId: string }
    | { readonly kind: "added"; readonly text: string; readonly parent: string | null }
    | { readonly kind: "unsupported"; readonly reason: string }
  );

export interface ChangeList {
  readonly format: ChangeListFormat;
  readonly codec: string;
  readonly baselines: readonly BaselineBytes[];
  readonly changes: readonly Change[];
}

export type ImportStatus = "clean" | "changed" | "unverified" | "refused";

export type ImportResult = { readonly diagnostics: Diags } & (
  | { readonly status: "clean" | "changed"; readonly changeList: ChangeList }
  | { readonly status: "unverified" | "refused"; readonly changeList: null }
);

export type DraftVerdict = "nothing" | "drafted" | "needs-human" | "refused";

export interface PatchLine {
  readonly change: number;
  readonly handling: "operation" | "proposal" | "ignored";
}

export interface PatchDraft {
  readonly verdict: DraftVerdict;
  readonly baselines: readonly Baseline[];
  /** Kept by the host only once exactly the draft's ops are admitted (r5 §2.6). */
  readonly state?: CodecState;
  /** `engram.live-batch/0.2` LiveOps, each with its `expected`. */
  readonly ops: readonly unknown[];
  readonly lines: readonly PatchLine[];
  readonly diagnostics: Diags;
}
