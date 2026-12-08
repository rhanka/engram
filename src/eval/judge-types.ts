// EM-J1: SPEC_EVOL_ENGRAM_EVAL_METHOD §5 (r2) + citation-validator v0.3.5 §4.3.
// J-CITE v1 is byte-exact v0.3.5: persisted JudgeIdentity carries no maker;
// maker resolves only via the closed map in ./maker-map.js (r2 §5.1).
export type Sha256Hex = string;
export type JudgeType = "J-CITE" | "J-CLASS" | "J-ABSENCE" | "J-EQUIV" | "J-STRUCT";
export interface JudgeTypeMeta { readonly type: JudgeType; readonly judges: string; readonly typicalUse: string; readonly rejectWhen: string; }
export const JUDGE_TYPES: readonly JudgeTypeMeta[] = [
  { type: "J-CITE", judges: "value + fieldPath + quote + frozen source-context excerpt (no card excerpt)",
    typicalUse: "citation validator, extraction fields", rejectWhen: "support needs guessing; quote points elsewhere" },
  { type: "J-CLASS", judges: "item evidence vs card class definition incl. card excerpt [v1.1 extension; no v1 file bytes]",
    typicalUse: "classification, ontology typing", rejectWhen: "nearest-neighbour class fits better; evidence insufficient" },
  { type: "J-ABSENCE", judges: "normalised absence token vs full checked source/region [v1.1 extension; no v1 file bytes]",
    typicalUse: "missing fields, empty results", rejectWhen: "the field/class is present; checked region incomplete" },
  { type: "J-EQUIV", judges: "two values denote the same fact under card normalisation incl. card excerpt [v1.1 extension; no v1 file bytes]",
    typicalUse: "gold-vs-candidate equivalence", rejectWhen: "difference changes the fact for the task purpose" },
  { type: "J-STRUCT", judges: "generated structure vs reference incl. card excerpt, beyond deterministic lint [v1.1 extension; no v1 file bytes]",
    typicalUse: "BPMN/process graphs", rejectWhen: "lint-valid but meaning differs (actors, order, gateways)" },
];
export type JudgeReasonCode = "verbatim-support" | "paraphrase-support" | "normalized-support" | "no-support" | "contradicted" | "wrong-source" | "insufficient-context";
export interface JudgeIdentity { readonly model: string; readonly modelVersion: string | null; readonly promptDigest: Sha256Hex; readonly promptId?: string; }
export interface JudgeCiteUnit { readonly citationId: string; readonly quote: string; readonly sourceSha256: Sha256Hex; readonly value: string; readonly fieldPath: string; }
export interface JudgeVerdictRecord { readonly judgeKey: Sha256Hex; readonly entityId: string; readonly slotKey: string; readonly citationId: string; readonly value: string; readonly sourceSha256: Sha256Hex; readonly judge: JudgeIdentity; readonly runRef: string; readonly acceptable: boolean; readonly reasonCode?: JudgeReasonCode; }
export interface JudgeVerdictsFile { readonly schema: "engram.citation-validator.judge-verdicts/v1"; readonly judges: readonly [JudgeIdentity, JudgeIdentity]; readonly records: readonly JudgeVerdictRecord[]; readonly judgeDigest: Sha256Hex; }
export interface JudgeSeat { readonly provider: string; readonly seatId: string; readonly identity: JudgeIdentity; }
export type JudgePair = readonly [JudgeIdentity, JudgeIdentity];
