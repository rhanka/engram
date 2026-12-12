// Corpus command registration: the projection group over the split command modules (plan/11 P17).
import type { Command } from "commander";
import { emitCommandResult } from "./commands-shared.js";
import { runVerify } from "./commands-verify.js";
import { runVerifySplit } from "./commands-verify-split.js";
export { emitCommandResult } from "./commands-shared.js";
export { runExtractTraining } from "./commands-extract.js";
export { runVerify } from "./commands-verify.js";
export { runVerifySplit } from "./commands-verify-split.js";
export function registerCorpusCommands(program: Command): void {
  const proj = program.command("projection").description("Corpus projection verification (plan/11 P17; receipts on stdout, diagnostics on stderr)");
  proj.command("verify").description("Verify a sealed corpus release against its build receipt and source plan")
    .argument("<manifest>", "Path to release/manifest.json")
    .option("--source-plan <path>", "Path to the committed source plan JSON")
    .action(async (manifest: string, opts: { sourcePlan?: string }) => { emitCommandResult(await runVerify({ manifestPath: manifest, sourcePlanPath: opts.sourcePlan })); });
  proj.command("verify-split").description("Evaluate split and rights of a corpus release against its source plan")
    .argument("<plan>", "Path to the committed source plan JSON")
    .argument("<manifest>", "Path to release/manifest.json")
    .option("--policy <path>", "GraphLM's versioned boilerplate-policy JSON {schema,policyId,version}: its exact bytes are digested, and it is required")
    .action(async (plan: string, manifest: string, opts: { policy?: string }) => { emitCommandResult(await runVerifySplit({ planPath: plan, manifestPath: manifest, policyPath: opts.policy })); });
}
