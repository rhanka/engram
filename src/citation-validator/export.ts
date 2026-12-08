// Lot E7a: per-half verdicts, JSON-LD & summary exporter (§4.3 Artifact 1/5, §5.1, §6.3 row E7a).
import { exportStreamJsonLd } from "../annotation-trust/export.js"; import { reduceEntries, reportEvaluation } from "../annotation-trust/reduce.js";
import { isRecord } from "../model-schemas.js"; import { digestOfPreimage } from "../ontology-guardian/canonical.js";
import { assertSealedAccess, replayLedger, type ReplayedSlotStream, type SealedAccessOptions } from "./replay.js";
import { parseJudgeVerdicts } from "./schemas.js"; import { projectEffective } from "./effective.js";
import type { CitationValidatorBundleManifest } from "./types.js";
export type ExportFormat = "verdicts" | "jsonld" | "summary"; export type ExportOptions = SealedAccessOptions & Readonly<{ originatingBundles?: readonly unknown[]; expectedBundleDigest?: string; judgeVerdicts?: unknown }>;
export type ExportResult = Readonly<{ data: unknown; untouchedSlots: number; untouchedPackets: number }>;
const fail = (msg: string): never => {
  throw Object.assign(new Error(`citation-validator: ${msg}`), { name: "SchemaFailure", exitCode: 2 as const });
};
const scopeOf = (half: ExportOptions["half"], fallback: string): string =>
  half === "eval" || half === "sealed" ? half : fallback === "split" ? "all" : fallback;
const hints = (docs: readonly unknown[], map: unknown): { hasSealed: boolean; partitionScopes: string[] } => { let hasSealed = false; const partitionScopes: string[] = [];
  for (const d of docs) { if (!isRecord(d)) continue; if (typeof d.partitionScope === "string") partitionScopes.push(d.partitionScope);
    if (Array.isArray(d.entities)) for (const e of d.entities) if (isRecord(e) && (e.partition === "sealed" || (isRecord(map) && typeof e.entityId === "string" && (map as Record<string, unknown>)[e.entityId] === "sealed"))) hasSealed = true;
    if (Array.isArray(d.streams)) for (const s of d.streams) if (isRecord(s) && (s.partition === "sealed" || (isRecord(s.stream) && isRecord(map) && typeof (s.stream as Record<string, unknown>).subjectRef === "string" && (map as Record<string, unknown>)[(s.stream as Record<string, unknown>).subjectRef as string] === "sealed"))) hasSealed = true;
    if (Array.isArray(d.events)) for (const v of d.events) if (isRecord(v) && isRecord(v.stream) && isRecord(map) && typeof (v.stream as Record<string, unknown>).subjectRef === "string" && (map as Record<string, unknown>)[(v.stream as Record<string, unknown>).subjectRef as string] === "sealed") hasSealed = true; } return { hasSealed, partitionScopes }; };
