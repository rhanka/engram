// request-rank — one rank entry of a diagram input (r5 §2.3, §4).
// The invariants JSON Schema cannot state are declared in the schema's
// `x-engram-rules`; this module applies exactly that list, so a rule cannot be
// enforced here without being published, nor published without being enforced.
import type { CodecDiagnostic } from "./port.js";
import { RANK_FIELDS, RANK_RULES, RANKS_RULES } from "./request-schema.js";
import type { RankRule, RanksRule } from "./request-schema.js";
import { compareCodePoints } from "./order.js";
import { invalid, isRecord, unknownFields } from "./check-internal.js";

interface RuleCheck {
  readonly field: "live" | "highWater";
  readonly message: string;
  readonly holds: (live: readonly number[], highWater: number) => boolean;
}

const RULE_CHECKS: Record<RankRule, RuleCheck> = {
  ascending: {
    field: "live",
    message: "live ranks are distinct integers from 0, ascending",
    holds: (live) => live.every((rank, index) => index === 0 || rank > live[index - 1]!),
  },
  "high-water-covers": {
    field: "highWater",
    message: "highWater covers every live rank",
    holds: (live, highWater) => (live.length === 0 ? -1 : live[live.length - 1]!) <= highWater,
  },
  "default-omitted": {
    field: "live",
    message: "the default rank entry is omitted",
    holds: (live, highWater) => !(live.length === 1 && live[0] === 0 && highWater === 0),
  },
};

export function readRank(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (!isRecord(value)) {
    diagnostics.push(invalid(path, "a rank is an object"));
    return;
  }
  unknownFields(value, RANK_FIELDS, path, diagnostics);
  if (typeof value.recordRef !== "string" || value.recordRef.length === 0) {
    diagnostics.push(invalid(`${path}.recordRef`, "recordRef is a non-empty string"));
  }
  const live = value.live;
  let liveOk = false;
  if (!Array.isArray(live)) {
    diagnostics.push(invalid(`${path}.live`, "live is an array of ranks"));
  } else if (!live.every((rank) => Number.isInteger(rank) && rank >= 0)) {
    diagnostics.push(invalid(`${path}.live`, "live ranks are integers from 0"));
  } else {
    liveOk = true;
  }
  const highWater = value.highWater;
  const highWaterOk = Number.isInteger(highWater) && (highWater as number) >= -1;
  if (!highWaterOk) diagnostics.push(invalid(`${path}.highWater`, "highWater is an integer from -1"));
  if (!liveOk || !highWaterOk) return;
  const ranks = live as number[];
  for (const rule of RANK_RULES) {
    const check = RULE_CHECKS[rule];
    if (!check.holds(ranks, highWater as number)) diagnostics.push(invalid(`${path}.${check.field}`, check.message));
  }
}

/** The rank list of one diagram input; ordered by `recordRef` (r5 §5.1). */
export function readRanks(value: unknown, path: string, diagnostics: CodecDiagnostic[]): void {
  if (!Array.isArray(value)) {
    diagnostics.push(invalid(path, "ranks is an array"));
    return;
  }
  value.forEach((rank, index) => readRank(rank, `${path}[${index}]`, diagnostics));
  for (const rule of RANKS_RULES) RANKS_RULE_CHECKS[rule](value, path, diagnostics);
}

type RanksRuleCheck = (ranks: readonly unknown[], path: string, diagnostics: CodecDiagnostic[]) => void;

/** Applied from `RANKS_RULES`, so the published list and the checks agree. */
const RANKS_RULE_CHECKS: Record<RanksRule, RanksRuleCheck> = {
  "ordered-by-record-ref": (ranks, path, diagnostics) => {
    let previous: string | undefined;
    for (const [index, rank] of ranks.entries()) {
      if (!isRecord(rank) || typeof rank.recordRef !== "string") continue;
      if (previous !== undefined && compareCodePoints(rank.recordRef, previous) <= 0) {
        diagnostics.push(invalid(`${path}[${index}].recordRef`, "ranks are ordered by recordRef"));
      }
      previous = rank.recordRef;
    }
  },
};
