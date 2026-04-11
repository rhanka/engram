# TypeScript Port Execution Plan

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
- [x] Convert all 7 skill markdown files from Python to Node.js
- [x] Keep the work split into 13 atomic commits on top of `origin/v3`
- [x] Verify local build passes with `npm run build`
- [x] Verify local test suite passes with `npm test`
- [x] Verify packaging smoke test passes with a writable npm cache (`NPM_CONFIG_CACHE=/tmp/... npm run test:smoke`)
- [x] Keep the TypeScript command surface aligned with the Python CLI
- [ ] Push to origin
- [ ] Publish npm package

## Reality Check Before Continuing

- [x] Confirm the TypeScript CLI works via `node dist/cli.js --help`
- [x] Confirm the TypeScript CLI reports version `0.4.0`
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
  - [x] Verify `engram --version` returns `0.4.0` from the user-facing shell path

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
- [ ] Remove or absorb `ts/VALIDATION.md` once the remaining useful checks are covered here
- [ ] Decide whether packaging/test scripts should set a local npm cache by default for sandbox-safe runs

## Track 3 - Usage-Driven UAT Before Push

- [x] Run smoke-level UAT through the user-facing `engram` command path (`--version`, `--help`, `hook status`)
- [x] Run the TypeScript CLI through the user-facing `engram` command on a real local corpus
- [x] Verify `engram query "<question>"` works against the generated graph
- [x] Verify one platform install flow end-to-end from the TypeScript CLI
- [x] Verify hook install/status from the final CLI shape
- [ ] Record and fix any remaining Python vs TypeScript behavior gaps discovered during UAT
  - Remaining practical product gap: `/engram <path>` is still a skill workflow, not a packaged CLI command, in both Python and TypeScript

## Track 4 - Make Codex The Primary Skill Target

- [x] Verify the explicit Codex skill invocation that actually works in `codex exec`
  - [x] Confirm `$engram .` triggers the installed `engram` skill in Codex
- [x] Align Codex-specific install hints and always-on instructions with the verified invocation path
  - [x] Update the Codex install output to recommend `$engram .`
  - [x] Update `AGENTS.md` rules for Codex to point Codex at the installed `engram` skill
- [x] Remove Claude-centric wording from the Codex-specific skill and docs
  - [x] Update `engram/skill-codex.md`
  - [x] Update `ts/src/skills/skill-codex.md`
  - [x] Update the root `README.md`
- [ ] Decide whether Codex natural-language invocation should be documented as first-class or left undocumented until separately validated

## Commit Rollout

- [x] Commit 1 - close the TypeScript runtime/package contract, CLI surface, and verification helpers
- [ ] Commit 2 - align the non-Codex skill markdown files with the shipped runtime contract
- [ ] Commit 3 - make Codex use `$engram` end to end in Python/Codex skills, docs, and UAT evidence

## Release Gate

- [x] No documented package command in `ts/src/skills/*.md` is missing from the released CLI/public API
- [x] The default `engram` command path is the TypeScript one for local usage
- [x] Smoke-level product UAT is green from the user-facing command path
- [ ] Working tree is clean except for intentional tracked changes
- [ ] Push branch to origin
- [ ] Tag the release
- [ ] Publish the npm package
