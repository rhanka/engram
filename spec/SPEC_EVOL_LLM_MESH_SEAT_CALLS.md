# SPEC_EVOL_LLM_MESH_SEAT_CALLS

## 1. Status, Mandate, and Hard Invariants

- **Status**: Proposed design note (`docs/llm-mesh-claude-seat`), target dependency `@sentropic/llm-mesh@0.38.22`.
- **Owner mandate (2026-12-30)**: *"Faudrait que tu integres la derniere version llm mesh qui permet les appels claude avec siege via llm mesh stp"* and *"Engram est utilisable en CLI et en llm-mesh, appel siège."*
- **Non-negotiable invariants**:
  1. **Seat-only execution (zero API keys, zero pay-per-use)**: Mesh mode never reads `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `MISTRAL_API_KEY`, or `COHERE_API_KEY`, never constructs Vercel AI SDK direct clients, and never passes a metered `fallback` to `ClaudeCodeRuntimeClient`.
  2. **Provider allowlist**: Only **Claude** (`anthropic` via `claude-code` seat), **OpenAI** (`openai` via `codex` seat), **Mistral** (`mistral` via `mistral-vibe` seat), and **Gemini** (`gemini` via `cloud-code` seat) are permitted. **Muse (`muse` / `muse-code`) is forbidden** across all Engram mesh hosts (including `scrap` and `eval`, removing `"muse"` from `SEAT_WIRED`). `cohere`, `gcp`, and `local` have no allowed seat transport and are refused at preflight.
  3. **Identity fidelity**: Engram and `llm-mesh` never spoof or rewrite `User-Agent`, `originator`, OAuth `clientId`, or served model identity to work around a refusal. If a provider rejects a seat call (`401`, `403`, missing `user:inference`, terms enforcement, or `CodexRuntimeClient` `model_identity_mismatch`), Engram surfaces the refusal verbatim as a typed error and stops.
  4. **Credential boundary**: Engram never opens, logs, or serializes `:envelope` keyring secrets, OAuth URLs, `code#state` pastes, or refresh tokens. Only keyring `:index` and `:public` (`ownerScopeRef`) are inspected for scope discovery.

### Terms-of-Use Posture (`@sentropic/llm-mesh@0.38.22` README § LOT 1 & LOT 2)

| Account class | Publicly established (Anthropic docs, 2026-09-26) | Mesh 0.38.22 status & Engram rule |
| --- | --- | --- |
| Individual Pro/Max | Consumer Terms; native-app OAuth; third-party credential collection/storage/intermediation and routing on users' behalf prohibited. | Applicability to owner-enrolled local seats is **unverified**. Owner decision: each user assumes suspension/refusal risk; this allocates internal responsibility, not Anthropic permission. |
| Team / Enterprise | Commercial Terms; general third-party Claude.ai login and credential storage/intermediation restrictions stated across subscription plans. | Applicability and org-specific exceptions **unverified**. Official unmodified `claude` binary hosting permits end-user sign-in, but mesh credential projection compliance remains **unverified**. |
| Direct OAuth HTTP (`ClaudeDirectRuntimeClient`) | Requires an Anthropic-authorized public OAuth `clientId` with `user:inference`; `llm-mesh` rejects the native Claude Code client ID. | Ordinary Claude subscriptions lack an application `clientId`; Engram CLI seat calls therefore use LOT 2 (`ClaudeCodeRuntimeClient`), never client-ID spoofing. |
| API key / Console | Commercial Terms; customer-managed developer keys billed to key owner. | Out of scope for seat mode: API-key guidance does not authorize subscription-token substitution, and Engram seat mode forbids metered API keys. |

### LOT 1 Enrollment & Routing Policy Facts (`@sentropic/llm-mesh@0.38.22`)

