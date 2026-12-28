import { isUtf8 } from "node:buffer";
import { existsSync, lstatSync, readdirSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path";
import { parseDocument } from "yaml";

import { collision, generatedSkill, hasLegacyReference, hasYamlIntegrityFields, migrateText } from "./legacy-state-content.js";
import type { ContentKind } from "./legacy-state-content.js";
import {
  assistantFiles, assistantJsonFiles, assistantSkillDirs, assistantTomlFiles, configNames, currentStateName,
  currentMergeConfigPrefix, databaseNotes, extraHookFiles, hookFiles, legacyMergeConfigPrefix, legacyEnvironmentNames, legacyShell, legacyWorkingPrefix, markdownFiles, newName, oldName,
  generatedSkillVersion, openCodeConfig, openCodePlugin, openCodePluginTarget, referenceTransactionHook, rootStateFiles, skillVersionFile, slashPath,
  stateNames, stateReference, workingName, workingTarget,
} from "./legacy-state-names.js";
import {
  caseInsensitive, checkedRoot, digest, entryFingerprint, finish, inspect, pathKey, prepare, preparingPrefix,
  readPending, readRegular, sameEntry, treeEntries, UnsafePath, validateChanges, verifyClaimAvailable, verifyPending,
} from "./legacy-state-transaction.js";
import type { Change, Entry, Pending, PlannedChange } from "./legacy-state-transaction.js";

export interface LegacyStateOptions {
  root?: string;
  userDirectory?: string;
  apply?: boolean;
  env?: NodeJS.ProcessEnv;
}

export interface LegacyStateResult {
  dryRun: boolean;
  changes: Array<{ root: string; source: string; target: string }>;
  backups: string[];
  reports: string[];
}

const protectedSuffix = /\.(?:sig|asc|minisig|sha256|sha512|digest|integrity|sigstore)$/i;
const sealedContent = /-----BEGIN (?:PGP SIGNED MESSAGE|PGP SIGNATURE|SSH SIGNATURE)-----|"(?:signatures?|signed|digest|sha256|sha512|integrity|content_?digest|pinned_?digest)"\s*:\s*(?:"[^"]+"|\{|\[|true)/i;
const shellName = /(?:\.(?:sh|bash|zsh|fish|ksh|ps1|bat|cmd)|^\.(?:bashrc|zshrc|bash_profile|zprofile|profile|envrc))$/i;
const envName = /^\.env(?:\.|$)|\.(?:env|envrc)$/i;
const shellHeader = /^#![^\n]*\b(?:sh|bash|zsh|fish|ksh|dash|pwsh)\b/;
const shellConfiguration = /(?:^|[/\\])(?:Dockerfile(?:\.[^/\\]+)?|Makefile)$|^\.github[/\\]workflows[/\\].+\.ya?ml$/i;
const pinManifest = /(?:^|[-_.])(?:manifests?|lock|pins?)(?:[-_.]|$)/i;
const checksumManifest = /^(?:SHA(?:256|512)SUMS|checksums)(?:\.[\w.-]+)?$/i;
const artifactManifest = /^(?:bundle|graph)\.json$/i;
const digestValue = /^(?:[a-f\d]{64}|[a-f\d]{128})$/i;
const hexJsonValue = /:\s*"(?:[a-f\d]{64}|[a-f\d]{128})"\s*(?=[,}])/i;
const protectionKey = /^(?:signatures?|signed|digest|sha256|sha512|integrity|content_?digest|pinned_?digest)$/i;
const sidecarSuffixes = [".sig", ".asc", ".minisig", ".sha256", ".sha512", ".digest", ".integrity", ".sigstore", ".sigstore.json"];
const homeTrees = new Set([currentStateName, ...stateNames, ".config", ".aider",
  ...assistantSkillDirs.map((path) => path.split("/")[0]!),
  ...[...assistantFiles, ...assistantJsonFiles, ...assistantTomlFiles, ...markdownFiles]
    .filter((path) => path.includes("/")).map((path) => path.split("/")[0]!)]);
const homeFiles = [...configNames, ...rootStateFiles, ...markdownFiles, ...assistantJsonFiles, ".gitconfig"];

function isInside(parent: string, child: string, ignoreCase: boolean): boolean {
  const path = relative(pathKey(parent, ignoreCase), pathKey(child, ignoreCase));
  return path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path);
}

function isPinManifest(name: string): boolean {
  return pinManifest.test(name) || checksumManifest.test(name) || artifactManifest.test(name);
}

function unreadable(error: unknown): boolean {
  return ["EACCES", "EPERM", "ENOENT", "ELOOP"].includes((error as NodeJS.ErrnoException).code ?? "");
}

interface GitIntegration {
  config: string;
  hooks?: string;
}

