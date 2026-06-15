# SPEC_ENGRAM

## Status

- Product: Engram TypeScript port
- Target npm package: engram@0.4.23
- Maintained product branch: main
- Upstream alignment branches: v3 mirrors the closed Python v3 baseline; v4 is the active Python parity target through v0.4.23
- Runtime state root: .engram/
- Legacy read fallback: .engram/graph.json is still accepted for compatibility, but new writes target .engram/
- Legacy migration: engram migrate-state plans/copies .engram/ into .engram/ and advises git mv for tracked artifacts

This document describes the implemented TypeScript product state after the evolution lots. It is not a proposal document and does not describe the upstream Python runtime except where branch alignment matters.

## Product Identity

Engram turns a workspace or corpus folder into a durable knowledge graph for assistants and humans. It remains a general multimodal knowledge-graph product, not a code-review-only product.

The TypeScript port keeps the original Engram idea: a folder becomes a graph with explicit provenance, communities, reports, exports, and assistant-facing traversal. The TypeScript branch adds npm distribution, TypeScript-native runtime commands, local .engram state, branch/worktree lifecycle metadata, MCP tools, review projections, and broader assistant installers.

## Non-Negotiable Contracts

- New runtime artifacts are written under .engram/.
- .engram/ is local state and is gitignored by default.
- Assistants must prefer .engram/GRAPH_REPORT.md and .engram/wiki/index.md before broad raw-file traversal.
- Codex explicit invocation is $engram, not /engram.
- The TypeScript skill runtime must prove runtime: typescript in .engram/.engram_runtime.json.
- Review and commit recommendation features are advisory. They do not stage files, create commits, or mutate branches.
- The graph remains file-based by default. Optional external graph mirrors are opt-in pushed projections specified in SPEC_STORAGE_BACKENDS.md; they are never the source of truth and never the default. SQLite-as-primary-store and embeddings are deferred, not default architecture.

## Supported Inputs

Engram supports one graph across code and non-code inputs:

- code: Tree-sitter AST extraction for supported languages
- code fallback surface: Vue, Svelte, Blade, Dart, Verilog/SystemVerilog, MJS, and EJS are classified and extracted through upstream-aligned fallback extractors when full grammar support is unavailable
- markdown/MDX/HTML/text/reStructuredText: semantic extraction through assistant skill flow
- PDF: local preflight, text-layer Markdown sidecars through pdf-parse or pdftotext fallback, and optional Mistral OCR sidecars for scanned/low-text PDFs before assistant semantic extraction
- Office docs: .docx and .xlsx conversion to markdown sidecars before semantic extraction
- images: multimodal assistant extraction
- URLs: arXiv, PDF, image, general web pages, X/Twitter, YouTube audio ingestion
- audio/video: local transcription through yt-dlp when needed, ffmpeg normalization, and faster-whisper-ts Whisper-compatible transcription

Generated transcripts and PDF Markdown sidecars are treated as document inputs for semantic extraction.

## Runtime Artifacts

Canonical state under .engram/:

- graph.json: serialized graph
- GRAPH_REPORT.md: human audit report and assistant first stop
- graph.html: interactive visualization unless disabled
- manifest.json and cost.json
- cache/: semantic cache
- transcripts/: downloaded/converted/transcribed media artifacts
- converted/: converted Office/docs sidecars, including converted/pdf/ PDF text/OCR sidecars
- memory/: saved graph-backed Q&A
- wiki/: optional agent-crawlable community wiki
- worktree.json and branch.json: lifecycle metadata
- needs_update: stale marker
- .engram_*.json scratch files under .engram/, not repo root

Legacy compatibility:

- .engram/graph.json remains a read fallback for implicit graph consumers during the compatibility window.
- .engram/ is not the current write target.
- engram migrate-state --dry-run prints a non-destructive migration plan and git advice.
- engram migrate-state copies legacy local state into .engram/ without deleting .engram/.
- If .engram/ is tracked in a committed repo, the migration advice recommends reviewing git mv -f .engram .engram and a commit message before mutating Git history.

## Core Build Pipeline

