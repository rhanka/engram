import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runConfiguredDataprep, type ConfiguredDataprepOptions } from "./configured-dataprep.js";
import { buildProfileExtractionPrompt } from "./profile-prompts.js";
import { discoverProjectConfig, parseProjectConfig } from "./project-config.js";

export function discoverAssistantProfileConfig(root: string): string | undefined {
  const { path } = discoverProjectConfig(root);
  if (!path) return undefined;
  const config = parseProjectConfig(readFileSync(path, "utf8"), path);
  return config.profile?.path?.trim() ? path : undefined;
}

function quoteArgument(path: string): string {
  return process.platform === "win32"
    ? "'" + path.replaceAll("'", "''") + "'"
    : "'" + path.replaceAll("'", "'\\''") + "'";
}

export async function prepareProfileAssistantExtraction(
  root: string,
  options: Pick<ConfiguredDataprepOptions, "configPath" | "stateDir" | "scopeOptions">,
): Promise<string> {
  const { paths, profile, projectConfig, registries, semanticDetection } = await runConfiguredDataprep(root, {
    ...options,
    semanticPrepare: async (detection) => ({ detection, transcriptPaths: [], pdfArtifacts: [], prompt: "" }),
  });
  const instructionsDir = join(paths.stateDir, "scratch");
  mkdirSync(instructionsDir, { recursive: true });
  const instructionsPath = join(instructionsDir, "assistant-extract-instructions.md");
  const promptPath = join(paths.profile.dir, "profile-prompt.md");
  writeFileSync(promptPath, buildProfileExtractionPrompt({ profile, projectConfig, registries }), "utf8");
  const sourceFiles = ["document", "paper", "image", "video"].flatMap((type) => semanticDetection.files[type] ?? []);
  const validationCommand = "engram profile validate-extraction" +
    ` --profile-state ${quoteArgument(paths.profile.state)} --input ${quoteArgument(paths.scratch.semantic)}`;
  writeFileSync(instructionsPath, [
    "# Engram assistant extraction instructions",
    "",
    `Profile: ${profile.id} ${profile.version}`,
    "",
    `Read the prepared profile prompt at \`${promptPath}\` and follow its extraction contract.`,
    "",
    "For each node and edge, cite the evidence in citations[].source_file and give its page when the source is paginated.",
    "Use the most precise available source location for unpaginated evidence.",
    "",
    "## Source files",
    ...sourceFiles.map((file) => `- ${file}`),
    "",
    `Save the JSON to \`${paths.scratch.semantic}\`. If you cannot write a file, return the JSON for the caller to save.`,
    "Validate the saved JSON with:",
    "",
    `\`${validationCommand}\``,
    "",
  ].join("\n"), "utf8");
  return instructionsPath;
}
