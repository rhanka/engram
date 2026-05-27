# engram

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja-JP.md)

[![TypeScript CI](https://github.com/rhanka/engram/actions/workflows/typescript-ci.yml/badge.svg?branch=main)](https://github.com/rhanka/engram/actions/workflows/typescript-ci.yml)

**An AI coding assistant skill.** Type `/engram` in Claude Code, Gemini CLI, Kimi Code, VS Code Copilot Chat, GitHub Copilot CLI, Aider, OpenCode, OpenClaw, Factory Droid, Trae, Kiro, or Google Antigravity, or `$engram` in Codex - it reads your files, builds a knowledge graph, and gives you back structure you didn't know was there. Understand a codebase faster. Find the "why" behind architectural decisions.

This repository is the maintained TypeScript port of the original Engram project. Thanks to the original work by [Safi Shamsi](https://github.com/safishamsi/graphify) for the product direction, workflow, and initial implementation.

Multimodal, with the TypeScript package line targeting `engram@0.7.10` and closed through the upstream Python Engram `v0.7.10` release train. Code, Markdown, MDX, HTML, PDFs, Office docs, screenshots, diagrams, and other images flow through the current TS runtime. PDFs go through a local preflight: text-layer PDFs are converted with `pdf-parse` and a `pdftotext` fallback when available, while scanned/low-text PDFs can be converted to Markdown + images through `mistral-ocr`. Local audio/video detection uses `yt-dlp` + `ffmpeg` + `faster-whisper-ts`, and generated transcripts/PDF sidecars feed the same assistant-driven semantic pass as docs and papers. 20 languages are supported via tree-sitter AST (Python, JS, TS, Go, Rust, Java, C, C++, Ruby, C#, Kotlin, Scala, PHP, Swift, Lua, Zig, PowerShell, Elixir, Objective-C, Julia), with upstream-aligned fallback support for Vue, Svelte, Blade, Dart, Verilog/SystemVerilog, MJS, and EJS.

## Branch Model

- `main` is the maintained TypeScript product branch and the default branch for this repository.
- `v3` is kept as an upstream mirror / alignment branch for the original Python Engram lineage.
- The `v7` parity line is closed in the TypeScript product through `engram@0.7.10`; future upstream drift beyond the audited `upstream/v7` lock should start a new explicit pass in `UPSTREAM_GAP.md`.
- npm publication is guarded by GitHub Actions trusted publishing. Release tags are only valid when the tagged commit is already contained in the default branch and the tag version matches `package.json`.

## Lineage And Alignment

| Source | What this repo keeps or adapts | Alignment contract |
|---|---|---|
| Original Engram by [Safi Shamsi](https://github.com/safishamsi/graphify) | Core product idea: folder -> knowledge graph, assistant skill workflow, graph/report/html outputs, provenance labels, community detection, and multimodal corpus workflow. | `v3` mirrors upstream Python Engram history; `UPSTREAM_GAP.md` tracks closed Python parity lines through the audited `0.7.10` release train. |
| This TypeScript port | npm package, TypeScript runtime at repo root, `.engram/` state, multi-assistant installers, MCP surfaces, git/worktree lifecycle, and local audio/video transcription through the TS toolchain. | `main` is the maintained default branch; TS-specific behavior is documented as deliberate divergence, not upstream parity. |
| `code-review-graph` reference | Review-oriented graph projections: first-hop summary, review delta, review analysis, review evaluation, install previews, and advisory commit grouping vocabulary. | Adopted as additive review surfaces over Engram's graph; Engram does not become review-only, does not adopt SQLite/embeddings as default, and keeps multimodal support. |

> Andrej Karpathy keeps a `/raw` folder where he drops papers, tweets, screenshots, and notes. engram is the answer to that problem - 71.5x fewer tokens per query vs reading the raw files, persistent across sessions, honest about what it found vs guessed.

```bash
$engram .                        # Codex
/engram .                        # Claude Code / Gemini CLI / Kimi Code / Copilot / Aider / OpenCode / OpenClaw / Droid / Trae / Kiro / Antigravity
engram clone https://github.com/<owner>/<repo>
engram merge-graphs repo-a/.engram/graph.json repo-b/.engram/graph.json --out .engram/cross-repo-graph.json
```

In Codex, `$engram` is a skill trigger, not a Bash subcommand like `engram .`. A successful TypeScript-backed Codex run should leave `.engram/.engram_runtime.json` with `runtime: "typescript"`.

```
.engram/
├── graph.html       interactive graph - click nodes, search, filter by community
├── GRAPH_REPORT.md  god nodes, surprising connections, suggested questions
├── graph.json       persistent graph - query weeks later without re-reading
├── wiki/            optional LLM-readable wiki pages
├── flows.json       optional execution-flow artifact
├── branch.json      local branch lifecycle state - ignored
├── worktree.json    local worktree lifecycle state - ignored
└── cache/           local SHA256 cache - ignored
```

`.engram/` is split between commit-safe graph artifacts and local lifecycle state. `graph.json`, `GRAPH_REPORT.md`, `graph.html`, `flows.json`, and `wiki/` are written with repo-relative paths so they can be committed when a project wants graph context to follow branches and worktrees. Before proposing or committing those artifacts, run:

```bash
engram portable-check .engram
```

Never commit `.engram/branch.json`, `.engram/worktree.json`, `.engram/needs_update`, `.engram/cache/`, transcripts, converted PDF/OCR sidecars, or profile runtime scratch. Those files are local to the current worktree and may contain absolute paths by design.

If a repo already tracks any of those local lifecycle files, add them to `.gitignore` and untrack them without deleting the working copy:

```bash
git rm --cached .engram/branch.json .engram/worktree.json .engram/needs_update
git rm -r --cached .engram/cache
```

In assistant workflows, ask before mutating Git state. The fix is to stop tracking local lifecycle files, not to delete `.engram/`.

If an older repo still has `.engram/`, run `engram migrate-state --dry-run` first. The migration copies local state into `.engram/` without deleting the legacy folder; when `.engram` is tracked, the command prints the `git mv -f .engram .engram` + commit message to review before you mutate Git history.

`engram recommend-commits` is advisory-only: it suggests groups and messages from Git changes plus graph impact, but it never stages files, creates commits, or mutates branches.

`engram review-analysis` adds review-specific views for blast radius, bridge nodes, test-gap hints, impacted communities, and multimodal/doc regression safety. `engram review-eval` measures token savings versus naive file reads, impacted-file recall, review summary precision, and multimodal regression safety from JSON cases.

Review benchmarks are deterministic local fixtures, not a universal quality guarantee. Review impact rules intentionally favor recall over precision, and false positives are reported instead of hidden. Flow quality depends on parser and call-direction metadata; it is weaker when language support is fallback-only or when directed calls cannot be recovered. Token metrics are estimates unless backed by actual model calls.

Add a `.engramignore` file to exclude folders you don't want in the graph:

```
# .engramignore
vendor/
node_modules/
dist/
*.generated.py
```

Same syntax as `.gitignore`. Patterns are discovered from the folder you run engram on and its ancestors up to the git root, then matched against paths relative to the folder being scanned.

## Choosing input scope

Engram now distinguishes safe code/review scans from full knowledge-base crawls.

- Scope-aware commands default to `--scope auto`.
- In a Git repo with `HEAD`, `auto` resolves to committed files plus `.engram/memory/*`.
- `--scope tracked` also includes newly staged files that are not committed yet.
- `--all` is an alias for `--scope all` and restores the recursive folder walk. Use it for papers, notes, screenshots, media corpora, or non-Git folders.
- `engram scope inspect . --scope auto` shows the resolved inventory before you rebuild anything.
- Configured projects can pin the default inventory with `engram.yaml`:

```yaml
inputs:
  scope: all
```

The scope inventory currently applies to `detect`, `detect-incremental`, `update`, `watch`, `hook-rebuild`, and configured profile dataprep. Detection metadata is written to `.engram/scope.json` and summarized in `GRAPH_REPORT.md`.

## How it works

engram combines a deterministic structural pass with a model-backed semantic pass, with local preprocessing in between when needed. Code goes through a no-LLM AST pass that extracts classes, functions, imports, call graphs, docstrings, and rationale comments. Docs, papers, Office files, and images are normalized into text or multimodal inputs, then platform-backed subagents extract concepts, relationships, and design rationale. PDFs first pass a local preflight: if a usable text layer exists, `pdf-parse` or the local `pdftotext` CLI creates a Markdown sidecar; if the text layer is missing or too sparse, `mistral-ocr` can be called in `auto` or `always` mode to produce Markdown plus extracted images. PDF-extracted images are still semantic inputs when they carry meaning: the assistant vision model can decode them directly, or a configured delegated OCR/vision model can be used while preserving PDF provenance. Audio/video files are also detected locally, normalized through `ffmpeg`, transcribed through the TypeScript runtime with `faster-whisper-ts`, and fed into the same semantic extraction path as any other document. The results are merged into a Graphology graph, clustered with Louvain community detection, and exported as interactive HTML, queryable JSON, and a plain-language audit report.

**Clustering is graph-topology-based — no embeddings.** Louvain finds communities by edge density. The semantic similarity edges that the model extracts (`semantically_similar_to`, marked INFERRED) are already in the graph, so they influence community detection directly. The graph structure is the similarity signal — no separate embedding step or vector database needed.

Every relationship is tagged `EXTRACTED` (found directly in source), `INFERRED` (reasonable inference, with a confidence score), or `AMBIGUOUS` (flagged for review). You always know what was found vs guessed.

## Install

**Requires:** Node.js 20+ and one of: [Claude Code](https://claude.ai/code), [Codex](https://openai.com/codex), [Gemini CLI](https://github.com/google-gemini/gemini-cli), Kimi Code, VS Code Copilot Chat, [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli), [Aider](https://aider.chat), [OpenCode](https://opencode.ai), [OpenClaw](https://openclaw.ai), [Factory Droid](https://factory.ai), [Trae](https://trae.com), [Cursor](https://cursor.com), Hermes, Kiro, or Google Antigravity.

```bash
npm install -g @sentropic/engram
engram install
```

> The npm package is `@sentropic/engram` (formerly published as `engram`, now a deprecated forwarding shim). The CLI and skill command are still `engram`.

Install commands print a mutation preview before writing files, including the exact assistant instruction files and hook/MCP/plugin config they will touch.

### Platform support

| Platform | Install command |
|----------|----------------|
| Claude Code (Linux/Mac) | `engram install` |
| Claude Code (Windows) | `engram install` (auto-detected) or `engram install --platform windows` |
| Codex | `engram install --platform codex` |
| Gemini CLI | `engram install --platform gemini` |
| GitHub Copilot CLI | `engram install --platform copilot` |
| VS Code Copilot Chat | `engram install --platform vscode` |
| Aider | `engram install --platform aider` |
| OpenCode | `engram install --platform opencode` |
| OpenClaw | `engram install --platform claw` |
| Factory Droid | `engram install --platform droid` |
| Trae | `engram install --platform trae` |
| Trae CN | `engram install --platform trae-cn` |
| Cursor | `engram install --platform cursor` |
| Hermes | `engram install --platform hermes` |
| Kimi Code | `engram install --platform kimi` |
| Kiro | `engram install --platform kiro` |
| Google Antigravity | `engram install --platform antigravity` |

Codex users also need `multi_agent = true` under `[features]` in `~/.codex/config.toml` for parallel extraction. Gemini CLI exposes `/engram` through a custom command installed into `~/.gemini/commands/engram.toml`, and the project install writes `.gemini/settings.json` so Gemini can use `engram serve` as an MCP server. Kimi Code installs a global `~/.kimi/skills/engram/SKILL.md` and can register the same MCP server manually with `kimi mcp add --transport stdio engram -- engram serve .engram/graph.json`. GitHub Copilot CLI installs a global `~/.copilot/skills/engram/SKILL.md`; VS Code Copilot Chat installs the same global skill plus project `.github/copilot-instructions.md`. Aider uses a global `~/.aider/engram/SKILL.md`, but semantic extraction stays sequential there because multi-agent dispatch is still early on that platform. OpenCode installs a project-local `tool.execute.before` plugin in `.opencode/plugins/engram.js` and registers it in `.opencode/opencode.json`, so OpenCode gets the same graph reminder before bash tool calls. Factory Droid uses the `Task` tool for parallel subagent dispatch. OpenClaw and Hermes use sequential extraction. Kiro writes a project `.kiro/skills/engram/SKILL.md` plus always-on `.kiro/steering/engram.md`. Google Antigravity writes `.agent/rules/engram.md`, `.agent/workflows/engram.md`, and a global `~/.agent/skills/engram/SKILL.md`. Trae uses the Agent tool for parallel subagent dispatch and does **not** support PreToolUse hooks - AGENTS.md is the always-on mechanism.

Then open your AI coding assistant and invoke the skill:

```bash
$engram .                        # Codex
/engram .                        # Claude Code / Gemini CLI / Kimi Code / Copilot / Aider / OpenCode / OpenClaw / Droid / Trae / Kiro / Antigravity
```

### Make your assistant always use the graph (recommended)

After building a graph, run this once in your project:

| Platform | Command |
|----------|---------|
| Claude Code | `engram claude install` |
| Codex | `engram codex install` |
| Gemini CLI | `engram gemini install` |
| GitHub Copilot CLI | `engram copilot install` |
| VS Code Copilot Chat | `engram vscode install` |
| Aider | `engram aider install` |
| OpenCode | `engram opencode install` |
| OpenClaw | `engram claw install` |
| Factory Droid | `engram droid install` |
| Trae | `engram trae install` |
| Trae CN | `engram trae-cn install` |
| Cursor | `engram cursor install` |
| Hermes | `engram hermes install` |
| Kiro | `engram kiro install` |
| Google Antigravity | `engram antigravity install` |

**Claude Code** does two things: writes a `CLAUDE.md` section telling Claude to prefer scoped graph commands such as `engram query`, `engram path`, and `engram explain`, and installs a **PreToolUse hook** (`settings.json`) that fires before every Bash tool call. If a knowledge graph exists, Claude sees a compact reminder to query `.engram/graph.json` first and use `GRAPH_REPORT.md` only for broad architecture context.

**Codex** writes to `AGENTS.md`, teaches Codex to use the installed `engram` skill for graph build/update/query tasks, and also installs a **PreToolUse hook** in `.codex/hooks.json` that fires before every Bash tool call.

**Gemini CLI** writes `GEMINI.md` in your project root and registers a project-scoped `engram` MCP server in `.gemini/settings.json`. Gemini CLI does not have a Claude/Codex-style PreToolUse hook, so `GEMINI.md` is the always-on mechanism and `/engram` is the explicit custom command.

**GitHub Copilot CLI** installs the global `engram` skill in `~/.copilot/skills/engram/SKILL.md`. There is no separate project-scoped hook in this port, so `/engram` is the explicit entrypoint.

**VS Code Copilot Chat** installs the global `engram` skill and writes `.github/copilot-instructions.md`, so Copilot Chat sees the graph rules automatically in the repository and `/engram` remains the explicit entrypoint.

**Aider** writes `AGENTS.md` in your project root and relies on the installed global skill in `~/.aider/engram/SKILL.md`. Semantic extraction is sequential there, so expect it to be slower than Codex/OpenCode on large doc-heavy corpora.

**OpenCode** writes to `AGENTS.md` and installs a project-local `tool.execute.before` plugin in `.opencode/plugins/engram.js`, registered via `.opencode/opencode.json`, so bash tool calls get the same graph reminder before raw-file traversal.

**Cursor** writes `.cursor/rules/engram.mdc` with `alwaysApply: true`, so Cursor always sees the graph context before it starts crawling raw files.

**Kiro** writes `.kiro/skills/engram/SKILL.md`, a `.engram_version` marker, and `.kiro/steering/engram.md` with `inclusion: always`, so graph context is present before conversations.

**Google Antigravity** writes `.agent/rules/engram.md`, `.agent/workflows/engram.md`, and a global `~/.agent/skills/engram/SKILL.md`; the rules/workflow files are the always-on mechanism.

**Hermes** installs a global `~/.hermes/skills/engram/SKILL.md` and uses the same explicit `/engram` skill contract.

**Kimi Code** installs a global `~/.kimi/skills/engram/SKILL.md` and uses the same explicit `/engram` skill contract. Register the graph MCP server with `kimi mcp add --transport stdio engram -- engram serve .engram/graph.json` when you want tool-call access to the live graph.

**OpenClaw, Factory Droid, Trae** write the same rules to `AGENTS.md` in your project root. These platforms don't support PreToolUse hooks, so AGENTS.md is the always-on mechanism.

Uninstall with the matching uninstall command (e.g. `engram claude uninstall`), or run `engram uninstall` to remove all detected assistant integrations in one pass. Add `--purge` only when you also want to delete local `.engram/` and legacy `.engram/` state.

**Always-on vs explicit trigger — what's the difference?**

The always-on hook surfaces the graph location and points your assistant at scoped commands such as `engram query`, `engram path`, and `engram explain`. Those commands return a focused subgraph, while `GRAPH_REPORT.md` remains available for broad architecture orientation when a compact query is not enough.

The explicit skill commands (`$engram ...` in Codex, `/engram ...` in Claude-style clients) go deeper: they traverse the raw `graph.json` hop by hop, trace exact paths between nodes, and surface edge-level detail (relation type, confidence score, source location). Use them when you want a specific question answered from the graph rather than a general orientation.

Think of it this way: the always-on hook points your assistant at the map. The explicit engram skill commands let it navigate the map precisely.

## Using `graph.json` with an LLM

`graph.json` is not meant to be pasted into a prompt all at once. The useful
workflow is:

1. Start with `engram query`, `engram path`, or `engram explain` for the specific question.
2. Use `.engram/GRAPH_REPORT.md` only when you need a broad architecture overview or the scoped commands do not surface enough context.
3. Give that focused output to your assistant instead of dumping the full raw
   corpus.

For example, after running engram on a project:

```bash
engram query "show the auth flow" --graph .engram/graph.json
engram query "what connects DigestAuth to Response?" --graph .engram/graph.json
```

The output includes node labels, edge types, confidence tags, source files, and
source locations. That makes it a good intermediate context block for an LLM:

```text
Use this graph query output to answer the question. Prefer the graph structure
over guessing, and cite the source files when possible.
```

If your assistant supports tool calling or MCP, use the graph directly instead
of pasting text. engram can expose `graph.json` as an MCP server:

```bash
engram serve .engram/graph.json
```

In Codex, register that server with:

```bash
codex mcp add engram -- engram serve /absolute/path/to/.engram/graph.json
```

That gives the assistant structured graph access for repeated queries such as
`query_graph`, `get_node`, `get_neighbors`, and `shortest_path`, plus read-only
resources at `engram://report`, `engram://stats`, `engram://god-nodes`,
`engram://surprises`, `engram://audit`, and `engram://questions`.

<details>
<summary>Manual install (curl)</summary>

```bash
mkdir -p ~/.claude/skills/engram
curl -fsSL https://raw.githubusercontent.com/rhanka/engram/main/src/skills/skill.md \
  > ~/.claude/skills/engram/SKILL.md
```

If `CLAUDE_CONFIG_DIR` is set in your environment, substitute that directory for `~/.claude` when placing the global Claude skill.

Add to `~/.claude/CLAUDE.md`:

```
- **engram** (`~/.claude/skills/engram/SKILL.md`) - any input to knowledge graph. Trigger: `/engram`
When the user types `/engram`, invoke the Skill tool with `skill: "engram"` before doing anything else.
```

</details>

## Usage

In Codex, replace the leading `/` in the examples below with `$`. Gemini CLI, GitHub Copilot CLI, and Aider use the `/engram` form directly.

```
/engram                          # run on current directory
/engram ./raw                    # run on a specific folder
/engram https://github.com/<owner>/<repo>   # clone a repo locally, then graph it
/engram ./raw --directed         # build directed graph (preserves source->target)
/engram ./raw --mode deep        # more aggressive INFERRED edge extraction
/engram ./raw --pdf-ocr auto     # preflight PDFs; OCR scanned/low-text PDFs with mistral-ocr when needed
/engram ./raw --update           # re-extract only changed files, merge into existing graph
/engram ./raw --cluster-only     # rerun clustering on existing graph, no re-extraction
/engram ./raw --no-viz           # skip HTML, just produce report + JSON
/engram ./raw --obsidian                          # also generate Obsidian vault (opt-in)
/engram ./raw --obsidian --obsidian-dir ~/vaults/myproject  # write vault to a specific directory

/engram add https://arxiv.org/abs/1706.03762        # fetch a paper, save, update graph
/engram add https://www.youtube.com/watch?v=...     # download video audio, then transcribe it on the next build/update
/engram add https://x.com/karpathy/status/...       # fetch a tweet
/engram add https://... --author "Name"             # tag the original author
/engram add https://... --contributor "Name"        # tag who added it to the corpus

/engram query "what connects attention to the optimizer?"
/engram query "what connects attention to the optimizer?" --dfs   # trace a specific path
/engram query "what connects attention to the optimizer?" --budget 1500  # cap at N tokens
/engram summary --graph .engram/graph.json        # compact first-hop orientation before deep traversal
/engram review-delta --files src/auth.ts --graph .engram/graph.json  # review impact for changed files
/engram review-analysis --files src/auth.ts --graph .engram/graph.json  # blast radius + review views
/engram recommend-commits --files src/auth.ts,src/session.ts --graph .engram/graph.json  # advisory commit grouping
/engram path "DigestAuth" "Response"
/engram explain "SwinTransformer"

/engram ./raw --watch            # auto-sync graph as files change (code: instant, docs: notifies you)
/engram ./raw --wiki             # build agent-crawlable wiki (index.md + article per community)
engram wiki describe --graph .engram/graph.json --mode assistant --targets all  # opt-in description sidecars
engram export wiki --graph .engram/graph.json --descriptions .engram/wiki/descriptions.json
engram export obsidian --graph .engram/graph.json --descriptions .engram/wiki/descriptions.json
/engram ./raw --svg              # export graph.svg
/engram ./raw --graphml          # export graph.graphml (Gephi, yEd)
/engram ./raw --neo4j            # generate cypher.txt for Neo4j
/engram ./raw --neo4j-push bolt://localhost:7687    # push directly to a running Neo4j instance
/engram ./raw --mcp              # start MCP stdio server

# git hooks - platform-agnostic, mark stale and rebuild code graph on git lifecycle events
engram clone https://github.com/<owner>/<repo>
engram clone https://github.com/<owner>/<repo> --branch main
engram merge-graphs repo-a/.engram/graph.json repo-b/.engram/graph.json --out .engram/cross-repo-graph.json
engram hook install
engram hook uninstall
engram hook status
engram check-update .          # report pending .engram semantic/lifecycle refresh signals
engram state status            # inspect .engram/worktree.json + branch.json
engram state prune             # print a non-destructive stale-state cleanup plan
engram migrate-state --dry-run # plan .engram -> .engram migration and git mv advice
engram recommend-commits          # advisory-only commit grouping from current Git changes

# always-on assistant instructions - platform-specific
engram claude install            # CLAUDE.md + PreToolUse hook (Claude Code)
engram claude uninstall
engram codex install             # AGENTS.md (Codex)
engram gemini install            # GEMINI.md + .gemini/settings.json (Gemini CLI)
engram gemini uninstall
engram copilot install           # ~/.copilot/skills/engram/SKILL.md (GitHub Copilot CLI)
engram copilot uninstall
engram vscode install            # ~/.copilot/skills/engram/SKILL.md + .github/copilot-instructions.md (VS Code Copilot Chat)
engram vscode uninstall
engram aider install             # AGENTS.md (Aider)
engram aider uninstall
engram cursor install            # .cursor/rules/engram.mdc (Cursor)
engram cursor uninstall
engram opencode install          # AGENTS.md + .opencode/opencode.json plugin (OpenCode)
engram opencode uninstall
engram claw install              # AGENTS.md (OpenClaw)
engram claw uninstall
engram droid install             # AGENTS.md (Factory Droid)
engram droid uninstall
engram trae install              # AGENTS.md (Trae)
engram trae uninstall
engram trae-cn install           # AGENTS.md (Trae CN)
engram trae-cn uninstall
engram hermes install            # ~/.hermes/skills/engram/SKILL.md (Hermes)
engram hermes uninstall
engram kiro install              # .kiro/skills/engram/SKILL.md + .kiro/steering/engram.md (Kiro)
engram kiro uninstall
engram antigravity install       # .agent/rules + .agent/workflows + ~/.agent/skills (Google Antigravity)
engram antigravity uninstall
engram uninstall                 # remove all detected assistant integrations
engram uninstall --purge         # also delete .engram/ and .engram/

# query the graph directly from the terminal (no AI assistant needed)
engram query "what connects attention to the optimizer?"
engram query "show the auth flow" --dfs
engram query "what is CfgNode?" --budget 500
engram summary --graph .engram/graph.json
engram review-delta --files src/auth.ts,src/session.ts --graph .engram/graph.json
engram review-analysis --files src/auth.ts --graph .engram/graph.json
engram review-eval --cases .engram/review-cases.json --graph .engram/graph.json
engram recommend-commits --files src/auth.ts,src/session.ts --graph .engram/graph.json
engram query "..." --graph path/to/graph.json

# configured ontology dataprep profiles - explicit opt-in through config/profile
engram profile validate --config engram.yaml \
  --out .engram/profile/project-config.normalized.json \
  --profile-out .engram/profile/ontology-profile.normalized.json
engram profile dataprep . --config engram.yaml
engram profile validate-extraction \
  --profile-state .engram/profile/profile-state.json \
  --input extraction.json
engram profile report \
  --profile-state .engram/profile/profile-state.json \
  --graph .engram/graph.json \
  --out .engram/profile/profile-report.md
engram profile ontology-output \
  --profile-state .engram/profile/profile-state.json \
  --input extraction.json \
  --out-dir .engram/ontology

# ontology lifecycle patches - validate first, dry-run before write
engram ontology patch validate \
  --profile-state .engram/profile/profile-state.json \
  --patch patch.json
engram ontology patch apply \
  --profile-state .engram/profile/profile-state.json \
  --patch patch.json \
  --dry-run
engram ontology patch apply \
  --profile-state .engram/profile/profile-state.json \
  --patch patch.json \
  --write
engram ontology serve --config engram.yaml --write
```

Works with any mix of file types:

| Type | Extensions | Extraction |
|------|-----------|------------|
| Code | `.py .ts .js .jsx .tsx .mjs .vue .svelte .ejs .go .rs .java .c .cpp .rb .cs .kt .scala .php .blade.php .swift .lua .zig .ps1 .ex .exs .m .mm .jl .dart .v .sv` | AST via tree-sitter when available, plus fallback extraction for upstream Python surface languages, call-graph, and docstring/comment rationale |
| Docs | `.md .mdx .txt .rst .html` | Concepts + relationships + design rationale via the platform model |
| Office | `.docx .xlsx` | Converted to markdown then extracted via the platform model |
| Papers | `.pdf` | Local PDF preflight; text-layer PDFs become Markdown via `pdf-parse`/`pdftotext`; scanned/low-text PDFs can use `mistral-ocr` for Markdown + images before semantic extraction |
| Images | `.png .jpg .webp .gif` | Multimodal vision - screenshots, diagrams, any language |
| Audio / Video | `.mp4 .mov .webm .mkv .avi .m4v .mp3 .wav .m4a .ogg` | Detected locally; downloaded with `yt-dlp` when needed, normalized with `ffmpeg`, transcribed via `faster-whisper-ts`, then fed through the same semantic extraction path as docs |

### Local audio/video transcription

The TypeScript port uses the published `faster-whisper-ts` runtime, not Python. Its default transcription settings intentionally match upstream Python Engram: Whisper model `base`, CPU device, and `int8` compute type. Override them with `ENGRAM_WHISPER_MODEL`, `ENGRAM_WHISPER_MODEL_DIR`, `ENGRAM_WHISPER_MODEL_ID`, `ENGRAM_WHISPER_MODEL_REVISION`, `ENGRAM_WHISPER_DEVICE`, and `ENGRAM_WHISPER_COMPUTE_TYPE` when you need a different local CTranslate2 model or runtime target.

URL ingestion still goes through `yt-dlp`; local audio/video decoding is handled by `faster-whisper-ts` and system `ffmpeg`. Generated transcripts are written under `.engram/transcripts/` by default and are then treated like regular document inputs for semantic extraction.

### PDF preflight and Mistral OCR

PDFs are never sent to OCR blindly. `ENGRAM_PDF_OCR` controls the behavior: `auto` (default) runs a local `pdf-parse` preflight with `pdftotext` fallback when available, and calls `mistral-ocr` only when the PDF has too little extractable text; `off` keeps the original PDF as-is; `always` forces Mistral OCR; `dry-run` records the preflight decision without calling the API. Use `ENGRAM_PDF_OCR_MODEL` to override the Mistral model. Mistral OCR requires `MISTRAL_API_KEY`; if the key is missing in `auto` mode, engram warns and leaves the source PDF in the semantic input instead of failing the run.

Generated PDF sidecars are written under `.engram/converted/pdf/` with provenance frontmatter pointing back to the original PDF. The sidecars then flow through the normal document semantic extraction path. If OCR produces image artifacts for figures, tables, diagrams, or embedded text, engram adds those artifacts to semantic image inputs; the skills instruct the assistant to decode them with platform vision by default, or with a configured delegated OCR/vision provider, keeping the link back to the source PDF.

### Optional provider and source variables

The Ollama and Google Workspace integrations are opt-in and read configuration only from environment variables. `OLLAMA_BASE_URL` overrides the local Ollama runtime URL when using `engram extract --backend ollama`; otherwise the Ollama provider default is used.

Google Workspace shortcut export is enabled only when `ENGRAM_GOOGLE_WORKSPACE=1` (or `true`, `yes`, `on`) is set. `.gdoc`, `.gsheet`, and `.gslides` files are exported through the Google Drive API with `GOOGLE_OAUTH_ACCESS_TOKEN`, or by exchanging `GOOGLE_OAUTH_REFRESH_TOKEN` with `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET`. OAuth credentials are never written to `.engram/`.

### Configured ontology dataprep profiles

Profile mode is strictly additive. It activates only when engram discovers `engram.yaml`, `engram.yaml`, `.engram/config.yaml`, or `.engram/config.yml`, or when you pass an explicit `--config`/`--profile` option. Without that activation, normal engram behavior is unchanged.

A project config describes physical inputs: corpus folders, generated-but-semantic sidecars, registry files, exclusions, PDF/OCR policy, and output state under `.engram/`. An ontology profile describes semantic constraints: allowed node types, relation types, citation requirements, review statuses, and named registry bindings. Registries can be CSV, JSON, or YAML; they are normalized into ordinary Engram extraction fragments with stable IDs and profile attributes.

The local CLI/runtime still defaults to deterministic steps and assistant-written instructions. For CI/headless text corpora, semantic extraction can be explicitly delegated to a direct provider with `engram extract --backend anthropic|openai|gemini|mistral|cohere|ollama`; this temporary path uses Vercel AI SDK behind Engram's narrow execution port, reads credentials only from environment variables, and is intended to be replaced by the Entropic SDK without changing the graph pipeline.

```bash
engram profile validate --config engram.yaml
engram profile dataprep . --config engram.yaml
engram profile validate-extraction --profile-state .engram/profile/profile-state.json --input extraction.json
engram profile report --profile-state .engram/profile/profile-state.json --graph .engram/graph.json --out .engram/profile/profile-report.md
engram profile ontology-output --profile-state .engram/profile/profile-state.json --input extraction.json --out-dir .engram/ontology
```

Assistant skills use the same runtime via `project-config`, `configured-dataprep`, `profile-prompt`, `profile-validate-extraction`, `profile-report`, and `ontology-output`. Full semantic extraction remains skill-orchestrated: the assistant reads the profile prompt, extracts profile-shaped Engram JSON, validates it with the base schema plus profile rules, then merges it through the existing graph build/report/export/wiki flow.

Advanced image dataprep is also opt-in through `dataprep.image_analysis.enabled`. In assistant mode, Engram writes manifests and instructions only; Codex, Claude, Gemini, or another assistant can caption crops and propose calibration labels, but TypeScript replay owns deterministic acceptance. In batch mode, the runtime can export provider-neutral primary JSONL requests, import normalized caption/routing sidecars, and export a deep-pass JSONL only when project-owned routing rules declare `decision: accept_matrix`. Existing valid sidecars are not overwritten unless `--force` is explicitly used.

Profile artifacts live under `.engram/profile/`, image dataprep artifacts under `.engram/image-dataprep/`, calibration proposals under `.engram/calibration/`, and optional profile-declared ontology artifacts under `.engram/ontology/`. Semantic cache entries are isolated by profile hash, and the normal LLM Wiki remains `.engram/wiki/index.md`. Engram ships only synthetic profile examples and fixtures; real project configs, registries, labels, routing rules, and proprietary ontologies belong in consuming repositories. Embeddings, databases, remote registries, and a resident LLM backend are deferred.

### Ontology lifecycle and reconciliation

Ontology lifecycle work uses reviewable patches instead of editing derived graph files. `.engram/graph.json` and `.engram/ontology/*.json` are generated artifacts; assistants and UI surfaces must not edit them directly. A reconciliation decision is represented as `engram_ontology_patch_v1`, validated against the active profile hash, graph hash, evidence refs, relation endpoint rules, status transition policy and configured repository path jail.

The default MCP graph server remains read-only. Mutation tools are exposed only by `engram ontology serve --config engram.yaml --write`, and every write path reuses the same deterministic patch core as the CLI. The safe workflow is validate first, dry-run before write, warn when the Git worktree is dirty, then write only after explicit user approval.

The future reconciliation studio is intentionally separate from the current HTML graph viewer. It should be a Svelte local studio backed by these patch APIs, with read-only export as a fallback and write mode guarded by localhost binding and token-gated apply.

The public-domain mystery corpus is the recommended real UAT for this workflow. Keep it in the external `public-domaine-mystery-sagas-pack` repository and use it to mock candidate queues, aliases, character reconciliation, relation evidence, patch preview and audit trail screens. Do not vendor the real corpus into Engram fixtures.

## What you get

**God nodes** - highest-degree concepts (what everything connects through)

**Surprising connections** - ranked by composite score. Code-paper edges rank higher than code-code. Each result includes a plain-English why.

**Suggested questions** - 4-5 questions the graph is uniquely positioned to answer

**The "why"** - docstrings, inline comments (`# NOTE:`, `# IMPORTANT:`, `# HACK:`, `# WHY:`), and design rationale from docs are extracted as `rationale_for` nodes. Not just what the code does - why it was written that way.

**Confidence scores** - every INFERRED edge has a `confidence_score` (0.0-1.0). You know not just what was guessed but how confident the model was. EXTRACTED edges are always 1.0.

**Semantic similarity edges** - cross-file conceptual links with no structural connection. Two functions solving the same problem without calling each other, a class in code and a concept in a paper describing the same algorithm.

**Hyperedges** - group relationships connecting 3+ nodes that pairwise edges can't express. All classes implementing a shared protocol, all functions in an auth flow, all concepts from a paper section forming one idea.

**Token benchmark** - printed automatically after every run. On a mixed corpus (Karpathy repos + papers + images): **71.5x** fewer tokens per query vs reading raw files. The first run extracts and builds the graph (this costs tokens). Every subsequent query reads the compact graph instead of raw files — that's where the savings compound. The SHA256 cache means re-runs only re-process changed files.

**Auto-sync** (`--watch`) - run in a background terminal and the graph updates itself as your codebase changes. Code file saves trigger an instant rebuild (AST only, no LLM). Doc/image changes notify you to run `--update` for the LLM re-pass.

**Git hooks** (`engram hook install`) - installs worktree-compatible `post-commit`, `post-checkout`, `post-merge`, and `post-rewrite` hooks, writes `.gitattributes` entries for `.engram/graph.json`, and registers a `engram-json` merge-driver so concurrent branch edits union-merge graph nodes/edges instead of producing raw JSON conflicts. Hooks mark `.engram/` stale first, update branch/worktree metadata, then try a non-blocking code-only rebuild when it is safe and cheap. No background process needed, and hook failures do not block Git operations. Use `engram state status` to inspect lifecycle metadata, `engram check-update .` to compare `graph.json` freshness against `HEAD`, and `engram state prune` to preview stale cleanup without deleting files.

**Wiki** (`--wiki`) - Wikipedia-style markdown articles per community and god node, with an `index.md` entry point. Point any agent at `index.md` and it can navigate the knowledge base by reading files instead of parsing JSON. Descriptions are explicit opt-in and use a two-step workflow: first run `engram wiki describe --graph .engram/graph.json --mode assistant --targets all` or `--mode direct --backend <provider>` to create source-grounded sidecars, then render wiki or Obsidian with `engram export wiki --descriptions .engram/wiki/descriptions.json` or `engram export obsidian --descriptions .engram/wiki/descriptions.json`. Sidecars record target, graph hash, prompt/generator provenance, evidence refs, and a cache key; existing generated sidecars may be reused when a fresh run cannot complete. `insufficient_evidence` sidecars render no description section, and the workflow never mutates `.engram/graph.json`.

## Worked examples

| Corpus | Files | Reduction | Output |
|--------|-------|-----------|--------|
| Karpathy repos + 5 papers + 4 images | 52 | **71.5x** | [`worked/karpathy-repos/`](worked/karpathy-repos/) |
| engram source + Transformer paper | 4 | **5.4x** | [`worked/mixed-corpus/`](worked/mixed-corpus/) |
| httpx (synthetic Python library) | 6 | ~1x | [`worked/httpx/`](worked/httpx/) |

Token reduction scales with corpus size. 6 files fits in a context window anyway, so graph value there is structural clarity, not compression. At 52 files (code + papers + images) you get 71x+. Each `worked/` folder has the raw input files and the actual output (`GRAPH_REPORT.md`, `graph.json`) so you can run it yourself and verify the numbers.

## Privacy

engram sends file contents to your AI coding assistant's underlying model API for semantic extraction of docs, papers, and images — Anthropic (Claude Code), OpenAI (Codex), Google (Gemini CLI), or whichever provider your platform uses. If you explicitly pass `engram extract --backend`, text semantic files are sent directly to the selected provider through environment-keyed Vercel AI SDK adapters; API keys are never written to config, `.engram`, reports or logs. Code files are processed locally via tree-sitter AST or fallback extractors — no file contents leave your machine for code. Audio/video transcription runs through your local `yt-dlp` + `ffmpeg` + `faster-whisper-ts` toolchain. PDF text preflight is local (`pdf-parse`, with optional `pdftotext` fallback); Mistral OCR is the only additional PDF-specific network call, and it runs only when `ENGRAM_PDF_OCR=auto` detects a scanned/low-text PDF or when you explicitly force OCR. No telemetry, usage tracking, or analytics of any kind. The only network calls are to your platform's model API during extraction, explicit direct-backend extraction, optional Mistral OCR when PDF OCR mode requires it, and any URL fetches you explicitly ask engram to ingest; all use your own API keys or local credentials.

## Tech stack

Graphology + Louvain (`graphology-communities-louvain`) + tree-sitter + vis-network, with regex-backed language fallbacks, `pdf-parse`, optional system `pdftotext`, optional `mistral-ocr`, `mammoth`, `exceljs`, `turndown`, the upstream-aligned `yt-dlp` + `ffmpeg` + `faster-whisper-ts` transcription path, and optional Vercel AI SDK direct text backends. Semantic extraction normally runs through your platform's model (Claude Code, Codex, Gemini CLI, or another supported client). No Neo4j required, and the default HTML output is fully static.

## Acknowledgements

This repository is a TypeScript port of the original Engram project by [Safi Shamsi](https://github.com/safishamsi/graphify). Selected review-workflow ideas were also adapted from the `code-review-graph` comparison work, as documented in [spec/SPEC_CODE_REVIEW_GRAPH_OPPORUNITY.md](spec/SPEC_CODE_REVIEW_GRAPH_OPPORUNITY.md). The maintained product remains Engram TypeScript: multimodal, file-based by default, and aligned against upstream Engram where parity matters.

## License

MIT. See [LICENSE](LICENSE).

<details>
<summary>Contributing</summary>

**Worked examples** are the most trust-building contribution. Run the engram skill on a real corpus (`$engram` in Codex, `/engram` elsewhere), save output to `worked/{slug}/`, write an honest `review.md` evaluating what the graph got right and wrong, submit a PR.

**Extraction bugs** - open an issue with the input file, the cache entry (`.engram/cache/`), and what was missed or invented.

See [ARCHITECTURE.md](ARCHITECTURE.md) for module responsibilities and how to add a language.

</details>
