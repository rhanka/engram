# Changelog

## Unreleased

- **Check and migrate editable diagram sources to 0.x.y formats.** Run `engram versions migrate <source> --check` to preview the changes, or use `--out <unused-sibling>` to write a verified copy and a rollback manifest. The command supports native diagrams, Archi JSON and Mermaid, Sheet workbooks, governed declarations and detached JSON registry copies.

## 0.39.0 (2027-01-02)

- **Refresh assistant skills, platform rules and Git hooks.** Run `engram install --platform <name>` again for each platform. Add `--project` for a project install. Run `engram hook install` in each repository.
- **Rebuild ontology outputs and rewrite pending ontology corrections.** Existing `graph_hash` values change once. The new digest uses project-relative evidence paths and stays stable across relocation, cache replay, and node or link reordering. Use the rebuilt digest in pending corrections.
- **Revoke any Git credential that may already be in a graph.** On update, Engram removes old commit, branch and pull request records whose repository names could contain credentials. Older graph copies can still hold them. If other records would disappear too, Engram keeps the saved graph and explains how to inspect or accept the loss.
- **Use `document-long/0.1.0` in long document sources.** Replace `document-long/1` before checking an older source.
- **Review relative output paths.** `engram profile dataprep` and `engram profile build` resolve a relative `--out-dir` from the current working directory. Use an absolute path to keep writing to the same directory from different working directories.
- **Check saved profile extractions.** `engram profile validate-extraction` checks node and edge attributes against the profile's declarations. When provided, PDF citation page numbers must be positive integers. A single-page image uses page `1`. Profiles without `metamodel_version` that already declare relation attributes get a one-time `profile_hash` change.
- **Check a book or other long document before rendering.** Run `engram document check volume.json` to find broken references, duplicate IDs, incorrect reading paths, passages that differ from their cited source, and questions outside the format's limits. The check is read-only.
- **Build graphs with description profiles.** Organisation, application and process profiles can check their configured inputs before conversion, preserve links and their attributes, cite PDF pages, and resolve registry records. Registry records with the same normalized label stay distinct during build. Registry-attested nodes can pass validation without separate documentary evidence. Citations in extraction evidence reach `graph.json`.
- **Review conflicting annotations in the repository.** The `engram annotation-authority` commands can list questions, show coverage and evidence trails, inspect identity collisions, and record scoped decisions. A profile can rank sources and distinguish different entities that share a name.
- **Use the project profile in assistant extraction.** `engram extract --backend claude-cli` prepares instructions that name the profile, list the source files and pages, ask for source evidence, and give the validation command. The assistant can read images and PDF pages directly and fall back to text recognition. Configuration and ontology files are excluded from extraction inputs. `engram extract --semantic` checks the supplied extraction against the active profile. Projects without a profile continue to receive the generic instructions.
- **Limit automatic rebuilds.** `engram hook-rebuild` checks available memory, takes a shared rebuild lock and runs a heap-limited worker. Git hooks clear `NODE_OPTIONS` before checking or starting a rebuild. They append rebuild output to `engram-rebuild.log` in the Git directory. A skipped rebuild leaves the stale marker in place. A refused write preserves the saved community labels.

## 0.38.0 (2026-12-28)

- **Convert older projects with 0.37.0 before updating.** Engram now reads and writes only the `engram` names, and the `engram migrate-state` converter is no longer part of the package. The full converter ships only in 0.37.0: the command in 0.36.0 converts only the oldest output folder. In each project that still has an older state directory, configuration file or assistant installation, run `npx @sentropic/engram@0.37.0 migrate-state --dry-run --user`, review the report, then run it again with `--apply` instead of `--dry-run`. This version no longer detects an older project: it ignores the older files instead of stopping. After updating, refresh the integrations with `engram install --platform <name>` and `engram hook install`, use `engram://` MCP resource URIs, and set `ENGRAM_GATE=1` for the repository merge gate.
- **Rename environment variables yourself before updating.** The converter reports the older names it finds and does not rewrite them. 0.37.0 stops on an older name and gives you the new one. This version ignores it, and the setting takes its default value.
- **Use the new names of the layout and rendering settings.** Engram now depends on `@sentropic/graph` 0.6.0, which reads `ENGRAM_FAST_LAYOUT` and `ENGRAM_RENDER_BACKEND`. The older names no longer have any effect.
- **Read the offline bundle from `window.__ENGRAM_BUNDLE__`.** The Studio no longer looks for the older duplicate of this global, which exported pages stopped setting in 0.37.0. A script that read the duplicate must switch to `window.__ENGRAM_BUNDLE__`. No entry point of `@sentropic/engram` exports `LEGACY_BUNDLE_KEY` or `ENGRAM_BUNDLE_KEY`, so there is no import to update.
- **Rebuild ontology profiles saved by 0.18.0.** The entity normalizer no longer accepts the `normalizer_hash` fingerprints that 0.18.0 stored in normalized profiles; versions 0.21.2 to 0.37.0 still accepted them on read. Commands that read such a profile now stop with `module bytes changed since this profile was loaded`, even when the normalizer module is unchanged. Run `engram profile dataprep` in the project to write the normalized profile again.
- **Rebuild memory stores and push database mirrors again.** Memory digests, the identifiers derived from them and lock keys now use the `engram-memory` prefix, so a memory store written by an earlier version must be rebuilt, and two versions must not share one store. A host that pins `MEMORY_CONTRACT_DIGEST` or the storage profile digests must take the new values. Database mirrors without a configured namespace now use `engram`: run `engram store push` again, or set the namespace of the existing mirror. Adapter versions in graph provenance are now `engram-git/1`, `engram-gh/1` and `engram-conversations/0.1.0`.
- **Update TypeScript calls and imports.** Call `engramEnv(key, env?)`, `engramEnvNumber(key, fallback, env?)`, `engramEnvBoolean(key, fallback, env?)` and `pushEngramEnv(key, value, env?)`: they no longer take a second variable name. The exports `planLegacyOutputMigration`, `migrateLegacyOutput`, `migrationResultToText` and their types were removed, as were `LEGACY_QUALITY_TARGET_CONFIG_CANDIDATES`, `clearEngramEnvWarningsForTests` and `clearPathWarningsForTests`. Run `npx tsc --noEmit` in the consuming project after updating.

## 0.37.0 (2026-12-28)

- **Convert older projects with this release.** It is the last one that carries the converter. `engram migrate-state` now covers state folders, configuration and ignore files, assistant files and Git integrations; 0.36.0 converted only the oldest output folder. Preview with `npx @sentropic/engram@0.37.0 migrate-state --dry-run --user`, then run the same command with `--apply --user`. The originals stay in a dated backup.
- **Rename environment variables yourself.** The converter lists the old names it finds in `.env` files, shell scripts and the process environment, and does not edit them. Rename each one to its `ENGRAM_*` equivalent. When Engram reads an old name, it stops and gives you the new one.
- **Convert a project before opening it.** Engram now reads and writes project state under the Engram names only. An older project is refused with a pointer to `engram migrate-state`, and its files are left untouched.
- **Convert older assistant and Git installations before refreshing them.** Run `engram migrate-state --dry-run --user` and then `engram migrate-state --apply --user`. Use `engram install --platform <name>`, `engram hook install`, `engram://` MCP resource URIs, and `ENGRAM_GATE=1` for the repository merge gate. The converter reports custom integration references for manual review.
- **Preserve protected project files during conversion.** Run `engram migrate-state --dry-run` to preview the migration. The converter recognizes current minified Studio refusal guards, preserves YAML with integrity fields, and keeps original project file and directory paths when pin coverage is uncertain.
- **Use the Engram package and command.** The deprecated CLI alias and the two forwarding packages have been retired from this repository. Install with `npm install @sentropic/engram`, run `engram --help`, and preview legacy project conversion with `engram migrate-state --dry-run`.
- **Use Engram names in TypeScript imports.** Update imports to `resolveEngramPaths`, `scanPortableEngramArtifacts`, `planLegacyOutputMigration`, `migrateLegacyOutput`, `createEngramMesh` and the corresponding Engram types. Read working paths from the `scratch` property of `resolveEngramPaths()`. Run `npx tsc --noEmit` in the consuming project after updating the imports.
- **Update Studio export imports.** The `LEGACY_BUNDLE_KEY` export was removed. Use `ENGRAM_BUNDLE_KEY` for the current offline bundle global.
- **Use the Engram Whisper model cache.** Audio transcription now uses the Engram cache by default. Set `ENGRAM_WHISPER_CACHE_DIR=/path/to/faster-whisper` before running `engram extract` to reuse an existing model cache.
- **Use Engram under the Apache License 2.0.** Earlier versions were released under MIT. Third-party code and data keep their own licences, listed in `NOTICE`.
- **Compare evaluation scores across paired clusters.** The new `@sentropic/engram/evaluation` entry provides precision, recall, F1, Clopper–Pearson intervals, paired cluster bootstrap comparisons, and a configurable acceptance rule. See [the evaluation guide](docs/evaluation.md).
- **Build ontology families on a bounded surface.** The new `@sentropic/engram/authoring` and `@sentropic/engram/authoring/xml` entries export the functions and types that ontology packages need, so they no longer reach into internal modules.
- **Admit fragrance proposals with signed reviews.** New commands check a directory of proposals, build a candidate without writing the head, sign it with the reviewer's Ed25519 key and admit the batch atomically. The `fragrance` 0.2.0 profile ships beside 0.1.0.
- **Encode handoff bundles from a corpus.** `@sentropic/engram/corpus` adds `encodeSessionHandoff` and `encodeDreamHandoff`, which return canonical bytes and their digest. It also adds `groundBackend`, which ties a documented default backend to the call that returns it, or says why it cannot.
- **Find the diagram intents contract in the package.** `contracts/diagram-intents-1.json`, which the registry has referenced since 0.29.2, now ships with it.
- **Follow the work that is not in this package yet.** The repository also gains third-party lineage registration, the `@sentropic/engram-ontologies` catalogue with draft change-management and client-sourcing editions, and a draft profile for presentations and videos.

## 0.36.0 (2026-12-20)

- **Describe manufactured objects with a draft profile.** `engram.manufactured/0.1.0` is registered as a draft. It covers parts and assemblies, bills of material with occurrences, configurations with one-of choices and effectivity dates, characteristics and requirements with UCUM units, and exact-decimal rollups that are never persisted. Direct values stay visible beside derived ones.
- **Plan assembly and control.** Interfaces, assembly operations with work centres, a control plan tied to requirements and characteristics, a manufacturing view kept apart from the design view, and annotations, each with closed diagnostics.
- **Cost a product from its offers.** Offers with preferred, lowest-price and envelope policies, explicit dated and sourced exchange rates, and parts plus labour totals under one cost basis. Lines that are not verified make the coverage partial.

## 0.35.0 (2026-12-20)

- **Search past sessions from memory search.** The memory search tool now reaches the session history through a journal port and a read port, with one step runner and a cancellation boundary. Results come from a pure projection, so nothing is written while searching.
- **Ask and correct session context through search.** `askSessionContextV1` projects an amendment request on the context gate without writing. Context amendments are accepted only on the memory search result envelope and committed on the note of that call: one version per note, idempotent replay, refused when the journal is off or capture is revoked.

## 0.34.0 (2026-12-19)

- **Exchange BPMN files with bpmn.io on the Sheet format.** `createSheetOntologyBrowser` on `@sentropic/engram/sheet-ontology/browser` now provides `projectBpmnXml`, `importBpmnSheet`, `exportBpmnSheet` and `exchangeBpmnSheet`. Import reads diagram layout (DI) with namespace awareness. Export writes DI XML as the exact inverse of that import. Exchange projects exactly and reaches a byte fixed point. Files written by bpmn.io import as expected: documentation without an id, diagram names, expanded call activities, `-0` coordinates and sub-process drill-down planes (BPMN 2.0.2 §12.2.3.2).
- **Read why a BPMN file is refused.** Semantic refusals carry closed reasons and diagnostic paths, including the tab in multi-tab files. The opt-in `completeDefaults` option writes the implied defaults out instead of refusing.
- **Judge evaluations with three new adapters.** J-CLASS judges classifications. J-ABSENCE judges absent facts and ships an unresolved registry. J-EQUIV judges equivalence with event-pair and field-value units. All judge adapters now share one helper that checks that text is well formed.
- **Give memory sessions their context.** The session context query now returns the scope, the ontologies and the mandate. An end-to-end proof replays a session journal from start to end.
- **Archive and evolve ontology matches in the studio.** An offline archive keeps a matching result with its inputs and decisions. An evolution graph shows how matches change between revisions.

