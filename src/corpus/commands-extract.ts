// Corpus extract --projection training: admitted plan to one sealed release (plan/11 P17, split by responsibility).
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { bindArrowProfile, type BoundArrowProfile } from "./arrow.js";
import { projectAssertionRows, type SupportInput } from "./assertion-rows.js";
import { CorpusAssetError, readKitAsset } from "./contract-assets.js";
import { coverageGaps, requiredCoverage } from "./coverage-required.js";
import { commonDir, decodeText, install, msg, noticeBytes, readBytes, refusedBuild, sealFirst, sha256, type CommandResult } from "./commands-shared.js";
import { FragmentCatalogue, astPayload, snapshotFragment, verifyProducerPins, DERIVATION, type FragmentPins, type VersionedFragment } from "./fragment-input.js";
import { digestFor } from "./identity.js";
import { sealRelease, stageSealedRelease, type Doc } from "./manifest.js";
import { projectMembership } from "./membership-rows.js";
import { extractFileOccurrences, pinnedTypescriptGrammar } from "./occurrences.js";
import { BUILD_DOMAIN, buildBody, coverageDigestOf, receiptText, tableCountsOf, type ReceiptBody, type SealedReceipt } from "./receipts.js";
import { sealReceipt } from "./receipt-rules.js";
import { writeCorpusShards, type CorpusTables } from "./shards.js";
import { sourceRowTables } from "./source-rows.js";
import { admitCommittedPlan, liveCommittedPlanGit, readCommittedPlan, type AdmittedCommittedPlan, type CommittedPlanDoc } from "./sources.js";
import { checkSplitPreflight } from "./split.js";
const GRAMMAR = "grammars/tree-sitter-typescript.wasm";
/** A kit that carries no grammar falls back to the pinned bytes; a kit whose grammar bytes differ is refused (PD-06). */
const ABSENT_KIT = ["corpus-kit-unset", "corpus-asset-unknown", "corpus-asset-missing"];
/** Projectors emit rfc8785 fields as canonical text; the sealed logical state carries the parsed values. */
function normalizeTables(profile: BoundArrowProfile, tables: CorpusTables): CorpusTables {
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const table of profile.tables) {
    const fields = table.fields.filter((f) => f.logicalType === "rfc8785").map((f) => f.name);
    out[table.name] = (tables[table.name] ?? []).map((row) => { const r = { ...row };
      for (const f of fields) if (typeof r[f] === "string") r[f] = JSON.parse(r[f] as string) as unknown;
      return r; });
  }
  return out;
}
function grammarBytesOf(installRoot: string): Buffer {
  try { return readKitAsset(process.env.ENGRAM_CORPUS_KIT ?? "", GRAMMAR); }
  catch (e) { if (!(e instanceof CorpusAssetError) || !ABSENT_KIT.some((c) => c === e.code)) throw e;
    return pinnedTypescriptGrammar(installRoot).bytes; }
}
export interface ExtractTrainingArgs { inputPath: string; sourcePlanPath?: string; outPath?: string; requireCoverage: boolean; }
export async function runExtractTraining(args: ExtractTrainingArgs): Promise<CommandResult> {
  const { root: installRoot, cliPath, build } = install(); const seen: Partial<ReceiptBody> = {};
  const refuse = (diagnostics: string[]): CommandResult => ({ exitCode: 1, receipt: refusedBuild(build, seen, diagnostics) });
  try {
    const inputDir = resolve(args.inputPath);
    if (!existsSync(inputDir)) throw new Error(`inputPath: ${inputDir} does not exist`);
    if (!args.sourcePlanPath) throw new Error("--source-plan: field is required for --projection training");
    // A release is published once (P14 staging renames into a free path): --out is its delivery container
    // (the P18 kit may already sit beside the release there), so an existing release target, or a
    // non-directory --out, is refused and never replaced.
    const outAbs = resolve(args.outPath ?? join(inputDir, "corpus-handoff"));
    if (existsSync(join(outAbs, "release")) || (existsSync(outAbs) && !statSync(outAbs).isDirectory())) throw new Error(`--out: ${outAbs} already exists; a handoff is published once and never replaced, name a fresh --out`);
    const planPath = resolve(args.sourcePlanPath); const planBytes = readBytes(planPath, "source-plan");
    seen.input_sha256 = sha256(planBytes);
    const planText = decodeText(planBytes, "source-plan"); const doc: CommittedPlanDoc = readCommittedPlan(planText);
    seen.scope_ref = doc.plan.scope_ref; seen.purpose_ref = doc.plan.purpose_ref; seen.input_schema = doc.schema;
    // The boilerplate policy is the contract owner's separate input to verify-split, so the build never observes it:
    // policy_digest stays null rather than carrying an identity Engram would have had to invent (RULINGS §6.1).
    seen.field_view_digest = digestFor("engram-corpus/field-view/v1", { byte_view: "committed-source", purpose_ref: doc.plan.purpose_ref });
    const profile: BoundArrowProfile = await bindArrowProfile();
    const grammarBytes = grammarBytesOf(installRoot);
    const pins: FragmentPins = { ...verifyProducerPins(doc.producer_pins, readFileSync(cliPath), grammarBytes, {}), model: null, prompt: null };
    const admitted: AdmittedCommittedPlan = admitCommittedPlan({ planText, repoDir: inputDir, purpose: doc.plan.purpose_ref,
      split: doc.plan.split, notice: noticeBytes(inputDir, dirname(planPath), installRoot), extractor: (a) => a });
    const git = liveCommittedPlanGit(); const versionOf = new Map(doc.source_versions.map((v) => [v.source_ref, v.source_version]));
    const clusters = new Map<string, string[]>();
    for (const i of doc.plan.inputs) for (const c of i.dedup_clusters) clusters.set(c, [...(clusters.get(c) ?? []), i.source_ref]);
    const links = [...clusters.values()].flatMap((refs) => refs.slice(1).map((b, i) => ({ kind: "exact-duplicate" as const, a: refs[i]!, b })));
    const refs = admitted.inputs.map((i) => i.source_ref);
    const admission = checkSplitPreflight(admitted, { families: Object.fromEntries(refs.map((r) => [r, doc.plan.family_id])),
      splits: Object.fromEntries(refs.map((r) => [r, doc.plan.split])),
      committedAt: Object.fromEntries(refs.map((r) => [r, git.commitTime(inputDir, versionOf.get(r) ?? "")])),
      tags: Object.fromEntries(refs.map((r) => [r, doc.plan.exclusions.includes(r) ? [r] : []])),
      links, exclusions: doc.plan.exclusions }, (a) => a);
    const kept = new Set(admission.members.map((m) => m.source_ref));
    const filtered: AdmittedCommittedPlan = { ...admitted, inputs: admitted.inputs.filter((i) => kept.has(i.source_ref)), sources: admission.sources };
    const releaseDir = join(outAbs, "release");
    mkdirSync(dirname(outAbs), { recursive: true });
    const work = mkdtempSync(join(dirname(outAbs), ".engram-corpus-work-"));
    try {
      const files: string[] = [];
      for (const s of admission.sources) { const p = join(work, s.path); mkdirSync(dirname(p), { recursive: true });
        const fd = openSync(p, "w"); try { writeSync(fd, s.bytes); } finally { closeSync(fd); } files.push(p); }
      const rootW = join(work, commonDir(admission.sources.map((s) => s.path)));
      const catalogue = new FragmentCatalogue(filtered); const fragments: VersionedFragment[] = []; const supports: SupportInput[] = [];
      const gaps: string[] = []; const entityLabels = new Map<string, string>();
      for (const s of admission.sources) {
        try {
          const res = await extractFileOccurrences({ repoRoot: installRoot, filePath: join(work, s.path), rootDir: rootW, sourceRef: s.source_ref, plannedBytes: s.bytes, permittedFiles: files });
          if (res.extraction.error !== undefined) throw new Error(res.extraction.error);
          for (const n of res.extraction.nodes) if (n.id !== "" && n.label !== "") entityLabels.set(n.id, n.label);
          // Covered ranges are what the binder observed; an empty list claims nothing rather than a whole file.
          const covered = res.occurrences.map((o) => ({ sourceRef: o.sourceRef, startUtf8: o.startUtf8, endUtf8: o.endUtf8 }));
          const fragment = snapshotFragment({ fragment_id: sha256(`fragment:${s.source_ref}`), origin: s.source_ref, mode: "ast",
            sourceBytes: s.bytes, ...astPayload(res.extraction, s.path), pins, coveredRanges: covered });
          catalogue.admitFragment(fragment, s.source_ref); fragments.push(fragment);
          for (const o of res.occurrences) supports.push({ fragment_id: fragment.fragment_id, source_ref: o.sourceRef, occurrence: o.occurrence, predicate: "calls",
            subject_id: o.callerNid, object: { kind: "entity", id: o.targetNid }, evidence: [{ source_ref: o.sourceRef, role: "callee", start: o.startUtf8, end: o.endUtf8 }],
            basis_label: "EXTRACTED", raw_score: null, score_origin: "unknown", review_status: "unreviewed" });
        } catch (e) { gaps.push(`${s.source_ref} [0,${s.bytes.length}): ${msg(e)}`); }
      }
      seen.fragment_catalog_digest = catalogue.digest();
      if (fragments.length === 0) return refuse(gaps.length ? gaps : ["fragments: no fragment was admitted"]);
      // A fragment declaring no covered range covers no source (projectors refuse it): withheld from the tables, its range is a gap below.
      const coveredFragments = fragments.filter((f) => f.covered_ranges.length > 0);
      const srcTables = sourceRowTables({ ...filtered, permitted_use: doc.plan.permitted_use, exclusions: doc.plan.exclusions }, coveredFragments,
        { entities: [...entityLabels].map(([entity_id, display_name]) => ({ scope_ref: doc.plan.scope_ref, entity_id, display_name })) }).all();
      const rawOf = new Map(filtered.inputs.map((i) => [i.source_ref, i.raw_sha256]));
      const assertTables = projectAssertionRows(supports, { scope_ref: doc.plan.scope_ref, single_valued: [],
        sources: admission.sources.map((s) => ({ source_ref: s.source_ref, path: s.path, raw_sha256: rawOf.get(s.source_ref) ?? "", source_version: versionOf.get(s.source_ref) ?? "", bytes: s.bytes })), fragments });
      const memb = projectMembership({ familyId: doc.plan.family_id, release: "fixture", inputs: filtered.inputs, exclusions: doc.plan.exclusions },
        coveredFragments, { assertions: assertTables.assertions, mentions: srcTables.mentions, entity_mappings: srcTables.entity_mappings });
      const tables: CorpusTables = { sources: srcTables.sources, renditions: srcTables.renditions, entities: srcTables.entities,
        entity_mappings: srcTables.entity_mappings, mentions: srcTables.mentions, assertions: assertTables.assertions, evidence: assertTables.evidence,
        assertion_evidence: assertTables.assertion_evidence as unknown as Record<string, unknown>[], hyperedges: memb.tables.hyperedges, hyperedge_members: memb.tables.hyperedge_members,
        fragments: memb.tables.fragments, coverage: memb.tables.coverage };
      const normTables = normalizeTables(profile, tables);
      seen.coverage_digest = coverageDigestOf(memb.tables.coverage);
      // Required coverage is evaluated on the coverage contract, with declared fragment range endpoints judged against each source extent.
      const uncovered = [...gaps, ...coverageGaps(memb.tables.coverage, requiredCoverage(doc), {
        ranges: fragments.flatMap((f) => f.covered_ranges.map((r) => ({ source_ref: r.sourceRef, start: r.startUtf8, end: r.endUtf8 }))),
        extents: Object.fromEntries(admission.sources.map((s) => [s.source_ref, s.bytes.length])) })];
      if (uncovered.length > 0 && args.requireCoverage) return refuse(uncovered);
      const sortedRefs = [...filtered.inputs.map((i) => i.source_ref)].sort();
      const envelopePlan = { scope_ref: doc.plan.scope_ref, purpose_ref: doc.plan.purpose_ref, permitted_use: doc.plan.permitted_use,
        family_id: doc.plan.family_id, split: doc.plan.split, cutoff_ref: doc.plan.cutoff_ref, grouping: doc.plan.grouping,
        exclusions: doc.plan.exclusions, inputs: sortedRefs.map((r) => filtered.inputs.find((i) => i.source_ref === r)!) };
      // Permitted metadata-only exclusions are accounted for by the plan listing in the sealed source_plan, not diagnostics.
      const diagnostics = [...uncovered];
      const sealedRef: { doc: SealedReceipt | null } = { doc: null };
      stageSealedRelease(releaseDir, (staging) => {
        const filesWritten = writeCorpusShards(profile, staging, normTables);
        const sealed = sealRelease({ profile, tables: normTables, parent: null, producer: "@sentropic/engram", release_label: "A",
          cursor_by_authority: [{ authority: "engram.producer", cursor: "1" }], ontology: { single_valued: [] }, source_plan: envelopePlan as Doc,
          source_versions: sortedRefs.map((r) => doc.source_versions.find((v) => v.source_ref === r)!) as unknown as Doc[],
          producer_versions: { producer: "@sentropic/engram", derivation: DERIVATION, writer: "engram-corpus-writer-v1", arrow: "21.2.0" },
          split_manifest: { grouping: doc.plan.grouping, family_id: doc.plan.family_id, split: doc.plan.split, cutoff_ref: doc.plan.cutoff_ref, members: sortedRefs },
          policies: { permitted_use: doc.plan.permitted_use, purpose_ref: doc.plan.purpose_ref, byte_view: "committed-source" },
          lifecycle: { withdrawn_assertion_ids: [] }, files: filesWritten });
        writeFileSync(join(staging, "manifest.json"), `${JSON.stringify(sealed, null, 2)}\n`);
        seen.source_plan_digest = sealed.body["source_plan"] as string; seen.split_digest = sealed.body["split_manifest"] as string;
        sealedRef.doc = sealReceipt(buildBody(build, { ...seen, release_id: sealed.release_id, table_counts: tableCountsOf(tables),
          disposition: uncovered.length ? "partial" : "built", diagnostics }), BUILD_DOMAIN);
        writeFileSync(join(staging, "build-receipt.json"), `${receiptText(sealedRef.doc)}\n`);
        return sealedRef.doc;
      });
      return { exitCode: sealedRef.doc!.body.disposition === "refused" ? 1 : 0, receipt: sealedRef.doc! };
    } finally { rmSync(work, { recursive: true, force: true }); }
  } catch (e) { return { exitCode: 1, receipt: sealFirst(() => refusedBuild(build, seen, [msg(e)]), (detail) => refusedBuild(build, {}, [msg(e), detail])) }; }
}
