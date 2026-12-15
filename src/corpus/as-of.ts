// As-of selection (plan/11 C02; GC:153, GC:387): fold each authority's journal event by event through
// its inclusive system cursor via C01 projectEdits, then test valid time per support via dual-as-of.
import { isVisibleAtDualAsOf } from "../../engram-memory/dist/index.js";
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
import { BACKEND_LINEAGE, BACKEND_PREDICATE, BACKEND_TEMPLATE_DIGEST, BACKEND_TEMPLATE_ID, BACKEND_TEMPLATE_VERSION,
  EditError, projectEdits, type BackendTemplatePin, type EditDirective, type SlotAssertionRow, type SlotReplacement } from "./edits.js";
export class AsOfError extends Error { constructor(readonly code: string, detail: string) { super(`${detail} [${code}]`); this.name = "AsOfError"; } }
const refuse = (code: string, detail: string): never => { throw new AsOfError(`corpus-asof-${code}`, detail); };
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const keysOk = (v: Record<string, unknown>, keys: readonly string[], exact = false): boolean => Object.keys(v).every((k) => keys.includes(k)) && (!exact || Object.keys(v).length === keys.length);
const MAX_U64 = 18446744073709551615n, MIN_I64 = -(2n ** 63n), MAX_I64 = 2n ** 63n - 1n;
const safe = (n: bigint): boolean => n >= BigInt(Number.MIN_SAFE_INTEGER) && n <= BigInt(Number.MAX_SAFE_INTEGER);
const isU64 = (v: unknown): v is string => typeof v === "string" && /^(0|[1-9][0-9]*)$/.test(v) && BigInt(v) <= MAX_U64;
const isI64 = (v: unknown): v is string => typeof v === "string" && /^(0|-?[1-9][0-9]*)$/.test(v) && BigInt(v) >= MIN_I64 && BigInt(v) <= MAX_I64;
const idsOk = (v: unknown): boolean => v === undefined || (Array.isArray(v) && v.every(text));
const DEFAULT_PIN: BackendTemplatePin = { lineage: BACKEND_LINEAGE, templateId: BACKEND_TEMPLATE_ID, templateVersion: BACKEND_TEMPLATE_VERSION, templateDigestSha256: BACKEND_TEMPLATE_DIGEST, singleValued: [BACKEND_PREDICATE] };
const SLOT_KEYS = ["fact_key", "slot_key", "scope_ref", "subject_id", "predicate"] as const;
const EDIT_KEYS = ["authority", "system_cursor", "withdraw_assertion_ids", "replacements"] as const;
const REP_KEYS = ["assertion_id", "expected_predecessor_assertion_id", "withdraw_assertion_ids"] as const;
export interface AuthorityCursor { readonly authority: string; readonly cursor: string }
export interface AsOfSupport {
  readonly assertion_id: string; readonly authority: string; readonly system_cursor: string; readonly validity_kind: "interval_ms" | "source_revision";
  readonly source_version: string | null; readonly valid_from_ms: string | null; readonly valid_to_ms: string | null; [member: string]: unknown;
}
export interface AsOfQuery { readonly valid_as_of_ms: string; readonly system_cursors: readonly AuthorityCursor[]; }
export interface AsOfEditEvent { readonly authority: string; readonly system_cursor: string; readonly withdraw_assertion_ids?: readonly string[]; readonly replacements?: readonly SlotReplacement[]; }
export interface AsOfOptions { readonly pin?: BackendTemplatePin; readonly edits?: readonly AsOfEditEvent[]; }
export interface AsOfSelection { readonly eligible: AsOfSupport[]; readonly eligible_assertion_ids: string[]; readonly revision_only: AsOfSupport[];
  readonly withdrawn_assertion_ids: string[]; readonly applied_replacement_assertion_ids: string[]; }
