// Lot E5c1: test-only 3-phase conformance replay harness and scope-locked anti-relabelling coverage checker (§2.3, §2.5.3–2.5.4, §6.3 row E5c1).
import { isDeepStrictEqual } from "node:util";
import { parseEntry } from "../src/annotation-trust/parse.js"; import type { Entry } from "../src/annotation-trust/types.js";
import { computeSlotVerdictState, createValidationIterator, orderEntities, type QueueSort } from "../src/citation-validator/iterator.js";
import { parseVerdictEvent } from "../src/citation-validator/schemas.js"; import { sealEntry } from "../src/citation-validator/seal-entry.js";
import type { AnnotationOntologyContext, AnnotationVerdictEvent, EntityFieldSlot, SlotVerdictState, ValidationEntityItem, ValidationItemSummary, ValidationMode, ValidationQueueCursor, ValueRefWire } from "../src/citation-validator/types.js";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js"; import { isDigest } from "../src/ontology-guardian/types.js";

export type VectorScope = "shared" | "engram-only"; type Step = Readonly<{ seq: number; event: AnnotationVerdictEvent; expectedState: SlotVerdictState }>; type Context = Readonly<{ bundleDigest: string; ontology: AnnotationOntologyContext }>;
type Input = Readonly<{ mode: ValidationMode; entity: Readonly<{ entityId: string; subjectVersion: string; priorityTag?: string }>; slot: Readonly<{ slotKey: string; fieldPath: string; readOnly?: boolean; groupRole?: "presence" | "member" }>; proposed: EntityFieldSlot["proposed"]; entries: readonly Entry[] }>;
export type SlotStateVector = Readonly<{ id: string; scope: VectorScope; input: Input & Readonly<{ baseEntryCount: number; initialState: SlotVerdictState; events: readonly Step[] }>; expected: Readonly<{ state: SlotVerdictState; replacesHuman: number | null }> }>;
export type IntentVector = Readonly<{ id: string; scope: VectorScope; input: Input & Readonly<{ baseEntryCount?: number; initialState?: SlotVerdictState; priorEvents?: readonly Step[]; prevState: SlotVerdictState; seq: number; event: unknown }>; expected: Readonly<{ accepted: true; state: SlotVerdictState; replacesHuman: number | null } | { accepted: false }> }>;
export type IterationVector = Readonly<{ id: string; scope: VectorScope; sort: QueueSort; entities: readonly ValidationEntityItem[]; orderedEntities?: readonly ValidationEntityItem[]; pullIndices?: readonly number[];
  expected: Readonly<{ ok: true; orderedEntityIds: readonly string[]; initialCursor: ValidationQueueCursor; summaries: readonly ValidationItemSummary[]; pulls?: readonly Readonly<{ index: number; entityId: string; cursor: ValidationQueueCursor }>[] } | { ok: false; error: "SchemaFailure" }> }>;
export type ValidatorContract = Readonly<{ context: Context; slotStates: readonly SlotStateVector[]; intents: readonly IntentVector[]; iteration: readonly IterationVector[] }>;
/** Scope-locked categories every published corpus must cover (§2.5.4 R3-02): the 6 accepted m4 intents, the shared B1/B2.1–B2.5 refusals, the engram-only B3 refusal, shared slot transitions and both queue families. */
export const MANDATORY_CATEGORIES: readonly string[] = [..."confirm correct reject assert uncertain needs-elicitation".split(" ").map((k) => `accept:${k}`), ..."B1 B2.1 B2.2 B2.3 B2.4 B2.5 B3".split(" ").map((s) => `refuse:${s}`), "slot:transition", "iter:navigation", "iter:priority"];
const need: (cond: unknown, msg: string) => asserts cond = (cond, msg) => { if (!cond) throw new Error(`contract-harness: ${msg}`); }, int = (n: unknown, min: number): n is number => Number.isInteger(n) && (n as number) >= min;
/** R3-01 state comparison: the selected reference is classified only against the original committed base; Engram needs a digest on both sides, DS (`ds`) must carry none on an originally unsealed revision. */
export function assertStateUnderR301(actual: SlotVerdictState, expected: SlotVerdictState, base: number, what: string, ds = false): void {
  const x = actual.humanHead?.selectedValueRef, y = expected.humanHead?.selectedValueRef, dsUnsealed = ds && y != null && y.revision > base;
  need(y == null || (y.contentDigest !== undefined && (dsUnsealed ? x?.contentDigest === undefined : x?.contentDigest !== undefined)), `${what} breaks R3-01 contentDigest presence/absence`);
  need(isDeepStrictEqual(dsUnsealed ? { ...actual, humanHead: { ...actual.humanHead!, selectedValueRef: y } } : actual, expected), `${what} differs`); }
