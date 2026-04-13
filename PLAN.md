# TypeScript Runtime Plan

## Status Snapshot

- [x] Create the TypeScript workspace in `ts/`
- [x] Port the core library modules to TypeScript
- [x] Port the extraction engine for 20 languages
- [x] Port graph build, clustering, analysis, report, export, wiki, serve, watch, ingest, benchmark
- [x] Add the TypeScript package/tooling scaffold (`package.json`, `tsconfig`, `tsup`, `vitest`)
- [x] Add the initial TypeScript CLI entry point
- [x] Port test fixtures
- [x] Port the automated test suite
- [x] Add Node.js CI/CD and npm publish workflow
- [x] Split active GitHub CI into root-level Python and TypeScript workflows
- [x] Convert all 7 skill markdown files from Python to Node.js
- [x] Keep the work split into 13 atomic commits on top of `origin/v3`
- [x] Verify local build passes with `npm run build`
- [x] Verify local test suite passes with `npm test`
- [x] Verify packaging smoke test passes with a writable npm cache (`NPM_CONFIG_CACHE=/tmp/... npm run test:smoke`)
- [x] Keep the TypeScript command surface aligned with the Python CLI
- [x] Add real automated coverage for the TypeScript MCP server path
- [x] Promote the TypeScript runtime from `ts/` to the repository root
- [x] Remove the Python workspace and Python CI from the repository
- [x] Keep the canonical MIT license at the repository root
- [x] Update the README to state clearly that this repository is the TypeScript port of the original project
- [x] Confirm the npm package name `engram` is still available
- [x] Confirm local npm authentication is valid for manual publish
- [x] Configure the GitHub Actions `NPM_TOKEN` repository secret
- [x] Validate the publish payload with `npm publish --dry-run`
- [x] Push to origin
- [x] Publish npm package

## Reality Check Before Continuing

- [x] Confirm the TypeScript CLI works via `node dist/cli.js --help`
- [x] Confirm the TypeScript CLI reports the aligned release version `0.3.17`
- [x] Confirm the default shell originally resolved `engram` to the legacy Python binary in `/home/antoinefa/.local/bin/engram`
- [x] Confirm `npm link` created the TypeScript binary in `/home/antoinefa/.npm-global/bin/engram`
- [x] Confirm `/engram <path>` is still a skill workflow entrypoint, not a packaged `engram` binary command
- [x] Confirm the real package contract is: npm CLI commands + `require('engram')` helpers used in the converted skills
- [x] Close the contract mismatch between `ts/src/skills/*.md`, the package public API, and `ts/src/cli.ts`

## Track 1 - Make The Product Usable

- [x] Make the default `engram` command resolve to the TypeScript binary for local UAT
  - [x] Build the CLI bundle in `ts/dist/`
  - [x] Create the linked npm binary with `npm link`
  - [x] Back up the legacy Python shim to `~/.local/bin/engram.python-backup-20260410`
  - [x] Repoint `~/.local/bin/engram` to the npm-linked TypeScript binary
  - [x] Verify `engram --version` returns the aligned release version from the user-facing shell path

- [x] Implement the real missing package contract used by the TypeScript skills
  - [x] Add `engram serve [graph]`
  - [x] Add `engram watch [path] --debounce <seconds>`
  - [x] Export the documented runtime helpers from `engram`
  - [x] Make `require('engram')` work from the built CJS bundle
  - [x] Accept the object/option-style helper signatures used in converted Node snippets where safe
  - [x] Update converted skill snippets for the remaining non-maskable issues (`Map` handling and `await` on async helpers)
- [x] Revert the temporary public `build|index` TS-only command to preserve strict Python CLI parity

- [x] Verify the existing implemented commands still work after contract changes
  - [x] `engram install`
  - [x] `engram claude install|uninstall`
  - [x] `engram codex|opencode|claw|droid|trae|trae-cn install|uninstall`
  - [x] `engram hook install|uninstall|status`
  - [x] `engram query <question>`
  - [x] `engram benchmark [graph]`
  - [x] internal `engram hook-rebuild`
  - [x] `engram serve [graph]`
  - [x] `engram watch [path]`

## Track 2 - Keep Docs And Plan Aligned With Reality

- [x] Use this file as the execution source of truth until push
- [x] Update the root README to match the Python/TypeScript CLI surface exactly
- [x] Reconcile the skill files with the final released CLI/package contract
- [x] Remove the old `ts/VALIDATION.md` during the root migration
- [ ] Decide whether packaging/test scripts should set a local npm cache by default for sandbox-safe runs

## Track 3 - Usage-Driven UAT Before Push

- [x] Run smoke-level UAT through the user-facing `engram` command path (`--version`, `--help`, `hook status`)
- [x] Run the TypeScript CLI through the user-facing `engram` command on a real local corpus
- [x] Verify `engram query "<question>"` works against the generated graph
- [x] Verify one platform install flow end-to-end from the TypeScript CLI
- [x] Verify hook install/status from the final CLI shape
- [x] Add end-to-end TypeScript coverage for `engram serve [graph]`
  - [x] Validate the MCP stdio handshake and tool listing
  - [x] Validate representative MCP tool calls against a fixture graph
  - [x] Cover the public `engram serve` path in automated verification
- [ ] Record and fix any remaining Python vs TypeScript behavior gaps discovered during UAT
  - Remaining practical product gap: `/engram <path>` is still a skill workflow, not a packaged CLI command, in both Python and TypeScript

