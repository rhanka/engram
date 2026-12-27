import { isMap, isScalar, parseDocument, visit } from "yaml";

import {
  currentGitAttribute, currentGitDriverHeader, currentMarkdownSection, gitAttribute,
  gitDriverCommand, gitDriverHeader, gitDriverLabel, hookBlock, hookMarker, installedText,
  jsonKeyNames, legacyHookCommand, markdownSection, newName, oldGitAttribute, oldName,
  persistedValue, stateReference,
} from "./legacy-state-names.js";

export type ContentKind = "state" | "yaml" | "ignore" | "assistant" | "markdown" |
  "client-json" | "client-toml" | "attributes" | "git-config" | "hook" | "copy";

export function collision(location: string): never {
  throw new Error(`Migration collision at ${location}. Resolve the old and new entries before applying.`);
}

export function migrateJson(text: string, kind: "state" | "client-json", location: string, report: (message: string) => void): string {
  if (!text.toLowerCase().includes(oldName)) return text;
  try {
    JSON.parse(text);
  } catch {
    report(`${location}: invalid JSON or JSON with comments; review manually`);
    return text;
  }
  const document = parseDocument(text, { schema: "json" });
  if (document.errors.length) {
    if (document.errors.some((error) => error.code === "DUPLICATE_KEY")) collision(location);
    report(`${location}: JSON structure could not be safely edited; review manually`);
    return text;
  }

  // Patch just the selected string tokens. JSON serialization can change
  // application-owned formatting, duplicate entries and large integers.
  const edits = new Map<number, { end: number; replacement: string }>();
  function edit(node: unknown, value: string) {
    if (isScalar(node) && node.range && value !== node.value) {
      edits.set(node.range[0], { end: node.range[1], replacement: JSON.stringify(value) });
    }
  }

  visit(document, {
    Pair(_, pair, ancestors) {
      if (!isScalar(pair.key) || typeof pair.key.value !== "string") return;
      const key = pair.key.value;
      const map = ancestors.at(-1);
      const owner = ancestors.at(-2);

      if (kind === "state") {
        const replacement = jsonKeyNames.get(key);
        if (replacement) {
          if (isMap(map) && map.has(replacement)) collision(`${location}:${replacement}`);
          edit(pair.key, replacement);
        }
        if (isScalar(pair.value) && typeof pair.value.value === "string") {
          const value = pair.value.value;
          const renamed = persistedValue(value);
          edit(pair.value, /(?:path|file|dir|root|source|output)$/i.test(key) ? stateReference(renamed) : renamed);
        }
        return;
      }

      if (key === oldName && owner && "key" in owner && isScalar(owner.key) &&
          ["mcpServers", "mcp"].includes(String(owner.key.value)) && isMap(map) && isMap(pair.value)) {
        const command = pair.value.get("command");
        const args = pair.value.get("args");
        const tokens = Array.isArray(command) ? command : [command, ...(Array.isArray(args) ? args : [])];
        if (tokens.some((token) => typeof token === "string" && installedText(token) !== token)) {
          if (map.has(newName)) collision(`${location}:${String(owner.key.value)}.${newName}`);
          edit(pair.key, newName);
          visit(pair.value, {
            Scalar(_, scalar) {
              if (typeof scalar.value === "string") edit(scalar, installedText(scalar.value));
            },
          });
        } else {
          report(`${location}: review custom MCP entry ${oldName}`);
        }
      }
      if (key === "command" && isScalar(pair.value) && typeof pair.value.value === "string" &&
          legacyHookCommand.test(pair.value.value) &&
          ancestors.some((node) => "key" in node && isScalar(node.key) && node.key.value === "hooks")) {
        edit(pair.value, installedText(pair.value.value));
      }
    },
    Scalar(_, node, ancestors) {
      if (kind === "state" && typeof node.value === "string" && !edits.has(node.range?.[0] ?? -1) &&
          !ancestors.some((ancestor) => "key" in ancestor && ancestor.key === node)) {
        edit(node, persistedValue(node.value));
      }
    },
  });

  let output = text;
  for (const [start, { end, replacement }] of [...edits].sort(([a], [b]) => b - a)) {
    output = output.slice(0, start) + replacement + output.slice(end);
  }
  return output;
}

