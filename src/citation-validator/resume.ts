// Lot E5b2: read-only cross-bundle --resume orchestrator across historical resume bundles and k+1 AI proposal update (§2.5, §4.2, §5.1, §6.3 row E5b2).
import { parseEntry } from "../annotation-trust/parse.js"; import type { Entry } from "../annotation-trust/types.js";
import { isRecord } from "../model-schemas.js"; import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { computeSlotVerdictState } from "./iterator.js"; import { assertSealedAccess, replayLedger, slotStreamKey, verifyBundleContext, type ReplayedLedger, type SealedAccessOptions } from "./replay.js";
import { bundleDigestOf } from "./schemas.js"; import type { BundleDigestPreimage, CitationValidatorBundleManifest, EntityFieldSlot, SerializedOntologyStreamWire, ValidationEntityItem } from "./types.js";

export type AiEntryBuildArgs = Readonly<{ bundle: CitationValidatorBundleManifest; entity: ValidationEntityItem; slot: EntityFieldSlot; expectedRevision: number; initialAiEntry?: Entry }>;
export type BuildAiEntry = (args: AiEntryBuildArgs) => Entry;
export type ResumeBundleOptions = SealedAccessOptions & Readonly<{ originatingBundles?: readonly unknown[]; buildAiEntry?: BuildAiEntry; judgeVerdicts?: unknown }>;
export type ResumedBundleResult = Readonly<{ bundle: CitationValidatorBundleManifest; replayed: ReplayedLedger; resumedSlots: number; appendedAiProposals: number }>;

const fail = (msg: string): never => { throw Object.assign(new Error(`citation-validator: ${msg}`), { name: "SchemaFailure", exitCode: 2 as const }); };
const need: (cond: boolean, msg: string) => asserts cond = (cond, msg) => { if (!cond) fail(msg); };
const domain = <T>(fn: () => T): T => { try { return fn(); } catch (e) { if (e instanceof Error && e.name === "SchemaFailure") throw Object.assign(e, { exitCode: 2 as const });
  if (e instanceof Error && Object.getPrototypeOf(e) === Error.prototype && /^(annotation-trust: |invalid-unicode:)/.test(e.message)) fail(e.message); throw e; } };
const sealedId = (map: unknown, id: unknown): boolean => isRecord(map) && typeof id === "string" && map[id] === "sealed";
const sealedHints = (docs: readonly unknown[], map: unknown): { hasSealed: boolean; partitionScopes: string[] } => {
  let hasSealed = false; const partitionScopes: string[] = [];
  for (const d of docs) { if (!isRecord(d)) continue; if (typeof d.partitionScope === "string") partitionScopes.push(d.partitionScope);
    if (Array.isArray(d.entities)) for (const e of d.entities) if (isRecord(e) && (e.partition === "sealed" || sealedId(map, e.entityId))) hasSealed = true;
    if (Array.isArray(d.streams)) for (const s of d.streams) if (isRecord(s) && (s.partition === "sealed" || (isRecord(s.stream) && sealedId(map, s.stream.subjectRef)))) hasSealed = true;
    if (Array.isArray(d.events)) for (const ev of d.events) if (isRecord(ev) && isRecord(ev.stream) && sealedId(map, ev.stream.subjectRef)) hasSealed = true; }
  return { hasSealed, partitionScopes }; };

