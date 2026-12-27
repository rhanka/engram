import { isUtf8 } from "node:buffer";
import { readdirSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { collision, generatedSkill, migrateText } from "./legacy-state-content.js";
import type { ContentKind } from "./legacy-state-content.js";
import {
  assistantFiles, assistantJsonFiles, assistantSkillDirs, assistantTomlFiles, configNames, currentStateName,
  currentMergeConfigPrefix, databaseNotes, extraHookFiles, hookFiles, legacyMergeConfigPrefix, legacyEnvironmentNames, legacyShell, markdownFiles, newName, oldName,
  generatedSkillVersion, openCodeConfig, openCodePlugin, openCodePluginTarget, skillVersionFile,
  stateNames, stateReference, workingName, workingTarget,
} from "./legacy-state-names.js";
import {
  checkedRoot, digest, entryFingerprint, finish, inspect, prepare, preparingPrefix,
  readPending, readRegular, treeEntries, UnsafePath, validateChanges, verifyClaimAvailable, verifyPending,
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
const sealedContent = /-----BEGIN (?:PGP SIGNED MESSAGE|PGP SIGNATURE|SSH SIGNATURE)-----|"(?:signatures?|signed|digest|sha256|sha512|integrity|contentDigest|pinnedDigest)"\s*:\s*(?:"[^"]+"|\{|\[|true)/i;
const shellName = /(?:\.(?:sh|bash|zsh|fish|ksh|ps1|bat|cmd)|^\.(?:bashrc|zshrc|bash_profile|zprofile|profile|envrc))$/i;
const envName = /^\.env(?:\.|$)|\.(?:env|envrc)$/i;
const shellHeader = /^#![^\n]*\b(?:sh|bash|zsh|fish|ksh|dash|pwsh)\b/;
const shellConfiguration = /(?:^|[/\\])(?:Dockerfile(?:\.[^/\\]+)?|Makefile)$|^\.github[/\\]workflows[/\\].+\.ya?ml$/i;
const pinManifest = /(?:^|[-_.])(?:manifests?|lock|pins?)(?:[-_.]|$)/i;
const checksumManifest = /^(?:SHA(?:256|512)SUMS|checksums)(?:\.[\w.-]+)?$/i;
const artifactManifest = /^(?:bundle|graph)\.json$/i;
const digestValue = /^(?:[a-f\d]{64}|[a-f\d]{128})$/i;
const hexJsonValue = /:\s*"(?:[a-f\d]{64}|[a-f\d]{128})"\s*(?=[,}])/i;
const protectionKey = /^(?:signatures?|signed|digest|sha256|sha512|integrity|contentDigest|pinnedDigest)$/i;
const sidecarSuffixes = [".sig", ".asc", ".minisig", ".sha256", ".sha512", ".digest", ".integrity", ".sigstore", ".sigstore.json"];
const homeTrees = new Set([currentStateName, ...stateNames, ".config", ".aider",
  ...[...assistantSkillDirs, ...assistantFiles, ...assistantJsonFiles, ...assistantTomlFiles, ...markdownFiles]
    .filter((path) => path.includes("/")).map((path) => path.split("/")[0]!)]);

function isInside(parent: string, child: string): boolean {
  const path = relative(parent, child);
  return path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path);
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
  root: string, home: boolean, report: (message: string) => void, pending?: Pending,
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
        if (!isInside(root, resolved)) {
          report(`${location}: custom Git hooks path outside the project; review manually`);
          hooks = undefined;
          continue;
        }
        hooks = relative(root, resolved);
        const hookParts = (process.platform === "win32" || process.platform === "darwin" ? hooks.toLowerCase() : hooks).split(sep);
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

function verifyHookLocations(root: string, integrations: GitIntegration[], changes: Change[]) {
  for (const { config, hooks } of integrations) {
    if (!hooks) continue;
    const directory = join(root, hooks);
    for (const change of changes) {
      if ([change.source, change.target].some((path) => isInside(join(root, path), directory))) {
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

function planRoot(root: string, home: boolean, git: GitIntegration[], report: (message: string) => void): PlannedChange[] {
  const changes: PlannedChange[] = [];
  const pinnedPaths = new Set<string>();
  const handledTargets = new Set<string>();
  const rootNames = readdirSync(root).sort();
  const location = (path: string) => join(root, path);

  let uncertainPins = false;
  let scanning = true;
  const reportedReferences = new Set<string>();

  function reportReferences(path: string, text: string, shell: boolean) {
    if (reportedReferences.has(path)) return;
    reportedReferences.add(path);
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
      for (const base of [dirname(location(path)), root]) {
        const resolved = resolve(base, target);
        if (!isInside(root, resolved)) continue;
        const pathInScope = relative(root, resolved);
        const [top, ...tail] = pathInScope.split(sep);
        const currentTop = stateNames.includes(top!) ? currentStateName : top!.replace(workingName, workingTarget);
        pinnedPaths.add(pathInScope);
        pinnedPaths.add(join(currentTop, ...tail));
        pinnedPaths.add(stateReference(pathInScope));
      }
    };
    const name = basename(path);
    if (checksumManifest.test(name) && extname(name) !== ".json") {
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
    if (extname(name) !== ".json") {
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
          for (const [key, item] of fields) {
            if (typeof item !== "string") continue;
            if (digestValue.test(item) && !protectionKey.test(key)) {
              record(key);
              pinnedPaths.add(path);
            }
            if (sealed && /^(?:path|file|artifact|filename)$/i.test(key)) record(item);
          }
          if (sealed) pinnedPaths.add(path);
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

  function safely(run: () => void, scanPath?: string) {
    try {
      run();
    } catch (error) {
      if (error instanceof UnsafePath) report(error.message);
      else if (scanPath && ["EACCES", "EPERM", "ENOENT", "ELOOP"].includes((error as NodeJS.ErrnoException).code ?? "")) {
        report(`${location(scanPath)}: entry could not be safely read`);
      } else throw error;
      if (scanPath && scanning) uncertain(scanPath);
    }
  }

  function scan(path: string, recursive: boolean) {
    safely(() => {
      const info = inspect(root, path);
      if (info && !(info.mode & 0o444)) {
        uncertain(path);
        return;
      }
      if (info?.isDirectory()) {
        if (!recursive) return;
        for (const item of readdirSync(location(path)).sort()) scan(join(path, item), true);
      } else if (info?.isFile()) {
        const name = basename(path);
        const shell = shellName.test(name) || shellConfiguration.test(path);
        const environment = envName.test(name);
        const manifest = pinManifest.test(name) || checksumManifest.test(name) || artifactManifest.test(name);
        const checkExecutable = (info.mode & 0o111) && !extname(name) && info.size <= 1024 * 1024;
        if (!shell && !environment && !manifest && !checkExecutable) return;
        const bytes = readRegular(root, path);
        if (manifest && !isUtf8(bytes)) {
          uncertain(path);
          return;
        }
        const text = bytes.toString("utf8");
        if (shell || environment || shellHeader.test(text)) reportReferences(path, text, shell || shellHeader.test(text));
        if (manifest) recordPins(path, text);
      } else {
        uncertain(path);
      }
    }, path);
  }

  for (const path of rootNames) {
    if (path.startsWith(preparingPrefix)) report(`${location(path)}: abandoned or active preparation; originals are untouched by this preparation`);
    if (path === ".git" || path.startsWith(".engram-migration-")) continue;
    const selectedUserTree = homeTrees.has(path) || workingName.test(path) || path.startsWith(workingTarget);
    scan(path, !home || selectedUserTree);
  }

  for (const { hooks } of git) {
    if (hooks?.startsWith(".git" + sep) && inspect(root, hooks, true)) scan(hooks, true);
  }
  scanning = false;

  function isProtected(path: string, text: string): boolean {
    const sidecar = sidecarSuffixes.some((suffix) => Boolean(inspect(root, path + suffix, true)));
    let protectedPath = pinnedPaths.has("");
    for (let part = path; !protectedPath && part !== "."; part = dirname(part)) {
      protectedPath = pinnedPaths.has(part);
    }
    return protectedPath || sidecar || protectedSuffix.test(path) ||
      /\.sigstore\.json$/i.test(path) || sealedContent.test(text) ||
      (extname(path) === ".json" && hexJsonValue.test(text));
  }

  let movePlugin = false;
  function entryKind(path: string, treeKind: ContentKind): ContentKind {
    if (treeKind === "assistant") return basename(path) === "SKILL.md" ? "assistant" : "copy";
    if (treeKind !== "state") return treeKind;
    if (extname(path) === ".json") return "state";
    if (["config.yaml", "config.yml"].includes(basename(path))) return "yaml";
    return "copy";
  }

  function plan(source: string, target: string, kind: ContentKind, directory = false, projectConfig = false) {
    safely(() => {
      const info = inspect(root, source, true);
      if (!info) return;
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
        const allowed = new Set([source, skill, version]);
        if (uncertainPins || inventory.some((item) => !allowed.has(item.path)) ||
            !inspect(root, skill)?.isFile() || !generatedSkill(readRegular(root, skill).toString("utf8")) ||
            isProtected(skill, readRegular(root, skill).toString("utf8")) ||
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
      const renamed = new Map([[source, target]]);
      for (const item of inventory) {
        const original = item.directory ? undefined : readRegular(root, item.path);
        const contentKind = directory ? entryKind(item.path, kind) : kind;
        const name = basename(item.path);
        const shell = original !== undefined && (shellName.test(name) || shellHeader.test(original.subarray(0, 512).toString("utf8")) || kind === "hook");
        const environment = !item.directory && envName.test(name);
        const validText = original !== undefined && isUtf8(original);
        const text = original && (shell || environment || contentKind !== "copy" || pinManifest.test(name) ||
          artifactManifest.test(name)) ? original.toString("utf8") : "";
        if (original && !validText && contentKind !== "copy") report(`${location(item.path)}: invalid UTF-8; preserve bytes`);
        if ((shell || environment) && validText) reportReferences(item.path, text, shell);
        const protectedFile = !item.directory && isProtected(item.path, text || original!.subarray(0, 512).toString("utf8"));
        if (protectedFile) report(`${location(item.path)}: signed or digest-pinned artifact; preserve bytes and verify external references`);
        const manualFile = protectedFile || environment || (shell && kind !== "hook");
        if (manualFile && item.path === source) return;

        const destination = renamed.get(item.path) ?? join(renamed.get(dirname(item.path))!,
          manualFile || uncertainPins ? name : name.replace(workingName, workingTarget));
        if (destinations.has(destination)) collision(location(destination));
        destinations.add(destination);
        renamed.set(item.path, destination);
        const modified = manualFile || !validText || uncertainPins || contentKind === "copy" ?
          text : migrateText(text, contentKind, location(item.path), report, projectConfig ? currentStateName : undefined, item.path, movePlugin);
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
        if (handledTargets.has(target) || inspect(root, target, true)) collision(location(target));
        handledTargets.add(target);
      }
      changes.push({ source, target, before: beforeDigest, after, entries });
    }, source);
  }

  if (stateNames.filter((path) => inspect(root, path, true)).length > 1) collision(location(currentStateName));
  for (const source of stateNames) plan(source, currentStateName, "state", true);
  if (configNames.some((path) => /\.ya?ml$/.test(path) && inspect(root, path, true)) &&
      ["engram.yaml", "engram.yml"].some((path) => inspect(root, path, true))) {
    collision(location("engram.yaml / engram.yml"));
  }
  for (const name of configNames) plan(name, name.replace(oldName, newName), name.endsWith("ignore") ? "ignore" : "yaml", false, /\.ya?ml$/.test(name));
  for (const working of rootNames.filter((name) => workingName.test(name))) {
    const directory = inspect(root, working, true)?.isDirectory();
    plan(working, working.replace(workingName, workingTarget), directory ? "state" : entryKind(working, "state"), directory);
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
  for (const path of ["graph.json", "flows.json", "scene.json", "bundle.json", "detect.json"]) {
    plan(path, path, "state");
  }

  for (const path of assistantFiles) {
    if (path !== openCodePlugin) plan(path, path.replace(oldName, newName), "assistant");
  }
  for (const base of assistantSkillDirs) {
    plan(join(base, oldName), join(base, newName), "assistant", true);
    const installed = join(base, newName);
    const version = join(installed, skillVersionFile);
    safely(() => {
      if (!inspect(root, version)?.isFile()) return;
      const skill = join(installed, "SKILL.md");
      if (!uncertainPins && inspect(root, skill)?.isFile() && generatedSkill(readRegular(root, skill).toString("utf8")) &&
          readRegular(root, version).toString("utf8") === generatedSkillVersion) {
        plan(version, version.replace(skillVersionFile, ".engram_version"), "copy");
      } else report(`${location(version)}: review unverified assistant version marker`);
    });
  }
  const aider = join(".aider", oldName);
  plan(aider, join(".aider", newName), "assistant", true);
  for (const path of markdownFiles) plan(path, path, "markdown");
  for (const path of assistantTomlFiles) plan(path, path, "client-toml");

  // Retarget the exact installer registration together with its plugin.
  const alternateConfig = assistantJsonFiles.filter((path) => path !== openCodeConfig && path.includes("opencode.json"));
  let alternateRegistration = false;
  for (const path of alternateConfig) {
    try {
      if (inspect(root, path)?.isFile() && readRegular(root, path).includes(openCodePlugin)) alternateRegistration = true;
    } catch (error) {
      if (!(error instanceof UnsafePath)) throw error;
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
    if (!Array.isArray(plugins) || !plugins.includes(openCodePluginTarget) || plugins.includes(openCodePlugin)) {
      changes.splice(pluginIndex, 1);
      report(`${location(openCodePlugin)}: review plugin and configuration together`);
    }
  } else if (alternateRegistration && inspect(root, openCodePlugin, true)) {
    report(`${location(openCodePlugin)}: review alternate OpenCode plugin registration`);
  }
  for (const path of assistantJsonFiles) if (path !== openCodeConfig) plan(path, path, "client-json");
  const plannedHooks = new Set<string>();
  if (!home) {
    plan(".gitignore", ".gitignore", "ignore");
    plan(".gitattributes", ".gitattributes", "attributes");
  }
  for (const { config, hooks } of git) {
    plan(config, config, "git-config");
    if (!hooks || plannedHooks.has(hooks)) continue;
    plannedHooks.add(hooks);
    for (const name of hookFiles) plan(join(hooks, name), join(hooks, name), "hook");
    for (const name of extraHookFiles) {
      const path = join(hooks, name);
      safely(() => {
        if (inspect(root, path)?.isFile()) reportReferences(path, readRegular(root, path).toString("utf8"), true);
      }, path);
    }
  }
  return changes;
}

function runMigration(options: LegacyStateOptions): LegacyStateResult {
  const root = checkedRoot(options.root ?? ".");
  const home = options.userDirectory === undefined ? undefined : checkedRoot(options.userDirectory);
  const reports = new Set(databaseNotes);
  const report = (message: string) => reports.add(message);
  const envNames = Object.keys(options.env ?? process.env).filter((name) => legacyEnvironmentNames.has(name)).sort();
  if (envNames.length) report(`Process environment: migrate ${envNames.join(", ")} manually`);
  const scopes = [...new Set(home ? [root, home] : [root])].map((directory) => {
    const pending = readPending(directory);
    if (pending) verifyPending(directory, pending);
    const scopeReports = new Set<string>(pending?.journal.version === 2 ? pending.journal.reports : undefined);
    const isHome = directory !== root;
    const addReport = (message: string) => scopeReports.add(message);
    const integrations = readGitIntegrations(directory, isHome, addReport, pending);
    if (directory === root && directory === home) integrations.push(...readGitIntegrations(directory, true, addReport, pending));
    const plan = pending ? [] : planRoot(directory, isHome, integrations, addReport);
    const entries = pending?.journal.changes ?? plan;
    validateChanges(directory, entries);
    verifyHookLocations(directory, integrations, entries);
    for (const message of scopeReports) report(message);
    return { root: directory, pending, plan, reports: [...scopeReports] };
  });
  const changes = scopes.flatMap((scope) => (scope.pending?.journal.changes ?? scope.plan).map(
    ({ source, target }) => ({ root: scope.root, source, target }),
  ));
  const projectPaths = changes.filter((change) => change.root === root)
    .flatMap(({ source, target }) => [join(root, source), join(root, target)]);
  const userPaths = home && home !== root ? changes.filter((change) => change.root === home)
    .flatMap(({ source, target }) => [join(home, source), join(home, target)]) : [];
  if (home && home !== root && (projectPaths.some((path) => isInside(path, home)) ||
      userPaths.some((path) => isInside(path, root) ||
        projectPaths.some((other) => isInside(other, path) || isInside(path, other))))) {
    collision("overlapping project and user directories");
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
      `- ${root}: ${source === target ? `update ${source}` : `${source} -> ${target}`}`) : ["No automatic changes to apply. See the reported locations below."]),
    ...result.backups.map((backup) => `Backup: ${backup}`),
    ...result.reports.map((report) => `- ${report}`),
  ].join("\n");
}
