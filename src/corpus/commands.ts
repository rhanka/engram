// Corpus command registration: the projection group over the split command modules (plan/11 P17).
import type { Command } from "commander";
import { emitCommandResult } from "./commands-shared.js";
import { runVerify } from "./commands-verify.js";
import { runVerifySplit } from "./commands-verify-split.js";
import { runPairedHandoff } from "./paired-handoff.js";
export { emitCommandResult } from "./commands-shared.js";
export { runExtractTraining } from "./commands-extract.js";
export { runVerify } from "./commands-verify.js";
export { runVerifySplit } from "./commands-verify-split.js";
export function registerCorpusCommands(program: Command): void {
  const proj = program.command("projection").description("Corpus projection verification (plan/11 P17; receipts on stdout, diagnostics on stderr)");
  proj.command("pair-assemble").description("Assemble the C08 conformance pair from this repository")
    .requiredOption("--spec <path>", "Path to the pair-set JSON")
    .requiredOption("--pin <path>", "Path to the authored backend template JSON")
    .requiredOption("--out <path>", "New output directory")
    .action(async (opts: { spec: string; pin: string; out: string }) => {
      const { assemblePair } = await import("./pair-assembly.js");
      await assemblePair({ root: process.cwd(), ...opts });
    });
  proj.command("verify").description("Verify a sealed corpus release against its build receipt and source plan")
    .argument("<manifest>", "Path to release/manifest.json")
    .option("--source-plan <path>", "Path to the committed source plan JSON")
    .action(async (manifest: string, opts: { sourcePlan?: string }) => { emitCommandResult(await runVerify({ manifestPath: manifest, sourcePlanPath: opts.sourcePlan })); });
  proj.command("verify-split").description("Evaluate split and rights of a corpus release against its source plan")
    .argument("<plan>", "Path to the committed source plan JSON")
    .argument("<manifest>", "Path to release/manifest.json")
    .option("--policy <path>", "GraphLM's versioned boilerplate-policy JSON {schema,policyId,version}: its exact bytes are digested, and it is required")
    .action(async (plan: string, manifest: string, opts: { policy?: string }) => { emitCommandResult(await runVerifySplit({ planPath: plan, manifestPath: manifest, policyPath: opts.policy })); });
  proj.command("paired-handoff").description("Verify a paired A/B corpus handoff over two sealed-side JSON documents and the backend template pin")
    .argument("<a>", "Path to side A JSON {manifest,tables}")
    .argument("<b>", "Path to side B JSON, same shape")
    .option("--pin <path>", "Path to the backend template pin JSON").option("--kit <path>", "Path to the corpus kit (defaults to ENGRAM_CORPUS_KIT)")
    .option("--entry-subject <id>", "Subject of the entry calls assertion")
    .option("--entry-object <id>", "Object of the entry calls assertion")
    .option("--withdraw-side <side>", "Side whose backend support is withdrawn (a|b)")
    .option("--withdraw-assertion <id>", "Assertion ID withdrawn on that side")
    .action(async (a: string, b: string, opts: { pin?: string; kit?: string; entrySubject?: string; entryObject?: string; withdrawSide?: string; withdrawAssertion?: string }) => {
      const r = await runPairedHandoff({ ...opts, aPath: a, bPath: b, pinPath: opts.pin, kitPath: opts.kit });
      process.stdout.write(`${JSON.stringify(r)}\n`);
      const diagnostics = r.body["diagnostics"]; if (Array.isArray(diagnostics)) for (const d of diagnostics) console.error(String(d));
      if (r.exitCode !== 0) process.exitCode = r.exitCode;
    });
}
