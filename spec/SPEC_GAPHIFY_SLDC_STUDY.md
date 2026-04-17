# SPEC_GAPHIFY_SLDC_STUDY

## Purpose

This document studies a concrete product and runtime evolution:

- move workspace state from `.engram/` to `.engram/`
- make that state compatible with branch and worktree lifecycle handling
- prepare the ground for future commit recommendations without turning runtime state into committed source of truth
- identify the required skill, hook, CLI, README, and compatibility changes before implementation

This is a study document, not yet a commitment to cut code.

## Status

- Repo under study: `/home/antoinefa/src/engram`
- Current maintained branch model:
  - `v3-typescript` is the product branch
  - `v3` mirrors upstream Python `v3`
- Current artifact convention:
  - visible output root: `.engram/`
  - auxiliary temp files split between repo root (`.engram_*.json`) and `.engram/`

## Problem Statement

The current state layout has three structural issues.

### 1. State is split and noisy

Today Engram writes durable outputs into `.engram/` while also leaving many runtime intermediates at repo root:

- `.engram_detect.json`
- `.engram_extract.json`
- `.engram_analysis.json`
- `.engram_labels.json`
- `.engram_incremental.json`
- other `.engram_*` files created by skills

That split is awkward:

- user-facing outputs are visible
- runtime scratch state leaks into the project root
- skills need to know both locations
- docs and tests hardcode those paths in many places

### 2. Branch/worktree lifecycle is under-modeled

Current hook logic and skill behavior assume a simpler repo model than real Git workflows:

- `src/hooks.ts` looks for a literal `.git` directory and will mis-handle worktrees, where `.git` is a file
- hooks only cover `post-commit` and `post-checkout`
- there is no explicit branch-begin, branch-end, merge, or rewrite lifecycle state
- runtime state does not record which branch or worktree produced it

### 3. Commit recommendations would be risky on top of the current layout

If Engram eventually recommends commit boundaries or commit grouping, it needs workspace-local state that is:

- branch-aware
- worktree-aware
- clearly ignorable
- clearly not part of the codebase truth

The current `.engram/` plus root scratch model does not give a clean boundary for that.

## Current-State Inventory

The current repo hardcodes `.engram` widely:

- README and multilingual README examples
- `AGENTS.md` and `CLAUDE.md`
- `src/pipeline.ts`
- `src/transcribe.ts`
- `src/security.ts`
- `src/cache.ts`
- `src/detect.ts`
- `src/watch.ts`
- `src/serve.ts`
- `src/benchmark.ts`
- many platform skills under `src/skills/`
- many tests

The current hook implementation also assumes a non-worktree git layout:

- `src/hooks.ts` walks upward until it sees `.git`
- then writes hooks under `join(root, ".git", "hooks")`

That is not robust for linked worktrees, where hook resolution should go through Git itself, not filesystem assumptions.

## Study Goals

- Define a coherent hidden state root for Engram runtime artifacts.
- Preserve the current user value of durable outputs, reports, and queryable graph state.
- Support worktree-local state isolation.
- Support branch lifecycle reconciliation and stale-state detection.
- Keep the path migration realistic for the current TS codebase and skill surface.
- Make future commit recommendations possible without making them auto-commit or silently authoritative.

## Non-Goals

- Introduce a remote service or shared backend.
- Share one mutable graph state across all worktrees of a repo.
- Commit runtime state by default.
- Replace the file-based architecture with SQLite or another database.
- Change the graph semantics or extraction model as part of this path migration alone.

## Recommended Target State

### Initial Implementation Decisions

Before switching defaults, the implementation should introduce a central path contract while keeping `.engram/` as the public default. The first implementation checkpoint deliberately separates path abstraction from path migration.

Decisions for the first checkpoint:

- `.engram/` remains the default state root until the migration lot explicitly changes it.
- `src/paths.ts` is the runtime owner for state-root resolution and canonical artifact paths.
- skill/runtime scratch files are modeled as state-root files even before every skill is migrated.
- current standalone build behavior may keep repo-root `.engram_detect.json` temporarily as a named legacy scratch path.
- `.engram/` is exposed as the next target state root, not enabled by default yet.

