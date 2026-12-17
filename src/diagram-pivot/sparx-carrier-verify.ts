// engram.sparx-verify/0.1 — the D3 join and the D5 verdict vocabulary over an admitted projection (lot L6).
// The embedded carrier is the reference, the projection's records after D4 the observed side. Tags are an
// index, never evidence: every key and hash is recomputed from the rebuilt record, and any leg disagreeing
// reads `hash-mismatch`. Format-agnostic — the XMI and OEF readers hand their elements, relations, metadata
// and carrier tags in; nothing is parsed here. Design: NOTE-sparx-carrier.md r3 §D3/§D5, D7 lot L6.
import { invalid, isRecord } from "./check-internal.js";
import { mismatch } from "./carrier-types.js";
import { compareCodePoints, sortDiagnostics } from "./order.js";
import type { CodecDiagnostic } from "./port.js";
import { DIGEST_PATTERN, OCCURRENCE_KEY_PATTERN } from "./keys.js";
import type { PivotElement, PivotRelation } from "./contract-fields.js";
import type { PivotMetadataEntry } from "./metadata-fields.js";
import { SPARX_NOT_COVERED } from "./sparx-carrier.js";
import type { SparxCarrierEnvelope, SparxRecordKind } from "./sparx-carrier.js";
import { verifySparxCarrier } from "./sparx-carrier-read.js";
import { normaliseCarrierTags, normaliseSparxSubject } from "./sparx-carrier-normalise.js";
import { sparxRowHash } from "./sparx-carrier-tags.js";
import type { SparxCarrierTags } from "./sparx-carrier-tags.js";
import type { CarrierSemanticSubgraph } from "./carrier-projection.js";

export const SPARX_VERIFY_STATUSES = Object.freeze(["present", "missing", "extra", "hash-mismatch"] as const);
export type SparxVerifyStatus = (typeof SPARX_VERIFY_STATUSES)[number];
/** D5: integrity first — `ok` alone carries row verdicts; the other three are exit-2 reports with no rows.
 * `refused` is an unreadable observed side (not a projection) or a join that throws, never a carrier fault. */
export type SparxVerifyIntegrity = "ok" | "carrier-missing" | "carrier-unverified" | "refused";
export interface SparxVerifyInput {
  /** The projection's embedded carrier: absent is `carrier-missing`, unsealed is `carrier-unverified` (D5). */
  readonly carrier?: unknown;
  readonly elements: readonly PivotElement[];
  readonly relations: readonly PivotRelation[];
  readonly metadata?: readonly PivotMetadataEntry[];
  /** D3: the carrier tags observed per record, keyed by the record's positional pivot key. */
  readonly tags?: ReadonlyMap<string, SparxCarrierTags>;
  /** D4.6, XMI only: the stereotype the writer forces, dropped on both sides when the facet carries it. */
  readonly forcedStereotypeFor?: (kind: SparxRecordKind, record: PivotElement | PivotRelation) => string | undefined;
}
export interface SparxVerifyLine { readonly status: SparxVerifyStatus; readonly kind: SparxRecordKind; readonly engram_id: string; readonly name: string }
export interface SparxVerifyCounts { readonly present: number; readonly missing: number; readonly extra: number; readonly "hash-mismatch": number }
export interface SparxVerifyReport {
  readonly status: SparxVerifyIntegrity;
  readonly lines: readonly SparxVerifyLine[];
  readonly counts: SparxVerifyCounts;
  readonly envelopeDigest: string;
  readonly notCovered: readonly string[];
  readonly diagnostics: readonly CodecDiagnostic[];
  readonly exitCode: 0 | 1 | 2;
  readonly text: string;
}
interface Observed { readonly kind: SparxRecordKind; readonly record: PivotElement | PivotRelation; readonly key: string; readonly name: string; readonly ids: readonly string[]; readonly hashes: readonly string[] }
interface World { readonly input: SparxVerifyInput; readonly ids: ReadonlyMap<string, string>; readonly rows: ReadonlyMap<string, { readonly kind: SparxRecordKind; readonly engram_hash: string }>; readonly kinds: ReadonlyMap<string, SparxRecordKind>; readonly names: ReadonlyMap<string, string> }
interface Blocks { readonly keyed: SparxVerifyLine[]; readonly positional: SparxVerifyLine[]; readonly consumed: Set<string> }

