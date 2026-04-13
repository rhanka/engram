# engram

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja-JP.md) | [한국어](README.ko-KR.md)

[![CI](https://github.com/safishamsi/graphify/actions/workflows/ci.yml/badge.svg?branch=v4)](https://github.com/safishamsi/graphify/actions/workflows/ci.yml)
[![PyPI](https://img.shields.io/pypi/v/engram)](https://pypi.org/project/engram/)
[![Downloads](https://static.pepy.tech/badge/engram/month)](https://pepy.tech/project/engram)
[![Sponsor](https://img.shields.io/badge/sponsor-safishamsi-ea4aaa?logo=github-sponsors)](https://github.com/sponsors/safishamsi)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-Safi%20Shamsi-0077B5?logo=linkedin)](https://www.linkedin.com/in/safi-shamsi)

**An AI coding assistant skill.** Type `/engram` in Claude Code, Codex, OpenCode, Cursor, Gemini CLI, GitHub Copilot CLI, Aider, OpenClaw, Factory Droid, Trae, Hermes, or Google Antigravity - it reads your files, builds a knowledge graph, and gives you back structure you didn't know was there. Understand a codebase faster. Find the "why" behind architectural decisions.

Fully multimodal. Drop in code, PDFs, markdown, screenshots, diagrams, whiteboard photos, images in other languages, or video and audio files - engram extracts concepts and relationships from all of it and connects them into one graph. Videos are transcribed with Whisper using a domain-aware prompt derived from your corpus. 23 languages supported via tree-sitter AST (Python, JS, TS, Go, Rust, Java, C, C++, Ruby, C#, Kotlin, Scala, PHP, Swift, Lua, Zig, PowerShell, Elixir, Objective-C, Julia, Vue, Svelte, Dart).

> Andrej Karpathy keeps a `/raw` folder where he drops papers, tweets, screenshots, and notes. engram is the answer to that problem - 71.5x fewer tokens per query vs reading the raw files, persistent across sessions, honest about what it found vs guessed.

```
/engram .                        # works on any folder - your codebase, notes, papers, anything
```

```
.engram/
├── graph.html       interactive graph - click nodes, search, filter by community
├── GRAPH_REPORT.md  god nodes, surprising connections, suggested questions
├── graph.json       persistent graph - query weeks later without re-reading
└── cache/           SHA256 cache - re-runs only process changed files
```

Add a `.engramignore` file to exclude folders you don't want in the graph:

```
# .engramignore
vendor/
node_modules/
dist/
*.generated.py
```

Same syntax as `.gitignore`. You can keep a single `.engramignore` at your repo root — patterns work correctly even when engram is run on a subfolder.

## How it works

engram runs in three passes. First, a deterministic AST pass extracts structure from code files (classes, functions, imports, call graphs, docstrings, rationale comments) with no LLM needed. Second, video and audio files are transcribed locally with faster-whisper using a domain-aware prompt derived from corpus god nodes — transcripts are cached so re-runs are instant. Third, Claude subagents run in parallel over docs, papers, images, and transcripts to extract concepts, relationships, and design rationale. The results are merged into a NetworkX graph, clustered with Leiden community detection, and exported as interactive HTML, queryable JSON, and a plain-language audit report.

**Clustering is graph-topology-based — no embeddings.** Leiden finds communities by edge density. The semantic similarity edges that Claude extracts (`semantically_similar_to`, marked INFERRED) are already in the graph, so they influence community detection directly. The graph structure is the similarity signal — no separate embedding step or vector database needed.

Every relationship is tagged `EXTRACTED` (found directly in source), `INFERRED` (reasonable inference, with a confidence score), or `AMBIGUOUS` (flagged for review). You always know what was found vs guessed.

## Install

**Requires:** Python 3.10+ and one of: [Claude Code](https://claude.ai/code), [Codex](https://openai.com/codex), [OpenCode](https://opencode.ai), [Cursor](https://cursor.com), [Gemini CLI](https://github.com/google-gemini/gemini-cli), [GitHub Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli), [Aider](https://aider.chat), [OpenClaw](https://openclaw.ai), [Factory Droid](https://factory.ai), [Trae](https://trae.ai), Hermes, or [Google Antigravity](https://antigravity.google)

```bash
pip install engram && engram install
```

> **Official package:** The PyPI package is named `engram` (install with `pip install engram`). Other packages named `engram*` on PyPI are not affiliated with this project. The only official repository is [safishamsi/graphify](https://github.com/safishamsi/graphify). The CLI and skill command are still `engram`.

### Platform support

| Platform | Install command |
|----------|----------------|
| Claude Code (Linux/Mac) | `engram install` |
| Claude Code (Windows) | `engram install` (auto-detected) or `engram install --platform windows` |
| Codex | `engram install --platform codex` |
| OpenCode | `engram install --platform opencode` |
| GitHub Copilot CLI | `engram install --platform copilot` |
| Aider | `engram install --platform aider` |
| OpenClaw | `engram install --platform claw` |
| Factory Droid | `engram install --platform droid` |
| Trae | `engram install --platform trae` |
| Trae CN | `engram install --platform trae-cn` |
| Gemini CLI | `engram install --platform gemini` |
| Hermes | `engram install --platform hermes` |
| Cursor | `engram cursor install` |
| Google Antigravity | `engram antigravity install` |

Codex users also need `multi_agent = true` under `[features]` in `~/.codex/config.toml` for parallel extraction. Factory Droid uses the `Task` tool for parallel subagent dispatch. OpenClaw and Aider use sequential extraction (parallel agent support is still early on those platforms). Trae uses the Agent tool for parallel subagent dispatch and does **not** support PreToolUse hooks — AGENTS.md is the always-on mechanism.

Then open your AI coding assistant and type:

```
/engram .
```

Note: Codex uses `$` instead of `/` for skill calling, so type `$engram .` instead.

### Make your assistant always use the graph (recommended)

After building a graph, run this once in your project:

| Platform | Command |
|----------|---------|
| Claude Code | `engram claude install` |
| Codex | `engram codex install` |
| OpenCode | `engram opencode install` |
| GitHub Copilot CLI | `engram copilot install` |
| Aider | `engram aider install` |
| OpenClaw | `engram claw install` |
| Factory Droid | `engram droid install` |
| Trae | `engram trae install` |
| Trae CN | `engram trae-cn install` |
| Cursor | `engram cursor install` |
| Gemini CLI | `engram gemini install` |
| Hermes | `engram hermes install` |
| Google Antigravity | `engram antigravity install` |

**Claude Code** does two things: writes a `CLAUDE.md` section telling Claude to read `.engram/GRAPH_REPORT.md` before answering architecture questions, and installs a **PreToolUse hook** (`settings.json`) that fires before every Glob and Grep call. If a knowledge graph exists, Claude sees: _"engram: Knowledge graph exists. Read GRAPH_REPORT.md for god nodes and community structure before searching raw files."_ — so Claude navigates via the graph instead of grepping through every file.

**Codex** writes to `AGENTS.md` and also installs a **PreToolUse hook** in `.codex/hooks.json` that fires before every Bash tool call — same always-on mechanism as Claude Code.

**OpenCode** writes to `AGENTS.md` and also installs a **`tool.execute.before` plugin** (`.opencode/plugins/engram.js` + `opencode.json` registration) that fires before bash tool calls and injects the graph reminder into tool output when the graph exists.

**Cursor** writes `.cursor/rules/engram.mdc` with `alwaysApply: true` — Cursor includes it in every conversation automatically, no hook needed.

**Gemini CLI** copies the skill to `~/.gemini/skills/engram/SKILL.md`, writes a `GEMINI.md` section, and installs a `BeforeTool` hook in `.gemini/settings.json` that fires before file-read tool calls — same always-on mechanism as Claude Code.

**Aider, OpenClaw, Factory Droid, Trae, and Hermes** write the same rules to `AGENTS.md` in your project root and copy the skill to the platform's global skill directory. These platforms don't support tool hooks, so AGENTS.md is the always-on mechanism.

**Google Antigravity** writes `.agent/rules/engram.md` (always-on rules) and `.agent/workflows/engram.md` (registers `/engram` as a slash command). No hook equivalent exists in Antigravity — rules are the always-on mechanism.

**GitHub Copilot CLI** copies the skill to `~/.copilot/skills/engram/SKILL.md`. Run `engram copilot install` to set it up.

Uninstall with the matching uninstall command (e.g. `engram claude uninstall`).

**Always-on vs explicit trigger — what's the difference?**

The always-on hook surfaces `GRAPH_REPORT.md` — a one-page summary of god nodes, communities, and surprising connections. Your assistant reads this before searching files, so it navigates by structure instead of keyword matching. That covers most everyday questions.

`/engram query`, `/engram path`, and `/engram explain` go deeper: they traverse the raw `graph.json` hop by hop, trace exact paths between nodes, and surface edge-level detail (relation type, confidence score, source location). Use them when you want a specific question answered from the graph rather than a general orientation.

Think of it this way: the always-on hook gives your assistant a map. The `/engram` commands let it navigate the map precisely.

## Using `graph.json` with an LLM

`graph.json` is not meant to be pasted into a prompt all at once. The useful
workflow is:

1. Start with `.engram/GRAPH_REPORT.md` for the high-level overview.
2. Use `engram query` to pull a smaller subgraph for the specific question
   you want to answer.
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
python -m engram.serve .engram/graph.json
```

That gives the assistant structured graph access for repeated queries such as
`query_graph`, `get_node`, `get_neighbors`, and `shortest_path`.

> **WSL / Linux note:** Ubuntu ships `python3`, not `python`. Install into a project venv to avoid PEP 668 conflicts, and use the full venv path in your `.mcp.json`:
> ```bash
> python3 -m venv .venv && .venv/bin/pip install "engram[mcp]"
> ```
> ```json
> { "mcpServers": { "engram": { "type": "stdio", "command": ".venv/bin/python3", "args": ["-m", "engram.serve", ".engram/graph.json"] } } }
> ```
> Also note: the PyPI package is `engram` (double-y) — `pip install engram` installs an unrelated package.

<details>
<summary>Manual install (curl)</summary>

```bash
mkdir -p ~/.claude/skills/engram
curl -fsSL https://raw.githubusercontent.com/safishamsi/graphify/v4/graphify/skill.md \
  > ~/.claude/skills/engram/SKILL.md
```

Add to `~/.claude/CLAUDE.md`:

```
- **engram** (`~/.claude/skills/engram/SKILL.md`) - any input to knowledge graph. Trigger: `/engram`
When the user types `/engram`, invoke the Skill tool with `skill: "engram"` before doing anything else.
```

</details>

## Usage

```
/engram                          # run on current directory
/engram ./raw                    # run on a specific folder
/engram ./raw --mode deep        # more aggressive INFERRED edge extraction
/engram ./raw --update           # re-extract only changed files, merge into existing graph
/engram ./raw --directed          # build directed graph (preserves edge direction: source→target)
/engram ./raw --cluster-only     # rerun clustering on existing graph, no re-extraction
/engram ./raw --no-viz           # skip HTML, just produce report + JSON
/engram ./raw --obsidian                          # also generate Obsidian vault (opt-in)
/engram ./raw --obsidian --obsidian-dir ~/vaults/myproject  # write vault to a specific directory

/engram add https://arxiv.org/abs/1706.03762        # fetch a paper, save, update graph
/engram add https://x.com/karpathy/status/...       # fetch a tweet
/engram add <video-url>                              # download audio, transcribe, add to graph
/engram add https://... --author "Name"             # tag the original author
/engram add https://... --contributor "Name"        # tag who added it to the corpus

/engram query "what connects attention to the optimizer?"
/engram query "what connects attention to the optimizer?" --dfs   # trace a specific path
/engram query "what connects attention to the optimizer?" --budget 1500  # cap at N tokens
/engram path "DigestAuth" "Response"
/engram explain "SwinTransformer"

/engram ./raw --watch            # auto-sync graph as files change (code: instant, docs: notifies you)
/engram ./raw --wiki             # build agent-crawlable wiki (index.md + article per community)
/engram ./raw --svg              # export graph.svg
/engram ./raw --graphml          # export graph.graphml (Gephi, yEd)
/engram ./raw --neo4j            # generate cypher.txt for Neo4j
/engram ./raw --neo4j-push bolt://localhost:7687    # push directly to a running Neo4j instance
/engram ./raw --mcp              # start MCP stdio server

# git hooks - platform-agnostic, rebuild graph on commit and branch switch
engram hook install
engram hook uninstall
engram hook status

# always-on assistant instructions - platform-specific
engram claude install            # CLAUDE.md + PreToolUse hook (Claude Code)
engram claude uninstall
engram codex install             # AGENTS.md (Codex)
engram opencode install          # AGENTS.md + tool.execute.before plugin (OpenCode)
engram cursor install            # .cursor/rules/engram.mdc (Cursor)
engram cursor uninstall
engram gemini install            # GEMINI.md + BeforeTool hook (Gemini CLI)
engram gemini uninstall
engram copilot install           # skill file (GitHub Copilot CLI)
engram copilot uninstall
engram aider install             # AGENTS.md (Aider)
engram aider uninstall
engram claw install              # AGENTS.md (OpenClaw)
engram droid install             # AGENTS.md (Factory Droid)
engram trae install              # AGENTS.md (Trae)
engram trae uninstall
engram trae-cn install           # AGENTS.md (Trae CN)
engram trae-cn uninstall
engram hermes install             # AGENTS.md + ~/.hermes/skills/ (Hermes)
engram hermes uninstall
engram antigravity install       # .agent/rules + .agent/workflows (Google Antigravity)
engram antigravity uninstall

# query and navigate the graph directly from the terminal (no AI assistant needed)
engram query "what connects attention to the optimizer?"
engram query "show the auth flow" --dfs
engram query "what is CfgNode?" --budget 500
engram query "..." --graph path/to/graph.json
engram path "DigestAuth" "Response"       # shortest path between two nodes
engram explain "SwinTransformer"           # plain-language explanation of a node

# add content and update the graph from the terminal
engram add https://arxiv.org/abs/1706.03762          # fetch paper, save to ./raw, update graph
engram add https://... --author "Name" --contributor "Name"

# incremental update and maintenance
engram watch ./src                         # auto-rebuild on code changes
engram update ./src                        # re-extract code files, no LLM needed
engram cluster-only ./my-project           # rerun clustering on existing graph.json
```

Works with any mix of file types:

| Type | Extensions | Extraction |
|------|-----------|------------|
| Code | `.py .ts .js .jsx .tsx .go .rs .java .c .cpp .rb .cs .kt .scala .php .swift .lua .zig .ps1 .ex .exs .m .mm .jl .vue .svelte` | AST via tree-sitter + call-graph + docstring/comment rationale |
| Docs | `.md .txt .rst` | Concepts + relationships + design rationale via Claude |
| Office | `.docx .xlsx` | Converted to markdown then extracted via Claude (requires `pip install engram[office]`) |
| Papers | `.pdf` | Citation mining + concept extraction |
| Images | `.png .jpg .webp .gif` | Claude vision - screenshots, diagrams, any language |
| Video / Audio | `.mp4 .mov .mkv .webm .avi .m4v .mp3 .wav .m4a .ogg` | Transcribed locally with faster-whisper, transcript fed into Claude extraction (requires `pip install engram[video]`) |
| YouTube / URLs | any video URL | Audio downloaded via yt-dlp, then same Whisper pipeline (requires `pip install engram[video]`) |

## Video and audio corpus

Drop video or audio files into your corpus folder alongside your code and docs — engram picks them up automatically:

```bash
pip install 'engram[video]'   # one-time setup
/engram ./my-corpus            # transcribes any video/audio files it finds
```

Add a YouTube video (or any public video URL) directly:

```bash
/engram add <video-url>
```

yt-dlp downloads audio-only (fast, small), Whisper transcribes it locally, and the transcript is fed into the same extraction pipeline as your other docs. Transcripts are cached in `.engram/transcripts/` so re-runs skip already-transcribed files.

For better accuracy on technical content, use a larger model:

```bash
/engram ./my-corpus --whisper-model medium
```

Audio never leaves your machine. All transcription runs locally.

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

**Git hooks** (`engram hook install`) - installs post-commit and post-checkout hooks. Graph rebuilds automatically after every commit and every branch switch. If a rebuild fails, the hook exits with a non-zero code so git surfaces the error instead of silently continuing. No background process needed.

**Wiki** (`--wiki`) - Wikipedia-style markdown articles per community and god node, with an `index.md` entry point. Point any agent at `index.md` and it can navigate the knowledge base by reading files instead of parsing JSON.

## Worked examples

| Corpus | Files | Reduction | Output |
|--------|-------|-----------|--------|
| Karpathy repos + 5 papers + 4 images | 52 | **71.5x** | [`worked/karpathy-repos/`](worked/karpathy-repos/) |
| engram source + Transformer paper | 4 | **5.4x** | [`worked/mixed-corpus/`](worked/mixed-corpus/) |
| httpx (synthetic Python library) | 6 | ~1x | [`worked/httpx/`](worked/httpx/) |

Token reduction scales with corpus size. 6 files fits in a context window anyway, so graph value there is structural clarity, not compression. At 52 files (code + papers + images) you get 71x+. Each `worked/` folder has the raw input files and the actual output (`GRAPH_REPORT.md`, `graph.json`) so you can run it yourself and verify the numbers.

## Privacy

engram sends file contents to your AI coding assistant's underlying model API for semantic extraction of docs, papers, and images — Anthropic (Claude Code), OpenAI (Codex), or whichever provider your platform uses. Code files are processed locally via tree-sitter AST — no file contents leave your machine for code. Video and audio files are transcribed locally with faster-whisper — audio never leaves your machine. No telemetry, usage tracking, or analytics of any kind. The only network calls are to your platform's model API during extraction, using your own API key.

## Tech stack

NetworkX + Leiden (graspologic) + tree-sitter + vis.js. Semantic extraction via Claude (Claude Code), GPT-4 (Codex), or whichever model your platform runs. Video transcription via faster-whisper + yt-dlp (optional, `pip install engram[video]`). No Neo4j required, no server, runs entirely locally.

## Built on engram — Penpax

[**Penpax**](https://safishamsi.github.io/penpax.ai) is the enterprise layer on top of engram. Where engram turns a folder of files into a knowledge graph, Penpax applies the same graph to your entire working life — continuously.

| | engram | Penpax |
|---|---|---|
| Input | A folder of files | Browser history, meetings, emails, files, code — everything |
| Runs | On demand | Continuously in the background |
| Scope | A project | Your entire working life |
| Query | CLI / MCP / AI skill | Natural language, always on |
| Privacy | Local by default | Fully on-device, no cloud |

Built for lawyers, consultants, executives, doctors, researchers — anyone whose work lives across hundreds of conversations and documents they can never fully reconstruct.

**Free trial launching soon.** [Join the waitlist →](https://safishamsi.github.io/penpax.ai)

## What we are building next

engram is the graph layer. Penpax is the always-on layer on top of it — an on-device digital twin that connects your meetings, browser history, files, emails, and code into one continuously updating knowledge graph. No cloud, no training on your data. [Join the waitlist.](https://safishamsi.github.io/penpax.ai)

## Star history

[![Star History Chart](https://api.star-history.com/svg?repos=safishamsi/graphify&type=Date)](https://star-history.com/#safishamsi/graphify&Date)

<details>
<summary>Contributing</summary>

**Worked examples** are the most trust-building contribution. Run `/engram` on a real corpus, save output to `worked/{slug}/`, write an honest `review.md` evaluating what the graph got right and wrong, submit a PR.

**Extraction bugs** - open an issue with the input file, the cache entry (`.engram/cache/`), and what was missed or invented.

See [ARCHITECTURE.md](ARCHITECTURE.md) for module responsibilities and how to add a language.

</details>