This keeps the first code lot behavior-preserving. It creates a seam for the later `.engram/` switch without forcing the skill migration, README migration, and lifecycle metadata changes into the same patch.

Implementation checkpoint after the second lot:

- `.engram/` becomes the default runtime state root for producers.
- legacy `.engram/graph.json` remains a read fallback for implicit graph consumers such as serve, query, and benchmark.
- no explicit migration command is introduced yet; fresh writes create `.engram/`, while old users can still read existing `.engram/` graphs until the skill/docs migration catches up.
- root-level `.engram_detect.json` is no longer the standalone build default; runtime scratch paths move under the state root.
- platform skill prose still needs its separate migration lot, because those files contain a much larger assistant-facing path contract.

Implementation checkpoint after the third lot:

- Git hook installation now resolves repositories through `git rev-parse`, not `.git` directory walking.
- hook paths use `git rev-parse --git-path hooks`, so install/status/uninstall work from linked worktrees.
- lifecycle coverage now includes `post-commit`, `post-checkout`, `post-merge`, and `post-rewrite`.
- hooks mark `.engram/needs_update` first, then attempt a non-blocking code-only rebuild.
- semantic extraction remains outside hooks; branch metadata and recommendation invalidation stay in the next lifecycle lots.

Implementation checkpoint after the fourth lot:

- `.engram/worktree.json` records worktree path, git dir, common git dir, first-seen HEAD, last-seen HEAD, and last analyzed HEAD.
- `.engram/branch.json` records branch name, upstream, merge-base, first-seen HEAD, last-seen HEAD, last analyzed HEAD, and stale reason/timestamp.
- build and code-only rebuild paths lazily refresh lifecycle metadata; hook stale events call an internal `hook-mark-stale` command.
- `engram state status` exposes current lifecycle metadata, and `engram state prune` prints a non-destructive cleanup plan.
- stale branch/worktree state is tracked, but no hook deletes state automatically.

Implementation checkpoint after the fifth lot:

- the TypeScript skill runtime exposes the path contract through `runtime-info.paths` and a `paths` command.
- Codex, Gemini, Claude/Cursor/OpenCode generated instructions now point to `.engram/` artifacts.
- bundled skills no longer instruct agents to create new `.engram/` paths or repo-root `.engram_*.json` scratch files.
- bundled skills include lifecycle guidance for `.engram/needs_update` and `.engram/branch.json` stale state.
- skill integration tests assert `.engram/` paths and lifecycle guidance.

Implementation checkpoint after the sixth lot:

- `README.md`, `README.zh-CN.md`, and `README.ja-JP.md` document `.engram/` as local ignored runtime state.
- the multilingual README set now states that `v3-typescript` is the maintained TypeScript product branch and `v3` is the upstream Python alignment branch.
- the README narrative keeps upstream Engram as the parity target while naming TypeScript-native runtime/platform work and `code-review-graph` review-mode ideas as intentional divergence areas.
- local ignored `AGENTS.md` / `CLAUDE.md` were refreshed in the working copy; generated install instructions already carry the `.engram/needs_update` and stale branch metadata guidance.

Implementation checkpoint after the seventh lot:

- `buildFirstHopSummary` / `firstHopSummaryToText` provide a deterministic compact orientation surface for assistants.
- the public CLI exposes `engram summary --graph .engram/graph.json`, and the MCP server exposes `first_hop_summary`.
- the summary includes graph size, density, average degree, top hubs, key communities, and a next-best graph action.
- assistant skills and generated install instructions prefer this compact first hop before deeper query/path/explain traversal.
- tests cover response shape, deterministic ordering, public API export, MCP exposure, and skill guidance.

Implementation checkpoint after the eighth lot:

