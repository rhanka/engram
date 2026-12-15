import { canonicalizeJcs } from "../../engram-memory/dist/canonical-json.js";
import type { MappingRow } from "./mapping-types.js";
import { digestOf } from "./oracle.js";
import { recordDigest, type DeclarationRecord } from "./record.js";
import { parseSigned, refuse, type Refusal } from "./signed.js";

export interface CarriedLike { path: string; review: string; annexDigest: string }
export interface MessageLike { xml: string; receipt: string }
const listDigest = (v: unknown): string => digestOf(canonicalizeJcs(v));
export function identityFault(claim: { standard: string; release: string; scope: string }, rows: readonly MappingRow[], oracleFamily: string): Refusal | null {
  if (claim.scope !== oracleFamily) return refuse("refstd-compat-identity-mismatch", `claim scope ${claim.scope} is not the trusted oracle family ${oracleFamily}`);
  for (const r of rows) { if (r.reference_standard !== claim.standard || r.reference_version !== claim.release) return refuse("refstd-compat-identity-mismatch", `bridge row ${r.id} names ${r.reference_standard}@${r.reference_version}, claim pins ${claim.standard}@${claim.release}`); }
  return null;
}
export function carriedAnnexFault(carried: readonly CarriedLike[], entry: CarriedLike): Refusal | null {
  const peers = carried.filter((x) => x.review === entry.review);
  const parsed = parseSigned(entry.review);
  if (!parsed.ok) return refuse("refstd-compat-carried-unreviewed", `carried record ${entry.path} review cannot be read`);
  const result = parsed.value["result"] as { verdict?: unknown; counts?: Record<string, unknown> } | undefined;
  const annex = digestOf(peers.map((x) => x.path).sort().join("\n"));
  if (result?.verdict !== "pass" || result?.counts?.["carried"] !== peers.length || parsed.value["annex_digest"] !== annex) return refuse("refstd-compat-carried-unreviewed", `carried record ${entry.path} review does not cover its carried annex`);
  return null;
}
export function evidenceBindFault(pins: Readonly<Record<string, string>>, ev: { records: readonly DeclarationRecord[]; bridgeRows: readonly MappingRow[]; corpus: readonly MessageLike[]; mutations: readonly MessageLike[] }): Refusal | null {
  if (ev.corpus.length === 0 || ev.mutations.length === 0) return refuse("refstd-compat-stale", "corpus and mutations must both be non-empty pinned evidence");
  const rec = recordDigest(ev.records);
  if (!rec.ok) return refuse(rec.code, rec.message);
  const bound: [string, string][] = [["schema-closure", rec.value], ["bridge", listDigest(ev.bridgeRows)], ["corpus", listDigest(ev.corpus)], ["mutations", listDigest(ev.mutations)]];
  for (const [role, digest] of bound) { if (digest !== pins[role]) return refuse("refstd-compat-stale", `role ${role} evidence digest does not match its claim pin`); }
  return null;
}
