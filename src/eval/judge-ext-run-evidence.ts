import { isDigest } from "../ontology-guardian/types.js";
import { strictRecord } from "./judge-budget.js";
import { EXT_JUDGE_RUN_MANIFEST_SCHEMA as schema } from "./judge-ext-manifest-types.js";
import { parseExtJudgeVerdictRecord, type ExtJudgeVerdictRecord } from "./judge-ext-record.js";
import type { FieldCodec } from "./judge-ext-value.js";
import { trimmed } from "./task-card.js";
export type ExtEvidence = Readonly<{ record: ExtJudgeVerdictRecord; sourceManifestDigest: string }>;
// Trusted port over independently verified bundles. Only the verifier supplies rows and their registered scope.
export interface VerifiedScope {
  readonly schema: string;
  readonly manifestDigest: string;
  readonly budgetScopeId: string;
  readonly partition: string;
  readonly claimLevel: string;
  readonly records: readonly unknown[] }
export type ReadVerifiedScope = (manifestDigest: string, budgetScopeId: string) => VerifiedScope | null;
type Code = "INVALID_JUDGE_EXT_SCHEMA" | "INVALID_JUDGE_EXT_ORIGIN" | "JUDGE_EXT_CUSTODY" | "JUDGE_EXT_CONFLICT";
const refuse = (code: Code) => Object.freeze({ ok: false as const, code });
const invalid = refuse("INVALID_JUDGE_EXT_SCHEMA"), custody = refuse("JUDGE_EXT_CUSTODY");
const bad = Symbol(), header = ["schema", "manifestDigest", "budgetScopeId", "partition", "claimLevel", "records"];
function snapshot(value: unknown): unknown {
  if (value === null || typeof value !== "object") { return value; }
  const array = Array.isArray(value), keys = Reflect.ownKeys(value);
  if (Object.getPrototypeOf(value) !== (array ? Array.prototype : Object.prototype)) { return bad; }
  const fields: [string, unknown][] = [];
  for (const key of keys) {
    if (array && key === "length") { continue; }
    const d = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== "string" || !d?.enumerable || !Object.hasOwn(d, "value")) { return bad; }
    if (array && key !== String(fields.length)) { return bad; }
    fields.push([key, snapshot(d.value)]);
  }
  if (!array) { return Object.freeze(Object.fromEntries(fields)); }
  if (fields.length !== Reflect.get(value, "length")) { return bad; }
  return Object.freeze(fields.map(([, item]) => item));
}
const open = (p: unknown) => p === "dev" || p === "eval-open";
export function buildExtEvidence(partition: unknown, scope: unknown, pins: unknown, read: ReadVerifiedScope, codec: FieldCodec) {
  if (!open(partition)) { return custody; }
  try {
    const digests = snapshot(pins);
    if (!trimmed(scope) || !Array.isArray(digests)) { return invalid; }
    const { currencies, roundLabels } = strictRecord(codec, ["currencies", "roundLabels"], [], "codec");
    if (!(currencies instanceof Set) || !(roundLabels instanceof Set)) { return invalid; }
    const registered = { currencies: new Set<string>(currencies), roundLabels: new Set<string>(roundLabels) };
    const entries = new Map<string, ExtEvidence>();
    for (const digest of digests) {
      if (!isDigest(digest)) { return invalid; }
      const bundle = read(digest, scope);
      if (bundle === null) { return refuse("INVALID_JUDGE_EXT_ORIGIN"); }
      const origin = strictRecord(bundle, header, [], "verified extension scope");
      if (origin.schema !== schema) { return invalid; }
      if (origin.manifestDigest !== digest || origin.budgetScopeId !== scope) { return refuse("INVALID_JUDGE_EXT_ORIGIN"); }
      if (!open(origin.partition) || (origin.claimLevel !== "selection" && origin.claimLevel !== "confirmation")) { return custody; }
      const records = snapshot(origin.records);
      if (!Array.isArray(records)) { return invalid; }
      for (const row of records) {
        const parsed = parseExtJudgeVerdictRecord(row, registered);
        if (!parsed.ok) { return invalid; }
        const record = parsed.record, prior = entries.get(record.judgeKey);
        if (prior && (prior.record.acceptable !== record.acceptable || prior.record.actionCategory !== record.actionCategory ||
          prior.record.reasonCode !== record.reasonCode)) { return refuse("JUDGE_EXT_CONFLICT"); }
        if (!prior) { entries.set(record.judgeKey, Object.freeze({ record, sourceManifestDigest: digest })); }
      }
    }
    const lookup = (budgetScopeId: string, judgeKey: string) => budgetScopeId === scope ? entries.get(judgeKey) ?? null : null;
    return Object.freeze({ ok: true as const, lookup: Object.freeze(lookup) });
  } catch {
    return invalid;
  }
}
