import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { isAlias, isMap, isScalar, isSeq, parseDocument, visit, type YAMLSeq } from "yaml";

import {
  codexHookCommand, currentGitAttribute, currentGitDriverHeader, currentMarkdownSection,
  earlyGeminiMcpEntry, geminiMcpEntry, generatedAssistantFiles, generatedClaudeCommands, generatedGitHooks, generatedMarkdown,
  generatedReferenceTransaction, installedMarkdownSection, migrateGeneratedTemplate, previousGeneratedGitHooks,
  generatedReplacement, generatedSkills, gitAttribute, gitDriverCommand, gitDriverHeader, gitDriverLabel,
  hookBlock, hookFiles, hookMarker, jsonKeyNames, legacyImageRoutingSchemas, legacyProvenanceKeys, legacyStudioBundleKey, legacyMarkdownHeading, markdownSection,
  ignoreCountKey, legacyIgnoreCountKey, newName, oldGitAttribute, oldName,
  openCodeConfig, openCodePlugin, openCodePluginTarget, persistedValue, requiresSchemaReview, slashPath, stateDirectoryReference, statePathKeys, stateReference,
} from "./legacy-state-names.js";

export type ContentKind = "state" | "yaml" | "ignore" | "assistant" | "markdown" |
  "converted-markdown" | "routing-schema" | "studio-html" | "client-json" | "client-toml" | "attributes" | "git-config" | "hook" | "reference-hook" | "copy";
type MigrationReport = (message: string, disposition?: "advisory") => void;

export function collision(location: string): never {
  throw new Error(`Migration collision at ${location}. Resolve the old and new entries before applying.`);
}

const templateDigest = (text: string) => createHash("sha256").update(text).digest("hex");
const matchesTemplate = (text: string, digests: readonly string[]) => digests.includes(templateDigest(text));
export const generatedSkill = (text: string) => matchesTemplate(text, generatedSkills);

const schemaKeys = new Set(["schema", "$schema", "schema_id", "schemaId", "contract"]);
const durableIdKeys = new Set([
  ...schemaKeys, "artifact_schema", "contract_id", "adapter_id", "adapter_version",
  "registry_id", "formula_ref", "tokenizer_version", "verifier_id", "transform_ref",
  "store_id", "producer", "normalizer", "id", "ref", "registry",
]);
const privateKeys = /^(?:auth|credentials|env|environment|headers|providers|secrets|tokens?)$/i;

// A custom identity may bind the path. The merger's own assertion key is
// derived from the endpoints and relation, and is not stored in link rows.
function hasStoredIdentity(value: unknown): boolean {
  if (value === null || typeof value !== "object") return false;
  return Object.entries(value).some(([key, member]) =>
    /(?:^|[_-])(?:id|key|digest|hash|checksum|fingerprint|signature)(?:$|[_-])/i.test(key.replace(/([a-z])([A-Z])/g, "$1_$2")) ||
    hasStoredIdentity(member));
}

