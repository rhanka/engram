// Paired handoff (plan/11 C08): verify two sealed conformance releases under C01's backend pin.
import { readFileSync } from "node:fs";
import { bindArrowProfile, type BoundArrowProfile } from "./arrow.js";
import { BACKEND_PREDICATE, EditError, projectEdits, validateBackendPin, type BackendTemplatePin, type SlotAssertionRow } from "./edits.js";
import { digestFor, parseStrictJson } from "./identity.js";
import { checkReleaseEnvelope, ManifestError } from "./manifest.js";
import type { CorpusTables } from "./shards.js";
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
interface PairPath { hops: string[]; leaf_object: string; leaf_literal?: string }
export interface PairedHandoff {
  schema: typeof PAIR_SCHEMA; template_pin: string; entry: { assertion_id: string; evidence_id: string; fact_key: string; evidence_slice_sha256: string };
  a: PairSideSummary & { calls_assertion_id: string }; b: PairSideSummary & { calls_assertion_id: string };
  paths: { a: PairPath; b: PairPath };
  index: { train: { group: PairGroup; release_id: string; source_plan_digest: string }[]; dev: { group: PairGroup; release_id: string; source_plan_digest: string }[] };
  mixed_pins: 0; withdrawn: ({ side: "a" | "b"; assertion_id: string; surviving_assertion_ids: string[] } | null); digest: string;
}
interface SideFacts { summary: PairSideSummary; parent: unknown; assertions: SlotAssertionRow[]; entryId: string; entryEvidence: string; entryFact: string; entrySlice: string; callsIds: string[] }
const pick = (rows: Record<string, unknown>[], predicate: string, subject: string, object?: string): Record<string, unknown>[] =>
  rows.filter((r) => r["predicate"] === predicate && r["subject_id"] === subject && (object === undefined || r["object_entity_id"] === object));
const str = (row: Record<string, unknown>, key: string): string => text(row[key]) ? row[key] as string : refuse("bad-side", `an assertion row lacks its ${key}`);
function verifyTemplate(assertions: SlotAssertionRow[], fragments: unknown, pin: BackendTemplatePin, label: string): void {
  const bindings = new Map<unknown, unknown>();
  if (Array.isArray(fragments)) for (const row of fragments) {
    if (!record(row)) continue;
    if (bindings.has(row["fragment_id"])) refuse("bad-side", `side ${label} repeats fragment ${String(row["fragment_id"])}`);
    const payload = row["extension_payload"];
    const binding = record(payload) ? payload["backend_binding"] : undefined;
    bindings.set(row["fragment_id"], record(binding) ? binding["templateDigestSha256"] : undefined);
  }
  for (const row of assertions) {
    if (row.predicate !== BACKEND_PREDICATE) continue;
    const found = bindings.get(row["fragment_id"]);
    if (found !== pin.templateDigestSha256) refuse("mixed-pin", `side ${label} backend assertion ${row.assertion_id} expects template ${pin.templateDigestSha256}, found ${isDigest(found) ? found : "no valid digest"}`);
  }
}
function derived(side: PairSide, label: string, pin: BackendTemplatePin, profile: BoundArrowProfile) {
  if (!record(side) || !record(side.manifest) || !record(side.tables)) refuse("bad-release", `side ${label} carries no sealed release manifest and tables`);
  try { checkReleaseEnvelope(side.manifest, side.tables as CorpusTables, profile); } catch (e) {
    const code = e instanceof ManifestError && e.code === "corpus-release-lifecycle" ? "withdrawal-lifecycle" : "bad-release";
    refuse(code, `side ${label} sealed manifest does not verify against its tables: ${msgOf(e)}`);
  }
  const manifest = side.manifest as Record<string, any>, body = manifest["body"], plan = manifest["source_plan"], policies = manifest["policies"];
  const single = record(body?.["ontology"]) ? body["ontology"]["single_valued"] : undefined;
  if (!Array.isArray(single) || single.length !== 1 || single[0] !== BACKEND_PREDICATE || single[0] !== pin.singleValued[0]) refuse("mixed-pin", `side ${label} sealed ontology does not carry the pinned default_backend predicate`);
  if (policies["permitted_use"] !== "conformance") refuse("permitted-use", `side ${label} sealed policy does not permit conformance`);
  if (side.tables["sources"]!.some((row) => row["permitted_use"] !== policies["permitted_use"])) {
    refuse("permitted-use", `side ${label} sealed policy disagrees with the source rows`);
  }
  const withdrawn = new Set<string>(manifest["lifecycle"]["withdrawn_assertion_ids"]);
  let assertions!: SlotAssertionRow[];
  try {
    const rows = side.tables["assertions"] as SlotAssertionRow[];
    assertions = projectEdits(rows.filter((row) => !withdrawn.has(row.assertion_id)), pin).eligible;
  } catch (e) { refuse(e instanceof EditError ? e.code.replace("corpus-edit-", "") : "bad-side", `side ${label}: ${msgOf(e)}`); }
  verifyTemplate(assertions, side.tables["fragments"], pin, label);
  const split: PairSplit = plan["split"] === "train" ? "train" : plan["split"] === "validation" ? "dev" : refuse("bad-side", `side ${label} sealed split ${String(plan["split"])} is neither train nor validation (dev)`);
  return { release_id: manifest["release_id"], source_plan_digest: body["source_plan"], parent: body["parent"], assertions, group: { family_id: plan["family_id"], split, cutoff_ref: plan["cutoff_ref"], permitted_use: policies["permitted_use"], exclusions: plan["exclusions"] } };
}
function facts(side: PairSide, entry: PairEntryRef, label: string, pin: BackendTemplatePin, profile: BoundArrowProfile): SideFacts {
  const { assertions, parent, ...sealed } = derived(side, label, pin, profile);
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
  return { assertions, parent, summary: { ...sealed, object_entity_id: one("object_entity_id"), fact_key: one("fact_key"), slot_key: one("slot_key"), assertion_ids: backend.map((r) => str(r, "assertion_id")).sort(), evidence_ids: evidenceIds, slice_sha256s: slices },
    entryId: str(entryRow, "assertion_id"), entryEvidence: str(entryRow, "evidence_version"), entryFact: str(entryRow, "fact_key"), entrySlice: str(entryEvidence, "slice_sha256"), callsIds: pick(assertions, "calls", dispatch, one("object_entity_id")).map((r) => str(r, "assertion_id")) };
}