1. Detect corpus files and classify them by type.
2. Convert supported Office files, prepare transcript-backed document inputs, and run PDF preflight/OCR sidecar generation when configured.
3. Extract deterministic code structure through Tree-sitter.
4. Run semantic extraction for docs, papers, images, transcripts, PDF sidecars, and non-code materials through the assistant skill contract.
5. Validate extraction JSON.
6. Merge AST and semantic extraction.
7. Build a Graphology graph.
8. Cluster with Louvain and compute cohesion.
9. Label communities and compute analysis.
10. Export graph.json, GRAPH_REPORT.md, graph.html, optional wiki and export formats.

Every edge keeps provenance confidence: EXTRACTED, INFERRED, or AMBIGUOUS, with scores where available.

### Assembly Hygiene (CORE, config-gated, default OFF)

Between step 6 (merge AST + semantic) and step 7 (build the graph), an optional, deterministic, idempotent, NO-KEY pre-pass canonicalizes the assembled extraction. It is gated through `BuildOptions.assemblyHygiene` (and exposed standalone as `applyAssemblyHygiene`), default OFF so the base non-profile contract is unchanged. The three sub-steps run in fixed order and benefit any corpus (`src/assembly-hygiene.ts`):

1. **Schema hygiene (`normalizeSchemaHygiene`).** Canonicalizes synonymous id-prefixes through an explicit, extensible synonym map (defaults `location_`→`place_`, `org_`→`organization_`) and normalizes the node `type` to its canonical Capitalized form (default overrides `place`→`Location`, `chapter`/`story`→`ChapterOrStory`; bare lowercase types fold to Capitalize, e.g. `character`→`Character`). When two nodes collapse onto the same canonical id their edges, string-array fields, and citations are **UNIONed** (the 0.14.0 citation-union-at-merge posture — never last-write-wins-dropped); scalar attrs are filled first-seen by sorted id order. Self-loops created by a collapse are dropped. Re-running on its own output is a no-op.
2. **Alias / normalized_terms derivation (`deriveAliasesAndNormalizedTerms`).** Derives `aliases` + `normalized_terms` from the label CONSERVATIVELY: strips leading honorifics/titles (Dr., Sir, Colonel, Inspector, Mr., Mrs., Lord, Lady, Captain, Professor, …) and parentheticals (`Hugo Oberstein (spy)`→alias `Hugo Oberstein`), lowercases the normalized terms. No fuzzy stemming (no invented collisions). Merges with — never clobbers — any pre-existing aliases/terms; idempotent.
3. **De-orphan (`deOrphanByContainer`).** Links each entity that is NOT in the **giant connected component** (degree-0 orphans AND members of tiny disconnected islands) to a container that is ITSELF in the giant component, through a derived `appears_in` edge (`derived:true`, `derivation_method:"deorphan:giant-component"`, `confidence:"INFERRED"`). Resolution per orphan: the FINEST in-giant container (ChapterOrStory/Scene/Section sharing provenance via `source_file` or path slug), else the Work. A provenance-sharing container that is itself isolated is **rejected** (it would merely extend the island), so no orphan is ever linked into a fresh **2-node island** — orphans JOIN the giant. The Work is the root anchor ("necessarily linked to many") and is always a valid target so a fresh edge-less extraction still seeds; finer containers are offered only when in-giant. Because only out-of-giant nodes are targeted, an entity that already reaches its Work via a chapter is left untouched (no redundant entity→Work edge, no star inflation). De-orphan never fabricates inter-entity or cross-saga edges: a legitimately separate saga remains its own component rather than being force-fused into the giant. Idempotent: respects pre-existing `appears_in`, never double-adds, never links a container node into itself. (`joinGiantComponent:false` opts back into the legacy degree-0-only behavior.) **Fix history:** the original 0.x de-orphan only saw degree-0 nodes and would link an orphan to an isolated finest-container, producing implausible 2-node islands (TRACKED #3, e.g. a ForensicMethod alone, or an entity-pair disconnected from the graph); the giant-component join above corrects this. The residual low-edge-density that leaves dense chapter hubs (entities carrying only `appears_in`) is the multi-model re-indexation cause, tracked separately (TRACKED #5).

## Configured Ontology Dataprep Profiles

Configured ontology dataprep profiles are an additive layer over the existing pipeline. They activate only through a discovered project config (`engram.yaml`, `engram.yaml`, `.engram/config.yaml`, `.engram/config.yml`) or an explicit `--config`/`--profile` option. Without that activation, the normal non-profile engram behavior and base `validateExtraction()` contract remain unchanged.

Project config owns physical inputs: corpus paths, generated semantic sidecars, registry files, exclusions, PDF/OCR policy, and `.engram/` output state. Ontology profiles own semantic constraints: allowed node types, relation types, citation policy, hardening statuses, and named registry bindings. CSV, JSON, and YAML registries are normalized into ordinary Engram extraction fragments.

Profile artifacts live under `.engram/profile/`:

- project-config.normalized.json
- ontology-profile.normalized.json
- profile-state.json
- registries/*.json
- registry-extraction.json
- semantic-detection.json
- dataprep-report.md
- profile-report.md when requested

Semantic cache entries can be namespace-isolated by profile hash, so a generic cache hit cannot satisfy profile-aware extraction. Full semantic extraction remains assistant/skill orchestrated: runtime and CLI commands expose deterministic project config loading, configured dataprep, profile prompt generation, profile validation, and profile QA reporting.

Optional profile-declared ontology outputs compile under `.engram/ontology/` through `engram profile ontology-output` or the runtime `ontology-output` command. They are inert unless `outputs.ontology.enabled: true` is present in the ontology profile.

Optional image dataprep artifacts live under `.engram/image-dataprep/` and calibration proposals under `.engram/calibration/`. Runtime commands cover deterministic sample writing, calibration replay, provider-neutral batch export/import, and accepted-matrix deep-pass export. Production cascade routing is blocked unless project-owned rules declare `decision: accept_matrix`.

The LLM Wiki remains `.engram/wiki/index.md`. Profile mode does not add embeddings, databases, remote registry fetching, or a resident LLM backend. The opt-in graph mirrors in SPEC_STORAGE_BACKENDS.md do not change this principle: profile and ontology artifacts remain file-based, and a configured mirror only receives pushed projections of `graph.json`.

Ontology lifecycle and reconciliation are specified separately in `SPEC_ONTOLOGY_LIFECYCLE_RECONCILIATION.md`. The product rule is that `graph.json` and compiled ontology JSON remain derived artifacts. Review decisions must be expressed as validated patches against project-owned sources such as profiles, registries or reconciliation decision logs, then Engram rebuilds the graph and ontology outputs. The existing MCP server stays read-only by default; any mutation surface must be explicit, local, dry-run first and audit-backed.

The current HTML graph viewer is not the target for professional ontology reconciliation. A future UI should be a separate Svelte-based local studio that consumes Engram ontology artifacts and patch APIs. It should consume `../sent-tech-design-system` once available through a token adapter, with explicit token requirements before implementation. The external `public-domaine-mystery-sagas-pack` corpus is the preferred real UAT for studio mockups because it exercises canonical characters, aliases, narrator/person splits, relations, evidence and audit flows without adding proprietary examples to Engram.

## PDF Preflight And OCR

PDF handling is normalized before semantic extraction. The preparation step reads every paper/PDF in the semantic detection copy and applies the contract in [SPEC_PDF_OCR_PREPROCESSING.md](SPEC_PDF_OCR_PREPROCESSING.md).

Behavior:

- `ENGRAM_PDF_OCR=auto` is the default. It runs local `pdf-parse` preflight with optional `pdftotext` fallback and calls `mistral-ocr` only for scanned/low-text PDFs.
- `ENGRAM_PDF_OCR=off` leaves PDFs in `files.paper`.
- `ENGRAM_PDF_OCR=always` forces Mistral OCR and fails clearly without `MISTRAL_API_KEY`.
- `ENGRAM_PDF_OCR=dry-run` records the decision without a provider call.
- text-layer PDFs become Markdown through `pdf-parse` or `pdftotext`, without a paid OCR call.
- generated sidecars live under `.engram/converted/pdf/` and are added to `files.document` in the semantic detection copy.
- image artifacts extracted from PDFs are added to semantic `files.image` when present, so they can be decoded when they carry diagrams, tables, captions, or embedded text; skills prefer the assistant vision model and may delegate to a configured OCR/vision provider while preserving source PDF provenance.

The original detection remains the manifest/report source of truth. The augmented semantic detection is only for cache lookup and assistant semantic extraction.

## Public CLI Surfaces

Build and maintain:

- engram <path>
- engram <path> --directed
- engram <path> --mode deep
- engram <path> --pdf-ocr off|auto|always|dry-run
- engram <path> --update
- engram <path> --cluster-only
- engram update <path>
- engram cluster-only <path>
- engram add <url>
- engram <path> --watch
- engram hook install/status/uninstall
- engram state status/prune
- engram migrate-state --dry-run/--force

Query and inspect:

- engram summary --graph .engram/graph.json
- engram query "question" --graph .engram/graph.json
- engram path "A" "B" --graph .engram/graph.json
- engram explain "Node" --graph .engram/graph.json

Review projections:

- engram review-delta --files src/a.ts --graph .engram/graph.json
- engram review-analysis --files src/a.ts --graph .engram/graph.json
- engram review-eval --cases .engram/review-cases.json --graph .engram/graph.json
- engram recommend-commits --graph .engram/graph.json

Configured profiles:

- engram profile validate --config engram.yaml
- engram profile dataprep . --config engram.yaml
- engram profile validate-extraction --profile-state .engram/profile/profile-state.json --input extraction.json
- engram profile report --profile-state .engram/profile/profile-state.json --graph .engram/graph.json --out .engram/profile/profile-report.md
- engram profile ontology-output --profile-state .engram/profile/profile-state.json --input extraction.json --out-dir .engram/ontology

Exports and services:

- engram <path> --wiki
- engram <path> --svg
- engram <path> --graphml
- engram export neo4j (Cypher file artifact, src/cli.ts:3663)
- engram store push (PROPOSED, SPEC_STORAGE_BACKENDS.md)
- engram serve .engram/graph.json

Doc/code gap resolution: earlier revisions of this spec documented `engram <path> --neo4j` and `engram <path> --neo4j-push <uri>` build flags. Those flags were never implemented; only `engram export neo4j` (src/cli.ts:3663) exists. They are removed in favor of the opt-in `engram store push` surface specified in SPEC_STORAGE_BACKENDS.md.

## Assistant And Platform Contracts

Project-scoped installers:

- engram claude install writes CLAUDE.md and .claude/settings.json PreToolUse hook.
- engram codex install writes AGENTS.md and .codex/hooks.json PreToolUse hook.
- engram gemini install writes GEMINI.md and .gemini/settings.json MCP config.
- engram opencode install writes AGENTS.md, .opencode/plugins/engram.js, and opencode.json.
- engram cursor install writes .cursor/rules/engram.mdc.
- engram vscode install writes .github/copilot-instructions.md and the global Copilot skill.
- engram kiro install writes .kiro/skills/engram/SKILL.md, .engram_version, and .kiro/steering/engram.md.
- engram antigravity install writes .agent/rules/engram.md, .agent/workflows/engram.md, and the global Antigravity skill.
- Aider, OpenClaw, Droid, Trae, Trae CN, and related AGENTS.md platforms write AGENTS.md instructions.

Global skill installers:

- engram install --platform <platform> writes the platform skill file and .engram_version marker.
- Supported global skill targets include Claude, Windows Claude, Codex, Gemini, Copilot CLI, VS Code Copilot Chat, Aider, OpenCode, OpenClaw, Factory Droid, Trae, Trae CN, Cursor, Hermes, Kiro, and Google Antigravity.

All install commands now print mutation previews before writing, including exact files and hook/MCP/plugin configuration that will be touched.

Profile-aware skills use the TypeScript runtime commands `project-config`, `configured-dataprep`, `profile-prompt`, `profile-validate-extraction`, `profile-report`, `ontology-output`, `image-calibration-samples`, `image-calibration-replay`, `image-batch-export`, and `image-batch-import` when a project config or explicit profile is active. Skills must fall back to the normal non-profile flow when no config/profile activation is present.

## MCP Tools

The MCP server exposes graph traversal and review-oriented tools:

- first_hop_summary
- review_delta
- review_analysis
- recommend_commits
- query_graph
- get_node
- get_neighbors
- get_community
- god_nodes
- graph_stats
- shortest_path

The MCP review tools are projections over the same graph, not a separate backend.

MCP mutation tools are not part of the default server contract. Future ontology write tools must live behind an explicit write-enabled ontology command, use the same deterministic patch core as the CLI and local studio, and never edit `graph.json` directly.

## Review And Commit Recommendation Features

First-hop summary:

- gives graph size, density, average degree, top hubs, key communities, and next graph action
- should be used before deeper traversal

Review delta:

- starts from changed files
- surfaces changed nodes, impacted nodes/files, hubs, bridges, likely test gaps, and high-risk chains
- can infer files from local git diff when not explicitly passed

Review analysis:

- adds blast radius
- summarizes impacted communities
- highlights bridge nodes and test-gap hints
- surfaces multimodal/doc regression safety

Review evaluation:

- reads JSON cases
- measures token savings versus naive file reads
- measures impacted-file recall
- measures review summary precision
- measures multimodal regression safety

Commit recommendation:

- groups changed files by graph community when possible
- falls back to path grouping for partial graphs
- reports confidence and stale-state reasons
- remains advisory-only: no auto-stage, no auto-commit, no branch mutation

## Lifecycle Model

Engram tracks local git lifecycle state under .engram/:

- worktree.json records worktree path, git dir, common git dir, first/last seen HEAD, and last analyzed HEAD
- branch.json records branch name, upstream, merge-base, first/last seen HEAD, last analyzed HEAD, stale flag, stale reason, stale timestamp, and lifecycle event
- needs_update marks stale state

Hooks are git-native and worktree-aware. They resolve hook paths through git rev-parse instead of assuming .git is a directory. Covered events include post-commit, post-checkout, post-merge, and post-rewrite.

Hooks mark state stale first, then attempt a non-blocking code-only rebuild when safe. Semantic extraction is not run from hooks.

## Upstream Alignment And Divergence

Alignment:

- v3 tracks the closed upstream Python Engram v3 baseline for parity analysis.
- v4 is the active upstream Python parity target through v0.4.23.
- UPSTREAM_GAP.md is the source of truth for version-by-version coverage and intentional deltas.
- main is the maintained TypeScript product branch.
- The TypeScript port keeps the original assistant-skill graph workflow and MIT license attribution.

Intentional TypeScript divergence:

- npm distribution and TypeScript runtime
- .engram local state contract
- local faster-whisper-ts transcription instead of Python faster-whisper
- PDF preflight plus optional Mistral OCR sidecars through the TypeScript runtime
- broader assistant installer matrix
- MCP tools for summary/review/recommendation
- review-mode projections inspired by code-review-graph
- install mutation previews
- GitHub Actions trusted npm publishing with a release guard that only publishes tags whose commit is already contained in the default branch and whose tag version matches package.json

Code-review-graph-inspired additions:

- summary, review-delta, review-analysis, review-eval, and recommend-commits are additive projections over graph.json
- these features do not change the product into a review-only tool
- SQLite, embeddings, persisted review databases, and provider-specific review-pr workflows remain deferred

## Deferred Items

- review-pr workflow
- embeddings
- SQLite backend
- editor extension parity
- richer flow model
- persisted review summary cache
- auto-commit or auto-stage behavior

Remote service or shared backend is no longer deferred: opt-in external graph mirrors are now specified in SPEC_STORAGE_BACKENDS.md as pushed projections of graph.json. SQLite backend (as a primary store) and embeddings remain deferred.

## Acceptance Criteria

The implemented product is considered aligned with this spec when:

- npm build succeeds
- full test suite succeeds
- .engram hook rebuild succeeds, allowing known optional fixture grammar warnings
- README and multilingual READMEs describe .engram, main, v3/v4 upstream alignment, review features, assistant platform installers, release guards, install previews, and configured ontology dataprep profiles consistently
- assistant skills reference .engram and TypeScript runtime proof
- review and commit recommendation outputs remain advisory