- `buildReviewDelta` / `reviewDeltaToText` define a review-mode contract on top of the existing graph instead of creating a separate code-review product.
- the initial surface is deliberately narrow: public CLI `engram review-delta`, skill-runtime `review-delta`, and MCP `review_delta`.
- `review-delta` accepts explicit files or a local git diff and surfaces impacted files, changed/impacted nodes, hubs, bridges, likely test gaps, and high-risk chains.
- no PR-specific workflow is added yet; `review-pr` stays open for a later lot once the local delta contract is stable.
- tests cover pure review analysis, public API export, MCP exposure, and skill guidance.

### State root

Move Engram runtime state under a single hidden workspace directory:

- `.engram/graph.json`
- `.engram/GRAPH_REPORT.md`
- `.engram/graph.html`
- `.engram/cache/`
- `.engram/wiki/`
- `.engram/memory/`
- `.engram/transcripts/`
- `.engram/converted/`
- `.engram/manifest.json`
- `.engram/cost.json`
- `.engram/runtime.json`
- `.engram/tmp/*.json` for build scratch and intermediate extraction files

Recommended principle:

- everything Engram owns at runtime should live under `.engram/`
- repo-root `.engram_*.json` scratch files should disappear
- the state root should be ignorable and self-contained

### Path classes

The state root should distinguish three classes of files:

1. durable runtime artifacts
   - `graph.json`
   - `GRAPH_REPORT.md`
   - `graph.html`
   - `manifest.json`
   - `cost.json`

2. reusable derived caches
   - `cache/`
   - `transcripts/`
   - `converted/`
   - `memory/`

3. ephemeral execution scratch
   - detection snapshots
   - merge intermediates
   - temporary analysis files
   - incremental branch/worktree metadata

The study recommendation is to keep all three under `.engram/`, but with a clear internal sublayout such as:

- `.engram/artifacts/`
- `.engram/cache/`
- `.engram/runtime/`

For the first migration step, a flat `.engram/` with `tmp/` is acceptable if it reduces blast radius.

## Why `.engram/` Is Better Than `.engram/`

### Advantages

- hidden by default, so it stops dominating the project root
- single namespace for all Engram-owned state
- easier to `.gitignore` correctly
- better fit for branch/worktree-local metadata
- easier to explain that this is runtime state, not project source

### Costs

- lower discoverability for humans browsing the repo root
- many docs/tests/skills will need updates
- hidden directories are skipped by some tools unless referenced directly
- existing user muscle memory and examples all point to `.engram/`

### Conclusion

The move is justified, but only if accompanied by:

- explicit CLI path helpers
- updated skills and docs
- a compatibility migration window

## Commit Recommendation Study

### The intended use

The likely future feature is not "Engram commits things for the user". The safer interpretation is:

- Engram analyzes branch-local work
- Engram suggests coherent commit groupings or commit checkpoints
- the user remains the actor who stages and commits

### Why `.engram/` helps

A hidden state directory allows Engram to maintain branch-local recommendation state without polluting the repo root:

- current branch baseline
- merge-base or upstream tracking ref
- last analyzed HEAD
- changed subgraph summary
- suggested commit clusters
- stale-state flags after rebase/merge

### Risks

#### 1. Wrong authority boundary

If commit recommendations look too "official", users may trust stale or partial graph state over the actual git diff.

Mitigation:

- recommendations must always be advisory
- recommendation output must cite the current HEAD, merge-base, and analyzed file set
- stale state must disable or downgrade recommendation confidence

#### 2. Over-committing runtime artifacts

Users may accidentally force-add `.engram/` and commit:

- caches
- transcripts
- downloaded media derivatives
- query memory
- stale graph outputs

Mitigation:

- keep `.engram/` ignored by default
- do not recommend committing `.engram/` state
- introduce an explicit export or snapshot command later if committed artifacts are ever needed

#### 3. Privacy and content leakage

Transcripts, ingested web content, screenshots, and derived summaries may contain sensitive material.

Mitigation:

- runtime state remains local and ignored
- any future commit recommendation logic must reason over git-tracked source changes, not over hidden derived files alone

### Recommendation

Use `.engram/` as ignored advisory state only. Do not treat it as a committed review artifact by default.