## 0.33.0 (2026-12-18)

- **Exchange diagrams as Sheet format 0.2.0.** The public format `engram.sheet-diagram/0.2.0` is open for import, validation and explicit export through `importSheetTabsV2`, `exportSheetTabsV2` and `validateSheetTabsV2`, on Node and on `@sentropic/engram/sheet-ontology/browser`. It supports several views per tab and view positions. Ordinary export still writes 0.1.0. See `docs/sheet-format.md` to migrate.
- **Edit BPMN models as semantic sheets in the browser.** `createSheetOntologyBrowser` now provides `importSemanticSheet` and `exportSemanticSheet`, and refuses hostile options, external entities and comments.
- **Compare architecture states with TOGAF.** The neutral profile `engram.togaf/0.1.0` covers the four architecture domains, gap analysis between two states and closed diagnostic codes. It ships as a draft registry entry.
- **Match ontologies in the studio.** A mapping descriptor reads ordinary traceability tables with stable identifiers. Blocking keys propose candidate pairs. Scoring weighs each pair and calibrates it to evidence bands.
- **Replay review decisions.** Decisions are append-only and bound to evidence digests. Replay flags decisions whose evidence changed as stale, decisions whose pair is absent from the current candidates as orphaned, and contradictory decisions as conflicts. Revalidation recomputes the result instead of trusting the stored verdict.

## 0.32.0 (2026-12-18)

- **Export and import PowerPoint decks.** The public `@sentropic/engram/codecs` entry supports PPTX round trips. Codec request 0.2 pins a theme for the whole deck and plans slide breaks for text and diagrams.
- **Reproduce PowerPoint layouts.** Production builds pin the Office theme registry and shape definitions to published design-system releases, including `@sentropic/design-system-themes@0.23.0` and `@sentropic/diagram-canvas@0.32.0`.
- **Prepare Studio data for the design-system bridge.** Engram now supplies graph, scene and citation inputs for bridge contract v2 and validates ontology edits without a browser.
- **Build TypeScript declarations with the default Node.js heap.** Separate workers handle the largest entry points to reduce memory use in the shared worker.

## 0.31.0 (2026-12-17)

- **Search across linked ontologies.** The new `@sentropic/engram/linked` and `@sentropic/engram/linked/node` entry points support ranked search across an authorized set of ontologies, with evidence for each answer. SQLite and PostgreSQL adapters stage projections and read them in batches.
- **Verify Sparx model exchanges offline.** The bridge imports and exports ArchiMate Open Exchange Format (OEF) and XMI 2.5.1. Both paths were validated on files written by Enterprise Architect 17.1. Use `engram verify --against` to compare a model with its reference.
- **Prepare PowerPoint round trips.** The private PPTX codec now plans slide breaks, draws native shapes and connectors, applies pinned themes, and checks edited decks for changes and integrity issues.
- **Work with diagrams in the browser.** The new `@sentropic/engram/sheet-ontology/browser` entry point brings spreadsheet conversion to browser clients. The diagram pivot also supports reading and writing draw.io files.
- **Trace citations to their sources.** Versioned citation IDs and source-specific locators identify the supporting material. Citation checks can collect issues across a set and distinguish partial grounding.

## 0.30.0 (2026-12-12)

- **Hand a GraphLM corpus over offline.** The new `@sentropic/engram/corpus` subpath (ESM, CommonJS and types) exposes the writer and both verifiers, with `apache-arrow` as an optional peer. A headless CLI drives the producer, and `scripts/pack-corpus.mjs` packs a self-contained writer kit — lockfile, package cache, licences, schemas, Arrow profile and an inventory — that installs and writes a release without network, then delivers it with its receipts, frozen fragments, object pack, grader, replays and a reconciled handoff.
- **Verify a split against a published policy.** Split verification takes the consumer's boilerplate policy as exact bytes and binds its digest; sections the policy leaves without a source keep contamination verification reported as incomplete.
- **Plug diagram codecs into one contract.** The diagram pivot gains its codec port: a closed inventory of diagnostic codes, frozen request and result shapes, and exact method signatures, so format converters for the bijective diagram pivot can be written against a stable surface.

## 0.29.3 (2026-12-12)

- **Import the sheet ontology from the public subpath.** The ArchiMate-in-a-spreadsheet round trip is now reachable through `@sentropic/engram/sheet-ontology`: rows import into a diagram (S7a), workbook tabs are validated across views (S7b) and resolved through one shared semantic source tab (S7c), generated profile docs carry the `archimate@2` commonPatterns-led overlay (S8a/S8b), and the subpath pins YAML exactly to 2.9.0 with its own pinned fixture corpus (S9). Reserved relation-role names round-trip instead of being normalised away (S9p).
- **Produce a GraphLM Arrow v1 corpus.** The producer accounts for membership and coverage, writes deterministic shards, freezes an immutable manifest over them, and verifies the result twice: physically against the Arrow schema, logically against the corpus semantics. A corpus can therefore state what it contains and be checked on both the bytes and the meaning.
- **Pass the eval judge through one asynchronous port.** The execution port is async end to end, and the production judge port runs over `llm-mesh` with a judge run CLI beside it. A J-CITE bundle adapter ingests published judge evidence, and zero-egress tests bound what the judge path may reach.
- **Check `archi@2` cards with C1 rules.** `checkArchi2` carries the core A-rules and a shared iterative `partOf` walk for views and containers, with the supporting-set and arrow edge-class gate beside it. Declaration assembly, its profile pin and corpus land with the G0 draft record, payload and envelope; ownership gains a granularity and a qualified path, and cards gain a canonical key with footer derivability.
- **Hold task cards to their contract.** Tasks get the full card shape, a boundary-rule representation and an integrity check, on top of the card-stub baseline validated against the production trio.
- **Ground judge evidence and custody.** A read-only verifier replays judge-run evidence, closed parsers fix the tie-break and the run manifest, and budget plus custody rules bound a run. Agreement is reported through stratified audit and Cohen's kappa, intervals carry their weights, and the dataset manifest records its source pass, commitments and custody rows before a pre-registered sufficiency rule decides a missing field.

## 0.29.2 (2026-12-08)

- **Compose memory against the platform the qualification registry still carries.** The exact peer and development pin of `@sentropic/mcp-platform` moves from 0.4.3 to 0.4.4. It stays exact, never a range, and the peer stays optional, so hosts that inject the platform keep the boundary they already wire. Only post-publication qualification of 0.4.4 is frozen in the downstream registry; hosts pinned to 0.4.3 must move with this release, since an exact pin refuses to resolve otherwise.
- **Carry architecture cards through a sheet, end to end.** A portable sheet ontology now spans the whole round trip: frozen types, limits and a closed 28-code diagnostic list (S1); strict YAML cell parsing that splits over-long cells (S2a); an emitter that round-trips its output back through that parser, normalises `-0` and keeps YAML pinned to 2.9.0 (S2b); canonical YAML cell emission (S6); frozen native diagram profile pins with ragged-row and empty-cell refusal (S3a); a metamodel carriage and row parser, then metamodel row export with native rows (S3b1a/b); row classification and resolution (S3b2); and core metamodel gap diffs, followed by a metamodel diff with renames, projection and constraints (S4a/S4b). A typed attribute value codec (S5) sits under all of it, and S6 now exports a drawn diagram to sheet rows.
- **Model ArchiMate cards, relations and ownership.** The `archi@2` metamodel grew from an empty shell to a governed card model: a closed diagnostic code inventory (C0); commons and application cards, then container kinds system, repository and package, then the remaining kinds (K1, K2a, K2b); the full relation set with its 151-triple matrix (R1), verb tables for relations 1–14 and 15–30 (V1a/V1b), a positive witness fixture and refusal fixtures for the two rejected dossiers (F1/F2), a diagram-intents catalog with its pin (I1), and a check for drawn kinds and duplicates in a view (W1a). Ownership resolution lands in three lots: the owning repository of an element (O1a), ownership scope defects coded 3 and 4 (O1b), and ownership discriminators (O1c).
- **Validate citations against a published contract.** The citation validator reached spec v0.3.5 and now publishes what a downstream implementation can pin: shared `validator-contract` vectors (106 of them, E5c2) replayed through a three-phase conformance harness (E5c1), an immutability check enforced from protected base code in CI (E5d1/E5d2), and a sealed half that replays ledgers in their originating context (E5b1). Evidence is grounded on SHA-256 verified snapshots, with converted-source provenance recorded before any read (E4b/E4c1), deterministic AST prefix boundaries under the snapshot tail cap and a source-wide cap backed by a verified evidence proof (E4c2a/E4c2b). Ledgers resume read-only across historical bundles and fail closed rather than rewind a newer trusted human decision, with a k+1 AI update proposal (E5b2). Startup capture, audit and mission load into the AI envelope, and startup results adapt into entity slots (E6a1/E6a2); per-half verdicts, JSON-LD and a summary export behind the m1 lock (E7a); two LLM judges yield an effective verdict (E7c); and a canonical ledger re-ingests with recompute-compare (E7d). Corpus sources and fragments gained typed rows with commit provenance and pinned refusals, plus an Arrow physical schema over a lazily loaded host (P09/P10/P12).
- **Pin eval judge types.** The engram eval method publishes judge types, the maker map and a v0.3.5 judge key, so a judge set can be named and compared without re-describing its shape.
- **Review a release record that matches what shipped.** The `engram-live` `0.2.0-pre.1` integrity record in the operations notes now carries the values measured from the published tarball (125 entries, integrity, shasum, tarball sha256, dist-tags at publication).
- **Plan the neutral session entry.** A new row in the session-journal plan schedules the neutral session entry on the row-18 kernel, so the session-front routes no longer wait for the external chat-mesh lots.

## 0.29.1 (2026-12-05)

`0.29.0` was tagged but never published on npm: its publish job ran on a shallow checkout and failed. `0.29.1` is the first npm release of the `0.29` line. It includes everything listed under `0.29.0` below, plus the following changes.

- **Ground citations on one HTML projection.** Scrap capture and citation grounding now share a single pure parse5 7.3.0 projector that yields `engram.html.plainText` v1 and `engram.html.sanitized` v1 from one decode and parse. The shared `html-projection.v1.json` vectors are the contract consumed by the cited-source viewer. The citation validator spec moves to v0.3.3 to pin this projection.
- **Reduce field-level judgements and exchange validator bundles.** As follow-ups to E1, the field-value reducer withholds trust when a field schema pin or name does not match, maps confirm to anchored and correct to known-error, and pairs blind judgements; the JSON-LD export emits `oa:describing` field values (E2). Typed validators for the citation validator bundle manifest and bulk payload compute deterministic RFC 8785 digests (E3a).
- **Serve cited sources safely.** Every `/sources/*` response from the studio carries `nosniff`. HTML, XHTML, SVG and DOCX sources are sandboxed by CSP and served as attachments based on the resolved file, and a request above the graph size cap gets a 413 before any read (E-S).
- **Admit corpus fragments with their provenance.** Versioned fragments with producer pin verification and AST and semantic payloads are admitted into the corpus (P08a), and fragment input now goes through typed citation and provenance records (P08b).
- **Project graphs into spreadsheets.** A deterministic Entities and Relations table projection of `engram-graph/2` applies the graph size guard, memory freshness and source-overwrite checks.
- **Publish from a full checkout.** The publish job fetches the full history, so the ontology guardian replay tests run by `prepublishOnly` can archive their pinned baseline commit.

## 0.29.0 (2026-12-03)

