import { ABSTAIN_ACTION, REASON_ROWS_BY_KIND } from "./judge-ext-reasons.js";
import type { ExtJudgeVerdictRecord } from "./judge-ext-record.js";
import { DETERMINISTIC_UNRESOLVED_SCHEMA } from "./judge-ext-registry-types.js";
import { JUDGE_SUB_CAUSES, PRIMARY_UNRESOLVED_STATUSES, TIE_BREAK_UNRESOLVED_STATUSES, type UnresolvedLedgerEntry } from "./judge-manifest.js";
export const EXT_SEMANTIC_UNRESOLVED_STATUSES = Object.freeze(["action_abstained", "action_category_unresolved"] as const);
export type ExtSemanticUnresolvedStatus = (typeof EXT_SEMANTIC_UNRESOLVED_STATUSES)[number];
export interface ExtSemanticUnresolvedEntry { readonly stage: "tiebreak"; readonly status: ExtSemanticUnresolvedStatus; }
export type ExtUnresolvedEntry = UnresolvedLedgerEntry | ExtSemanticUnresolvedEntry;
export type ExtOccurrencePopulation = "boolean" | "category-only";
export type ExtUnitUnresolvedFacts = Readonly<{ unitId: string; population: ExtOccurrencePopulation;
  operational?: UnresolvedLedgerEntry; consultedAbstention?: boolean; categoryUnresolved?: boolean }>;
export type ExtPrimaryRecords = Readonly<{ unitId: string } & Partial<Record<"primaryA" | "primaryB", Pick<ExtJudgeVerdictRecord, "actionCategory">>>>;
type Refusal = "INVALID_JUDGE_EXT_SCHEMA" | "INVALID_JUDGE_EXT_IDENTITY" | "INVALID_DETERMINISTIC_UNRESOLVED" | "JUDGE_EXT_UNAUTHORIZED_TIEBREAK";
type Result<T> = Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; code: Refusal }>;
const fail = (code: Refusal) => Object.freeze({ ok: false, code } as const);
const schema = fail("INVALID_JUDGE_EXT_SCHEMA");
const closed = (value: unknown, keys: string): boolean => value !== null && typeof value === "object" &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value)) && Reflect.ownKeys(value).every((key) =>
    typeof key === "string" && keys.split(" ").includes(key) && Object.keys(value).includes(key) &&
    Object.hasOwn(Object.getOwnPropertyDescriptor(value, key)!, "value"));
const inSet = (value: unknown, set: readonly string[]): boolean => set.includes(value as string);
const guard = <T>(input: unknown, run: (items: readonly unknown[]) => Result<T>): Result<T> => {
  try { return Array.isArray(input) ? run(input) : schema; }
  catch { return schema; }
};
export const projectExtUnresolvedLedger = (input: unknown): Result<Readonly<Record<string, ExtUnresolvedEntry>>> => guard(input, (items) => {
  const rows = new Map<string, ExtUnresolvedEntry>();
  const ids = new Set<string>();
  for (const facts of items as readonly ExtUnitUnresolvedFacts[]) {
    if (!closed(facts, "unitId population operational consultedAbstention categoryUnresolved") || typeof facts.unitId !== "string" ||
        !inSet(facts.population, ["boolean", "category-only"]) ||
        ![facts.consultedAbstention, facts.categoryUnresolved].every((v) => v === undefined || typeof v === "boolean")) return schema;
    if (!facts.unitId || facts.unitId !== facts.unitId.trim() || ids.has(facts.unitId)) return fail("INVALID_JUDGE_EXT_IDENTITY");
    ids.add(facts.unitId);
    const entry = facts.operational;
    if (entry !== undefined) {
      if ((entry as { schema?: unknown } | null)?.schema === DETERMINISTIC_UNRESOLVED_SCHEMA) return fail("INVALID_DETERMINISTIC_UNRESOLVED");
      const statuses = entry?.stage === "primary" ? PRIMARY_UNRESOLVED_STATUSES : TIE_BREAK_UNRESOLVED_STATUSES;
      if (!closed(entry, "stage status subCause") || !["primary", "tiebreak"].includes(entry.stage) || !inSet(entry.status, statuses) ||
          (entry.subCause !== undefined && !inSet(entry.subCause, JUDGE_SUB_CAUSES))) return schema;
      if (facts.population === "category-only" && entry.stage === "tiebreak") return fail("JUDGE_EXT_UNAUTHORIZED_TIEBREAK");
      rows.set(facts.unitId, Object.freeze({ ...entry }));
    } else if (facts.consultedAbstention || facts.categoryUnresolved)
      rows.set(facts.unitId, Object.freeze({ stage: "tiebreak", status: facts.consultedAbstention ? "action_abstained" : "action_category_unresolved" }));
  }
  return { ok: true, value: Object.freeze(Object.fromEntries([...rows.keys()].sort().map((id) => [id, rows.get(id)!]))) };
});
const categories = Object.values(REASON_ROWS_BY_KIND).flatMap((rows) => rows.map(({ actionCategory }) => actionCategory));
const primary = (record?: ExtPrimaryRecords["primaryA"]): boolean => record === undefined ||
  (closed(record, "actionCategory acceptable reasonCode judgeKey unit judge runRef") && inSet(record.actionCategory, categories));
export const strictUnresolvedUnitIds = (input: unknown): Result<readonly string[]> => guard(input, (items) => {
  const ids = new Set<string>();
  for (const facts of items as readonly ExtPrimaryRecords[]) {
    if (!closed(facts, "unitId primaryA primaryB") || typeof facts.unitId !== "string" || !primary(facts.primaryA) || !primary(facts.primaryB)) return schema;
    if (!facts.unitId || facts.unitId !== facts.unitId.trim()) return fail("INVALID_JUDGE_EXT_IDENTITY");
    const a = facts.primaryA?.actionCategory;
    if (a === undefined || a === ABSTAIN_ACTION || a !== facts.primaryB?.actionCategory) ids.add(facts.unitId);
  }
  return { ok: true, value: Object.freeze([...ids].sort()) };
});