function pathFor(side: SideFacts, withdrawnId?: string): PairPath {
  const leaf_object = side.summary.object_entity_id;
  const literals = pick(side.assertions, "returns_literal", leaf_object)
    .sort((a, b) => str(a, "assertion_id").localeCompare(str(b, "assertion_id")));
  if (literals.length === 0) return { hops: [side.entryId, side.callsIds[0]!], leaf_object };
  const encoded = literals[0]!.literal_bytes;
  if (typeof encoded !== "string" || literals.some((row) =>
    row.object_kind !== "literal" || row.literal_datatype !== "xsd:string" || row.literal_bytes !== encoded))
    return refuse("path-literal", "backend returns do not anchor one string literal");
  const backend = side.summary.assertion_ids.find((id) => id !== withdrawnId)!;
  const leaf_literal = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(encoded, "base64url"));
  return { hops: [side.entryId, backend, str(literals[0]!, "assertion_id")], leaf_object, leaf_literal };
}

/** Verify one A/B lineage and bind its sealed releases to their common split. */
export function verifyPairedHandoff(input: VerifyPairedInput): PairedHandoff {
  let pin!: BackendTemplatePin;
  try { pin = validateBackendPin(input.pin); } catch (e) { refuse("bad-pin", msgOf(e)); }
  if (!record(input.profile) || !isDigest((input.profile as { profileDigest?: unknown }).profileDigest) || !Array.isArray((input.profile as { tables?: unknown }).tables)) refuse("bad-profile", "the paired verification needs the bound Arrow profile the sealed manifests commit to");
  if (!record(input.entry) || !text(input.entry.subject_id) || !text(input.entry.object_entity_id)) refuse("bad-side", "the entry hop names no subject and object");
  const fa = facts(input.a, input.entry, "a", pin, input.profile), fb = facts(input.b, input.entry, "b", pin, input.profile);
  if (fa.summary.release_id === fb.summary.release_id) refuse("bad-side", "both sides name the same sealed release_id");
  if (fb.parent !== fa.summary.release_id) refuse("parent", "side b parent must be side a release_id");
  if (fa.summary.group.family_id !== fb.summary.group.family_id) refuse("index-family", "a lineage must stay in one family");
  if (fa.summary.group.split !== fb.summary.group.split) refuse("index-split", "a family must stay in one split");
  if (fa.entryId !== fb.entryId || fa.entryEvidence !== fb.entryEvidence || fa.entryFact !== fb.entryFact || fa.entrySlice !== fb.entrySlice) refuse("entry-moved", "the entry --calls--> dispatch assertion, evidence, fact or slice differs across the pair");
  if (fa.summary.slot_key !== fb.summary.slot_key) refuse("slot-moved", "the default_backend slot does not persist across the pair");
  if (fa.summary.fact_key === fb.summary.fact_key || fa.summary.object_entity_id === fb.summary.object_entity_id) refuse("backend-fact", "the backend fact and callee persist unchanged: the pair carries no retarget");
  if (fa.summary.assertion_ids.some((id) => fb.summary.assertion_ids.includes(id))) refuse("backend-assertion", "the backend assertion ID is shared across the pair: the changed backend carries a new assertion identity");
  if (fa.summary.evidence_ids.some((id) => fb.summary.evidence_ids.includes(id)) || fa.summary.slice_sha256s.some((s) => fb.summary.slice_sha256s.includes(s))) refuse("backend-evidence", "the backend evidence ID or callee slice is shared across the pair");
  for (const [label, side] of [["a", fa], ["b", fb]] as const) if (side.callsIds.length !== 1) refuse("path-missing", `side ${label} carries ${side.callsIds.length} dispatch --calls--> backend hops`);
  const index: PairedHandoff["index"] = { train: [], dev: [] };
  for (const f of [fa, fb]) index[f.summary.group.split].push({ group: f.summary.group, release_id: f.summary.release_id, source_plan_digest: f.summary.source_plan_digest });
  let withdrawn: PairedHandoff["withdrawn"] = null;
  if (input.withdraw !== undefined) {
    const w = input.withdraw;
    if (!record(w) || (w.side !== "a" && w.side !== "b") || !text(w.assertion_id)) refuse("bad-withdrawal", "the withdrawal must name side a or b and a backend assertion ID");
    const sideFacts = w.side === "a" ? fa : fb;
    if (!sideFacts.summary.assertion_ids.includes(w.assertion_id)) refuse("withdrawal-target", `${w.assertion_id} is not a backend assertion of side ${w.side}`);
    let eligible!: SlotAssertionRow[];
    // Apply the request to the active assertions after the sealed withdrawals.
    try { eligible = projectEdits(sideFacts.assertions, pin, { withdraw_assertion_ids: [w.assertion_id] }).eligible; } catch (e) { refuse(e instanceof EditError ? e.code.replace("corpus-edit-", "") : "withdrawal", msgOf(e)); }
    const surviving = eligible.filter((r) => r.predicate === BACKEND_PREDICATE && r.subject_id === input.entry.object_entity_id && r.fact_key === sideFacts.summary.fact_key && r.slot_key === sideFacts.summary.slot_key).map((r) => r.assertion_id).sort();
    if (surviving.length === 0) refuse("withdrawal-survivor", `withdrawing ${w.assertion_id} leaves no surviving support of its subject, fact and slot on side ${w.side}`);
    withdrawn = { side: w.side, assertion_id: w.assertion_id, surviving_assertion_ids: surviving };
  }
  const paths = { a: pathFor(fa, withdrawn?.side === "a" ? withdrawn.assertion_id : undefined),
    b: pathFor(fb, withdrawn?.side === "b" ? withdrawn.assertion_id : undefined) };
  if ((paths.a.leaf_literal !== undefined || paths.b.leaf_literal !== undefined) &&
      (paths.a.leaf_literal === undefined || paths.b.leaf_literal === undefined || paths.a.leaf_literal === paths.b.leaf_literal))
    refuse("path-literal", "both sides must reach different literal answers");
  const body: Omit<PairedHandoff, "digest"> = {
    schema: PAIR_SCHEMA, template_pin: pin.templateDigestSha256,
    entry: { assertion_id: fa.entryId, evidence_id: fa.entryEvidence, fact_key: fa.entryFact, evidence_slice_sha256: fa.entrySlice },
    a: { ...fa.summary, calls_assertion_id: fa.callsIds[0]! }, b: { ...fb.summary, calls_assertion_id: fb.callsIds[0]! },
    paths,
    index, mixed_pins: 0, withdrawn,
  };
  return { ...body, digest: digestFor(PAIR_DOMAIN, body) };
}
export function verifyPairDelivery(inputs: readonly VerifyPairedInput[]) {
  const lineages = inputs.map(verifyPairedHandoff);
  const train = lineages.find((lineage) => lineage.a.group.split === "train");
  const dev = lineages.find((lineage) => lineage.a.group.split === "dev");
  if (lineages.length !== 2 || !train || !dev) return refuse("delivery-splits", "delivery needs one train and one dev lineage");
  if (train.a.group.family_id === dev.a.group.family_id) refuse("index-split", "a family must stay in one split");
  if (lineages.some(({ paths }) => paths.a.leaf_literal === undefined || paths.b.leaf_literal === undefined))
    refuse("path-literal", "each delivery path must end in a literal");
  return { train, dev };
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
