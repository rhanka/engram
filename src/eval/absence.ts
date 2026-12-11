// EM-M2a1 public entry (SPEC §4 lines 221-255, §7 abstention/failure bias, §8 upstream S2 units): the
// absence validator's module boundary. The closed token list and its parsers live in absence-tokens.ts,
// the declaration contract lives in absence-types.ts. This file re-exports only, so the module graph is
// the DAG absence-types.ts -> absence-tokens.ts -> absence.ts, and the validator keeps the guarantee it
// is defined by: no port, no clock, no network, no card (SPEC §4).
export {
  ABSENT_CONFIRMED_SHAPE,
  ABSENT_NO_EVIDENCE,
  MINIMUM_ABSENCE_TOKENS,
  validateAbsenceTokens,
  validateRunAbsence,
} from "./absence-tokens.js";
export type {
  AbsenceRefusal,
  AbsenceTokenVerdict,
  ArticleAccounting,
  ArticleStatus,
  RunAbsenceCounts,
  RunAbsenceValidation,
} from "./absence-types.js";
