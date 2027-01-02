import { basename, dirname, extname, relative } from "node:path";
import { resolvePdfArtifactOrigin } from "./converted-provenance.js";
import { attributeDeclarations } from "./communication/attributes.js";
import { registrySeedNodeId } from "./registry-node-id.js";
import { normalizeForMatch } from "./source-grounding.js";

import type {
  Extraction,
  NormalizedOntologyProfile,
  NormalizedProjectConfig,
  OntologyAttributes,
  RegistryRecord,
} from "./types.js";
import type { OntologyDiscoverySample } from "./ontology-discovery.js";
import type { AnnotationAuthorityProfile } from "./annotation-authority/profile.js";

export interface ProfilePromptState {
  profile: NormalizedOntologyProfile;
  projectConfig?: NormalizedProjectConfig;
  registries?: Record<string, RegistryRecord[]>;
}

export interface ProfilePromptOptions {
  maxRegistrySamplesPerRegistry?: number;
}

export interface ProfilePromptChunk {
  filePath: string;
  fileType: string;
  text?: string;
}

function sampleLimit(options: ProfilePromptOptions): number {
  return Math.max(0, options.maxRegistrySamplesPerRegistry ?? 3);
}

function rel(config: NormalizedProjectConfig, path: string): string {
  const value = relative(config.configDir, path).replace(/\\/g, "/");
  return value || ".";
}

function attributeLines(attributes?: OntologyAttributes): string[] {
  return Object.entries(attributeDeclarations(attributes)).map(([name, declaration]) =>
    `  - ${name}: ${JSON.stringify(declaration)}`,
  );
}

function nodeTypeSection(profile: NormalizedOntologyProfile): string {
  const lines = Object.entries(profile.node_types).flatMap(([nodeType, spec]) => {
    const details = [
      spec.registry ? `registry=${spec.registry}` : "",
      spec.source_backed ? "source_backed=true" : "",
      spec.status_policy ? `status_policy=${spec.status_policy}` : "",
      spec.aliases?.length ? `aliases=${spec.aliases.join(", ")}` : "",
    ].filter(Boolean);
    return [`- ${nodeType}${details.length ? ` (${details.join(", ")})` : ""}${spec.definition ? `: ${spec.definition}` : ""}`,
      ...attributeLines(spec.attributes)];
  });
  return ["## Allowed node types", ...lines].join("\n");
}

function relationTypeSection(profile: NormalizedOntologyProfile): string {
  const lines = Object.entries(profile.relation_types).flatMap(([relation, spec]) => [
    `- ${relation}: ${spec.source_types.join(" | ")} -> ${spec.target_types.join(" | ")}${spec.description ? `. ${spec.description}` : ""}`,
    ...attributeLines(spec.attributes),
  ]);
  return ["## Allowed relation types", ...lines].join("\n");
}

function relationMetadataSection(profile: NormalizedOntologyProfile): string {
  const lines = [
    "## Relation metadata",
    "- Profile edges may include generic metadata: review_status, assertion_basis, derivation_method, evidence_refs, confidence_handle, provenance_handle.",
  ];
  for (const [relation, spec] of Object.entries(profile.relation_types)) {
    const details = [
      spec.requires_evidence ? "requires_evidence=true" : "",
      spec.assertion_basis.length > 0 ? `assertion_basis=${spec.assertion_basis.join(", ")}` : "",
      spec.derivation_methods.length > 0 ? `derivation_methods=${spec.derivation_methods.join(", ")}` : "",
    ].filter(Boolean);
    if (details.length > 0) {
      lines.push(`- ${relation}: ${details.join(", ")}`);
    }
  }
  return lines.join("\n");
}

function registrySection(state: ProfilePromptState, options: ProfilePromptOptions, chunkText: string): string {
  const limit = sampleLimit(options);
  const normalizedText = normalizeForMatch(chunkText);
  const lines = ["## Registry matching rules"];
  for (const [registryId, registrySpec] of Object.entries(state.profile.registries)) {
    const records = state.registries?.[registryId] ?? [];
    lines.push(`- ${registryId}: ${records.length} records, node_type=${registrySpec.node_type}`);
    let matching = records;
    if (normalizedText && records.length > limit) {
      matching = records.filter((record) => [record.label, ...record.aliases].some((label) => {
        const name = normalizeForMatch(label);
        return name !== "" && normalizedText.includes(name);
      }));
    } else if (!normalizedText && options.maxRegistrySamplesPerRegistry !== undefined) {
      matching = records.slice(0, limit);
    }
    for (const record of matching) {
      const aliases = record.aliases.length > 0 ? ` aliases=${record.aliases.join(", ")}` : "";
      const catalogue = record.partition ? ` catalogue=${record.partition}` : "";
      lines.push(`  - ${record.id}: ${record.label}${aliases} node_id=${registrySeedNodeId(record.registryId, record.id)}${catalogue}`);
    }
  }
  lines.push("- Link registry-backed nodes with registry_id and registry_record_id when a match is available.");
  lines.push("- Use the registry node_id for a matched node or as an edge endpoint, even when the chunk does not repeat the node.");
  lines.push("- Do not invent registry matches; use needs_review when evidence is insufficient.");
  return lines.join("\n");
}

