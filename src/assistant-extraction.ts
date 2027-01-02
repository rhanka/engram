import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runConfiguredDataprep, type ConfiguredDataprepOptions } from "./configured-dataprep.js";
import { resolvePdfArtifactOrigin } from "./converted-provenance.js";
import { extractPdfTextLayer, readPdfPageCount } from "./pdf-preflight.js";
import { buildProfileExtractionPrompt } from "./profile-prompts.js";
import { discoverProjectConfig, parseProjectConfig } from "./project-config.js";
import type { DetectionResult } from "./types.js";

export function discoverAssistantProfileConfig(root: string): string | undefined {
  const { path } = discoverProjectConfig(root);
  if (!path) return undefined;
  try {
    const config = parseProjectConfig(readFileSync(path, "utf8"), path);
    return typeof config.profile?.path === "string" && config.profile.path.trim() ? path : undefined;
  } catch {
    return undefined;
  }
}

function quoteArgument(path: string): string {
  return process.platform === "win32"
    ? "'" + path.replaceAll("'", "''") + "'"
    : "'" + path.replaceAll("'", "'\\''") + "'";
}

function markdownPages(file: string): string[] {
  try {
    return [...readFileSync(file, "utf8").matchAll(/^<!-- engram-page: (\d+) -->\s*$/gm)].map((match) => match[1]);
  } catch {
    return [];
  }
}

async function pdfPages(file: string): Promise<number> {
  try {
    return readPdfPageCount(file) ?? (await extractPdfTextLayer(file)).pageCount;
  } catch {
    return 0;
  }
}

async function sourceAssignments(root: string, files: DetectionResult["files"]): Promise<string[]> {
  const assignments: string[] = [];
  for (const file of files.document ?? []) {
    const pages = /\.md$/i.test(file) ? markdownPages(file) : [];
    assignments.push(`- ${file} (text${pages.length ? `, pages ${pages.join(", ")}` : ", whole file"})`);
  }
  for (const file of files.paper ?? []) {
    const pageCount = await pdfPages(file);
    const pages = pageCount === 1 ? "page 1" : pageCount > 1 ? `pages 1–${pageCount}` : "all pages (page count unavailable)";
    assignments.push(`- ${file} (PDF, ${pages})`);
  }
  for (const file of files.image ?? []) {
    const origin = resolvePdfArtifactOrigin(file, root);
    const page = origin?.page ? `page ${origin.page} of ${origin.original}` : "page 1";
    assignments.push(`- ${file} (image, ${page})`);
  }
  for (const file of files.video ?? []) {
    assignments.push(`- ${file} (media, use the transcript if direct reading is unavailable)`);
  }
  return assignments;
}

export async function prepareProfileAssistantExtraction(
  root: string,
  options: Pick<ConfiguredDataprepOptions, "configPath" | "stateDir" | "scopeOptions" | "extraExcludes">,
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
  const assignments = await sourceAssignments(root, semanticDetection.files);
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
    "Use the exact node_type and relation names from the profile and match each relation's source and target types.",
    '- Citation example: `"citations": [{"source_file": "manual.pdf", "page": 2}]`. Use the actual source and page.',
    "Use the most precise available source location for unpaginated evidence.",
    "",
    "## Source fragments and pages",
    "Read images and PDF pages directly when your session can view them.",
    "Use OCR only when direct reading is unavailable and you need a text fallback.",
    "",
    ...assignments,
    "",
    `Save the JSON to \`${paths.scratch.semantic}\`. If you cannot write a file, return the JSON for the caller to save.`,
    "Validate the saved JSON with:",
    "",
    `\`${validationCommand}\``,
    "",
  ].join("\n"), "utf8");
  return instructionsPath;
}
