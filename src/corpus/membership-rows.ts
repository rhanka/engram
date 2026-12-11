// Corpus membership rows: hyperedges, their members, fragments and coverage (plan/11 P11; GC:165-166, GC:176-178).
import { createHash } from "node:crypto";
import { canonicalBytes } from "../ontology-guardian/canonical.js";

export class MembershipRowsError extends Error {
  constructor(readonly code: string, detail: string) { super(`${detail} [${code}]`); this.name = "MembershipRowsError"; }
}

/** Closed for schema major 1 (RULINGS-P11 §2-§4): a new value needs a new contract revision from GraphLM. */
export const REVIEW_BASIS = ["deterministic", "llm-dual-judged", "human-reviewed", "unreviewed", "synthetic-fixture"] as const;
export const COVERAGE_STATUS = ["included", "excluded"] as const;
export const EXCLUSION_REASONS = ["plan-exclusion", "withdrawn", "parse-failure", "duplicate", "license", "out-of-scope"] as const;
export type Row = Record<string, unknown>;
/** A membership whose (hyperedge_id, member_id) carries irreducible roles: reported, never thrown (spec GC:165). */
export type Unrepresentable = { hyperedge_id: string; member_id: string; roles: (string | null)[]; ordinals: (number | null)[] };
/** The fragment columns these projectors read: a P08 admitted fragment is structurally one of these. */
export interface FragmentInput {
  fragment_id: string; mode: string; producer: string; derivation_version: string; input_digest: string;
  pins: { grammar: string | null; prompt: string | null; config: string; profile: string }; payload: { extensions?: Record<string, unknown> };
  covered_ranges: readonly { sourceRef: string; startUtf8: number; endUtf8: number }[];
}
export interface HyperedgeInput {
  hyperedge_id: unknown; scope_ref: unknown; kind: unknown; membership_semantics: unknown; fragment_id: unknown; producer_hyperedge_id?: unknown;
  members: readonly { member_id: unknown; role?: unknown; ordinal?: unknown; evidence_id?: unknown }[];
}
/** The plan facts coverage carries: the family that fixes split_component, the admitted digests, the plan's exclusions. */
export interface MembershipPlan { familyId: string; inputs: readonly { source_ref: string; raw_sha256: string }[]; exclusions?: readonly string[] }
/** The P09 and P10 rows coverage joins by fragment: no count is declared here, every one is measured. */
export interface MembershipInputs {
  hyperedges?: readonly HyperedgeInput[]; review?: Readonly<Record<string, string>>; exclusionReasons?: Readonly<Record<string, string>>;
  assertions?: readonly Row[]; mentions?: readonly Row[]; entity_mappings?: readonly Row[];
}
interface Witness { fragment_id: string; source_ref: string; scope_ref: string }

const fail = (code: string, detail: string): never => { throw new MembershipRowsError(`corpus-membership-${code}`, detail); };
const DIGEST = /^sha256:[0-9a-f]{64}$/, CONTROL = /[\u0000-\u001f\u007f]/, KIND = /^[a-z][a-z0-9-]*$/;
const STATUSES = new Set<string>(COVERAGE_STATUS), REASONS = new Set<string>(EXCLUSION_REASONS), REVIEWS = new Set<string>(REVIEW_BASIS);
const isDigest = (value: unknown): value is string => typeof value === "string" && DIGEST.test(value);
const bare = (value: unknown): value is string => typeof value === "string" && value !== "" && value.trim() === value && !CONTROL.test(value);
/** Every string is non-empty UTF-8 in NFC with no surrounding whitespace (RULINGS-P11, common rule). */
const text = (value: unknown, field: string): string => (bare(value) && Buffer.from(value, "utf8").toString("utf8") === value
  && value === value.normalize("NFC") ? value : fail("invalid", `${field} is not a bare NFC string`));
const optionalText = (value: unknown, field: string): string | null => (value === undefined || value === null ? null : text(value, field));
/** RULINGS-P11 §2 needs an ordinal only as declared evidence: absent stays null, present must be UInt32. */
const ordinalOf = (value: unknown): number | null => (value === undefined || value === null ? null
  : typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 4294967295 ? value : fail("ordinal", `${String(value)} is not UInt32`));