If a committed deliverable is needed later, add a separate explicit export surface instead of repurposing `.engram/`.

## Branch And Worktree Lifecycle Study

### Current lifecycle gap

Current Engram does not model:

- first run on a newly created branch
- leaving a branch
- rebasing or rewriting commits
- branch deletion or archival
- multiple worktrees with shared git common dir

### Recommended lifecycle model

Each worktree should own its own `.engram/` state. That keeps state local to the checkout and avoids crosstalk.

Recommended metadata files:

- `.engram/worktree.json`
  - worktree path
  - git dir
  - common git dir
  - branch name
  - created/first-seen timestamp
- `.engram/branch.json`
  - branch name
  - HEAD at first analysis
  - merge-base or tracked upstream ref
  - last analyzed HEAD
  - state freshness markers
- `.engram/recommendation.json`
  - optional future advisory output for commit grouping

### Branch-begin behavior

On first Engram run in a branch/worktree:

- detect worktree identity
- detect branch name and upstream
- record merge-base or baseline ref
- mark graph state as branch-initialized

This does not need a dedicated Git event hook. It can be lazy-initialized on first `engram` invocation if no branch metadata exists.

### Branch-switch behavior

On `post-checkout`:

- detect branch switch
- compare previous/new branch
- mark current `.engram/` state as stale if the branch changed materially
- optionally trigger a code-only rebuild when a graph already exists

### Merge/rewrite behavior

On `post-merge` and `post-rewrite`:

- invalidate recommendation state
- update branch baseline metadata
- optionally queue or trigger a rebuild depending on changed files

### Branch-end behavior

There is no native "branch ended" hook in Git. Practical handling should be:

- when checking out away from a branch, keep the worktree-local `.engram/` directory in place
- mark it as belonging to the prior branch
- let a later cleanup command prune old branch state

Recommended cleanup surface:

- `engram state gc`
- or `engram state prune`

That is safer than trying to infer destructive lifecycle ends automatically.

## Hook Adaptation Study

### Current problems

- `src/hooks.ts` assumes `.git` is a directory
- hook installation path is computed through filesystem joins instead of Git path resolution
- hook coverage is incomplete for lifecycle use cases

### Required hook changes

Use Git commands as the source of truth:

- `git rev-parse --show-toplevel`
- `git rev-parse --absolute-git-dir`
- `git rev-parse --git-common-dir`
- `git rev-parse --git-path hooks`

Recommended hook coverage:

- `post-commit`
- `post-checkout`
- `post-merge`
- `post-rewrite`

Potentially later:

- `pre-commit` only if Engram starts providing explicit advisory checks before commit

### Hook behavior recommendation

- hooks should be lightweight and safe to ignore on failure
- hooks should write freshness markers, not perform heavy semantic work blindly
- hooks should remain worktree-compatible and avoid assuming one shared working directory

## Skill Adaptation Study

### Current problem

Skills hardcode many paths like:

- `.engram/graph.json`
- `.engram/GRAPH_REPORT.md`
- `.engram/.engram_detect.json`
- `.engram/.engram_runtime.json`

This is the largest migration surface.

### Recommended skill strategy

Do not hand-edit every path in prose first. Add a runtime-owned path contract and migrate skills to use it.

Recommended runtime surface:

- a `engram paths` command or equivalent runtime-info payload that emits:
  - state dir
  - graph path
  - report path
  - html path
  - detect path
  - semantic detect path
  - cache path
  - transcripts path

Then skills can bind once:

- `ENGRAM_STATE_DIR`
- `ENGRAM_GRAPH`
- `ENGRAM_REPORT`
- `ENGRAM_RUNTIME_SCRIPT`

and stop hardcoding `.engram/...` everywhere.

### Skill lifecycle adaptation

Skills should also become lifecycle-aware:

- if branch metadata says the graph is stale, they should rebuild or warn before query/path/explain
- if worktree metadata is missing, they should initialize it
- if a rebase/merge invalidated recommendation state, they should surface that explicitly rather than returning stale advice

