// Corpus membership rows: hyperedges, members, fragments and coverage (plan/11 P11; GC:165-166, GC:176-178).
import { createHash } from "node:crypto";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { canonical, checkCoverageRows, checkPlanBindings, exclusionReasonOf, fail, isDigest, optionalPin, optionalText, ordinalOf, pin, planDigestOf,
  releaseOf, reviewBasisFor, sorted, text, type FragmentInput, type HyperedgeInput, type MembershipInputs, type MembershipPlan,
  type ReleaseClass, type Row, type Unrepresentable } from "./membership-rules.js";

export { COVERAGE_STATUS, EXCLUSION_REASONS, MembershipRowsError, RELEASE_CLASSES, REVIEW_BASIS, checkCoverageRows, reviewBasisFor } from "./membership-rules.js";
export type { FragmentInput, HyperedgeInput, MembershipInputs, MembershipPlan, ReleaseClass, Row, Unrepresentable } from "./membership-rules.js";

interface Witness { fragment_id: string; source_ref: string; scope_ref: string }

/** One fragments row per fragment: L06 rule 2 binds input_sha256 to the whole joined source, never to a subrange. */
function fragmentsOf(plan: MembershipPlan, release: ReleaseClass, fragments: readonly FragmentInput[], inputs: MembershipInputs) {
  const witnesses = new Map<string, Witness>(), rows: Row[] = [];
  for (const fragment of fragments) {
    const fragment_id = text(fragment.fragment_id, "fragment_id");
    if (witnesses.has(fragment_id)) { fail("duplicate", `the fragment_id ${fragment_id}`); }
    const refs = new Set((Array.isArray(fragment.covered_ranges) ? fragment.covered_ranges : []).map((range) => text(range.sourceRef, "sourceRef")));
    const source_ref = refs.size === 1 ? [...refs][0]! : fail("fragment-source", `${fragment_id} covers ${refs.size} joined sources`);
    const at = source_ref.indexOf(":") > 0 ? source_ref.indexOf(":") : fail("source", `${source_ref} names no scope`);
    const measured = isDigest(fragment.input_digest) ? fragment.input_digest : fail("input-mismatch", `${fragment_id} has no digest`);
    if (planDigestOf(plan, source_ref, fragment_id) !== measured) { fail("input-mismatch", `${fragment_id} is not the source the plan measured`); }
    const grammar_digest = optionalPin(fragment.pins.grammar, "grammar"), prompt_digest = optionalPin(fragment.pins.prompt, "prompt");
    const extensions = fragment.payload?.extensions ?? {};
    if (typeof extensions !== "object" || extensions === null || Array.isArray(extensions)) { fail("extension", `${fragment_id} extensions`); }
    if (Object.hasOwn(extensions, "mode")) { fail("extension", `${fragment_id} claims the reserved mode`); }
    const review_basis = reviewBasisFor(inputs.review?.[fragment_id], { grammar: grammar_digest !== null, prompt: prompt_digest !== null }, release);
    const payload = canonical({ ...extensions, mode: text(fragment.mode, "mode") }, `${fragment_id}.extension_payload`);
    witnesses.set(fragment_id, { fragment_id, source_ref, scope_ref: source_ref.slice(0, at) });
    rows.push({ fragment_id, producer: text(fragment.producer, "producer"), derivation_version: text(fragment.derivation_version, "derivation"),
      source_ref, input_sha256: measured, profile_digest: pin(fragment.pins.profile, "profile"), grammar_digest,
      config_digest: pin(fragment.pins.config, "config"), prompt_digest, review_basis, extension_payload: payload });
  }
  return { witnesses, rows };
}
/** One coverage row per fragment joined to its source: partial resolution is a count, never a third status. */
function coverageOf(plan: MembershipPlan, exclusions: readonly string[], inputs: MembershipInputs, witnesses: readonly Witness[]): Row[] {
  const admitted = new Set(witnesses.map((witness) => witness.fragment_id));
  const joins = [["assertions", inputs.assertions], ["mentions", inputs.mentions], ["entity_mappings", inputs.entity_mappings]] as const;
  const orphans = joins.flatMap(([table, rows]) => (rows ?? []).filter((row) => !admitted.has(String(row["fragment_id"]))).map((row) => [table, row] as const));
  if (orphans.length > 0) { fail("missing-fragment", `${orphans[0]![0]} names ${String(orphans[0]![1]["fragment_id"])}, which is not admitted`); }
  const counted = (of: readonly Row[] | undefined, id: string, ok: (r: Row) => boolean) => (of ?? []).filter((r) => r["fragment_id"] === id && ok(r)).length;
  return witnesses.map(({ fragment_id, source_ref, scope_ref }) => {
    const reason = exclusionReasonOf(exclusions, inputs.exclusionReasons?.[source_ref], source_ref), family = text(plan.familyId, "family_id");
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
  const seenIds = new Set<string>(), seenProducer = new Map<string, Set<string>>(), keyed = new Map<string, Row>(), withheld = new Set<string>();
  for (const hyperedge of declared) {
    const hyperedge_id = text(hyperedge.hyperedge_id, "hyperedge_id"), fresh = seenIds.size;
    if (seenIds.add(hyperedge_id).size === fresh) { fail("duplicate", `the hyperedge_id ${hyperedge_id}`); }
    const fragment_id = text(hyperedge.fragment_id, "fragment_id"), witness = witnesses.get(fragment_id);
    if (witness === undefined) { return fail("missing-fragment", `the hyperedge ${hyperedge_id} names ${fragment_id}`); }
    const scope_ref = text(hyperedge.scope_ref, "scope_ref");
    if (scope_ref !== witness.scope_ref) { fail("scope", `the hyperedge ${hyperedge_id} is scoped to ${scope_ref}`); }
    const kind = text(hyperedge.kind, "kind"), members = hyperedge.members, ids = members.map((member) => text(member.member_id, "member_id"));
    const producer_hyperedge_id = producerIdOf(hyperedge.producer_hyperedge_id, kind, ids, hyperedge_id);
    const ofFragment = seenProducer.get(fragment_id) ?? new Set<string>(), before = ofFragment.size;
    if (ofFragment.add(producer_hyperedge_id).size === before) { fail("producer-id-duplicate", `${producer_hyperedge_id} twice in ${fragment_id}`); }
    seenProducer.set(fragment_id, ofFragment);
    const membership_semantics = text(hyperedge.membership_semantics, "membership_semantics");
    hyperedges.push({ hyperedge_id, scope_ref, producer_hyperedge_id, kind, membership_semantics, fragment_id });
    for (const member of members) {
      const member_id = text(member.member_id, "member_id");
      const role = optionalText(member.role, "role"), ordinal = ordinalOf(member.ordinal), evidence_id = optionalText(member.evidence_id, "evidence_id");
      const row: Row = { hyperedge_id, member_id, role, ordinal, evidence_id }, key = canonicalBytes([hyperedge_id, member_id]);
      if (withheld.has(key)) { continue; }
      const known = keyed.get(key), here = canonicalBytes([row["role"], row["ordinal"], row["evidence_id"]]);
      if (known === undefined) {
        keyed.set(key, row);
        rows.push(row);
        continue;
      }
      if (here === canonicalBytes([known["role"], known["ordinal"], known["evidence_id"]])) { continue; }
      const roles = [known["role"] as string | null, role], ordinals = [known["ordinal"] as number | null, ordinal];
      unrepresentable.push({ hyperedge_id, member_id, roles, ordinals });
      withheld.add(key);
      keyed.delete(key);
      rows.splice(rows.indexOf(known), 1);
    }
  }
  return { hyperedges, rows, complete: unrepresentable.length === 0, unrepresentable };
}
/** The four tables of GC:165-166. An unrepresentable membership or an uncovered exclusion withholds complete status; never thrown. */
export function projectMembership(plan: MembershipPlan, fragments: readonly FragmentInput[], inputs: MembershipInputs = {}) {
  const release = releaseOf(plan.release), exclusions = (plan.exclusions ?? []).map((ref) => text(ref, "plan_exclusion"));
  checkPlanBindings(plan);
  const { witnesses, rows: fragment_rows } = fragmentsOf(plan, release, fragments, inputs);
  const admitted = new Set([...witnesses.values()].map((witness) => witness.source_ref));
  const uncovered = [...new Set(exclusions.filter((ref) => !admitted.has(ref)))].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  const coverage_rows = coverageOf(plan, exclusions, inputs, [...witnesses.values()]), members = membersOf(witnesses, inputs.hyperedges ?? []);
  checkCoverageRows(coverage_rows);
  const tables = { hyperedges: sorted(members.hyperedges, ["hyperedge_id"]),
    hyperedge_members: sorted(members.rows, ["hyperedge_id", "member_id"]), fragments: sorted(fragment_rows, ["fragment_id"]),
    coverage: sorted(coverage_rows, ["source_ref", "fragment_id"]) };
  return { tables, complete: members.complete && uncovered.length === 0, unrepresentable: members.unrepresentable, uncoveredExclusions: uncovered };
}
