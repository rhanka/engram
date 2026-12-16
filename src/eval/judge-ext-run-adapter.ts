// L14bf (SPEC §9.1, §9.2, §9.4, §9.5, §13.4): adaptation of extension units onto the existing
// execution path, composing L14aa/L14ab/L14ba/L14bb/L13ag without editing judge-run*.ts (L14bh).
export {
  adaptExtUnitsToRunPath,
  type ExtAdaptedUnit,
  type ExtRunAdapterPlan,
  type ExtRunAdapterResult,
  type ExtSeatJudgeKeys,
} from "./judge-ext-run-adapter-plan.js";
export {
  executeExtRunAdapter,
  type ExtRunExecOutcome,
  type ExtRunExecResult,
  type ExtUnitExecResolution,
} from "./judge-ext-run-adapter-exec.js";