- **Claude LOT 1 enrollment (`facade.enroll('claude-code', ...)` / `completeClaudeCredentialImport`)**: Uses provisional profile `claude-code-oauth-2.1.296-v1` requiring `user:inference` and a renewable grant (`accessToken`, `refreshToken`, `expiresAt`, `scopes`; <= 64 KiB; access-only setup tokens and duplicate refresh tokens per owner are refused). One grant equals one mesh account and one active refresh holder (source CLI must be logged out before import); refresh runs single-flight on acquire under keyring CAS (`>= 0.38.11`).
- **Codex & sibling seat enrollment (`llm-mesh-enroll`)**: `codex` enrolls via device flow (`CodexRuntimeClient` executes HTTPS SSE directly without exposing tokens); `cloud-code` (`--oauth-paste` / `--from-agy`) and `mistral-vibe` (browser PKCE) enroll into the same encrypted keyring (`SENTROPIC_LLM_MESH_KEYRING_DIR`, 32-byte key via `--keyring-key-env`).
- **Routing policy (`DEFAULT_ROUTE_POLICY`)**: Latest successful enrollment first, strict `stickyAccount: true`, same-transport preference, at most 3 attempts, 5-minute negative-health cache (`retest-preferred`), `rotateEquivalentAccounts: false`, and a fail-closed equivalence council (`2026-12-19.1`: zero automatic cross-model substitution without pinned benchmark evidence). Accounts are isolated by exact `ownerScopeRef` match against `VerifiedRoutingSubject` (pre-ownerScope local records fail closed unless explicitly bound once via `legacyAccountOwnerScopeRef`).

## 2. Current State vs Target CLI Architecture (`--backend mesh`)

Today, Engram splits LLM execution across two disconnected paths:
- `src/llm-mesh-core.ts` / `src/llm-mesh-bridge.ts` expose `createEngramMesh` (fail-closed `requireAuthResolver`) and `meshTextJsonClient`. `src/scrap/mesh-host.ts` wires in-process seats only for `engram scrap extract --model mesh:<alias>` (and `eval` judge), and still wires `MuseRuntimeClient`.
- `engram extract` (`src/cli.ts:3698-4005`), `update`, `label`, and `describe` only accept direct API-key backends (`anthropic|openai|gemini|mistral|cohere`), `claude-cli` (instruction-file emit), or `--{description,label}-mode assistant|direct` — even though `createDirectSemanticExtractionClient`, `generateCommunityLabels`, and `generateNodeDescriptions` already accept an injected `textClient: TextJsonGenerationClient`.

### Target Shared Seat Host and CLI Flags

Extract `src/scrap/mesh-host.ts` into a shared lazy module `src/mesh-seat-host.ts` (re-exported to `scrap` and `eval`) with `SEAT_WIRED = { "anthropic", "openai", "mistral", "gemini" }` and zero static runtime import of `@sentropic/llm-mesh` in mesh-free builds:

- `engram extract <path> --backend mesh --model <alias> [--owner-scope <ref>]`:
  - `--model` is **mandatory** (accepts `<catalog-id>[-effort]`, `mesh:<alias>`, or `anthropic:claude-{opus,sonnet,haiku}-5-5[-effort]`; Engram never invents a default model).
  - Bare Claude 5.5 IDs (`claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`) are gateway aliases in `0.38.22` that route to Codex/Cloud Code; `parseMeshAlias` refuses them for cross-family routing and requires `anthropic:claude-*-5-5[-effort]`, pinned to `transportProviderId: "claude-code"` via `pinClaudeCodeSeatPlanner`.
  - Owner scope resolves in order: `--owner-scope` -> `ENGRAM_MESH_OWNER_SCOPE` -> deterministic discovery from `sentropic-llm-mesh:accounts:index` + `:public` records.
- Enrichment stages (`extract`, `update`, `label`, `describe`, `wiki describe`):
  - Extend `--label-mode` and `--description-mode` to `'assistant' | 'direct' | 'mesh'`, using `--label-model` / `--description-model` (defaulting to `--model` during `engram extract --backend mesh`, subject to Owner Decision D2).

## 3. Mapping Engram Prompts onto Claude LOT 2 and Codex Seat Wire Limits

