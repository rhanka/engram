/**
 * Git hook integration.
 *
 * Git owns the repository topology. Resolve worktree roots and hook paths with
 * `git rev-parse` so linked worktrees and gitfiles do not break installation.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

const POST_COMMIT_MARKER = "# engram-hook-start";
const POST_COMMIT_MARKER_END = "# engram-hook-end";
const POST_CHECKOUT_MARKER = "# engram-checkout-hook-start";
const POST_CHECKOUT_MARKER_END = "# engram-checkout-hook-end";
const POST_MERGE_MARKER = "# engram-post-merge-hook-start";
const POST_MERGE_MARKER_END = "# engram-post-merge-hook-end";
const POST_REWRITE_MARKER = "# engram-post-rewrite-hook-start";
const POST_REWRITE_MARKER_END = "# engram-post-rewrite-hook-end";

interface GitContext {
  worktreeRoot: string;
  gitDir: string;
  commonGitDir: string;
  hooksDir: string;
}

interface HookDefinition {
  name: string;
  marker: string;
  markerEnd: string;
  script: string;
}

const HOOK_HELPERS = `
# Shared engram hook helpers. Hooks are advisory and must not block git.
engram_has_state() {
    [ -f ".engram/graph.json" ] || [ -f ".engram/graph.json" ] || [ -d ".engram" ] || [ -d ".engram" ]
}

engram_mark_stale() {
    mkdir -p ".engram"
    printf "1\\n" > ".engram/needs_update"
}

engram_detect_cmd() {
    if command -v engram >/dev/null 2>&1; then
        ENGRAM_CMD="engram"
        return 0
    fi
    if command -v npx >/dev/null 2>&1; then
        ENGRAM_CMD="npx engram"
        return 0
    fi
    echo "[engram hook] engram not found. Install with: npm install -g engram"
    return 1
}

engram_rebuild_code() {
    engram_detect_cmd || return 0
    $ENGRAM_CMD hook-rebuild >/dev/null 2>&1 || true
}
`;

const POST_COMMIT_SCRIPT = `${POST_COMMIT_MARKER}
# Marks graph state stale and rebuilds code-only graph after each commit.
# Installed by: engram hook install

CHANGED=$(git diff --name-only HEAD~1 HEAD 2>/dev/null || git diff --name-only HEAD 2>/dev/null || true)
if [ -z "$CHANGED" ]; then
    exit 0
fi

${HOOK_HELPERS}
engram_mark_stale
export ENGRAM_CHANGED="$CHANGED"
engram_rebuild_code
${POST_COMMIT_MARKER_END}
`;

const POST_CHECKOUT_SCRIPT = `${POST_CHECKOUT_MARKER}
# Marks graph state stale when switching branches and optionally rebuilds code-only graph.
# Installed by: engram hook install

PREV_HEAD=$1
NEW_HEAD=$2
BRANCH_SWITCH=$3

# Only run on branch switches, not file checkouts.
if [ "$BRANCH_SWITCH" != "1" ]; then
    exit 0
fi

${HOOK_HELPERS}
engram_has_state || exit 0
engram_mark_stale
if [ -n "$PREV_HEAD" ] && [ -n "$NEW_HEAD" ]; then
    ENGRAM_CHANGED=$(git diff --name-only "$PREV_HEAD" "$NEW_HEAD" 2>/dev/null || true)
    export ENGRAM_CHANGED
fi
engram_rebuild_code
${POST_CHECKOUT_MARKER_END}
`;

const POST_MERGE_SCRIPT = `${POST_MERGE_MARKER}
# Marks graph state stale after merges and optionally rebuilds code-only graph.
# Installed by: engram hook install

${HOOK_HELPERS}
engram_has_state || exit 0
engram_mark_stale
ENGRAM_CHANGED=$(git diff --name-only ORIG_HEAD HEAD 2>/dev/null || true)
export ENGRAM_CHANGED
engram_rebuild_code
${POST_MERGE_MARKER_END}
`;

const POST_REWRITE_SCRIPT = `${POST_REWRITE_MARKER}
# Marks graph state stale after history rewrites and optionally rebuilds code-only graph.
# Installed by: engram hook install

${HOOK_HELPERS}
engram_has_state || exit 0
engram_mark_stale
unset ENGRAM_CHANGED
engram_rebuild_code
${POST_REWRITE_MARKER_END}
`;

const HOOKS: HookDefinition[] = [
  {
    name: "post-commit",
    marker: POST_COMMIT_MARKER,
    markerEnd: POST_COMMIT_MARKER_END,
    script: POST_COMMIT_SCRIPT,
  },
  {
    name: "post-checkout",
    marker: POST_CHECKOUT_MARKER,
    markerEnd: POST_CHECKOUT_MARKER_END,
    script: POST_CHECKOUT_SCRIPT,
  },
  {
    name: "post-merge",
    marker: POST_MERGE_MARKER,
    markerEnd: POST_MERGE_MARKER_END,
    script: POST_MERGE_SCRIPT,
  },
  {
    name: "post-rewrite",
    marker: POST_REWRITE_MARKER,
    markerEnd: POST_REWRITE_MARKER_END,
    script: POST_REWRITE_SCRIPT,
  },
];

function gitRevParse(cwd: string, args: string[]): string {
  return execGit(cwd, ["rev-parse", ...args]);
}

function execGit(cwd: string, args: string[]): string {
  try {
    return execFileSync("git", ["-C", cwd, ...args], {
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  } catch (err) {
    // Some sandboxes report EPERM even when the child process exited with 0.
    // Treat that as success if Node still captured stdout from git.
    const maybe = err as { status?: number; stdout?: string | Buffer };
    if (maybe.status === 0 && maybe.stdout !== undefined) {
      return String(maybe.stdout).trim();
    }
    throw err;
  }
}

function resolveFromGitCwd(cwd: string, value: string): string {
  return isAbsolute(value) ? resolve(value) : resolve(cwd, value);
}

function resolveGitContext(path: string): GitContext | null {
  const cwd = resolve(path);
  try {
    const worktreeRoot = resolve(gitRevParse(cwd, ["--show-toplevel"]));
    const gitDir = resolve(gitRevParse(cwd, ["--absolute-git-dir"]));
    const commonGitDir = resolveFromGitCwd(cwd, gitRevParse(cwd, ["--git-common-dir"]));
    const hooksDir = resolveFromGitCwd(cwd, gitRevParse(cwd, ["--git-path", "hooks"]));
    return { worktreeRoot, gitDir, commonGitDir, hooksDir };
  } catch {
    return null;
  }
}

function installHook(hooksDir: string, definition: HookDefinition): string {
  const hookPath = join(hooksDir, definition.name);
  const script = definition.script.trimEnd() + "\n";

  if (existsSync(hookPath)) {
    const content = readFileSync(hookPath, "utf-8");
    if (content.includes(definition.marker)) {
      const regex = hookBlockRegex(definition.marker, definition.markerEnd);
      const updated = content.replace(regex, script);
      if (updated === content) return `already installed at ${hookPath}`;
      writeFileSync(hookPath, updated.trimEnd() + "\n", "utf-8");
      chmodSync(hookPath, 0o755);
      return `updated at ${hookPath}`;
    }
    writeFileSync(hookPath, content.trimEnd() + "\n\n" + script, "utf-8");
    chmodSync(hookPath, 0o755);
    return `appended to existing ${definition.name} hook at ${hookPath}`;
  }

  writeFileSync(hookPath, "#!/bin/sh\n" + script, "utf-8");
  chmodSync(hookPath, 0o755);
  return `installed at ${hookPath}`;
}

function uninstallHook(hooksDir: string, definition: HookDefinition): string {
  const hookPath = join(hooksDir, definition.name);
  if (!existsSync(hookPath)) return `no ${definition.name} hook found - nothing to remove.`;

  const content = readFileSync(hookPath, "utf-8");
  if (!content.includes(definition.marker)) {
    return `engram hook not found in ${definition.name} - nothing to remove.`;
  }

  const newContent = content.replace(hookBlockRegex(definition.marker, definition.markerEnd), "").trim();

  if (!newContent || ["#!/bin/bash", "#!/bin/sh"].includes(newContent)) {
    unlinkSync(hookPath);
    return `removed ${definition.name} hook at ${hookPath}`;
  }
  writeFileSync(hookPath, newContent + "\n", "utf-8");
  chmodSync(hookPath, 0o755);
  return `engram removed from ${definition.name} at ${hookPath} (other hook content preserved)`;
}

function hookBlockRegex(marker: string, markerEnd: string): RegExp {
  return new RegExp(escapeRegExp(marker) + "[\\s\\S]*?" + escapeRegExp(markerEnd) + "\\n?", "m");
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function install(path: string = "."): string {
  const context = resolveGitContext(path);
  if (context === null) {
    throw new Error(`No git repository found at or above ${resolve(path)}`);
  }

  mkdirSync(context.hooksDir, { recursive: true });
  return HOOKS.map((definition) => (
    `${definition.name}: ${installHook(context.hooksDir, definition)}`
  )).join("\n");
}

export function uninstall(path: string = "."): string {
  const context = resolveGitContext(path);
  if (context === null) {
    throw new Error(`No git repository found at or above ${resolve(path)}`);
  }

  return HOOKS.map((definition) => (
    `${definition.name}: ${uninstallHook(context.hooksDir, definition)}`
  )).join("\n");
}

export function status(path: string = "."): string {
  const context = resolveGitContext(path);
  if (context === null) return "Not in a git repository.";

  return HOOKS.map((definition) => {
    const hookPath = join(context.hooksDir, definition.name);
    if (!existsSync(hookPath)) return `${definition.name}: not installed`;
    const content = readFileSync(hookPath, "utf-8");
    const hookStatus = content.includes(definition.marker)
      ? "installed"
      : "not installed (hook exists but engram not found)";
    return `${definition.name}: ${hookStatus}`;
  }).join("\n");
}