function citationSection(profile: NormalizedOntologyProfile): string {
  return [
    "## Citation policy",
    `- minimum_granularity: ${profile.citation_policy.minimum_granularity}`,
    `- require_source_file: ${profile.citation_policy.require_source_file}`,
    `- allow_bbox: ${profile.citation_policy.allow_bbox}`,
  ].join("\n");
}

function hardeningSection(profile: NormalizedOntologyProfile): string {
  const lines = [
    "## Status and hardening rules",
    `- allowed_statuses: ${profile.hardening.statuses.join(", ")}`,
    `- default_status: ${profile.hardening.default_status}`,
    `- promotion_requires: ${profile.hardening.promotion_requires.join(", ") || "none"}`,
  ];
  if (profile.hardening.status_transitions.length > 0) {
    lines.push("- Status transitions:");
    for (const transition of profile.hardening.status_transitions) {
      const requires = transition.requires.length > 0 ? ` requires=${transition.requires.join(", ")}` : "";
      lines.push(`  - ${transition.from_statuses.join(" | ")} -> ${transition.to_statuses.join(" | ")}${requires}`);
    }
  }
  return lines.join("\n");
}

function inferencePolicySection(profile: NormalizedOntologyProfile): string {
  return [
    "## Inferred relation policy",
    `- allow_inferred_relations: ${profile.inference_policy.allow_inferred_relations}`,
    `- allowed_relation_types: ${profile.inference_policy.allowed_relation_types.join(", ") || "none"}`,
    `- require_evidence_refs: ${profile.inference_policy.require_evidence_refs}`,
  ].join("\n");
}

function evidenceRequirementsSection(profile: NormalizedOntologyProfile): string {
  return [
    "## Evidence requirements",
    `- require_evidence_refs: ${profile.evidence_policy.require_evidence_refs}`,
    `- min_refs: ${profile.evidence_policy.min_refs}`,
    `- node_types: ${profile.evidence_policy.node_types.join(", ") || "all profile nodes when required by policy"}`,
    `- relation_types: ${profile.evidence_policy.relation_types.join(", ") || "all profile relations when required by policy"}`,
  ].join("\n");
}

function inputHintsSection(state: ProfilePromptState): string {
  const config = state.projectConfig;
  if (!config) return ["## Configured input hints", "- No project config was provided."].join("\n");
  return [
    "## Configured input hints",
    `- corpus: ${config.inputs.corpus.map((path) => rel(config, path)).join(", ") || "none"}`,
    `- generated: ${config.inputs.generated.map((path) => rel(config, path)).join(", ") || "none"}`,
    `- excluded: ${config.inputs.exclude.map((path) => rel(config, path)).join(", ") || "none"}`,
  ].join("\n");
}

function schemaSection(): string {
  return [
    "## JSON Extraction output schema",
    "- Return one JSON object with keys: nodes, edges, hyperedges, input_tokens, output_tokens.",
    "- nodes require: id, label, file_type, source_file.",
    "- profile nodes should include: node_type, status, review_status, citations, evidence_refs, attributes, and registry identifiers when matched.",
    "- edges require: source, target, relation, confidence, source_file.",
    "- profile edges should include citations, status, review_status, assertion_basis, derivation_method, evidence_refs, and attributes.",
    "- Set node_type and relation to the exact names listed in the allowed node and relation sections. Match each relation's source and target types.",
    '- Citation shape for a paginated source: `"citations": [{"source_file": "manual.pdf", "page": 2}]`. Use the actual source and page for each node and edge.',
    "- attributes is a JSON object keyed by declared attribute names. Include values supported by the source.",
    "- Optional profile v2 records: canonical_entities, mentions, occurrences, evidence, mappings.",
  ].join("\n");
}

function genericSafetySection(): string {
  return [
    "## Generic product boundary",
    "- Do not invent customer, partner, project, proprietary ontology, or private domain content.",
    "- Use only the configured generic profile, registries, and evidence in the current chunk.",
    "- Keep examples synthetic and product-generic.",
  ].join("\n");
}

function chunkGuidance(fileType: string): string {
  if (fileType === "image") {
    return [
      "## Image guidance",
      "- extract depicted figures and visual evidence only when visible.",
      "- cite the image file and available bounding boxes when present.",
    ].join("\n");
  }
  if (fileType === "paper") {
    return [
      "## Paper guidance",
      "- extract methods, procedures, cited components, tools, figures, and explicit relationships.",
      "- preserve page-level citations when available.",
    ].join("\n");
  }
  return [
    "## Document guidance",
    "- extract procedures, processes, components, tools, and cited evidence.",
    "- prefer explicit source text over inference; use AMBIGUOUS for weak evidence.",
  ].join("\n");
}

