// Names and format recognizers used only by the legacy state converter.
export const stateNames = [".engram", ".engram"];
export const currentStateName = ".engram";
export const workingName = /^\.engram_/;
export const workingTarget = ".engram_";
export const configNames = ["engram.yaml", "engram.yaml", ".engramignore"];
export const assistantFiles = [
  ".cursor/rules/engram.mdc",
  ".agents/rules/engram.md",
  ".agents/workflows/engram.md",
  ".opencode/plugins/engram.js",
  ".kiro/steering/engram.md",
  ".gemini/commands/engram.toml",
];
export const assistantSkillDirs = [
  ".claude/skills", ".agents/skills", ".codex/skills", ".config/opencode/skills",
  ".opencode/skills", ".copilot/skills", ".claw/skills", ".factory/skills",
  ".trae/skills", ".kiro/skills", ".hermes/skills", ".gemini/config/skills", "skills",
];
export const oldName = "engram";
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
export const hookBlock = /^([ \t]*# engram-[\w-]*[- \t])(start)[ \t]*\r?\n[\s\S]*?^\1end[ \t]*(?=\r?$)/gm;
export const hookMarker = /^[ \t]*# (engram|engram)-[\w-]*[- \t](?:start|end)[ \t]*$/m;
export const legacyHookCommand = /\b(?:npx\s+)?(?:engram|engram)\s+hook-(?:check|rebuild|mark-stale)\b|(?:knowledge graph|cached graph context).*\bengram\b|\bengram\b.*(?:knowledge graph|cached graph context)/i;
export const markdownSection = /^#{1,2} engram[ \t]*\r?\n[\s\S]*?(?=^#{1,2} |(?![\s\S]))/gm;
export const currentMarkdownSection = /^#{1,2} engram[ \t]*\r?$/m;
export const gitDriverHeader = /^([ \t]*\[[ \t]*merge[ \t]+)"engram-json"([ \t]*\][^\r\n]*)/gim;
export const currentGitDriverHeader = /^[ \t]*\[[ \t]*merge[ \t]+"engram-json"[ \t]*\]/im;
export const gitDriverCommand = /^(\s*driver\s*=\s*"?)(?:engram|engram) merge-driver %O %A %B("?[ \t]*\r?)$/m;
export const gitDriverLabel = /^[ \t]*name[ \t]*=[ \t]*"?engram graph\.json merge driver"?[ \t]*\r?$/im;
export const gitAttribute = /^(\.engram|.engram|\.engram)\/graph\.json[ \t]+merge=(?:engram|engram)-json(?=\s|$)/;
export const currentGitAttribute = ".engram/graph.json merge=engram-json";
export const oldGitAttribute = /(?:\.engram|.engram)\/|merge=engram-json/;
export const legacyEnv = new RegExp("\\b(?:ENGRAM_[A-Z][A-Z0-9_]*|RUN_MISTRAL_OCR_UAT|RUN_DIRECT_LLM_UAT|DIRECT_LLM_PROVIDER|PACKED_SKIP_BUILD)\\b", "g");
export const legacyShell = /\bengram\b/i;
export const jsonKeyNames = new Map([
  ["engram_source_url", "engram_source_url"],
  ["engram_source_file", "engram_source_file"],
  ["engram_conversion", "engram_conversion"],
  ["engramignore_patterns", "engramignore_patterns"],
]);
const schemaId = /^engram(_[\w-]+_v\d+|\.[\w-]+\/v\d+)$/;
const legacyStatePath = /(^|[\\/])(?:\.engram|.engram)(?=[\\/]|$)/g;
const legacyConfigPath = /(^|[\\/])(?:engram\.ya?ml|\.engramignore)(?=[\\/]|$)/g;

export function stateReference(value: string): string {
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(value)) return value;
  return value.replace(legacyStatePath, "$1.engram")
    .replace(legacyConfigPath, (match) => match.replace(oldName, newName))
    .replace(/(^|[\\/])\.engram_/g, "$1.engram_");
}

export function persistedValue(value: string): string {
  return value.replace(schemaId, "engram$1").replace(/^engram:\/\//, "engram://");
}

export function installedText(value: string): string {
  return value.replace(/\b.engram\b/g, currentStateName)
    .replace(/\.engramignore\b/g, ".engramignore")
    .replace(/\.engram_(?=\w)/g, workingTarget)
    .replace(new RegExp("\\bENGRAM_(?:CHANGED|NO_BACKUP|CMD|LOG|CACHE_DIR)\\b", "g"), (name) => name.replace("ENGRAM", "ENGRAM"))
    .replace(/\bengram_(?=[a-z])/g, "engram_")
    .replace(/\bEngramPlugin\b/g, "EngramPlugin")
    .replace(/\bengram\b/gi, (name) => name[0] === "G" ? "Engram" : newName);
}

export const databaseNotes = [
  "External Neo4j: migrate EngramMeta to EngramMeta and validate namespace metadata and graph counts.",
  "External Postgres: verify the configured schema, namespace and mirrors against the migrated local state.",
  "External Spanner: migrate engram_nodes, engram_edges, engram_meta and the engram property graph to Engram names and validate counts and metadata.",
];
