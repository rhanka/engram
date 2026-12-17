// engram.sparx-verify/0.1 — `engram verify --against <file>` (D5, lot L7): a report on stdout and the
// exit code D5 fixes, 0 all present, 1 any missing/extra/hash-mismatch, 2 a refused or unreadable read.
// The wiring sits beside `archi-cli.ts`, not under `diagram-pivot/`, because the port's import guard
// forbids a `node:` surface and a bare specifier in that directory (gate-purity.test.ts).
import type { Command } from "commander";
import { invalid } from "./diagram-pivot/check-internal.js";
import { sparxIntegrityReport, type SparxVerifyReport } from "./diagram-pivot/sparx-carrier-verify.js";
import { verifySparxPath } from "./sparx-verify-read.js";

function against(path: string | undefined): SparxVerifyReport {
  return path === undefined
    ? sparxIntegrityReport("refused", [invalid("against", "--against <file> names the file to verify")])
    : verifySparxPath(path);
}

function emit(report: SparxVerifyReport): void {
  process.stdout.write(`${report.text}\n`);
  if (report.exitCode !== 0) process.exitCode = report.exitCode;
}

/** D5: the entry point is one command with one option, and its format is read from the file it is given. */
export function registerSparxVerifyCommands(program: Command): void {
  program.command("verify")
    .description("Verify a Sparx export against the reference-model carrier it embeds")
    .option("--against <file>", "Path to the XMI or OEF file to verify")
    .action((options: { against?: string }) => { emit(against(options.against)); });
}
