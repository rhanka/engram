import type { Command } from "commander";

export function registerDocumentCommands(program: Command): void {
  program.command("document")
    .description("Work with long-document sources")
    .command("check")
    .description("Validate a document-long/0.1.0 volume")
    .argument("<volume.json>", "volume manifest")
    .option("--other-volume <volume.json>", "validate targets against an additional volume manifest (repeatable)",
      (value: string, files: string[]) => [...files, value], [])
    .action(async (file: string, options: { otherVolume: string[] }) => {
      const { checkVolumeFile } = await import("./checker.js");
      const result = checkVolumeFile(file, options.otherVolume);
      for (const { id, code, message } of result.errors) console.error(`${id} [${code}] ${message}`);
      for (const { id, code, message } of result.unresolvedReferences) console.error(`${id} [${code}] ${message}`);
      console.log(`Sections outside all reading paths: ${result.uncoveredSections.join(", ") || "none"}`);
      console.log(`Inherited trace entries: ${result.inheritedTraces}. Cross-references: ${result.crossReferences}.`);
      console.log(`Legacy choices without IDs: ${result.legacyOptionsWithoutIds}.`);
      console.log(`Document check: ${result.errors.length} error(s).`);
      process.exitCode = result.errors.length ? 1 : 0;
    });
}
