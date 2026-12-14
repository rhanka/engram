// As-of selection (plan/11 C02; GC:153, GC:387): fold each authority's journal through its
// inclusive system cursor, then test valid time per individual support (closed interval_ms
// ends, nullable open end). Slot replacement and withdrawal stay with C01 projectEdits.
import { tryCanonicalBytes } from "../ontology-guardian/canonical.js";
export class AsOfError extends Error {
  constructor(readonly code: string, detail: string) { super(`${detail} [${code}]`); this.name = "AsOfError"; }
}
const refuse = (code: string, detail: string): never => { throw new AsOfError(`corpus-asof-${code}`, detail); };
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const exactKeys = (v: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k));
const MAX_U64 = 18446744073709551615n;
const MIN_I64 = -(2n ** 63n), MAX_I64 = 2n ** 63n - 1n;
const isU64 = (v: unknown): v is string =>
  typeof v === "string" && /^(0|[1-9][0-9]*)$/.test(v) && BigInt(v) <= MAX_U64;
const isI64 = (v: unknown): v is string =>
  typeof v === "string" && /^(0|-?[1-9][0-9]*)$/.test(v) && BigInt(v) >= MIN_I64 && BigInt(v) <= MAX_I64;
export interface AuthorityCursor { readonly authority: string; readonly cursor: string }
export interface AsOfSupport {
  readonly assertion_id: string; readonly authority: string; readonly system_cursor: string;
  readonly validity_kind: "interval_ms" | "source_revision";
  readonly source_version: string | null; readonly valid_from_ms: string | null;
  readonly valid_to_ms: string | null; [member: string]: unknown;
}
export interface AsOfQuery {
  readonly valid_as_of_ms: string; readonly system_cursors: readonly AuthorityCursor[];
}
export interface AsOfSelection {
  readonly eligible: AsOfSupport[]; readonly eligible_assertion_ids: string[];
  readonly revision_only: AsOfSupport[];
}
function checkSupport(raw: unknown): AsOfSupport {
  if (!record(raw)) refuse("bad-support", "a support must be an object");
  const s = raw as Record<string, unknown>;
  if (!text(s["assertion_id"]) || !text(s["authority"])) refuse("bad-support", "a support needs an assertion ID and an authority");
  if (!isU64(s["system_cursor"])) refuse("bad-support", `${s["assertion_id"]} has no canonical system cursor`);
  if (s["validity_kind"] === "source_revision") {
    if (!text(s["source_version"]) || s["valid_from_ms"] !== null || s["valid_to_ms"] !== null)
      refuse("bad-validity", `${s["assertion_id"]} is revision-bound without its source version or with interval endpoints`);
  } else if (s["validity_kind"] === "interval_ms") {
    const from = s["valid_from_ms"], to = s["valid_to_ms"];
    if (s["source_version"] !== null || !isI64(from) || !(to === null || isI64(to)) ||
      (to !== null && BigInt(from as string) > BigInt(to as string)))
      refuse("bad-validity", `${s["assertion_id"]} has no closed signed interval`);
  } else refuse("bad-validity", `${s["assertion_id"]} names an unknown validity kind`);
  return raw as AsOfSupport;
}
function checkQuery(raw: unknown): { at: bigint; pins: Map<string, bigint> } {
  if (!record(raw)) refuse("bad-query", "an as-of query needs a canonical valid time and per-authority cursors");
  const q = raw as Record<string, unknown>;
  if (!isI64(q["valid_as_of_ms"]) || !Array.isArray(q["system_cursors"]))
    refuse("bad-query", "an as-of query needs a canonical valid time and per-authority cursors");
  const pins = new Map<string, bigint>();
  for (const entry of q["system_cursors"] as unknown[]) {
    if (!record(entry)) refuse("bad-query", "each pinned cursor is exactly {authority, cursor} in canonical form");
    const e = entry as Record<string, unknown>;
    if (!exactKeys(e, ["authority", "cursor"]) || !text(e["authority"]) || !isU64(e["cursor"]))
      refuse("bad-query", "each pinned cursor is exactly {authority, cursor} in canonical form");
    const authority = e["authority"] as string;
    if (pins.has(authority)) refuse("duplicate-authority", `authority ${authority} is pinned twice`);
    pins.set(authority, BigInt(e["cursor"] as string));
  }
  return { at: BigInt(q["valid_as_of_ms"] as string), pins };
}
const contentOf = (s: AsOfSupport): string =>
  tryCanonicalBytes(s) ?? refuse("bad-support", `${s.assertion_id} is not canonical JSON`);
const byFold = (a: AsOfSupport, b: AsOfSupport): number => {
  if (a.authority !== b.authority) return a.authority < b.authority ? -1 : 1;
  const ca = BigInt(a.system_cursor), cb = BigInt(b.system_cursor);
  if (ca !== cb) return ca < cb ? -1 : 1;
  return a.assertion_id === b.assertion_id ? 0 : a.assertion_id < b.assertion_id ? -1 : 1;
};
/** Supports folded through their inclusive per-authority pins, then filtered by closed valid time. A source_revision support has unknown world time: it folds, but no valid-time query selects it. One journal position holds one record: an identical replay collapses, a different record there refuses. */
export function selectAsOf(supports: readonly AsOfSupport[], query: AsOfQuery): AsOfSelection {
  const { at, pins } = checkQuery(query), seen = new Map<string, string>(), folded: AsOfSupport[] = [];
  for (const raw of supports) {
    const s = checkSupport(raw), key = JSON.stringify([s.authority, s.system_cursor, s.assertion_id]), held = seen.get(key);
    if (held !== undefined) {
      if (held !== contentOf(s)) refuse("duplicate-key", `${s.assertion_id} is recorded twice at one journal position with a different record`);
      continue;
    }
    seen.set(key, contentOf(s));
    const pin = pins.get(s.authority);
    if (pin === undefined || BigInt(s.system_cursor) > pin) continue;
    folded.push(s);
  }
  const eligible = folded.filter((s) => s.validity_kind === "interval_ms" &&
    BigInt(s.valid_from_ms as string) <= at && (s.valid_to_ms === null || at <= BigInt(s.valid_to_ms)));
  const revisionOnly = folded.filter((s) => s.validity_kind === "source_revision");
  eligible.sort(byFold); revisionOnly.sort(byFold);
  return {
    eligible, revision_only: revisionOnly,
    eligible_assertion_ids: [...new Set(eligible.map((s) => s.assertion_id))].sort(),
  };
}
