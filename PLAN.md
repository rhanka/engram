# Post-`0.7.10` Product Acceleration Board

## Operating Rules

- [x] Treat `0.7.10` as the merged checkpoint and use new branches for post-merge work.
- [ ] Keep each lot small enough to review in one sitting: spec change, then plan checkboxes, then infra commits, then UI commits, then UAT commits.
- [ ] Lanes run in parallel; one lane only blocks another when a shared file contract forces it (record the contract path explicitly).
- [ ] Use `Fait / À faire / Attendu` reporting after every lot, with explicit UAT or decision requests.
- [ ] Score each lane on six independent dimensions: **Spec / Plan / Infra / UI / UAT / Release**. A lane is shippable when all six are green; partial dimensions never block parallel work on others.

## Lane Scoring Grid

Each lane carries six independent dimensions. "Infra" = library / CLI / MCP / API surface. "UI" = the final user surface (rendered Markdown for Descriptions, Svelte studio for Reconciliation, HTML export for CRG). "UAT" = end-to-end user-facing validation on a real or representative corpus. "Release" = README / CHANGELOG / npm version bump / smoke gate.

| Lane | Spec | Plan | Infra | UI utilisateur | UAT réel | Release | Overall |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | ---: |
| **C** CRG `v2.3.3` | ✅ 2/2 | ✅ 3/3 (C1/C2/C3 lots landed) | 🟡 3/4 (C1 review-precision, C2 a11y, C3 visual encoding shipped; C4 review UAT outstanding) | 🟡 1/2 (HTML a11y shipped; review surface live-walk pending) | ❌ 0/1 (live user UAT pending) | ✅ 1/1 (C-3.5 visual encoding released in `graphifyy@0.9.6` CHANGELOG) | **10/13 = 77 %** |
| **E** Install footprint | ✅ 1/1 | ✅ 6/6 (Lots 1/2/3/4-safe/5 + Lot 4-risky dep majors @0.9.3 + Lot 6 Node 24 CI @0.9.2 all landed) | ✅ 6/6 | n/a | ✅ 1/1 (smoke + portable-check green at each lot) | ✅ 1/1 (`graphifyy@0.9.0` minor for Lot 1; 0.9.2/0.9.3 patch follow-ups) | **15/15 = 100 % — DONE** |

**Tracks A and B are complete.** See the Git history and CHANGELOG.md.

## Active Lanes — next concrete action

| Lane | Next concrete action | UAT / Decision needed |
| --- | --- | --- |
| **C** CRG `v2.3.3` | Live user UAT on regenerated `graph.html` (skip-link, F1/?, contrast toggle, keyboard nav, filtres communautés, dashes par relation). | **DECISION user** — verdict UAT live OK/KO. URL UAT : http://127.0.0.1:8765/graph.html. |
| **E** Install footprint | Aucune — lane close (15/15). Lot 4-risky dep majors livrés en `0.9.3`, Lot 6 Node 24 CI en `0.9.2`. | Aucune. |

## Detailed Track Plans

### Track A: Descriptions — DONE (archived 2026-05-16)