type Run = { ctx: Context; v: Input; base: number; stage: string }; const streamOf = (r: Run) => ({ scopeRef: r.ctx.ontology.scopeRef, subjectRef: r.v.entity.entityId, slot: r.v.slot.slotKey });
const isSchemaFailure = (err: unknown) => (err as Error | undefined)?.name === "SchemaFailure"; // matched by name: the harness stays out of the engram-memory import closure
const project = (r: Run, entries: readonly Entry[]) => computeSlotVerdictState(entries, r.v.slot, { stream: streamOf(r), subjectVersion: r.v.entity.subjectVersion, fieldSchema: r.ctx.ontology.fieldSchemaPin, mode: r.v.mode });
/** Steps B1–B3: wire parse, the shared observable guards B2.1–B2.5 (original-base target classification), then Engram sealing and projection; `r.stage` records how far the event got. */
function step(r: Run, entries: readonly Entry[], prev: SlotVerdictState, raw: unknown, seq: number): Readonly<{ entry: Entry; state: SlotVerdictState }> {
  r.stage = "B1"; const e = parseVerdictEvent(raw), i = e.intent, h = prev.humanHead, vr = e.valueRef, p = r.v.proposed, guard = (s: string, ok: boolean) => { r.stage = s; if (!ok) throw Object.assign(new Error(`contract-harness: Step ${s} refuses the event`), { name: "SchemaFailure" }); };
  guard("B2.1", canonicalBytes(e.stream) === canonicalBytes(streamOf(r)) && e.fieldKey === r.v.slot.slotKey && e.fieldPath === r.v.slot.fieldPath && e.subjectVersion === r.v.entity.subjectVersion);
  guard("B2.2", e.expectedRevision === prev.revision && e.replacesHuman === (h?.decisionRevision ?? null) && prev.allowedActions.includes(i.kind));
  const [ref, value]: [ValueRefWire | null, string | null] = h === null || prev.stale ? (p ? [p.valueRef, p.value] : [null, null]) : h.kind === "value" ? [h.selectedValueRef, h.value] : [null, null];
  // M5 (drop `vr.revision === ref.revision`) is an EQUIVALENT mutant under B1: parseVerdictEvent pins vr.revision to judgedRevision, so no valid vector can split them; kept as R3-02 defence in depth.
  guard("B2.3", i.kind === "assert" ? vr === null : ref !== null && vr !== null && i.judgedRevision === ref.revision && vr.revision === ref.revision
    && (ref.revision <= r.base ? ref.contentDigest !== undefined && (vr.contentDigest ?? ref.contentDigest) === ref.contentDigest : vr.contentDigest === undefined));
  guard("B2.4", i.kind !== "correct" || i.value !== value); const shown = prev.displayedAiRevisions;
  guard("B2.5", canonicalBytes(e.exposure) === canonicalBytes(i.kind === "assert" && r.v.mode === "blind-author" ? { proposal: "not-shown" } : { proposal: "shown", shown: i.kind === "assert" || shown.includes(i.judgedRevision) ? shown : [...shown, i.judgedRevision] }));
  r.stage = "B3"; const entry = sealEntry(e, { bundleDigest: r.ctx.bundleDigest, ontology: r.ctx.ontology, entries }, seq); return { entry, state: project(r, [...entries, entry]) }; }
