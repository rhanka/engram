import os from "node:os";
import type { Command } from "commander";

export function registerLegacyStateCommand(program: Command): void {
  program
    .command("migrate-state")
    .description("Plan or apply an Engram state and integration migration")
    .option("--root <path>", "Workspace root", ".")
    .option("--dry-run", "Print the migration plan without writing files")
    .option("--apply", "Apply the verified migration and retain a dated backup (Linux with Perl)")
    .option("--user", "Include Engram state and integrations in the user home directory")
    .option("--json", "Print JSON output")
    .action(async (opts) => {
      const { migrateLegacyState, legacyMigrationToText } = await import("./migrate-state.js");
      if (opts.apply && opts.dryRun) throw new Error("Choose either --apply or --dry-run.");
      const result = migrateLegacyState({
        root: opts.root,
        apply: opts.apply,
        userDirectory: opts.user ? os.homedir() : undefined,
      });
      console.log(opts.json ? JSON.stringify(result, null, 2) : legacyMigrationToText(result));
    });
}