## Track 4 - Make Codex The Primary Skill Target

- [x] Verify the explicit Codex skill invocation that actually works in `codex exec`
  - [x] Confirm `$engram .` triggers the installed `engram` skill in Codex
- [x] Align Codex-specific install hints and always-on instructions with the verified invocation path
  - [x] Update the Codex install output to recommend `$engram .`
  - [x] Update `AGENTS.md` rules for Codex to point Codex at the installed `engram` skill
- [x] Remove Claude-centric wording from the Codex-specific skill and docs
  - [x] Update `py/engram/skill-codex.md`
  - [x] Update `ts/src/skills/skill-codex.md`
  - [x] Update the root `README.md`
- [x] Run a real Codex end-to-end build on this repository
  - [x] Refresh the globally installed Codex skill from the repo before UAT
  - [x] Confirm `$engram .` generates `.engram/graph.json`, `GRAPH_REPORT.md`, and `graph.html`
  - [x] Confirm `engram query --graph .engram/graph.json "codex install"` works on the generated graph
- [x] Close the concrete Codex install/UAT gaps discovered during real-repo testing
  - [x] Fix `engram codex install` when `.codex` is a file instead of a directory
  - [x] Make `engram codex install` re-register the Codex hook even when `AGENTS.md` already exists
  - [x] Restore the full Codex skill pipeline in the packaged `skill-codex.md`
- [x] Confirm the current successful Codex skill pipeline still runs the Python graph build path
- [x] Decide whether Codex natural-language invocation should be documented as first-class or left undocumented until separately validated
  - [x] Keep only `$engram ...` as the documented Codex entrypoint until natural-language invocation is separately validated
- [x] Port the Codex skill build/update pipeline so Codex can drive the TypeScript runtime end to end instead of Python
  - [x] Add a dedicated TypeScript `skill-runtime.js` entrypoint for the Codex skill pipeline
  - [x] Make the Codex skill fail closed unless `.engram/.engram_runtime.json` reports `runtime: "typescript"`
  - [x] Complete a real-repo Codex run on `.` that finishes with the TypeScript runtime and writes the expected outputs

## Commit Rollout

- [x] Commit 1 - close the TypeScript runtime/package contract, CLI surface, and verification helpers
- [x] Commit 2 - align the non-Codex skill markdown files with the shipped runtime contract
- [x] Commit 3 - make Codex use `$engram` end to end in Python/Codex skills, docs, and UAT evidence
- [x] Commit 4 - harden Codex install/UAT on a real repo and record that the successful skill pipeline is still Python-backed
- [x] Commit 5 - move the Python runtime and Python tests under `py/` and repair top-level paths
- [x] Commit 6 - move Python packaging into `py/` and split root GitHub Actions into Python and TypeScript CI workflows
- [x] Commit 7 - port the Codex skill pipeline to the TypeScript runtime and require runtime-proofed UAT
- [x] Commit 8 - delete the Python runtime, promote TypeScript to the repo root, and keep the repo MIT-licensed

## Track 5 - Collapse To A Root TypeScript Runtime

- [x] Keep only the TypeScript runtime in the repository
  - [x] Delete the tracked `py/` workspace
  - [x] Delete the root Python CI workflow
  - [x] Remove the Python parity test from the TypeScript suite
- [x] Promote the packaged TypeScript runtime to the repository root
  - [x] Move `package.json`, `package-lock.json`, `tsconfig.json`, `tsup.config.ts`, and `vitest.config.ts` to root
  - [x] Move `src/`, `tests/`, and `scripts/` to root
  - [x] Remove the old tracked `ts/` workspace files after promotion
- [x] Realign repo metadata around the TypeScript-only runtime
  - [x] Update the active GitHub Actions workflow to run from root
  - [x] Remove Python-specific packaging and install instructions from the main README
  - [x] Keep the MIT license canonical at `LICENSE`
  - [x] Add an explicit acknowledgement that this repository is a TypeScript port of the original project

## Release Gate

- [x] No documented package command in `ts/src/skills/*.md` is missing from the released CLI/public API
- [x] The default `engram` command path is the TypeScript one for local usage
- [x] Smoke-level product UAT is green from the user-facing command path
- [x] Working tree is clean except for intentional tracked changes
- [x] The runtime used by Codex UAT is explicit and matches the target runtime under test
- [x] The npm package name is free on the public registry
- [x] A valid npm auth token is available for local publish
- [x] The `NPM_TOKEN` GitHub Actions secret is configured
- [x] `npm publish --dry-run` succeeds from the repository root
- [x] Push branch to origin
- [ ] Tag the release
- [x] Publish the npm package

## Track 6 - Prepare 0.3.18

- [x] Add Gemini CLI as a first-class platform target
  - [x] `engram install --platform gemini`
  - [x] `engram gemini install|uninstall`
  - [x] `/engram` custom command for Gemini CLI
  - [x] `GEMINI.md` + `.gemini/settings.json` project integration
  - [x] Automated Gemini integration coverage
- [x] Migrate the GitHub Actions npm publish job from `NPM_TOKEN` to Trusted Publishing
  - [x] Remove the workflow dependency on `NODE_AUTH_TOKEN`
  - [x] Add `id-token: write` for the publish job
  - [x] Configure npm Trusted Publishing for `rhanka/engram` and `typescript-ci.yml`