interface Step { readonly authority: string; readonly cursor: bigint; readonly directive: EditDirective }
function checkSupport(raw: unknown): AsOfSupport {
  if (!record(raw)) return refuse("bad-support", "a support must be an object");
  if (!text(raw["assertion_id"]) || !text(raw["authority"])) refuse("bad-support", "a support needs an assertion ID and an authority");
  if (!isU64(raw["system_cursor"])) refuse("bad-support", `${raw["assertion_id"]} has no canonical system cursor`);
  if (raw["validity_kind"] === "source_revision") {
    if (!text(raw["source_version"]) || raw["valid_from_ms"] !== null || raw["valid_to_ms"] !== null) refuse("bad-validity", `${raw["assertion_id"]} is revision-bound without its source version or with interval endpoints`);
  } else if (raw["validity_kind"] === "interval_ms") {
    const from = raw["valid_from_ms"], to = raw["valid_to_ms"];
    if (raw["source_version"] !== null || !isI64(from) || !(to === null || isI64(to)) || (to !== null && BigInt(from) > BigInt(to))) refuse("bad-validity", `${raw["assertion_id"]} has no closed signed interval`);
  } else refuse("bad-validity", `${raw["assertion_id"]} names an unknown validity kind`);
  return raw as AsOfSupport;
}
function checkQuery(raw: unknown): { at: bigint; pins: Map<string, bigint> } {
  if (!record(raw) || !isI64(raw["valid_as_of_ms"]) || !Array.isArray(raw["system_cursors"])) return refuse("bad-query", "an as-of query needs a canonical valid time and per-authority cursors");
  const pins = new Map<string, bigint>();
  for (const entry of raw["system_cursors"] as unknown[]) {
    if (!record(entry) || !keysOk(entry, ["authority", "cursor"], true) || !text(entry["authority"]) || !isU64(entry["cursor"])) return refuse("bad-query", "each pinned cursor is exactly {authority, cursor} in canonical form");
    if (pins.has(entry["authority"])) refuse("duplicate-authority", `authority ${entry["authority"]} is pinned twice`);
    pins.set(entry["authority"], BigInt(entry["cursor"]));
  }
  return { at: BigInt(raw["valid_as_of_ms"]), pins };
}
function checkOptions(raw: unknown, pins: Map<string, bigint>): { pin: BackendTemplatePin; steps: Step[] } {
  if (raw === undefined) return { pin: DEFAULT_PIN, steps: [] };
  if (!record(raw) || !keysOk(raw, ["pin", "edits"])) return refuse("bad-edit", "as-of options must be {pin?, edits?}");
  const pin = raw["pin"] === undefined ? DEFAULT_PIN : (raw["pin"] as BackendTemplatePin);
  if (raw["edits"] === undefined) return { pin, steps: [] };
  if (!Array.isArray(raw["edits"])) return refuse("bad-edit", "edits must be an array");
  const steps: Step[] = [];
  for (const entry of raw["edits"] as unknown[]) {
    if (!record(entry) || !keysOk(entry, EDIT_KEYS) || !text(entry["authority"]) || !isU64(entry["system_cursor"]) || !idsOk(entry["withdraw_assertion_ids"]) || tryCanonicalBytes(entry) === undefined) return refuse("bad-edit", "each edit event needs authority, canonical cursor and well-formed directives");
    const reps = entry["replacements"];
    if (reps !== undefined && (!Array.isArray(reps) || !reps.every((r) => record(r) && keysOk(r, REP_KEYS) && text(r["assertion_id"]) &&
      (r["expected_predecessor_assertion_id"] === null || text(r["expected_predecessor_assertion_id"])) && idsOk(r["withdraw_assertion_ids"])))) return refuse("bad-edit", "each replacement needs assertion_id, expected_predecessor_assertion_id and optional withdrawals");
    const pinned = pins.get(entry["authority"]);
    if (pinned === undefined || BigInt(entry["system_cursor"]) > pinned) continue;
    steps.push({ authority: entry["authority"], cursor: BigInt(entry["system_cursor"]), directive: {
      withdraw_assertion_ids: entry["withdraw_assertion_ids"] as readonly string[] | undefined, replacements: reps as SlotReplacement[] | undefined } });
  }
  steps.sort((a, b) => (a.cursor !== b.cursor ? (a.cursor < b.cursor ? -1 : 1) : a.authority < b.authority ? -1 : a.authority > b.authority ? 1 : 0));
  return { pin, steps };
}
function toSlotRow(s: AsOfSupport): SlotAssertionRow {
  if (!SLOT_KEYS.some((k) => Object.hasOwn(s, k))) return { assertion_id: s.assertion_id, fact_key: s.assertion_id, slot_key: null,
    scope_ref: s.authority, subject_id: s.assertion_id, predicate: "calls" };
  const row: Record<string, unknown> = { assertion_id: s.assertion_id };
  for (const k of [...SLOT_KEYS, "qualifiers"] as const) if (Object.hasOwn(s, k)) row[k] = s[k];
  return row as unknown as SlotAssertionRow;
}
function isVisibleInterval(s: AsOfSupport, pin: bigint, at: bigint): boolean {
  const from = BigInt(s.valid_from_ms as string), to = s.valid_to_ms === null ? null : BigInt(s.valid_to_ms);
  if (safe(from) && (to === null || safe(to)) && safe(at)) return isVisibleAtDualAsOf({ t: Number(from), t_end: to === null ? undefined : Number(to) }, s.system_cursor, { valid_as_of: Number(at), system_as_of: String(pin) });
  return BigInt(s.system_cursor) <= pin && from <= at && (to === null || at <= to);
}
const contentOf = (s: AsOfSupport): string => tryCanonicalBytes(s) ?? refuse("bad-support", `${s.assertion_id} is not canonical JSON`);
const byFold = (a: AsOfSupport, b: AsOfSupport): number => a.authority !== b.authority ? (a.authority < b.authority ? -1 : 1) : BigInt(a.system_cursor) !== BigInt(b.system_cursor) ? (BigInt(a.system_cursor) < BigInt(b.system_cursor) ? -1 : 1) : a.assertion_id === b.assertion_id ? 0 : a.assertion_id < b.assertion_id ? -1 : 1;
/** An event reaches its own authority's journal up to its cursor, and every other authority's folded records whole. */
const reaches = (s: AsOfSupport, step: Step): boolean => s.authority !== step.authority || BigInt(s.system_cursor) <= step.cursor;
/** Journal order: fold the admitted steps through C01, one directive per position; the empty final pass revalidates the survivors. */
function foldSteps(folded: readonly AsOfSupport[], pin: BackendTemplatePin, steps: readonly Step[]):
{ active: Set<string>; withdrawn: string[]; applied: string[] } {
  const rows = folded.map(toSlotRow), withdrawn = new Set<string>(), applied: string[] = [];
  try {
    for (const step of steps) {
      const hop = projectEdits(rows.filter((r, i) => !withdrawn.has(r.assertion_id) && reaches(folded[i]!, step)), pin, step.directive);
      hop.withdrawn_assertion_ids.forEach((id) => withdrawn.add(id));
      applied.push(...hop.applied_replacement_assertion_ids);
    }
    const live = projectEdits(rows.filter((r) => !withdrawn.has(r.assertion_id)), pin);
    return { active: new Set(live.eligible.map((r) => r.assertion_id)), withdrawn: [...withdrawn].sort(), applied: [...new Set(applied)].sort() };
  } catch (e) { if (e instanceof EditError) refuse(e.code.replace(/^corpus-edit-/, ""), e.message); throw e; }
}
/** Supports folded through inclusive per-authority pins and C01 projectEdits, then tested for closed valid-time visibility. */
export function selectAsOf(supports: readonly AsOfSupport[], query: AsOfQuery, options?: AsOfOptions): AsOfSelection {
  if (!Array.isArray(supports)) refuse("bad-support", "supports must be an array");
  const { at, pins } = checkQuery(query), { pin, steps } = checkOptions(options, pins);
  const seen = new Map<string, string>(), folded: AsOfSupport[] = [];
  for (const raw of supports) {
    const s = checkSupport(raw), key = JSON.stringify([s.authority, s.system_cursor, s.assertion_id]), held = seen.get(key), content = contentOf(s);
    if (held !== undefined) { if (held !== content) refuse("duplicate-key", `${s.assertion_id} is recorded twice at one journal position with a different record`); continue; }
    seen.set(key, content);
    const cur = pins.get(s.authority);
    if (cur !== undefined && BigInt(s.system_cursor) <= cur) folded.push(s);
  }
  const { active, withdrawn, applied } = foldSteps(folded, pin, steps), surviving = folded.filter((s) => active.has(s.assertion_id));
  const eligible = surviving.filter((s) => s.validity_kind === "interval_ms" && isVisibleInterval(s, pins.get(s.authority)!, at));
  const revisionOnly = surviving.filter((s) => s.validity_kind === "source_revision");
  eligible.sort(byFold); revisionOnly.sort(byFold);
  return { eligible, revision_only: revisionOnly, eligible_assertion_ids: [...new Set(eligible.map((s) => s.assertion_id))].sort(),
    withdrawn_assertion_ids: withdrawn, applied_replacement_assertion_ids: applied };
}