- **Upgrade note — memory MCP calls now need an access boundary (breaking for hosts).** `McpMemoryProvider` refuses every memory tool with `UNAUTHORIZED` unless the host injects `accessBoundary` (`MemoryAccessBoundaryV1`: `authenticate` and `checkTrackWrite`). Reads pass when the authenticated workspace scope equals the bound scope or the mandate carries `memory:read`. Writes require a verified h2a mandate covering the binding (instance, scope, digest, signatures, expiry) with `memory:capture`, `memory:admit` or `memory:lifecycle`, and `checkTrackWrite` must return `clear`. Hosts upgrading from 0.28.x must wire their mandate verifier and Track guard before calling memory tools.
- **Record session activity and resume with bounded context.** Session-front contracts provide typed, idempotent intake for session events, durable receipts, and extraction batches. Hosts can opt into the journal, request a full view or a diff, resume from a watermark after compaction, and amend context through a gate. Mandate and Track guards govern context access. Read-only delivery, the journal's disclosure rule, deny-lists, PII screening, pseudonyms, and retention controls govern which content can leave the workspace.
- **Compose memory with fewer dependencies and clearer handoffs.** Provider SDK use is isolated from shared memory entry points, and llm-mesh is an optional peer. The MCP platform is pinned to 0.4.3 with a locked consumer. The v2 memory profile has validated schemas, a wire codec, canonical digests and provider bindings. Session extraction and the shadow journal attach their results to the originating activity. The two-tier shadow engine proposes permanent facts, routes promotion or forgetting, and can hand work off to dreaming, with Track retaining acceptance authority.
- **Build and govern lineage extensions.** Validate and compose v1 metamodels with SemVer checks. A signed lineage registry can project graph templates, and the h2a lineage provides registration rules, proactive role analysis and readiness signals, a harness decision ledger and overlay serialization, and a public rules slice. Replay evidence now includes Muse, and the implementation plans document the journal, NER qualification, and the internal writer handoff.
- **Inspect live Git changes with reproducible evidence.** Typed batches, reason anchors, generation correlation, completion controls and fencing keep snapshots attributable. The production read pipeline reports per-unit errors, reuses extraction across refreshes, records whole-file deletion, and keeps observation timestamps stable for unchanged inputs. The neutral live package adds a derived worktree graph, reusable committed-history and local-state capabilities, and explicit scheduling and producer boundaries, with separate packaging and release checks. Continuation scoring covers 20 cases with a deterministic baseline-cap timeout.
- **Validate and exchange data models.** The G0 profile checks domains, keys, foreign-key and stored edges, column protection, scope and residency, ownership and retention, storage and bytes, registry closure and cross-model compatibility. Replay receipts and companion publication support verification through the public export. ArchiMate users gain an M1 reference pair and `engram archi check` and `engram archi fmt`. BPMN users gain the bpmn@2 profile, semantic validation and lowering, XML normalization and round-trip checks, and explicit X-7 cells.
- **Capture extractable web evidence and compare annotators.** Bounded scraping keeps input lines, normalizes scheme-less URLs, and verifies quotations after decoding HTML character references. It supports multi-value fields, price currency and status, retries, reasoning budgets and cost records, browser and assistant answer imports with optional receipts, and mesh seats with Claude and Muse updates. Blind convergence can compare one annotator across grouped runs and counts only annotators who answered, with explicit diagnostics when no seat is usable.
- **Audit annotation trust and citation quality.** A closed, typed annotation-act profile with protected selection and veto, lifecycle replay, trust reduction and duplicate-aware reverts supports evaluation pairs, roles, reports, a conformance corpus and JSON-LD export. Citation validation now handles field values and the Web Annotation motivation for field-level claims. The ontology studio and qualification specs document data-port, licensing, and evaluation contracts.
- **Compare benchmark runs and build reproducible GraphLM corpora.** Benchmark tooling validates score and campaign inputs, aligns records, accounts for interrupted runs, currency and seats, and reports uncertainty, precision–recall, F1 and cost in charts and a combined sheet. GraphLM projections pin contract assets and fixture identity, split source bytes during preflight, and preserve byte evidence and source occurrences.
- **Make release checks repeatable.** Builds leave tracked inputs alone and compile the memory workspace before the server. Release tooling validates stable versions, supports explicit dist-tags and verifies installed tarballs. The cross-spawn security update, executable-context guard against Python, and commit and PR metadata checks strengthen build and release hygiene.

## 0.28.0 (2026-11-14)

- **Multi-links: every distinct relation between two elements is kept.** Each directed `(source, target, relation)` assertion has its own link; repeating it unions a verbatim observation set instead of overwriting it. Parallel and reciprocal relations survive build, merge, watcher and serialization (`graph_format: "engram-graph/2"`, `multigraph: true`).
- **One-way door: upgrade every writer together.** Upgrade the runtime, the Git merge driver and installed skill copies together on every branch that exchanges graph files; an older writer can collapse parallel links when rewriting a v2 file. Keep a backup before the first v2 write. Legacy graphs still load.
- **`degree`, `edgeCount` and legacy incidence.** `degree` counts distinct neighbours; `edgeCount` counts incident links (a self-loop once); QA degree thresholds keep legacy endpoint incidence.
- **Rebuild persisted layout degrees** on the next replace-mode PostgreSQL push; append and merge pushes do not rewrite them.
- **Non-finite evidence is refused before mutation** (`NaN`, `±Infinity`, `1e400`), including watcher replay: a refused batch leaves the graph untouched.
- **Captured locators persist verbatim**, and direct and batch intake capture the same observation for the same context.
- **Legacy rows without `confidence` stay without it**; no `EXTRACTED` observation is invented.
- **Temporal slices refuse unknown graph formats** before any write, `--force` included.
- **Spanner and Neo4j mirrors keep derived scalars only** and report « observations not persisted » with the affected edge count.
- **SQLite/PostgreSQL append capability version 2** (`evidenceUnion: true`): same-key appends union observations transactionally.
- Measured on this repository: links +0.14 % with no missing assertion; at most 18 observations per link (P99 2); graph bytes +28.7 %.

## 0.27.0 (2026-11-13)

- **Registry records are never merged by label.** `deduplicateByLabel` no longer merges two nodes whose registry identities (`registry_record_id`, `registry_id`, `registry_partition`) are both present and differ, so registry-backed ontologies keep every record.
- **App-context profile (`app-context@1`).** A validated ontology profile linking specs, Track items, data model, screens and components, with injective tuple node ids, a project-config `app_context` block and a G0 registry entry whose pins derive from the profile file.
- **ArchiMate mapping tables (P-6)** for reversible archi exports.
- **Multi-links red acceptance tests** pin the target behaviour for keeping every link between the same two elements; no behaviour change.
- **Neutral names.** Client and program names are removed from the code, fixtures and documentation; content-addressed fixtures are re-pinned.

## 0.26.0 (2026-11-08)

- **Archi carrier for reversible exports (P-4, `engram.archi-carrier/1`).** `encodeArchiCarrier`, `decodeArchiCarrier` and `checkArchiCarrier` on the zero-dependency `@sentropic/engram/archi-mermaid` subpath: one universal frame carries the canonical strict Mermaid text with its sha256, view and fold state inside a host export (SVG, draw.io, PlantUML); decode re-checks canonical form and survives the specified host re-wraps; check yields `carrier-digest-mismatch` or `export-stale` against the committed text. `ARCHI_DIAGNOSTIC_CODES` now lists 37 codes. Host slots and visible drift stay with the design-system exporters.

## 0.25.0 (2026-11-08)

- **Architecture ingestion (archi@1 lot 4).** `ingestArchitecture` reads the committed architecture at one commit through `git show`, runs the closed shapes, the I-JSON reader and the fail-closed acceptance stages, and writes the canonical records and the `ArchiAcceptance` envelope atomically (`createGitReadAt`, `createAtomicArchiWriter`), on `@sentropic/engram/archi`.
- **Strict Mermaid source ingestion (lot 5).** A repository can commit only `.engram/architecture/architecture.mmd`: it is parsed with `parseArchiMermaid` in canonical mode, its bytes are pinned as `textDigest` next to `documentPin`, and re-ingesting unchanged text is idempotent. JSON-only repositories keep working during the transition.
- **Design-system exports.** `VIEW_SCHEMA_V2_PIN` and `canonicalBytes` (RFC 8785) on `@sentropic/engram/archi`.

## 0.24.0 (2026-11-07)

- **Extraction toolkit, domain-agnostic (train 0.24.0, four lots).** `@sentropic/engram/profile-bundle`: `bundleProfile`, `checkProfileCompatibility` and `computeRegistryRecordsDigest` for any ontology profile (the consumer profile stays in its own repository); citations at merge (`mergeExtractionsWithCitations`, with conflict reporting); the extraction cache and coverage registry (`getOrExtract`); and the headless extraction batch (`runHeadlessExtractionBatch`, exit codes 0/64/65/75, receipts, a golden guard on `EXTRACTION_SEMANTICS_VERSION`), all on `@sentropic/engram/extraction-batch`.
- **Architecture cards (archi@1, archi-cards@1).** The DS re-pin to the fold-capable diagram-core, the archi@1 profile with `checkArchi`, and the archi-cards@1 projection with fold summaries and line measurement, published as `@sentropic/engram/archi`.
- **Strict annotated Mermaid codec.** `engram.archi-mermaid/1` (`parseArchiMermaid`, `printArchiMermaid`, `formatArchiMermaid`), a byte-exact bijection with the canonical archi JSON, on the zero-dependency subpath `@sentropic/engram/archi-mermaid`.

## 0.23.2 (2026-11-07)

- **hono 4.13.17 and @hono/node-server 2.1.6 (security).** Pinned through overrides, with a single copy of each: GHSA-jpvv-r467-5p4w (a backslash parsed as a path separator bypasses path-based access control), GHSA-7v5p-43qr-wch5 and GHSA-qv5m-9pm6-hqp3 (node-server WebSocket), and GHSA-h7mg-cq63-vhpq with the mount/csrf advisories (hono RegExpRouter skipping wildcard middleware). Both are transitive through the MCP SDK and mcp-platform; no engram code change.

## 0.23.1 (2026-10-31)

- **officeparser becomes an optional peer dependency (security).** npm never applies a package's `overrides` for its consumers, so the real vulnerable `pdfjs-dist` reached every consumer through officeparser's dependency tree. Consumers now do not install officeparser at all unless they opt in; the dev tree keeps the devDependency and the `pdfjs-dist`/`tesseract.js` stub overrides so tests and the bundle build stay unchanged. A missing officeparser now yields the typed `OFFICE_EXTRACTION_UNAVAILABLE` outcome (`office extraction unavailable: install officeparser`) with no crash; .docx/.xlsx/.pptx extraction is unchanged when it is present.
- **csv-parse 7.0.3 (security).** Closes the moderate prototype-replacement advisory (`Prototype replacement still reachable via columns path`, fixed in 7.0.2). The 7.0.0 changelog declares no breaking changes; the single call site (registry CSV loading) is unchanged and the CSV tests stay green.
- **Non-breaking `npm audit fix --omit=dev`.** Bumps the remaining runtime advisories inside their declared ranges (AI SDK transitive deps, express 4.x line, `ws`, `nanoid`, `qs`). `npm audit --omit=dev` now reports no findings; no audit allow-lists or ignores were added.

## 0.23.0 (2026-10-30)

- **F3 host-storage closure exports (additive).** `@sentropic/engram/mcp-memory` now re-exports the existing frozen host-storage profile (`ENGRAM_MEMORY_HOST_STORAGE_PROFILE_V1`, `MemoryHostStorageProfileV1`) and the closed receipts contract (`MEMORY_HOST_STORAGE_RECEIPTS_V1_SCHEMA`, `validateMemoryHostStorageReceiptsV1`, `MemoryHostStorageReceiptsV1`) from `src/mcp/memory/topology.ts` and `src/mcp/memory/receipts.ts`. Pure side-effect-free re-exports; no new receipt field, no new subpath, no frozen-byte change (SQLite plan co-sign condition F3).
- **PW4 public compiled-plan builder with staged activation.** New `createManifestMemoryDispatchPlanV1(options?)` (plus `ManifestMemoryDispatchPlanOptionsV1`) on `@sentropic/engram/mcp-memory`: a pure, synchronous, store-free builder producing a validated, frozen `McpMemoryDispatchPlanV1` from the frozen provider manifest, so `createEngramMemoryProviderV1` can be activated — and its adapter then bound into the broker compiled dispatch — before any registry compile exists. Throws at construction on source-id, provider-identity, tool-list, scope/claim or gate drift from the frozen L0 contract.

## 0.22.1 (2026-10-30)

- ships the engram-memory usage skill for the MCP memory tools (`skills/engram-memory/SKILL.md`, packed via `files`).

## 0.22.0 (2026-10-26)