A1 schema + A1 render + assistant + direct + cache invalidation + ontology pages + A2 batch scaffold + **A3 mesh bridge** all landed. Bridge `@sentropic/llm-mesh` proven E2E via `tests/wiki-description-generation.test.ts > "A-final"` (PR #33). Released as `graphifyy@0.9.1`. See `CHANGELOG.md` 0.9.1 and earlier 0.7.x entries for details.

### Track B: Reconciliation — DONE (archived 2026-05-16)

Patch core + candidate queue + read-only MCP/HTTP/CLI + write-enabled studio + decision-log preview + public-pack live walk all landed. Svelte reconciliation studio remains blocked on `../sent-tech-design-system` tokens (external dep); static HTML viewer covers the user surface in the meantime. See `CHANGELOG.md` 0.7.19-rc.1 entry.

### Track C: CRG Additive UX And Review Precision (Overall **9/13 = 69 %**)

**Spec (2/2)**
- [x] CRG source locks (`v2.3.3` at `db2d2df`, head `52cf3bc`) and `SPEC_CODE_REVIEW_GRAPH_ALIGNMENT.md` / `SPEC_CODE_REVIEW_GRAPH_OPPORUNITY.md` exist.
- [x] CodeReviewGraph audit completed (15 features classified, 9 `adopt-review` F3-F8/F10/F12, 2 deferred F11, 0 reject). HTML a11y / node-shape / help-overlay still need a separate VS Code/CRG webview audit before adoption (tracked in `C2` and `C3` lots below).

**Ordering constraint**: Track C MUST land before Track B's Svelte reconciliation studio. The studio inherits the HTML accessibility + visual encoding patterns shipped by C2/C3, otherwise it ships with the same gaps and we re-do them in the studio layer.

**Plan (1/3)** — lots scoped, sizing per drumbeat audit:
- [x] **Lot C1 — Review-precision** (S/M, ~5 days). Ports GraphStore adapter, flow tracing, affected-flows, review context, unified-diff/risk scoring, criticality weights, security keywords, test-gap detection. Builds on existing `graphify review-*` and `src/flows.ts`. Lot scope is captured; implementation not started.
- [ ] **Lot C2 — HTML a11y** (S/M, ~3–4 days). Tab order, ARIA labels, focus management, live regions, help overlay, labelled search, status announcements, contrast / colour-blind palette. Lands in `graphify export html` first; CI gate via `axe-core` or `pa11y` on an HTML fixture.
- [ ] **Lot C3 — Node-shape + edge encoding + legend** (S, ~2–3 days). Sources: rows 11–15, 18 in the HTML a11y / visual matrix. Non-colour-only file_type cue, edge direction clarification, edge style by relation, legend panel, inline SVG icons. Depends on C2 styling layer.

**Mapping policy (C3 prerequisite)** — Domain mappings MUST be configurable, NOT hard-coded:

- File-type → shape mapping (e.g. `code → dot`, `test → square`, `config → triangle`, `doc → house`) defaults to a code-corpus profile, but the configured-profile mode (`graphify.yaml`) can override it per ontology node type so non-code corpora (papers, mystery characters, ontology entities) get domain-appropriate shapes.
- Relation → edge style mapping (e.g. `calls → solid`, `imports_from → dashed`, `tested_by → dotted`) defaults to common code relations, but profiles can declare their own relation styles. The mystery profile, for example, could map `alias_of → dashed`, `appears_in → solid`, `same_as → double-line`.
- Skills must propose mappings from sampled candidates (e.g. for a fresh corpus, run a calibration that suggests reasonable defaults) and emit them as profile patches — never silently inject mystery- or code-specific defaults into Graphify built-ins.
- Open question to resolve before C3 starts: where the mapping lives in the profile schema (`outputs.html.shape_map` and `outputs.html.edge_style_map`? `ontology.node_types.<Type>.html_shape`? a new `visualization` block?). Decide and lock in the spec before any vis.js rewrite.

**Infra (0/3)**
- [ ] C1 infra impl.
- [ ] C2 infra impl.
- [ ] C3 infra impl.

**UI utilisateur (0/2)**
- [ ] HTML export a11y verified with axe-core or equivalent CI check.
- [ ] Node-shape diff visible in `graph.html` regenerated on a small fixture.

**UAT réel (0/1)**
- [ ] Run review precision UAT against `../code-review-graph` fixtures (or a synthetic Vitest fixture if CRG repo not accessible).

**Release / Docs (0/1)**
- [ ] README + CHANGELOG entry; no npm version bump tied to CRG (additive only).

# Next Product Evolution: Ontology Lifecycle And Reconciliation

**Goal:** Move ontology profiles from extraction constraints to a reviewable ontology lifecycle: profile v2, discovery workflow, validated patches, optional write-enabled MCP, and a professional local reconciliation studio.

**Architecture:** `graph.json` and compiled ontology outputs remain derived artifacts. All ontology writes are represented as validated patches against project-owned sources such as profile files, registries and reconciliation decision logs, followed by rebuild. Mutation surfaces are opt-in, local, dry-run first and audit-backed.

## Task A: Freeze Specs And Product Boundary

**Files:**
- Add: `spec/SPEC_ONTOLOGY_LIFECYCLE_RECONCILIATION.md`
- Modify: `spec/SPEC_ONTOLOGY_DATAPREP_PROFILES.md`
- Modify: `spec/SPEC_ONTOLOGY_OUTPUT_ARTIFACTS.md`
- Modify: `spec/SPEC_GRAPHIFY.md`
- Modify: `PLAN.md`

- [x] Specify that derived `graph.json` and `.graphify/ontology/*.json` must not be edited directly.
- [x] Specify the patch lifecycle: propose, validate, dry-run, apply to authoritative state, rebuild.
- [x] Specify explicit write surfaces: CLI patch commands, write-enabled ontology MCP, local studio.
- [x] Specify UI direction: future Svelte studio, not an extension of the current hand-written HTML graph viewer.
- [x] Specify design-system dependency boundary for future `../sent-tech-design-system` integration.
- [x] Specify the design research phase over open-source ontology mapping/reconciliation tools before UI implementation.

## Task B: Ontology Profile v2

**Files:**
- Modify: `src/types.ts`
- Modify: `src/ontology-profile.ts`
- Modify: `src/profile-prompts.ts`
- Modify: `src/profile-validate.ts` or equivalent validation module
- Modify/Add: synthetic fixtures under `tests/fixtures/`
- Modify/Add: Vitest coverage

- [x] Add first-class canonical entity, mention, occurrence, evidence and mapping concepts without domain-specific built-ins.
- [x] Add richer relation metadata: `review_status`, `assertion_basis`, `derivation_method`, `evidence_refs`, confidence and provenance handles.
- [x] Add profile constraints for allowed status transitions, inferred relation policy and evidence requirements.
- [x] Add optional hierarchy declarations for registry-backed parent/child materialization.
- [x] Add deterministic validation for relation endpoints, status transitions, evidence refs and registry refs.
- [x] Keep profile mode strictly opt-in and unchanged without `graphify.yaml`, `--config` or `--profile`.

## Task C: Ontology Discovery Workflow

**Files:**
- Modify/Add: CLI/runtime profile commands
- Modify/Add: skill runtime commands
- Modify: platform skills
- Modify/Add: tests for synthetic discovery proposals

- [x] Add a discovery command that samples configured corpus and registries without mutating profile files.
- [x] Generate candidate node types, relation types, registry bindings and hardening rules as reviewable proposals.
- [x] Emit profile diffs rather than overwriting ontology profiles.
- [x] Teach skills to run discovery, present proposals and wait for user approval before applying changes.
- [x] Ensure assistants never invent project-specific ontology content in Graphify package docs, fixtures or tests.

## Task D: Patch Core And Deterministic Apply

**Files:**
- Add: `src/ontology-patch.ts`
- Add: `src/ontology-reconciliation.ts`
- Modify: `src/cli.ts`
- Modify: `src/skill-runtime.ts`
- Modify/Add: tests

- [x] Define `graphify_ontology_patch_v1`.
- [x] Implement patch validation with profile hash, graph hash, operation, evidence and path-jail checks.
- [x] Implement dry-run previews with changed-file summaries.
- [x] Implement write apply to configured authoritative files only.
- [x] Implement append-only audit logs for applied and rejected patches.
- [x] Mark derived ontology artifacts stale or trigger explicit rebuild after apply.
- [x] Warn before apply when the Git worktree is dirty; never stage, commit or push.

## Task E: MCP Write Tools

**Files:**
- Modify/Add: MCP server modules
- Modify: `src/cli.ts`
- Modify: README and skills
- Modify/Add: tests

- [x] Keep `graphify serve` read-only by default.
- [x] Add explicit `graphify ontology serve --write --config graphify.yaml`.
- [x] Expose mutation tools only in write mode.
- [x] Require dry-run or explicit confirmation for non-dry-run apply.
- [x] Reuse the same patch core as CLI and future studio.
- [x] Test that read-only MCP exposes no mutation tools.

## Task F: Local Reconciliation Studio Design

**Files:**
- Add: design spec after research
- Modify: `spec/SPEC_ONTOLOGY_LIFECYCLE_RECONCILIATION.md` if research changes requirements
- No implementation until design is approved

- [x] Research open-source ontology/mapping/reconciliation tools: WebProtege, VocBench, OpenRefine reconciliation, WebVOWL and semantic mapping tools such as Karma.
- [x] Produce screen pattern inventory, user journeys, component inventory, token requirements, accessibility risks and scalability risks.
- [x] Decide MVP UI scope: candidate queue, evidence panel, canonical entity panel, graph context, patch preview and audit trail.
- [x] Define exact `../sent-tech-design-system` token dependencies before implementation.
- [x] Define Svelte package boundaries and fallback token adapter for open-source development before the design system exists.
- [x] Confirm static export fallback: read-only viewer can export patch JSON without running a write server.

## Task G: Reconciliation Candidate Queue And Local Studio Implementation

**Files:**
- Add: `src/ontology-reconciliation.ts`
- Add: reconciliation candidate tests
- Add later: Svelte studio package or module after candidate queue/API approval
- Modify/Add: CLI server command
- Modify/Add: tests and UAT docs

**Status:** Candidate queue first. The studio must consume a deterministic reconciliation queue and emit patch JSON or patch API calls; it must not infer write behavior directly from graph visualization state.

- [x] Define stable `graphify_ontology_reconciliation_candidates_v1` queue schema.
- [x] Generate deterministic entity-match candidates from ontology output nodes and evidence refs.
- [x] Expose candidate generation through CLI and skill runtime.
- [x] Expose read-only candidate APIs before any browser write UI.
- [x] Implement read-only studio served by `graphify ontology studio --config graphify.yaml`.
- [ ] Implement write-enabled studio only with `--write`, localhost binding and local token.
- [ ] Route every write through patch validate/dry-run/apply APIs.
- [ ] Add UI for accept/reject/create/merge/status/relation patch operations.
- [ ] Add audit log, changed-file preview and rebuild guidance.
- [ ] Add UAT on synthetic profile only.

## Task H: Documentation, Skills And Release Gate

**Files:**
- Modify: `README.md`
- Modify: translated READMEs when present
- Modify: `src/skills/*`
- Modify: `spec/SPEC_GRAPHIFY.md`
- Modify: `PLAN.md`

- [x] Update README with generic ontology lifecycle explanation and clear opt-in behavior.
- [x] Update skills to propose patches, validate first, ask before write apply, warn on dirty worktrees and never edit `graph.json`.
- [x] Add UAT instructions for CLI patch workflow, MCP read-only/write modes and public-domain mystery studio mock scenarios.
- [x] Run `npm run lint`, `npm run build`, `npm test`, `npm run test:smoke` when runtime behavior changes.
- [x] Run `npx graphify hook-rebuild` after code changes and `graphify portable-check .graphify` before committing graph artifacts.

## Task I: Direct LLM Backends Through Vercel AI SDK

**Files:**
- Modify: `src/types.ts`
- Modify: `src/project-config.ts`
- Modify: `src/llm-execution.ts`
- Add: `src/direct-llm-extract.ts`
- Modify: `src/cli.ts`
- Modify: `src/index.ts`
- Modify: `README.md`, `README.zh-CN.md`, `README.ja-JP.md`
- Modify: `package.json`, `package-lock.json`
- Modify/Add: Vitest coverage
- Modify: `.github/workflows/typescript-ci.yml`
- Modify: `spec/SPEC_LLM_EXECUTION_PORTS.md`
- Modify: `PLAN.md`

**Boundary:** This is a temporary provider abstraction. Keep the Graphify contract narrow so it can be replaced by the future Entropic SDK without rewriting extraction, validation or reporting.

- [x] Extend `llm_execution.mode` with explicit opt-in `direct`; default behavior remains assistant mode.
- [x] Use Vercel AI SDK packages for direct providers: OpenAI, Anthropic, Google Gemini, Mistral and Cohere.
- [x] Keep default models: `claude-sonnet-4-6`, `gpt-5.5`, `gemini-3.1-pro-preview-customtools`, `mistral-small-2603`, and a configurable Cohere default.
- [x] Implement credential preflight through environment variables only; never persist API keys in config, `.graphify`, logs or reports.
- [x] Implement token-aware chunking, bounded parallelism and merge for direct semantic extraction.
- [x] Wire `graphify extract --backend <provider>` to direct semantic extraction when no `--semantic` file is provided.
- [x] Keep CI on mocked provider calls by default, with real-provider UAT gated by explicit environment flags.
- [x] Add CI real-provider direct LLM UAT on `main` pushes and same-repository PRs only; no `workflow_dispatch`, no fork PR secret exposure.
- [x] Provision GitHub secrets: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`, `COHERE_API_KEY`.
- [x] Add optional local UAT instructions for `../matchID/deces-ui/` and a small synthetic text corpus using keys from local `.env`.
- [x] Update README translations for the new direct-backend contract; skills remain assistant-orchestration-first and do not need a command-flow change in this lot.
- [x] Run `npm run build`, targeted Vitest tests, full `npm test`, `npx graphify hook-rebuild`, and `portable-check` before final commit.
- [x] Publish direct-backend release as `graphifyy@0.7.5` after merge to `main` and tag CI pass.

**Optional local UAT after build:**

```bash
set -a
. ../entropic/.env
set +a
graphify extract ../matchID/deces-ui --backend anthropic --model claude-sonnet-4-6 --no-cluster --out /tmp/graphify-direct-anthropic
graphify extract ./tmp/direct-uat-corpus --backend openai --model gpt-5.5 --no-cluster --out /tmp/graphify-direct-openai
```

**Executed UAT:**
- [x] Real Anthropic direct backend on synthetic `/tmp` Markdown corpus: `5` nodes, `4` edges, `198` input tokens, `312` output tokens; no API key printed or persisted.
- [x] Real direct provider integration test on all providers from local `../entropic/.env`: Anthropic, OpenAI, Gemini, Mistral and Cohere all returned valid Graphify JSON.

**Current temporary backend table:**

```text
+-----------+-----------------------------------+-------------------------------+
| Provider  | Default model                     | Credential env                |
+-----------+-----------------------------------+-------------------------------+
| anthropic | claude-sonnet-4-6                 | ANTHROPIC_API_KEY             |
| openai    | gpt-5.5                           | OPENAI_API_KEY                |
| gemini    | gemini-3.1-pro-preview-customtools| GEMINI_API_KEY or GOOGLE_*    |
| mistral   | mistral-small-2603                | MISTRAL_API_KEY               |
| cohere    | command-a-03-2025                 | COHERE_API_KEY                |
+-----------+-----------------------------------+-------------------------------+
```

## Task J: Public Mystery Ontology UAT And Policy Calibration

**Files:**
- Modify: `spec/SPEC_PUBLIC_DOMAIN_MYSTERY_UAT.md`
- Modify: `spec/SPEC_ONTOLOGY_LIFECYCLE_RECONCILIATION.md`
- Modify: `PLAN.md`
- Later modify: platform skills and skill runtime profile commands
- Later modify/add: UAT profile files in `../public-domaine-mystery-sagas-pack`

**Boundary:** The public mystery corpus is an external UAT and UI mockup dataset. Graphify must not vendor the corpus and must not hard-code mystery-specific ontology concepts. The product feature is generic configurable evidence/reconciliation policy plus assistant-guided calibration.

- [x] Move the public UAT illustration to the standard pack state at `../public-domaine-mystery-sagas-pack/.graphify/`.
- [x] Keep source selection and regeneration notes in `../public-domaine-mystery-sagas-pack/examples/graphify-three-works/`.
- [x] Define the UAT ontology as project profile content, not Graphify built-ins.
- [x] Expand the public UAT to the richer MVP scope: `Character`, `Alias`, `Work`, `ChapterOrStory`, `Case`, `Event`, `Location`, `Object`, `Evidence`, `Organization`, `NarrativeRole`.
- [x] Specify source-grounded evidence policy with required source ref, required snippet, required confidence, recommended section ref and optional offsets.
- [x] Specify that evidence/reconciliation policy must be profile-configurable and deterministically validated.
- [x] Specify that skills may propose policy changes from sampled candidates but must emit dry-run profile patches/diffs and wait for approval.
- [x] Add a committed `graphify.yaml` and ontology profile to the public pack for the three-work UAT (commit `1694788`).
- [x] Add project-owned reconciliation decision/audit log paths to the pack without committing generated cache/runtime-local files (commit `1694788` extends `.gitignore` to exclude `profile-state.json`, `*.normalized.json`, `semantic-detection.json`, `registries/`, `applied-patches.jsonl`, plus `needs_update`, `branch.json`, `worktree.json`, `cache/`, `transcripts/`).
- [ ] Add `configure-reconciliation-policy` skill guidance: sample candidates, explain rule impact, propose deterministic profile patch, wait for user approval.
- [ ] Add CLI or skill-runtime support for policy-calibration dry-runs if the existing discovery commands are insufficient.
- [x] Generate candidate reconciliation queue from a public-pack-derived isolated UAT and validate it against the profile policy.
- [x] Demonstrate at least one accepted relation, one rejected candidate, one alias merge proposal and one weak-evidence review item in isolated UAT.
- [x] Ensure every accepted UAT decision cites source evidence and does not require exact offsets yet.
- [ ] Update README and skills to point to the public pack as the ontology studio/mockup UAT.
- [ ] Run `npm run lint`, `npm run build`, `npm test`, `npm run test:smoke` after runtime/skill changes.
- [ ] Regenerate Graphify state and run `node dist/cli.js portable-check .graphify` before committing any Graphify repo `.graphify` artifacts.

## Task K: Source-Grounded Wiki Entity Descriptions

**Files:**
- Add: `spec/SPEC_WIKI_ENTITY_DESCRIPTIONS.md`
- Modify later: `src/wiki.ts`
- Modify later: `src/ontology-output.ts`
- Modify later: LLM execution orchestration for wiki description generation
- Modify later: `src/cli.ts`, `src/skill-runtime.ts`, `src/skills/*`
- Modify later: README and translated READMEs
- Add/modify later: Vitest coverage

**Boundary:** Wiki descriptions are optional derived artifacts. They render as Markdown paragraphs in generated wiki pages, but their machine-readable source is a sidecar with provenance/cache metadata. They must not become authoritative ontology state and must not be written into `graph.json`.

- [x] Decide the first description style: short factual 3-6 sentence descriptions, not long article generation.
- [x] Decide activation policy: explicit opt-in only through CLI/config/skill.
- [x] Decide target scope: node/entity descriptions by default, community descriptions as a separate sub-option.
- [x] Decide execution model: reuse existing `assistant`, `direct`, `batch` and `mesh` LLM ports.
- [x] Decide storage model: render the paragraph in Markdown and keep sidecar JSON for provenance/cache.
- [x] Decide cache key: `target_id + graph_hash + prompt_version + mode/model`.
- [x] Decide evidence policy: no rendered description without source evidence refs.
- [x] Decide insufficient-evidence behavior: record `insufficient_evidence` in sidecar, omit Markdown paragraph.
- [x] Create the initial feature spec.
- [x] Add description sidecar schema and validation.
- [x] Render existing validated sidecars in wiki pages without calling any provider.
- [x] Add deterministic no-provider-call tests for node and community description rendering.
- [x] Add CLI render opt-in through `graphify export wiki|obsidian --descriptions` for existing sidecar indexes.
- [x] Add wiki description generation command/runtime path for assistant/direct, with batch/mesh kept as an explicit follow-up.
- [ ] Add generation-time `--wiki-descriptions` and `--wiki-community-descriptions` or equivalent config options.
- [x] Render validated descriptions in community wiki pages and god-node wiki pages.
- [ ] Extend validated description rendering to ontology entity pages once the entity-page export is wired to sidecars.
- [x] Add assistant-skill guidance for generating sidecars before wiki rendering.
- [ ] Add cache/invalidation tests.
- [ ] Add no-provider-call CI tests plus mocked direct backend tests.
- [ ] Run UAT on a small code fixture and on `../public-domaine-mystery-sagas-pack`.