/** Phase A chain (R3-06): committed prefix → initialState, then every step re-sealed byte-identically to its committed entry and projected to its expectedState. */
function replayChain(r: Run, initial: SlotVerdictState, steps: readonly Step[], what: string): SlotVerdictState {
  const v = r.v; need(int(r.base, 0) && Array.isArray(v.entries) && r.base <= v.entries.length && Array.isArray(steps) && steps.length === v.entries.length - r.base, `${what} baseEntryCount, entries or events malformed`);
  need(["review-proposed", "blind-author"].includes(v.mode) && isDigest(v.entity.subjectVersion) && [v.entity.entityId, v.slot.slotKey, v.slot.fieldPath].every((s) => typeof s === "string" && s !== ""), `${what} mode, entity or slot malformed`);
  need(steps.every((s, k) => int(s.seq, 1) && (k === 0 || s.seq > steps[k - 1]!.seq)), `${what} seq must be strictly increasing integers >= 1`);
  const entries = v.entries.map((e) => parseEntry(e, { live: false })), p = v.proposed; need(entries.every((e) => canonicalBytes(e.stream) === canonicalBytes(streamOf(r))), `${what} entry stream mismatch`);
  const ai = entries.filter((e) => e.actor.kind === "ai" && e.action.kind === "assert" && e.subjectVersion === v.entity.subjectVersion).at(-1);
  need(v.mode === "blind-author" || ai === undefined ? p === null : p !== null && p.aiRevision === ai.revision && p.valueRef.revision === ai.revision && p.value === (ai.action as { value: { value: string | null } }).value.value
    && (ai.revision > r.base || p.valueRef.contentDigest === ai.contentDigest), `${what} proposed does not match its latest AI entry`);
  let state = project(r, entries.slice(0, r.base)); assertStateUnderR301(state, initial, r.base, `${what} initialState`);
  steps.forEach((s, k) => { const out = step(r, entries.slice(0, r.base + k), state, s.event, s.seq); need(canonicalBytes(out.entry) === canonicalBytes(v.entries[r.base + k]), `${what} step ${k} sealed entry canonical bytes differ`);
    assertStateUnderR301((state = out.state), s.expectedState, r.base, `${what} step ${k} expectedState`); }); return state; }
const lock = (v: Readonly<{ id: string; scope: unknown }>, category: string, want: VectorScope, seen: Set<string>) => { need(v.scope === want, `${v.id} relabelled: ${category} requires scope "${want}"`); seen.add(category); };
function replayIntent(ctx: Context, v: IntentVector, seen: Set<string>): void {
  const x = v.input, prior = x.priorEvents ?? [], r: Run = { ctx, v: x, base: x.baseEntryCount ?? x.entries.length, stage: "" };
  need(int(x.seq, 1) && x.seq > (prior.at(-1)?.seq ?? 0), `${v.id} seq must be an integer >= 1 after every prior event`); // Phase A: any failure fails the vector, whatever expected.accepted says
  need(r.base === x.entries.length ? prior.length === 0 && (x.initialState === undefined || isDeepStrictEqual(x.initialState, x.prevState)) : x.initialState !== undefined && Array.isArray(x.priorEvents), `${v.id} initialState/priorEvents malformed`);
  assertStateUnderR301(replayChain(r, x.initialState ?? x.prevState, prior, v.id), x.prevState, r.base, `${v.id} prevState`);
  let next: SlotVerdictState | undefined;
  try { next = step(r, x.entries, x.prevState, x.event, x.seq).state; } catch (err) { // Phase B: only domain refusals map to accepted = false (R2-03)
    if (!(isSchemaFailure(err) || (r.stage === "B3" && Object.getPrototypeOf(err) === Error.prototype && /^(annotation-trust: |invalid-unicode:)/.test((err as Error).message)))) throw err; }
  need((next !== undefined) === v.expected.accepted, `${v.id} accepted is ${next !== undefined} but the vector expects ${v.expected.accepted}`); // Phase C
  if (next !== undefined && v.expected.accepted) { need(next.revision === x.prevState.revision + 1, `${v.id} must append exactly one revision`); assertStateUnderR301(next, v.expected.state, r.base, `${v.id} expected.state`);
    need(v.expected.replacesHuman === (next.humanHead?.decisionRevision ?? null), `${v.id} expected.replacesHuman differs`); }
  lock(v, next ? `accept:${(x.event as AnnotationVerdictEvent).intent.kind}` : `refuse:${r.stage}`, next || r.stage !== "B3" ? "shared" : "engram-only", seen); }