function gitConfigValue(text: string, fail: (reason: string) => never): string {
  const escapes: Record<string, string> = { n: "\n", t: "\t", b: "\b", '"': '"', "\\": "\\" };
  let value = "";
  let end = 0;
  let quoted = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (char === '"') {
      quoted = !quoted;
    } else if (char === "\\") {
      const escaped = text[++index];
      if (!escaped || !Object.hasOwn(escapes, escaped)) fail("could not read Git configuration safely");
      value += escapes[escaped]!;
      end = value.length;
    } else if (!quoted && (char === "#" || char === ";")) {
      break;
    } else {
      value += char;
      if (quoted || (char !== " " && char !== "\t")) end = value.length;
    }
  }
  if (quoted) fail("could not read Git configuration safely");
  return value.slice(0, end);
}

function readGitConfig(input: Buffer, fail: (reason: string) => never): Array<[string, string]> {
  const config = input.toString("utf8");
  if (!isUtf8(input) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(config)) {
    fail("unsupported Git configuration encoding");
  }
  const entries: Array<[string, string]> = [];
  let section = "";
  for (const line of config.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const text = line.replace(/^[\t ]+/, "");
    if (!text || /^[#;]/.test(text)) continue;
    if (text.includes("\r")) fail("could not read Git configuration safely");
    const header = /^\[([a-z0-9.-]+)(?:[\t ]+"((?:\\["\\]|[^"\\\r])*)")?\][\t ]*(?:[#;].*)?$/i.exec(text);
    if (header) {
      section = header[1]!.toLowerCase() + (header[2] === undefined ? "" : "." + header[2].replace(/\\(["\\])/g, "$1"));
      if (/^(?:include|includeif)(?:\.|$)/.test(section)) fail("included Git configuration requires review");
      continue;
    }
    const setting = /^([a-z][a-z0-9-]*)[\t ]*(?:=[\t ]*(.*)|[#;].*)?$/i.exec(text);
    if (!setting || !section) fail("could not read Git configuration safely");
    const name = setting[1]!.toLowerCase();
    entries.push([`${section}.${name}`, gitConfigValue(setting[2] ?? "", fail)]);
  }
  return entries;
}

function readGitIntegrations(
  root: string, home: boolean, ignoreCase: boolean, report: (message: string) => void, pending?: Pending,
): GitIntegration[] {
  function readConfig(config: string, defaultHooks: string): GitIntegration {
    const location = join(root, config);
    const fallback = pending && join(pending.path, "originals", config);
    const readableConfig = inspect(root, config) ? config : fallback;
    const info = readableConfig && inspect(root, readableConfig);
    let hooks: string | undefined = defaultHooks;
    function fail(reason: string): never {
      throw new Error(`${location}: ${reason}. Resolve Git configuration before migrating.`);
    }
    if (info && readableConfig) {
      if (!info.isFile()) fail("expected regular Git configuration");
      const keys = new Set<string>();
      for (const [key, custom] of readGitConfig(readRegular(root, readableConfig), fail)) {
        keys.add(key);
        if (key === "core.worktree" || key === "extensions.worktreeconfig") fail("unusual Git worktree configuration");
        if (key !== "core.hookspath") continue;
        if (!custom || /[\x00-\x1f\x7f\\]/.test(custom) || custom.split("/").includes("..") ||
            custom.startsWith("%(") || (custom.startsWith("~") && (!home || !custom.startsWith("~/"))) ||
            (home && !isAbsolute(custom) && !custom.startsWith("~/"))) fail("unsupported core.hooksPath");
        const resolved = resolve(root, home && custom.startsWith("~/") ? custom.slice(2) : custom);
        if (!isInside(root, resolved, ignoreCase)) {
          hooks = undefined;
          continue;
        }
        // Preserve the selected spelling while taking the relative suffix
        // from a path that may spell the root with different case.
        hooks = resolved.split(sep).slice(root.split(sep).length).join(sep);
        const hookParts = pathKey(hooks, ignoreCase || process.platform === "win32" || process.platform === "darwin").split(sep);
        const top = hookParts[0]!;
        if (!hooks || hookParts.some((part) => part.startsWith(".engram-migration-")) ||
            workingName.test(top) || top.startsWith(workingTarget) || [currentStateName, ...stateNames].includes(top)) {
          fail("core.hooksPath overlaps a state or migration directory");
        }
        try {
          const directory = inspect(root, hooks);
          if (directory && !directory.isDirectory()) fail("core.hooksPath must select a directory");
        } catch (error) {
          if (!(error instanceof UnsafePath)) throw error;
          fail("core.hooksPath cannot be safely inspected");
        }
      }
      if ([...keys].some((key) => key.startsWith(legacyMergeConfigPrefix)) &&
          [...keys].some((key) => key.startsWith(currentMergeConfigPrefix))) collision(location);
    }
    if (hooks === undefined) report(`${location}: custom Git hooks path outside the project; review manually`);
    return { config, hooks };
  }

  if (home) {
    return [join(".config", "git", "config"), ".gitconfig"].map((config) =>
      readConfig(config, join(".config", "git", "hooks")));
  }
  const git = inspect(root, ".git");
  if (git?.isFile()) {
    report(`${join(root, ".git")}: linked Git metadata; migrate common hooks and local merge driver from the owning repository`);
  } else if (git?.isDirectory()) {
    return [readConfig(join(".git", "config"), join(".git", "hooks"))];
  }
  return [];
}

function verifyHookLocations(root: string, integrations: GitIntegration[], changes: Change[], ignoreCase: boolean) {
  for (const { config, hooks } of integrations) {
    if (!hooks) continue;
    const directory = join(root, hooks);
    const hookUpdates = new Set([...hookFiles, referenceTransactionHook].map((name) => pathKey(join(hooks, name), ignoreCase)));
    for (const change of changes) {
      if (change.source === change.target && hookUpdates.has(pathKey(change.source, ignoreCase))) continue;
      if ([change.source, change.target].some((path) =>
        isInside(join(root, path), directory, ignoreCase) || isInside(directory, join(root, path), ignoreCase))) {
        throw new Error(`${join(root, config)}: core.hooksPath overlaps a migration entry.`);
      }
    }
  }
}

function ambiguousShellLine(line: string): boolean {
  const source = line.trimStart();
  if (source.startsWith("#")) return false;
  if (/<<|\\$/.test(source)) return true;
  let quote = "";
  let escaped = false;
  for (const char of source) {
    if (escaped) {
      escaped = false;
    } else if (char === "\\" && quote !== "'") {
      escaped = true;
    } else if (char === quote) {
      quote = "";
    } else if (!quote && (char === "'" || char === '"')) {
      quote = char;
    }
  }
  return Boolean(quote);
}

function planRoot(
  root: string, scope: "project" | "home" | "claude", git: GitIntegration[], ignoreCase: boolean,
  report: (message: string) => void, claudeConfig: boolean,
): PlannedChange[] {
  const changes: PlannedChange[] = [];
  const pinnedPaths = new Set<string>();
  const handledTargets = new Set<string>();
  const rootNames = readdirSync(root).sort();
  const classifiedRoot = rootNames.map((path) => {
    const name = path.toLowerCase();
    const kind = configNames.includes(name) ? "config" :
      workingName.test(name) ? "legacy-working" :
      rootStateFiles.includes(name) || name.startsWith(workingTarget) ? "state" : "other";
    return { path, name, kind };
  });
  const location = (path: string) => join(root, path);
  const key = (path: string) => pathKey(path, ignoreCase);
  const selectedHomeFiles = new Set(homeFiles.map(key));
  const selectedClaudeEntries = new Set(["skills", "CLAUDE.md", "settings.json"].map(key));

  let uncertainPins = false;
  let scanning = true;
  const reportedReferences = new Set<string>();

  function reportReferences(path: string, text: string, shell: boolean) {
    if (reportedReferences.has(key(path))) return;
    reportedReferences.add(key(path));
    // Values can contain names that resemble declarations, including on later
    // lines of a quoted value or here-document. Only inspect simple lines.
    const names = new Set<string>();
    const lines = text.split(/\r?\n/);
    if (!lines.some(ambiguousShellLine)) {
      for (const line of lines) {
        const assignment = /^[ \t]*(?:export[ \t]+)?([A-Za-z_]\w*)[ \t]*=/.exec(line);
        const expansion = shell && /^[ \t]*(?:echo|printf)[ \t]+"\$\{?([A-Za-z_]\w*)(?:\})?"(?:[ \t]+[^"'$;]*)?[ \t]*$/.exec(line);
        const name = assignment?.[1] ?? (expansion ? expansion[1] : undefined);
        if (name && legacyEnvironmentNames.has(name)) names.add(name);
      }
    }
    if (names.size) report(`${location(path)}: legacy environment variables ${[...names].sort().join(", ")}`);
    if (shell && legacyShell.test(text)) report(`${location(path)}: legacy shell script reference; update manually`);
  }

  function uncertain(path: string) {
    uncertainPins = true;
    report(`${location(path)}: pin coverage uncertain; preserve file contents in this scope`);
  }

  function recordPins(path: string, text: string) {
    const record = (target: string) => {
      const portable = slashPath(target);
      if (sep === "/" && /^[a-z]:/i.test(portable)) return;
      for (const base of [dirname(location(path)), root]) {
        const resolved = resolve(base, portable);
        if (!isInside(root, resolved, ignoreCase)) continue;
        const pathInScope = relative(key(root), key(resolved));
        const [top, ...tail] = pathInScope.split(sep);
        const currentTop = stateNames.includes(top!) ? currentStateName : top!.replace(workingName, workingTarget);
        pinnedPaths.add(pathInScope);
        pinnedPaths.add(key(join(currentTop, ...tail)));
        pinnedPaths.add(key(stateReference(pathInScope)));
      }
    };
    const name = basename(path);
    const jsonManifest = extname(name).toLowerCase() === ".json";
    if (checksumManifest.test(name) && !jsonManifest) {
      let valid = true;
      for (const line of text.split(/\r?\n/)) {
        if (/^\s*(?:#|$)/.test(line)) continue;
        const gnu = /^([a-f\d]{64}|[a-f\d]{128})[ \t]+\*?(.+)$/i.exec(line);
        const bsd = /^SHA(?:256|512) \((.+)\) = (?:[a-f\d]{64}|[a-f\d]{128})$/i.exec(line);
        const target = gnu?.[2] ?? bsd?.[1];
        if (target) record(target);
        else valid = false;
      }
      if (!valid) uncertain(path);
    }
    if (!jsonManifest) {
      if (pinManifest.test(name) && !checksumManifest.test(name) &&
          (sealedContent.test(text) || /[a-f\d]{64}/i.test(text))) uncertain(path);
      return;
    }
    try {
      const manifest = JSON.parse(text) as unknown;
      function walk(value: unknown) {
        if (!value || typeof value !== "object") return;
        if (!Array.isArray(value)) {
          const fields = Object.entries(value);
          const sealed = fields.some(([key, item]) => protectionKey.test(key) && Boolean(item));
          for (const [field, item] of fields) {
            if (typeof item !== "string") continue;
            if (digestValue.test(item) && !protectionKey.test(field)) {
              record(field);
              pinnedPaths.add(key(path));
            }
            if (sealed && /^(?:path|file|artifact|filename)$/i.test(field)) record(item);
          }
          if (sealed) pinnedPaths.add(key(path));
        }
        for (const child of Object.values(value)) walk(child);
      }
      walk(manifest);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      // An invalid candidate manifest may still reference other files.
      if (pinManifest.test(name) || checksumManifest.test(name) || sealedContent.test(text) || hexJsonValue.test(text)) uncertain(path);
    }
  }

  function safely(run: () => void, scanPath?: string, couldHidePin = true) {
    try {
      run();
    } catch (error) {
      if (error instanceof UnsafePath) report(error.message);
      else if (scanPath && unreadable(error)) {
        report(`${location(scanPath)}: entry could not be safely read`);
      } else throw error;
      if (scanPath && scanning && couldHidePin) uncertain(scanPath);
    }
  }

  function scan(path: string, recursive: boolean) {
    const name = basename(path);
    const manifest = isPinManifest(name);
    const shell = shellName.test(name) || shellConfiguration.test(path);
    const environment = envName.test(name);
    const couldHidePin = recursive || manifest;
    safely(() => {
      const info = inspect(root, path);
      if (info && !(info.mode & 0o444n)) {
        if (couldHidePin) uncertain(path);
        return;
      }
      if (info?.isDirectory()) {
        if (!recursive) return;
        for (const item of readdirSync(location(path)).sort()) scan(join(path, item), true);
      } else if (info?.isFile()) {
        // Git for Windows and its shell can run scripts without POSIX execute bits.
        const checkShebang = (process.platform === "win32" || (info.mode & 0o111n)) && !extname(name) && info.size <= 1024n * 1024n;
        if (!shell && !environment && !manifest && !checkShebang) return;
        const bytes = readRegular(root, path);
        if (!isUtf8(bytes)) {
          if (manifest) uncertain(path);
          return;
        }
        const text = bytes.toString("utf8");
        if (shell || environment || shellHeader.test(text)) reportReferences(path, text, shell || shellHeader.test(text));
        if (manifest) recordPins(path, text);
      } else if (couldHidePin) {
        uncertain(path);
      }
    }, path, couldHidePin);
  }

  for (const { path, kind } of classifiedRoot) {
    if (path.startsWith(preparingPrefix)) report(`${location(path)}: abandoned or active preparation; originals are untouched by this preparation`);
    const name = key(path);
    if (name === ".git" || name.startsWith(".engram-migration-")) continue;
    const selectedUserEntry = homeTrees.has(name) || selectedHomeFiles.has(name) || kind !== "other";
    const selectedClaudeEntry = claudeConfig && selectedClaudeEntries.has(name);
    scan(path, scope === "project" || (scope === "home" && selectedUserEntry) || selectedClaudeEntry);
  }

  for (const { hooks } of git) {
    if (!hooks) continue;
    const top = key(hooks).split(sep)[0]!;
    if (top === ".git" || (scope === "home" && !homeTrees.has(top))) {
      safely(() => { if (inspect(root, hooks, true)) scan(hooks, true); }, hooks);
    }
  }
  scanning = false;

  function isProtected(path: string, text: string): boolean {
    const sidecar = sidecarSuffixes.some((suffix) => Boolean(inspect(root, path + suffix, true)));
    let protectedPath = pinnedPaths.has("");
    for (let part = path; !protectedPath && part !== "."; part = dirname(part)) {
      protectedPath = pinnedPaths.has(key(part));
    }
    return protectedPath || sidecar || protectedSuffix.test(path) ||
      /\.sigstore\.json$/i.test(path) || sealedContent.test(text) ||
      (extname(path).toLowerCase() === ".json" && hexJsonValue.test(text));
  }

  let movePlugin = false;
  function entryKind(path: string, treeKind: ContentKind): ContentKind {
    if (treeKind === "assistant") return key(basename(path)) === key("SKILL.md") ? "assistant" : "copy";
    if (treeKind !== "state") return treeKind;
    const name = basename(path).toLowerCase();
    if (name.endsWith(".json")) return "state";
    if (name.endsWith(".md")) return "converted-markdown";
    if (name === "studio.html") return "studio-html";
    if (["config.yaml", "config.yml"].includes(name)) return "yaml";
    if (/\.ya?ml$/.test(name)) return "routing-schema";
    return "copy";
  }

  function plan(source: string, target: string, kind: ContentKind, directory = false, projectConfig = false) {
    source = normalize(source);
    target = normalize(target);
    safely(() => {
      const info = inspect(root, source, true);
      if (!info) return;
      if (uncertainPins && source !== target) {
        report(`${location(source)}: pin coverage uncertain; retain the original ${directory ? "directory" : "file"} path`);
        return;
      }
      if (source !== target && kind !== "assistant" && inspect(root, target, true)) collision(location(target));
      if (info.isSymbolicLink()) throw new UnsafePath(`Skipped symlink: ${location(source)}`);
      if (directory ? !info.isDirectory() : !info.isFile()) {
        report(`${location(source)}: unexpected file type; review manually`);
        return;
      }
      const inventory = treeEntries(root, source);
      if (kind === "assistant" && directory) {
        const skill = join(source, "SKILL.md");
        const version = join(source, skillVersionFile);
        const allowed = new Set([source, skill, version].map(key));
        const skillBytes = inspect(root, skill)?.isFile() ? readRegular(root, skill) : undefined;
        if (inventory.some((item) => !allowed.has(key(item.path))) ||
            !skillBytes || !isUtf8(skillBytes) || !generatedSkill(skillBytes.toString("utf8")) ||
            isProtected(skill, skillBytes.toString("utf8")) ||
            (inspect(root, version) && (!inspect(root, version)?.isFile() ||
              readRegular(root, version).toString("utf8") !== generatedSkillVersion ||
              isProtected(version, "")))) {
          report(`${location(source)}: review custom or unverified assistant skill directory`);
          return;
        }
      }
      const destinations = new Set<string>();
      const before: Array<{ path: string; mode: number; digest?: string }> = [];
      const entries: Entry[] = [];
      const renamed = new Map([[key(source), target]]);
      for (const item of inventory) {
        const original = item.directory ? undefined : readRegular(root, item.path);
        const contentKind = directory ? entryKind(item.path, kind) : kind;
        const name = basename(item.path);
        const managedHook = kind === "hook" || kind === "reference-hook";
        const shell = original !== undefined && (shellName.test(name) ||
          shellHeader.test(original.subarray(0, 512).toString("utf8")) || managedHook);
        const environment = !item.directory && envName.test(name);
        const validText = original !== undefined && isUtf8(original);
        const text = original && (shell || environment || contentKind !== "copy" || pinManifest.test(name) ||
          artifactManifest.test(name)) ? original.toString("utf8") : "";
        if (original && !validText && contentKind !== "copy") report(`${location(item.path)}: invalid UTF-8; preserve bytes`);
        if ((shell || environment) && validText && !managedHook) reportReferences(item.path, text, shell);
        const protectedByPin = !item.directory && isProtected(item.path, text || original!.subarray(0, 512).toString("utf8"));
        const yamlIntegrity = !protectedByPin && validText && /\.ya?ml$/i.test(name) &&
          hasYamlIntegrityFields(parseDocument(original!.toString("utf8")));
        const protectedFile = protectedByPin || yamlIntegrity;
        if (protectedFile && (source !== target || (validText && hasLegacyReference(text, contentKind)))) {
          const reason = yamlIntegrity ? "YAML integrity fields" : "signed or digest-pinned artifact";
          report(`${location(item.path)}: ${reason}; preserve bytes and verify external references`);
        }
        const manualFile = protectedFile || environment || (shell && !managedHook);
        if (kind === "assistant" && source === target && !hasLegacyReference(text, kind)) return;
        if (projectConfig && (manualFile || !validText)) {
          if (!protectedFile && validText) report(`${location(item.path)}: shell content; retain the configuration path`);
          return;
        }
        if (manualFile && item.path === source) return;

        const versionMarker = kind === "assistant" && directory && key(name) === key(skillVersionFile);
        const destinationName = versionMarker ? ".engram_version" : name.replace(workingName, workingTarget);
        const destination = renamed.get(key(item.path)) ?? join(renamed.get(key(dirname(item.path)))!,
          manualFile || uncertainPins ? name : destinationName);
        if (destinations.has(key(destination))) collision(location(destination));
        destinations.add(key(destination));
        renamed.set(key(item.path), destination);
        const integrationPath = kind === "assistant" && directory ? join(source, "SKILL.md")
          : claudeConfig && key(item.path) === key("settings.json") ? ".claude/settings.json" : item.path;
        let blocked = false;
        const modified = manualFile || !validText || uncertainPins || contentKind === "copy" ?
          text : migrateText(text, contentKind, location(item.path), (message, disposition) => {
            if (disposition !== "advisory") blocked = true;
            report(message);
          }, projectConfig ? currentStateName : undefined, integrationPath, movePlugin);
        if (managedHook && validText && modified === text) reportReferences(item.path, text, true);
        if (projectConfig && blocked) return;
        if (kind === "assistant" && directory && contentKind === "assistant" && modified === text) {
          report(`${location(source)}: review custom or unverified assistant skill directory`);
          return;
        }
        if (source === item.path && kind === "assistant" && !directory && modified === text) {
          if (uncertainPins) report(`${location(source)}: assistant entry retained because pin coverage is uncertain`);
          return;
        }
        const data = modified === text ? undefined : Buffer.from(modified);
        const originalDigest = original && digest(original);
        before.push({ path: item.path, mode: item.mode, digest: originalDigest });
        entries.push({ source: item.path, target: destination, directory: item.directory, mode: item.mode,
          digest: data ? digest(data) : originalDigest, data });
      }
      const beforeDigest = entryFingerprint(before, source);
      const after = entryFingerprint(entries.map((entry) => ({ ...entry, path: entry.target })), target);
      if (source === target && beforeDigest === after) return;
      if (source !== target) {
        if (handledTargets.has(key(target)) || inspect(root, target, true)) collision(location(target));
        handledTargets.add(key(target));
      }
      changes.push({ source, target, before: beforeDigest, after, entries });
    }, source);
  }

  function planSkill(base: string) {
    plan(join(base, oldName), join(base, newName), "assistant", true);
    const installed = join(base, newName);
    const skill = join(installed, "SKILL.md");
    plan(skill, skill, "assistant");
    const version = join(installed, skillVersionFile);
    safely(() => {
      if (!inspect(root, version)?.isFile()) return;
      if (!uncertainPins && inspect(root, skill)?.isFile() && generatedSkill(readRegular(root, skill).toString("utf8")) &&
          readRegular(root, version).toString("utf8") === generatedSkillVersion) {
        plan(version, version.replace(skillVersionFile, ".engram_version"), "copy");
      } else report(`${location(version)}: review unverified assistant version marker`);
    });
  }
  if (claudeConfig) plan("settings.json", "settings.json", "client-json");
  if (scope === "claude") {
    planSkill("skills");
    plan("CLAUDE.md", "CLAUDE.md", "markdown");
    return changes;
  }

  if (!uncertainPins && stateNames.filter((path) => inspect(root, path, true)).length > 1) collision(location(currentStateName));
  for (const source of stateNames) plan(source, currentStateName, "state", true);
  const currentConfigs = classifiedRoot.filter(({ name }) => name === "engram.yaml" || name === "engram.yml");
  if (classifiedRoot.some(({ kind, name }) => kind === "config" && /\.ya?ml$/.test(name)) && currentConfigs.length) {
    collision(location(currentConfigs[0]!.path));
  }
  for (const { path, name, kind } of classifiedRoot) {
    if (kind === "config") {
      const yaml = /\.ya?ml$/.test(name);
      plan(path, name.replace(oldName, newName), yaml ? "yaml" : "ignore", false, yaml);
    } else if (kind === "legacy-working") {
      const directory = inspect(root, path, true)?.isDirectory();
      plan(path, workingTarget + path.slice(legacyWorkingPrefix.length),
        directory ? "state" : entryKind(path, "state"), directory);
    }
  }
  function planCurrentState(path: string) {
    safely(() => {
      const info = inspect(root, path);
      if (!info) return;
      const target = uncertainPins ? path : join(dirname(path), basename(path).replace(workingName, workingTarget));
      if (path !== target) {
        plan(path, target, info.isDirectory() ? "state" : entryKind(path, "state"), info.isDirectory());
      } else if (info.isDirectory()) {
        for (const name of readdirSync(location(path)).sort()) planCurrentState(join(path, name));
      } else if (info.isFile()) {
        const kind = entryKind(path, "state");
        if (kind !== "copy") plan(path, path, kind);
      }
    }, path);
  }
  planCurrentState(currentStateName);
  for (const { path, name, kind } of classifiedRoot) {
    if (kind !== "state") continue;
    if (rootStateFiles.includes(name)) plan(path, path, "state");
    else planCurrentState(path);
  }

  if (scope === "project") {
    for (const { path, kind } of classifiedRoot) {
      if (kind !== "other" || !/\.(?:json|ya?ml)$/i.test(path) || (claudeConfig && key(path) === key("settings.json"))) continue;
      safely(() => {
        if (inspect(root, path)?.isFile()) plan(path, path, "routing-schema");
      }, path);
    }
  }

  for (const path of assistantFiles) {
    if (path !== openCodePlugin) plan(path, path.replace(oldName, newName), "assistant");
  }
  for (const base of assistantSkillDirs) planSkill(base);
  for (const path of markdownFiles) plan(path, path, "markdown");
  for (const path of assistantTomlFiles) plan(path, path, "client-toml");

  // Retarget the exact installer registration together with its plugin.
  const alternateConfig = assistantJsonFiles.filter((path) => path !== openCodeConfig && path.includes("opencode.json"));
  let alternateRegistration = false;
  for (const path of alternateConfig) {
    try {
      if (!inspect(root, path)?.isFile()) continue;
      const bytes = readRegular(root, path);
      if (!isUtf8(bytes)) {
        alternateRegistration = true;
        continue;
      }
      const text = bytes.toString("utf8");
      const config = JSON.parse(text) as { plugin?: unknown } | null;
      const plugins = config?.plugin;
      if (text.includes(openCodePlugin) || (Array.isArray(plugins) &&
          plugins.some((item) => typeof item === "string" && key(slashPath(item)) === key(openCodePlugin)))) {
        alternateRegistration = true;
      }
    } catch (error) {
      if (!(error instanceof UnsafePath || error instanceof SyntaxError) && !unreadable(error)) throw error;
      alternateRegistration = true;
    }
  }
  const pluginIndex = changes.length;
  if (!alternateRegistration) plan(openCodePlugin, openCodePluginTarget, "assistant");
  movePlugin = changes.length > pluginIndex;
  const configIndex = changes.length;
  plan(openCodeConfig, openCodeConfig, "client-json");
  if (movePlugin && inspect(root, openCodeConfig, true)) {
    const configData = changes[configIndex]?.entries[0]?.data;
    const plugins: unknown = configData && JSON.parse(configData.toString("utf8")).plugin;
    const paths = Array.isArray(plugins) ? plugins.filter((item) => typeof item === "string").map((item) => key(slashPath(item))) : [];
    const replacements = paths.filter((path) => path === key(openCodePluginTarget)).length;
    if (replacements > 1 || (replacements && paths.includes(key(openCodePlugin)))) collision(location(openCodeConfig));
    if (!replacements) {
      changes.splice(pluginIndex, 1);
      report(`${location(openCodePlugin)}: review plugin and configuration together`);
    }
  } else if (alternateRegistration && inspect(root, openCodePlugin, true)) {
    report(`${location(openCodePlugin)}: review alternate OpenCode plugin registration`);
  }
  for (const path of assistantJsonFiles) if (path !== openCodeConfig) plan(path, path, "client-json");
  const plannedHooks = new Set<string>();
  if (scope === "project") {
    plan(".gitignore", ".gitignore", "ignore");
    plan(".gitattributes", ".gitattributes", "attributes");
  }
  for (const { config, hooks } of git) {
    plan(config, config, "git-config");
    if (!hooks || plannedHooks.has(key(hooks))) continue;
    plannedHooks.add(key(hooks));
    for (const name of hookFiles) plan(join(hooks, name), join(hooks, name), "hook");
    const refHook = join(hooks, referenceTransactionHook);
    plan(refHook, refHook, "reference-hook");
    for (const name of extraHookFiles) {
      const path = join(hooks, name);
      safely(() => {
        if (!inspect(root, path)?.isFile()) return;
        const bytes = readRegular(root, path);
        if (isUtf8(bytes)) reportReferences(path, bytes.toString("utf8"), true);
      }, path);
    }
  }
  return changes;
}

function runMigration(options: LegacyStateOptions): LegacyStateResult {
  const root = checkedRoot(options.root ?? ".");
  const user = options.userDirectory === undefined ? undefined : checkedRoot(options.userDirectory);
  // A Windows file ID can exceed Number's integer precision.
  const sharedRoot = user !== undefined &&
    sameEntry(lstatSync(root, { bigint: true }), lstatSync(user, { bigint: true }));
  const home = sharedRoot ? root : user;
  const reports = new Set<string>();
  const report = (message: string) => reports.add(message);
  const env = options.env ?? process.env;
  const directories = home ? [...new Set([root, home])] : [root];
  let claudeConfig: string | undefined;
  if (home && env.CLAUDE_CONFIG_DIR) {
    const configured = resolve(env.CLAUDE_CONFIG_DIR);
    try {
      const entry = lstatSync(configured, { bigint: true, throwIfNoEntry: false });
      if (entry) {
        if (!entry.isDirectory()) throw new UnsafePath(`${configured}: expected a Claude config directory`);
        const checked = checkedRoot(configured);
        // Both ordinary scopes already inspect their own .claude directory.
        const alreadyCovered = directories.some((directory) => {
          const usual = lstatSync(join(directory, ".claude"), { bigint: true, throwIfNoEntry: false });
          return usual && sameEntry(entry, usual);
        });
        if (!alreadyCovered) {
          claudeConfig = directories.find((directory) => sameEntry(entry, lstatSync(directory, { bigint: true }))) ?? checked;
          if (!directories.includes(claudeConfig)) directories.push(claudeConfig);
        }
      }
    } catch (error) {
      if (!(error instanceof UnsafePath) && !unreadable(error)) throw error;
      report(`${configured}: could not safely inspect CLAUDE_CONFIG_DIR`);
    }
  }
  const envNames = Object.keys(env).filter((name) => legacyEnvironmentNames.has(name)).sort();
  if (envNames.length) report(`Process environment: migrate ${envNames.join(", ")} manually`);
  if (home) {
    const cache = process.platform === "win32" ? env.LOCALAPPDATA ?? join(home, "AppData", "Local")
      : env.XDG_CACHE_HOME ?? join(home, ".cache");
    if (existsSync(join(cache, oldName, "faster-whisper"))) {
      report("Legacy Whisper model cache detected. Set ENGRAM_WHISPER_CACHE_DIR to reuse it or use the current default cache.");
    }
  }
  const scopes = directories.map((directory) => {
    const ignoreCase = caseInsensitive(directory);
    const pending = readPending(directory);
    if (pending) verifyPending(directory, pending);
    const scopeReports = new Set<string>(pending?.journal.version === 2 ? pending.journal.reports : undefined);
    const scope = directory === root ? "project" : directory === home ? "home" : "claude";
    const addReport = (message: string) => scopeReports.add(message);
    const integrations = scope === "claude" ? [] : readGitIntegrations(directory, scope === "home", ignoreCase, addReport, pending);
    if (sharedRoot && scope === "project") integrations.push(...readGitIntegrations(directory, true, ignoreCase, addReport, pending));
    const plan = pending ? [] : planRoot(directory, scope, integrations, ignoreCase, addReport, directory === claudeConfig);
    const entries = pending?.journal.changes ?? plan;
    validateChanges(directory, entries, ignoreCase);
    verifyHookLocations(directory, integrations, entries, ignoreCase);
    for (const message of scopeReports) report(message);
    return { root: directory, pending, plan, ignoreCase, reports: [...scopeReports] };
  });
  const changes = scopes.flatMap((scope) => (scope.pending?.journal.changes ?? scope.plan).map(
    ({ source, target }) => ({ root: scope.root, source: normalize(source), target: normalize(target) }),
  ));
  if (changes.length || envNames.includes("GRAPHIFY_STORE")) {
    for (const note of databaseNotes) report(note);
  }
  const pathsByScope = new Map(scopes.map((scope) => [scope.root, changes.filter((change) => change.root === scope.root)
    .flatMap(({ source, target }) => [join(scope.root, source), join(scope.root, target)])]));
  for (const outer of scopes) {
    for (const inner of scopes) {
      if (outer === inner || !hasAncestor(inner.root, outer.root)) continue;
      const ignoreCase = outer.ignoreCase || inner.ignoreCase;
      const overlaps = pathsByScope.get(outer.root)!.some((path) =>
        isInside(path, inner.root, ignoreCase) || (inner.root === root && isInside(inner.root, path, ignoreCase)) ||
        pathsByScope.get(inner.root)!.some((other) => isInside(other, path, ignoreCase) || isInside(path, other, ignoreCase)));
      if (overlaps) collision("overlapping project and user directories");
    }
  }
  const backups: string[] = [];
  for (const scope of scopes) {
    if (scope.pending) report(`${scope.root}: resume the verified pending migration`);
  }
  if (options.apply && changes.length) {
    for (const scope of scopes) if (scope.pending) verifyClaimAvailable(scope.root, scope.pending);
    const prepared = scopes.map((scope) => ({
      root: scope.root,
      pending: scope.pending ?? (scope.plan.length ? prepare(scope.root, scope.plan, scope.reports) : undefined),
    }));
    for (const scope of prepared) if (scope.pending) backups.push(finish(scope.root, scope.pending));
  }
  return { dryRun: !options.apply, changes, backups, reports: [...reports] };
}

function hasAncestor(directory: string, ancestor: string): boolean {
  const identity = lstatSync(ancestor, { bigint: true });
  let parent = dirname(directory);
  while (parent !== directory) {
    if (sameEntry(lstatSync(parent, { bigint: true }), identity)) return true;
    directory = parent;
    parent = dirname(directory);
  }
  return false;
}

export function migrateLegacyState(options: LegacyStateOptions = {}): LegacyStateResult {
  try {
    return runMigration(options);
  } catch (error) {
    if (!options.apply) throw error;
    throw new Error(`${(error as Error).message}\n` +
      "Recovery: once the migration owner has stopped, clear the reported conflict and rerun with --apply.\n" +
      "Rollback: keep the pending or dated backup directory. Use plan.json in reverse change order. " +
      "For each saved original under originals/<source>, first move any published target aside, " +
      "then restore the saved original to <source>. Leave entries without a saved original in place. " +
      "Keep conflicting files and the journal for inspection. After verifying all restored paths, move the pending directory aside.",
      { cause: error });
  }
}

export function legacyMigrationToText(result: LegacyStateResult): string {
  return [
    result.dryRun ? "Engram migration plan (use --apply to write)" : "Engram migration",
    ...(result.changes.length ? result.changes.map(({ root, source, target }) =>
      `- ${root}: ${source === target ? `update ${source}` : `${source} -> ${target}`}`) : [
      result.reports.length ? "No automatic changes to apply. See the reported locations below." : "No automatic changes to apply.",
    ]),
    ...result.backups.map((backup) => `Backup: ${backup}`),
    ...result.reports.map((report) => `- ${report}`),
  ].join("\n");
}
