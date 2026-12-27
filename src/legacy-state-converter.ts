import { readdirSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { collision, migrateText } from "./legacy-state-content.js";
import type { ContentKind } from "./legacy-state-content.js";
import {
  assistantFiles, assistantJsonFiles, assistantSkillDirs, assistantTomlFiles, configNames, currentStateName,
  databaseNotes, extraHookFiles, hookFiles, legacyEnv, legacyShell, markdownFiles, newName, oldName,
  stateNames, workingName, workingTarget,
} from "./legacy-state-names.js";
import {
  backupPrefix, checkedRoot, digest, entryFingerprint, finish, inspect, prepare, preparingPrefix,
  readPending, readRegular, treeEntries, UnsafePath, verifyPending,
} from "./legacy-state-transaction.js";
import type { Entry, PlannedChange } from "./legacy-state-transaction.js";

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
const scanExcluded = new Set([".git", "node_modules", "dist", "build", ".venv", "venv", ".engram",
  ...stateNames, ...assistantSkillDirs.map((path) => path.split("/")[0]!)]);
const pinManifest = /(?:^|[-_.])(?:manifest|lock|pins?)(?:[-_.]|$)|^SHA(?:256|512)SUMS$/i;

function isInside(parent: string, child: string): boolean {
  const path = relative(parent, child);
  return path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path);
}

