// Names and format recognizers used by the legacy state converter and migration checks.
export const legacyOutputName = "graphify-out";
export const legacyStateName = ".graphify";
export const stateNames = [legacyStateName, legacyOutputName];
export const currentStateName = ".engram";
export const pendingMigrationName = ".engram-migration-pending";
export const preparingPrefix = ".engram-migration-preparing-";
export const backupPrefix = ".engram-migration-backup-";

export function isMigrationDirectory(name: string): boolean {
  return name === pendingMigrationName || name.startsWith(preparingPrefix) || name.startsWith(backupPrefix);
}
export const rootStateFiles = ["graph.json", "flows.json", "scene.json", "bundle.json", "detect.json"];
export const legacyWorkingPrefix = ".graphify_";
export const workingName = new RegExp("^\\." + legacyWorkingPrefix.slice(1), "i");
export const workingTarget = ".engram_";
export const legacyRootConfigNames = ["graphify.yaml", "graphify.yml"] as const;
export const legacyIgnoreName = ".graphifyignore";
export const configNames = [...legacyRootConfigNames, legacyIgnoreName];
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
export const legacySpannerNames = {
  node: "graphify_nodes",
  edge: "graphify_edges",
  meta: "graphify_meta",
  propertyGraph: "graphify",
} as const;
export const legacyNeo4jMetaLabel = "GraphifyMeta";
export { legacyStudioBundleKey } from "./studio-bundle-key.js";
export const oldName = "graphify";
export const newName = "engram";
const legacyEnvPrefix = oldName.toUpperCase() + "_";

export function replacementEnvironmentName(key: string): string | undefined {
  const name = key.toUpperCase();
  if (name.startsWith(legacyEnvPrefix)) {
    return newName.toUpperCase() + "_" + name.slice(legacyEnvPrefix.length);
  }
  return undefined;
}

