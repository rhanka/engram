import { opendirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { unknownOntologyProfileKeys } from "./metamodel/semver-gate.js";
import { bindOntologyProfile, normalizeOntologyProfile, parseOntologyProfile } from "./ontology-profile.js";
import { loadProfileRegistries, readRegistryRows, registryRecordsToExtraction } from "./profile-registry.js";
import { isRecord } from "./profile-validate.js";
import { normalizeProjectConfig, parseProjectConfig } from "./project-config.js";
import { registrySeedNodeId } from "./registry-node-id.js";
import type { GraphEdge, NormalizedOntologyProfile, NormalizedProjectConfig, RegistryRecord } from "./types.js";

type KeyMap = { readonly [key: string]: true | KeyMap | [KeyMap] };

const LINK_END = { registry: true, column: true } as const;
const PROJECT_KEYS: KeyMap = {
  version: true,
  quality: true,
  ontology: { name: true, label: true },
  profile: { path: true },
  inputs: {
    corpus: true, scope: true, registries: true, generated: true, exclude: true,
    links: [{ source: true, relation: true, from: LINK_END, to: LINK_END }],
  },
  dataprep: {
    pdf_ocr: true, prefer_ocr_markdown: true, use_extracted_pdf_images: true,
    full_page_screenshot_vision: true, citation_minimum: true, preserve_source_structure: true,
    image_analysis: {
      enabled: true, mode: true, artifact_source: true, caption_schema: true, routing_profile: true,
      primary_model: true, deep_model: true, max_markdown_context_chars: true,
      calibration: { rules_path: true, labels_path: true },
      batch: { completion_window: true, output_dir: true },
    },
  },
  llm_execution: {
    mode: true, provider: true, text_json: { model: true },
    vision_json: { primary_model: true, deep_model: true },
    batch: { provider: true, completion_window: true }, mesh: { adapter: true },
  },
  outputs: {
    state_dir: true, write_wiki: true, write_profile_report: true,
    ontology: { reconciliation: { decisions_path: true, patches_path: true } },
  },
  storage: {
    mirrors: [{
      backend: true, uri: true, user: true, database: true, project: true, instance: true,
      mode: true, namespace: true, autoPush: true, schema: true, ssl: true, citySlug: true,
      embedding: { provider: true, model: true, dimension: true },
    }],
  },
  app_context: true, // Checked by validateProjectConfig.
};

function unknownProjectKeys(value: unknown, keys: KeyMap, path = ""): string[] {
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([key, entry]) => {
    const child = path ? `${path}.${key}` : key;
    if (!Object.hasOwn(keys, key)) return [child];
    const schema = keys[key];
    if (schema === true || schema === undefined) return [];
    if (Array.isArray(schema)) {
      return Array.isArray(entry)
        ? entry.flatMap((item, index) => unknownProjectKeys(item, schema[0], `${child}[${index}]`))
        : [];
    }
    return unknownProjectKeys(entry, schema, child);
  });
}

function inputError(field: string, path: string, error: unknown): Error {
  const detail = error instanceof Error ? error.message : String(error);
  return new Error(`${field}: cannot open ${path}: ${detail}`, { cause: error });
}

function requireColumns(columns: ReadonlySet<string>, required: Record<string, string>, source: string): void {
  for (const [field, column] of Object.entries(required)) {
    if (!columns.has(column)) throw new Error(`${field} column ${column} does not exist in ${source}`);
  }
}

