// P09 fixtures: the typed-fragment fixture and a kit host rooted at the vendored P00 bytes.
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadArrowDescriptor, type ArrowTableDescriptor } from "../../../src/corpus/arrow.js";
import { stageKitTree } from "../../../src/corpus/contract-assets.js";
import type { AdmittedCommittedPlan } from "../../../src/corpus/sources.js";
import { canonicalBytes } from "../../../src/ontology-guardian/canonical.js";
import { TYPED_PATH, TYPED_SOURCES } from "./typed-fragments.js";

const REPO = join(import.meta.dirname, "..", "..", "..");
/** A real, inventory-checked kit tree staged from the vendored P00 bytes; P12's own staging path. */
export function stagedKit(): { kitDir: string; drop(): void } {
  const kitDir = mkdtempSync(join(tmpdir(), "corpus-p09-kit-"));
  stageKitTree({ repoRoot: REPO, kitDir });
  return { kitDir, drop: () => rmSync(kitDir, { recursive: true, force: true }) };
}
const sha256 = (data: Buffer | string) => `sha256:${createHash("sha256").update(data).digest("hex")}`;
export const CUTOFF = "2026-01-02T00:00:00+00:00";
/** A conversion is a tool and the sha256 of the converted text, never the media digest. */
export type Conversion = { tool: string; sha256: string };
/** The plan facts the admitted shape drops: the projection input carries them, so none has a silent default. */
export type PlanExtras = { permitted_use?: string; conversions?: Record<string, Conversion>; extensions?: Record<string, unknown> };
/** A typed plan with entries replaced: a refusal case changes one field and nothing else. */
export type PlanOverride = Partial<AdmittedCommittedPlan> & PlanExtras;
export type SourcePlan = AdmittedCommittedPlan & PlanExtras;
/** A committed-plan admission over the two ex hypothesi scopes: engram with two sources, graphlm with two. */
export function typedPlan(extras: PlanOverride = {}): SourcePlan {
  const { conversions = {}, ...rest } = extras;
  const rows = TYPED_SOURCES.map(([scope, path]) => ({ scope, path, bytes: readFileSync(join(import.meta.dirname, path)) }));
  const frozen = rows.map(({ scope, path, bytes }) => ({ source_ref: `${scope}:${path}`, path, tree: "typed-tree", blob: sha256(bytes), bytes, start: 0, end: bytes.length }));
  const inputs = rows.map(({ scope, path, bytes }) => ({ source_ref: `${scope}:${path}`, uri: `git:typed-commit:${path}`,
    tree: "typed-tree", blob: sha256(bytes), raw_sha256: sha256(bytes), dedup_clusters: [] }));
  const pins = { extractor: sha256("extractor"), grammar: sha256("grammar"), profile: sha256("profile") };
  return { inputSchema: "engram_corpus_committed_plan_v1", inputSha256: sha256("plan"), cutoffUtc: CUTOFF, planSplit: "train",
    familyId: "typed-family", permitted_use: "conformance", producerPins: pins, inputs: [...inputs].reverse(), sources: frozen, conversions, ...rest };
}
/** The same admission with its inputs, sources and clusters permuted: a projector sorts, it never inherits order. */
export function reorderPlan(plan: SourcePlan, reverse = true): SourcePlan {
  const flip = <T>(list: T[]) => (reverse ? [...list].reverse() : list);
  return { ...plan, inputs: flip(plan.inputs).map((i) => ({ ...i, dedup_clusters: flip([...i.dedup_clusters]) })), sources: flip(plan.sources) };
}
export type { SourceRowTables } from "../../../src/corpus/source-rows.js";
/** The five table sets of the projection; the projector module is the only implementation entry. */
export async function loadRows() { return await import("../../../src/corpus/source-rows.js"); }
/** The five source/entity descriptors, in profile order, from a staged kit. */
export const sourceTables = (kitDir: string): ArrowTableDescriptor[] => loadArrowDescriptor(kitDir).descriptor.tables.filter((t) => t.group === "source_entity");
export const tableOf = (kitDir: string, name: string): ArrowTableDescriptor => sourceTables(kitDir).find((t) => t.name === name)!;
export const fieldNames = (kitDir: string, name: string) => tableOf(kitDir, name).fields.map((f) => f.name);
export const SOURCE_OF = { ...TYPED_PATH };
export const sha = sha256;
export const canon = canonicalBytes;