export function annotationClaimPrompt(authority?: AnnotationAuthorityProfile): string[] {
  return authority === undefined ? [] : [
    "## Annotation claims",
    "Keep separate copies when passages state different values. Cite each copy and fill fields only when stated.",
    "Use node_type for a declared node type and relation for a declared relation type.",
    ...Object.entries(authority.claim_kinds).map(([id, kind]) =>
      `- ${id} (${kind.on}): ${[kind.value ?? "target", ...Object.values(kind.fields), ...kind.qualifiers].join(", ")}`),
    "",
  ];
}

export function buildProfileExtractionPrompt(
  state: ProfilePromptState,
  options: ProfilePromptOptions = {},
  chunkText = "",
): string {
  return [
    `# Engram Ontology Dataprep Extraction Prompt`,
    ``,
    `Profile: ${state.profile.id} ${state.profile.version}`,
    `Profile hash: ${state.profile.profile_hash}`,
    ``,
    nodeTypeSection(state.profile),
    ``,
    relationTypeSection(state.profile),
    ``,
    relationMetadataSection(state.profile),
    ``,
    registrySection(state, options, chunkText),
    ``,
    citationSection(state.profile),
    ``,
    hardeningSection(state.profile),
    ``,
    inferencePolicySection(state.profile),
    ``,
    evidenceRequirementsSection(state.profile),
    ``,
    inputHintsSection(state),
    ``,
    schemaSection(),
    ``,
    ...annotationClaimPrompt(state.profile.annotation_authority),
    genericSafetySection(),
  ].join("\n");
}

export function buildProfileChunkPrompt(
  state: ProfilePromptState,
  chunk: ProfilePromptChunk,
  options: ProfilePromptOptions = {},
): string {
  const profilePath = state.profile.sourcePath;
  const root = state.projectConfig?.configDir ?? (profilePath ? dirname(profilePath) : undefined);
  const origin = resolvePdfArtifactOrigin(chunk.filePath, root);
  const pdf = origin?.original ?? (chunk.fileType === "paper" && /\.pdf$/i.test(chunk.filePath) ? chunk.filePath : undefined);
  const stem = pdf && basename(pdf, extname(pdf)).normalize("NFKC").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "");
  return [
    buildProfileExtractionPrompt(state, options, chunk.text),
    ``,
    `# Current Chunk`,
    `File: ${chunk.filePath}`,
    `Chunk type: ${chunk.fileType}`,
    ...(pdf ? [
      `Original PDF: ${pdf}`,
      `PDF node ID prefix: ${JSON.stringify((stem || "pdf") + "_")}`,
      "Use this prefix and the same normalized entity label for non-registry IDs in the text and drawings.",
      "Keep the artifact path in source_file on facts and citations to preserve each piece of evidence and allow per-file caching.",
      origin?.page ? `Cite original PDF page ${origin.page} (modality: pdf) for the drawing.`
        : "For citations, cite the numbered page shown by the engram-page marker when available, otherwise cite the section when available.",
    ] : []),
    ``,
    chunkGuidance(chunk.fileType),
    ``,
    `## Chunk content`,
    chunk.text ?? "",
  ].join("\n");
}

export function buildProfileValidationPrompt(
  state: ProfilePromptState,
  extraction: Extraction,
  options: ProfilePromptOptions = {},
): string {
  return [
    `# Engram Profile Validation Prompt`,
    ``,
    `Validate this Engram Extraction against the ontology dataprep profile.`,
    `First apply the base Engram Extraction schema.`,
    `Then apply profile-aware node_type, relation, citation, status, and registry rules.`,
    ``,
    buildProfileExtractionPrompt(state, options),
    ``,
    `# Extraction To Validate`,
    JSON.stringify(extraction, null, 2),
  ].join("\n");
}

export function buildProfileDiscoveryPrompt(
  state: ProfilePromptState,
  sample: OntologyDiscoverySample,
  options: ProfilePromptOptions = {},
): string {
  return [
    "# Engram Ontology Discovery Prompt",
    "",
    "Review the synthetic, project-local discovery sample and propose generic ontology profile improvements only when evidence supports them.",
    "Do not edit profile files. Return proposals as JSON only.",
    "",
    buildProfileExtractionPrompt(state, options),
    "",
    "## Discovery Output Contract",
    "- Return one JSON object with schema `engram_ontology_discovery_proposals_v1`.",
    "- Preserve profile_hash and sample_hash exactly.",
    "- proposals[] items require: id, kind, action, path, evidence_refs, confidence, rationale.",
    "- Allowed proposal kinds: node_type, relation_type, registry_binding, hardening_rule.",
    "- Allowed actions: add, update, remove.",
    "- Every proposal stays reviewable; Engram will emit a diff and wait for user approval before any apply step.",
    "- Do not invent customer, partner, project, proprietary ontology, or private domain examples.",
    "",
    "## Expected JSON Skeleton",
    JSON.stringify({
      schema: "engram_ontology_discovery_proposals_v1",
      profile_hash: sample.profile_hash,
      sample_hash: sample.sample_hash,
      generated_by: { mode: "assistant" },
      proposals: [],
    }, null, 2),
    "",
    "## Discovery Sample",
    JSON.stringify(sample, null, 2),
  ].join("\n");
}