function requiredName(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} must be a non-empty string`);
  return value.trim();
}

type Table = ReturnType<typeof readRegistryRows>;
type LinkEnd = { registry: string; column: string };
type LinkTable = { path: string; relation: string; from: LinkEnd; to: LinkEnd; hierarchy?: boolean };

function readLinkTables(
  links: unknown,
  projectConfig: NormalizedProjectConfig,
  profile: NormalizedOntologyProfile,
  tables: ReadonlyMap<string, Table>,
): LinkTable[] {
  if (links === undefined) return [];
  if (!Array.isArray(links)) throw new Error("inputs.links must be a list of link tables");
  return links.map((link, index) => {
    const field = `inputs.links[${index}]`;
    if (!isRecord(link)) throw new Error(`${field} must be a link table declaration`);
    const source = requiredName(link.source, `${field}.source`);
    const path = Object.hasOwn(projectConfig.inputs.registrySources, source)
      ? projectConfig.inputs.registrySources[source] : undefined;
    if (!path) throw new Error(`${field}.source ${source} is not declared in inputs.registries`);
    const relation = requiredName(link.relation, `${field}.relation`);
    if (!Object.hasOwn(profile.relation_types, relation)) {
      throw new Error(`${field}.relation ${relation} is not declared in the ontology profile`);
    }
    const readEnd = (end: "from" | "to"): LinkEnd => {
      const endpoint = link[end];
      if (!isRecord(endpoint)) throw new Error(`${field}.${end} must describe a registry column`);
      const registry = requiredName(endpoint.registry, `${field}.${end}.registry`);
      if (!Object.hasOwn(profile.registries, registry)) {
        throw new Error(`${field}.${end}.registry ${registry} is not declared in the ontology profile`);
      }
      const column = requiredName(endpoint.column, `${field}.${end}.column`);
      requireColumns(tables.get(path)!.columns, { [`${field}.${end}.column`]: column }, path);
      return { registry, column };
    };
    return { path, relation, from: readEnd("from"), to: readEnd("to") };
  });
}

function compileRegistryLinks(
  links: LinkTable[], profile: NormalizedOntologyProfile, registries: Record<string, RegistryRecord[]>,
  tables: ReadonlyMap<string, Table>, ontologyName: string,
): GraphEdge[] {
  const recordsById = new Map(Object.entries(registries).map(([registry, records]) => [
    registry, new Map(records.map((record) => [record.id, record])),
  ]));
  const hierarchies = Object.values(profile.hierarchies).map((spec): LinkTable => ({
    path: profile.registries[spec.registry]!.bound_source_path!, relation: spec.relation_type,
    from: { registry: spec.registry, column: spec.parent_column },
    to: { registry: spec.registry, column: spec.child_column }, hierarchy: true,
  }));
  const edges: GraphEdge[] = [];
  for (const { path, from, to, relation, hierarchy } of [...links, ...hierarchies]) {
    const spec = profile.relation_types[relation]!;
    const fromRecords = recordsById.get(from.registry)!;
    const toRecords = recordsById.get(to.registry)!;
    const fromPath = profile.registries[from.registry]!.bound_source_path!;
    const hasOwner = !hierarchy && tables.get(fromPath)!.columns.has("described_by");
    if (hasOwner && !ontologyName) {
      throw new Error(`ontology.name is required to scope inputs.links using described_by in ${fromPath}`);
    }
    for (const [index, row] of tables.get(path)!.rows.entries()) {
      const fromId = String(row[from.column] ?? "").trim();
      const toId = String(row[to.column] ?? "").trim();
      if (!fromId || !toId || (hierarchy && fromId === toId)) continue;
      const location = `row ${index + (/\.csv$/i.test(path) ? 2 : 1)}`;
      const source = fromRecords.get(fromId);
      const target = toRecords.get(toId);
      if (!source || !target) {
        throw new Error(`${path} ${location}: ${relation} references unknown record ${!source ? `${from.registry}:${fromId}` : `${to.registry}:${toId}`}`);
      }
      if (!spec.source_types.includes(source.nodeType) || !spec.target_types.includes(target.nodeType)) {
        throw new Error(`${path} ${location}: ${relation} does not allow ${source.nodeType} → ${target.nodeType}`);
      }
      if (hasOwner && String(source.raw.described_by ?? "").trim() !== ontologyName) continue;
      if (!hierarchy && relation === "corresponds-to" && source.partition && source.partition === target.partition) continue;
      edges.push({
        source: registrySeedNodeId(from.registry, fromId), target: registrySeedNodeId(to.registry, toId),
        relation, confidence: "EXTRACTED", derivation_method: "registry", source_file: path, source_location: location,
        citations: [{ source_file: path, paragraph_id: location }],
      });
    }
  }
  return edges;
}

function validateRegistryColumns(
  profile: NormalizedOntologyProfile,
  tables: ReadonlyMap<string, ReturnType<typeof readRegistryRows>>,
): void {
  for (const [id, spec] of Object.entries(profile.registries)) {
    const path = spec.bound_source_path!;
    const field = `registries.${id}`;
    const required = {
      [`${field}.id_column`]: spec.id_column,
      [`${field}.label_column`]: spec.label_column,
      ...(spec.partition_column ? { [`${field}.partition_column`]: spec.partition_column } : {}),
      ...Object.fromEntries(spec.alias_columns.map((column, index) => [`${field}.alias_columns[${index}]`, column])),
    };
    requireColumns(tables.get(path)!.columns, required, path);
  }
  for (const [id, spec] of Object.entries(profile.hierarchies)) {
    const path = profile.registries[spec.registry]!.bound_source_path!;
    requireColumns(tables.get(path)!.columns, {
      [`hierarchies.${id}.parent_column`]: spec.parent_column,
      [`hierarchies.${id}.child_column`]: spec.child_column,
    }, path);
  }
}

function validateSeedIds(registries: Record<string, RegistryRecord[]>): void {
  const seen = new Map<string, RegistryRecord>();
  for (const records of Object.values(registries)) {
    for (const record of records) {
      const seed = registrySeedNodeId(record.registryId, record.id);
      const previous = seen.get(seed);
      if (previous) {
        throw new Error(
          `Registry records ${previous.id} (registries.${previous.registryId}, ${previous.sourceFile}) and ` +
          `${record.id} (registries.${record.registryId}, ${record.sourceFile}) give the same node id ${seed}`,
        );
      }
      seen.set(seed, record);
    }
  }
}

export async function preflightConfiguredProfile(
  configPath: string,
  root: string,
  profilePath?: string,
  { validationOnly = false } = {},
) {
  const config = parseProjectConfig(readFileSync(configPath, "utf8"), configPath);
  const configuredProfile = profilePath ?? config.profile?.path;
  const sourcePath = typeof configuredProfile === "string" && configuredProfile.trim()
    ? resolve(profilePath === undefined ? dirname(configPath) : ".", configuredProfile)
    : undefined;
  const authored = sourcePath
    ? parseOntologyProfile(readFileSync(sourcePath, "utf8"), sourcePath)
    : undefined;

  const unknownKeys = [
    ...unknownProjectKeys(config, PROJECT_KEYS).map((key) => `${configPath}: unknown key ${key}`),
    ...unknownOntologyProfileKeys(authored).map((key) => `${sourcePath}: unknown key ${key}`),
  ];
  if (authored?.metamodel_version !== undefined && unknownKeys.length > 0) {
    throw new Error(unknownKeys.join("\n"));
  }
  if (!validationOnly) {
    for (const warning of unknownKeys) console.warn(`Warning: ${warning}`);
    if (config.dataprep?.citation_minimum !== undefined) {
      console.warn(`Warning: ${configPath}: dataprep.citation_minimum has no effect on profile validation. Use citation_policy.minimum_granularity in the ontology profile.`);
    }
  }

  const projectConfig = normalizeProjectConfig(config, configPath);
  if (!authored || !sourcePath) throw new Error("profile.path is required");
  const profile = bindOntologyProfile(normalizeOntologyProfile(authored, sourcePath), projectConfig);

  for (const kind of ["corpus", "generated", "registries"] as const) {
    for (const [index, path] of (config.inputs?.[kind] ?? []).entries()) requiredName(path, `inputs.${kind}[${index}]`);
  }
  const missingGeneratedRoots = new Set<string>();
  for (const kind of validationOnly ? [] : ["corpus", "generated"] as const) {
    for (const [index, path] of projectConfig.inputs[kind].entries()) {
      try {
        opendirSync(path).closeSync();
      } catch (error) {
        if (kind === "generated" && (error as NodeJS.ErrnoException).code === "ENOENT") {
          missingGeneratedRoots.add(path);
          continue;
        }
        throw inputError(`inputs.${kind}[${index}]`, path, error);
      }
    }
  }
  const tables = new Map<string, ReturnType<typeof readRegistryRows>>();
  for (const [index, path] of projectConfig.inputs.registries.entries()) {
    if (tables.has(path)) continue;
    try {
      tables.set(path, readRegistryRows(path));
    } catch (error) {
      throw inputError(`inputs.registries[${index}]`, path, error);
    }
  }
  validateRegistryColumns(profile, tables);
  const inputs: unknown = config.inputs;
  const links = readLinkTables(isRecord(inputs) ? inputs.links : undefined, projectConfig, profile, tables);

  const allowCollision = profile.annotation_authority
    ? (await import("./annotation-authority/identities.js"))
      .collisionDecider(profile, root, projectConfig.inputs.registrySources)
    : undefined;
  const registries = loadProfileRegistries(profile, allowCollision, (path) => tables.get(path)!);
  validateSeedIds(registries);
  const registryExtraction = registryRecordsToExtraction(registries, profile);
  const ontology = "ontology" in config ? config.ontology : undefined;
  const ontologyName = isRecord(ontology) && typeof ontology.name === "string" ? ontology.name.trim() : "";
  if (ontologyName) {
    for (const node of registryExtraction.nodes) {
      if (isRecord(node.raw) && Object.hasOwn(node.raw, "described_by")) {
        node.registry_owned = String(node.raw.described_by ?? "").trim() === ontologyName;
      }
    }
  }
  registryExtraction.edges = compileRegistryLinks(links, profile, registries, tables, ontologyName);
  return { projectConfig, profile, registries, registryExtraction, missingGeneratedRoots };
}
