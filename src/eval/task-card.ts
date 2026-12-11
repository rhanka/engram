// EM-M0 (SPEC §2 stub paragraph, §5.4, §9.3): closed parser for `engram.eval.card-stub/v1`.
// Discovery-only stub: no classes, no metrics, no sealed partition. The production `parseCardStub`
// binds the frozen production `validateJudgeTrio` and takes no resolver, so no test seam can
// weaken the production rows (the EM-J1a3 rule); fixtures build their own parser.
import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { isDigest } from "../ontology-guardian/types.js";
import { validateJudgeTrio } from "./judge-trio.js";
import type { JudgeSeat, Sha256Hex } from "./judge-types.js";
import { makerOfSeat } from "./maker-map.js";
import type { TrioValidator } from "./seat-registry.js";

export const CARD_STUB_SCHEMA = "engram.eval.card-stub/v1";
// Lexicographic, the order parsePartitions enforces: the exported constant is itself a valid
// tieBreakPartitions array, so no caller can pick an order the parser refuses.
export const OPEN_PARTITIONS = Object.freeze(["dev", "eval-open", "test"] as const);
export const SEALED_PARTITIONS = Object.freeze(["eval-sealed"] as const);
export type OpenPartition = (typeof OPEN_PARTITIONS)[number];
export const isOpenPartition = (value: unknown): value is OpenPartition => typeof value === "string" && OPEN_PARTITIONS.includes(value as OpenPartition);
export interface TieBreakBudget { readonly maxTieBreakRate: number; readonly maxTieBreakCalls?: number; }
export interface CardStubJudgeConfig {
  readonly judgeConfigId: string; readonly primaryA: JudgeSeat; readonly primaryB: JudgeSeat; readonly tieBreaker: JudgeSeat;
  readonly tieBreakBudget: TieBreakBudget; readonly tieBreakPartitions: readonly OpenPartition[]; readonly sealedMakerAllowlist: readonly string[];
}
export interface CardStub {
  readonly schema: typeof CARD_STUB_SCHEMA; readonly taskId: string; readonly cardVersion: string; readonly claimLevel: "discovery";
  readonly missionDigest: Sha256Hex; readonly fieldSchemaDigest: Sha256Hex; readonly judgeConfig: CardStubJudgeConfig;
}
export type CardStubParse = { readonly ok: true; readonly stub: CardStub; readonly stubDigest: Sha256Hex } | { readonly ok: false; readonly reason: string };

const STUB_KEYS = ["schema", "taskId", "cardVersion", "missionDigest", "fieldSchemaDigest", "judgeConfig", "claimLevel"] as const;
const CONFIG_KEYS = ["judgeConfigId", "primaryA", "primaryB", "tieBreaker", "tieBreakBudget", "tieBreakPartitions", "sealedMakerAllowlist"] as const;
const ALLOWLIST_PAIR = "sealedMakerAllowlist must be exactly {maker(primaryA), maker(primaryB)}";
export const isPlain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value) && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
export const closed = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
  isPlain(value) && Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
export const trimmed = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value === value.trim();

const IDENTITY_KEYS: readonly string[] = ["model", "modelVersion", "promptDigest", "promptId"];

// The identity is closed here too: the trio validator may be a test fixture, so the parser never
// casts `identity` through — it refuses every stray key and every malformed field itself.
function parseIdentity(value: unknown, label: string): JudgeSeat["identity"] | string {
  if (!isPlain(value) || !Object.keys(value).every((key) => IDENTITY_KEYS.includes(key)))
    return `${label}.identity must be a closed object {${IDENTITY_KEYS.join(", ")}}`;
  const [model, version, promptDigest] = [value.model, value.modelVersion, value.promptDigest];
  if (!trimmed(model) || !(version === null || trimmed(version)) || !isDigest(promptDigest))
    return `${label}.identity requires trimmed model, null|trimmed modelVersion, and 64-hex promptDigest`;
  const promptId = trimmed(value.promptId) ? value.promptId : undefined;
  if (Object.hasOwn(value, "promptId") && promptId === undefined) return `${label}.identity.promptId must be a trimmed string when present`;
  return Object.freeze({ model, modelVersion: version, promptDigest, ...(promptId === undefined ? {} : { promptId }) });
}

function parseSeat(value: unknown, label: string): JudgeSeat | string {
  if (!closed(value, ["provider", "seatId", "identity"])) return `${label} seat must be a closed object {provider, seatId, identity}`;
  if (!trimmed(value.provider) || !trimmed(value.seatId)) return `${label} seat needs a trimmed provider and seatId`;
  const identity = parseIdentity(value.identity, label);
  return typeof identity === "string" ? identity : Object.freeze({ provider: value.provider, seatId: value.seatId, identity });
}

