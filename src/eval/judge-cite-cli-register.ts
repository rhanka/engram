// EM-J3b/L08b split (SPEC s11; NOTE-D-L08 s1): the smallest commander
// registration for `engram judge run`. src/cli.ts calls this once; the async
// action only forwards commander options to runJudgeCiteCli. Handler
// refusals propagate as coded errors (the bin exits non-zero); a
// non-discovery cap-stop exits non-zero after the evidence files exist,
// via process.exit(1).
import type { Command } from "commander";
import { runJudgeCiteCli, type JudgeCiteCliDeps } from "./judge-cite-cli.js";
import { runJudgeExtCli } from "./judge-ext-seq.js";

interface JudgeRunOptions {
  readonly partition: string;
  readonly bundle: string;
  readonly payload?: string;
  readonly config: string;
  readonly out: string;
  readonly runRef: string;
}

/** Register `engram judge run --partition <discovery|dev> ...` (test requires EM-T2). */
export function registerJudgeCommands(program: Command, deps?: JudgeCiteCliDeps): void {
  const judge = program.command("judge").description("Judge passes (the only model-calling CLI family, SPEC s10)");
  judge.command("ext-run").description("Run a sequential v1.1 judge pass")
    .requiredOption("--judge-type <type>", "J-ABSENCE, J-EQUIV or J-CLASS")
    .requiredOption("--input <bundle>", "Extension input bundle directory")
    .requiredOption("--catalog <file>", "Versioned judge catalog JSON")
    .requiredOption("--entry <id>", "Pinned catalog entry ID")
    .requiredOption("--out <file>", "Verdict JSONL path")
    .action(async (opts: Parameters<typeof runJudgeExtCli>[0]) => runJudgeExtCli(opts));
  judge
    .command("run")
    .description("Run a J-CITE judge pass on discovery or dev (test requires EM-T2; sealed requires EM-J3c)")
    .requiredOption("--partition <partition>", "Judge partition: discovery or dev")
    .requiredOption("--bundle <file>", "Citation bundle manifest JSON file")
    .option("--payload <file>", "Bulk payload JSON file (payloadRef bundles only)")
    .requiredOption("--config <file>", "Judge run config JSON (trio, budget, partitions, binding, digests)")
    .requiredOption("--out <dir>", "Fresh output directory for judge evidence files")
    .requiredOption("--run-ref <id>", "Run reference stamped on every judge record")
    .action(async (opts: JudgeRunOptions) => {
      const outcome = await runJudgeCiteCli({
        partition: opts.partition,
        bundlePath: opts.bundle,
        payloadPath: opts.payload,
        configPath: opts.config,
        outDir: opts.out,
        runRef: opts.runRef,
      }, deps);
      console.log(`judge run ${outcome.partition}/${outcome.claimLevel}: ${outcome.primaryFilePath}`);
      console.log(`judge run tie-break: ${outcome.tieBreakFilePath}`);
      console.log(`judge run manifest: ${outcome.manifestFilePath}`);
      if (outcome.exitCode !== 0) {
        console.error("judge run: tie-break budget cap stopped on a non-discovery partition; exiting non-zero");
        process.exit(outcome.exitCode);
      }
    });
}
