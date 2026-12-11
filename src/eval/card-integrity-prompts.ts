import { sha256Hex } from "../ontology-guardian/canonical.js";
import { JUDGE_TYPES } from "./judge-types.js";
import type { SeatRow } from "./seat-registry.js";
import type { FullSeat } from "./task-card-types.js";
import type { TaskCard } from "./task-card-card-types.js";
import { cardRuleRows, renderRubricRuleBlock } from "./task-card-rules.js";
import {
  refuse,
  RUBRIC_JUDGE_TYPE,
  type IntegrityRefusal,
  type PromptPinningDeps,
  type PromptPinningVerdict,
  type PromptRef,
} from "./card-integrity-common.js";

const UNPAIRED_SURROGATE = /[\uD800-\uDFFF]/u;

function seatProblem(rows: readonly SeatRow[], seat: FullSeat): string | null {
  const row = rows.find((entry) => entry.provider === seat.provider && entry.seatId === seat.seatId);
  if (!row) {
    return `seat ${seat.provider}/${seat.seatId} is not in the seat registry`;
  }
  if (row.model === null || row.modelVersion === null) {
    return `seat registry row ${row.seatId} is unpinned`;
  }
  if (seat.identity.model !== row.model) {
    return `seat ${row.seatId} model ${seat.identity.model} is not the registered ${row.model}`;
  }
  if (seat.identity.modelVersion !== row.modelVersion) {
    return `seat ${row.seatId} modelVersion ${seat.identity.modelVersion} is not the registered ${row.modelVersion}`;
  }
  return null;
}

function verifyRubric(bytes: string, block: string, ruleIds: readonly string[], ref: PromptRef): IntegrityRefusal | null {
  const [marker, ...ruleLines] = block.split("\n");
  const opening = bytes.indexOf(marker!);
  if (bytes.includes(block) && bytes.indexOf(marker!, opening + marker!.length) === -1) {
    return null;
  }
  const promptLines = new Set(bytes.split("\n"));
  const missing = ruleIds.filter((_id, index) => !promptLines.has(ruleLines[index]!));
  return refuse("LOCKSTEP_RUBRIC_UNBOUND", `compiled rubric rule block is unbound for ${ref.promptId} (${ref.seatId})`, missing);
}

export function verifyPromptPinning(card: TaskCard, deps: PromptPinningDeps): PromptPinningVerdict {
  const block = renderRubricRuleBlock(card);
  const ruleIds = cardRuleRows(card).map(({ ruleId }) => ruleId);
  let verifiedPromptCount = 0;
  for (const [judgeConfigId, config] of Object.entries(card.judges.judgeConfigs)) {
    for (const seat of [config.primaryA, config.primaryB, config.tieBreaker]) {
      const problem = seatProblem(deps.rows, seat);
      if (problem !== null) {
        return refuse("SEAT_IDENTITY_UNREGISTERED", `${judgeConfigId}: ${problem}`);
      }
      for (const { type: judgeType } of JUDGE_TYPES) {
        const pin = seat.identity.prompts[judgeType];
        const ref: PromptRef = { judgeConfigId, seatId: seat.seatId, judgeType, ...pin };
        const bytes = deps.readPrompt(ref);
        if (bytes === null) {
          return refuse("PROMPT_DIGEST_UNVERIFIED", `no registered prompt file for ${ref.promptId} (${ref.seatId}/${judgeType})`);
        }
        if (UNPAIRED_SURROGATE.test(bytes) || sha256Hex(bytes) !== pin.promptDigest) {
          return refuse("PROMPT_DIGEST_UNVERIFIED", `compiled prompt digest mismatch for ${ref.promptId} (${ref.seatId}/${judgeType})`);
        }
        if (judgeType === RUBRIC_JUDGE_TYPE) {
          const refusal = verifyRubric(bytes, block, ruleIds, ref);
          if (refusal !== null) {
            return refusal;
          }
        }
        verifiedPromptCount++;
      }
    }
  }
  return { ok: true, verifiedPromptCount };
}