export function parseBudget(value: unknown): TieBreakBudget | string {
  const shape = "tieBreakBudget must be a closed object {maxTieBreakRate, maxTieBreakCalls?}";
  if (!isPlain(value) || !Object.hasOwn(value, "maxTieBreakRate")) return shape;
  if (!Object.keys(value).every((key) => key === "maxTieBreakRate" || key === "maxTieBreakCalls")) return shape;
  const rate = value.maxTieBreakRate;
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0 || rate > 1) return "maxTieBreakRate must be a finite number in [0, 1]";
  if (!Object.hasOwn(value, "maxTieBreakCalls")) return Object.freeze({ maxTieBreakRate: rate });
  const calls = value.maxTieBreakCalls;
  if (typeof calls !== "number" || !Number.isInteger(calls) || calls < 0) return "maxTieBreakCalls must be an integer >= 0";
  return Object.freeze({ maxTieBreakRate: rate, maxTieBreakCalls: calls });
}

// Required, no default: an absent list is refused, so no generic default can widen the card.
// Sorted lexicographically and duplicate-free, so the array order carried by the digests is unique.
export function parsePartitions(value: unknown): readonly OpenPartition[] | string {
  if (value === undefined) return "tieBreakPartitions is required: the stub declares no default";
  if (!Array.isArray(value) || value.length === 0) return "tieBreakPartitions must be a non-empty array of open partitions";
  const kept: OpenPartition[] = [];
  for (const entry of value as readonly unknown[]) {
    if (typeof entry !== "string") return "tieBreakPartitions entries must be partition names";
    if (SEALED_PARTITIONS.includes(entry as "eval-sealed")) return "stub refuses sealed partitions";
    if (!isOpenPartition(entry)) return "tieBreakPartitions entries must be open partitions";
    if (kept.includes(entry)) return "tieBreakPartitions must hold distinct partitions";
    if (!kept.every((previous) => previous < entry)) return "tieBreakPartitions must be sorted in lexicographic order";
    kept.push(entry);
  }
  return Object.freeze(kept);
}

// [] disables sealed judging and needs no maker resolution; a pair is the exact set
// {maker(primaryA), maker(primaryB)} (SPEC §9.3), normalised to sorted maker ids.
export function parseAllowlist(value: unknown, primaryA: JudgeSeat, primaryB: JudgeSeat): readonly string[] | string {
  if (!Array.isArray(value)) return "sealedMakerAllowlist must be an array of maker ids";
  if (value.length === 0) return Object.freeze([]);
  if (value.length !== 2) return "sealedMakerAllowlist must be [] or exactly the two primary makers";
  if (!value.every(trimmed)) return "sealedMakerAllowlist entries must be trimmed maker ids";
  const ids = value as readonly string[];
  if (ids[0] === ids[1]) return "sealedMakerAllowlist must not repeat a maker id";
  const [makerA, makerB] = [makerOfSeat(primaryA), makerOfSeat(primaryB)];
  if (!makerA || !makerB) return "sealedMakerAllowlist needs both primary seats mapped in maker-map";
  const expected = [makerA.maker, makerB.maker].sort(), sortedIds = [...ids].sort();
  if (sortedIds.some((id, index) => id !== expected[index])) return ALLOWLIST_PAIR;
  return Object.freeze(sortedIds);
}

function parseConfig(value: unknown, validate: TrioValidator): CardStubJudgeConfig | string {
  if (isPlain(value) && !Object.hasOwn(value, "tieBreakPartitions")) return "tieBreakPartitions is required: the stub declares no default";
  if (!closed(value, CONFIG_KEYS)) return `judgeConfig must be a closed object {${CONFIG_KEYS.join(", ")}}`;
  if (!trimmed(value.judgeConfigId)) return "judgeConfigId must be a trimmed non-empty string";
  const [a, b, t] = [parseSeat(value.primaryA, "primaryA"), parseSeat(value.primaryB, "primaryB"), parseSeat(value.tieBreaker, "tieBreaker")];
  if (typeof a === "string") return a;
  if (typeof b === "string") return b;
  if (typeof t === "string") return t;
  const verdict = validate({ primaryA: a, primaryB: b, tieBreaker: t }); if (!verdict.ok) return verdict.reason ?? "trio refused";
  const budget = parseBudget(value.tieBreakBudget);
  if (typeof budget === "string") return budget;
  const partitions = parsePartitions(value.tieBreakPartitions);
  if (typeof partitions === "string") return partitions;
  const allowlist = parseAllowlist(value.sealedMakerAllowlist, a, b);
  if (typeof allowlist === "string") return allowlist;
  return Object.freeze({ judgeConfigId: value.judgeConfigId, primaryA: a, primaryB: b, tieBreaker: t, tieBreakBudget: budget,
    tieBreakPartitions: partitions, sealedMakerAllowlist: allowlist });
}