const encSeg = (key: string): string => key.replaceAll("%", "%25").replaceAll("/", "%2F");
const label = (kind: SparxRecordKind): string => (kind === "element" ? "entity" : "relation");
const entryOf = (metadata: readonly PivotMetadataEntry[] | undefined, kind: SparxRecordKind, key: string): PivotMetadataEntry | undefined =>
  (metadata ?? []).find((entry) => entry.subject === `${label(kind)}/${encSeg(key)}`);
const byKey = (left: { readonly engram_id: string }, right: { readonly engram_id: string }): number => compareCodePoints(left.engram_id, right.engram_id);

/** D4.1/D4.4: the tags as observed, then the distinct trimmed values — two of them are a conflict, not a repair. */
function tagsOf(tags: SparxCarrierTags | undefined): { readonly ids: readonly string[]; readonly hashes: readonly string[] } {
  const seen = normaliseCarrierTags(tags ?? { ids: [], hashes: [] });
  return {
    ids: [...new Set(seen.ids.map((tag) => tag.value))],
    hashes: [...new Set(seen.hashes.map((tag) => tag.value))],
  };
}

/** D2: the join tables re-derived from the sealed envelope, never from a tag. */
function worldOf(carrier: SparxCarrierEnvelope, input: SparxVerifyInput): World {
  const semantic = JSON.parse(carrier.carrier.semantic) as CarrierSemanticSubgraph;
  return {
    input,
    ids: new Map(carrier.carrier.tuples.map((tuple) => [tuple.key, tuple.recordRef] as const)),
    rows: new Map(carrier.rows.map((row) => [row.engram_id, row] as const)),
    kinds: new Map([...semantic.entities.map((entity) => [entity.id, "element"] as const), ...semantic.relations.map((relation) => [relation.id, "connector"] as const)]),
    names: new Map([...semantic.entities.map((entity) => [entity.id, entity.name] as const), ...semantic.relations.map((relation) => [relation.id, relation.name ?? ""] as const)]),
  };
}

/** D3: the observed record rebuilt — its positional key replaced by the tuple's recordRef, each end re-joined. */
function rebuild(world: World, kind: SparxRecordKind, record: PivotElement | PivotRelation, recordRef: string): PivotElement | PivotRelation | undefined {
  if (kind === "element") return { ...(record as PivotElement), entity: recordRef };
  const relation = record as PivotRelation;
  const ends = relation.ends.map((end) => {
    const ids = tagsOf(world.input.tags?.get(end.entity)).ids;
    const target = ids.length === 1 && OCCURRENCE_KEY_PATTERN.test(ids[0]!) ? world.ids.get(ids[0]!) : undefined;
    return target === undefined ? undefined : { ...end, entity: target };
  });
  return ends.some((end) => end === undefined) ? undefined
    : { ...relation, relation: recordRef, ends: ends as unknown as PivotRelation["ends"] };
}

/** D3/D5: one line per observed record — every B4 case, and the one joined verdict. */
function place(world: World, observed: Observed, out: Blocks, duplicated: ReadonlySet<string>): void {
  const line = (status: SparxVerifyStatus, engram_id: string): SparxVerifyLine => ({ status, kind: observed.kind, engram_id, name: observed.name });
  if (observed.ids.length === 0 && observed.hashes.length === 0) { out.positional.push(line("extra", observed.key)); return; }
  if (observed.ids.length !== 1 || observed.hashes.length !== 1) { out.positional.push(line("hash-mismatch", observed.key)); return; }
  const [id] = observed.ids as [string], [hash] = observed.hashes as [string];
  if (!OCCURRENCE_KEY_PATTERN.test(id)) { out.positional.push(line("hash-mismatch", observed.key)); return; }
  const recordRef = world.ids.get(id);
  if (recordRef === undefined) { out.keyed.push(line("hash-mismatch", id)); return; }
  out.consumed.add(id);
  const rebuilt = rebuild(world, observed.kind, observed.record, recordRef);
  if (duplicated.has(id) || world.kinds.get(recordRef) !== observed.kind || rebuilt === undefined) { out.keyed.push(line("hash-mismatch", id)); return; }
  const entry = entryOf(world.input.metadata, observed.kind, observed.key), forced = world.input.forcedStereotypeFor?.(observed.kind, rebuilt);
  const norm = normaliseSparxSubject(
    { kind: observed.kind, engram_id: id, record: rebuilt, ...(entry === undefined ? {} : { entry }) },
    forced === undefined ? undefined : { forcedStereotype: forced },
  );
  const recomputed = sparxRowHash({ kind: observed.kind, engram_id: id, record: norm.record, ...(norm.entry === undefined ? {} : { entry: norm.entry }) });
  const row = world.rows.get(id);
  const agrees = row !== undefined && DIGEST_PATTERN.test(hash) && recomputed === hash && hash === row.engram_hash;
  out.keyed.push(line(agrees ? "present" : "hash-mismatch", id));
}

