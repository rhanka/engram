import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runConfiguredDataprep, type ConfiguredDataprepOptions } from "./configured-dataprep.js";
import { resolvePdfArtifactOrigin } from "./converted-provenance.js";
import { readPdfPageCount } from "./pdf-preflight.js";
import { buildProfileExtractionPrompt } from "./profile-prompts.js";
import { discoverProjectConfig, parseProjectConfig } from "./project-config.js";
import type { DetectionResult } from "./types.js";

const SOURCE_TYPES = ["document", "paper", "image", "video"] as const;
const INLINE_SOURCE_LIMIT = 200;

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

const PATH_CONTROL = /[\x00-\x1f\x7f\u0085\u2028\u2029]/;

function inlineCode(text: string): string {
  const fence = "`".repeat(1 + Math.max(0, ...[...text.matchAll(/\x60+/g)].map(([run]) => run.length)));
  if (/^`|`$/.test(text) || (/^ | $/.test(text) && /[^ ]/.test(text))) text = ` ${text} `;
  return fence + text + fence;
}

export function formatAssistantPath(path: string, markdown = false): string {
  if (!PATH_CONTROL.test(path)) return markdown ? inlineCode(path) : path;
  const json = JSON.stringify(path).replace(/[\x7f\u0085\u2028\u2029]/g, (char) =>
    "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"),
  );
  return `${markdown ? inlineCode(json) : json} (JSON-encoded path)`;
}

const displayPath = (path: string) => formatAssistantPath(path, true);

function quoteArgument(path: string): string {
  const lineBreak = /[\r\n\u0085\u2028\u2029]/g;
  const multiline = lineBreak.test(path);
  if (process.platform === "win32") {
    const escaped = path.replaceAll("'", "''").replace(lineBreak, (char) => "'+[char]" + char.charCodeAt(0) + "+'");
    return multiline ? "('" + escaped + "')" : "'" + escaped + "'";
  }
  if (multiline) {
    const escaped = path.replace(/[\\']/g, "\\$&").replace(lineBreak, (char) =>
      "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"),
    );
    return "$'" + escaped + "'";
  }
  return "'" + path.replaceAll("'", "'\\''") + "'";
}

function markdownPages(file: string): string[] {
  try {
    const pages = [...readFileSync(file, "utf8").matchAll(/^<!-- engram-page: (\d+) -->\s*$/gm)]
      .map((match) => Number(match[1])).sort((a, b) => a - b);
    const ranges: Array<[number, number]> = [];
    for (const page of new Set(pages)) {
      const last = ranges.at(-1);
      if (last && page === last[1] + 1) last[1] = page;
      else ranges.push([page, page]);
    }
    return ranges.map(([first, last]) => first === last ? String(first) : `${first}–${last}`);
  } catch {
    return [];
  }
}

async function pdfPages(file: string): Promise<number> {
  try {
    const count = readPdfPageCount(file);
    if (count !== undefined) return count;
    const { getDocumentProxy } = await import("unpdf");
    const document = await getDocumentProxy(new Uint8Array(readFileSync(file)));
    try {
      return document.numPages;
    } finally {
      await document.destroy();
    }
  } catch {
    return 0;
  }
}

async function sourceAssignments(root: string, files: DetectionResult["files"], fullListPath: string): Promise<string[]> {
  const assignments: string[] = [];
  const nextFiles = (type: typeof SOURCE_TYPES[number]) => (files[type] ?? []).slice(0, INLINE_SOURCE_LIMIT - assignments.length);
  for (const file of nextFiles("document")) {
    const pages = /\.md$/i.test(file) ? markdownPages(file) : [];
    assignments.push(`- ${displayPath(file)} (text${pages.length ? `, pages ${pages.join(", ")}` : ", whole file"})`);
  }
  for (const file of nextFiles("paper")) {
    const pageCount = await pdfPages(file);
    const pages = pageCount === 1 ? "page 1" : pageCount > 1 ? `pages 1–${pageCount}` : "all pages (page count unavailable)";
    assignments.push(`- ${displayPath(file)} (PDF, ${pages})`);
  }
  for (const file of nextFiles("image")) {
    const origin = resolvePdfArtifactOrigin(file, root);
    const page = origin?.page ? `page ${origin.page} of ${displayPath(origin.original)}` : "page 1";
    assignments.push(`- ${displayPath(file)} (image, ${page})`);
  }
  for (const file of nextFiles("video")) {
    assignments.push(`- ${displayPath(file)} (media, read directly when available)`);
  }
  const total = SOURCE_TYPES.reduce((sum, type) => sum + (files[type]?.length ?? 0), 0);
  if (total > INLINE_SOURCE_LIMIT) {
    assignments.unshift(`Showing the first ${INLINE_SOURCE_LIMIT} of ${total} sources. Read the full list at ${displayPath(fullListPath)}.`, "");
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
  const assignments = await sourceAssignments(root, semanticDetection.files, paths.profile.semanticDetection);
  const validationCommand = "engram profile validate-extraction" +
    ` --profile-state ${quoteArgument(paths.profile.state)} --input ${quoteArgument(paths.scratch.semantic)}`;
  const transcriptNote = (semanticDetection.files.video?.length ?? 0) > 0
    ? [`No transcript was prepared. If you cannot read media directly, ask the caller to run ${inlineCode(
      `engram profile dataprep ${quoteArgument(root)} --out-dir ${quoteArgument(paths.stateDir)}`,
    )} to generate transcripts.`]
    : [];
  const instructions = [
    "# Engram assistant extraction instructions",
    "",
    `Profile: ${profile.id} ${profile.version}`,
    "",
    `Read the prepared profile prompt at ${displayPath(promptPath)} and follow its extraction contract.`,
    "",
    "For each node and edge, cite the evidence in citations[].source_file and give its page when the source is paginated.",
    "Use the exact node_type and relation names from the profile and match each relation's source and target types.",
    '- Citation example: `"citations": [{"source_file": "manual.pdf", "page": 2}]`. Use the actual source and page.',
    "Use the most precise available source location for unpaginated evidence.",
    "",
    "## Source fragments and pages",
    "Read images and PDF pages directly when your session can view them.",
    "Use OCR only when direct reading is unavailable and you need a text fallback.",
    ...transcriptNote,
    "",
    ...assignments,
    "",
    `Save the JSON to ${displayPath(paths.scratch.semantic)}. If you cannot write a file, return the JSON for the caller to save.`,
    `Validate the saved JSON in ${process.platform === "win32" ? "PowerShell" : "Bash"}.`,
    "",
    inlineCode(validationCommand),
    "",
  ].join("\n");
  writeFileSync(instructionsPath, instructions, "utf8");
  return instructionsPath;
}
