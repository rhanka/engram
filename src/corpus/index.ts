// @sentropic/engram/corpus — public corpus entry (plan/11 P18; GC:202, GC:260, GC:309).
// The three P0 surfaces over the P17 runners, each accepting the runner's path
// binding as one object or the GC:202 positional path plus a binding object.
// advanceFrame, latentQuery and learningReceipt stay unexported (GC:260), and
// importing this entry loads no Arrow host (lazy literal import in arrow.ts).
import { runExtractTraining } from "./commands-extract.js";
import { runVerifySplit } from "./commands-verify-split.js";
import type { CommandResult } from "./commands-shared.js";
export { groundBackend } from "./backend-ground.js";
export type { BackendGrounding, BackendGroundingInput, BackendWithholdReason } from "./backend-ground.js";
export type { CommandResult };
export interface WriteTrainingProjectionInput { inputPath: string; sourcePlanPath?: string; outPath?: string; requireCoverage?: boolean; }
export interface VerifyReleaseInput { manifestPath: string; sourcePlanPath?: string; }
export interface VerifySplitInput { planPath: string; manifestPath: string; }
export interface CorpusBinding { sourcePlanPath?: string; sourcePlan?: string; planPath?: string; manifestPath?: string; }
const text = (v: unknown): string | undefined => typeof v === "string" && v.length > 0 ? v : undefined;
/** GC:202 writeTrainingProjection(fragments, plan, sink, limits) over the admitted-plan extract runner. */
export async function writeTrainingProjection(input: WriteTrainingProjectionInput | string, extra?: Partial<WriteTrainingProjectionInput>): Promise<CommandResult> {
  const base: WriteTrainingProjectionInput = typeof input === "string" ? { inputPath: input, ...(extra ?? {}) } : input;
  return runExtractTraining({ inputPath: base.inputPath, sourcePlanPath: base.sourcePlanPath, outPath: base.outPath, requireCoverage: base.requireCoverage ?? false });
}
/** GC:202 verifyRelease(manifest, binding) over the sealed-receipt verify runner.
 * Loaded lazily: the verify-files graph statically imports the Arrow host's
 * fb submodules, so importing this entry must not reach them (GC:309). */
export async function verifyRelease(manifest: VerifyReleaseInput | string, binding?: CorpusBinding): Promise<CommandResult> {
  const m: VerifyReleaseInput = typeof manifest === "string" ? { manifestPath: manifest, sourcePlanPath: text(binding?.sourcePlanPath) ?? text(binding?.sourcePlan) ?? text(binding?.planPath) } : manifest;
  const { runVerify } = await import("./commands-verify.js");
  return runVerify(m);
}
/** GC:242 publish(manifest, expectedHead, operationId): the fenced file-set head CAS and its replay receipt (C03). */
export { publish, PublishError } from "./publish.js";
export type { CorpusHead, PublishOptions, PublishReceiptBody, SealedPublishReceipt } from "./publish.js";
/** GC:202 verifySplit(plan, release) over the verify-split runner (RULINGS §6 receipt). */
export async function verifySplit(plan: VerifySplitInput | string, release?: string | CorpusBinding): Promise<CommandResult> {
  if (typeof plan === "string") return runVerifySplit({ planPath: plan, manifestPath: typeof release === "string" ? release : text(release?.manifestPath) ?? "" });
  return runVerifySplit(plan);
}
export { encodeSessionHandoff } from "./session-handoff.js";
export type { SessionHandoffCapture } from "./session-handoff.js";
export { encodeDreamHandoff } from "./dream-handoff.js";
export type { DreamHandoffCapture } from "./dream-handoff.js";
export { HandoffSchemaError } from "./wire.js";
export type { HandoffSchemas } from "./wire.js";
