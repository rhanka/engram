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
const snapshot = (input: unknown): Record<string, unknown> => {
  if (!input || typeof input !== "object" || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw new TypeError();
  const row: Record<string, unknown> = Object.create(null);
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (typeof key !== "string" || !descriptor?.enumerable || !Object.hasOwn(descriptor, "value")) throw new TypeError();
    row[key] = descriptor.value;
  }
  return row;
};
const closed = (row: Record<string, unknown>, keys: string): boolean => Object.keys(row).every((key) => keys.split(" ").includes(key));
const inSet = <T extends string>(value: unknown, set: readonly T[]): value is T => set.includes(value as T);
const guard = <T>(input: unknown, run: (items: readonly unknown[]) => Result<T>): Result<T> => {
  try { return Array.isArray(input) ? run(input) : schema; }
  catch { return schema; }
};
export const projectExtUnresolvedLedger = (input: unknown): Result<Readonly<Record<string, ExtUnresolvedEntry>>> => guard(input, (items) => {
  const rows = new Map<string, ExtUnresolvedEntry>();
  const ids = new Set<string>();
  for (const item of items) {
    const row = snapshot(item);
    const { unitId, population, operational, consultedAbstention, categoryUnresolved } = row;
    if (!closed(row, "unitId population operational consultedAbstention categoryUnresolved") || typeof unitId !== "string" ||
        !inSet(population, ["boolean", "category-only"]) ||
        ![consultedAbstention, categoryUnresolved].every((v) => v === undefined || typeof v === "boolean")) return schema;
    if (!unitId || unitId !== unitId.trim() || ids.has(unitId)) return fail("INVALID_JUDGE_EXT_IDENTITY");
    ids.add(unitId);
    if (operational !== undefined) {
      const entry = snapshot(operational);
      if (entry.schema === DETERMINISTIC_UNRESOLVED_SCHEMA) return fail("INVALID_DETERMINISTIC_UNRESOLVED");
      const { stage, status, subCause } = entry;
      if (!closed(entry, "stage status subCause") || !inSet(stage, ["primary", "tiebreak"]) ||
          !inSet(status, stage === "primary" ? PRIMARY_UNRESOLVED_STATUSES : TIE_BREAK_UNRESOLVED_STATUSES) ||
          (subCause !== undefined && !inSet(subCause, JUDGE_SUB_CAUSES))) return schema;
      if (population === "category-only" && stage === "tiebreak") return fail("JUDGE_EXT_UNAUTHORIZED_TIEBREAK");
      rows.set(unitId, Object.freeze({ ...entry, stage, status }));
    } else if (consultedAbstention || categoryUnresolved) {
      rows.set(unitId, Object.freeze({ stage: "tiebreak", status: consultedAbstention ? "action_abstained" : "action_category_unresolved" }));
    }
  }
  return { ok: true, value: Object.freeze(Object.fromEntries([...rows.keys()].sort().map((id) => [id, rows.get(id)!]))) };
});
const categories = Object.values(REASON_ROWS_BY_KIND).flatMap((rows) => rows.map(({ actionCategory }) => actionCategory));
const category = (input: unknown) => {
  if (input === undefined) return undefined;
  const record = snapshot(input);
  return closed(record, "actionCategory acceptable reasonCode judgeKey unit judge runRef") &&
    inSet(record.actionCategory, categories) ? record.actionCategory : null;
};
export const strictUnresolvedUnitIds = (input: unknown): Result<readonly string[]> => guard(input, (items) => {
  const ids = new Set<string>();
  for (const item of items) {
    const facts = snapshot(item);
    const { unitId, primaryA, primaryB } = facts;
    if (!closed(facts, "unitId primaryA primaryB") || typeof unitId !== "string") return schema;
    const [a, b] = [primaryA, primaryB].map(category);
    if (a === null || b === null) return schema;
    if (!unitId || unitId !== unitId.trim()) return fail("INVALID_JUDGE_EXT_IDENTITY");
    if (a === undefined || a === ABSTAIN_ACTION || a !== b) ids.add(unitId);
  }
  return { ok: true, value: Object.freeze([...ids].sort()) };
});
