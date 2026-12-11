import { PRODUCTION_SEAT_REGISTRY } from "./seat-registry.js";
import { parseIntegrityCard, refuse, type CardIntegrityPorts, type IntegrityVerdict } from "./card-integrity-common.js";
import { verifyRuleLockstep } from "./card-integrity-lockstep.js";
import { verifyPromptPinning } from "./card-integrity-prompts.js";

export { refuse, RUBRIC_JUDGE_TYPE } from "./card-integrity-common.js";
export type {
  CardIntegrityPorts,
  CompiledPromptPort,
  IntegrityCode,
  IntegrityRefusal,
  IntegrityVerdict,
  LockstepVerdict,
  PromptPinningDeps,
  PromptPinningVerdict,
  PromptRef,
  SuccessionVerdict,
} from "./card-integrity-common.js";
export type { PromptPin } from "./task-card-types.js";
export { verifyRuleLockstep } from "./card-integrity-lockstep.js";
export { verifyPromptPinning } from "./card-integrity-prompts.js";
export { verifyCardSuccession, type CardRegistryPort, type CardRegistration } from "./card-integrity-succession.js";

export function assertCardIntegrity(raw: unknown, ports: CardIntegrityPorts): IntegrityVerdict {
  const parsed = parseIntegrityCard(raw);
  if (!parsed.ok) {
    return refuse("CARD_SHAPE_REFUSED", parsed.reason);
  }
  const lockstep = verifyRuleLockstep(parsed.card);
  if (!lockstep.ok) {
    return lockstep;
  }
  const pinned = verifyPromptPinning(parsed.card, {
    rows: PRODUCTION_SEAT_REGISTRY,
    readPrompt: (ref) => ports.readPrompt(ref),
  });
  if (!pinned.ok) {
    return pinned;
  }
  return { ...pinned, ruleIds: lockstep.ruleIds };
}