function planLinkPathRenames(rows: YAMLSeq, location: string, report: (message: string) => void,
  edit: (node: unknown, value: string) => void): boolean {
  const paths = rows.items.flatMap((row, index) => {
    if (!isMap(row)) return [];
    const node = row.get("source_file", true);
    if (!isScalar(node) || typeof node.value !== "string") return [];
    return [{ row, index, node, original: node.value, target: stateDirectoryReference(node.value) }];
  });
  const targets = new Set(paths.filter(path => path.target !== path.original).map(path => path.target));
  const seen = new Map<string, { index: number; original: string }>();
  let safe = true;
  for (const { row, index, node, original, target } of paths) {
    if (!targets.has(target)) continue;
    const fields = row.toJSON();
    const renamed = JSON.stringify({ ...fields, source_file: target }, (_, value) =>
      value !== null && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
    const prior = seen.get(renamed);
    if (prior && prior.original !== original) {
      collision(`${location}[${prior.index}] (${JSON.stringify(prior.original)}) and ${location}[${index}] (${JSON.stringify(original)})`);
    }
    seen.set(renamed, { index, original });
    if (original === target) continue;
    if ((Array.isArray(fields.evidence_observations) && fields.evidence_observations.length > 0) || hasStoredIdentity(fields)) {
      report(`${location}[${index}]: verify captured evidence or stored identity before renaming source_file; preserve bytes`);
      safe = false;
    } else {
      edit(node, target);
    }
  }
  return safe;
}

function hasLegacyArtifactReference(document: ReturnType<typeof parseDocument>): boolean {
  let hasLegacyReference = false;
  visit(document, {
    Pair(_, { key, value }) {
      if (!isScalar(key) || typeof key.value !== "string") return;
      if (jsonKeyNames.has(key.value) || stateReference(key.value) !== key.value) hasLegacyReference = true;
      if (statePathKeys.has(key.value)) {
        const values = isSeq(value) ? value.items : [value];
        if (values.some((item) => isScalar(item) && typeof item.value === "string" &&
            stateReference(item.value) !== item.value)) hasLegacyReference = true;
      }
      if (durableIdKeys.has(key.value)) {
        const identity = isAlias(value) ? value.resolve(document) : value;
        if (isScalar(identity) && typeof identity.value === "string" &&
            identity.value.toLowerCase().includes(oldName)) hasLegacyReference = true;
      }
      if (hasLegacyReference) return visit.BREAK;
    },
  });
  return hasLegacyReference;
}

export function hasLegacyReference(text: string, kind: ContentKind): boolean {
  if (kind === "state" || kind === "yaml" || kind === "routing-schema") {
    const document = parseDocument(text);
    if (!document.errors.length) return hasLegacyArtifactReference(document);
  }
  return text.toLowerCase().includes(oldName);
}

function artifactReview(document: ReturnType<typeof parseDocument>): string | undefined {
  const hasLegacyReference = hasLegacyArtifactReference(document);
  let reason: string | undefined;
  visit(document, {
    Pair(_, { key, value }) {
      if (!isScalar(key) || typeof key.value !== "string") return;
      if ((durableIdKeys.has(key.value) && isAlias(value)) ||
          (key.value === "<<" && (isAlias(value) || isSeq(value)))) {
        reason = "aliased schema or identity";
      } else if (durableIdKeys.has(key.value) && isScalar(value) &&
                 typeof value.value === "string" && requiresSchemaReview(value.value, hasLegacyReference)) {
        reason = "durable or unclassified schema or identity";
      }
      if (reason) return visit.BREAK;
    },
  });
  return reason;
}
export function migrateJson(
  text: string, kind: "state" | "client-json", location: string, report: (message: string) => void,
  integrationPath?: string, movePlugin = false,
): string {
  integrationPath = integrationPath && slashPath(integrationPath);
  if (kind === "client-json" && !text.toLowerCase().includes(oldName)) return text;
  try {
    JSON.parse(text);
  } catch {
    report(`${location}: invalid JSON or JSON with comments; review manually`);
    return text;
  }
  const document = parseDocument(text, { schema: "json" });
  if (document.errors.length) {
    report(`${location}: JSON structure could not be safely edited; review manually`);
    return text;
  }

  // Edit selected tokens instead of serializing user-owned formatting and values.
  const edits = new Map<number, { end: number; replacement: string }>();
  function edit(node: unknown, value: string) {
    if (isScalar(node) && node.range && value !== node.value) {
      edits.set(node.range[0], { end: node.range[1], replacement: JSON.stringify(value) });
    }
  }

  if (kind === "state") {
    const linkRows = new Set<YAMLSeq>();
    let safe = true;
    for (const name of ["links", "edges"]) {
      const rows = document.get(name, true);
      if (!isSeq(rows)) continue;
      if (!planLinkPathRenames(rows, `${location}:${name}`, report, edit)) safe = false;
      linkRows.add(rows);
    }
    const review = artifactReview(document);
    if (review) {
      report(`${location}: ${review}; retain artifact bytes and review references`);
    }
    if (!safe || review) return text;

    // Releases that wrote both detection count keys stored the same number in each.
    const map = document.contents;
    const legacyCount = document.get(legacyIgnoreCountKey);
    const currentCount = document.get(ignoreCountKey);
    if (isMap(map) && map.has(legacyIgnoreCountKey) && map.has(ignoreCountKey)) {
      if (typeof legacyCount !== "number" || legacyCount !== currentCount) collision(`${location}:${ignoreCountKey}`);
      const index = map.items.findIndex(({ key }) => isScalar(key) && key.value === legacyIgnoreCountKey);
      const { key, value } = map.items[index]!;
      const next = map.items[index + 1]?.key;
      const previous = map.items[index - 1]?.value;
      if (!isScalar(key) || !key.range || !isScalar(value) || !value.range) collision(`${location}:${ignoreCountKey}`);
      if (isScalar(next) && next.range) {
        edits.set(key.range[0], { end: next.range[0], replacement: "" });
      } else if ((isScalar(previous) || isMap(previous) || isSeq(previous)) && previous.range) {
        edits.set(previous.range[1], { end: value.range[1], replacement: "" });
      } else collision(`${location}:${ignoreCountKey}`);
    }

    visit(document, {
      Pair(_, pair, ancestors) {
        if (isSeq(pair.value) && linkRows.has(pair.value)) return visit.SKIP;
        if (!isScalar(pair.key) || typeof pair.key.value !== "string") return;
        const key = pair.key.value;
        if (key === legacyIgnoreCountKey && ancestors.at(-1) === map && currentCount !== undefined) return;
        if (ancestors.some((node) => "key" in node && isScalar(node.key) && privateKeys.test(String(node.key.value)))) return;
        const replacement = jsonKeyNames.get(key);
        if (replacement) {
          const map = ancestors.at(-1);
          if (isMap(map) && map.has(replacement)) collision(`${location}:${replacement}`);
          edit(pair.key, replacement);
        }
        if (schemaKeys.has(key) && isScalar(pair.value) && typeof pair.value.value === "string") {
          edit(pair.value, persistedValue(pair.value.value));
        }
        if (statePathKeys.has(key)) {
          const values = isSeq(pair.value) ? pair.value.items : [pair.value];
          for (const node of values) {
            if (isScalar(node) && typeof node.value === "string") edit(node, stateReference(node.value));
          }
        }
      },
    });
  } else {
    for (const key of ["mcpServers", "mcp"]) {
      const map = document.get(key, true);
      if (!isMap(map) || !map.has(oldName)) continue;
      const entry = map.items.find((pair) => isScalar(pair.key) && pair.key.value === oldName)!;
      const value = entry.value;
      const output = isMap(value) ? value.toJSON() : undefined;
      // Both variants were written by installGeminiMcp (44b251536 and 0ec9b8714).
      const generated = integrationPath === ".gemini/settings.json" && key === "mcpServers" && (
        isDeepStrictEqual(output, geminiMcpEntry) ||
        isDeepStrictEqual(output, earlyGeminiMcpEntry)
      );
      if (!generated || !isMap(value)) {
        report(`${location}: review custom MCP entry ${key}.${oldName}`);
        continue;
      }
      if (map.has(newName)) collision(`${location}:${key}.${newName}`);
      edit(entry.key, newName);
      edit(value.get("command", true), newName);
      edit(value.getIn(["args", 1], true), ".engram/graph.json");
      edit(value.get("description", true), "engram knowledge graph MCP server");
    }

    const hooks = document.getIn(["hooks", "PreToolUse"], true);
    if (isSeq(hooks) && [".claude/settings.json", ".codex/hooks.json"].includes(integrationPath ?? "")) {
      for (const [index, entry] of hooks.items.entries()) {
        if (!isMap(entry)) continue;
        const value = entry.toJSON();
        const command = entry.getIn(["hooks", 0, "command"], true);
        if (!isScalar(command) || typeof command.value !== "string" || !command.value.includes(oldName)) continue;
        const expected = { matcher: value.matcher, hooks: [{ type: "command", command: command.value }] };
        const knownCommand = integrationPath === ".codex/hooks.json"
          ? value.matcher === "Bash" && command.value === codexHookCommand
          : generatedClaudeCommands.some(([matcher, hash]) =>
            value.matcher === matcher && templateDigest(command.value as string) === hash);
        if (knownCommand && isDeepStrictEqual(value, expected)) edit(command, migrateGeneratedTemplate(command.value));
        else report(`${location}: review custom assistant hook hooks.PreToolUse[${index}]`);
      }
    }
    const plugins = document.get("plugin", true);
    if (isSeq(plugins)) {
      // Update only the exact installer registration. Equivalent spellings
      // can still conflict with the replacement.
      const entries = plugins.items.filter((node) => isScalar(node) && node.value === openCodePlugin);
      if (entries.length) {
        if (integrationPath === openCodeConfig && movePlugin && entries.length === 1) {
          if (plugins.items.some((node) => isScalar(node) && typeof node.value === "string" &&
              slashPath(node.value) === openCodePluginTarget)) collision(location);
          edit(entries[0], openCodePluginTarget);
        } else {
          report(`${location}: review OpenCode plugin registration`);
        }
      }
    }

  }

  let output = text;
  for (const [start, { end, replacement }] of [...edits].sort(([a], [b]) => b - a)) {
    output = output.slice(0, start) + replacement + output.slice(end);
  }
  if (kind === "client-json" && output.toLowerCase().includes(oldName)) report(`${location}: review remaining legacy assistant references`);
  return output;
}

function migrateYaml(text: string, location: string, report: MigrationReport, stateDir?: string, routingOnly = false): string {
  let input = text;
  let source = parseDocument(input);
  if (source.errors.length) {
    report(`${location}: invalid YAML; verify state and batch output paths manually`);
    return text;
  }
  if (stateDir !== undefined && hasYamlIntegrityFields(source)) {
    report(`${location}: configuration contains integrity fields; retain its bytes and path`);
    return text;
  }
  const schema = source.get("schema");
  if (routingOnly || (typeof schema === "string" && schema.toLowerCase().startsWith(oldName))) {
    input = migrateRoutingSchema(text, location, report);
    if (input === text) return text;
    source = parseDocument(input);
    if (source.errors.length) {
      report(`${location}: invalid YAML after routing schema conversion; review manually`);
      return text;
    }
  } else {
    const review = artifactReview(source);
    if (review) {
      report(`${location}: ${review}; retain artifact bytes and review references`);
      return text;
    }
  }
  const edits: Array<{ start: number; end: number; replacement: string }> = [];
  visit(source, {
    Scalar(_, node, ancestors) {
      if (!node.range || typeof node.value !== "string" ||
          ancestors.some((ancestor) => "key" in ancestor && ancestor.key === node)) return;
      const pairs = ancestors.filter((ancestor) => "key" in ancestor);
      if (pairs.some((node) => "key" in node && isScalar(node.key) && privateKeys.test(String(node.key.value)))) return;
      const owner = pairs.at(-1);
      if (!owner || !("key" in owner) || !isScalar(owner.key) || !statePathKeys.has(String(owner.key.value))) return;
      const renamed = stateReference(node.value);
      if (renamed === node.value) return;
      const [start, end] = node.range;
      const raw = input.slice(start, end);
      const replacement = raw.replace(node.value, () => renamed);
      edits.push({ start, end, replacement: replacement === raw ? JSON.stringify(renamed) : replacement });
    },
  });
  let output = input;
  for (const { start, end, replacement } of edits.sort((a, b) => b.start - a.start)) {
    output = output.slice(0, start) + replacement + output.slice(end);
  }
  const document = parseDocument(output);
  if (document.errors.length) {
    report(`${location}: verify encoded YAML paths manually`);
    return text;
  }
  if (stateDir === undefined) return output;
  if (typeof document.getIn(["profile", "path"]) !== "string") return output;

  if (!isMap(document.contents)) return output;
  const newline = text.includes("\r\n") ? "\r\n" : "\n";
  const defaults = [
    { key: "outputs", path: ["outputs", "state_dir"], lines: ["outputs:", `  state_dir: ${stateDir}`] },
    { key: "dataprep", path: ["dataprep", "image_analysis", "batch", "output_dir"],
      lines: ["dataprep:", "  image_analysis:", "    batch:", `      output_dir: ${stateDir}/image-dataprep/batch`] },
  ];
  // Append new top-level maps without reserializing existing YAML values.
  const additions: string[] = [];
  for (const entry of defaults) {
    if (document.hasIn(entry.path)) continue;
    if (document.has(entry.key) || /^\s*(?:---|\.\.\.)[ \t]*$/m.test(output) || document.contents.flow) {
      report(`${location}: verify the implicit ${entry.path.join(".")} path manually`, "advisory");
    } else {
      additions.push(...entry.lines);
    }
  }
  return additions.length ? output + (output.endsWith("\n") ? "" : newline) + additions.join(newline) + newline : output;
}

export function hasYamlIntegrityFields(document: ReturnType<typeof parseDocument>): boolean {
  let sealed = false;
  visit(document, {
    Pair(_, pair) {
      if (isScalar(pair.key) && /^(?:signatures?|signed|digest|sha256|sha512|integrity|content_?digest|pinned_?digest)$/i.test(String(pair.key.value))) sealed = true;
    },
    Scalar(_, scalar) {
      if (/^(?:[a-f\d]{64}|[a-f\d]{128})$/i.test(String(scalar.value))) sealed = true;
    },
  });
  return sealed;
}

function migrateRoutingSchema(text: string, location: string, report: (message: string) => void): string {
  if (/\.json$/i.test(location)) {
    try {
      JSON.parse(text);
    } catch {
      report(`${location}: invalid JSON; review manually`);
      return text;
    }
  }
  const document = parseDocument(text);
  if (document.errors.length) {
    report(`${location}: invalid routing artifact; review manually`);
    return text;
  }
  const review = artifactReview(document);
  if (review) {
    report(`${location}: ${review}; retain artifact bytes and review references`);
    return text;
  }
  const schema = document.get("schema", true);
  if (!isScalar(schema) || !schema.range || typeof schema.value !== "string") {
    if (document.has("schema") && text.toLowerCase().includes(oldName)) {
      report(`${location}: invalid routing schema; review manually`);
    }
    return text;
  }
  const replacement = legacyImageRoutingSchemas.get(schema.value);
  if (!replacement) {
    if (schema.value.toLowerCase().startsWith(oldName)) {
      report(`${location}: unclassified routing schema; retain artifact bytes and review references`);
    }
    return text;
  }
  if (hasYamlIntegrityFields(document)) {
    report(`${location}: routing artifact contains integrity fields; retain its bytes`);
    return text;
  }
  const [start, end] = schema.range;
  const raw = text.slice(start, end);
  const converted = raw.replace(schema.value, replacement);
  return text.slice(0, start) + (converted === raw ? JSON.stringify(replacement) : converted) + text.slice(end);
}

function isStudioRefusalGuard(script: string): boolean {
  const keyLiteral = `(?:"${legacyStudioBundleKey}"|'${legacyStudioBundleKey}'|\`${legacyStudioBundleKey}\`)`;
  const declaration = new RegExp(`(?:\\b(?:const|let|var)\\s+|,\\s*)([$\\w]+)\\s*=\\s*${keyLiteral}(?=\\s*[,;])`);
  const alias = declaration.exec(script)?.[1];
  const identifier = alias?.replaceAll("$", "\\$");
  const key = identifier ? `(?:${keyLiteral}|${identifier})` : keyLiteral;
  const browserCheck = '(?:typeof\\s+window\\s*(?:!==?\\s*["\']undefined["\']|<\\s*["\']u["\'])\\s*&&\\s*)?';
  const refusal = new RegExp(`\\bif\\s*\\(\\s*${browserCheck}Object\\.hasOwn\\(\\s*window\\s*,\\s*${key}\\s*\\)\\s*\\)\\s*(?:\\{\\s*)?throw\\b`, "g");
  if (!script.match(refusal)) return false;
  const cleanup = new RegExp(`\\bdelete\\s+window\\[\\s*${key}\\s*\\]`, "g");
  const rest = script.replace(declaration, "").replace(refusal, "").replace(cleanup, "");
  return !rest.includes(legacyStudioBundleKey) &&
    (!identifier || !new RegExp(`(?<![$\\w])${identifier}(?![$\\w])`).test(rest));
}

function migrateStudioHtml(text: string, location: string, report: (message: string) => void): string {
  if (!text.includes(legacyStudioBundleKey)) return text;
  const currentKey = "__ENGRAM_BUNDLE__";
  const legacyAssignment = `window.${legacyStudioBundleKey} = `;
  const currentPrefix = `<script>window.${currentKey} = `;
  const currentBundlePrefix = currentPrefix + "JSON.parse(";
  const dualPrefix = currentPrefix + legacyAssignment + "JSON.parse(";
  const legacyReader = new RegExp(`^\\s*(?:const|let|var)\\s+[$\\w]+\\s*=\\s*window\\.${legacyStudioBundleKey}(?=\\s*[,;])`);
  const dualAssignments: number[] = [];
  const readers: number[] = [];
  let hasCurrentBundle = false;
  let hasGuard = false;
  let hasOtherReference = false;
  function inspect(node: DefaultTreeAdapterTypes.Node): void {
    const range = node.sourceCodeLocation;
    if (node.nodeName === "script" && range && "startTag" in range && range.startTag) {
      const script = text.slice(range.startOffset, range.endOffset);
      const suffix = ");</script>";
      const dual = script.startsWith(dualPrefix);
      const prefix = dual ? dualPrefix : currentBundlePrefix;
      if (script.startsWith(prefix) && script.endsWith(suffix)) {
        try {
          if (typeof JSON.parse(script.slice(prefix.length, -suffix.length)) === "string") {
            if (dual) dualAssignments.push(range.startOffset + currentPrefix.length);
            else hasCurrentBundle = true;
            return;
          }
        } catch {
          // Custom scripts require a re-export.
        }
      }
      const body = text.slice(range.startTag.endOffset, range.endTag?.startOffset ?? range.endOffset);
      if (!body.includes(legacyStudioBundleKey)) return;
      const reader = legacyReader.exec(body)?.[0];
      if (reader && !body.slice(reader.length).includes(legacyStudioBundleKey)) {
        readers.push(range.startTag.endOffset + reader.length - legacyStudioBundleKey.length);
      } else if (isStudioRefusalGuard(body)) {
        hasGuard = true;
      } else {
        hasOtherReference = true;
      }
    }
    if ("childNodes" in node) node.childNodes.forEach(inspect);
  }
  inspect(parse(text, { sourceCodeLocationInfo: true }));
  if (!hasOtherReference && dualAssignments.length === 0 && readers.length === 0 && (!hasGuard || hasCurrentBundle)) return text;
  if (hasOtherReference || hasGuard || hasCurrentBundle || dualAssignments.length !== 1) {
    report(`${location}: re-export the Studio HTML with the current Engram version`);
    return text;
  }
  const edits = [
    { start: dualAssignments[0]!, length: legacyAssignment.length, replacement: "" },
    ...readers.map(start => ({ start, length: legacyStudioBundleKey.length, replacement: currentKey })),
  ];
  for (const { start, length, replacement } of edits.sort((a, b) => b.start - a.start)) {
    text = text.slice(0, start) + replacement + text.slice(start + length);
  }
  return text;
}

export function migrateText(text: string, kind: ContentKind, location: string, report: MigrationReport, stateDir?: string, integrationPath?: string, movePlugin?: boolean): string {
  switch (kind) {
    case "copy": return text;
    case "routing-schema": return /\.ya?ml$/i.test(location)
      ? migrateYaml(text, location, report, undefined, true)
      : migrateRoutingSchema(text, location, report);
    case "studio-html": return migrateStudioHtml(text, location, report);
    case "converted-markdown": {
      const opening = /^\uFEFF?[^\S\r\n]*---[^\S\r\n]*\r?\n/.exec(text);
      if (!opening) return text;
      const offset = opening[0].length;
      const rest = text.slice(offset);
      const closing = /^[^\S\r\n]*---[^\S\r\n]*(?=\r?$)/m.exec(rest);
      const contents = closing ? rest.slice(0, closing.index) : rest;
      const keys = new Set([...contents.matchAll(/^([A-Za-z_]\w*)[^\S\r\n]*:/gm)].map((match) => match[1]));
      const converted = contents.replace(/^([A-Za-z_]\w*)(?=[^\S\r\n]*:)/gm, (key) => {
        const current = legacyProvenanceKeys.get(key);
        if (!current) return key;
        if (keys.has(current)) collision(location + ":" + current);
        keys.add(current);
        return current;
      });
      return text.slice(0, offset) + converted + text.slice(offset + contents.length);
    }
    case "state":
    case "client-json": return migrateJson(text, kind, location, report, integrationPath, movePlugin);
    case "yaml": return migrateYaml(text, location, report, stateDir);
    case "ignore":
      return text.replace(/^(?![ \t]*#)(!?\/?)([^\r\n]+)/gm, (_, prefix, pattern) => prefix + stateReference(pattern));
    case "assistant": {
      const path = integrationPath && slashPath(integrationPath);
      const expected = path && Object.entries(generatedAssistantFiles).find(([name]) => name === path)?.[1];
      if ((expected && templateDigest(text) === expected) ||
          (path && /\/(?:SKILL\.md|(?:engram|graphify)\.toml)$/.test(path) && generatedSkill(text))) {
        return migrateGeneratedTemplate(text);
      }
      report(`${location}: review custom or unverified assistant file`);
      return text;
    }
    case "markdown": {
      if (!text.toLowerCase().includes(oldName)) return text;
      if (/^[ \t]*(?:```|~~~)|<!--|^ {4}\S|^\t\S/m.test(text)) {
        report(`${location}: review custom or ambiguous Markdown instructions`);
        return text;
      }
      const headings = text.match(legacyMarkdownHeading);
      if (!headings) {
        const sections = [...text.matchAll(installedMarkdownSection)].filter(([body]) => body.toLowerCase().includes(oldName));
        if (sections.length === 1 && matchesTemplate(sections[0]![0].trimEnd(), generatedMarkdown)) {
          return text.replace(installedMarkdownSection, (body) => matchesTemplate(body.trimEnd(), generatedMarkdown)
            ? migrateGeneratedTemplate(body) : body);
        }
        report(`${location}: review custom or ambiguous Markdown instructions`);
        return text;
      }
      const sections = [...text.matchAll(markdownSection)];
      if (headings.length !== 1 || sections.length !== 1 ||
          !matchesTemplate(sections[0]![0].trimEnd(), generatedMarkdown)) {
        report(`${location}: review custom or ambiguous Markdown instructions`);
        return text;
      }
      if (currentMarkdownSection.test(text)) collision(location);
      return text.replace(markdownSection, migrateGeneratedTemplate);
    }
    case "attributes": {
      const lines = text.split(/(?<=\n)/);
      const legacyLines = lines.filter((line) => gitAttribute.test(line) && oldGitAttribute.test(line));
      if (!legacyLines.length) return text;
      if (legacyLines.some((line) => line.trimEnd().replace(gitAttribute, "") !== "")) {
        report(`${location}: review custom legacy Git attributes`);
        return text;
      }
      const canonical = lines.find((line) => gitAttribute.test(line) && !oldGitAttribute.test(line));
      if (canonical && legacyLines.some((line) => line.replace(gitAttribute, currentGitAttribute) !==
          canonical.replace(gitAttribute, currentGitAttribute) || !line.includes("merge=engram-json"))) collision(location);
      let emitted = Boolean(canonical);
      return lines.map((line) => {
        if (!gitAttribute.test(line) || !oldGitAttribute.test(line)) return line;
        if (emitted) return "";
        emitted = true;
        return line.replace(gitAttribute, currentGitAttribute);
      }).join("");
    }
    case "git-config": {
      const sections = [...text.matchAll(gitDriverHeader)];
      if (!sections.length) {
        if (text.includes(oldName + "-json")) report(`${location}: review unverified legacy merge driver`);
        return text;
      }
      if (sections.length > 1 || currentGitDriverHeader.test(text)) collision(location);
      const start = sections[0]!.index;
      const headerEnd = start + sections[0]![0].length;
      const nextHeader = text.slice(headerEnd).search(/^[ \t]*\[/m);
      const end = nextHeader === -1 ? text.length : headerEnd + nextHeader;
      const lines = text.slice(headerEnd, end).split("\n").filter((line) => !/^[ \t]*(?:[#;].*)?\r?$/.test(line));
      if (lines.filter((line) => gitDriverCommand.test(line)).length !== 1 ||
          lines.filter((line) => gitDriverLabel.test(line)).length !== lines.length - 1 || lines.length > 2) {
        report(`${location}: review custom legacy merge driver`);
        return text;
      }
      const section = text.slice(start, end);
      const replacement = section.replace(gitDriverHeader, '$1"engram-json"$2')
        .replace(gitDriverCommand, generatedReplacement).replace(gitDriverLabel, generatedReplacement);
      return text.slice(0, start) + replacement + text.slice(end);
    }
    case "hook": {
      if (!text.toLowerCase().includes(oldName)) return text;
      const blocks = [...text.matchAll(hookBlock)];
      const expected = hookFiles.findIndex((name) => location.endsWith("/" + name) || location.endsWith("\\" + name));
      if (blocks.length !== 1 || expected < 0 ||
          !matchesTemplate(blocks[0]![0], [generatedGitHooks[expected]!, previousGeneratedGitHooks[expected]!]) ||
          hookMarker.test(text.replace(hookBlock, ""))) {
        report(`${location}: review custom or incomplete hook`);
        return text;
      }
      return text.replace(hookBlock, migrateGeneratedTemplate);
    }
    case "reference-hook": {
      if (!text.toLowerCase().includes(oldName)) return text;
      if (templateDigest(text) === generatedReferenceTransaction) return generatedReplacement(text);
      report(`${location}: review custom reference-transaction hook`);
      return text;
    }
    case "client-toml": {
      // The historical CLI did not write a Codex MCP table. Even plausible
      // hand-written forms can have dotted/quoted keys or multiline values.
      if (text.toLowerCase().includes(oldName)) report(`${location}: review unverified TOML configuration`);
      return text;
    }
  }
}
