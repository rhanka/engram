import { canonicalizeJcs } from "../../engram-memory/dist/canonical-json.js";
import type { MappingRow } from "./mapping-types.js";
import { digestOf } from "./oracle.js";
import { recordDigest, type DeclarationRecord } from "./record.js";
import { parseSigned, refuse, type Refusal } from "./signed.js";

export interface CarriedLike { path: string; review: string; annexDigest: string }
export interface MessageLike { xml: string; receipt: string }
export interface BindEvidence { records: readonly DeclarationRecord[]; bridgeRows: readonly MappingRow[]; corpus: readonly MessageLike[]; mutations: readonly MessageLike[]; standard: string; release: string; criteria: number; bound: number }
const listDigest = (v: unknown): string => digestOf(canonicalizeJcs(v));
const bridgeDigest = (standard: unknown, release: unknown, rows: unknown): string => digestOf(canonicalizeJcs({ standard, release, rows }));
const corpusDigest = (bound: unknown, criteria: unknown, corpus: unknown): string => digestOf(canonicalizeJcs({ bound, criteria, corpus }));
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
export function identityFault(claim: { standard: string; release: string; scope: string }, rows: readonly MappingRow[], oracleFamily: string, pins?: Readonly<Record<string, string>>): Refusal | null {
  try {
    if (!isObj(claim) || !Array.isArray(rows) || typeof oracleFamily !== "string") return refuse("refstd-compat-identity-mismatch", "claim or bridge rows cannot be read");
    if (claim.scope !== oracleFamily) return refuse("refstd-compat-identity-mismatch", `claim scope ${claim.scope} is not the trusted oracle family ${oracleFamily}`);
    for (const r of rows) { if (r.reference_standard !== claim.standard || r.reference_version !== claim.release) return refuse("refstd-compat-identity-mismatch", `bridge row ${r.id} names ${r.reference_standard}@${r.reference_version}, claim pins ${claim.standard}@${claim.release}`); }
    if (rows.length === 0 && (!isObj(pins) || pins["bridge"] !== bridgeDigest(claim.standard, claim.release, rows))) return refuse("refstd-compat-identity-mismatch", "empty bridge carries no authenticated standard and release");
    return null;
  } catch { return refuse("refstd-compat-identity-mismatch", "claim or bridge rows cannot be read"); }
}
export function carriedAnnexFault(carried: readonly CarriedLike[], entry: CarriedLike): Refusal | null {
  try {
    if (!Array.isArray(carried) || !isObj(entry)) return refuse("refstd-compat-carried-unreviewed", "carried record cannot be read");
    const peers = carried.filter((x) => isObj(x) && x["review"] === entry.review);
    const parsed = parseSigned(entry.review);
    if (!parsed.ok) return refuse("refstd-compat-carried-unreviewed", `carried record ${entry.path} review cannot be read`);
    const result = parsed.value["result"] as { verdict?: unknown; counts?: Record<string, unknown> } | undefined;
    const annex = digestOf(peers.map((x) => x.path).sort().join("\n"));
    if (result?.verdict !== "pass" || result?.counts?.["carried"] !== peers.length || parsed.value["annex_digest"] !== annex) return refuse("refstd-compat-carried-unreviewed", `carried record ${entry.path} review does not cover its carried annex`);
    return null;
  } catch { return refuse("refstd-compat-carried-unreviewed", "carried record cannot be read"); }
}
export function evidenceBindFault(pins: Readonly<Record<string, string>>, ev: BindEvidence): Refusal | null {
  try {
    if (!isObj(pins) || !isObj(ev) || !Array.isArray(ev.records) || !Array.isArray(ev.bridgeRows) || !Array.isArray(ev.corpus) || !Array.isArray(ev.mutations)) return refuse("refstd-compat-stale", "pinned evidence cannot be read");
    if (typeof ev.standard !== "string" || typeof ev.release !== "string" || !Number.isSafeInteger(ev.criteria) || !Number.isSafeInteger(ev.bound)) return refuse("refstd-compat-stale", "pinned evidence identity or limits cannot be read");
    if (ev.corpus.length === 0 || ev.mutations.length === 0) return refuse("refstd-compat-stale", "corpus and mutations must both be non-empty pinned evidence");
    const rec = recordDigest(ev.records);
    if (!rec.ok) return refuse(rec.code, rec.message);
    const bound: [string, string][] = [["schema-closure", rec.value], ["bridge", bridgeDigest(ev.standard, ev.release, ev.bridgeRows)], ["corpus", corpusDigest(ev.bound, ev.criteria, ev.corpus)], ["mutations", listDigest(ev.mutations)]];
    for (const [role, digest] of bound) { if (digest !== pins[role]) return refuse("refstd-compat-stale", `role ${role} evidence digest does not match its claim pin`); }
    return null;
  } catch { return refuse("refstd-compat-stale", "pinned evidence cannot be read"); }
}