const byKey = (a: ReplayedSlotStream, b: ReplayedSlotStream): number => (a.stream.subjectRef < b.stream.subjectRef ? -1 : a.stream.subjectRef > b.stream.subjectRef ? 1 : a.stream.slot < b.stream.slot ? -1 : a.stream.slot > b.stream.slot ? 1 : 0);
const partOf=(s:ReplayedSlotStream,m:unknown)=>s.entity.partition??(isRecord(m)?(m as any)[s.entity.entityId]:undefined);
/** Deterministically replays & seals events[] (validating sealed streams[] base-prefix vs appended) then projects verdicts/jsonld/summary per half. */
export function exportLedger(rawBundle: unknown, rawLedger: unknown, format: ExportFormat, opts: ExportOptions = {}): ExportResult { const docs = [rawBundle, rawLedger, ...(opts.originatingBundles ?? [])];
  if (format !== "verdicts" && format !== "jsonld" && format !== "summary") fail("unknown export format");
  if (opts.judgeVerdicts !== undefined && format !== "verdicts") fail("judge verdicts require the verdicts format");
  const hh = hints(docs, opts.halfMap), scopes = [...(opts.partitionScopes ?? []), ...hh.partitionScopes];
  assertSealedAccess({ ...opts, hasSealed: opts.hasSealed === true || hh.hasSealed || scopes.some((p) => p === "sealed" || p === "all"), partitionScopes: scopes });
  const r = replayLedger(rawLedger, { bundle: rawBundle, originatingBundles: opts.originatingBundles, expectedBundleDigest: opts.expectedBundleDigest });
  const sorted = [...r.streams].sort(byKey), filtered = opts.half === "eval" || opts.half === "sealed" ? sorted.filter((s) => { const p = partOf(s, opts.halfMap); if (p !== "eval" && p !== "sealed") fail("unresolved half partition"); return p === opts.half; }) : sorted;
// Untouched = no entry appended beyond the committed base prefix, in either wire encoding.
  const fresh = (s: ReplayedSlotStream): boolean => s.entries.length > s.baseEntryCount;
  const untouchedSlots = filtered.filter((s) => !fresh(s)).length, byE = new Map<string, boolean>();
  for (const s of filtered) byE.set(s.entity.entityId, (byE.get(s.entity.entityId) ?? true) && !fresh(s));
  const untouchedPackets = [...byE.values()].filter(Boolean).length, decided = filtered.filter((s) => s.state.humanHead !== null && !s.state.stale);
  if (format === "jsonld") return { data: filtered.map((s) => exportStreamJsonLd(s.entries)), untouchedSlots, untouchedPackets };
  if (format === "summary") { const pairs = filtered.flatMap((s) => reduceEntries(s.entries, { stream: s.stream, subjectVersion: s.subjectVersion, vocabulary: null, fieldSchema: (r.bundle as CitationValidatorBundleManifest).ontology.fieldSchemaPin, field: s.slot.fieldPath }).pairs);
    const act: Record<string, number> = {}, rej: Record<string, number> = {}; for (const s of decided) { const h = s.state.humanHead!; act[h.action] = (act[h.action] ?? 0) + 1; if (h.rejectReason !== undefined) rej[h.rejectReason] = (rej[h.rejectReason] ?? 0) + 1; }
    const evaluation = reportEvaluation(pairs).map((g) => ({ model: g.model, modelVersion: g.modelVersion, promptDigest: g.promptDigest, channel: g.channel, blind: g.blind, agreements: g.agreements, rate: g.rate, knownErrors: g.knownErrors, anchored: g.anchored, unscored: g.unscored, ceiling: g.ceiling, confusionCount: g.confusions.reduce((n, e) => n + e.count, 0) }));
    return { data: { bundleDigest: r.bundle.bundleDigest, partitionScope: scopeOf(opts.half, r.ledger.partitionScope), totalSlots: filtered.length, decidedSlots: decided.length, untouchedSlots, untouchedPackets, totalPackets: byE.size, actionTallies: act, rejectReasonTallies: rej, evaluation }, untouchedSlots, untouchedPackets }; }
  const streams = filtered.map((s) => ({ stream: s.stream, subjectVersion: s.subjectVersion, ...(partOf(s,opts.halfMap)!==undefined&&{partition:partOf(s,opts.halfMap)}), entries: s.entries as unknown as Record<string, unknown>[] }));
  const judged = opts.judgeVerdicts === undefined ? undefined : projectEffective(filtered.map((s) => ({ ...s, partition: partOf(s, opts.halfMap) as string | undefined })), r.bundle, ((v: unknown) => { try { return parseJudgeVerdicts(v); } catch (e) { if (e instanceof Error && e.name === "SchemaFailure") throw Object.assign(e, { exitCode: 2 as const }); throw e; } })(opts.judgeVerdicts));
  return { data: { schema: "engram.citation-validator.verdicts/v1", bundleDigest: r.bundle.bundleDigest, authorRef: r.ledger.authorRef, partitionScope: scopeOf(opts.half, r.ledger.partitionScope), profile: { id: r.bundle.profile.id, version: r.bundle.profile.version }, ontology: { profileId: r.bundle.ontology.profileId, profileVersion: r.bundle.ontology.profileVersion, templateDigestSha256: r.bundle.ontology.templateRef.templateDigestSha256 }, streams, verdictsDigest: digestOfPreimage(streams), ...(judged === undefined ? {} : { effective: judged.effective, judgeEvidenceDigest: judged.judgeEvidenceDigest }) }, untouchedSlots, untouchedPackets }; }