export const markdownFiles = [
  "AGENTS.md", "CLAUDE.md", "GEMINI.md", "CONVENTIONS.md", ".github/copilot-instructions.md", ".claude/CLAUDE.md",
  ".gemini/GEMINI.md", ".codex/AGENTS.md",
];
export const assistantJsonFiles = [
  ".gemini/settings.json", ".claude/settings.json", ".codex/hooks.json",
  ".opencode/opencode.json", ".config/opencode/opencode.json", "opencode.json", ".mcp.json",
];
export const assistantTomlFiles = [".codex/config.toml"];
export const hookFiles = ["post-commit", "post-checkout", "post-merge", "post-rewrite"];
export const extraHookFiles = ["reference-transaction", "commit-msg", "pre-commit"];
export const hookBlock = /^([ \t]*# graphify-[\w-]*[- \t])(start)[ \t]*\r?\n[\s\S]*?^\1end[ \t]*(?=\r?$)/gm;
export const hookMarker = /^[ \t]*# (graphify|engram)-[\w-]*[- \t](?:start|end)[ \t]*$/m;
export const markdownSection = /^#{1,2} graphify[ \t]*\r?\n[\s\S]*?(?=^#{1,2} |(?![\s\S]))/gm;
export const legacyMarkdownHeading = /^ {0,3}#{1,6}[ \t]+graphify(?:[ \t]+#+)?[ \t]*\r?$/gim;
export const currentMarkdownSection = /^ {0,3}#{1,6}[ \t]+engram(?:[ \t]+#+)?[ \t]*\r?$/im;
export const gitDriverHeader = /^([ \t]*\[[ \t]*merge[ \t]+)"graphify-json"([ \t]*\][^\r\n]*)/gim;
export const currentGitDriverHeader = /^[ \t]*\[[ \t]*merge(?:[ \t]+"engram-json"|\.engram-json)[ \t]*\]/im;
export const gitDriverCommand = /^(\s*driver\s*=\s*"?)(?:graphify|engram) merge-driver %O %A %B("?[ \t]*\r?)$/m;
export const gitDriverLabel = /^[ \t]*name[ \t]*=[ \t]*"?graphify graph\.json merge driver"?[ \t]*\r?$/im;
export const gitAttribute = /^(\.graphify|graphify-out|\.engram)\/graph\.json[ \t]+merge=(?:graphify|engram)-json(?=\s|$)/;
export const currentGitAttribute = ".engram/graph.json merge=engram-json";
export const oldGitAttribute = /(?:\.graphify|graphify-out)\/|merge=graphify-json/;
export const legacyEnvironmentNames = new Set([
  "GRAPHIFY_ALLOW_LOCAL_PROVIDERS", "GRAPHIFY_CACHE_DIR", "GRAPHIFY_CHANGED", "GRAPHIFY_CMD",
  "GRAPHIFY_FAST_LAYOUT", "GRAPHIFY_FFMPEG_BIN", "GRAPHIFY_GATE", "GRAPHIFY_GOOGLE_WORKSPACE",
  "GRAPHIFY_LAYOUT", "GRAPHIFY_LOG", "GRAPHIFY_MAX_OUTPUT_TOKENS", "GRAPHIFY_NEO4J_DATABASE",
  "GRAPHIFY_NEO4J_PASSWORD", "GRAPHIFY_NEO4J_URI", "GRAPHIFY_NEO4J_USER", "GRAPHIFY_NO_BACKUP",
  "GRAPHIFY_PDF_OCR", "GRAPHIFY_PDF_OCR_MODEL", "GRAPHIFY_POSTGRES_SCHEMA", "GRAPHIFY_POSTGRES_SSL",
  "GRAPHIFY_POSTGRES_URL", "GRAPHIFY_SPANNER_DATABASE", "GRAPHIFY_SPANNER_INSTANCE",
  "GRAPHIFY_SPANNER_PROJECT", "GRAPHIFY_STALE_REASON", "GRAPHIFY_STORE", "GRAPHIFY_STUDIO_SINGLEFILE",
  "GRAPHIFY_WHISPER_BEAM_SIZE", "GRAPHIFY_WHISPER_CACHE_DIR", "GRAPHIFY_WHISPER_COMPUTE_TYPE",
  "GRAPHIFY_WHISPER_DEVICE", "GRAPHIFY_WHISPER_DEVICE_INDEX", "GRAPHIFY_WHISPER_LANGUAGE",
  "GRAPHIFY_WHISPER_MODEL", "GRAPHIFY_WHISPER_MODEL_DIR", "GRAPHIFY_WHISPER_MODEL_ID",
  "GRAPHIFY_WHISPER_MODEL_REVISION", "GRAPHIFY_WHISPER_PROMPT", "GRAPHIFY_WHISPER_VAD_FILTER",
  "RUN_MISTRAL_OCR_UAT", "RUN_DIRECT_LLM_UAT", "DIRECT_LLM_PROVIDER", "PACKED_SKIP_BUILD",
]);
export const legacyShell = /\bgraphify\b/i;
export const legacyIgnoreCountKey = "graphifyignore_patterns";
export const ignoreCountKey = "engramignore_patterns";
export const statePathKeys = new Set([
  "path", "paths", "file", "files", "dir", "root", "source", "output", "state_dir", "output_dir",
  "source_file", "graphify_source_file", "engram_source_file", "graph_path", "graph_file",
  ignoreCountKey, legacyIgnoreCountKey, "rules_path", "labels_path",
]);
export const legacyImageRoutingSchemas = new Map([
  ["graphify_image_routing_rules_v1", "engram_image_routing_rules_v1"],
  ["graphify_image_routing_labels_v1", "engram_image_routing_labels_v1"],
]);
export const legacyProvenanceKeys = new Map([
  ["graphify_source_url", "engram_source_url"],
  ["graphify_source_file", "engram_source_file"],
  ["graphify_conversion", "engram_conversion"],
]);
export const jsonKeyNames = new Map([
  ...legacyProvenanceKeys,
  [legacyIgnoreCountKey, ignoreCountKey],
]);
const legacySchemaId = /^graphify(?:_.+_v\d+|\.[\w-]+\/v\d+)$/i;
const convertibleSchemaIds = new Map([
  ["graphify_graph_v1", "engram_graph_v1"],
  ["graphify_citation_evidence_v1", "engram_citation_evidence_v1"],
  ...legacyImageRoutingSchemas,
]);
const retainedSchemaSuffixes = [
  "_entity_normalizer_v1",
  "_wiki_description_v1",
  "_wiki_description_index_v1",
  "_typed_linking_gold_v1",
  "_ontology_discovery_proposals_v1",
  "_ontology_profile_diff_v1",
  "_citation_extraction_contract_v1",
  "_all_extracted_entity_citations_v1",
  "_resolved_target_v1",
  "_ontology_patch_v1",
  "_ontology_outputs_v1",
  "_ontology_citations_v1",
  "_ontology_reconciliation_candidates_v1",
  "_ontology_reconciliation_candidates_response_v1",
  "_ontology_class_hierarchies_v1",
  "_ontology_hierarchies_v1",
  "_scene_hierarchies_v1",
  "_cited_source_provenance_v1",
  "_search_index_v1",
  "_extraction_v1",
];
const retainedCurrentSchemas = new Set(retainedSchemaSuffixes.map((suffix) => newName + suffix));
const retainedLegacyIdentity = /^(?:graphify-(?:git|gh|conversations)\/|graphify-memory(?:[/:]|$)|registry:graphify-assertions$)/i;
const legacyStatePath = /(^|[\\/])(?:\.graphify|graphify-out)(?=[\\/]|$)/g;
const legacyConfigPath = /(^|[\\/])(?:graphify\.ya?ml|\.graphifyignore)(?=[\\/]|$)/gi;

export const slashPath = (value: string): string => value.replaceAll("\\", "/");

export function stateDirectoryReference(value: string): string {
  return isLocalStateReference(value) ? value.replace(legacyStatePath, "$1.engram") : value;
}

function isLocalStateReference(value: string): boolean {
  const driveAbsolute = /^[a-z]:[/\\](?![/\\])/i.test(value);
  return !/[$%]/.test(value) && (driveAbsolute || !/^(?:[a-z][a-z\d+.-]*:|[/\\]{2})/i.test(value));
}

export function stateReference(value: string): string {
  if (!isLocalStateReference(value)) return value;
  return value.replace(legacyStatePath, "$1.engram")
    .replace(legacyConfigPath, (match) => match.toLowerCase().replace(oldName, newName))
    .replace(/(^|[\\/])\.graphify_/gi, "$1.engram_");
}

export function requiresSchemaReview(value: string, hasLegacyReference: boolean): boolean {
  return (retainedCurrentSchemas.has(value.toLowerCase()) &&
    (hasLegacyReference || !retainedCurrentSchemas.has(value))) || retainedLegacyIdentity.test(value) ||
    (legacySchemaId.test(value) && !convertibleSchemaIds.has(value));
}

export function persistedValue(value: string): string {
  return convertibleSchemaIds.get(value) ?? value;
}

// Called only for byte-verified installer templates. Preserve URI and environment tokens.
export function generatedReplacement(value: string): string {
  return value.replace(/(?:[a-z][a-z\d+.-]*:\/\/|mailto:)[^\s`"'<>)]+|\bGRAPHIFY_[A-Z0-9_]+\b|\bgraphify-out\b|\.graphifyignore\b|\.graphify_(?=\w)|\bgraphify_(?=[a-z])|\bGraphifyPlugin\b|\bgraphify\b/gi, (token) => {
    if (token.includes(":") || token.startsWith("GRAPHIFY_")) return token;
    if (token === "graphify-out") return currentStateName;
    if (token === "GraphifyPlugin") return "EngramPlugin";
    return token.replace(/graphify/i, token.startsWith("G") ? "Engram" : newName);
  });
}

export const geminiMcpEntry = {
  command: oldName,
  args: ["serve", ".graphify/graph.json"],
  trust: false,
  description: "graphify knowledge graph MCP server",
};
export const earlyGeminiMcpEntry = { ...geminiMcpEntry, args: ["serve", legacyOutputName + "/graph.json"] };
export const codexHookCommand = "graphify hook-check";
export const openCodePlugin = ".opencode/plugins/graphify.js";
export const openCodePluginTarget = ".opencode/plugins/engram.js";
export const openCodeConfig = ".opencode/opencode.json";
export const skillVersionFile = ".graphify_version";
export const generatedSkillVersion = "0.18.0";

export const databaseNotes = [
  `External Neo4j: copy ${legacyNeo4jMetaLabel} to EngramMeta and validate namespace metadata and counts. See docs/operations/storage-name-migration.md.`,
  "External Postgres: verify the configured schema, namespace and mirrors against the migrated local state.",
  `External Spanner: copy ${legacySpannerNames.node}, ${legacySpannerNames.edge}, and ${legacySpannerNames.meta} to a current database and create the Engram property graph. See docs/operations/storage-name-migration.md.`,
];

// Exact installer output from 0ec9b8714 (CLI) and 99bf6f0ad (Git hooks).
export const generatedAssistantFiles = {
  ".cursor/rules/graphify.mdc": "29bb08b42bb039d5e951de4d281cb57ae64787b17e9668fed348852c19aa054b",
  ".agents/rules/graphify.md": "a8b1e5b0e70eef7942553e538a569bfcd537d062c84cd3dc2752fe81b9adb7eb",
  ".agents/workflows/graphify.md": "9271b63a0d9407d1bdddfee9cd5958ef649b055811e88eeb65fe1fabb481f2cc",
  ".opencode/plugins/graphify.js": "3a9601721b79b1a9285358d4b4bcd54907e73ad6e4286d09572eaae73e14db18",
  ".kiro/steering/graphify.md": "1f78a36c954f13089e550f272e90361126258bd304eb8f7b9e828b5a9382c7fc"
} as const;
// skill.md, Codex, OpenCode, Claw, Droid, Trae, Kiro, Windows, and rendered Aider.
export const generatedSkills = [
  "d5ba95cea2deec173d423d969869954608f378ef0c92024481575e6fc2dfd88f",
  "539ca579ebd64bce32995392ff312beae8ade520c2ff070385fa88946833feed",
  "7727f8b4ecff0fab87bb87901d027332d8e6e89108977a40f4fb2e1cadfe0be3",
  "688e4a4f1598b8be3baba8be34730bb481eb574b5660598ba59500a4d33c3df8",
  "c862190034a4abc014eec9ae69b94adabe475df4fde91e5a0a7decc22ca6ed19",
  "3189533bb80ec7440e23106470aea47d1d3e536e7153d8b857fe43601aae7fed",
  "6e12fb5b1f618253c607473b1bbbf40fd412235c47cebb2e4d84f27a24f74a89",
  "34aa83784d9788fe4a7798e8f687d5de5ae7062f72ca204f2e15dbd0aecedf50",
  "708b2da9e27a186d6281bd2e7fe68fcc3464916b3c21731ea8c2dbc72aeb211f"
] as const;
export const generatedMarkdown = [
  "f1be5e5f09d062050620b191f9fc33a6337407c9e69d0107a3609e2e412b8e35",
  "80b02e17ac0037db5f4137067260deb768732422f608a2def642816ca6cebe87",
  "7d5c4a3ccfa994f5921ccc37476205fcfcf5a909675c0cfef5f0519dc5e45da7",
  "e5d0768b7153e800f063bc7c58409ddbc287c5b25fcb4a9a597d032b3da99b64",
  "8e5929afea55ad5f14aa940d29bd79610747f0d2a0d323a2541f3d8540e519e2"
] as const;
export const generatedGitHooks = [
  "694860dd0c2b04374c98ba29174cd2ac2a380e68e6844c5dc25226fb9a66d831",
  "e62b2b87707b94c895b37a854fbf30b5b5a0f7edd0562faac230098a9f4aa4fd",
  "5472757d6875d124f54406ea928acd0dd9e4cb5626c8a8e372fce70d6f13dd57",
  "8d4903f6edf4d9fcdc327e0ffa5acd259c5e86d65ee1a31265ae418ce544c06a"
] as const;
export const generatedClaudeCommands = [
  [
    "Bash",
    "47cd8d6bff3a50a6e75ba119e76c196b8867fde3e0c911871a0632c6bb20c851"
  ],
  [
    "Read|Glob",
    "3c4f534c05f64ab00ad38305875005b1dc26d9bafd191cbb4dc97ec89f427d53"
  ]
] as const;

export const legacyMergeConfigPrefix = "merge.graphify-json.";
export const currentMergeConfigPrefix = "merge.engram-json.";