const identityPreimage = (i: JudgeSeat["identity"]): Record<string, unknown> => ({ model: i.model, modelVersion: i.modelVersion,
  promptDigest: i.promptDigest, ...(i.promptId === undefined ? {} : { promptId: i.promptId }) });
const seatPreimage = (s: JudgeSeat): Record<string, unknown> => ({ provider: s.provider, seatId: s.seatId, identity: identityPreimage(s.identity) });
// An optional ceiling is omitted, never rewritten to null: the preimage then carries exactly the
// keys an accepted stub carries, and RFC 8785 keeps the two ceilings apart without a placeholder.
const budgetPreimage = (b: TieBreakBudget): Record<string, unknown> => ({ maxTieBreakRate: b.maxTieBreakRate,
  ...(b.maxTieBreakCalls === undefined ? {} : { maxTieBreakCalls: b.maxTieBreakCalls }) });
// One judge configuration's content: seats + tieBreakBudget + tieBreakPartitions +
// sealedMakerAllowlist, rebuilt component by component so stray keys never reach a digest.
const configContent = (config: CardStubJudgeConfig): Record<string, unknown> => ({
  primaryA: seatPreimage(config.primaryA), primaryB: seatPreimage(config.primaryB), tieBreaker: seatPreimage(config.tieBreaker),
  tieBreakBudget: budgetPreimage(config.tieBreakBudget),
  tieBreakPartitions: [...config.tieBreakPartitions], sealedMakerAllowlist: [...config.sealedMakerAllowlist],
});
export const judgeConfigDigest = (config: CardStubJudgeConfig): Sha256Hex => digestOfPreimage({ kind: "eval-judge-config/v1", ...configContent(config) });
// The stub preimage holds the same flat judgeConfig JSON the parsed stub holds, so
// digestOfPreimage(stub) === stubDigestOf(stub) for every stub the parser accepts.
export const stubDigestOf = (stub: CardStub): Sha256Hex => digestOfPreimage({
  schema: CARD_STUB_SCHEMA, taskId: stub.taskId, cardVersion: stub.cardVersion, claimLevel: stub.claimLevel,
  missionDigest: stub.missionDigest, fieldSchemaDigest: stub.fieldSchemaDigest,
  judgeConfig: { judgeConfigId: stub.judgeConfig.judgeConfigId, ...configContent(stub.judgeConfig) },
});

export function createCardStubParser(validate: TrioValidator): (value: unknown) => CardStubParse {
  return (value) => {
    if (!closed(value, STUB_KEYS)) return { ok: false, reason: `card stub must be a closed object {${STUB_KEYS.join(", ")}}` };
    if (value.schema !== CARD_STUB_SCHEMA) return { ok: false, reason: `card stub schema must be ${CARD_STUB_SCHEMA}` };
    if (!trimmed(value.taskId)) return { ok: false, reason: "taskId must be a trimmed non-empty string" };
    if (!trimmed(value.cardVersion)) return { ok: false, reason: "cardVersion must be a trimmed non-empty string" };
    if (!isDigest(value.missionDigest)) return { ok: false, reason: "missionDigest must be 64-hex" };
    if (!isDigest(value.fieldSchemaDigest)) return { ok: false, reason: "fieldSchemaDigest must be 64-hex" };
    if (value.claimLevel !== "discovery") return { ok: false, reason: "claimLevel must be discovery: the stub never claims selection or confirmation" };
    const config = parseConfig(value.judgeConfig, validate);
    if (typeof config === "string") return { ok: false, reason: config };
    const stub: CardStub = Object.freeze({ schema: CARD_STUB_SCHEMA, taskId: value.taskId, cardVersion: value.cardVersion, claimLevel: "discovery",
      missionDigest: value.missionDigest, fieldSchemaDigest: value.fieldSchemaDigest, judgeConfig: config });
    return { ok: true, stub, stubDigest: stubDigestOf(stub) };
  };
}
export const parseCardStub: (value: unknown) => CardStubParse = createCardStubParser(validateJudgeTrio);
