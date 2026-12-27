// Names and format recognizers used only by the legacy state converter.
export const stateNames = [".graphify", "graphify-out"];
export const currentStateName = ".engram";
export const workingName = /^\.graphify_/;
export const workingTarget = ".engram_";
export const configNames = ["graphify.yaml", "graphify.yml", ".graphifyignore"];
export const assistantFiles = [
  ".cursor/rules/graphify.mdc",
  ".agents/rules/graphify.md",
  ".agents/workflows/graphify.md",
  ".opencode/plugins/graphify.js",
  ".kiro/steering/graphify.md",
  ".gemini/commands/graphify.toml",
];
export const assistantSkillDirs = [
  ".claude/skills", ".agents/skills", ".codex/skills", ".config/opencode/skills",
  ".opencode/skills", ".copilot/skills", ".claw/skills", ".factory/skills",
  ".trae/skills", ".kiro/skills", ".hermes/skills", ".gemini/config/skills", "skills",
];
export const oldName = "graphify";
export const newName = "engram";

export const markdownFiles = [
  "AGENTS.md", "CLAUDE.md", "GEMINI.md", "CONVENTIONS.md", ".claude/CLAUDE.md",
  ".gemini/GEMINI.md", ".codex/AGENTS.md",
];
export const assistantJsonFiles = [
  ".gemini/settings.json", ".claude/settings.json", ".codex/hooks.json",
  ".opencode/opencode.json", ".config/opencode/opencode.json", ".mcp.json",
];
export const assistantTomlFiles = [".codex/config.toml"];
export const hookFiles = ["post-commit", "post-checkout", "post-merge", "post-rewrite"];
export const extraHookFiles = ["reference-transaction", "commit-msg", "pre-commit"];
export const hookBlock = /^([ \t]*# graphify-[\w-]*[- \t])(start)[ \t]*\r?\n[\s\S]*?^\1end[ \t]*(?=\r?$)/gm;
export const hookMarker = /^[ \t]*# (graphify|engram)-[\w-]*[- \t](?:start|end)[ \t]*$/m;
export const legacyHookCommand = /\b(?:npx\s+)?(?:graphify|engram)\s+hook-(?:check|rebuild|mark-stale)\b|(?:knowledge graph|cached graph context).*\bgraphify\b|\bgraphify\b.*(?:knowledge graph|cached graph context)/i;
export const markdownSection = /^#{1,2} graphify[ \t]*\r?\n[\s\S]*?(?=^#{1,2} |(?![\s\S]))/gm;
export const currentMarkdownSection = /^#{1,2} engram[ \t]*\r?$/m;
export const gitDriverHeader = /^([ \t]*\[[ \t]*merge[ \t]+)"graphify-json"([ \t]*\][^\r\n]*)/gim;
export const currentGitDriverHeader = /^[ \t]*\[[ \t]*merge[ \t]+"engram-json"[ \t]*\]/im;
export const gitDriverCommand = /^(\s*driver\s*=\s*"?)(?:graphify|engram) merge-driver %O %A %B("?[ \t]*\r?)$/m;
export const gitDriverLabel = /^[ \t]*name[ \t]*=[ \t]*"?graphify graph\.json merge driver"?[ \t]*\r?$/im;
export const gitAttribute = /^(\.graphify|graphify-out|\.engram)\/graph\.json[ \t]+merge=(?:graphify|engram)-json(?=\s|$)/;
export const currentGitAttribute = ".engram/graph.json merge=engram-json";
export const oldGitAttribute = /(?:\.graphify|graphify-out)\/|merge=graphify-json/;
export const legacyEnv = new RegExp("\\b(?:GRAPHIFY_[A-Z][A-Z0-9_]*|RUN_MISTRAL_OCR_UAT|RUN_DIRECT_LLM_UAT|DIRECT_LLM_PROVIDER|PACKED_SKIP_BUILD)\\b", "g");
export const legacyShell = /\bgraphify\b/i;
export const jsonKeyNames = new Map([
  ["graphify_source_url", "engram_source_url"],
  ["graphify_source_file", "engram_source_file"],
  ["graphify_conversion", "engram_conversion"],
  ["graphifyignore_patterns", "engramignore_patterns"],
]);
const schemaId = /^graphify(_[\w-]+_v\d+|\.[\w-]+\/v\d+)$/;
const legacyStatePath = /(^|[\\/])(?:\.graphify|graphify-out)(?=[\\/]|$)/g;
const legacyConfigPath = /(^|[\\/])(?:graphify\.ya?ml|\.graphifyignore)(?=[\\/]|$)/g;

export function stateReference(value: string): string {
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(value)) return value;
  return value.replace(legacyStatePath, "$1.engram")
    .replace(legacyConfigPath, (match) => match.replace(oldName, newName))
    .replace(/(^|[\\/])\.graphify_/g, "$1.engram_");
}

export function persistedValue(value: string): string {
  return value.replace(schemaId, "engram$1").replace(/^graphify:\/\//, "engram://");
}

export function installedText(value: string): string {
  return value.replace(/\bgraphify-out\b/g, currentStateName)
    .replace(/\.graphifyignore\b/g, ".engramignore")
    .replace(/\.graphify_(?=\w)/g, workingTarget)
    .replace(new RegExp("\\bGRAPHIFY_(?:CHANGED|NO_BACKUP|CMD|LOG|CACHE_DIR)\\b", "g"), (name) => name.replace("GRAPHIFY", "ENGRAM"))
    .replace(/\bgraphify_(?=[a-z])/g, "engram_")
    .replace(/\bGraphifyPlugin\b/g, "EngramPlugin")
    .replace(/\bgraphify\b/gi, (name) => name[0] === "G" ? "Engram" : newName);
}

export const databaseNotes = [
  "External Neo4j: migrate GraphifyMeta to EngramMeta and validate namespace metadata and graph counts.",
  "External Postgres: verify the configured schema, namespace and mirrors against the migrated local state.",
  "External Spanner: migrate graphify_nodes, graphify_edges, graphify_meta and the graphify property graph to Engram names and validate counts and metadata.",
];
