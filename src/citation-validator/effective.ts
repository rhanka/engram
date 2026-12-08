// Lot E7c: pure both-judges quorum projector over replayed streams (§4.3 Artifact 1, §6.3 row E7c). Zero runtime imports of export.ts/replay.ts.
import { isTrimmedStr } from "../model-schemas.js"; import { digestOfPreimage } from "../ontology-guardian/canonical.js"; import { isDigest } from "../ontology-guardian/types.js";
import type { ReplayedSlotStream } from "./replay.js"; import type { CitationRecord, EffectiveEntry, EntityFieldSlot, JudgeIdentity, JudgeVerdictRecord, JudgeVerdictsFile, Sha256Hex } from "./types.js";
const fail = (msg: string): never => { throw Object.assign(new Error(`citation-validator: ${msg}`), { name: "SchemaFailure", exitCode: 2 as const }); }, need: (cond: unknown, msg: string) => asserts cond = (cond, msg) => { if (!cond) fail(msg); };
/** Cache key over (citation, value, source snapshot, field, judge model + prompt); promptId/runRef/human history excluded. */
export function judgeKeyOf(slot: EntityFieldSlot, citation: CitationRecord, judge: JudgeIdentity): Sha256Hex { return digestOfPreimage({ kind: "citation-validator-judge/v1", citationId: citation.citationId, quote: citation.quote, sourceSha256: citation.sourceSha256 ?? citation.sourceId, value: slot.proposed?.value, fieldPath: slot.fieldPath, judge: { model: judge.model, modelVersion: judge.modelVersion, promptDigest: judge.promptDigest } }); }
/** Both-judges quorum projection; consulted-but-inconsistent records fail closed (exit 2, aggregates-only messages). */
export function projectEffective(streams: readonly ReplayedSlotStream[], bundle: { readonly entities?: readonly { readonly entityId: string; readonly slots: readonly EntityFieldSlot[] }[] }, judgeFile: JudgeVerdictsFile): { readonly effective: readonly EffectiveEntry[]; readonly judgeEvidenceDigest: Sha256Hex } {
  const defs = new Map<string, { id: string; slot: EntityFieldSlot }>();
  for (const e of bundle.entities ?? []) for (const s of e.slots) defs.set(JSON.stringify([e.entityId, s.slotKey]), { id: e.entityId, slot: s });
  const byKey = new Map<string, JudgeVerdictRecord>(); for (const r of judgeFile.records) byKey.set(r.judgeKey, r);
  const vetoed = new Set<string>();
  for (const s of streams) if (s.slot.groupRole === "presence" && s.state.humanHead?.kind === "veto" && !s.state.stale) vetoed.add(JSON.stringify([s.entity.entityId, s.slot.groupKey]));
  const consulted = new Map<string, JudgeVerdictRecord>(), out: EffectiveEntry[] = [];
  for (const s of streams) { const found = defs.get(JSON.stringify([s.stream.subjectRef, s.stream.slot]));
    need(found !== undefined, "effective projection needs a bundle slot for every stream");
    const slot = found.slot, p = slot.proposed, st = s.state;
    if (p === null || !isTrimmedStr(p.value)) continue;
    if (slot.readOnly === true || (slot.groupRole !== "presence" && slot.groupKey !== null && vetoed.has(JSON.stringify([s.entity.entityId, slot.groupKey])))) continue;
    if (st.stale || st.aiRevision !== p.aiRevision || st.subjectVersion !== s.entity.subjectVersion) continue;
    const h = st.humanHead;
    if (h === null ? s.entries.some((e) => e.actor.kind === "human" && (e.action.kind === "uncertain" || e.action.kind === "needs-elicitation") && e.action.judged === st.aiRevision && e.subjectVersion === s.entity.subjectVersion) : !(h.action === "confirm" && h.judgedRevision === st.aiRevision)) continue;
    const sealed = s.entries[p.aiRevision - 1];
    if (sealed === undefined || sealed.actor.kind !== "ai" || sealed.action.kind !== "assert" || sealed.action.value.kind !== "field" || sealed.action.value.value !== p.value || sealed.contentDigest !== p.valueRef.contentDigest || p.valueRef.revision !== p.aiRevision) continue;
    const acc: { readonly citationId: string; readonly judgeKeys: readonly [Sha256Hex, Sha256Hex] }[] = [];
    for (const c of slot.citations) { if (c.quote === null || c.quote.trim() === "" || !isDigest(c.sourceSha256 ?? c.sourceId)) continue;
      const hits: { k: Sha256Hex; r: JudgeVerdictRecord }[] = [];
      for (const j of judgeFile.judges) { const k = judgeKeyOf(slot, c, j), r = byKey.get(k); if (r === undefined) continue;
        need(r.citationId === c.citationId && r.value === p.value && r.sourceSha256 === (c.sourceSha256 ?? c.sourceId) && r.judge.model === j.model && r.judge.modelVersion === j.modelVersion && r.judge.promptDigest === j.promptDigest, "judge record inconsistent with its bundle citation");
        consulted.set(k, r); hits.push({ k, r }); }
      if (hits.length === 2 && hits.every((w) => w.r.acceptable)) acc.push({ citationId: c.citationId, judgeKeys: hits.map((w) => w.k).sort() as [Sha256Hex, Sha256Hex] }); }
    if (acc.length === 0) continue;
    acc.sort((a, b) => (a.citationId < b.citationId ? -1 : 1));
    out.push({ entityId: found.id, slotKey: slot.slotKey, ...(s.partition !== undefined && { partition: s.partition }), value: p.value, valueRef: { revision: p.aiRevision, contentDigest: sealed.contentDigest }, citations: acc }); }
  out.sort((a, b) => (a.entityId !== b.entityId ? (a.entityId < b.entityId ? -1 : 1) : a.slotKey < b.slotKey ? -1 : 1));
  return { effective: out, judgeEvidenceDigest: digestOfPreimage({ judges: judgeFile.judges, records: [...consulted.values()].sort((a, b) => (a.judgeKey < b.judgeKey ? -1 : 1)) }) }; }
