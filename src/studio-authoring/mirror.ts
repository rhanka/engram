// Structural diagram-core/edit mirror for development. Replace at lot E.
// The host owns all pins, the native profile checker, and the already staged state.
import type { Companion, Fact, Origin, RecordRef, Scalar } from "./ontology.js";

export type EditDiagnostic = {
  opIndex: number | null; severity: "error" | "warning"; refs: readonly string[];
  path: string; code: string; message: string; recovery: string;
};
export type NativeValue = { kind: string; value: Scalar };
export type Semantic = {
  type: string; attributes: Record<string, NativeValue>; source?: string; target?: string;
};
export type CandidateState = {
  semantic: Record<string, Semantic>; views: Record<string, unknown>; companion: Companion;
  complete: boolean; exportable: boolean; crowded: readonly string[];
};
export type PlanContext = {
  opIndex: number | null; profile: string; extensions?: readonly string[];
  staged: CandidateState; origin: Origin; evidence: readonly string[];
  // undefined = absent from the actual type, null = declared but invalid.
  native(type: string, field: string, value: Scalar): NativeValue | null | undefined;
  allowed(fact: Fact): boolean;
  current(item: RecordRef, kind: "bindings" | "decisions"): boolean;
};
export type Intent =
  | ({ op: "create-entity"; id: string } & Semantic)
  | ({ op: "create-relation"; id: string; sourceRole: string; targetRole: string } & Semantic)
  | { op: "set-attribute"; id: string; field: string; value: NativeValue };
export type StagedEffects = {
  refs: string[]; intents: Intent[]; deltas: { id: string; before: Fact | null; after: Fact }[];
};
export type Refusal = { kind: "refused"; diagnostics: readonly EditDiagnostic[] };
export type EditExtension<X> = {
  id: string; schemaDigest: string; buildDigest: string;
  decode(value: unknown, context: PlanContext): X | Refusal;
  lower(op: X, context: PlanContext): StagedEffects | Refusal;
  validate(candidate: CandidateState, context: PlanContext): readonly EditDiagnostic[];
};
export type CoreDigests = { canonicalBytes(value: unknown): string; sha256Hex(text: string): string };