## Security And Compatibility Risks

### Security path guards

`src/security.ts` currently defaults the allowed graph base to `.engram/`.

Migration impact:

- every path validator and MCP serve default must switch to `.engram/`
- compatibility fallback may be needed for one release window

### Hidden directory discoverability

Some tooling ignores dot-directories by default.

Mitigation:

- skills and hooks must reference explicit paths, not rely on discovery
- CLI should expose commands like `engram status` or `engram paths`
- README examples should show exact paths

### Test and doc blast radius

The migration touches:

- platform integration tests
- skill tests
- README and multilingual docs
- `AGENTS.md` and `CLAUDE.md`
- path assertions in security, serve, benchmark, and install flows

This is a large but mechanical migration if the runtime path contract lands first.

## Recommended Migration Plan

### Phase 1: path abstraction

- add a central state-dir/path resolver in the runtime
- stop duplicating path logic across pipeline, serve, security, watch, hooks, and skills
- keep `.engram/` as a read fallback for one short compatibility window if needed

### Phase 2: `.engram/` switch

- switch defaults to `.engram/`
- move scratch files under `.engram/tmp/`
- update docs, tests, and install surfaces
- allow read-compat from old `.engram/` where practical

### Phase 3: lifecycle metadata

- add worktree and branch metadata files
- make hooks use Git-native path resolution
- add `post-merge` and `post-rewrite`
- teach runtime/skills to invalidate stale recommendation state

### Phase 4: commit recommendation prototype

- advisory-only output
- based on git diff plus graph impact
- never auto-stage or auto-commit
- never rely on hidden state alone when computing recommendations

## README Implications

If `.engram/` becomes the default state root, README evolution should be explicit:

- replace user-facing examples of `.engram/` with `.engram/`
- explain that Engram state is hidden and ignored by default
- add a short note that this helps branch/worktree-local operation and future review/commit assistance
- avoid suggesting that `.engram/` should be committed

The README should also explain the branch model in the same revision:

- `v3-typescript` is the shipped TypeScript product line
- `v3` remains the upstream mirror line

That keeps the path migration and the repo narrative aligned instead of drifting separately.

## Recommendation

Proceed, but only with a deliberate phased migration.

The move from `.engram/` to `.engram/` is justified because it:

- cleans up the workspace contract
- creates a proper home for branch/worktree-local state
- reduces root-level runtime noise
- makes future commit recommendations safer to model

The migration should not be a blind path rename. It should be implemented as:

1. path abstraction first
2. hook/worktree correctness second
3. skill/runtime lifecycle awareness third
4. commit recommendation experiments last

That sequencing keeps the risk bounded and prevents a half-migrated skill surface from becoming the new source of drift.

## Implementation checkpoint after ninth lot

Lot 9 adds an advisory-only commit recommendation prototype. The runtime now groups Git changed files by graph-backed community where possible, falls back to repository path grouping for partial graphs, and reports explicit confidence plus stale-state reasons from .engram lifecycle metadata. The CLI, skill runtime, MCP server, public API, README, and assistant skill docs expose the workflow as recommendation-only: no staging, no commits, and no branch mutation are performed. Tests cover stale state, post-rewrite/rebase signals, and partial graph fallbacks.

## Implementation checkpoint after tenth lot

Lot 10 adds a separate review-analysis surface instead of overloading review-delta. The new layer reports blast radius, bridge nodes, test-gap hints, impacted-community summaries, and multimodal/doc safety. It also adds a deterministic review-eval harness that measures token savings versus naive file reads, impacted-file recall, review summary precision, and multimodal regression safety from JSON cases. Embeddings, SQLite, and editor-extension parity remain explicitly deferred.

## Implementation checkpoint after eleventh lot

Lot 11 adds install mutation previews. Project-scoped assistant installs now print the exact instruction files and hook/MCP/plugin configuration files they will touch before writing. Global skill installs likewise preview the skill file and .engram_version marker. Integration coverage was rerun for maintained install surfaces after the .engram migration.