function reportOf(lines: readonly SparxVerifyLine[], envelope: SparxCarrierEnvelope): SparxVerifyReport {
  const count = (status: SparxVerifyStatus): number => lines.filter((line) => line.status === status).length;
  const counts: SparxVerifyCounts = { present: count("present"), missing: count("missing"), extra: count("extra"), "hash-mismatch": count("hash-mismatch") };
  const text = [
    ...lines.map((line) => `${line.status} ${line.kind} ${line.engram_id} ${line.name}`),
    `present=${counts.present} missing=${counts.missing} extra=${counts.extra} hash-mismatch=${counts["hash-mismatch"]}`,
    `carrier ${envelope.envelopeDigest}`,
    `notCovered ${envelope.notCovered.join(", ")}`,
  ].join("\n");
  return { status: "ok", lines, counts, envelopeDigest: envelope.envelopeDigest, notCovered: envelope.notCovered, diagnostics: [], exitCode: lines.every((line) => line.status === "present") ? 0 : 1, text };
}

export { integrity as sparxIntegrityReport };
function integrity(status: Exclude<SparxVerifyIntegrity, "ok">, diagnostics: readonly CodecDiagnostic[], notCovered: readonly string[] = SPARX_NOT_COVERED): SparxVerifyReport {
  const sorted = sortDiagnostics(diagnostics);
  const text = [status, ...sorted.map((one) => `${one.code} ${one.path ?? "-"} ${one.message}`), `notCovered ${notCovered.join(", ")}`].join("\n");
  return { status, lines: [], counts: { present: 0, missing: 0, extra: 0, "hash-mismatch": 0 }, envelopeDigest: "", notCovered, diagnostics: sorted, exitCode: 2, text };
}

/** D5: integrity first, then one line per union member — keyed lines by engram_id, the positional block after. */
function verify(world: World, envelope: SparxCarrierEnvelope): SparxVerifyReport {
  const observed: Observed[] = [
    ...world.input.elements.map((record) => ({ kind: "element" as const, record, key: record.entity, name: record.name })),
    ...world.input.relations.map((record) => ({ kind: "connector" as const, record, key: record.relation, name: record.name ?? "" })),
  ].map((one) => ({ ...one, ...tagsOf(world.input.tags?.get(one.key)) }));
  const claimants = new Map<string, number>();
  for (const one of observed) if (one.ids.length === 1) claimants.set(one.ids[0]!, (claimants.get(one.ids[0]!) ?? 0) + 1);
  const duplicated = new Set([...claimants].filter(([, count]) => count > 1).map(([id]) => id));
  const out: Blocks = { keyed: [], positional: [], consumed: new Set() };
  for (const one of observed) place(world, one, out, duplicated);
  for (const row of envelope.rows) {
    if (out.consumed.has(row.engram_id)) continue;
    out.keyed.push({ status: "missing", kind: row.kind, engram_id: row.engram_id, name: world.names.get(world.ids.get(row.engram_id) ?? "") ?? "" });
  }
  return reportOf([...out.keyed.sort(byKey), ...out.positional.sort(byKey)], envelope);
}

/** D5: `<status> <kind> <engram_id> <name>` lines, the counts, the carrier digest and notCovered in every report. */
export function verifySparxProjection(input: SparxVerifyInput): SparxVerifyReport {
  try {
    if (!isRecord(input) || !Array.isArray(input.elements) || !Array.isArray(input.relations)) {
      return integrity("refused", [invalid("projection", "expected the projection's elements and relations")]);
    }
    if (input.carrier === undefined) return integrity("carrier-missing", []);
    const verified = verifySparxCarrier(input.carrier);
    if (verified.status !== "ok") {
      return integrity("carrier-unverified", verified.status === "unverified" ? verified.diagnostics : [mismatch("carrier", "the carrier is not a recognised envelope")]);
    }
    return verify(worldOf(verified.envelope, input), verified.envelope);
  } catch {
    return integrity("refused", [invalid("projection", "the projection could not be verified")]);
  }
}