`meshTextJsonClient` currently builds every `GenerateRequest` with a `system` message (`SCRAP_EXTRACT_SYSTEM_PROMPT`), a `user` message (`Schema: <id>\n\n<prompt>`), `responseFormat: { type: "json-object" }`, optional `reasoning: { effort }`, and optional `maxOutputTokens`. Seat transports constrain that request differently:

| Wire dimension | Claude seat (`ClaudeCodeRuntimeClient`, LOT 2) | Codex seat (`CodexRuntimeClient`) | Engram mapping / resolution |
| --- | --- | --- | --- |
| Auth & transport | `claude-code` seat OAuth access projection -> host `ClaudeCodeCliRunner` spawning official `claude -p --output-format stream-json`. | `codex` device-enrolled seat grant -> direct HTTPS SSE to Codex Responses wire (`Bearer`, `chatgpt-account-id`, `session_id`, `originator: sentropic-llm-mesh`). | Both run through `facade.createRoutePlanner(runtime)` with `createEngramMesh` (`generateValidated`). Codex requires no external CLI binary. |
| `system` / `developer` messages | **Refused** (`claude_cli_unsupported`); requires exactly 1 `user` message unless `capabilities.history` is attested. | **Supported**: `collectCodexInstructions` folds `system`/`developer` messages into Responses `instructions`. | Claude seat projection folds `[systemPrompt ?? SCRAP_EXTRACT_SYSTEM_PROMPT, scrapExtractUserMessage(schema, prompt)]` into a single `role: "user"` text message. |
| `responseFormat` (`json-object`) | **Refused**: only `undefined` or `{ type: "text" }` is accepted. | **Not enforced on wire**: `buildCodexRuntimeRequest` sends plain text instructions without `text.format`. | Omit `responseFormat` on Claude seat projection. Both seats rely on prompt JSON framing + `parseJsonFromLlmText` fence stripping + `generateValidated` schema check before `attempt.complete(usage)`. |
| `reasoning` | Accepts `reasoning: { effort }` (`low..max` per model profile); rejects `budgetTokens`, `summary`, `enabled`. | Accepts `reasoning: { effort, summary }`; refuses `budgetTokens`. | Forward `{ reasoning: { effort } }` only from alias suffix (`-low`..`-max`). |
| `maxOutputTokens` | **Refused** (`claude_cli_unsupported`). | **Not enforced on wire**: omitted because Codex returns HTTP 400 `Unsupported parameter: max_output_tokens` (`quoteRoute` sets `outputCeilingEnforced: false`). | **Contract conflict**: `direct-llm-extract.ts` omits `maxOutputTokens` (fits as-is), whereas `textClientToCallLlm` (`label`, `describe`) and `scrap` pass `maxOutputTokens` under `llm-json-port.ts`'s "ceiling-to-honor" rule. Resolved per Decision D3 via input-chunk sizing + byte caps (`32 MiB` CLI stdout, `10 MiB` JSON parser). |
| Media, tools, multi-turn history | **Refused**: non-`text` parts throw `claude_cli_unsupported`; `history` & `tools` are `not-covered` (`--tools ""`). | Single-shot text fits; `model_identity_mismatch` thrown if served `model` differs from requested `modelId`. | All Engram text stages (`engram_extraction_v1`, `community-labels`, `node-descriptions`, `scrap-extract`) are single-turn tool-free text -> **fit**. Media, tool loops, and grammar-constrained decoding **cannot fit**. |

## 4. Qualified `ClaudeCodeCliRunner` Ownership and Fail-Closed Refusals

`@sentropic/llm-mesh` separates `ClaudeCodeRuntimeClient` (pure protocol guard, zero `node:child_process` imports, execution **`not-covered`** without host injection) from `@sentropic/llm-mesh/node`'s `NodeClaudeCodeCliRunner`:

- **What `NodeClaudeCodeCliRunner` enforces in `0.38.22`**: token-free `claude >= 2.1` `--version`/`--help` probe; child env allowlist (`PATH`, `LANG`, `LC_ALL`, `TZ`, `NO_COLOR`) purging `ANTHROPIC_*`, `CLAUDE_CODE_*`, `AWS_*`, `GOOGLE_*`, `GEMINI_*`, `AZURE_*`, `VERTEX_*`, `BEDROCK_*`; `CLAUDE_CODE_OAUTH_TOKEN` in child env only (never argv/logs, access token + real `expiresAt` only, never refresh token); isolated sandbox dir for `HOME`/`CLAUDE_CONFIG_DIR`/`XDG_*`/`cwd`; `--tools ""`, `--strict-mcp-config`, `--no-session-persistence`; fail-closed check that the stream-json `init` line reports empty `tools` and `mcpServers`; `1 MiB`/line and `32 MiB`/run stdout caps; process-group `SIGTERM` -> `2 s` -> `SIGKILL` teardown; quota translation into secret-free `ClaudeCliQuotaError` (429).
- **What `NodeClaudeCodeCliRunner` alone does NOT enforce (LOT 2 production requirements)**:
  1. **Default-deny network egress for the entire process tree** (OS network namespace/firewall allowing only qualified Anthropic inference origins and **blocking the OAuth token endpoint** so descendants cannot refresh or exfiltrate).
  2. **Verified `tmpfs` (`$XDG_RUNTIME_DIR`) `0700`/`0600` `O_EXCL | O_NOFOLLOW` + `lstat` projection and host-boot/runner-start orphan sweeps** (`NodeClaudeCodeCliRunner` uses `mkdtemp(os.tmpdir())`).
