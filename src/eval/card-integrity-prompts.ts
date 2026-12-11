// EM-M1a2 (L10b, SPEC §2; REVIEW A-M3): prompt pinning. A syntactically valid 64-hex promptDigest
// proves nothing on its own, so the digest is recomputed from the compiled prompt bytes the host
// reads through the port (promptPath is relative to the card, and the host resolves it), and every
// seat's (provider, seatId, model, modelVersion) must match a registered row. A missing file is a
// refusal, never a skip: the validator cannot tell "not compiled yet" from "pinned to nothing".
import { JUDGE_TYPES } from "./judge-types.js";
import type { SeatRow } from "./seat-registry.js";
import { isPlain, trimmed } from "./task-card.js";
import { isRefusal, refuse, trySha256Hex, type IntegrityRefusal, type PromptPinningDeps,
  type PromptPinningVerdict, type PromptRef } from "./card-integrity-common.js";
import { parsePromptPin } from "./card-integrity-parsers.js";

const SEAT_KEYS = ["primaryA", "primaryB", "tieBreaker"] as const;
const JUDGE_TYPE_NAMES: ReadonlySet<string> = new Set(JUDGE_TYPES.map((entry) => entry.type));
type Rec = Record<string, unknown>;

// The registry row pins maker, model and modelVersion. An unpinned row (model or modelVersion null,
// still the case for every production seat until L01-ROWS lands) cannot authorise a card: it is
// refused rather than trusted, so no card can pass on an unnamed model identity.
function seatProblem(rows: readonly SeatRow[], seat: unknown, label: string): string | null {
  if (!isPlain(seat) || !trimmed(seat.provider) || !trimmed(seat.seatId) || !isPlain(seat.identity))
    return `${label} seat must be a plain object with a trimmed provider, seatId and a plain identity`;
  const row = rows.find((entry) => entry.provider === seat.provider && entry.seatId === seat.seatId);
  if (!row) return `${label} seat ${seat.provider}/${seat.seatId} is not in the seat registry`;
  if (row.model === null || row.modelVersion === null) return `${label} seat registry row ${row.seatId} is unpinned: no authorised model`;
  const identity = seat.identity;
  if (identity.model !== row.model) return `${label} seat ${row.seatId} model ${String(identity.model)} is not the registered ${row.model}`;
  if (identity.modelVersion !== row.modelVersion)
    return `${label} seat ${row.seatId} modelVersion ${String(identity.modelVersion)} is not the registered ${row.modelVersion}`;
  return null;
}

function pinsOf(seat: Rec, label: string): Record<string, unknown> | IntegrityRefusal {
  const identity = seat.identity as Rec;
  const prompts = identity.prompts;
  if (!isPlain(prompts) || Object.keys(prompts).length === 0)
    return refuse("CARD_SHAPE_REFUSED", `${label}.identity.prompts must be a non-empty object keyed by judge type`);
  return prompts;
}

export function verifyPromptPinning(card: unknown, deps: PromptPinningDeps): PromptPinningVerdict {
  if (!isPlain(card)) return refuse("CARD_SHAPE_REFUSED", "task card must be a plain object");
  const judges = card.judges;
  if (!isPlain(judges) || !isPlain(judges.judgeConfigs) || Object.keys(judges.judgeConfigs).length === 0)
    return refuse("CARD_SHAPE_REFUSED", "judges.judgeConfigs must be a non-empty object keyed by judgeConfigId");
  let verifiedPromptCount = 0;
  for (const [judgeConfigId, config] of Object.entries(judges.judgeConfigs)) {
    if (!isPlain(config)) return refuse("CARD_SHAPE_REFUSED", `judges.judgeConfigs[${judgeConfigId}] must be a plain object`);
    for (const seatKey of SEAT_KEYS) {
      const label = `judges.judgeConfigs[${judgeConfigId}].${seatKey}`;
      const seat = config[seatKey];
      const problem = seatProblem(deps.rows, seat, label);
      if (problem) return refuse("SEAT_IDENTITY_UNREGISTERED", problem);
      const seatId = (seat as Rec).seatId as string;
      const pins = pinsOf(seat as Rec, label);
      if (isRefusal(pins)) return pins;
      for (const [judgeType, raw] of Object.entries(pins)) {
        const pinLabel = `${label}.identity.prompts[${judgeType}]`;
        if (!JUDGE_TYPE_NAMES.has(judgeType))
          return refuse("CARD_SHAPE_REFUSED", `${label}.identity.prompts key ${judgeType} is not a judge type`);
        const pin = parsePromptPin(raw, judgeType, pinLabel);
        if (isRefusal(pin)) return pin;
        const ref: PromptRef = {
          judgeConfigId,
          seatId,
          judgeType,
          promptId: pin.promptId,
          promptDigest: pin.promptDigest,
          rubricVersion: pin.rubricVersion,
          promptPath: pin.promptPath ?? null,
        };
        const compiled = deps.readPrompt(ref);
        if (compiled === null) return refuse("PROMPT_DIGEST_UNVERIFIED", `no registered prompt file for ${ref.promptId} (${seatId}/${judgeType})`);
        if (trySha256Hex(compiled) !== pin.promptDigest)
          return refuse("PROMPT_DIGEST_UNVERIFIED", `compiled bytes for ${ref.promptId} (${seatId}/${judgeType}) do not hash to its promptDigest`);
        verifiedPromptCount += 1;
      }
    }
  }
  return { ok: true, verifiedPromptCount };
}
