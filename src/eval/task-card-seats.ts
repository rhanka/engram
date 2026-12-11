// EM-M1a1 judge-config blocks: per-type prompt pins on all three seats, trio validation
// through the production validator (fixtures bind their own), and both maker allowlists.
import { isDigest } from "../ontology-guardian/types.js";
import { JUDGE_TYPES, type JudgeSeat, type JudgeType } from "./judge-types.js";
import { makerOfSeat } from "./maker-map.js";
import type { TrioValidator } from "./seat-registry.js";
import { isPlain, parseAllowlist, parseBudget, parsePartitions, trimmed } from "./task-card.js";
import { ruleObject } from "./task-card-rules.js";
import { QUORUM_CONTRACT_REF, type FullJudgeConfig, type FullSeat, type PromptPin } from "./task-card-types.js";

const JUDGE_TYPE_NAMES: ReadonlySet<string> = new Set(JUDGE_TYPES.map((entry) => entry.type));
const closed = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  typeof ruleObject(value, keys, [], "") !== "string";

function parsePromptPin(value: unknown, label: string): PromptPin | string {
  if (!closed(value, ["promptId", "promptDigest", "rubricVersion"])) {
    return `${label} prompt pin must be a closed object {promptId, promptDigest, rubricVersion}`;
  }
  if (!trimmed(value.promptId)) return `${label}.promptId must be a trimmed non-empty string`;
  if (!isDigest(value.promptDigest)) return `${label}.promptDigest must be 64-hex`;
  if (!trimmed(value.rubricVersion)) return `${label}.rubricVersion must be a trimmed non-empty string`;
  return Object.freeze({
    promptId: value.promptId,
    promptDigest: value.promptDigest,
    rubricVersion: value.rubricVersion,
  });
}

// SPEC §2 pins the active rubric reference per judge type "and across all three seats", and the
// card shape has no field narrowing the domain, so every seat carries the full JUDGE_TYPES set:
// a seat missing a pin cannot judge that type, and a trio whose seats covered different subsets
// could not run the complete trio for any of them (review r1 BLOCKING 1).
function parsePrompts(value: unknown, label: string): FullSeat["identity"]["prompts"] | string {
  if (!isPlain(value) || Object.getPrototypeOf(value) !== Object.prototype) {
    return `${label} prompts must be an object by judge type`;
  }
  const missing = JUDGE_TYPES.find(({ type }) => !Object.prototype.propertyIsEnumerable.call(value, type));
  if (missing) {
    return `${label}.identity.prompts must pin ${missing.type} on every seat: no judge type is optional`;
  }
  const unknown = Reflect.ownKeys(value).find((type) => typeof type !== "string" || !JUDGE_TYPE_NAMES.has(type));
  if (unknown !== undefined) {
    return `${label}.identity.prompts key ${String(unknown)} is not a judge type`;
  }
  const entries: Array<[string, PromptPin]> = [];
  for (const [type, pin] of Object.entries(value)) {
    const parsed = parsePromptPin(pin, `${label}.identity.prompts[${type}]`);
    if (typeof parsed === "string") return parsed;
    entries.push([type, parsed]);
  }
  return Object.freeze(Object.fromEntries(entries)) as FullSeat["identity"]["prompts"];
}

function parseFullSeat(value: unknown, label: string): FullSeat | string {
  if (!closed(value, ["provider", "seatId", "identity"]))
    return `${label} seat must be a closed object {provider, seatId, identity}`;
  if (!trimmed(value.provider) || !trimmed(value.seatId)) return `${label} seat needs a trimmed provider and seatId`;
  if (!closed(value.identity, ["model", "modelVersion", "prompts"]))
    return `${label}.identity must be a closed object {model, modelVersion, prompts}`;
  const identity = value.identity;
  if (!trimmed(identity.model)) return `${label}.identity.model must be a trimmed non-empty string`;
  if (!trimmed(identity.modelVersion))
    return `${label}.identity.modelVersion must be a pinned trimmed string (null refused)`;
  const prompts = parsePrompts(identity.prompts, label);
  if (typeof prompts === "string") return prompts;
  return Object.freeze({
    provider: value.provider,
    seatId: value.seatId,
    identity: Object.freeze({
      model: identity.model,
      modelVersion: identity.modelVersion,
      prompts,
    }),
  });
}