const pin = (value: unknown, field: string): string => (isDigest(value) ? value : fail("pin", `${field} is not a sha256 digest`));
const optionalPin = (value: unknown, field: string): string | null => (value === undefined || value === null ? null : pin(value, field));
const canonical = (value: unknown, field: string): string => {
  try { return canonicalBytes(value); } catch (cause) { return fail("extension", `${field}: ${String(cause)}`); }
};
/** Sort by the UTF-8 bytes of the canonical primary-key array, so a projection never inherits a declaration order. */
const sorted = (rows: readonly Row[], primaryKey: readonly string[]): Row[] => {
  const key = (row: Row) => canonicalBytes(primaryKey.map((name) => row[name] ?? null)), bytes = (value: string) => Buffer.from(value, "utf8");
  return [...rows].sort((a, b) => Buffer.compare(bytes(key(a)), bytes(key(b))));
};

/** RULINGS-P11 §2: the basis is declared, checked against its companions, never NULL; an absent review is `unreviewed`. */
export function reviewBasisFor(declared: unknown, companions: { grammar: boolean; prompt: boolean }): (typeof REVIEW_BASIS)[number] {
  const basis = declared === undefined || declared === null ? "unreviewed" : text(declared, "review_basis");
  if (!REVIEWS.has(basis)) { fail("review-basis", `${basis} is not a review basis of contract 1`); }
  if (basis === "deterministic" && (!companions.grammar || companions.prompt)) { fail("review-basis", "deterministic needs grammar, not prompt"); }
  if (basis === "llm-dual-judged" && !companions.prompt) { fail("review-basis", "llm-dual-judged needs a prompt digest"); }
  return basis as (typeof REVIEW_BASIS)[number];
}
/** One fragments row per fragment: L06 rule 2 binds input_sha256 to the whole joined source, never to a subrange. */
function fragmentsOf(plan: MembershipPlan, fragments: readonly FragmentInput[], inputs: MembershipInputs) {
  const witnesses = new Map<string, Witness>(), rows: Row[] = [];
  for (const fragment of fragments) {
    const fragment_id = text(fragment.fragment_id, "fragment_id");
    if (witnesses.has(fragment_id)) { fail("duplicate", `the fragment_id ${fragment_id}`); }
    const refs = new Set((Array.isArray(fragment.covered_ranges) ? fragment.covered_ranges : []).map((range) => text(range.sourceRef, "sourceRef")));
    const source_ref = refs.size === 1 ? [...refs][0]! : fail("fragment-source", `${fragment_id} covers ${refs.size} joined sources`);
    const at = source_ref.indexOf(":") > 0 ? source_ref.indexOf(":") : fail("source", `${source_ref} names no scope`);
    const measured = isDigest(fragment.input_digest) ? fragment.input_digest : fail("input-mismatch", `${fragment_id} has no digest`);
    if (plan.inputs.some((i) => i.source_ref === source_ref && i.raw_sha256 !== measured)) { fail("input-mismatch", `${fragment_id} is a subrange`); }
    const grammar_digest = optionalPin(fragment.pins.grammar, "grammar"), prompt_digest = optionalPin(fragment.pins.prompt, "prompt");
    const extensions = fragment.payload?.extensions ?? {};
    if (typeof extensions !== "object" || extensions === null || Array.isArray(extensions)) { fail("extension", `${fragment_id} extensions`); }
    if (Object.hasOwn(extensions, "mode")) { fail("extension", `${fragment_id} claims the reserved mode`); }
    const review_basis = reviewBasisFor(inputs.review?.[fragment_id], { grammar: grammar_digest !== null, prompt: prompt_digest !== null });
    const payload = canonical({ ...extensions, mode: text(fragment.mode, "mode") }, `${fragment_id}.extension_payload`);
    witnesses.set(fragment_id, { fragment_id, source_ref, scope_ref: source_ref.slice(0, at) });
    rows.push({ fragment_id, producer: text(fragment.producer, "producer"), derivation_version: text(fragment.derivation_version, "derivation"),
      source_ref, input_sha256: measured, profile_digest: pin(fragment.pins.profile, "profile"), grammar_digest,
      config_digest: pin(fragment.pins.config, "config"), prompt_digest, review_basis, extension_payload: payload });
  }
  return { witnesses, rows };
}
function exclusionReasonOf(plan: MembershipPlan, inputs: MembershipInputs, source_ref: string): string | null {
  const declared = inputs.exclusionReasons?.[source_ref];
  const reason = declared === undefined ? ((plan.exclusions ?? []).includes(source_ref) ? "plan-exclusion" : null) : text(declared, "exclusion_reason");
  return reason === null || REASONS.has(reason) ? reason : fail("exclusion-reason", `${reason} is not an exclusion reason of contract 1`);
}
/** RULINGS-P11 §3-§4: the statuses are closed, and exclusion_reason is NULL if and only if the status is included. */
export function checkCoverageRows(rows: readonly Row[]): void {
  for (const row of rows) {
    const reason = row["exclusion_reason"], status = row["status"];
    const ok = typeof status === "string" && STATUSES.has(status) && (reason === null || (typeof reason === "string" && REASONS.has(reason)));
    if (!ok || (status === "included") !== (reason === null)) { fail("coverage", `${String(row["source_ref"])} mispairs its status`); }
  }
}
/** One coverage row per fragment joined to its source: partial resolution is a count, never a third status. */
function coverageOf(plan: MembershipPlan, inputs: MembershipInputs, witnesses: readonly Witness[]): Row[] {
  const admitted = new Set(witnesses.map((witness) => witness.fragment_id));
  const joins = [["assertions", inputs.assertions], ["mentions", inputs.mentions], ["entity_mappings", inputs.entity_mappings]] as const;
  const orphans = joins.flatMap(([table, rows]) => (rows ?? []).filter((row) => !admitted.has(String(row["fragment_id"]))).map((row) => [table, row] as const));
  if (orphans.length > 0) { fail("missing-fragment", `${orphans[0]![0]} names ${String(orphans[0]![1]["fragment_id"])}, which is not admitted`); }
  const counted = (of: readonly Row[] | undefined, id: string, ok: (r: Row) => boolean) => (of ?? []).filter((r) => r["fragment_id"] === id && ok(r)).length;
  return witnesses.map(({ fragment_id, source_ref, scope_ref }) => {
    const reason = exclusionReasonOf(plan, inputs, source_ref), family = text(plan.familyId, "family_id");
    const unresolved = counted(inputs.mentions, fragment_id, (row) => row["status"] !== "resolved");
    const unlinked = counted(inputs.entity_mappings, fragment_id, (row) => row["kind"] === "unlinked");
    return { source_ref, fragment_id, scope_ref, split_component: family, status: reason === null ? "included" : "excluded", exclusion_reason: reason,
      assertion_count: counted(inputs.assertions, fragment_id, () => true), unresolved_count: unresolved + unlinked };
  });
}
/** RULINGS-P11 §1: `<kind>:<producer-local-id>`, or the digest of the member ids in declared order when there is none. */
function producerIdOf(declared: unknown, kind: string, memberIds: readonly string[], hyperedge_id: string): string {
  const derived = `${kind}:derived-${createHash("sha256").update(Buffer.from(canonicalBytes(memberIds), "utf8")).digest("hex")}`;
  const id = declared === undefined || declared === null ? derived : text(declared, "producer_hyperedge_id");
  if (!id.startsWith(`${kind}:`) || id.length === kind.length + 1) { fail("producer-id", `${id} is not the form ${kind}:<local-id>`); }
  if (id === hyperedge_id) { fail("producer-id", `${id} reuses hyperedge_id as a placeholder`); }
  return id;
}
/** The two membership tables: a role, an ordinal and an evidence id are carried from the declaring fragment, or stay null. */
function membersOf(witnesses: ReadonlyMap<string, Witness>, declared: readonly HyperedgeInput[]) {
  const hyperedges: Row[] = [], rows: Row[] = [], unrepresentable: Unrepresentable[] = [];
  const seenIds = new Set<string>(), seenProducer = new Map<string, Set<string>>(), keyed = new Map<string, Row>();
  for (const hyperedge of declared) {
    const hyperedge_id = text(hyperedge.hyperedge_id, "hyperedge_id"), fresh = seenIds.size;
    if (seenIds.add(hyperedge_id).size === fresh) { fail("duplicate", `the hyperedge_id ${hyperedge_id}`); }
    const fragment_id = text(hyperedge.fragment_id, "fragment_id"), witness = witnesses.get(fragment_id);
    if (witness === undefined) { return fail("missing-fragment", `the hyperedge ${hyperedge_id} names ${fragment_id}`); }
    const scope_ref = text(hyperedge.scope_ref, "scope_ref");
    if (scope_ref !== witness.scope_ref) { fail("scope", `the hyperedge ${hyperedge_id} is scoped to ${scope_ref}`); }
    const kind = text(hyperedge.kind, "kind");
    if (!KIND.test(kind)) { fail("kind", `the kind ${kind} is not a lower-case ASCII token`); }
    const members = hyperedge.members, ids = members.map((member) => text(member.member_id, "member_id"));
    const producer_hyperedge_id = producerIdOf(hyperedge.producer_hyperedge_id, kind, ids, hyperedge_id);
    const ofFragment = seenProducer.get(fragment_id) ?? new Set<string>(), before = ofFragment.size;
    if (ofFragment.add(producer_hyperedge_id).size === before) { fail("producer-id-duplicate", `${producer_hyperedge_id} twice in ${fragment_id}`); }
    seenProducer.set(fragment_id, ofFragment);
    const membership_semantics = text(hyperedge.membership_semantics, "membership_semantics");
    hyperedges.push({ hyperedge_id, scope_ref, producer_hyperedge_id, kind, membership_semantics, fragment_id });
    for (const member of members) {
      const member_id = text(member.member_id, "member_id");
      const role = optionalText(member.role, "role"), ordinal = ordinalOf(member.ordinal), evidence_id = optionalText(member.evidence_id, "evidence_id");
      const row: Row = { hyperedge_id, member_id, role, ordinal, evidence_id };
      const key = canonicalBytes([hyperedge_id, member_id]), known = keyed.get(key), here = canonicalBytes([row["role"], row["ordinal"], row["evidence_id"]]);
      if (known === undefined) { keyed.set(key, row); rows.push(row); continue; }
      if (here === canonicalBytes([known["role"], known["ordinal"], known["evidence_id"]])) { continue; }
      const roles = [known["role"] as string | null, role], ordinals = [known["ordinal"] as number | null, ordinal];
      unrepresentable.push({ hyperedge_id, member_id, roles, ordinals });
      keyed.delete(key);
      rows.splice(rows.indexOf(known), 1);
    }
  }
  return { hyperedges, rows, complete: unrepresentable.length === 0, unrepresentable };
}
/** The four tables of GC:165-166. An unrepresentable membership is reported and withholds complete status; never thrown. */
export function projectMembership(plan: MembershipPlan, fragments: readonly FragmentInput[], inputs: MembershipInputs = {}) {
  const { witnesses, rows: fragment_rows } = fragmentsOf(plan, fragments, inputs);
  const coverage_rows = coverageOf(plan, inputs, [...witnesses.values()]), members = membersOf(witnesses, inputs.hyperedges ?? []);
  checkCoverageRows(coverage_rows);
  const tables = { hyperedges: sorted(members.hyperedges, ["hyperedge_id"]),
    hyperedge_members: sorted(members.rows, ["hyperedge_id", "member_id"]), fragments: sorted(fragment_rows, ["fragment_id"]),
    coverage: sorted(coverage_rows, ["source_ref", "fragment_id"]) };
  return { tables, complete: members.complete, unrepresentable: members.unrepresentable };
}