- **Optional memory MCP adapter (L4 candidate, disabled by default, pending L5 qualification).** Adds the optional `./mcp-memory` and `./registry/*` entries (`./registry/manifest`, `./registry/definitions`) over the frozen L3 memory tools. The adapter is disabled by default: no provider is loaded, no store is opened and no tool is served until a host injects its references and enables the entry. This is the L4 candidate build; qualification of the exact published bytes stays pending L5.

## 0.21.3 (2026-10-28)

- **Neutral atomic unit carries intentHash (producer contract, binding §5.3 rule 5).** `NeutralAtomicUnit` gains the additive readonly field `intentHash`, filled by Engram on every unit passed to `transaction.apply` — computed exactly as the existing replay formula (JCS over the append ids and the updates), with the hash preimage never including the field itself. Hosts persist it with the idempotency entry and return it byte for byte as `NeutralIdempotencyEntry.intentHash` instead of recomputing it; host-side recomputation is removed from the reference port and the tarball acceptance double.

## 0.21.2 (2026-10-25)

- **Dropped Ollama backend (owner decision 2026-10-25, security).** Removes the `ollama-ai-provider` dependency, which pinned `@ai-sdk/provider-utils` 2.x and its zod 3 line (GHSA-mrhx-c7xc-m3w5, high). The `ollama` direct backend is refused with the standard `--backend must be one of …` error; `@sentropic/llm-mesh` has no Ollama provider, so nothing replaces it. `validateOllamaBaseUrl` and its tests are removed with the backend.
- **Legacy normalizer fingerprints accepted on read (owner and consumer agreement 2026-10-25).** Descriptors persisted by v0.18.0 under the earlier contract name now compile when their bytes are unchanged; a real module byte change is still refused. Writers keep emitting only `engram_entity_normalizer_v1`.
- **Forwarding package.** The forwarding shim for the earlier package name is bumped to 0.19.2 and pins `@sentropic/engram@0.21.2`. It now forwards the full consumer surface: an `exports` map for `.` (`types`, `import`, `require`) and `./llm-mesh` (`types`, `import`), backed by `index.mjs`/`index.d.ts`/`llm-mesh.mjs`/`llm-mesh.d.ts` re-exports. It is published separately, not by the tag workflow.
- **zod 4 floor.** Engram now depends on `zod@^4.6.6`, so the installed production tree resolves zod 4 for every consumer (AI SDK, MCP SDK, zod-to-json-schema, Mistral).

## 0.21.1 (2026-10-21)

- **Host-owned database drivers.** `pg`, `pgvector`, `neo4j-driver` and `@google-cloud/spanner` are no longer installed with engram. Per the owner decision of 2026-10-20 ("Tout passer par l'hôte"), hosts provide database drivers through `deps.driverModule`; DB stores refuse with `HOST_DRIVER_REQUIRED` otherwise. Drivers used by the live database test suites remain development dependencies only.

## 0.21.0 (2026-10-19)

First publication of the engram time-reference contract (velocity and CI/CD durations, D1-C) as the `@sentropic/engram/time-reference` subpath export. No new package, service, MCP tool or CLI verb; `.`, `./llm-mesh` and `./memory-tools` keep their exact shapes and the six frozen memory tools gain no field.

- **Closed versioned DTOs.** The section 6 records (collection manifest, pull-request timing, final-head CI checks, fingerprinted cohorts, quantile sets with exact `nEff` ratios, series/estimates/budgets, per-target delivery milestones, qualified installation receipts, review waves and round totals, figure provenance, committed export envelope) validate as closed recursive schemas; undeclared fields fail at every depth.
- **Quantile primitives.** `nearest-rank/1` and `weighted-ecdf/1` as pure functions with exact decimal arithmetic, effective tail-support thresholds and required tail qualifications.
- **Export binding and regeneration.** Committed exports bind `serviceRevision` and the `repo-knowledge@1` pin, authenticate samples against the pinned snapshot digest, recompute every published figure and maximum, and carry exactly one matching provenance record per figure.
- **Contract artifacts.** `profiles/repo-knowledge/1/` publishes `profile.json`, `timing.schema.json`, `engram-mapping.json` and `manifest.json`; `src/repo-knowledge-contract.ts` stays the addressable export/validation entrypoint.

The `0.20.x` line receives no time-reference export, type, schema or behaviour.

Public canonical memory substrate over the injected neutral module-storage contract (stage A only).