function replayIteration(v: IterationVector, seen: Set<string>): void {
  const e = v.expected, eq = (got: unknown, want: unknown, w: string) => need(isDeepStrictEqual(got, want), `${v.id} ${w} differs`), nav = v.orderedEntities !== undefined;
  if (!e.ok) { let err: unknown; try { createValidationIterator(v.entities, v.sort); } catch (x) { err = x; } need(isSchemaFailure(err), `${v.id} expects a SchemaFailure`); } else {
    const q = createValidationIterator(v.entities, v.sort); if (nav) eq(orderEntities(v.entities, v.sort), v.orderedEntities, "orderedEntities");
    eq(orderEntities(v.entities, v.sort).map((o) => o.entityId), e.orderedEntityIds, "orderedEntityIds"); eq(q.getCursor(), e.initialCursor, "initialCursor"); eq(q.listSummaries?.(), e.summaries, "summaries");
    for (const p of e.pulls ?? []) eq([(q.getItem(p.index) as ValidationEntityItem).entityId, q.getCursor()], [p.entityId, p.cursor], `pull ${p.index}`); }
  need(nav || v.sort === "priority", `${v.id} queue navigation vectors must supply orderedEntities`); lock(v, nav ? "iter:navigation" : "iter:priority", nav ? "shared" : "engram-only", seen); }
/** Replays every vector under the 3-phase discipline and returns the sorted scope-locked categories covered; fails on an empty family, an invalid or relabelled scope, or a missing `required` category. */
export function verifyValidatorContractCorpus(c: ValidatorContract, required: readonly string[] = MANDATORY_CATEGORIES): string[] {
  need(isDigest(c.context?.bundleDigest) && typeof c.context.ontology?.scopeRef === "string", "context malformed"); const seen = new Set<string>();
  for (const k of ["slotStates", "intents", "iteration"] as const) { need(Array.isArray(c[k]) && c[k].length > 0, `${k}[] must be non-empty`); for (const v of c[k]) need(v.scope === "shared" || v.scope === "engram-only", `${v.id} scope must be "shared" or "engram-only"`); }
  for (const v of c.slotStates) { const r: Run = { ctx: c.context, v: v.input, base: v.input.baseEntryCount, stage: "" }, s = replayChain(r, v.input.initialState, v.input.events, v.id), n = v.input.events.length;
    assertStateUnderR301(s, v.expected.state, r.base, `${v.id} expected.state`); need(v.expected.replacesHuman === (s.humanHead?.decisionRevision ?? null), `${v.id} expected.replacesHuman differs`); lock(v, n ? "slot:transition" : "slot:initial", n ? "shared" : "engram-only", seen); }
  for (const v of c.intents) replayIntent(c.context, v, seen); for (const v of c.iteration) replayIteration(v, seen);
  for (const k of required) need(seen.has(k), `missing mandatory category ${k}`); return [...seen].sort(); }
