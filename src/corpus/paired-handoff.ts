// Paired handoff (plan/11 C08; GC:146, GC:386, GC:393, GC:395): one real A/B pair under C01's backend pin. Each side is a sealed release: its manifest is verified against its decoded tables (checkReleaseEnvelope) and release_id, source-plan digest, split and permitted use are DERIVED from that manifest, never copied from caller labels. The sealed ontology must carry the pinned single-valued predicate and the rows must pass the pin's slot projection, so zero mixed pins is a property of the verified contents. The entry hop keeps its assertion and evidence identity; the default_backend slot persists over the retarget with a new fact, assertion, evidence ID and callee slice. Both paths, a withdrawal whose survivor shares the withdrawn subject, fact and slot, and the train/dev index bind into one digest.
import { readFileSync } from "node:fs";
import { bindArrowProfile, type BoundArrowProfile } from "./arrow.js";
import { BACKEND_PREDICATE, EditError, projectEdits, validateBackendPin, type BackendTemplatePin, type SlotAssertionRow } from "./edits.js";
import { digestFor, parseStrictJson } from "./identity.js"; import { checkReleaseEnvelope } from "./manifest.js"; import type { CorpusTables } from "./shards.js";
export const PAIR_DOMAIN = "engram-corpus/paired-handoff/v1", PAIR_SCHEMA = "engram_corpus_paired_handoff_v1";
export class PairedHandoffError extends Error { constructor(readonly code: string, detail: string) { super(`${detail} [${code}]`); this.name = "PairedHandoffError"; } }
const refuse = (code: string, detail: string): never => { throw new PairedHandoffError(`corpus-paired-${code}`, detail); };
const text = (v: unknown): v is string => typeof v === "string" && v.length > 0; const msgOf = (e: unknown): string => e instanceof Error ? e.message : String(e);
const isDigest = (v: unknown): v is string => typeof v === "string" && /^sha256:[0-9a-f]{64}$/.test(v); const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export type PairSplit = "train" | "dev"; export interface PairGroup { family_id: string; split: PairSplit; cutoff_ref: string; permitted_use: string; exclusions: readonly string[] }
export interface PairSide { manifest: unknown; tables: Record<string, Record<string, unknown>[]> }
export interface PairEntryRef { subject_id: string; object_entity_id: string }
export interface PairWithdrawal { side: "a" | "b"; assertion_id: string }
export interface VerifyPairedInput { pin: BackendTemplatePin; profile: BoundArrowProfile; entry: PairEntryRef; a: PairSide; b: PairSide; withdraw?: PairWithdrawal }
export interface PairSideSummary { release_id: string; source_plan_digest: string; group: PairGroup; object_entity_id: string; fact_key: string; slot_key: string; assertion_ids: string[]; evidence_ids: string[]; slice_sha256s: string[] }
export interface PairedHandoff {
  schema: typeof PAIR_SCHEMA; template_pin: string; entry: { assertion_id: string; evidence_id: string; fact_key: string; evidence_slice_sha256: string };
  a: PairSideSummary & { calls_assertion_id: string }; b: PairSideSummary & { calls_assertion_id: string };
  paths: { a: { hops: string[]; leaf_object: string }; b: { hops: string[]; leaf_object: string } };
  index: { train: { group: PairGroup; release_id: string; source_plan_digest: string }[]; dev: { group: PairGroup; release_id: string; source_plan_digest: string }[] };
  mixed_pins: 0; withdrawn: ({ side: "a" | "b"; assertion_id: string; surviving_assertion_ids: string[] } | null); digest: string;
}
interface SideFacts { summary: PairSideSummary; entryId: string; entryEvidence: string; entryFact: string; entrySlice: string; callsIds: string[] }
const pick = (rows: Record<string, unknown>[], predicate: string, subject: string, object?: string): Record<string, unknown>[] =>
  rows.filter((r) => r["predicate"] === predicate && r["subject_id"] === subject && (object === undefined || r["object_entity_id"] === object));