function migrateYaml(text: string, location: string, report: (message: string) => void, stateDir?: string): string {
  const source = parseDocument(text);
  if (source.errors.length) {
    report(`${location}: invalid YAML; verify state and batch output paths manually`);
    return text;
  }
  const edits: Array<{ start: number; end: number; replacement: string }> = [];
  visit(source, {
    Scalar(_, node, ancestors) {
      if (!node.range || typeof node.value !== "string" ||
          ancestors.some((ancestor) => "key" in ancestor && ancestor.key === node)) return;
      const renamed = stateReference(node.value);
      if (renamed === node.value) return;
      const [start, end] = node.range;
      const raw = text.slice(start, end);
      const replacement = stateReference(raw);
      edits.push({ start, end, replacement: replacement === raw ? JSON.stringify(renamed) : replacement });
    },
  });
  let output = text;
  for (const { start, end, replacement } of edits.sort((a, b) => b.start - a.start)) {
    output = output.slice(0, start) + replacement + output.slice(end);
  }
  if (stateDir === undefined) return output;
  const document = parseDocument(output);
  if (document.errors.length) {
    report(`${location}: verify encoded YAML paths manually`);
    return text;
  }
  if (typeof document.getIn(["profile", "path"]) !== "string") return output;

  let changed = false;
  const defaults: Array<[string[], string]> = [
    [["outputs", "state_dir"], stateDir],
    [["dataprep", "image_analysis", "batch", "output_dir"], stateDir + "/image-dataprep/batch"],
  ];
  for (const [key, value] of defaults) {
    if (document.hasIn(key)) continue;
    try {
      document.setIn(key, value);
      changed = true;
    } catch {
      report(`${location}: verify the implicit ${key.join(".")} path manually`);
    }
  }
  return changed ? document.toString().replace(/\n/g, text.includes("\r\n") ? "\r\n" : "\n") : output;
}

export function migrateText(text: string, kind: ContentKind, location: string, report: (message: string) => void, stateDir?: string): string {
  switch (kind) {
    case "copy": return text;
    case "state":
    case "client-json": return migrateJson(text, kind, location, report);
    case "yaml": return migrateYaml(text, location, report, stateDir);
    case "ignore":
      return text.replace(/^(?![ \t]*#)(!?\/?)([^\r\n]+)/gm, (_, prefix, pattern) => prefix + stateReference(pattern));
    case "assistant": return installedText(text);
    case "markdown": {
      const sections = [...text.matchAll(markdownSection)];
      if (sections.length > 1 || (sections.length && currentMarkdownSection.test(text))) collision(location);
      return text.replace(markdownSection, installedText);
    }
    case "attributes": {
      const lines = text.split(/(?<=\n)/);
      const legacyLines = lines.filter((line) => gitAttribute.test(line) && oldGitAttribute.test(line));
      if (!legacyLines.length) return text;
      const canonical = lines.find((line) => gitAttribute.test(line) && !oldGitAttribute.test(line));
      if (canonical && legacyLines.some((line) => line.replace(gitAttribute, currentGitAttribute) !==
          canonical.replace(gitAttribute, currentGitAttribute) || !line.includes("merge=engram-json"))) collision(location);
      if (legacyLines.length > 1 && legacyLines.some((line) => line.replace(gitAttribute, "") !== legacyLines[0]!.replace(gitAttribute, ""))) {
        collision(location);
      }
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
      if (!sections.length) return text;
      if (sections.length > 1 || currentGitDriverHeader.test(text)) collision(location);
      const start = sections[0]!.index;
      const nextHeader = text.slice(start + sections[0]![0].length).search(/^\s*\[/m);
      const end = nextHeader === -1 ? text.length : start + sections[0]![0].length + nextHeader;
      const section = text.slice(start, end);
      if (!gitDriverCommand.test(section)) {
        report(`${location}: review custom legacy merge driver`);
        return text;
      }
      const replacement = section.replace(gitDriverHeader, '$1"engram-json"$2')
        .replace(gitDriverCommand, installedText).replace(gitDriverLabel, installedText);
      return text.slice(0, start) + replacement + text.slice(end);
    }
    case "hook": {
      const blocks = [...text.matchAll(hookBlock)];
      if (!blocks.length) {
        if (legacyHookCommand.test(text) || hookMarker.exec(text)?.[1] === oldName) report(`${location}: review custom or incomplete hook`);
        return text;
      }
      const remainder = text.replace(hookBlock, "");
      if (blocks.length > 1 || hookMarker.test(remainder)) collision(location);
      return text.replace(hookBlock, installedText);
    }
    case "client-toml": {
      const header = new RegExp(`^([ \\t]*\\[mcp_servers\\.)${oldName}(\\][ \\t]*(?:#.*)?\\r?$)`, "m");
      const section = header.exec(text);
      if (!section) return text;
      if (new RegExp(`^[ \\t]*\\[mcp_servers\\.${newName}\\]`, "m").test(text)) collision(location);
      const start = section.index;
      const endOfHeader = start + section[0].length;
      const next = text.slice(endOfHeader).search(/^[ \t]*\[/m);
      const end = next === -1 ? text.length : endOfHeader + next;
      const body = text.slice(endOfHeader, end);
      if (!legacyHookCommand.test(body) && !new RegExp(`\\b${oldName}\\b`).test(body)) {
        report(`${location}: review custom MCP entry ${oldName}`);
        return text;
      }
      return text.slice(0, start) + section[1] + newName + section[2] +
        body.replace(/^[ \t]*(command|args)[ \t]*=.*$/gm, installedText) + text.slice(end);
    }
  }
}
