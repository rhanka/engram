// EM-M1a2 (L10b, SPEC §2; REVIEW A-M2, A-M3): closed readers for rule rows and prompt pins.
// Split from ./card-integrity-common.js by responsibility: the common module holds the refusal
// vocabulary and verdict shapes, this module owns the only parsers in the lot. Each refuses
// unknown keys, non-plain objects and inherited properties, so no caller can widen a row.
import { isDigest } from "../ontology-guardian/types.js";
import { isPlain, trimmed } from "./task-card.js";
import { isRefusal, refuse, RUBRIC_JUDGE_TYPE, type IntegrityRefusal, type PromptPin,
  type RuleDeclaration, type RuleDigestRow, type RuleManifest } from "./card-integrity-common.js";

const RULE_KEYS = ["ruleId", "ruleText", "ruleTextDigest"] as const;
const PIN_KEYS = ["promptId", "promptDigest", "rubricVersion"] as const;
const OPTIONAL_PIN_KEYS = ["promptPath"] as const;
const MANIFEST_KEYS = ["rubricRuleIds", "rubricRuleDigests"] as const;

// A rule row is closed: an unknown key, a non-plain object or an inherited ruleId is refused here,
// so no caller can smuggle a rule past the lockstep by widening the row.
export function parseRuleRow(value: unknown, label: string): RuleDeclaration | IntegrityRefusal {
  if (!isPlain(value) || Object.keys(value).length !== RULE_KEYS.length || !RULE_KEYS.every((key) => Object.hasOwn(value, key)))
    return refuse("CARD_SHAPE_REFUSED", `${label} must be a closed object {${RULE_KEYS.join(", ")}}`);
  const [ruleId, ruleText, ruleTextDigest] = [value.ruleId, value.ruleText, value.ruleTextDigest];
  if (!trimmed(ruleId)) return refuse("CARD_SHAPE_REFUSED", `${label}.ruleId must be a trimmed non-empty string`);
  if (!trimmed(ruleText)) return refuse("CARD_SHAPE_REFUSED", `${label}.ruleText must be a trimmed non-empty string`);
  if (!isDigest(ruleTextDigest)) return refuse("CARD_SHAPE_REFUSED", `${label}.ruleTextDigest must be 64-hex`);
  return Object.freeze({ ruleId, ruleText, ruleTextDigest });
}

function parseManifest(ids: unknown, digests: unknown, label: string): RuleManifest | IntegrityRefusal {
  if (!Array.isArray(ids)) return refuse("CARD_SHAPE_REFUSED", `${label}.rubricRuleIds must be an array of rule ids (empty when no rule applies)`);
  if (!isPlain(digests)) return refuse("CARD_SHAPE_REFUSED", `${label}.rubricRuleDigests must be an object keyed by ruleId`);
  const kept: string[] = [];
  for (const [at, id] of ids.entries()) {
    if (!trimmed(id)) return refuse("CARD_SHAPE_REFUSED", `${label}.rubricRuleIds[${at}] must be a trimmed rule id`);
    if (kept.includes(id)) return refuse("CARD_SHAPE_REFUSED", `${label}.rubricRuleIds must hold distinct rule ids`);
    kept.push(id);
  }
  if (Object.keys(digests).length !== kept.length || !kept.every((id) => Object.hasOwn(digests, id)))
    return refuse("CARD_SHAPE_REFUSED", `${label}.rubricRuleDigests must carry exactly rubricRuleIds and no other key`);
  const rows: RuleDigestRow[] = [];
  for (const id of kept) {
    const digest = digests[id];
    if (!isDigest(digest)) return refuse("CARD_SHAPE_REFUSED", `${label}.rubricRuleDigests[${id}] must be 64-hex`);
    rows.push(Object.freeze({ ruleId: id, ruleTextDigest: digest }));
  }
  return Object.freeze({ ruleDigests: Object.freeze(rows) });
}

// The pin is the card's own shape (promptId + 64-hex promptDigest + rubricVersion on every seat and
// judge type), plus the J-CLASS rubric manifest. An absent manifest is legal and empty: a card that
// declares no boundary rule locks trivially against it.
export function parsePromptPin(value: unknown, judgeType: string, label: string): PromptPin | IntegrityRefusal {
  const allowed: readonly string[] = [...PIN_KEYS, ...OPTIONAL_PIN_KEYS, ...MANIFEST_KEYS];
  if (!isPlain(value) || Object.keys(value).some((key) => !allowed.includes(key)))
    return refuse("CARD_SHAPE_REFUSED", `${label} must be a closed prompt pin {${allowed.join(", ")}}`);
  const [promptId, promptDigest, rubricVersion] = [value.promptId, value.promptDigest, value.rubricVersion];
  if (!trimmed(promptId) || !isDigest(promptDigest) || !trimmed(rubricVersion))
    return refuse("CARD_SHAPE_REFUSED", `${label} needs a trimmed promptId, a trimmed rubricVersion and a 64-hex promptDigest`);
  let promptPath: string | undefined;
  if (Object.hasOwn(value, "promptPath")) {
    if (!trimmed(value.promptPath)) return refuse("CARD_SHAPE_REFUSED", `${label}.promptPath must be a trimmed non-empty string when present`);
    promptPath = value.promptPath;
  }
  const pin = { promptId, promptDigest, rubricVersion, ...(promptPath === undefined ? {} : { promptPath }) };
  const declared = MANIFEST_KEYS.filter((key) => Object.hasOwn(value, key));
  if (declared.length === 0) return Object.freeze(pin);
  if (declared.length !== MANIFEST_KEYS.length)
    return refuse("CARD_SHAPE_REFUSED", `${label} must carry rubricRuleIds and rubricRuleDigests together`);
  if (judgeType !== RUBRIC_JUDGE_TYPE)
    return refuse("CARD_SHAPE_REFUSED", `${label} carries a rubric manifest but only ${RUBRIC_JUDGE_TYPE} judges against the rubric`);
  const manifest = parseManifest(value.rubricRuleIds, value.rubricRuleDigests, label);
  if (isRefusal(manifest)) return manifest;
  return Object.freeze({ ...pin, manifest });
}