- **Ownership**: **h2a** (or the owner's host supervisor) owns OS-level confinement (netns egress filter, verified tmpfs, boot/start orphan sweeps) and supplies/attests `{ runner, capabilities: { protocol: "claude-code-stream-json-v1", cliVersion, source, qualificationRef } }`. Engram never claims production qualification on its own (see Decision D1 for workstation CLI invocation).
- **Mandatory preflight refusals (exit code 2 before any chunk runs, never API-key fallback)**:
  1. `@sentropic/llm-mesh` peer package absent (`missingMeshPeerError`).
  2. Requested alias resolves to `muse`, `cohere`, a bare Claude 5.5 gateway alias, or an unknown/retired catalog ID.
  3. Target is `anthropic` and no qualified runner/attestation is present (missing h2a runner attestation, `claude` binary missing or `< 2.1`, or confinement check failed).
  4. Keyring holds no eligible seat for the resolved `ownerScopeRef` (`no_account`, `no_active_account`, `reauth-required`, `account-removed`, `scope-mismatch`), naming transport diagnostic codes without printing credentials.

## 5. Images, Page Screenshots of Diagrams, and Video

- **Consequence of LOT 2 media refusal**: `ClaudeCodeRuntimeClient` rejects every non-`text` content part before process spawn, and `meshTextJsonClient` implements `TextJsonGenerationClient` only (not `VisionJsonAnalysisClient`). Therefore, `engram extract --backend mesh` **cannot inspect raw images, PDF page screenshots of architecture/BPMN diagrams, OCR figure crops, or video frames**. When `detect()` finds `files.image` or `files.video` without `--semantic`, `--backend mesh` exits non-zero at preflight with an explicit message rather than silently dropping visual entities/edges (OCR text layers capture box labels only, losing arrow/containment topology).
- **Remaining zero-API-key path**: the **interactive assistant session** (`$engram` skill, `engram extract --backend claude-cli`, or `dataprep.image_analysis.mode: assistant` per `SPEC_IMAGE_DATAPREP_ROUTING.md`). Engram writes vision/extraction instructions under `.engram/image-dataprep/` or `.engram/scratch/assistant-extract-instructions.md`; the active Claude Code / Codex / AGY session reads the diagram images directly under its interactive seat, writes `.caption.json` or `.engram/scratch/semantic.json`, and `engram extract --semantic .engram/scratch/semantic.json` (or `--backend mesh` for remaining text enrichment) completes the build.

## 6. Per-Seat Usage Measurement

| Signal | Returned by `@sentropic/llm-mesh@0.38.22` | Recorded by Engram (`--backend mesh`) |
| --- | --- | --- |
| Token counts | `ClaudeCodeRuntimeClient`: `{ inputTokens, outputTokens, totalTokens }` from CLI `result`. `CodexRuntimeClient`: `{ inputTokens, outputTokens, totalTokens, providerRawUsage }` (incl. `reasoning_tokens`). `CloudCode` / `Mistral`: canonical `usage`. Passed as `RouteAttemptUsage` (`estimated: false`) to `attempt.complete(usage)` and `attempt.recordOutcome(..., usage)` on validation failure. | Fix `createDirectSemanticExtractionClient` (`src/direct-llm-extract.ts`): read `result.audit.usage` from `TextJsonGenerationClient` instead of LLM-authored `fragment.input_tokens` (currently `0`). Sum `input`, `output`, `reasoning`, and `total` across `semantic_extract`, `community_labels`, and `node_descriptions` (including failed-validation attempts). |
| Served identity & attempts | `response.providerId`, `response.modelId`, Codex `providerMetadata.observedServedModelId`, plus `MeshAttemptCall[]` across pre-commit failovers. | Record `calls_total`, `failed_attempts`, `routed_mismatches`, `calls_by_model` (`<providerId>/<modelId>`), and 60-minute `calls_by_window` buckets in `.engram/scratch/analysis.json` (`seat_usage`) and report metadata. |
| Quota & rate limits | No dollar cost and no remaining seat percentage on HTTP 200. On 429 / 5-hour session limit: `ClaudeCliQuotaError` or normalized 429 with `retryAfterMs`; keyring `:public` updates `rateLimitUntil` / `explicitRetryUntil`. | Record `billing: "subscription_seat"`, `api_equivalent: "unknown"` (unless a mission `price_table` is explicitly supplied as in `scrap`), and `rate_limits: { count, max_retry_after_ms }`. Never log raw account IDs, emails, or tokens. |

## 7. Pin Bump `0.38.10` -> `0.38.22`: Breaking and Behavioral Changes

`package.json` pins `@sentropic/llm-mesh` at line 278 (`peerDependencies`: `">=0.38.0 <0.40.0"`, optional) and line 358 (`devDependencies`: `"0.38.10"`). Bump `devDependencies` to `"0.38.22"` and tighten `peerDependencies` to `">=0.38.22 <0.40.0"`. Diff audit of `0.38.10` vs `0.38.22` unpacked tarballs:

1. **Hard safety refusal codes on `AccountTransportAcquireError` (behavioral breaking risk in Engram)**: `0.38.22` widens `AccountTransportAcquireError.code` with `'account-removed' | 'scope-mismatch'`, mandating: *"hard safety refusals: consumers must branch on this code, never on message text."* In `src/llm-mesh-errors.ts:49-59`, `isSeatAcquisitionError` currently regex-matches `/AccountTransportAcquireError/i` on `String(error)`, causing `src/llm-mesh-core.ts:606` to `continue` across candidates on a `'scope-mismatch'` or `'account-removed'` error. **Required fix**: branch explicitly on `error.code`; `'scope-mismatch'` and `'account-removed'` must throw immediately without candidate failover.
2. **`RoutePlanner` priority executor method**: `RoutePlanner` adds optional `executePriorityAccountPlan?` (`RoutePolicy.accountFailover?: 'priority'`). `pinClaudeCodeSeatPlanner` (`src/scrap/mesh-host.ts:238-256`) enumerates planner methods manually and must forward `executePriorityAccountPlan` when defined.
3. **Keyring CAS (`>= 0.38.11`)**: `KeyringAdapter` adds optional `compareAndSetSecret?` and `compareAndSetSecrets?` (implemented on `EncryptedFileKeyring` and `InMemoryKeyring`), preventing concurrent `llm-mesh-enroll` and runtime refresh clobbering. Existing custom `KeyringAdapter` test doubles remain type-compatible because both methods are optional.
4. **Catalog, council, and license updates**: Adds `openai:gpt-6.3-astra`, `gemini:gemini-4-helium` (alias `gemini-helium`), `mistral:mistral-5-{flash,nano}`, `mistral:zai-glm-5-3-flash` (`glm-5.3-flash`), `mistral:deepseek-v4-1-flash-1017` (`deepseek-4.1-flash`), and `muse:muse-ember-1.1` (blocked by Engram's no-Muse rule). `ALIAS_FAMILY` must add `glm`, `zai`, and `deepseek` -> `"mistral"`. Built-in equivalence council advances to `2026-12-19.1` (`expiresAt: 2027-03-03T00:00:00.000Z`). Package license changes from `MIT` to `Apache-2.0` + `NOTICE` (matches Engram).

## 8. Ordered Implementation Lots and Fake-Runner Test Plan

All automated tests run completely offline with `InMemoryKeyring`, fake `RoutePlanner` / `ClaudeCodeCliRunner` / `CodexRuntimeClient` doubles, and egress traps (`tests/helpers/egress-traps.ts`) — **zero real credentials, zero live `claude` subprocesses, zero network**.

- **Lot 1 — Pin bump to `0.38.22` & safety refusal tightening**:
  - Update `package.json` (`devDependencies` `"0.38.22"`, `peerDependencies` `">=0.38.22 <0.40.0"`), lockfile, `isSeatAcquisitionError` (`scope-mismatch` / `account-removed` fail-closed), and `pinClaudeCodeSeatPlanner` (`executePriorityAccountPlan` forwarding).
  - *Tests*: `tests/llm-mesh-bridge.test.ts` — verify `scope-mismatch` and `account-removed` abort immediately even when `plan.candidateRefs.length > 1`, while `no_active_account` still fails over; verify priority-plan method forwarding.
- **Lot 2 — Shared `src/mesh-seat-host.ts` (no-Muse policy, runner qualification gate, Claude/Codex projection)**:
  - Promote `src/scrap/mesh-host.ts` to `src/mesh-seat-host.ts`; remove `muse` from `SEAT_WIRED` and default adapter clients; map `glm`/`zai`/`deepseek` to `"mistral"`; enforce qualified `ClaudeCodeCliRunner` attestation policy (per D1) with `fallback: undefined`; implement transport-aware request projection (single `user` text message, no `responseFormat`, no `maxOutputTokens` on Claude/Codex seats per D3).
  - *Tests*: `tests/mesh-seat-host.test.ts` — fake `ClaudeCodeCliRunner` asserting single `user` message, `reasoning.effort` passthrough, zero env API-key reads when `ANTHROPIC_API_KEY` is poisoned in env, hard refusal on `mesh:muse-wonder-1.0` / `mesh:muse-ember-1.1` / `cohere`, hard refusal on bare `claude-opus-5-5` vs success on `anthropic:claude-opus-5-5-high`, hard refusal when runner qualification/probe fails, and fake `CodexRuntimeClient` SSE stream test including `model_identity_mismatch` propagation.
- **Lot 3 — CLI `--backend mesh` & enrichment wiring (`extract`, `update`, `label`, `describe`)**:
  - Wire `--backend mesh --model <alias> [--owner-scope <ref>]` in `src/cli.ts`, plus `--label-mode mesh` and `--description-mode mesh`; fail closed at preflight when `files.image` / `files.video` are present without `--semantic`, pointing to the assistant session workflow.
  - *Tests*: `tests/cli-extract-mesh.test.ts` — end-to-end `engram extract --backend mesh` over a synthetic code+markdown fixture using injected fake Claude and Codex runners; verify `validateExtraction` rejection triggers `generateValidated` retry/failover before `attempt.complete`; verify image fixture exits code 2 before any runner call.
- **Lot 4 — Per-seat usage accounting across extraction and enrichment**:
  - Capture `result.audit.usage`, `attempts`, and `ClaudeCliQuotaError`/429 `retryAfterMs` across `direct-llm-extract.ts`, `community-labeling.ts`, and `node-descriptions.ts`; emit `seat_usage` in `.engram/scratch/analysis.json` and report summary; assert secret redaction.
  - *Tests*: `tests/mesh-seat-usage.test.ts` — assert exact `input`/`output`/`reasoning`/`total` sums from fake Claude (`result.usage`) and fake Codex (`providerRawUsage.output_tokens_details.reasoning_tokens`), failed-validation attempt token accounting, 429 `retryAfterMs` capture, and absence of fake tokens/account IDs anywhere under `.engram/`.

## 9. Owner Decisions Required Before Implementation

### D1 — Qualified `ClaudeCodeCliRunner` policy when `engram` is invoked from a terminal

| Option | Consequence |
| --- | --- |
| **A. Strict h2a runner only** | `anthropic` seat calls succeed only when launched under h2a's netns egress-confined runner attestation; standalone workstation `engram extract --backend mesh --model claude-*` refuses with `claude_runner_unqualified` until wrapped by `h2a run`. Strongest LOT 2 compliance; blocks bare terminal use without h2a. |
| **B. Two-tier attestation (Recommended)** | Require h2a's egress-confined runner by default in managed/daemon/CI runs, while allowing explicit workstation CLI opt-in (`--allow-workstation-claude-cli` or `ENGRAM_CLAUDE_SEAT_RUNNER=workstation-node`) to use `NodeClaudeCodeCliRunner` (`--tools ""`, sandbox env/dir) and stamp `qualificationRef: "workstation-unconfined-cli-v1"` in `seat_usage`. Honest attestation without blocking local CLI use. |
| **C. Unconditional `NodeClaudeCodeCliRunner` auto-probe** | Matches current `scrap/mesh-host.ts`: silently self-attests whenever `claude >= 2.1` is on `PATH`. Convenient, but blurs LOT 2's distinction between unconfined subprocess execution and default-deny egress qualification. |

### D2 — Default mode for `label` and `describe` during `engram extract --backend mesh`

| Option | Consequence |
| --- | --- |
| **A. Inherit mesh seat automatically (Recommended)** | `engram extract --backend mesh --model <alias>` runs semantic extraction, community labels, and node descriptions on the same mesh seat (unless `--no-label`, `--no-description`, or `--*-mode assistant` is passed). One single-command seat build produces a complete graph with zero pending instruction files. |
| **B. Keep `label`/`describe` in `assistant` mode unless `--label-mode mesh` / `--description-mode mesh` is explicit** | Preserves current default flag strings literally, but leaves `.engram/label-instructions/` and `.engram/description-instructions/` unfinished after an explicit `--backend mesh` run and consumes surprise extra commands. |
| **C. Require explicit `--label-mode` and `--description-mode` flags whenever `--backend mesh` is used** | Eliminates all implicit enrichment calls, at the cost of breaking single-flag CLI ergonomics (`engram extract . --backend mesh --model ...` fails usage check without two extra flags). |

### D3 — `maxOutputTokens` contract on seat transports (`ClaudeCodeRuntimeClient` & `CodexRuntimeClient`)

| Option | Consequence |
| --- | --- |
| **A. Transport-aware seat policy on `meshTextJsonClient` (Recommended)** | Seat clients omit wire `maxOutputTokens` where the transport cannot express it (Claude LOT 2 and Codex wire), rely on Engram's input-chunk budgets (`--token-budget`, description batch size, `MAX_COMMUNITIES`) plus `32 MiB`/`10 MiB` byte caps, and record `output_ceiling_enforced: false` in `seat_usage`. Direct API-key clients keep strict `maxOutputTokens` enforcement. |
| **B. Refuse any call carrying `maxOutputTokens` on Claude/Codex seats and omit it in `label`/`describe`/`scrap` mesh callers** | Keeps `TextJsonGenerationInput.maxOutputTokens` strictly fail-closed everywhere, at the cost of branching every caller (`textClientToCallLlm`, `scrap/extract.ts`) on `client.mode === "mesh"`. |
| **C. Silent strip in `wrapClaudeSeatClient` only (status quo in `scrap`)** | Hides the identical `outputCeilingEnforced: false` behavior on `CodexRuntimeClient` and leaves `llm-json-port.ts` documentation contradicting runtime behavior. |
