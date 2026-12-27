import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { BoundArrowProfile } from "./arrow.js";
import { projectAssertionRows, type SupportInput } from "./assertion-rows.js";
import { FragmentCatalogue, iterateFragments, DERIVATION, PRODUCER, type VersionedFragment } from "./fragment-input.js";
import { digestFor } from "./identity.js";
import { sealRelease, type SealedRelease } from "./manifest.js";
import { projectMembership } from "./membership-rows.js";
import { capturePilotAst, type PilotParser } from "./pilot-ast.js";
import type { Language } from "./pilot-plan.js";
import { signaturePredicates } from "./pilot-signatures.js";
import { sealReceipt } from "./receipt-rules.js";
import { BUILD_DOMAIN, buildBody, CHECK_KEYS, coverageDigestOf, tableCountsOf, VERIFY_DOMAIN, verifyBody } from "./receipts.js";
import { writeCorpusShards, type CorpusTables } from "./shards.js";
import type { PilotAdmission, PilotGroup } from "./source-profiles.js";
import { sortedRows, sourceRowTables } from "./source-rows.js";
import { verifyCorpusRows } from "./verify-rows.js";

export const writeJson = (path: string, doc: unknown) => writeFileSync(path, `${JSON.stringify(doc, null, 2)}\n`);
interface ReleaseArgs {
  dir: string; profile: BoundArrowProfile; entry: PilotGroup; admitted: PilotAdmission;
  parsers: ReadonlyMap<Language, PilotParser>; build: string; policyDigest: string;
}
function normalize(profile: BoundArrowProfile, tables: CorpusTables): CorpusTables {
  return Object.fromEntries(profile.tables.map(({ name, fields }) => {
    const json = fields.filter((field) => field.logicalType === "rfc8785").map((field) => field.name);
    return [name, (tables[name] ?? []).map((row) => {
      const normalized = { ...row };
      for (const key of json) if (typeof row[key] === "string") normalized[key] = JSON.parse(row[key] as string);
      return normalized;
    })];
  }));
}
export async function writePilotRelease(args: ReleaseArgs): Promise<{ manifest: SealedRelease; catalogue: string; coverage: string }> {
  const { entry, parsers, dir, profile, admitted, build, policyDigest } = args;
  const { group, scopeRef, purpose, sources, inputs, versions } = entry;
  const captures = sources.map((source) => capturePilotAst(source, scopeRef, parsers.get(source.language)!));
  const pins = new Map(sources.map((source) => [source.source_ref, parsers.get(source.language)!.pins]));
  const catalogue = new FragmentCatalogue({ inputs, sources, producerPins: pins });
  const frozen: VersionedFragment[] = [];
  for await (const fragment of iterateFragments(catalogue, captures.map(({ fragment }) => [fragment.origin, fragment] as const))) frozen.push(fragment);
  const fragments = frozen.filter((f) => f.covered_ranges.length);
  const { sources: sourceRows, renditions, entities, entity_mappings, mentions } = sourceRowTables({
    inputs, sources, planSplit: group.split, familyId: group.family_id, cutoffUtc: group.cutoff_ref,
    exclusions: group.exclusions, permitted_use: group.permitted_use,
  }, fragments, { entities: fragments.flatMap((fragment) => fragment.payload.nodes.map((node) => ({
    scope_ref: scopeRef, entity_id: node.id, display_name: node.label,
  }))) }).all();
  const single_valued = [...signaturePredicates];
  const assertions = projectAssertionRows(fragments.flatMap((f) => f.payload.extensions!.pilot_calls as SupportInput[]), {
    scope_ref: scopeRef, single_valued,
    sources: sources.map((source, index) => ({ ...source, raw_sha256: inputs[index]!.raw_sha256, source_version: versions[index]!.source_version })),
    fragments,
  });
  const membership = projectMembership({ familyId: group.family_id, release: "independent", inputs, exclusions: group.exclusions },
    fragments, { assertions: assertions.assertions, mentions, entity_mappings }).tables;
  const tables = normalize(profile, {
    sources: sourceRows, renditions, entities, mentions, entity_mappings, assertions: assertions.assertions, evidence: assertions.evidence,
    assertion_evidence: assertions.assertion_evidence.map((row) => ({ ...row })),
    hyperedges: membership.hyperedges, hyperedge_members: membership.hyperedge_members, fragments: membership.fragments, coverage: membership.coverage,
  });
  const byte_view = sources.some((source) => source.view === "prefix") ? "prefix-redacted" : "committed-source";
  const manifestInputs = sortedRows(inputs, (input) => input.source_ref);
  mkdirSync(dir, { recursive: true });
  const authority = "engram.producer", grouping = "graphlm-l11-family-v1";
  const manifest = sealRelease({ profile, tables, parent: null, producer: PRODUCER, release_label: `${group.split}/${group.family_id}`,
    cursor_by_authority: [{ authority, cursor: "1" }], ontology: { single_valued },
    source_plan: { ...group, scope_ref: scopeRef, purpose_ref: purpose, grouping, inputs: manifestInputs },
    source_versions: sortedRows(versions, (version) => version.source_ref).map((version) => ({ ...version })),
    producer_versions: { producer: PRODUCER, derivation: DERIVATION, writer: "engram-corpus-writer-v1", arrow: "21.2.0" },
    split_manifest: { grouping, family_id: group.family_id, split: group.split, cutoff_ref: group.cutoff_ref, members: manifestInputs.map((i) => i.source_ref) },
    policies: { permitted_use: group.permitted_use, purpose_ref: purpose, byte_view },
    lifecycle: { withdrawn_assertion_ids: [] }, files: writeCorpusShards(profile, dir, tables),
  });
  const fragment_catalog_digest = catalogue.digest(), coverage_digest = coverageDigestOf(membership.coverage);
  const diagnostics = frozen.flatMap((f) => f.diagnostics.map(({ filePath, error }) => `${filePath}: ${error}`));
  const common = { scope_ref: scopeRef, purpose_ref: purpose, input_schema: admitted.inputSchema, input_sha256: admitted.inputSha256,
    fragment_catalog_digest, coverage_digest, diagnostics };
  const buildReceipt = sealReceipt(buildBody(build, { ...common, release_id: manifest.release_id,
    source_plan_digest: manifest.body.source_plan, split_digest: manifest.body.split_manifest,
    field_view_digest: digestFor("engram-corpus/field-view/v1", { byte_view, purpose_ref: purpose }),
    policy_digest: policyDigest, table_counts: tableCountsOf(tables), disposition: diagnostics.length ? "partial" : "built",
  }), BUILD_DOMAIN);
  const logical_state_digest = verifyCorpusRows(profile, dir, manifest);
  const checks = Object.fromEntries(CHECK_KEYS.map((k) => [k, k === "coverage" && diagnostics.length ? "unevaluated" : "pass"]));
  const verifyReceipt = sealReceipt(verifyBody(build, { ...common, expected_release_id: buildReceipt.body.release_id,
    observed_release_id: manifest.release_id, plan_digest: manifest.body.source_plan, profile_digest: profile.profileDigest,
    logical_state_digest, checks, disposition: diagnostics.length ? "partial" : "verified",
  }), VERIFY_DOMAIN);
  writeJson(join(dir, "manifest.json"), manifest);
  writeJson(join(dir, "build-receipt.json"), buildReceipt);
  writeJson(join(dir, "verify-receipt.json"), verifyReceipt);
  writeJson(join(dir, "frozen-fragments.json"), { catalogue: catalogue.entries(), fragments: frozen });
  return { manifest, catalogue: fragment_catalog_digest, coverage: coverage_digest };
}