// The trio validator pins (provider, seatId, model, modelVersion) and maker diversity; the
// per-type prompt pins ride beside it, so the adapter carries the first sorted type pin.
function adapterSeat(seat: FullSeat): JudgeSeat {
  const firstType = Object.keys(seat.identity.prompts).sort()[0] ?? "";
  const pin = seat.identity.prompts[firstType as JudgeType];
  return {
    provider: seat.provider,
    seatId: seat.seatId,
    identity: {
      model: seat.identity.model,
      modelVersion: seat.identity.modelVersion,
      promptDigest: pin.promptDigest,
      promptId: pin.promptId,
    },
  };
}

function parseTestAllowlist(value: unknown, primaryA: JudgeSeat, primaryB: JudgeSeat): readonly string[] | string {
  if (!Array.isArray(value) || value.length !== 2) return "testMakerAllowlist must be exactly the two primary makers";
  if (!value.every(trimmed)) return "testMakerAllowlist entries must be trimmed maker ids";
  const ids = value as readonly string[];
  if (ids[0] === ids[1]) return "testMakerAllowlist must not repeat a maker id";
  const makerA = makerOfSeat(primaryA);
  const makerB = makerOfSeat(primaryB);
  if (!makerA || !makerB) return "testMakerAllowlist needs both primary seats mapped in maker-map";
  const expected = [makerA.maker, makerB.maker].sort();
  const sortedIds = [...ids].sort();
  if (sortedIds.some((id, index) => id !== expected[index]))
    return "testMakerAllowlist must be exactly {maker(primaryA), maker(primaryB)}";
  return Object.freeze(sortedIds);
}

const CONFIG_KEYS = ["primaryA", "primaryB", "tieBreaker", "sealedMakerAllowlist",
  "testMakerAllowlist", "tieBreakBudget", "tieBreakPartitions", "quorumContractRef"] as const;
export function parseFullConfig(value: unknown, label: string, validate: TrioValidator): FullJudgeConfig | string {
  if (isPlain(value) && !Object.hasOwn(value, "tieBreakPartitions"))
    return "tieBreakPartitions is required: the full card declares no default";
  if (!closed(value, [...CONFIG_KEYS])) return `${label} must be a closed object {${CONFIG_KEYS.join(", ")}}`;
  if (value.quorumContractRef !== QUORUM_CONTRACT_REF)
    return `${label}.quorumContractRef must equal ${QUORUM_CONTRACT_REF} (the D-A1.1 id)`;
  const a = parseFullSeat(value.primaryA, `${label}.primaryA`);
  const b = parseFullSeat(value.primaryB, `${label}.primaryB`);
  const t = parseFullSeat(value.tieBreaker, `${label}.tieBreaker`);
  if (typeof a === "string") return a;
  if (typeof b === "string") return b;
  if (typeof t === "string") return t;
  const seatA = adapterSeat(a);
  const seatB = adapterSeat(b);
  const seatT = adapterSeat(t);
  const verdict = validate({
    primaryA: seatA,
    primaryB: seatB,
    tieBreaker: seatT,
  });
  if (!verdict.ok) return verdict.reason ?? "trio refused";
  const budget = parseBudget(value.tieBreakBudget);
  if (typeof budget === "string") return budget;
  const partitions = parsePartitions(value.tieBreakPartitions);
  if (typeof partitions === "string") return partitions;
  const sealed = parseAllowlist(value.sealedMakerAllowlist, seatA, seatB);
  if (typeof sealed === "string") return sealed;
  const testAllowlist = parseTestAllowlist(value.testMakerAllowlist, seatA, seatB);
  if (typeof testAllowlist === "string") return testAllowlist;
  return Object.freeze({
    primaryA: a,
    primaryB: b,
    tieBreaker: t,
    sealedMakerAllowlist: sealed,
    testMakerAllowlist: testAllowlist,
    tieBreakBudget: budget,
    tieBreakPartitions: partitions,
    quorumContractRef: QUORUM_CONTRACT_REF,
  });
}

export function parseJudgeConfigs(value: unknown, validate: TrioValidator): Readonly<Record<string, FullJudgeConfig>> | string {
  if (!isPlain(value) || Object.getPrototypeOf(value) !== Object.prototype || Object.keys(value).length === 0 ||
    Reflect.ownKeys(value).length !== Object.keys(value).length) {
    return "judges.judgeConfigs must be a non-empty object keyed by judgeConfigId";
  }
  const entries: Array<[string, FullJudgeConfig]> = [];
  for (const [id, config] of Object.entries(value)) {
    if (!trimmed(id)) return "judges.judgeConfigs keys must be trimmed judgeConfigId values";
    const parsed = parseFullConfig(config, `judges.judgeConfigs[${id}]`, validate);
    if (typeof parsed === "string") return parsed;
    entries.push([id, parsed]);
  }
  return Object.freeze(Object.fromEntries(entries));
}