const str = (row: Record<string, unknown>, key: string): string => text(row[key]) ? row[key] as string : refuse("bad-side", `an assertion row lacks its ${key}`);
/** Verify one sealed side and derive its identity: envelope against tables, ontology against the pin, rows through the slot projection. */
function derived(side: PairSide, label: string, pin: BackendTemplatePin, profile: BoundArrowProfile): { release_id: string; source_plan_digest: string; group: PairGroup } {
  if (!record(side) || !record(side.manifest) || !record(side.tables)) refuse("bad-release", `side ${label} carries no sealed release manifest and tables`);
  try { checkReleaseEnvelope(side.manifest, side.tables as CorpusTables, profile); } catch (e) { refuse("bad-release", `side ${label} sealed manifest does not verify against its tables: ${msgOf(e)}`); }
  const manifest = side.manifest as Record<string, any>, body = manifest["body"], plan = manifest["source_plan"], policies = manifest["policies"];
  const single = record(body?.["ontology"]) ? body["ontology"]["single_valued"] : undefined;
  if (!Array.isArray(single) || single.length !== 1 || single[0] !== BACKEND_PREDICATE || single[0] !== pin.singleValued[0]) refuse("mixed-pin", `side ${label} sealed ontology does not carry the pinned default_backend predicate`);
  try { projectEdits(side.tables["assertions"] as SlotAssertionRow[], pin); } catch (e) { refuse(e instanceof EditError ? e.code.replace("corpus-edit-", "") : "bad-side", `side ${label}: ${msgOf(e)}`); }
  const split: PairSplit = plan["split"] === "train" ? "train" : plan["split"] === "validation" ? "dev" : refuse("bad-side", `side ${label} sealed split ${String(plan["split"])} is neither train nor validation (dev)`);
  return { release_id: manifest["release_id"], source_plan_digest: body["source_plan"], group: { family_id: plan["family_id"], split, cutoff_ref: plan["cutoff_ref"], permitted_use: policies["permitted_use"], exclusions: plan["exclusions"] } };
}
function facts(side: PairSide, entry: PairEntryRef, label: string, pin: BackendTemplatePin, profile: BoundArrowProfile): SideFacts {
  const d = derived(side, label, pin, profile);
  const assertions = Array.isArray(side.tables.assertions) ? side.tables.assertions : refuse("bad-side", `side ${label} carries no assertion and evidence tables`);
  const evidenceRows = Array.isArray(side.tables.evidence) ? side.tables.evidence : refuse("bad-side", `side ${label} carries no assertion and evidence tables`);
  const evidence = new Map<string, Record<string, unknown>>();
  for (const row of evidenceRows) { const id = str(row, "evidence_id"), held = evidence.get(id); if (held !== undefined && JSON.stringify(held) !== JSON.stringify(row)) refuse("bad-side", `side ${label} evidence ${id} carries two contents`); evidence.set(id, row); }
  const entryRows = pick(assertions, "calls", entry.subject_id, entry.object_entity_id);
  if (entryRows.length !== 1) refuse("entry-missing", `side ${label} carries ${entryRows.length} entry calls hops`);
  const dispatch = entry.object_entity_id, backend = pick(assertions, BACKEND_PREDICATE, dispatch);
  if (backend.length === 0) refuse("backend-missing", `side ${label} carries no ${BACKEND_PREDICATE} assertion`);
  const one = (key: string): string => { const values = new Set(backend.map((r) => str(r, key))); if (values.size !== 1) refuse("backend-multiple", `side ${label} backend assertions disagree on ${key}`); return [...values][0]!; };
  const evidenceIds = [...new Set(backend.map((r) => str(r, "evidence_version")))].sort();
  const slices = evidenceIds.map((id) => str(evidence.get(id) ?? refuse("backend-evidence", `side ${label} backend evidence ${id} is not projected`), "slice_sha256")).sort();
  const entryRow = entryRows[0]!, entryEvidence = evidence.get(str(entryRow, "evidence_version")) ?? refuse("entry-moved", `side ${label} entry evidence is not projected`);
  return { summary: { release_id: d.release_id, source_plan_digest: d.source_plan_digest, group: d.group, object_entity_id: one("object_entity_id"), fact_key: one("fact_key"), slot_key: one("slot_key"), assertion_ids: backend.map((r) => str(r, "assertion_id")).sort(), evidence_ids: evidenceIds, slice_sha256s: slices },
    entryId: str(entryRow, "assertion_id"), entryEvidence: str(entryRow, "evidence_version"), entryFact: str(entryRow, "fact_key"), entrySlice: str(entryEvidence, "slice_sha256"), callsIds: pick(assertions, "calls", dispatch, one("object_entity_id")).map((r) => str(r, "assertion_id")) };
}
/** Verify the pair and bind the train/dev index: every refusal names its side and field first. */
export function verifyPairedHandoff(input: VerifyPairedInput): PairedHandoff {
  let pin!: BackendTemplatePin;
  try { pin = validateBackendPin(input.pin); } catch (e) { refuse("bad-pin", msgOf(e)); }
  if (!record(input.profile) || !isDigest((input.profile as { profileDigest?: unknown }).profileDigest) || !Array.isArray((input.profile as { tables?: unknown }).tables)) refuse("bad-profile", "the paired verification needs the bound Arrow profile the sealed manifests commit to");
  if (!record(input.entry) || !text(input.entry.subject_id) || !text(input.entry.object_entity_id)) refuse("bad-side", "the entry hop names no subject and object");
  const fa = facts(input.a, input.entry, "a", pin, input.profile), fb = facts(input.b, input.entry, "b", pin, input.profile);
  if (fa.summary.release_id === fb.summary.release_id) refuse("bad-side", "both sides name the same sealed release_id");
  if (fa.entryId !== fb.entryId || fa.entryEvidence !== fb.entryEvidence || fa.entryFact !== fb.entryFact || fa.entrySlice !== fb.entrySlice) refuse("entry-moved", "the entry --calls--> dispatch assertion, evidence, fact or slice differs across the pair");
  if (fa.summary.slot_key !== fb.summary.slot_key) refuse("slot-moved", "the default_backend slot does not persist across the pair");
  if (fa.summary.fact_key === fb.summary.fact_key || fa.summary.object_entity_id === fb.summary.object_entity_id) refuse("backend-fact", "the backend fact and callee persist unchanged: the pair carries no retarget");
  if (fa.summary.assertion_ids.some((id) => fb.summary.assertion_ids.includes(id))) refuse("backend-assertion", "the backend assertion ID is shared across the pair: the changed backend carries a new assertion identity");
  if (fa.summary.evidence_ids.some((id) => fb.summary.evidence_ids.includes(id)) || fa.summary.slice_sha256s.some((s) => fb.summary.slice_sha256s.includes(s))) refuse("backend-evidence", "the backend evidence ID or callee slice is shared across the pair");
  for (const [label, side] of [["a", fa], ["b", fb]] as const) if (side.callsIds.length !== 1) refuse("path-missing", `side ${label} carries ${side.callsIds.length} dispatch --calls--> backend hops`);
  const index: PairedHandoff["index"] = { train: [], dev: [] };
  for (const f of [fa, fb]) index[f.summary.group.split].push({ group: f.summary.group, release_id: f.summary.release_id, source_plan_digest: f.summary.source_plan_digest });
  if (index.train.length === 0 || index.dev.length === 0) refuse("index-split", "the paired handoff delivers one train and one dev manifest");
  let withdrawn: PairedHandoff["withdrawn"] = null;
  if (input.withdraw !== undefined) {
    const w = input.withdraw;
    if (!record(w) || (w.side !== "a" && w.side !== "b") || !text(w.assertion_id)) refuse("bad-withdrawal", "the withdrawal must name side a or b and a backend assertion ID");
    const side = w.side === "a" ? input.a : input.b, sideFacts = w.side === "a" ? fa : fb;
    if (!sideFacts.summary.assertion_ids.includes(w.assertion_id)) refuse("withdrawal-target", `${w.assertion_id} is not a backend assertion of side ${w.side}`);
    let eligible!: SlotAssertionRow[];
    try { eligible = projectEdits(side.tables.assertions as unknown as SlotAssertionRow[], pin, { withdraw_assertion_ids: [w.assertion_id] }).eligible; } catch (e) { refuse(e instanceof EditError ? e.code.replace("corpus-edit-", "") : "withdrawal", msgOf(e)); }
    const surviving = eligible.filter((r) => r.predicate === BACKEND_PREDICATE && r.subject_id === input.entry.object_entity_id && r.fact_key === sideFacts.summary.fact_key && r.slot_key === sideFacts.summary.slot_key).map((r) => r.assertion_id).sort();
    if (surviving.length === 0) refuse("withdrawal-survivor", `withdrawing ${w.assertion_id} leaves no surviving support of its subject, fact and slot on side ${w.side}`);
    withdrawn = { side: w.side, assertion_id: w.assertion_id, surviving_assertion_ids: surviving };
  }
  const body: Omit<PairedHandoff, "digest"> = {
    schema: PAIR_SCHEMA, template_pin: pin.templateDigestSha256,
    entry: { assertion_id: fa.entryId, evidence_id: fa.entryEvidence, fact_key: fa.entryFact, evidence_slice_sha256: fa.entrySlice },
    a: { ...fa.summary, calls_assertion_id: fa.callsIds[0]! }, b: { ...fb.summary, calls_assertion_id: fb.callsIds[0]! },
    paths: { a: { hops: [fa.entryId, fa.callsIds[0]!], leaf_object: fa.summary.object_entity_id }, b: { hops: [fb.entryId, fb.callsIds[0]!], leaf_object: fb.summary.object_entity_id } },
    index, mixed_pins: 0, withdrawn,
  };
  return { ...body, digest: digestFor(PAIR_DOMAIN, body) };
}
export interface PairedRunInput { aPath: string; bPath: string; pinPath?: string; kitPath?: string; entrySubject?: string; entryObject?: string; withdrawSide?: string; withdrawAssertion?: string } export interface PairedRunResult { exitCode: number; body: Record<string, unknown>; receipt_digest: string }
/** The CLI runner over two sealed-side JSON documents and the pin document: one JSON envelope, exit 1 on refusal. */
export async function runPairedHandoff(args: PairedRunInput): Promise<PairedRunResult> {
  const refusedRun = (detail: string): PairedRunResult => { const body: Record<string, unknown> = { schema: PAIR_SCHEMA, disposition: "refused", diagnostics: [detail] }; return { exitCode: 1, body, receipt_digest: digestFor(PAIR_DOMAIN, body) }; };
  try {
    if (!text(args.pinPath)) return refusedRun("paired-handoff: --pin <path> is required [corpus-paired-bad-pin]");
    const hasSide = args.withdrawSide !== undefined, hasAssertion = args.withdrawAssertion !== undefined;
    if (hasSide !== hasAssertion || (hasSide && args.withdrawSide !== "a" && args.withdrawSide !== "b") || (hasAssertion && !text(args.withdrawAssertion))) return refusedRun("paired-handoff: --withdraw-side <a|b> and --withdraw-assertion <id> must be given together, naming a valid side [corpus-paired-bad-withdrawal]");
    const read = (path: string): unknown => parseStrictJson(new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(path)));
    const profile = await bindArrowProfile(args.kitPath);
    const withdraw = hasAssertion ? { side: args.withdrawSide as "a" | "b", assertion_id: args.withdrawAssertion as string } : undefined;
    const handoff = verifyPairedHandoff({ pin: read(args.pinPath) as BackendTemplatePin, profile, entry: { subject_id: args.entrySubject ?? "entry_entry", object_entity_id: args.entryObject ?? "route_dispatch" }, a: read(args.aPath) as PairSide, b: read(args.bPath) as PairSide, ...(withdraw ? { withdraw } : {}) });
    return { exitCode: 0, body: handoff as unknown as Record<string, unknown>, receipt_digest: handoff.digest };
  } catch (e) { return refusedRun(msgOf(e)); }
}