/** Enforces sealed lock up front, replays ledger against verified originating bundles, attaches 1..k streams and appends k+1 AI proposals when needed. */
export function resumeBundle(rawBundle: unknown, rawLedger: unknown, opts: ResumeBundleOptions = {}): ResumedBundleResult { return domain(() => {
  const hints = sealedHints([rawBundle, rawLedger, ...(opts.originatingBundles ?? [])], opts.halfMap), partitionScopes = [...(opts.partitionScopes ?? []), ...hints.partitionScopes];
  const hasSealed = opts.hasSealed === true || hints.hasSealed || partitionScopes.some((p) => p === "sealed" || p === "all");
  assertSealedAccess({ ...opts, half: opts.half === "eval" && hasSealed ? undefined : opts.half, hasSealed, partitionScopes });
  const target = verifyBundleContext(rawBundle), bm = target.manifest, sameBundle = isRecord(rawLedger) && rawLedger.bundleDigest === bm.bundleDigest;
  const replayed = replayLedger(rawLedger, { ...(sameBundle && { bundle: rawBundle }), originatingBundles: opts.originatingBundles, verifyBaseHistory: true, ...(opts.judgeVerdicts !== undefined && { judgeVerdicts: opts.judgeVerdicts }) });
  need(replayed.bundle.ontology.scopeRef === bm.ontology.scopeRef, "ledger scopeRef mismatch");
  let resumedSlots = 0, appendedAiProposals = 0; const nextStreams: SerializedOntologyStreamWire[] = [];
  const targetStreamKeys = new Set((bm.streams ?? []).map((s) => slotStreamKey(s.stream.subjectRef, s.stream.slot)));
  const nextEntities = bm.entities!.map((entity) => ({ ...entity, slots: entity.slots.map((slot) => {
    const k = slotStreamKey(entity.entityId, slot.slotKey), hist = replayed.bySlot.get(k), targetBase = target.slots.get(k)!.baseEntries;
    const stream = { scopeRef: bm.ontology.scopeRef, subjectRef: entity.entityId, slot: slot.slotKey };
    const pushStream = (entries: readonly Entry[]) => nextStreams.push({ stream, subjectVersion: entity.subjectVersion, ...(entity.partition !== undefined && { partition: entity.partition }), entries: entries as unknown as Record<string, unknown>[] });
    if (hist === undefined || hist.entries.length === 0) { if (targetBase.length > 0 || targetStreamKeys.has(k)) pushStream(targetBase); return slot; }
    resumedSlots += 1; need(!(hist.entries.some((e) => e.actor.kind === "human" && "exposure" in e && e.exposure.proposal === "not-shown") && slot.proposed !== null), "cannot append AI proposal to blind-authored stream");
    let entries = hist.entries, proposed = slot.proposed;
    const aiAtTarget = entries.filter((e) => e.actor.kind === "ai" && e.action.kind === "assert" && e.subjectVersion === entity.subjectVersion).at(-1);
    need((targetBase.length <= entries.length && targetBase.every((b, i) => canonicalBytes(b) === canonicalBytes(entries[i]!))) || (targetBase.every((e) => e.actor.kind !== "human") && (aiAtTarget === undefined || (proposed !== null && aiAtTarget.action.kind === "assert" && aiAtTarget.action.value.kind === "field" && proposed.value === aiAtTarget.action.value.value))), "resumed history conflicts with target committed base");
    if (bm.mode === "review-proposed" && proposed !== null) {
      if (aiAtTarget === undefined) {
        need(opts.buildAiEntry !== undefined, "missing AI entry builder");
        const initialAiEntry = targetBase.filter((e) => e.actor.kind === "ai" && e.action.kind === "assert" && e.subjectVersion === entity.subjectVersion).at(-1);
        const nextAi = parseEntry(opts.buildAiEntry({ bundle: bm, entity, slot, expectedRevision: entries.length, ...(initialAiEntry !== undefined && { initialAiEntry }) }), { live: false });
        need(nextAi.actor.kind === "ai" && nextAi.action.kind === "assert" && nextAi.action.value.kind === "field" && nextAi.revision === entries.length + 1 && nextAi.expectedRevision === entries.length && nextAi.replacesHuman === null
          && canonicalBytes(nextAi.stream) === canonicalBytes(stream) && nextAi.subjectVersion === entity.subjectVersion && canonicalBytes(nextAi.action.value.schema) === canonicalBytes(bm.ontology.fieldSchemaPin)
          && nextAi.action.value.field === slot.fieldPath && nextAi.action.value.value === proposed.value && ((nextAi.action as { ambiguous?: boolean }).ambiguous === true) === proposed.ambiguous, "built AI entry does not match target slot");
        entries = [...entries, nextAi]; proposed = { ...proposed, aiRevision: nextAi.revision, valueRef: { revision: nextAi.revision, contentDigest: nextAi.contentDigest } }; appendedAiProposals += 1;
      } else {
        need(aiAtTarget.action.kind === "assert" && aiAtTarget.action.value.kind === "field", "invalid target AI entry");
        proposed = { ...proposed, aiRevision: aiAtTarget.revision, valueRef: { revision: aiAtTarget.revision, contentDigest: aiAtTarget.contentDigest }, value: aiAtTarget.action.value.value, ambiguous: (aiAtTarget.action as { ambiguous?: boolean }).ambiguous === true };
      }
    } else { need(!(bm.mode === "review-proposed" && proposed === null && aiAtTarget !== undefined), "unproposed target slot cannot attach same-subjectVersion AI entry"); proposed = null; }
    const currentState = computeSlotVerdictState(entries, slot, { stream, subjectVersion: entity.subjectVersion, fieldSchema: bm.ontology.fieldSchemaPin, mode: bm.mode });
    pushStream(entries); return { ...slot, proposed, currentState }; }) }));
  const bundle: CitationValidatorBundleManifest = { ...bm, entities: nextEntities, streams: nextStreams, bundleDigest: bundleDigestOf({ ...bm, entities: nextEntities } as BundleDigestPreimage) };
  verifyBundleContext(bundle); return { bundle, replayed, resumedSlots, appendedAiProposals }; }); }