function planRoot(root: string, home: boolean, report: (message: string) => void): PlannedChange[] {
  const changes: PlannedChange[] = [];
  const pinnedPaths = new Set<string>();
  const handledTargets = new Set<string>();
  const rootNames = readdirSync(root).sort();
  const location = (path: string) => join(root, path);

  function reportReferences(path: string, text: string, shell: boolean) {
    const names = [...new Set(text.match(legacyEnv) ?? [])].sort();
    if (names.length) report(`${location(path)}: legacy environment variables ${names.join(", ")}`);
    if (shell && legacyShell.test(text)) report(`${location(path)}: legacy shell script reference; update manually`);
  }

  function recordPins(path: string, text: string) {
    if (!pinManifest.test(basename(path))) return;
    const record = (target: string) => {
      if (!isAbsolute(target)) pinnedPaths.add(join(dirname(path), target));
    };
    for (const line of text.split(/\r?\n/)) {
      const checksum = /^[a-f\d]{64,128}[ \t]+\*?(.+)$/i.exec(line);
      if (checksum) record(checksum[1]!);
    }
    try {
      const manifest = JSON.parse(text) as unknown;
      function walk(value: unknown) {
        if (!value || typeof value !== "object") return;
        if (!Array.isArray(value)) {
          for (const [key, item] of Object.entries(value)) {
            if (typeof item === "string" && /^[a-f\d]{64,128}$/i.test(item) && /[./\\]/.test(key)) record(key);
            if (/^(?:path|file|artifact|filename)$/i.test(key) && typeof item === "string" && sealedContent.test(JSON.stringify(value))) {
              record(item);
            }
          }
        }
        for (const child of Object.values(value)) walk(child);
      }
      walk(manifest);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }

  function scan(path: string, recursive: boolean) {
    const info = inspect(root, path);
    if (info?.isDirectory()) {
      if (scanExcluded.has(basename(path)) || path.startsWith(".engram-migration-")) return;
      if (recursive) {
        for (const item of readdirSync(location(path)).sort()) {
          scan(join(path, item), true);
        }
      }
    } else if (info?.isFile()) {
      const name = basename(path);
      const shell = shellName.test(name) || shellConfiguration.test(path);
      const environment = envName.test(name);
      const manifest = pinManifest.test(name);
      const checkExecutable = (info.mode & 0o111) && !extname(name);
      if (!shell && !environment && !manifest && !checkExecutable) return;
      if (checkExecutable && !shell && !environment && !manifest && info.size > 1024 * 1024) return;
      const text = readRegular(root, path).toString("utf8");
      if (shell || environment || shellHeader.test(text)) reportReferences(path, text, shell || shellHeader.test(text));
      if (manifest) recordPins(path, text);
    }
  }

  function safely(run: () => void) {
    try {
      run();
    } catch (error) {
      if (!(error instanceof UnsafePath)) throw error;
      report(error.message);
    }
  }

  for (const path of rootNames) {
    if (path.startsWith(preparingPrefix)) report(`${location(path)}: abandoned or active preparation; originals are untouched by this preparation`);
    if (!path.startsWith(backupPrefix)) safely(() => scan(path, !home));
  }
  function scanStatePins(path: string) {
    safely(() => {
      const info = inspect(root, path);
      if (info?.isDirectory()) {
        for (const name of readdirSync(location(path)).sort()) scanStatePins(join(path, name));
      } else if (info?.isFile() && pinManifest.test(basename(path))) {
        recordPins(path, readRegular(root, path).toString("utf8"));
      }
    });
  }
  for (const path of [...stateNames, currentStateName]) scanStatePins(path);

  function isProtected(path: string, text: string): boolean {
    const sidecar = [".sig", ".asc", ".minisig", ".sha256", ".sha512", ".digest", ".integrity", ".sigstore", ".sigstore.json"]
      .some((suffix) => inspect(root, path + suffix)?.isFile());
    return pinnedPaths.has(path) || sidecar || protectedSuffix.test(path) ||
      /\.sigstore\.json$/i.test(path) || sealedContent.test(text);
  }

  function entryKind(path: string, treeKind: ContentKind): ContentKind {
    if (treeKind === "assistant") return ["SKILL.md", `.${oldName}_version`].includes(basename(path)) ? "assistant" : "copy";
    if (treeKind !== "state") return treeKind;
    if (extname(path) === ".json") return "state";
    if (["config.yaml", "config.yml"].includes(basename(path))) return "yaml";
    return "copy";
  }

  function plan(source: string, target: string, kind: ContentKind, directory = false) {
    safely(() => {
      const info = inspect(root, source, true);
      if (!info) return;
      if (source !== target) {
        if (handledTargets.has(target)) collision(location(target));
        try {
          if (inspect(root, target)) collision(location(target));
        } catch (error) {
          if (error instanceof UnsafePath) collision(error.message);
          throw error;
        }
        handledTargets.add(target);
      }
      if (info.isSymbolicLink()) throw new UnsafePath(`Skipped symlink: ${location(source)}`);
      if (directory ? !info.isDirectory() : !info.isFile()) {
        report(`${location(source)}: unexpected file type; review manually`);
        return;
      }
      const inventory = treeEntries(root, source);
      const destinations = new Set<string>();
      const before: Array<{ path: string; mode: number; digest?: string }> = [];
      const entries: Entry[] = [];
      const renamed = new Map([[source, target]]);
      for (const item of inventory) {
        const original = item.directory ? undefined : readRegular(root, item.path);
        const contentKind = directory ? entryKind(item.path, kind) : kind;
        const name = basename(item.path);
        const shell = !item.directory && (shellName.test(name) || shellHeader.test(original!.subarray(0, 512).toString("utf8")));
        const environment = !item.directory && envName.test(name);
        const text = original && (shell || environment || contentKind !== "copy" || pinManifest.test(name))
          ? original.toString("utf8") : "";
        if ((shell && kind !== "hook") || environment) reportReferences(item.path, text, shell);
        const protectedFile = !item.directory && isProtected(item.path, text || original!.subarray(0, 512).toString("utf8"));
        if (protectedFile) report(`${location(item.path)}: signed or digest-pinned artifact; preserve bytes and verify external references`);
        const manualFile = protectedFile || environment || (shell && kind !== "hook");
        if (manualFile && item.path === source) return;

        const destination = renamed.get(item.path) ?? join(renamed.get(dirname(item.path))!,
          manualFile ? name : name.replace(workingName, workingTarget));
        if (destinations.has(destination)) collision(location(destination));
        destinations.add(destination);
        renamed.set(item.path, destination);
        const stateDir = contentKind === "yaml" && item.path !== destination
          ? relative(dirname(destination), currentStateName).split(sep).join("/") || "." : undefined;
        const modified = manualFile || original === undefined || contentKind === "copy" ?
          text : migrateText(text, contentKind, location(item.path), report, stateDir);
        const data = modified === text ? undefined : Buffer.from(modified);
        const originalDigest = original && digest(original);
        before.push({ path: item.path, mode: item.mode, digest: originalDigest });
        entries.push({ source: item.path, target: destination, directory: item.directory, mode: item.mode,
          digest: data ? digest(data) : originalDigest, data });
      }
      const beforeDigest = entryFingerprint(before, source);
      const after = entryFingerprint(entries.map((entry) => ({ ...entry, path: entry.target })), target);
      if (source !== target || beforeDigest !== after) changes.push({ source, target, before: beforeDigest, after, entries });
    });
  }

  if (stateNames.filter((path) => inspect(root, path, true)).length > 1) collision(location(currentStateName));
  for (const source of stateNames) plan(source, currentStateName, "state", true);
  if (configNames.some((path) => /\.ya?ml$/.test(path) && inspect(root, path, true)) &&
      ["engram.yaml", "engram.yml"].some((path) => inspect(root, path, true))) {
    collision(location("engram.yaml / engram.yml"));
  }
  for (const name of configNames) plan(name, name.replace(oldName, newName), name.endsWith("ignore") ? "ignore" : "yaml");
  for (const working of rootNames.filter((name) => workingName.test(name))) {
    plan(working, working.replace(workingName, workingTarget), entryKind(working, "state"));
  }
  function planCurrentState(path: string) {
    safely(() => {
      const info = inspect(root, path);
      if (!info) return;
      const target = join(dirname(path), basename(path).replace(workingName, workingTarget));
      if (path !== target) {
        plan(path, target, entryKind(path, "state"), info.isDirectory());
      } else if (info.isDirectory()) {
        for (const name of readdirSync(location(path)).sort()) planCurrentState(join(path, name));
      } else if (info.isFile()) {
        const kind = entryKind(path, "state");
        if (kind !== "copy") plan(path, path, kind);
      }
    });
  }
  planCurrentState(currentStateName);
  for (const path of ["graph.json", "flows.json", "scene.json", "bundle.json", "detect.json"]) {
    plan(path, path, "state");
  }

  for (const path of assistantFiles) plan(path, path.replace(oldName, newName), "assistant");
  for (const base of assistantSkillDirs) {
    const source = join(base, oldName);
    const target = join(base, newName);
    safely(() => {
      if (inspect(root, source)?.isDirectory()) plan(source, target, "assistant", true);
      plan(join(target, `.${oldName}_version`), join(target, `.${newName}_version`), "copy");
    });
  }
  const aider = join(".aider", oldName);
  plan(aider, join(".aider", newName), "assistant", true);
  for (const path of markdownFiles) plan(path, path, "markdown");
  for (const path of assistantJsonFiles) plan(path, path, "client-json");
  for (const path of assistantTomlFiles) plan(path, path, "client-toml");
  const plannedHooks = new Set<string>();
  function planGit(config: string, defaultHooks: string) {
    plan(config, config, "git-config");
    let hooks = defaultHooks;
    if (inspect(root, config)?.isFile()) {
      const text = readRegular(root, config).toString("utf8");
      const core = /^\s*\[core\][^\S\n]*\n([^\[]*)/im.exec(text)?.[1] ?? "";
      const custom = /^[ \t]*hooksPath[ \t]*=[ \t]*(.+?)\s*$/im.exec(core)?.[1]?.replace(/^"|"$/g, "");
      if (/^\s*\[include(?:If)?(?:\s|\])/im.test(text)) report(`${location(config)}: review included Git configuration manually`);
      if (custom) {
        if (home && !isAbsolute(custom) && !custom.startsWith("~/")) {
          report(`${location(config)}: global Git hooks path is repository-relative; review manually`);
          return;
        }
        const resolved = resolve(root, home && custom.startsWith("~/") ? custom.slice(2) : custom);
        if ((!home && custom.startsWith("~")) || !isInside(root, resolved)) {
          report(`${location(config)}: custom Git hooks path outside the project; review manually`);
          return;
        }
        hooks = relative(root, resolved);
      }
    }
    if (plannedHooks.has(hooks)) return;
    plannedHooks.add(hooks);
    for (const name of hookFiles) plan(join(hooks, name), join(hooks, name), "hook");
    for (const name of extraHookFiles) {
      const path = join(hooks, name);
      safely(() => {
        if (inspect(root, path)?.isFile()) reportReferences(path, readRegular(root, path).toString("utf8"), true);
      });
    }
  }
  if (home) {
    for (const config of [".gitconfig", join(".config", "git", "config")]) {
      safely(() => planGit(config, join(".config", "git", "hooks")));
    }
  } else {
    plan(".gitignore", ".gitignore", "ignore");
    plan(".gitattributes", ".gitattributes", "attributes");
    safely(() => {
      const git = inspect(root, ".git");
      if (git?.isFile()) {
        report(`${location(".git")}: linked Git metadata; migrate common hooks and local merge driver from the owning repository`);
      } else if (git?.isDirectory()) {
        planGit(join(".git", "config"), join(".git", "hooks"));
      }
    });
  }
  return changes;
}

export function migrateLegacyState(options: LegacyStateOptions = {}): LegacyStateResult {
  const root = checkedRoot(options.root ?? ".");
  const home = options.userDirectory === undefined ? undefined : checkedRoot(options.userDirectory);
  const reports = new Set(databaseNotes);
  const report = (message: string) => reports.add(message);
  const envNames = Object.keys(options.env ?? process.env).filter((name) => Boolean(name.match(legacyEnv))).sort();
  if (envNames.length) report(`Process environment: migrate ${envNames.join(", ")} manually`);
  const scopes = [...new Set(home ? [root, home] : [root])].map((directory) => {
    const pending = readPending(directory);
    if (pending) verifyPending(directory, pending);
    const scopeReports = new Set(pending?.journal.reports);
    const plan = pending ? [] : planRoot(directory, directory !== root, (message) => scopeReports.add(message));
    for (const message of scopeReports) report(message);
    return { root: directory, pending, plan, reports: [...scopeReports] };
  });
  const changes = scopes.flatMap((scope) => (scope.pending?.journal.changes ?? scope.plan).map(
    ({ source, target }) => ({ root: scope.root, source, target }),
  ));
  if (home && home !== root && changes.some(({ root: scope, source, target }) => {
    const other = scope === root ? home : root;
    return [source, target].some((path) => isInside(join(scope, path), other));
  })) {
    collision("overlapping project and user directories");
  }
  const backups: string[] = [];
  for (const scope of scopes) {
    if (scope.pending) report(`${scope.root}: resume the verified pending migration`);
  }
  if (options.apply) {
    const prepared = scopes.map((scope) => ({
      root: scope.root,
      pending: scope.pending ?? (scope.plan.length ? prepare(scope.root, scope.plan, scope.reports) : undefined),
    }));
    for (const scope of prepared) if (scope.pending) backups.push(finish(scope.root, scope.pending));
  }
  return { dryRun: !options.apply, changes, backups, reports: [...reports] };
}

export function legacyMigrationToText(result: LegacyStateResult): string {
  return [
    result.dryRun ? "Engram migration plan (use --apply to write)" : "Engram migration",
    ...(result.changes.length ? result.changes.map(({ root, source, target }) =>
      `- ${root}: ${source === target ? `update ${source}` : `${source} -> ${target}`}`) : ["No changes to apply."]),
    ...result.backups.map((backup) => `Backup: ${backup}`),
    ...result.reports.map((report) => `- ${report}`),
  ].join("\n");
}
