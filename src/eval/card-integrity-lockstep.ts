// EM-M1a2 (L10b, SPEC §2; REVIEW A-M2): boundary-rule lockstep. Requiring a toleranceSeed is not
// lockstep: each boundary rule carries a closed ruleId, and the id sets and their text digests must
// agree across classes[*].boundaryRules, the toleranceSeed lines and every J-CLASS rubric manifest.
// Read-only over raw card bytes: no clock, no port, no writes; the three places stay separate below
// so a refusal names the rule ids that conflict rather than the block that happened to be read last.
import { isPlain, trimmed } from "./task-card.js";
import { isRefusal, refuse, RUBRIC_JUDGE_TYPE, trySha256Hex,
  type IntegrityRefusal, type LockstepVerdict, type RuleDeclaration, type RuleDigestRow } from "./card-integrity-common.js";
import { parsePromptPin, parseRuleRow } from "./card-integrity-parsers.js";

const SEED_LISTS = ["whatMatters_MustReject", "tolerableFuzziness_MustAccept"] as const;
const SEAT_KEYS = ["primaryA", "primaryB", "tieBreaker"] as const;
type Rec = Record<string, unknown>;

const sortedIds = (ids: readonly string[]): readonly string[] => Object.freeze([...new Set(ids)].sort());
/** Distinct digests declared for one rule id inside one place, as one comparable signature. */
const signatureOf = (place: readonly RuleDigestRow[], ruleId: string): string =>
  [...new Set(place.filter((row) => row.ruleId === ruleId).map((row) => row.ruleTextDigest))].sort().join(" | ");

// A free-text line carries no ruleId, so it is not a lockstep place: the seed may state what matters
// in prose. A line that is an object must be a closed rule row, never a half-declared one.
function seedRules(value: unknown): readonly RuleDeclaration[] | IntegrityRefusal {
  if (!isPlain(value)) return refuse("CARD_SHAPE_REFUSED", "toleranceSeed must be a plain object");
  const rows: RuleDeclaration[] = [];
  for (const list of SEED_LISTS) {
    const lines = value[list];
    if (!Array.isArray(lines)) return refuse("CARD_SHAPE_REFUSED", `toleranceSeed.${list} must be an array of lines`);
    for (const [at, line] of lines.entries()) {
      if (trimmed(line)) continue;
      const parsed = parseRuleRow(line, `toleranceSeed.${list}[${at}]`);
      if (isRefusal(parsed)) return parsed;
      rows.push(parsed);
    }
  }
  return Object.freeze(rows);
}

function classRules(value: unknown): readonly RuleDeclaration[] | IntegrityRefusal {
  if (!Array.isArray(value) || value.length === 0) return refuse("CARD_SHAPE_REFUSED", "classes must be a non-empty array");
  const rows: RuleDeclaration[] = [];
  for (const [index, entry] of value.entries()) {
    if (!isPlain(entry)) return refuse("CARD_SHAPE_REFUSED", `classes[${index}] must be a plain object`);
    if (!Object.hasOwn(entry, "boundaryRules")) continue;
    const rules = entry.boundaryRules;
    if (!Array.isArray(rules)) return refuse("CARD_SHAPE_REFUSED", `classes[${index}].boundaryRules must be an array of rule rows`);
    for (const [at, rule] of rules.entries()) {
      const parsed = parseRuleRow(rule, `classes[${index}].boundaryRules[${at}]`);
      if (isRefusal(parsed)) return parsed;
      rows.push(parsed);
    }
  }
  return Object.freeze(rows);
}

// One manifest per seat per judge configuration: the rubric is the card's, so every seat that judges
// against it must list the same boundary rules (SPEC §2 pins the rubric "across all three seats").
function rubricManifests(value: unknown): readonly (readonly RuleDigestRow[])[] | IntegrityRefusal {
  if (!isPlain(value) || !isPlain(value.judgeConfigs) || Object.keys(value.judgeConfigs).length === 0)
    return refuse("CARD_SHAPE_REFUSED", "judges.judgeConfigs must be a non-empty object keyed by judgeConfigId");
  const places: Array<readonly RuleDigestRow[]> = [];
  for (const [configId, config] of Object.entries(value.judgeConfigs)) {
    if (!isPlain(config)) return refuse("CARD_SHAPE_REFUSED", `judges.judgeConfigs[${configId}] must be a plain object`);
    for (const seatKey of SEAT_KEYS) {
      const seat = config[seatKey];
      const label = `judges.judgeConfigs[${configId}].${seatKey}.identity.prompts[${RUBRIC_JUDGE_TYPE}]`;
      if (!isPlain(seat) || !isPlain(seat.identity) || !isPlain(seat.identity.prompts))
        return refuse("CARD_SHAPE_REFUSED", `${label} needs a plain seat, identity and prompts record`);
      const pin = parsePromptPin(seat.identity.prompts[RUBRIC_JUDGE_TYPE], RUBRIC_JUDGE_TYPE, label);
      if (isRefusal(pin)) return pin;
      places.push(pin.manifest?.ruleDigests ?? Object.freeze([]));
    }
  }
  return Object.freeze(places);
}

export function verifyRuleLockstep(card: unknown): LockstepVerdict {
  if (!isPlain(card)) return refuse("CARD_SHAPE_REFUSED", "task card must be a plain object");
  const classes = classRules(card.classes);
  if (isRefusal(classes)) return classes;
  const seed = seedRules(card.toleranceSeed);
  if (isRefusal(seed)) return seed;
  const manifests = rubricManifests(card.judges);
  if (isRefusal(manifests)) return manifests;
  const stale = sortedIds([...classes, ...seed]
    .filter((row) => trySha256Hex(row.ruleText) !== row.ruleTextDigest)
    .map((row) => row.ruleId));
  if (stale.length > 0)
    return refuse("LOCKSTEP_RULE_DIGEST_MISMATCH", `ruleTextDigest must cover the declared ruleText: ${stale.join(", ")}`, stale);
  const places: Array<readonly RuleDigestRow[]> = [classes, seed, ...manifests];
  const ids = sortedIds(places.flatMap((place) => place.map((row) => row.ruleId)));
  const signatures = (ruleId: string): string[] => places.map((place) => signatureOf(place, ruleId));
  const absent = ids.filter((ruleId) => signatures(ruleId).some((signature) => signature.length === 0));
  if (absent.length > 0)
    return refuse("LOCKSTEP_RULE_SET_MISMATCH", `a rule id must appear in classes, toleranceSeed and every rubric manifest: ${absent.join(", ")}`, absent);
  const unequal = ids.filter((ruleId) => new Set(signatures(ruleId)).size !== 1);
  if (unequal.length > 0)
    return refuse("LOCKSTEP_RULE_DIGEST_MISMATCH", `rule text digests must agree across the three places: ${unequal.join(", ")}`, unequal);
  return { ok: true, ruleIds: ids };
}