- **New entry `./memory-substrate`.** Exports exactly `createMemoryPortV2`, the provisional `openModuleStorageCanonicalMemoryStoreV1`, and the 63 closed contract names (62 existing plus `ModuleStorageMemoryStoreOptionsV1`). Importing it opens nothing, acquires nothing, and resolves no driver: the constructor consumes a host-provisioned neutral handle for module `engram-memory`, binds it under one authoritative tenant/workspace scope, acquires the canonical-instance fence before any operation, and implements `CanonicalMemoryStorePort` (dense cursor, hash chain, K7 cursor-independent revision, atomic effect plus original replay, receipts, checkpoints). No cluster-mesh import, no `better-sqlite3`/`fs-ext`/`pg`/`.node` in the published closure of any entry (guarded by tests that fail otherwise).
- **Host-injected database drivers (owner decision, 2026-10-20).** Engram loads no database driver itself. Every DB store and its CLI paths (`store push/status`, `recall`, `skill-runtime push-neo4j`, `pushToNeo4j`) require a host-injected driver; otherwise they refuse with `HOST_DRIVER_REQUIRED`.
- **Reference in-memory port for tests.** A deterministic test-only backend plus the stage A acceptance suite (composition refusals, canonical trace and replay, fault-injected atomicity, fence loss latch, codec conservation, scope refusals, u64 decimal exactness, logical backup). Durable cluster-mesh backend qualification (sentropic #704) stays `unverified`.
- **Not production storage.** The private SQL openers stay out of this entry; multiprocess exclusion and durable crash behavior are backend qualifications for later. The constructor name stays provisional until the binding is co-signed.

## 0.20.0 (2026-10-18)

First Engram memory release (option B: no MCP adapter — L4 ships in a later release). Memory tools are disabled by default; every mutation refuses `CAPABILITY_UNAVAILABLE` until a host injects its reservation, audit, policy, confirmation, key-custody and coverage ports.

- **Memory contracts (MCP-L0).** Freezes the six tool contracts (`engram_memory_search`, `engram_memory_get`, `engram_memory_capture`, `engram_memory_request_admission`, `engram_memory_withdraw`, `engram_memory_forget`) with closed input/output JSON Schemas, a total error mapping table, host retention/reconciliation/provenance/confirmation/idempotency policy contracts, and additive neutral `RedactedMemoryRecordV2` / `MemoryRecallPortV3` / `MemoryReadPortV1` substrate declarations. Only types and schemas ship as non-executable contracts; no MCP export, provider, loader or registry entry is delivered.
- **Memory reads (MCP-L1).** Pure scoped current-read facets plus guarded in-process `search`/`get` tools: host-owned authentication and per-tool authorization on every call, host-managed random pagination handles with byte-reserved envelopes, and `CAPABILITY_UNAVAILABLE` whenever the recall/read ports are absent. Importing the module activates nothing.
- **Memory writes (MCP-L2).** Disabled-by-default in-process capture/admission/withdraw/forget tools with bound confirmation digests: file-backed reference durable host ports over the existing SQLite store for qualification, persisted retention reuse on retry, durable admission replay proof recovered after restart, canonical-outcome recovery before first-effect guards, same-scope tombstoned recapture routed to `pending_adjudication`, and a host-signed migration exclusion ledger (`MIGRATION_LEDGER_INVALID` on unsigned, altered or untrusted ledgers; the package stores no signing keys).
- **Filtered memory projection into the graph (MCP-L3, restored D10).** `graph.json` stays a bounded current projection that may carry filtered memory envelopes alongside code: pure projection assembly with freshness gate, edge-aware byte ceiling measured on graph JSON encoding, stale-edge and shrink guards, and oversized rows refused before export.
- **Projection invalidation and tombstones (X2).** Authorized `invalidateProjections` cascade with serialized calls, minimum-coverage target, apply-time tombstone settlement, retroactive tombstone re-emission so an older cursor never resurrects a forgotten record, and two-phase invisible replay so an interrupted call converges surfaces without certifying success.
- **Store signals.** `OperationalCapabilityReceiptV1` carries informational `multiply_linked` when the SQLite inode has more than one hard link; the fenced store still refuses to open such a file.
- **Continuous git indexing, read side.** Pinned line attribution from authorized retained Git objects (explicit, canonical blame options; non-UTF-8 author identity preserved; object reads batched over the target ancestry), retained symbol correspondence evidence and history, and twenty pinned independent read-side investigation oracles verified offline in shallow clones.

## 0.19.1 (2026-10-04)

- **Published graph renderer.** Depends on the published `@sentropic/graph` 0.3.0 instead of the local copy (#341). The renderer is published from the Sent Tech design system; engram no longer carries `packages/graph`, and the studio and tests resolve the npm package.
- **Fenced SQLite store: refuse a multiply-linked database file.** Opening the fenced store now fails with `CAPABILITY_UNAVAILABLE` when the database inode has more than one hard link (for example after `cp -al` on the live volume), because SQLite derives its `-wal`/`-shm` sidecars from the path and two names would mean two sidecar sets. The check runs at open, not per operation; the operator message names the remediation (#338).
- **Forwarding package.** The forwarding shim for the earlier package name is bumped to 0.19.1 and pins `@sentropic/engram@0.19.1`. It is published separately, not by the tag workflow.

## 0.19.0 (2026-09-24)

- **Engram rename (clean break).** Product and CLI are now Engram (`@sentropic/engram`, bin `engram`), repositioned as an agent memory substrate. The earlier package is deprecated and its line is archived.
- **Back-compat aliases.** The earlier command, environment variables, state directory, configuration file, schema ids, database tables and Studio bundle global remain accepted via aliases with deprecation warnings, kept for at least two minor versions or 12 months from this release. Migration: prefer `engram`, `ENGRAM_*`, `.engram/` for all new work.
- **Memory package rename.** The memory package is now `engram-memory`; memory contracts ship as `@engram/memory-contracts`.
- **Repository rename.** The repository is now `rhanka/engram` (GitHub redirects the earlier name). GitHub Pages moved to `https://rhanka.github.io/engram/` with no redirect from the earlier Pages URL.
- **Forwarding package.** Version 0.19.0 of the earlier package is a deprecated forwarding shim that installs and re-exports `@sentropic/engram@0.19.0`; install `@sentropic/engram` instead.

## 0.18.0 (2026-09-13)

- **Routed LLM mesh integration.** Engram can construct an owner-bound `@sentropic/llm-mesh` runtime, adapt it to the shared `TextJsonGenerationClient`, and classify transport, provider, rate-limit, authentication, request, and cancellation failures for bounded candidate fallback. Consumer-owned response validation now runs before route completion, so malformed JSON records a failed attempt and can fall back instead of crediting the route as healthy.
- **ESM-only mesh entry point.** Mesh values (`createEngramMesh`, `meshTextJsonClient`, `classifyRouteFailure`, `textClientToCallLlm`) and option types (`CreateEngramMeshOptions`, `MeshTextJsonClientOptions`) ship from `@sentropic/engram/llm-mesh` with real declarations. The package root no longer imports the ESM-only mesh dependency, preserving `require("@sentropic/engram")`; the mesh subpath intentionally has no CommonJS `require` condition.
- **One text-JSON client seam, with stage identity preserved.** Semantic extraction accepts an injected text client, and the public shared finalizer exposes distinct `labelTextClient` and `descriptionTextClient` inputs. A description-only client can never receive community-label prompts.
- **Direct output caps are honored per call.** `TextJsonGenerationInput.maxOutputTokens` overrides the direct client's construction default and rejects invalid per-call caps before generation. Invalid `ENGRAM_MAX_OUTPUT_TOKENS` environment values continue to be ignored.
- **BREAKING — remove `llm_execution.mesh.adapter`.** The key never resolved against an adapter registry and is now rejected instead of silently ignored. Migration: remove `llm_execution.mesh.adapter`, construct the mesh explicitly with `createEngramMesh(...)`, wrap it with `meshTextJsonClient(...)`, and inject that client into the intended text-JSON stage.

## 0.17.2 (2026-06-24)

- **Mistral OCR v4 default.** Bumps `mistral-ocr` to `^0.1.3` and pins Engram's default PDF OCR model to `mistral-ocr-4-0` instead of the moving `mistral-ocr-latest` alias. `ENGRAM_PDF_OCR_MODEL` still overrides the model when needed.
- **Bounded MCP parity responses.** `get_neighbors` and `get_community` now accept a `token_budget` (default 2,000), truncate only at line boundaries, and report shown/omitted counts plus narrowing hints. Traversal output uses the same honest truncation, while edge output preserves relation-site `source_file` and `source_location` provenance when available.
- **Embedding-provider neutrality guard.** Vector storage remains behind the injected `EmbeddingProvider` contract, with a repository guard preventing direct provider SDK or LLM gateway imports. A mesh adapter remains deliberately deferred until `@sentropic/llm-mesh` or its gateway publishes a versioned embedding request/response and error contract.
- **Auditable upstream intake.** WP6 records source-locked adopt/defer/reject decisions for Python Engram, CodeReviewGraph, and Repowise in `SPEC_EVOL_WP6_PLATFORM_PARITY` and `UPSTREAM_GAP.md`; broad source ports remain deferred in favor of evidence-backed TypeScript increments.

## 0.17.1 (2026-06-23)

- **SKILL — `engram cite`.** The skill workflow (all 10 variants) now documents `engram cite` in the Step-5 enrichment step (run before studio/wiki export for grounded `node.citations[]`; heuristic + no-key by default, `--mode heuristic|assistant|api`, anti-hallucination; symmetric to `describe`/`label`). Docs-only.

## 0.17.0 (2026-06-23)

- **`engram cite` — citation grounding (new producer command).** Scans a corpus and populates `node.citations[]` `{quote, source_file, source_location}` per entity — symmetric to `describe`/`label` (alias `ground-citations`). **Heuristic-first, no API key by default** (`--mode heuristic|assistant|api`); LLM-assisted modes are opt-in and gated by the same structural anti-hallucination invariant — every emitted `quote` is a verified verbatim substring of the source. Modality-aware (OCR-markdown sections + page resolution, plain-text), unions with existing citations (never clobbers the exhaustive `citations.json` tail), reuses the 0.14.0 citation tiering. Opt-in (not auto-run). Verified on a real corpus: 792/876 nodes grounded, 2854/2854 quotes verbatim, zero hallucinations, zero API calls.
- **`OntologyCitation` contract.** Promoted `quote?`, `confidence?`, `source_location?` to first-class optional fields — additive, backward-compatible (already de-facto present on the sibling evidence record and consumed by the studio); reverses the old SPEC_CITATIONS "no quote" non-goal. Storage/tiering unchanged.
- **Renderer regression coverage.** Expanded the graph renderer's golden pixel oracle from a smoke subset to comprehensive non-regression coverage (per-type shapes, labelled/recon boxes + the pixel-fit label ellipsis, community colours, node borders, edges, selection) — test-only, no renderer change.

## 0.16.0 (2026-06-23)

- **Studio group-by (B2).** Per-item group-by checkboxes on every groupable row (ontology Domain / Sub-domain / Type and communities) with tri-state bulk buttons ("Group all to: Domain / Sub-domain / Type" + scoped "Ungroup all") and nesting absorption — DS-native, no horizontal overflow.
- **Single-file offline studio fix.** `engram studio export --full-offline` / `--single-file` again produces a real, self-contained `studio.html`: the build dependency guard now restores `vite-plugin-singlefile` (its absence had silently no-op'd the single-file build).
- **Per-source description & label language.** `--description-lang auto|fr|en|…` on `describe`/`update` and `--label-lang` on `label`/`update`; the language is detected per source/node and injected into every prompt (assistant-batch and direct paths) so a single-language corpus stays in that language. LLM-free deterministic detector; default `auto` = the source's language.
- **Graph label fit.** Box labels on the main graph are pixel-fitted to a capped width with a glyph-aware ellipsis (no more overflow); character hubs render as labelled boxes.
- **De-orphan topology.** Orphan nodes now join the giant connected component through a high-degree work node — no 2-node islands, no synthetic hub-spoke stars.
- **Studio right-rail polish.** The entity-detail panel wraps long source paths / quotes (no horizontal clipping) and scrolls inside its own column, consistent with the left rail.
- **Description-coverage signal + rationale fallback.** Studio / wiki export warns when description coverage is ~0% (pointing to `engram describe`), and falls back to a node's `rationale` as a clearly-marked provisional description so the studio is never empty when the data already exists.
- **Agent-stats project/conversation graph (`engram agent-stats project-graph`).** Builds a rename-aware engram `graph.json` from agent-stats session facts — nodes = project / repo / agent / session / branch / commit; edges = `belongs-to`, `rename-lineage`, `worked-in`, `conducted-by`, `touched-branch`, `produced`, `derived-from` (codex sub-agent lineage). The headline feature is **rename reconciliation**: a project that was renamed/moved on disk (e.g. `~/src/sentropic` → `~/src/engram`) fragments into several cwd-path identities (agent-stats keys repo membership off the path, not the git remote); a `ProjectIdentity` (canonical id + ordered path/remote aliases) collapses those incarnations into ONE project node, chains them with `rename-lineage` edges, and rolls every session up to the single project. `--studio` exports a renderable static studio next to the graph (pinned force-layout positions). Stable schema `engram.agent-stats.project-graph/v1`. Defaults to the sentropic→engram lineage; `--config <identity.json>` for any project.

### Agent stats — `engram agent-stats` (shipped 0.10.1 + 0.13.1)

Retroactive note: the agent-stats subsystem shipped incrementally without its own changelog line. It indexes agentic-CLI conversation transcripts already on disk (Claude, Codex, agy/Antigravity) and attributes branches/commits/work-packages to agent *sessions* by ranked evidence (commit-sha printed in tool output > Codex thread-ids > h2a registry > worktree×branch×time-window > PR-merge), because git authorship is uniform and uninformative here. Re-derivable store at `.engram/agents/facts.jsonl`; anonymized citation excerpts as evidence. Surface: `engram agent-stats` (per-agent table), `agent-stats report`, `agent-stats sync`, `agent-stats sessions`, `agent-stats wp <trackItemId>`; stable `engram.agent-stats/v1` + `engram.agent-stats.sessions/v1` schemas. MVP through Phase 1.5 (transcript parsing, evidence attribution, Track-WP join, privacy/correctness fixes — PRs #129/#130/#133/#134/#135) landed in **0.10.1**; Phase 2 (versioned JSON, agy/Gemini parser parity, `report` command, committer-precedence, attribution-quality tests — PR #142) landed in **0.13.1**.

## 0.15.0 (2026-06-19)

**BREAKING** — Removed the legacy vis-network `graph.html` output and all of its code (the `export html` command, the `--html` / `--no-viz` flags, `toHtml` / `buildGraphHtml`, the `outputs.write_html` config knob). The visual output is now a **static Ontology Studio export**: the default pipeline writes `.engram/studio/`, and the new `engram studio export <out>` command produces a self-contained static studio (SPA + data JSONs with force-layout positions) that opens with any static file server. Existing projects migrate automatically — a stale legacy graph viz is deleted on the next run. All skill variants were rewritten to point to the studio export.

## 0.14.0 (2026-06-13)

Exhaustive per-entity citations with tiered lazy storage and a corpus-type-aware citation policy — on by default, no API key required.

- **Exhaustive citation capture — true `citation_count`.** Every entity now accumulates *all* of its supporting source spans across extraction, reconciliation, and merge. Duplicate-entity citations are unioned at every assembly/merge boundary (standalone `merge-semantic`/`merge-extraction`, `finalize-update`, and the git merge-driver — which now unions node citations instead of last-write-wins), so re-runs and concurrent branches no longer drop the exhaustive tail. `node.citation_count` reflects the real number of distinct supporting spans, not just the inlined sample.
- **Tiered lazy storage.** `graph.json` stays small: each entity carries a K-bounded, deterministic top-K `citations` sample plus the true `citation_count`. The full citation list is co-derived into `.engram/ontology/citations.json` (written atomically alongside `graph.json` via `persistGraphWithCitations`) and served on demand through the entity sidecar (`buildEntitySidecar` Level-2 store) — so the graph loads fast and the complete evidence is one lazy fetch away.
- **Corpus-type-aware describe cap.** The per-node citation cap auto-resolves by corpus type (3 for code / 10 default / all for long-docs & entity corpora), with precedence CLI > config > corpus > global. New `--citation-cap` (`describe`/`label`/`update`) and `--citations-top-k` (`extract`/`update`/`watch`) flags override it, and `engram backfill-citations` retro-projects exhaustive counts onto a legacy graph (lossy lower-bound, idempotent).
- **Studio shows the truth immediately.** The entity panel renders the real `citation_count` from `graph.json` on open and lazy-loads the full grouped-by-file list from the sidecar only when expanded — no blank/under-count while the full list streams in.
- **No-key by default; safe migration.** The whole pipeline runs without an API key via the assistant/skill path. A legacy graph (inline-only citations) is handled with a warn + legacy-inline fallback; the LLM-free `hook-rebuild` re-projects citations deterministically with a no-shrink guard, so a fast git-hook rebuild never silently shrinks a previously exhaustive count.

Minor bump (new default-on exhaustive-citations feature + tiered storage; `@sentropic/graph` unchanged at 0.1.3).

## 0.13.2 (2026-06-13)

New non-destructive `engram describe [path]` top-level command: stamps `node.description` onto an existing `graph.json` without re-extracting from source. Mirrors `engram label [path]`. Use when `engram update` would re-extract and destroy a curated graph (e.g. the mystery corpus: 1 193 curated nodes).

- **`engram describe [path]`** loads the existing graph.json, runs the same `generateNodeDescriptions` pipeline as `engram update --description`, and writes back — preserving node IDs, edges, communities, and all other node attributes unchanged. Only `description` is added/updated.
- **Flags**: `--description-backend <provider>`, `--description-model <id>`, `--description-mode assistant|direct` (same resolution as `engram update`), `--fill-missing` (idempotent gap-fill).
- **Assistant mode** (default no-key): emits `.engram/description-instructions/` batches for the host assistant; ingests on re-run; lifecycle cleanup from 0.13.1 applies.
- **Skill.md updated** to document `engram describe` as the non-destructive counterpart to `engram label`.

Patch bump (new command, no schema change). `@sentropic/graph` unchanged at 0.1.3.

## 0.13.1 (2026-06-13)

Description-contract correction: `graph.json` `node.description` is the canonical description; the wiki sidecar only enriches/fills gaps and never masks or blanks a valid canonical description.

- **Exports honor `node.description`.** `export wiki`, `export html`, and `export obsidian` now render a node's `description` from `graph.json` when no fresh `generated` wiki sidecar exists (previously they showed a Description only when a sidecar was passed, so a correctly-described graph rendered blank). Precedence is `node.description` > fresh `generated` sidecar > none, consistent with the Studio entity panel. `insufficient_evidence`/stale sidecars never blank a node that has a canonical description.
- **Per-node sidecar freshness.** A wiki sidecar is staled by a change to *its own* node's describe-relevant attributes, not by any unrelated byte change to `graph.json`.
- **Bigger default describe coverage.** `engram wiki describe` defaults to the top **100** node + **100** community targets (was 10/12); `--max-nodes 0` / `--max-communities 0` = unlimited. The canonical `engram update` describe path already covers all describable nodes by default.
- **Honest assistant-mode pending state.** When `engram update` runs in no-key assistant mode and emits instruction files that are never answered, `check-update` now reports the pending work (instead of falsely "current"); instruction files are cleaned up on a completing run, so a stale orphan no longer causes a permanent false-pending. The `--no-description` opt-out still never marks the graph stale.
- **Ungrounded-node visibility.** The describe coverage report now counts entity nodes that have no citations/evidence (left undescribed by the anti-hallucination policy) instead of silently excluding them.

Patch bump (export/render + describe-flow correctness; no graph-schema or CLI-contract change). `@sentropic/graph` unchanged at 0.1.3.

## 0.13.0 (2026-06-12)

Node descriptions and community labels now work **by default without any API key** — via the assistant/skill (CLI) path — for both code and non-code nodes.

- **No-key default — emit/ingest two-step for descriptions.** When no API key or LLM backend is configured, `engram update` emits per-batch instruction `.md` files under `.engram/description-instructions/` (one per ~40-node batch). The host assistant fills each `batch-NNN.json` answer file; the next `engram update` ingests them and stamps `source: "assistant"`. With a key the direct path is used as before.
- **No-key default — emit/ingest for community labels.** Same pattern for community naming: `.engram/label-instructions/communities.md` lists all communities; the assistant fills `communities.json` with 2-5 word names; the next run ingests and applies them (`source: "assistant"`). The `applySalientCommunityLabels` merge now accepts `source === "assistant"` in addition to `"llm"`.
- **Auto-mode selection.** `DescriptionMode` and `LabelMode` are auto-resolved: "direct" when an API key or injected `callLlm` is present, "assistant" otherwise. Override with `--description-mode direct` / `--label-mode direct` CLI flags.
- **skill.md updated.** Step 5 in the engram skill now documents the full emit → fill answer files → ingest cycle, with example JSON formats, so the host assistant knows exactly what to write.

Minor bump (new no-key assistant/skill default; `@sentropic/graph` unchanged at 0.1.3).

## 0.12.0 (2026-06-12)

Two reliability guarantees for the semantic layer, both on by default.

- **Descriptions on by default, everywhere — reliable and grounded.** Every `engram update` now generates node descriptions by default (opt out with `--no-description`). Descriptions are entity-aware and citation/evidence-grounded against the source, transient backend errors are retried, and a coverage report tells you exactly how many describable nodes were described. `engram update --fill-missing` is an idempotent gap-fill that only (re)describes nodes whose `description` is still empty — so a run interrupted by a missing key or a flaky backend can be completed later without re-spending tokens on already-described nodes. The fast git-hook rebuild stays LLM-free and drops a `.engram_describe_pending` marker that the next default-on `update` consumes (surfaced by `check-update`), so no graph ever ships silently bare.
- **Salient community labels systematic by default — opt out with `--no-label`.** After Louvain clustering, communities are named with concise salient LLM labels by default instead of generic `Community N` placeholders, persisted to `graph.json` and `GRAPH_REPORT.md`. Degrades gracefully (keeps the generic names plus a one-line stderr note) when no LLM backend is configured, and never re-spends tokens when every community already has a non-generic name.

Minor bump (new default-on describe + label behaviour; `@sentropic/graph` unchanged at 0.1.3).

## 0.11.1 (2026-06-12)

Studio reconciliation-view rendering fixes (`@sentropic/graph` 0.1.3).

- The two entities of a reconciliation candidate now always render as identical labelled boxes — previously the high-degree canonical became a box while the lower-degree candidate twin stayed a diamond (the god-class label gate is degree-based), so same-type twins looked different.
- The two focal boxes no longer overlap: the side-by-side pin offset is computed from the actual box label widths (zoom-independent) instead of a fixed constant.

Patch bump (studio view-layer fixes; no CLI, schema, or storage change).

## 0.11.0 (2026-06-12)

Native database storage backends + studio rendering refinements.

- **Storage:** native `Spanner`, `Postgres`, and `pgvector`/GraphRAG backends on the `GraphStore` port (neo4j/file unchanged). Postgres ships `graph_nodes`/`graph_edges` with a composite + GIN(`french` full-text) + GIN(jsonb) index set, a single-JOIN neighbour query, and writes the S3-replayable `graph/{city}/latest.json` from `pushGraph`. A sibling `VectorStore` port + `pgvector` (HNSW cosine) backs GraphRAG. Drivers are `optionalDependencies`, lazily imported (import-guard enforced).
- **Studio (`@sentropic/graph` 0.1.2):** box glyph reduced to a fixed, degree-independent legacy size; the labelled rounded-box is now reserved to the data-driven "god-class" (the highest-degree node type) instead of `Work`; the largest non-box glyphs grown ~20%; expanding a left-rail menu no longer re-renders/shifts the graph or resets the camera; the on-canvas legend was replaced by reliable per-type shape glyphs in the rail; hollow/solid + bold/normal shape variants; DS-compliant header.

Minor bump (new storage backends). No breaking change to the CLI contract or graph schema.

## 0.10.1 (2026-06-11)

Studio renderer parity with the legacy vis-network view (no change to the CLI contract or graph schema).

- `@sentropic/graph` renderer: node-type boxes (`shape: box`/`roundedbox`) are drawn on the canvas sized to the node, with the label scaled to fit and a single centred text; edges are clipped to each node's border for every shape; force-layout spacing tuned toward the legacy look.
- Studio: box label rendering deduplicated (no overlay duplicate/oversize); the reconciliation view uses the same box rendering.
- Patch-bump `@sentropic/graph` → 0.1.1 (source renderer changes; the studio builds from source).

Patch bump (rendering-parity fixes, no API or schema change).

## 0.10.0 (2026-05-26)

Package rename: the npm package is now published under the `@sentropic` scope. The CLI and skill command are unchanged.

- `package.json` now uses the scoped name with `publishConfig.access: public` (scoped public package).
- Install/uninstall guidance, embedded `require(...)` snippets, README (en/zh/ja), and the CI smoke/post-publish checks now reference the scoped package. Historical version labels in CHANGELOG/PLAN/UPSTREAM_GAP keep their version numbers.
- A forwarding shim is published under the unscoped name: it depends on the scoped package and re-exports it, so existing global installs and `require` calls keep working. The unscoped package is then deprecated on npm with a notice that names the scoped package.

Minor bump (rename is a packaging change, not a behavior change). No CLI contract change, no graph schema change.

## 0.9.8 (2026-05-26)

Track F 0.8.18 drift closure. Advances the closest audited upstream parity point to `engram@0.8.18`. Bilan #3 + cadrage recorded the 12-commit `v0.8.16..v0.8.18` drift; this release ports the lots accepted for the TypeScript line:

- **F-0818-P1** — case-sensitive call resolution (upstream `4dce16f`, `#993`/`#991`): `_extractGeneric` now resolves callee names case-sensitively, keeping case-insensitive resolution only for PHP. A lowercase `render()` call no longer phantom-links to a `Render` class/function that merely differs by case.
- **F-0818-M1** — hook/skill hygiene (upstream `71b4e57`): `engram hook install` targets the user-editable `.husky/` instead of Husky 9's auto-generated `.husky/_` wrapper dir (`#987`); the bundled skills no longer pass the unsubstituted `INPUT_PATH` literal to `generateReport` (`#986`), which previously titled `GRAPH_REPORT.md` literally "INPUT_PATH".
- **F-0818-M2** — `backupIfProtected` is rate-limited to one dated folder per day (upstream `3efae38`): identical `graph.json` skips the re-copy; changed content overwrites the dated folder in place instead of accumulating `_N` suffixes.
- **F-0818-M3** — constrained query expansion skill guidance (upstream `238702b` + Unicode vocab regex from `a4a615d`, `#998`): the `/engram query` workflow now expands the question against the actual node-label vocabulary (`.engram/.vocab.txt`, captured with the Unicode regex so Cyrillic/CJK labels survive) and forbids inventing tokens.

Already-covered upstream fixes (no port needed, verified against `main`): per-worker semantic-extraction exception isolation (`#943`), community reconstruction from per-node attributes when the analysis sidecar is missing (`#1001`), and Java `extends`→`inherits` canonicalization.

Non-target: upstream tag `v1.0.0` is a lightweight tag on a divergent "git commit hook" commit (not a `v8`-line release); its auto-rebuild-after-commit feature is already covered by `engram hook-rebuild`. Parked: F-0818 bash extractor hardening (no bash extractor yet) and the `#996` cross-language semantic-contexts feature (deferred pending a sizing mini-spec). See `spec/SPEC_TRACK_F_0818_BILAN.md` and `UPSTREAM_GAP.md > Active 0.8.18 Drift Intake`.

Patch bump only; no breaking CLI contract, no graph schema change.

## 0.9.7 (2026-05-24)

Track F 0.8.16 drift closure.

Ports / closes the 0.8.16 intake lots that were accepted for the TypeScript line:

- Project-scoped skill installs (`engram install --project` and per-platform `--project`) so assistants can be installed into the current repo instead of only user-global locations.
- Unicode / CJK correctness and query hygiene: non-ASCII labels survive dedup, non-English search terms remain searchable, all-chunk semantic extraction failure exits non-zero, `ENGRAM_MAX_OUTPUT_TOKENS` is honored, and `cluster-only` creates its missing output dir gracefully.
- Security hardening: 512 MiB `graph.json` loader/writer guard, bounded `sanitizeMetadata`, vis-network CDN SRI pin, wiki export sanitization, `--exclude` detect/extract flag, `.gitignore` fallback, and NAT64 / IPv4-mapped SSRF handling.
- Parser / graph-quality fixes: `.ets` extension support, env(1) shebang option parsing, Swift extension dedup, JS/TS barrel `re_exports` graph edges, and stale-code-node pruning during rebuild/finalize.
- Review impact: `review-delta --depth` and `review-delta --affected` now cover deeper import-resolution flows without adding a parallel top-level `affected` verb.
- Skill merge hardening: untrusted semantic fragments are validated and sanitized before merge/cache/finalize paths; malformed fragments are skipped with warnings instead of crashing.

Traceability notes:

- The upstream `semantic_cleanup.py` name maps to semantic-fragment validation, not stale-node pruning. The TypeScript port intentionally names that module `semantic-fragment-validation.ts` because `semantic-cleanup.ts` is reserved here for the graph stale-node pruning shipped as the local graph-level pair to the stale-wiki-node fix.
- F-0816-M3 (bash extractor hardening) remains parked until the bash extractor itself lands. SCIP ingestion and Python/bash symbol-resolution helpers remain deferred until requested.
- Patch bump only; no breaking CLI contract. Additive graph schema delta: `re_exports` edges.

## 0.9.6 (2026-05-20)

Track F-M2 upstream parity follow-up — port the 6 commits between upstream `v0.8.11` and `v0.8.13` worth porting to the TypeScript line. Also rolls in the Track C-3.5 visual encoding feature that landed mid-cycle.

Ports from `upstream/v8`:

- `2d783e5` — cohesion unrounding so `GRAPH_REPORT.md` no longer rounds away near-perfect community cohesion, `save_manifest` no longer seeds with the wrong cache state, and the cluster CLI exposes `--resolution` / `--exclude-hubs`.
- `d84f07c` — node-ID dedup so two distinct nodes can no longer collide on the same canonical id, `extract` cache fastpath when the semantic cache is byte-identical to the previous run, and absolute `source_file` paths get relativized to the scan root before persistence.
- `f5fea13` — LLM provider responses with empty / filtered `choices` or `null` `message` no longer crash the extract; a clear warning is logged and the chunk is recorded in the failed-chunk manifest.
- `6939494` — `backupIfProtected` writes a snapshot of `.engram/graph.json` before overwriting it whenever the previous graph carried semantic/curated content.
- `2209a9c` — bare `engram <path>` is now treated as `engram extract <path>` instead of failing with "unknown command".
- `850c545` — large-corpus gate `FILE_COUNT_UPPER` raised from 200 to 500 files so typical 200-500 file codebases no longer hit the warning on a fresh extraction.

Also released in this version (was the `Unreleased` block before):

- **Track C-3.5** — profile-aware visual encoding per ontology node type. `ontology-profile.yaml` may now declare a vis.js `shape` and a `color_hex` per `node_types.*.visual_encoding` (validated against `dot / square / triangle / box / diamond / star / hexagon` and `^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$`). `engram export html` and the implicit HTML re-export consume the profile in priority over `inferNodeShape(file_type, source_file)`. `--profile <path>` lets a profile be applied ad-hoc. No graph schema change.

Intentional deltas vs upstream (recorded in `UPSTREAM_GAP.md`):

- The skill-level `scan_root` subdirectory breakdown from upstream `a234c52` is not ported: the TypeScript skill runtime does not consume the same dictionary shape as the Python skill, and the fast-path "run `engram query` when `graph.json` exists" guidance is already shipped here via PR #891 (port to 0.9.2).
- Numerical: the patch bump advances closest audited parity to upstream `v0.8.13`. The remaining `0.8.x` rows recorded in `UPSTREAM_GAP.md` are intentional-delta (skill subfolder docs) and `F-Opt` deferrals (hypergraph data layer is queued as Lot F-H1+F-H2, separate PR).

## 0.9.5 (2026-05-19)

Track F upstream parity follow-up — Rust cross-crate `INFERRED` suppression.

- Port upstream `f7160c8` / `v0.8.10`: Rust `scoped_identifier` calls now resolve against an in-file local `Type::method` index, instead of being collapsed onto any same-named symbol in the corpus. Eliminates spurious cross-crate `INFERRED` call edges between sibling impls that share method names.
- Plain identifier and field-expression call sites keep the label-based fallback; only the over-broad `scoped_identifier` path is narrowed.
- Advances the closest audited upstream parity point to `engram@0.8.10`. Only `2d783e5` (cohesion unrounding + hook/detect follow-ups) remains as the next recommended `upstream/v8` parity row before any stronger `v0.8.x` parity claim.
- Patch bump only; no graph schema change.

## 0.9.4 (2026-05-17)

Track F upstream parity follow-up.

- Port Windows/hook stability fixes for Antigravity `.agents`, Windows PowerShell skill output, and hook rebuild logging.
- Port graph correctness fixes for short-label dedup guards, symlink realpath discovery, cross-language inferred structural scoring, MCP graph hot-reload, deletion pruning, and community label normalization.
- Add SQL trigger/procedure extraction and a dependency-free Groovy/Gradle regex extractor for imports, inheritance/interfaces, methods, Spock features, and local call edges.
- Patch bump only; no graph schema change.

## 0.9.3 (2026-05-17)

Track E major-upgrade follow-up.

- Bump `neo4j-driver` to 6.0.1, `typescript` to 6.0.3, and `vitest` to 4.1.6.
- Keeps optional install-footprint dependencies opt-in; `npm outdated --depth 0` only reports intentionally missing optional peers after this pass.
- Patch bump only; no graph schema change.

## 0.9.2 (2026-05-16)

Track F / E patch release.

- Port upstream PR #891's query-first assistant guidance to the TypeScript installer surfaces. Installed project files, hooks, OpenCode plugin text, bundled skills, README, `CLAUDE.md`, and `AGENTS.md` now prefer `engram query` / `engram path` / `engram explain` and keep `GRAPH_REPORT.md` as broad-context fallback.
- Existing installs are refreshed in place instead of keeping stale report-first sections for Claude, Gemini, AGENTS-based platforms, VS Code Copilot instructions, Cursor, Kiro, and Antigravity.
- Add Node 24 to the main TypeScript CI matrix and move direct-LLM/smoke release validation to Node 24.
- Patch bump only; no graph schema change.

## 0.9.1 (2026-05-16)

Track A finalisation — additive proof.

- Adds an end-to-end test wiring `@sentropic/llm-mesh` into `generateWikiDescriptionSidecars` mode `mesh` via `meshTextJsonClient(createEngramMesh(...))`. The A3 scaffold shipped in `0.8.x` was plug-compatible; this release makes the bridge provably exercised in CI (PR #33).
- No source change, no public surface change. Pure confidence release.

## 0.9.0 (2026-05-16)

Track E Lot 1 — install footprint cut.

**Default `npm install @sentropic/engram` footprint: 1.7 GB → 512 MB (−1.2 GB / −71%).** Users who actually need rare languages or audio transcription opt in with one explicit `npm install`. The user-facing surface changes (some grammars now require explicit install) is the reason for the minor bump.

### Moved from `optionalDependencies` → `peerDependencies` + `peerDependenciesMeta { optional: true }`

| Package | Size (with transitives) |
|---|---:|
| `faster-whisper-ts` + `onnxruntime-node` transitive | 668 MB |
| `tree-sitter-julia` | 95 MB |
| `tree-sitter-swift` | 73 MB |
| `tree-sitter-objc` | 73 MB |
| `tree-sitter-c-sharp` | 66 MB |
| `tree-sitter-scala` | 53 MB |
| `tree-sitter-zig` | 34 MB |
| `tree-sitter-kotlin` | 32 MB |
| `tree-sitter-elixir` | 8 MB |
| `tree-sitter-powershell` | small |

### Kept in `optionalDependencies` (still installed by default)

`tree-sitter-typescript`, `tree-sitter-javascript`, `tree-sitter-python`, `tree-sitter-go`, `tree-sitter-rust`, `tree-sitter-java`, `tree-sitter-c`, `tree-sitter-cpp`, `tree-sitter-php`, `tree-sitter-ruby`, `tree-sitter-lua`. These cover the bulk of real-world corpora.

### User opt-in pattern

```bash
npm install @sentropic/engram                                          # core, ~512 MB
npm install @sentropic/engram tree-sitter-julia                        # + Julia
npm install @sentropic/engram tree-sitter-julia faster-whisper-ts      # + audio/video
```

Existing `src/extract.ts` `await import(...)` + try/catch path already degrades gracefully when a grammar package is missing, so no source change is needed for the runtime fallback.

`npm test`: 600 passed, 7 skipped, 0 failed (no behaviour change vs 0.8.2).

## 0.8.2 (2026-05-16)

Track E hygiene — install ergonomy and dep-bump pass.

- **Lot 5 — tree-sitter peer override**: single root `overrides: { "tree-sitter": "^0.26.8" }` collapses the ~15 ERESOLVE peer-conflict warnings emitted by `npm install` (without `--legacy-peer-deps`) down to 1 `peer overridden` warning. The 18 optional `tree-sitter-*` grammars span peer ranges `^0.21.x` / `^0.22.x` / `^0.25.x`; the root pins `^0.26.8`. No source change.
- **Lot 4-safe — three current-stable major bumps**: `graphology 0.25 → 0.26`, `@types/node 22 → 25`, `commander 12 → 14`. Each is low-blast-radius (Set/Map iteration tightening, dev-dep type ergonomics, stable parser builder pattern). The four risky bumps (chokidar, neo4j-driver, typescript, vitest) stay as a separate Lot 4-risky.

`npm test`: 600 passed, 7 skipped, 0 failed (no behaviour change vs 0.8.1).

## 0.8.1 (2026-05-15)

Track C3 — non-color-only visual encoding for `engram export html`.

- `inferNodeShape(fileType, sourceFile)` maps file_type and path to vis.js shape: tests → `square`, `.d.ts` → `diamond`, `.yaml/.toml/...` → `triangle`, document/paper → `box`, image → `star`, video → `hexagon`, default code → `dot`. Hardcoded code-corpus defaults; profile-aware override is the C3.5 follow-up.
- `inferEdgeDashes(relation, confidenceTier)` maps relation to dash pattern: `imports_from` → `[6, 4]`, `tested_by`/`validated_by` → `[2, 4]`, `inherits`/`extends`/`implements` → `[10, 4]`. Falls back to confidence (solid for EXTRACTED, dashed otherwise) for unknown relations.
- VisNode now carries per-node `shape`; vis.js global `nodes: { shape: 'dot' }` removed. VisEdge carries per-edge `dashes` + `relation`.
- Sidebar adds two static legends: **Shapes** (file_type → glyph + word) and **Edges** (relation → dash + word), both `aria-labelledby`.
- Node info panel surfaces the resolved shape next to the file_type so users can map shape → meaning.

`npm test`: 600 passed, 7 skipped, 0 failed (vs 597 in 0.8.0).

## 0.8.0 (2026-05-15)

Post-`0.7.19` minor: review-precision CLI, mesh bridge scaffold, office libs swap with `npm overrides`, and HTML accessibility pass.

### Track C1 — review-precision CLI

- New module `src/review-store.ts` exposes `ReviewGraphStoreLike` (read-only Graphology adapter modelled after the CRG `GraphStore`): node/edge lookup, kind filtering, impact radius, transitive tests, community lookup, graph stats, path normalisation (Windows backslashes + leading `./`), dedupe on multi-range hits.
- New CLI commands: `engram review-context`, `engram detect-changes`, `engram minimal-context`, `engram affected-flows`, `engram flows build`, `engram review-eval`.
- New review pipeline modules: `review-context`, `detect-changes`, `minimal-context`, `flows`, `review-benchmark`. 34 vitest cases cover F3..F12 of the CRG alignment matrix.
- Edge-relation canonicalisation: `extends` → `INHERITS`, `implements_interface` → `IMPLEMENTS`, etc.

### Track A3 — `@sentropic/llm-mesh` bridge (scaffold)

- New dep `@sentropic/llm-mesh@0.1.0`.
- New module `src/llm-mesh-bridge.ts`: `createEngramMesh()` builds a mesh from default provider adapters, `meshTextJsonClient(mesh)` wraps it as an engram `TextJsonGenerationClient` for the wiki-description-generation `mesh` mode. Wiring of wiki-description-generation against the bridge follows in a future commit.

### Track E Lot 2 — office libs swap

- Removed: `exceljs@4.4.0` (27 MB, 6 transitive deprecations), `mammoth@1.8.0` (3.4 MB), `pdf-parse@1.1.1` (36 MB, unmaintained since 2018).
- Added: `officeparser@7.0.2` (3.4 MB), `unpdf@1.6.2` (3.1 MB).
- npm `overrides` stub officeparser's `pdfjs-dist` (45 MB) and `tesseract.js` (~70 MB) hard deps to `empty-npm-package@1.0.0`, shrinking officeparser's footprint to ~6.5 MB while keeping ODT/PPTX/RTF/DOCX/XLSX support. PDF parsing always routes through unpdf so the pdfjs stub is never reached.
- Net default install: **−59 MB** on office libs, +scope (PPTX, ODT, ODS, ODP, RTF, CSV, MD, HTML extraction).
- `src/types/optional-deps.d.ts` declares minimal types for `officeparser` and `unpdf` so the DTS build still passes when CI installs without optional deps.

### Track C2 — HTML accessibility

- `engram export html` (`toHtml` in `src/export.ts`) ships WCAG-AA-friendly accessibility patterns: skip link to controls, ARIA live region announcing graph state and selection, graph container with `role=application` and descriptive `aria-label`, search as ARIA combobox with labelled input and `role=listbox` results, vis.js keyboard navigation (arrows pan, +/- zoom, Enter selects, Esc deselects), F1/`?` help dialog (`role=dialog`, `aria-modal=true`), high-contrast toggle (`aria-pressed`) + `body.high-contrast` overrides + `@media (prefers-contrast: more)` pickup, `:focus-visible` outline rings, WCAG-AA contrast bumps.

### Tests

`npm test`: **597 passed**, 7 skipped, 0 failed (vs 579 in 0.7.19).

## 0.7.19 (2026-05-14)

Promote `0.7.19-rc.1` to stable after the real-corpus smoke run:

- `engram update` regenerated the local repo graph (2570 nodes, 4987 edges, 110 communities) and the public mystery pack graph (60 nodes, 81 edges, 7 communities) without regressions.
- `portable-check` stays green on the engram repo. Two pre-existing false positives on `graph.html` comment lines in the public pack are recorded as an intentional-delta in the scanner and tracked separately.
- `npm test` 574 passed / 7 skipped / 0 failed; build OK.

No code changes versus `0.7.19-rc.1`; see that section for the feature list.

## 0.7.19-rc.1 (2026-05-14)

Post-`0.7.10` product acceleration. Ships parity ports for upstream Python Engram `v0.7.11..v0.7.19` and product accelerators on Descriptions and Reconciliation.

### Drift parity (`0.7.11..0.7.19`)

- Port `.astro` extraction with regex-rescue for frontmatter + `<script>` block static and dynamic imports, tsconfig path aliases resolved (upstream `#850`, `#852`).
- Port watch `.rebuild.lock` lifecycle: single PID line on acquire, unlink on release, live-PID `kill -0` check, stale-PID overwrite (upstream `#858`, `#859`).
- Port `--no-cluster` flag for `engram update` plus topology short-circuit that reuses existing community ids when the merged AST topology is unchanged (upstream `#824`).
- Port `engram extract --backend claude-cli` (writes assistant instructions, no provider API key read or persisted; upstream `#855`).
- `graph.json` now embeds `topology_signature` so writers and the watcher agree on the same recipe.

### Reconciliation (Track B infra)

- `engram ontology studio --write` exposes `POST /api/ontology/patch/{validate,dry-run,apply}` behind a loopback bind and a random hex24 bearer token (or `--token <value>`). All routes reuse the patch core; 401 without token, 405 without `--write`, 413 above 256 KB.
- Public-pack ontology UAT config (`engram.yaml`, ontology profile, decision log path) committed to the external `public-domaine-mystery-sagas-pack` repository.

### Descriptions (Track A infra + UI)

- Cache invalidation: `checkWikiDescriptionFreshness` / `selectFreshWikiDescriptions` detect `graph_hash`, `prompt_version`, `mode`, `provider` and `model` divergence; the export pipeline filters stale sidecars at load time with a `console.warn` listing how many were dropped.
- Ontology entity wiki pages now render validated description sidecars when `compileOntologyOutputs({ descriptions })` (or `engram profile ontology-output --descriptions`) is invoked. `insufficient_evidence` sidecars are silently omitted.

### CRG (Track C spec only, no implementation in this release)

- Row-level audit of CRG `v2.3.3` features committed to `UPSTREAM_GAP.md`: 15 review-precision features classified (9 `adopt-review`, 2 defer, 0 reject) plus a separate audit pass that catalogs HTML a11y / node-shape / help-overlay opportunities for future C1/C2/C3 lots.

### Internals

- `PLAN.md` now scores each lane on six dimensions (spec / plan / infra / UI / UAT / release) instead of a single percentage.

## 0.3.17 (2026-04-08)

- Add: Julia (.jl) support — modules, structs, abstract types, functions, short functions, using/import, call edges, inherits edges via tree-sitter-julia (#98)
- Fix: Semantic extraction chunks now group files by directory so related artifacts land in the same chunk, reducing missed cross-chunk relationships (#65)
- Fix: `tree-sitter>=0.21` now pinned in dependencies — prevents silent empty AST output when older tree-sitter is installed with newer language bindings (#52)
- Add: Progress output every 100 files during AST extraction so large projects don't appear to hang (#52)

## 0.3.16 (2026-04-08)

- Fix: `engram query`, `serve`, and `benchmark` now work on NetworkX < 3.4 — version-safe shim for `node_link_graph()` at all call sites (#95)
- Fix: `.jsx` files now detected and extracted via the JS extractor — added to `CODE_EXTENSIONS` and `_DISPATCH` (#94)
- Fix: `.engram_python` no longer deleted in Step 9 cleanup across all 6 skill files — pipx users no longer hit `ModuleNotFoundError` on follow-up commands (#92)

## 0.3.15 (2026-04-08)

- Feat: Trae and Trae CN platform support (`engram install --platform trae` / `trae-cn`)
- Fix: `skill-droid.md` was missing from PyPI package data — Factory Droid users couldn't install the skill
- Fix: XSS in HTML legend — community labels now HTML-escaped before `innerHTML` injection
- Fix: Shebang allowlist validation in `hooks.py` and all 6 skill files — prevents metacharacter injection from malicious binaries
- Fix: `louvain_communities()` kwargs now inspected at runtime for cross-version NetworkX compatibility
- Fix: pipx installs now detected correctly in git hooks (reads shebang from engram binary)
- Fix: graspologic ANSI escape codes no longer corrupt PowerShell 5.1 scroll buffer
- Docs: Japanese README added
- Docs: `graph.json` + LLM workflow example added to README
- Docs: Codex PreToolUse hook now documented in platform table

## 0.3.14 (2026-04-08)

- Fix: `engram codex install` now also writes a PreToolUse hook to `.codex/hooks.json` so the graph reminder fires before every Bash tool call (#86)
- Fix: `--update` now prunes ghost nodes from deleted files before merging new extraction (#51)

## 0.3.13 (2026-04-08)

- Fix: PreToolUse hook now outputs `additionalContext` JSON so Claude actually sees the graph reminder before Glob/Grep calls (#83)
- Fix: Go AST method receivers and type declarations now use package directory scope, eliminating disconnected duplicate type nodes across files in the same package (#85)
- Fix: PDFs inside Xcode asset catalogs (`.imageset`, `.xcassets`) are no longer misclassified as academic papers (#52)
- Fix: `_resolve_cross_file_imports` is now guarded with `if py_paths` and wrapped in try/except so a Python parser crash can't abort extraction for non-Python files (#52)
- Fix: Skill intermediate files (`.engram_*.json`) now live in `engram-out/` instead of project root, preventing git pollution (#81)

## 0.3.12 (2026-04-07)

- Fix: `sanitize_label` was double-encoding HTML entities in the interactive graph (`&amp;lt;` instead of `&lt;`) — removed `html.escape()` from `sanitize_label`; callers that inject directly into HTML now call `html.escape()` themselves (#66)
- Fix: `--wiki` flag missing from `skill.md` usage table (#55)

## 0.3.11 (2026-04-07)

- Fix: Louvain fallback hangs indefinitely on large sparse graphs — added `max_level=10, threshold=1e-4` to prevent infinite loops while preserving community quality (#48)

## 0.3.10 (2026-04-07)

- Fix: Windows UnicodeEncodeError during `engram install` — replaced arrow character with `->` in all print statements (#47)
- Add: skill version staleness check — warns when installed skill is older than the current package, across all platforms (#46)

## 0.3.9 (2026-04-07)

- Add: `follow_symlinks` parameter to `detect()` and `collect_files()` — opt-in symlink following with circular symlink cycle detection (#33)
- Fix: `watch.py` now uses `collect_files()` instead of manual rglob loop for consistency
- Docs: Codex uses `$engram .` not `/engram .` (#36)
- Test: 5 new symlink tests (367 total)

## 0.3.8 (2026-04-07)

- Add: C# inheritance and interface implementation extraction — `base_list` now emits `inherits` edges for both simple (`identifier`) and generic (`generic_name`) base types (#45)
- Add: `engram query "<question>"` CLI command — BFS/DFS traversal of `graph.json` without needing Claude Code skill (`--dfs`, `--budget N`, `--graph <path>` flags)
- Test: 2 new C# inheritance tests (362 total)

## 0.3.7 (2026-04-07)

- Add: Objective-C support (`.m`, `.mm`) — `@interface`, `@implementation`, `@protocol`, method declarations, `#import` directives, message-expression call edges
- Add: `--obsidian-dir <path>` flag — write Obsidian vault to a custom directory instead of `engram-out/obsidian`
- Fix: semantic cache was only saving 4/17 files — relative paths from subagents now resolved against corpus root before existence check
- Fix: 75 validation warnings per run for `file_type: "rationale"` — added `"rationale"` to `VALID_FILE_TYPES`
- Test: 6 Objective-C tests; `.m`/`.mm` added to `test_collect_files_from_dir` supported set (360 total)

## 0.3.0 (2026-04-06)

- Add: multi-platform support — Codex (`skill-codex.md`), OpenCode (`skill-opencode.md`), OpenClaw (`skill-claw.md`)
- Add: `engram install --platform <codex|opencode|claw>` routes skill to correct config directory
- Add: `engram codex install` / `opencode install` / `claw install` — writes AGENTS.md for always-on graph-first behaviour
- Add: `engram claude uninstall` / `codex uninstall` / `opencode uninstall` / `claw uninstall`
- Add: MIT license
- Fix: `build()` was silently dropping hyperedges when merging multiple extractions
- Refactor: `extract.py` 2527 → 1588 lines — replaced 12 copy-pasted language extractors with `LanguageConfig` dataclass + `_extract_generic()`
- Docs: clustering is graph-topology-based (no embeddings) — explained in README
- Docs: all missing flags documented (`--cluster-only`, `--no-viz`, `--neo4j-push`, `query --dfs`, `query --budget`, `add --author`, `add --contributor`)

## 0.2.2 (2026-04-06)

- Add: `engram claude install` — writes engram section to local CLAUDE.md + PreToolUse hook in `.claude/settings.json`
- Add: `engram claude uninstall` — removes section and hook
- Add: `engram hook install` — installs post-commit and post-checkout git hooks (platform-agnostic)
- Add: `engram hook uninstall` / `hook status`
- Add: `engram benchmark` CLI command
- Fix: node deduplication documented at all three layers

## 0.1.8 (2026-04-05)

- Fix: follow-up questions now check for wiki first (engram-out/wiki/index.md) before falling back to graph.json
- Fix: --update now auto-regenerates wiki if engram-out/wiki/ exists
- Fix: community articles show truncation notice ("... and N more nodes") when > 25 nodes
- UX: pipeline completion message now lists all available flags and commands so users know what engram can do

## 0.1.7 (2026-04-05)

- Add: `--wiki` flag — generates Wikipedia-style agent-crawlable wiki from the graph (index.md + community articles + god node articles)
- Add: `engram/wiki.py` module with `to_wiki()` — cross-community wikilinks, cohesion scores, audit trail, navigation footer
- Add: 14 wiki tests (245 total)
- Fix: follow-up question example code now correctly splits node labels by `_` to extract verb prefixes (previous version used `def`/`fn` prefix matching which always returned zero results)

## 0.1.6 (2026-04-05)

- Fix: follow-up questions after pipeline now answered from graph.json, not by re-exploring the directory (was 25 tool calls / 1m30s; now instant)
- Skill: added "Answering Follow-up Questions" section with graph query patterns

## 0.1.5 (2026-04-05)

- Perf: semantic extraction chunks 12-15 → 20-25 files (fewer subagent round trips)
- Perf: code-only corpora skip semantic dispatch entirely (AST handles it)
- Perf: print timing estimate before extraction so the wait feels intentional
- Fix: 5 skill gaps - --graphml in Usage table, --update manifest timing, query/path/explain graph existence check, --no-viz clarity
- Refactor: dead imports removed (shutil, sys, inline os); _node_community_map() helper replaces 8 copy-pasted dict comprehensions; to_html() split into _html_styles() + _html_script(); serve.py call_tool() if/elif chain replaced with dispatch table
- Test: end-to-end pipeline integration test (detect → extract → build → cluster → analyze → report → export)

## 0.1.4 (2026-04-05)

- Replace pyvis with custom vis.js HTML renderer - node size by degree, click-to-inspect panel with clickable neighbors, search box, community filter, physics clustering
- HTML graph generated by default on every run (no flag needed)
- Token reduction benchmark auto-runs after every pipeline on corpora over 5,000 words
- Fix: 292 edge warnings per run eliminated - stdlib/external edges now silently skipped
- Fix: `build()` cross-extraction edges were silently dropped - now merged before assembly
- Fix: use the published package name in the `pip install` command of skill Step 1 (critical install bug)
- Add: `--graphml` flag implemented in skill pipeline (was documented but not wired up)
- Remove: pyvis dependency, dead lib/ folder, misplaced eval reports from tests/
- Add: 5 HTML renderer tests (223 total)

## 0.1.3 (2026-04-04)

- Fix: `pyproject.toml` structure - `requires-python` and `dependencies` were incorrectly placed under `[project.urls]`
- Add: GitHub repository and issues URLs to PyPI page
- Add: `keywords` for PyPI search discoverability
- Docs: README clarifies Claude Code requirement, temporary PyPI name, worked examples footnote

## 0.1.1 (2026-04-04)

- Add: CI badge to README (GitHub Actions, Python 3.10 + 3.12)
- Add: ARCHITECTURE.md - pipeline overview, module table, extraction schema, how to add a language
- Add: SECURITY.md - threat model, mitigations, vulnerability reporting
- Add: `worked/` directory with eval reports (karpathy-repos 71.5x benchmark, httpx, mixed-corpus)
- Fix: pytest not found in CI - added explicit `pip install pytest` step
- Fix: README test count (163 → 212), language table, worked examples links
- Docs: README reframed as Claude Code skill; Karpathy problem → engram answer framing

## 0.1.0 (2026-04-03)

Initial release.

- 13-language AST extraction via tree-sitter (Python, JS, TS, Go, Rust, Java, C, C++, Ruby, C#, Kotlin, Scala, PHP)
- Leiden community detection via graspologic with oversized community splitting
- SHA256 semantic cache - warm re-runs skip unchanged files
- MCP stdio server - `query_graph`, `get_node`, `get_neighbors`, `shortest_path`, `god_nodes`
- Memory feedback loop - Q&A results saved to `engram-out/memory/`, extracted on `--update`
- Obsidian vault export with wikilinks, community tags, Canvas layout
- Security module - URL validation, safe fetch with size cap, path guards, label sanitisation
- `engram install` CLI - copies skill to `~/.claude/skills/` and registers in `CLAUDE.md`
- Parallel subagent extraction for docs, papers, and images
