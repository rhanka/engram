# GraphLM Corpus Projections (`engram`)

Spec: `spec/SPEC_ENGRAM_GRAPHLM_CORPUS.md` (cited **GC:n** for a line and **GC §Title** for a section), merged on `main` by #588 (`cb857417a`): 444 lines, blob `42195578f68552a08cd780b4ba8d27b936dc45da`, SHA-256 `e30d5a1ace02c4e254730593a2c9d369b1909d96b9f1ff7f47144b8832fd3bab`. This plan changes nothing in it and cites it by line. Plan author: Fable 5.2 (max), on the conductor's brief of 30 November 2026; the brief relays that design passes run on Fable while the OpenAI quota is out until 6 December. This file is the author's text for `plan/11-BRANCH_GRAPHLM_CORPUS.md`. It is neither a review verdict nor a commissioning act: [row 0](#row-0--plan) records both.

**Owner acts applied.** Translated from the brief, 30/11. The four decisions of GC §Four decisions for the owner are taken as recommended: **Q1 A** (GC:441), **Q2 A** (GC:442), **Q3 A** with the GraphLM grant recorded (GC:443; [Grant record](#grant-record)), **Q4 A** (GC:444). Builders are routed by kind: Muse 1.3 builds, Muse Wonder reviews. The workstation rule of 28/11 binds every heavy command ([Workstation rule](#workstation-rule)). The brief relays these acts; their primary conversation is a `missing source` for this author. The grant itself was read in the GraphLM repository.

**Reference heads and anchor status.** Engram receiving head at authoring: `origin/main` = `a51800648b3355ea285334ad36906e3f913eb711`. It is the local remote-tracking ref: `git fetch origin main` failed because the Git metadata of the authoring checkout is read-only. The spec pins its engram anchors at `37c66a89f5cbf04af56ba917d614c77982db849e` (GC:54). Five commits separate the two heads (#587 to #591). `plan/09-BRANCH_LIVE_GIT_INDEXING.md` and `plan/10-BRANCH_MEMORY_SESSION_JOURNAL.md` are byte-identical at both, so every `plan/09:n` and `plan/10:n` anchor of the spec holds. One cited engram file moved: `tests/memory-neutrality.test.ts` gained 57 lines, and the allowlist the spec cites at `:350–374` (GC:307) starts at `:358` on the receiving head. No other engram path cited by the spec differs between the two heads (`git diff --name-only`). GraphLM content pin: `0118045b379cf3a724ce8401ba319e3b82f5af4a` (GC:54). GraphLM grant commit: `72b61133ba9852889795b78e2d0a60cab38d05d2`, a descendant of the pin on `feat/graphlm-pilot`. A line number of this plan is a pointer, never an input ([Receiving head and guards](#receiving-head-and-guards)).

**Notation.** One repository: every path is repository-relative in engram. The spec writes a bare implementation file name for `src/corpus/` and a bare test name for `tests/corpus/` (GC:301); this plan writes the full paths. Allowed lists are exact files, never directory wildcards; a path marked `new` is created by the lot. Lots: `P00`–`P18` are the first delivery, called **P0** as in GC:297; then `C00`–`C08`, `D01`–`D07`, `E01`–`E05`, `F01`–`F02` and `W01`–`W10`.

## Objective

- [ ] Deliver P0: one real Arrow v1 release A from the committed TypeScript fixture, checked by the three producer commands and packed as the offline kit. P0 closes on the engram evidence **P0-producer** (GC:34, GC:46).
- [ ] Give GraphLM the four milestones it waits for, each with recorded digests: **P01**, **P13**, **P16**, **P18** ([Milestones GraphLM waits for](#milestones-graphlm-waits-for)).
- [ ] Order C (paired releases and the published head), D–F (coverage, scale, optional indexes) and the four wire fixture lots behind P0. The six live wire lots have no owning row and are not scheduled (GC:276).
- [ ] Run as the third plan of engram's one queue: a corpus lot yields to plans 09 and 10 on every shared file and slot ([Queue rule](#queue-rule)).
- [ ] Execute one logical change per lot: at most 150 non-test implementation lines (GC:299) and at most 12 changed files; split before exceeding, without dropping a gate.
- [ ] Zero Python in every lot, gate and job. Implementation and fixture generation are TypeScript and Node (GC:322).
- [ ] Treat every RED, GUARD and gate result as `unverified` until executed.

## Scope

- [ ] Allowed in this authoring turn: this one file, written at `.graphify/scratch/design/graphlm-evol/11-BRANCH_GRAPHLM_CORPUS.md`. No commit, no code or test change, no Track write, no edit of any spec, no read or write under `~/.codex`.
- [ ] Later branches touch only the exact Allowed files of their lot. A builder that needs another file stops and asks the conductor for a recorded scope amendment.
- [ ] Forbidden in every lot:
  - Python files, interpreters or build fallbacks.
  - An edit of `spec/SPEC_ENGRAM_GRAPHLM_CORPUS.md`. A lot that cannot be built as the spec writes it stops; the change is a spec amendment.
  - An edit under `engram-memory/` or of `src/storage/memory-projection.ts`. Both belong to the memory conductor (GC:242, GC:385).
  - A value import from `src/corpus/` into the closed extraction core (GC:126).
  - A new legacy `{source,target,…}` row constructor under `src/corpus/` (GC:307).
  - A direct `engram-memory/` import in a corpus test (GC:307).
  - A `file:` dependency in a tracked manifest, or an import from a neighbouring checkout, the GraphLM checkout included.
  - An implicit `npm` or `npx` download inside a gate.
  - The restricted-mode artefacts of GC:70–72 while the grant holds ([PD-01](#plan-dispositions)).
  - An export of `advanceFrame`, `latentQuery` or `learningReceipt` before their live lots have an owning row (GC:260).
  - A publication or a release cut: both belong to the engram conductor.
- [ ] Gate of this authoring turn: exactly one written path.

## Commissioning Order

Rows are in build order. A lot identifier is the spec's and is not a rank: P05 is built before P03, and P12 before P07. A lot starts only when every row of its “Depends on” cell is merged with a green gate and a recorded review, when the free-space floor of its disk class holds, and when the [queue rule](#queue-rule) grants its shared files. “Files” counts the numbered change set relative to the lot's recorded parent; read-only inventories and generated verification outputs are declared separately. The RED cases, the exact Allowed list and the literal gate of a lot are defined once, in the section named in its “RED and gate” cell. “Lines ≤” is the spec's ceiling on non-test implementation lines (GC:299). “ETA” is the spec's estimate in active engram engineer-days (GC:301), not a schedule. Disk classes: **A** 5 GiB, **B** 10 GiB, **C** 20 GiB ([Disk](#disk)).

| # | Lot | Files | RED and gate | Depends on | Build · Review | Shared with plans 09 and 10 | Lines ≤ | ETA | Disk |
|---|---|---:|---|---|---|---|---:|---:|---|
| 0 | **PLAN**: this plan, its review and the commissioning record (docs) | 1 | [Row 0](#row-0--plan) | Owner decisions of 30/11 | Conductor · Muse Wonder | — | — | — | A |
| P00 | **Independent conformance data**: the nine pinned GraphLM files, the notice and the lock | 11 | [P00](#p00--independent-conformance-data) | Row 0; the recorded grant | Muse 1.3 · Muse Wonder | None in grant mode (PD-01) | 90 | 0.5 d | A |
| P01 | **Contract assets**: lock verification, kit staging and kit asset reads | 2 | [P01](#p01--contract-assets) | P00 | Muse 1.3 · Muse Wonder | — | 90 | 0.5 d | A |
| — | Milestone **M-P01**: the contract bytes are locked in engram | — | [Milestones](#milestones-graphlm-waits-for) | P01 | Conductor | — | — | — | — |
| P02 | **Committed fixture**: two source files, deterministic Git A, the independent path oracle | 6 | [P02](#p02--committed-fixture) | P00 (PD-04) | Muse 1.3 · Muse Wonder | — | 115 | 0.5 d | A |
| P05 | **Identity and basis**: digests, strict intake, score basis | 2 | [P05](#p05--identity-and-basis) | P01 | Muse 1.3 · Muse Wonder | — | 130 | 0.5 d | A |
| P03 | **Source bytes**: the committed plan and the blobs it names | 3 | [P03](#p03--source-bytes) | P01, P02, P05 (PD-05) | Muse 1.3 · Muse Wonder | — | 135 | 0.75 d | A |
| P04 | **Split preflight**: rights and connected components before any extractor | 2 | [P04](#p04--split-preflight) | P01, P03 | Muse 1.3 · Muse Wonder | — | 145 | 0.75 d | A |
| P06 | **Byte evidence**: exact UTF-8 spans | 2 | [P06](#p06--byte-evidence) | P03, P05 | Muse 1.3 · Muse Wonder | — | 135 | 0.75 d | A |
| P12 | **Physical schema**: the Arrow descriptor, the lazy host, the dependency closure | 4 | [P12](#p12--physical-schema) | P01; may run beside P02–P11 | Muse 1.3 · Muse Wonder | `package.json`, `package-lock.json` | 140 | 1 d | B |
| P07 | **Source occurrences**: the sink in the closed core, the host binding | 3 | [P07](#p07--source-occurrences) | P04, P06; the announcement to the plan/09 conductor | Muse 1.3 · Muse Wonder | `src/extract-core.ts`, a member of plan/09's closed set | 150 | 1 d | B |
| P08 | **Accepted fragments**: frozen fragments and their catalogue | 2 | [P08](#p08--accepted-fragments) | P07; the ruling of PD-08 | Muse 1.3 · Muse Wonder | — | 135 | 0.75 d | A |
| P09 | **Sources and entities**: five row projectors and the typed fixture | 3 | [P09](#p09--sources-and-entities) | P08 | Muse 1.3 · Muse Wonder | — | 140 | 0.5 d | A |
| P10 | **Assertions and citations**: supports and ordered evidence | 2 | [P10](#p10--assertions-and-citations) | P08; may run beside P09 | Muse 1.3 · Muse Wonder | — | 145 | 1 d | A |
| P11 | **Membership and coverage**: hyperedges, fragments, coverage | 2 | [P11](#p11--membership-and-coverage) | P09 | Muse 1.3 · Muse Wonder | — | 135 | 0.5 d | A |
| P13 | **Shards**: bounded batches, two files per table, the L04 replay adapter | 3 | [P13](#p13--shards) | P09, P10, P11, P12 | Muse 1.3 · Muse Wonder | — | 145 | 0.75 d | A |
| — | Milestone **M-P13**: engram writes the L04 golden tables as Arrow shards | — | [Milestones](#milestones-graphlm-waits-for) | P13 | Conductor | — | — | — | — |
| P14 | **Immutable manifest**: the producer schema, the sealed envelope, the handoff candidate | 4 | [P14](#p14--immutable-manifest) | P13 | Muse 1.3 · Muse Wonder | — | 150 | 0.75 d | A |
| P15 | **Physical verification**: refusal before open | 2 | [P15](#p15--physical-verification) | P14 | Muse 1.3 · Muse Wonder | — | 140 | 0.75 d | A |
| P16 | **Logical verification**: identities, joins, the eight L06 rules | 2 | [P16](#p16--logical-verification) | P15 | Muse 1.3 · Muse Wonder | — | 145 | 0.75 d | A |
| — | Milestone **M-P16**: both sealed L04 replay directories pass engram's own verification | — | [Milestones](#milestones-graphlm-waits-for) | P16 | Conductor | — | — | — | — |
| P17 | **Headless CLI**: the three commands and their receipts | 4 | [P17](#p17--headless-cli) | P16; the ruling of PD-10; rebased on any open branch that lists `src/cli.ts` | Muse 1.3 · Muse Wonder | `src/cli.ts` | 150 | 0.75 d | B |
| P18 | **Packed handoff**: `./corpus`, the offline kit, the P0-producer evidence | 7; 9 with the registry pair | [P18](#p18--packed-handoff) | P17 | Muse 1.3 · Muse Wonder | `package.json`, `tsup.config.ts`, `scripts/fixtures/packed-surface/check-esm.mjs`, `tests/shared-provenance-chunk.test.ts`; the registry pair on drift | 145 | 0.75 d | B |
| — | Milestone **M-P18**: the kit and the handoff are delivered; P0 closes on P0-producer | — | [Milestones](#milestones-graphlm-waits-for) | P18 | Conductor | — | — | — | — |
| C00–C08 | Paired releases and the pilot data gate | — | [C](#c--paired-releases-and-the-pilot-data-gate) | P18 | Muse 1.3 · Muse Wonder | See the section | — | 8.75 d | A, B |
| D01–F02 | Wider coverage, scale and optional indexes | — | [D–F](#df--wider-coverage-scale-and-optional-indexes) | P18; C for E and F | Muse 1.3 · Muse Wonder | See the section | — | 8 d; 5.5 d; 1.5 d | A, B, C |
| W01, W02, W05, W08 | Wire fixture lots | — | [W](#w--wire-fixture-lots) | P01 | Muse 1.3 · Muse Wonder | — | — | 4 d | A |

Five placements are deliberate.

1. **P00 is alone at the head, and it is data only.** Every later conformance test reads the bytes it vendors (GC:68). With the grant recorded, P00 shares no file with plans 09 and 10 and can start as soon as row 0 is recorded.
2. **P05 is built before P03.** The spec gives P05 one dependency, P01 (GC:344), and puts the refusal of duplicate keys, malformed Unicode and out-of-range numbers at intake (GC:130). The first intake of the producer is the committed plan of P03. P05 owns that strict intake once, and P03 imports it (PD-05). The added edge puts P05, half a day, on the longest chain.
3. **P12 runs beside the source chain.** It depends on P01 alone (GC:351) and takes the class B slot early, when neither receiving plan has a row ready, so that its root-file change is merged long before P13 needs it.
4. **P07 is the one entry into plan/09's closed set.** It is announced before its branch exists and waits for every open branch of plans 09 and 10 that lists a file of that set ([Queue rule](#queue-rule)).
5. **Three milestones precede the delivery.** M-P01, M-P13 and M-P16 hand GraphLM recorded digests and lane artefacts before P18, so that its reader work does not wait for the kit ([Milestones](#milestones-graphlm-waits-for), PD-13).

The longest dependency chain of P0 is `P00 → P01 → P05 → P03 → P04 → P07 → P08 → P09 → P11 → P13 → P14 → P15 → P16 → P17 → P18`: 10.25 of the 13.5 engineer-days of the spec's low estimate (GC:373). With the spec's own dependency cells it is 9.75; the edge of PD-05 adds the half day of P05. This is the author's arithmetic over the ETA cells; queue time, the one-heavy-command rule and the single class B slot are excluded.

## Commissioning Rules

### Queue rule

**The corpus lots are the third plan of engram's one queue (GC:305).** plan/09 and plan/10 already share one merge queue and one release train per repository (`plan/10:221–225`). Four rules add plan/11 to them.

1. *One merge queue.* A corpus branch that lists a file another open branch of plan/09 or plan/10 lists waits for that branch to merge, then rebases on it. The corpus lot never asks the other plan to wait. The same holds for a required persistent change of a generated file.
2. *Slots.* The limit of `plan/09:141` counts the worktrees of the three plans: one of class B and two of class C at the same time. Plans 09 and 10 take a free slot first. A class B corpus row (P07, P12, P17, P18 and the class B rows of the later phases) takes the slot only when neither receiving plan has a row ready for it, and preempts no open row. The conductors record each grant.
3. *One release train.* No lot of this plan cuts a release, and this plan defines no checkpoint of its own. The kit of P18 packs the receiving branch's version, which the tarball guard pins (GC:309; `scripts/substrate-tarball-acceptance.mjs:54`, `0.28.0` at authoring). `./corpus` reaches npm in the next release the engram conductor cuts from `main` after P18 merges. GraphLM's P0 consumes the private kit, never an npm release.
4. *Commissioning check.* At commissioning, and again at the start of each branch, the conductor reads the open branches and the cut schedule of both receiving plans and records them (GC:305).

| Shared file | Corpus rows | Receiving-plan side | What the corpus row does |
|---|---|---|---|
| `src/extract-core.ts` | P07 | plan/09's closed extraction set (`scripts/build-live.mjs:208–218`), compiled into the neutral live package (`scripts/check-live-package.mjs:534–541`); plan/10 row 13 shares that package's packed-surface set (`plan/10:249`) | Announces P07 to the plan/09 conductor before the branch exists. Starts only while no branch of either plan lists a file of the closed set or of the packed-surface set. Rebases on the last one merged. |
| `package.json`, `package-lock.json` | P12, P18 | plan/10 rows 4, 11c, 11b, 58, 65, 69 and every release commit (`plan/10:249`); dependency-update branches | Waits and rebases. P12 and P18 never run at the same time. |
| `tsup.config.ts`, `scripts/fixtures/packed-surface/check-esm.mjs`, `tests/shared-provenance-chunk.test.ts` | P18 | Every plan/10 row that adds a public subpath, rows 65 and 69 included (GC:305; `plan/10:1350–1352`) | Waits and rebases. Adds `./corpus` to the expected export keys of the receiving head, whatever keys that head holds. |
| `src/cli.ts` | P17 | plan/09 (`plan/09:211`, `plan/09:244`) and any other open branch | Waits and rebases (GC:356). |
| `src/extraction-batch.ts`, `src/direct-llm-extract.ts` | D01 | plan/10 row 37 (`plan/10:959`), merged as #574 at authoring | Rebases on the receiving head and on any later branch that lists either file (GC:403). |
| `registry/entries.v1.json`, `registry/publisher-assets.v1.json`, `src/workspace/tokens-st-css.generated.ts` | Every build; numbered in P18 on drift | plan/10 rows 3, 11c, 11b, 32–35 and every release commit (`plan/10:268`) | Follows the restoration rule of [Receiving head and guards](#receiving-head-and-guards). Required drift makes the file a numbered shared file. |

*Reading at authoring, not an input of a lot.* The exports map of the receiving head holds neither `./h2a-lineage` nor `./dreaming` (`package.json:12–71`): plan/10 rows 65 and 69 are not merged and will reach P18's shared files first. The registered worktrees include four memory branches (`feat/memory-sj2c`, `feat/memory-sj15`, `feat/memory-4e2`, `feat/memory-3e2`); their row numbers are the memory conductor's record. Open dependency-update pull requests touch the root manifest and lock.

### Workstation rule

**Binding for every builder and every reviewer (owner, 28/11; GC:311).**

- Run every heavy command through one shared lock, one at a time across all lanes: `nice -n 19 flock /run/user/1000/engram-heavy.lock <command>`. Heavy means `tsc`, `npm run lint`, `npm run build`, `build:server`, a full or multi-file Vitest run and mutant batches. The spec adds scale runs and every guard that itself builds or packs (GC:311): `scripts/build-live.mjs`, `scripts/check-live-package.mjs`, `npm run test:substrate-tarball`, `scripts/check-packed-surface.sh`. This plan also wraps each single-file Vitest run, as the spec's own examples do (GC:316).
- Never run two heavy commands in parallel: no background `tsc`, no parallel mutant workers, one Vitest worker, no file parallelism.
- Acquire the lock at the outer command only (GC:311). A command that already runs under the lock never calls `flock` again on the same file: it would wait for itself.
- Put every copy, fixture repository, probe, package install, cache and scratch under `/home/antoinefa/.cache-tmp/engram-lanes/<run-name>/`, never under `/tmp`. Set `TMPDIR`, `TMP` and `TEMP` there. Remove the run directory when the lot is done.
- On a fresh copy, build before lint and before any test that resolves generated root declarations (GC:311).
- GraphLM runs its native checks in its own lane under the same rule (GC:322).

**Lane preamble.** Run it once, in `bash`, from the root of the lot's worktree, in the shell that then runs the gate. Every gate of this plan assumes it.

```sh
: "${LOT:?set LOT to the row and the role, for example p05-build or p05-review}"
RUN="/home/antoinefa/.cache-tmp/engram-lanes/plan11-$LOT"
mkdir -p "$RUN/tmp"
export TMPDIR="$RUN/tmp" TMP="$RUN/tmp" TEMP="$RUN/tmp"
HEAVY='nice -n 19 flock /run/user/1000/engram-heavy.lock'
VT='npx --no-install vitest run --configLoader runner --maxWorkers=1 --no-file-parallelism'
df -BG --output=avail,target . "$RUN"
```

The last line prints the free space of both filesystems; the lot aborts below the floor of its class. A gate is the ordered list of its commands: stop at the first nonzero exit. When the lot is merged or abandoned: `rm -rf -- "$RUN"`.

### Builders and reviewers

**One routing, by kind (owner, 30/11).** **Muse 1.3** builds every lot. **Muse Wonder** reviews every lot. Their launch names in the installed h2a launch table are `muse-spark-1.3` and `muse-wonder-1.0` on the `muse` profile; the conductor's launch record is the authority for the name and the effort. The difficulty classes of plans 09 and 10 (Neon, Hydrogen, Ember) are not used here, and the sentence of `plan/10:245` that excludes Muse 1.3 speaks of plan/10 only.

- The builder of a lot is never its reviewer; the routing guarantees it.
- A builder that meets a failing gate it cannot fix inside its Allowed list stops and reports to the conductor, who decides between a split and a recorded scope amendment. The lot does not widen its scope. This plan names no second builder class (PD-12).
- The reviewer receives the diff, the lot's section and the lot record. It checks the RED evidence against the recorded base, the Allowed list against the changed paths, the line count against the ceiling, and each named case against the executed case names. It re-runs a command only through the lock, in its own run directory.
- A row merges on a green gate and a recorded review GO. Row 0 is reviewed as a document.

### Disk

The classes and floors are those of plan/09 (`plan/09:135–141`), as the spec assigns them (GC:308): **A**, focused engram suites, 5 GiB free; **B**, a lot that builds, packs or installs a tarball or runs a package lane, 10 GiB and the shared package-lane slot; **C**, 20 GiB, used in this plan by D07 alone, for more than 2.5 GiB of distinct output, spill, verification and clean and resumed copies (GC:308, GC:409). Free space is measured live, at the start of a lot and before each run of its gate, on the filesystem of the worktree and on the one of the run directory, and on the Docker data root if a lot uses it; no row of P0 does. A lot aborts below its floor. If the measured data and scratch need more than the floor, the lot reserves that space before it starts (GC:308). Every lot removes its fixtures, caches and run directory at the end, and its record gives the peak space it used. Reading at authoring, not an input: 74 G free of 935 G on `/` (92 % used), 13 worktrees registered for this repository.

### Receiving head and guards

**Receiving-branch confirmation (GC:306).** The first act of every branch is to read again, at its receiving `origin/main`, each anchor its section cites, the exact Allowed paths, the pending shared branches and the actual package and guard inventories. It records the head and every anchor that moved. A proposed RED that already passes on the receiving base is relabelled GUARD with a discriminating mutation (GC:299).

**Verification sets, inherited by name.** They are those of `plan/10:308–318`; read-only permits inventory consumption, never an edit.

| Set | Rows of this plan | What it adds to the row |
|---|---|---|
| **V-E** | Every lot | Read-only: `package.json`, `package-lock.json`, `tsconfig.json`, `tsup.config.ts`, `vitest.config.ts`, `scripts/check-no-python.mjs`, `scripts/gen-mcp-memory-assets.mjs`, `scripts/gen-st-tokens.mjs`. Generated: `registry/entries.v1.json`, `registry/publisher-assets.v1.json`, `src/workspace/tokens-st-css.generated.ts`, ignored `dist/` and scratch. |
| **V-E-PACK** | P12, P17 (PD-09), P18, and every later row that changes root packing or exports | V-E plus `scripts/substrate-tarball-acceptance.mjs`, `scripts/substrate-installed-acceptance.mjs`, `scripts/check-packed-surface.sh`, `.github/workflows/typescript-ci.yml`, and the fixtures under `scripts/fixtures/substrate-consumer/` and `scripts/fixtures/packed-surface/`. Generated: archives and installed consumers in the run directory. |
| **V-E-LIVE** | P07 | V-E plus `engram-live/package.json`, `engram-live/tsconfig.json`, `scripts/build-live.mjs`, `scripts/check-live-package.mjs`, `tests/live-neutrality.test.ts`, `tests/live-package.test.ts`. Generated: `engram-live/dist/` and the live-guard archives. All six stay read-only in P07. |

**Derived files.** Every build may regenerate the two registry files and `src/workspace/tokens-st-css.generated.ts` (GC:306). A source-head-only or byte-identical regeneration is restored to the pre-gate bytes after it is recorded. A changed asset digest or changed token CSS is never restored to hide drift: the file joins the numbered change set, and the lot is split if that exceeds 12 files (`plan/10:268`). The hosted lane fails any build that leaves a tracked file changed (`.github/workflows/typescript-ci.yml:36–40`).

**Memory neutrality (GC:307).** Every corpus test, C02 and W02–W10 included, reaches memory behaviour only through the product entry under test, with an injected fixture port where one is needed. No corpus test imports from `engram-memory/`: the neutrality suite follows every test file that does and refuses each of its edges to `src/**` that the allowlist does not name (`tests/memory-neutrality.test.ts:358` on the receiving head). A memory-facing lot runs `tests/memory-neutrality.test.ts` in its gate and does not edit it. No lot of this plan writes under `engram-memory/`.

**Row constructors (GC:307).** Under `src/corpus/` a row is built with `subject_id` and `object_entity_id`. The writer inventory walks `src/` and reports every object literal that holds `source` and `target` with a relation, a confidence, evidence observations or a spread (`tests/helpers/multi-links-inventory.ts:105–110`, `:145–148`). Every lot that adds or changes a file under `src/` therefore runs `tests/multi-links-acceptance.test.ts` in its gate. A lot that needs a new legacy writer site stops: it must first name `tests/fixtures/multi-links/writer-allowlist.json` in its Allowed list and justify the exact site.

**Closed core (GC:126, GC:309).** The static value-import closure of `src/extract-core.ts` holds only `node:` builtins other than `node:module` and the four files of the enumerated set (`scripts/build-live.mjs:208–218`, `:299–334`). P07 is the only lot of this plan that edits a member of that set.

**Gate conventions.** A gate command is literal and runnable from the repository root after the [lane preamble](#workstation-rule). Installed tools only: `npx --no-install`, never a bare `npx`. Dependencies come from the lockfile, as the hosted lane installs them (`.github/workflows/typescript-ci.yml:30–31`). An absent fixture, a skipped guard or zero collected cases fails the gate (GC:306). Every gate ends with `node scripts/check-no-python.mjs` (GC:311). After the gate, `git status --short --untracked-files=all` shows the numbered change set and nothing else. The hosted lane then runs the build and the whole suite on Node 20, 22 and 24 in a clean checkout with no sibling clone (`.github/workflows/typescript-ci.yml:15–43`): with the vendored bytes, that run is the evidence that no corpus test reads the GraphLM checkout (GC:68). It is also the net for the existing suites that scan the whole `tests/fixtures/` directory and therefore see the corpus fixtures: `tests/pipeline.test.ts:29` does, with bounds and no exact count at the receiving head.

**Network (GC:68, GC:365).** The spec asks for networking to be disabled during the workstation lane tests after the inputs are staged, and for the kit install of P18 to run disconnected. It names no mechanism (`source-gap`, PD-11). Tier 1: run the command under `unshare --map-root-user --net --`, when the lane permits it; the probe and its exit are recorded. Tier 2, where the probe is refused: run with `npm_config_offline=true` from a run directory that has no sibling GraphLM checkout; the lot record states `partial` isolation, since no process-level block is in place. The authoring sandbox refused the probe.

### Lot rules

**How to execute a row (GC:299).** Write the named failing case on the recorded base. Observe the specified failure. Implement through the production entry. Pass the case and its neighbours. The case names of this plan are fixed: a branch may add cases, and renames or removes one only through a recorded scope amendment.

**Read-only inputs of every lot.** The spec and, once P00 has delivered them, its ten byte sets under `tests/fixtures/corpus/l04/` are read-only verification inputs of every lot, whether or not the lot's “Allowed verification” line names them.

**Lot size.** The ceiling of a row binds the non-test implementation lines it adds or removes: implementation and packaging scripts, schema-generation logic and authored production configuration count. Authored JSON Schema files are exempt. Tests, fixtures, generated lockfiles, the mechanically derived producer schema of P14 and the pinned upstream files are reported separately in the complete diff (GC:299). A lot also changes at most 12 files, the limit of plans 09 and 10 (`plan/10:15`); every row of this plan fits (PD-18). An oversized lot is split on a testable boundary before work starts. The spec names two boundaries: P07 between core range capture and host import binding, P18 away from the export-map change (GC:299).

**Lot record (GC:322).** For each exit the lot retains its base and head, the implementation-line and full-diff counts, the exact commands, the executed case names, the RED and GREEN results, the artefact digests and the measured free space and peak use. The record is the body of the lot's pull request, and the conductor's Track entry points to it. A lot does not edit this plan. Where the conductor wants the row's checkboxes and one evidence paragraph in this file, as plan/10 does, it authorizes that tracking edit for the row; the file then counts in the row's set, and every row has room for it (PD-14).

**One owner file per symbol.** Each corpus symbol has one owner file and one lot that creates it; every later lot imports it.

| Symbols | Owner file | Created by |
|---|---|---|
| Lock verification, kit staging, verified kit asset reads under `ENGRAM_CORPUS_KIT` | `src/corpus/contract-assets.ts` | P01 |
| `D(domain, value)`, the canonical bytes it hashes, strict JSON intake, the score-basis fields | `src/corpus/identity.ts` | P05. It reuses the graph canonicalizer of `src/ontology-guardian/canonical.ts:24–62` and never the NFC-normalizing helper of `engram-memory/` (GC:130) |
| Committed-plan validation and blob reads | `src/corpus/sources.ts`, with the authored schema `contracts/engram-corpus-committed-plan-v1.json` | P03 |
| Rights and connected-component preflight | `src/corpus/split.ts` | P04 |
| UTF-16 to UTF-8 conversion, exact spans, evidence identity inputs | `src/corpus/spans.ts` | P06 |
| The occurrence sink type | Declared locally in `src/extract-core.ts`, or imported with `import type` | P07 |
| The host that validates UTF-8, supplies the sink and binds the named import | `src/corpus/occurrences.ts` | P07 |
| `VersionedFragment`, the frozen fragment, the fragment catalogue, the derivation version string | `src/corpus/fragment-input.ts` | P08 |
| Row projectors | `src/corpus/source-rows.ts`, `src/corpus/assertion-rows.ts`, `src/corpus/membership-rows.ts` | P09, P10, P11 |
| Descriptor binding and the lazy `import("apache-arrow")` | `src/corpus/arrow.ts` | P12 |
| Sorting, sharding and IPC encoding | `src/corpus/shards.ts` | P13 |
| Schema derivation, the sealed envelope, `release_id`, the logical-state digest | `src/corpus/manifest.ts`, with `contracts/engram-corpus-release-v1.json` and `contracts/engram-handoff-v1.json` | P14 |
| Physical and logical verification | `src/corpus/verify-files.ts`, `src/corpus/verify-rows.ts` | P15, P16 |
| The three commands and the receipt bodies | `src/corpus/commands.ts`, `src/corpus/receipts.ts` | P17 |
| The public entry: `writeTrainingProjection`, `verifyRelease`, `verifySplit` (GC:202) | `src/corpus/index.ts` | P18 |

### Owner decisions in the lots

| Decision | What it fixes | Where it binds |
|---|---|---|
| **Q1 A** (GC:441) | Engram versions the namespaced assertion key and keeps the origin refs. A committed AST symbol uses its scoped entity ID as subject. A revision-bound origin needs a reviewed occurrence crosswalk: the source repository's code owner reviews the old and new path, the blob, the occurrence range and the resolved binding. The crosswalk, signed or otherwise authenticated, is stored in the purpose-scoped handoff evidence catalogue and addressed by digest in `mapping_pins` and in both producer receipts. Absent or ambiguous occurrence evidence gives additive observations and `source-gap`. | P05 (the key and its versioned domain), P10 (origin refs kept; no identity by name), P14 and P17 (`mapping_pins` present, and empty for the fixture, GC:237). The fixture needs no crosswalk (GC:441). No lot of P0 or C builds a crosswalk review: the first revision-bound origin that needs one is recorded as `source-gap` and raised to the conductor. |
| **Q2 A** (GC:442) | The first release comes from the owned, redistributable committed TypeScript fixture, for conformance. Later sources are named Git trees or paper editions with explicit permitted use. Managed or revocable memory needs a separate purpose grant, a lease and a terminal exclusion proof. | P02 (the fixture and its `NOTICE`), P03 and P14 (`byte_view=committed-source`, GC:225). No P0 lot reads memory. C05 carries the exclusion proof; nothing before it hands over managed memory. |
| **Q3 A** (GC:443) | Engram authors the producer-release schema, the handoff schema candidate, the TypeScript writer and the conformance delivery. GraphLM owns its Rust reader, its tokenizer and its L13 intake. The Arrow profile digest is frozen; a change of meaning or of a required feature needs both readers' replay. | P00 and P01 (the grant and the lock), P12 (the profile, bound by its exact bytes), P14 (the one schema candidate, which L13 adopts by digest, GC:209), P18 (the kit). |
| **Q4 A** (GC:444) | The engram checkpoint conductor owns the active pointer and the rollback: the single-host file publisher and its fenced compare-and-swap receipt, per scope and purpose. | P0 ships by digest and has no pointer. C00, C03 and C04 build and qualify the publisher. A publication or a rollback on a scope that is not a test scope inside a run directory is a conductor act, never a builder act. |

### Grant record

**Q3 A, with the grant recorded before P00 (GC:68, GC:443).** The owner decided on 30/11 that engram owns the producer-release schema, the handoff schema candidate, the TypeScript writer and the conformance delivery, and that GraphLM owns its Rust reader, its tokenizer and its L13 intake. The GraphLM rights holder's decision is recorded in the GraphLM repository. This author read it there.

| Fact | Value | Where it was read |
|---|---|---|
| Repository and branch | `rhanka/graphlm`, `feat/graphlm-pilot` | Local clone, remote `https://github.com/rhanka/graphlm.git` |
| Grant commit | `72b61133ba9852889795b78e2d0a60cab38d05d2`, 30 November 2026, “chore: license GraphLM contract schemas and fixtures under MIT” | `git show 72b61133` |
| Notice file | `LICENSE-CONTRACTS`: 1,322 bytes, blob `711282fa4c10174efa35fbbc58b28baafa5b2e36`, SHA-256 `2b192876418bd4f3e0a80605de53759b022ba3d23c48a7e906514ad83fb22e01` | `git cat-file blob 72b61133:LICENSE-CONTRACTS` |
| Licence | MIT, limited to the listed contract files; every other file of the repository stays unlicensed unless stated otherwise | The notice, lines 1–9 |
| Licensed paths | `schemas/*.json`, `fixtures/graph/*.json`, `fixtures/memory/*.json` | The notice, lines 7–9 |
| Excluded | `fixtures/corpus/*` (`canaries.json`, `inventory.json`), and every path outside the three patterns | The brief; the notice |
| Content pin of the spec | `0118045b379cf3a724ce8401ba319e3b82f5af4a`, an ancestor of the grant commit | `git merge-base --is-ancestor` |
| Identity of the nine files | The nine blobs are the same objects at the content pin and at the grant commit, and their SHA-256 values equal GC:58–66 | `git rev-parse <commit>:<path>` and a recomputation, at authoring |

| # | GraphLM path, vendored at `tests/fixtures/corpus/l04/<path>` | Licensed by | Bytes | Git blob | SHA-256 (GC:58–66) |
|---:|---|---|---:|---|---|
| 1 | `schemas/engram-corpus-arrow-v1.json` | `schemas/*.json` | 23,503 | `df1168396166883f3daed5027d9203b298f8e1ee` | `cddedf778f355e820b9f2f7776f9c9803c7b4a3ce4c5c03da33217c15be872a3` |
| 2 | `schemas/fixture-release-v1.json` | `schemas/*.json` | 11,276 | `40c973ec786a0e5554818af6a150e045030929c8` | `08c829ecdcb6c242458f719e48f3d2ba84f7bc98a1e3d957a33a9da92d509338` |
| 3 | `schemas/source-plan-v1.json` | `schemas/*.json` | 13,397 | `9e94e1f69c9ed153fe75ae1e4f544e7fbaf02d92` | `f30de83684fa142f8132cb0ade7a442aebb8c5038163fc2bacd8d091fbe42e87` |
| 4 | `fixtures/graph/rows.json` | `fixtures/graph/*.json` | 7,845 | `2c2ef12ce0c2386a49fb9a39eed055eab309e750` | `3a861f1a5990a697e9f590a97f0fcf99da06ec0355e089894ec3f185f2f0d214` |
| 5 | `fixtures/graph/expected.json` | `fixtures/graph/*.json` | 72,891 | `ca1624ee3bb1edbebe07e434d995d2903a834669` | `6ed44f7ea425308ab4d13d69e7ac692253b6fe3e86e44bca73a0ae5230114168` |
| 6 | `schemas/session-handoff-v1.json` | `schemas/*.json` | 11,196 | `f4c6e72562547af7b3c5124159125be16ef4a777` | `c57d88331e3fdb033027daa226bd72f14161ea74581bb2c12e57a374b96f114f` |
| 7 | `schemas/latent-query-v1.json` | `schemas/*.json` | 11,770 | `e8a9ad7552325fcaec8ab2b221fc037195b572f7` | `0dc5216bc874f1b63ddcb5188a6f60b6adb0eab27421c877700b1a3d3a0f61ef` |
| 8 | `schemas/learning-receipt-v1.json` | `schemas/*.json` | 8,189 | `9009be2ae30531396d53fcaddddafda14e6465fc` | `b81abbc3b269cf036805eb626ff1316b5b5f1e450fc9e1e39d265e5eb4449008` |
| 9 | `fixtures/memory/wire-vectors.json` | `fixtures/memory/*.json` | 159,232 | `db8a6419b4e871e65cbf02b318b390092bdcdffe` | `bf558abde910adcc90b2c82026552be06dfe2debb4627289f155977b320790fa` |

**What the grant permits and what it asks.** MIT permits use, copy, modification and distribution without restriction. It therefore covers the three destinations the spec names, the engram Git repository, the public npm tarball and the private kit, and the derivation of P14's producer-release schema from `schemas/fixture-release-v1.json` (GC:68). It asks one thing: the copyright notice and the permission notice travel with every copy or substantial portion. Three consequences bind this plan.

1. **Grant mode.** P00 vendors the nine files verbatim. The restricted transport of GC:70–72 is not built (PD-01).
2. **The notice is the tenth vendored file.** P00 copies `LICENSE-CONTRACTS` byte for byte beside the nine files and records it in the lock; P18 ships it in the kit (PD-02).
3. **Nothing else is copied.** No lot vendors a GraphLM file outside the nine and the notice. The licensed files that the spec does not pin stay in GraphLM, and no file under GraphLM's `fixtures/corpus/` is ever read into engram.

A changed vector is a new file name, a new lock entry and a new row of this table; a vendored file never changes in place (GC:68). A withdrawal or a narrowing of the grant stops every lot that reads the vendored bytes until the owner rules.

### Milestones GraphLM waits for

Work crosses the repository boundary in three forms only: the vendored bytes of P00, inward; a lane artefact with its digest, outward; the kit and its handoff, outward. A conductor never edits the other repository. At each milestone the engram conductor records the receiving head, the listed digests and the lot record, and tells the GraphLM conductor. What GraphLM then does is its own conductor's decision; this plan states what engram makes available and what it does not claim.

| Milestone | Reached when | What engram records and makes available | What it lets GraphLM start | Not claimed |
|---|---|---|---|---|
| **M-P01** | P01 merged, green on the hosted matrix | The digest of `contracts/corpus-v1.lock.json`, the ten verified hashes, the engram head. From this head engram reads these bytes, and only these, for every conformance test (GC:68). | GraphLM can treat the nine files as frozen by name: a change is a new file. On the engram side the wire fixture lot W01 can start; W02, W05 and W08 follow it. | No Arrow byte exists yet. |
| **M-P13** | P13 merged | For the L04 releases A and B: the 24 shard files that engram's physical writer emits from the golden tables, each with its SHA-256, the record that the decoded rows equal `/releases/{A,B}/rows`, and the recorded comparison of each shard hash with the golden manifest's `files` (GC:190, GC:352). | A first physical check of GraphLM's Arrow decoding against engram-written shards. | No envelope and no manifest: `Release::open` validates the envelope first (GC:50) and cannot open these directories. |
| **M-P16** | P16 merged | Both sealed L04 replay directories, with their manifests (P14), the physical verification (P15) and the logical verification (P16) passed; the two observed logical digests, which must equal those of GC:47; the eight named L06 refusals (GC:172–183). | GraphLM can build and run its external-directory test entry for P0-replay before the kit exists (GC:47, GC:50). | Not the delivery: the directories are lane artefacts, restricted to conformance, and P18 delivers them again from the installed writer. |
| **M-P18** | P18 merged and the P0-producer evidence complete (GC:46) | The kit `engram-corpus-writer-v1/`, the handoff with release A, the source object pack, the frozen fragments, the receipts, both L04 replay directories and the separately mounted grader `tests/fixtures/corpus/expected-path.json`; the digests of the kit inventory, of the handoff and of the P14 handoff schema (GC:209, GC:357–365). | P0-replay on both directories and P0-real on release A; each needs its own GraphLM receipt (GC:47–48, GC:365). C can start on the engram side from P0-producer (GC:48). | P0-replay and P0-real stay `unverified` until GraphLM records them. A fixture receipt closes no live gate (GC:276). |

## Plan dispositions

Each row is a point where a spec row could not be commissioned as written, or where this plan had to choose. The spec is unchanged in every case. The reviewer confirms or overrules each one; PD-08 and PD-10 also need a ruling of the spec author before the lot they name.

| # | Finding | Evidence | Disposition |
|---|---|---|---|
| PD-01 | The spec describes two transports for the nine files and makes P00 wait for the rights decision. The decision is a grant. | GC:68–72, GC:339; [Grant record](#grant-record). | Grant mode only. Not built: `scripts/hydrate-corpus-l04.mjs`, the `test:corpus-l04` script, the `tests/corpus/l04/` subtree, the edits of `.gitignore`, of the workflow and of `vitest.config.ts`, the authenticated corpus job, the archive `l04-0118045.tar`. The corpus suites stay in `tests/corpus/` and run under the ordinary `npm test`. P00 then shares no file with plans 09 and 10; GC:305 lists four for restricted mode. If the grant is withdrawn, restricted mode enters through a plan amendment. |
| PD-02 | The grant is MIT, which conditions every copy on carrying its notice. The spec lists nine paths and the lock for P00, and `licenses/` “for the shipped dependencies” in the kit. | The notice text; GC:339, GC:362–363. | P00 vendors `LICENSE-CONTRACTS` verbatim at `tests/fixtures/corpus/l04/LICENSE-CONTRACTS` and hashes it in the lock: its documentary gate has ten lines where the spec has nine. P18 ships the notice in the kit's `licenses/`. The P14 derivative is a modified copy and sits under `contracts/`, as does the P03 schema, which reuses licensed child shapes. In the Git tree the notice is vendored once, at that l04 path, and the lock records the provenance; in the kit the notice ships in `licenses/`, with the schemas. A copy of the whole repository or of the whole kit therefore carries the notice; a copy of `contracts/` alone does not. Locality of the notice inside `contracts/` is not assumed: it would be an Allowed amendment of P14, at the conductor's decision. The public tarball carries none of these byte sets: the writer reads its assets from the kit (GC:159), and P18 checks the absence. A later lot that ships one in the tarball adds the notice to `files` in the same lot. |
| PD-03 | The spec pins the nine files at `0118045b`; the grant sits at the later commit `72b61133`. | GC:54; `git merge-base --is-ancestor`; nine identical blob OIDs. | The lock records both commits and the nine blob OIDs that tie them: content from the pin, notice from the grant commit. P00 takes each byte set with `git cat-file blob <commit>:<path>`, never from a checked-out file. |
| PD-04 | P02 has no dependency in the spec, and it must freeze the expected assertion and evidence IDs “independently of the writer”. | GC:38, GC:341; GC:132–138; the role, conversion and decimal-offset conventions of the L04 vectors (GraphLM `fixtures/graph/expected.json:3–74`). | P02 waits for P00 and reads the vendored profile and vectors read-only. It freezes the inputs of the preimages (scope and source references, the three entity IDs, the producer and derivation strings, the occurrence discriminators, the evidence role) and the resulting literals. It reproduces them with a derivation written in the fixture helper, which imports nothing from `src/corpus/`. From then on they are inputs: P06, P07, P08, P09 and P10 conform to them. P02 also authors the builder of the committed-plan document: the frozen plan ships with the notice and the Git objects (GC:38). P02 holds no production code; its ceiling of 115 lines is applied to the one executable helper, `tests/fixtures/corpus/tiny-repo.ts`. |
| PD-05 | The spec refuses malformed Unicode, non-finite numbers, out-of-range integers and duplicate object keys “at intake”. The first intake, the committed plan, is P03, which does not depend on P05. | GC:130, GC:121, GC:342, GC:344. No strict JSON text parser exists under `src/` at the receiving head; the graph canonicalizer works on parsed values (`src/ontology-guardian/canonical.ts:24–62`). | One definition: P05 owns the strict intake beside `D`, and P03 imports it. P03 waits for P05. |
| PD-06 | P12 reads the descriptor “in the staged kit tree”, and the three commands resolve their assets from `ENGRAM_CORPUS_KIT` “or its staged lane tree through P17”. No row owns that tree. | GC:159, GC:194, GC:340 (“Packing copies the permitted bytes offline”), GC:351. | P01 owns it. Its module stages a kit tree in a lane directory and reads a kit asset only after checking it against the kit inventory. P03 and P14 add their schemas under `contracts/` and need no edit of P01's file; P07 passes the grammar; P18 passes the tarball and the cache. The grammar has one named source: the `typescript` entry of `engram-live/grammar-manifest.json` (`:78–85` on the receiving head: `node_modules/tree-sitter-typescript/tree-sitter-typescript.wasm`, 1,413,849 bytes, SHA-256 `778025db5a8be0e70f8ccc3671e486dfeddd048c25d9e8a70c26de2e1bf6f97d`), never the `tsx` entry of the same package (`:86–93`). P07, P17 and P18 read that manifest read-only and stage the bytes at `grammars/tree-sitter-typescript.wasm` (GC:159) only when their SHA-256 equals the entry's, before the kit inventory is written. |
| PD-07 | P03, P14, P16 and P17 validate documents against JSON Schemas, and “envelope validation reads `schemas/engram-corpus-release-v1.json`”. No Allowed list of the spec holds a schema validator. | GC:159, GC:342, GC:353. At the receiving head no file under `src/` imports a JSON Schema validator; `ajv` 8.20.0 is in the lock only through the optional `@modelcontextprotocol/sdk`, and six test files import it. The house precedent: “No runtime dependency; Ajv stays the test-only oracle” (`src/ontology-guardian/diagram-view-shape.ts:123–127`). | P0 follows the precedent and adds no runtime dependency. The product checks the closed engram-authored shapes with pinned hand-written checks, and binds the schema file it reads from the kit by digest. Each suite proves with Ajv, test-only, that the hand-written check and the schema file agree on the accepting vectors and on every refusal vector of the row. A check that pushes its row over the ceiling is split before work starts (GC:299). The L11 schema alone uses `if`/`then`/`else`, `prefixItems` and `format`; the three wire schemas use none of the five. C07 decides between a hand-written check and a declared validator on those keywords. W01 decides on its own ground: three closed envelopes and their refusal vectors. Each decision is taken in the phase-opening amendment (PD-17). |
| PD-08 | `producer_pins` “binds the extractor, grammar and profile digests”, and every fragment carries those pins. The spec gives no preimage for the extractor pin, nor for the extraction-profile pin of an AST-only build. | GC:118, GC:124, GC:166, GC:206. | `source-gap`. The grammar pin is the raw SHA-256 of the WASM bytes. Proposed for the ruling: the extractor pin is the raw SHA-256 of the `dist/cli.js` that runs the command, which the kit tarball lets a third party recompute (`tsup.config.ts:137–146` bundles the CLI in one file); the extraction-profile pin is the digest of the frozen extraction configuration the fragment already binds, under a preimage the ruling names. Unit tests inject both pins. The conductor obtains the spec author's ruling before P08 starts; P08 does not start without it. |
| PD-09 | The tarball acceptance walks the executable entries, so the CLI change of P17 enters its closure. The spec lists the pack guards for P12 and P18 only. | `scripts/substrate-tarball-acceptance.mjs:15–19`, `:937–949`; the acceptance runs inside `npm test` (`:26–27`); GC:324, GC:356. | P17 inherits V-E-PACK read-only and runs `npm run test:substrate-tarball`. Its suite also checks that the built CLI holds no static `apache-arrow` import and keeps the literal `import("apache-arrow")`. Without both, the failure would appear on the hosted lane after the code is written, or at P18. A CLI that inlines the host passes the first half of that check and fails the second. The explicit entry in `optionalRuntimeDeps` is P18's, where `tsup.config.ts` is numbered. At P17 the specifier is expected to be external already, through the peer declaration of P12: tsup puts every `peerDependencies` key of the root manifest in its external set (read in tsup 8.5.1, which the receiving head's lock resolves; `unverified` as an execution). If the literal does not survive at P17, the lot stops for a scope amendment: no CLI that inlines the host merges. |
| PD-10 | Each of the three commands “writes one JSON receipt to stdout”. The spec defines a build body, a verify body and a publish body, and none for `projection verify-split`. | GC:202, GC:232–238, GC:46. | `source-gap`. Proposed for the ruling, with no schema added: `verify-split` emits the verify body, with the split and rights checks evaluated and every other check reported `unevaluated`. The conductor obtains the spec author's ruling before P17 starts. |
| PD-11 | The spec asks for networking to be disabled in the workstation lane tests and for a disconnected kit install. It names no mechanism. | GC:68, GC:365. The probe `unshare --map-root-user --net` was refused in the authoring sandbox. | The two tiers of [Receiving head and guards](#receiving-head-and-guards). The lot record names the tier. Tier 2 is recorded as `partial` isolation. The hosted run in a clean checkout is the evidence that no test reads a sibling clone. |
| PD-12 | plans 09 and 10 assign three builder classes by difficulty and reassign a stopped lot one class up. The owner's routing for this plan names one builder and one reviewer. | `plan/10:245`; the brief. | One builder kind, one reviewer kind. A stopped lot returns to the conductor. |
| PD-13 | The brief names four milestones GraphLM waits for. The spec delivers the L04 replay directories at P18 only. | The brief; GC:357. | M-P13 and M-P16 make lane artefacts available with their digests, as pre-deliveries restricted to conformance. The delivery stays P18's, from the installed writer. |
| PD-14 | The spec asks each lot to retain a record, and names no place for it. plans 09 and 10 append evidence to the plan, which makes the plan a file every lot shares. | GC:322, GC:339; `plan/09:145`. | The record is the pull-request body, with a Track pointer. The plan is edited by a lot only under a tracking amendment of the conductor. |
| PD-15 | P07 changes the extraction core of the root product, which plan/09 guards with the root extraction suites, and it changes one packed file of the neutral package. | `plan/09:589`; `scripts/check-live-package.mjs:538`; `plan/10:209`. | P07's gate adds `tests/extract*.test.ts` and `tests/cache*.test.ts`, green with no edit to a file of those suites. The packed file list of the neutral package is unchanged. Its changed `reused/extract-core.js` ships in the next release plan/09's train cuts; P07 asks for no release. |
| PD-16 | Adding an entry to the splitting ESM block can move the bytes of `dist/mcp-memory.js`, which the registry files hash. The hosted lane fails a build that changes a tracked file. | `scripts/gen-mcp-memory-assets.mjs:221–243`; `tsup.config.ts:99–102`; the evidence of plan/10 row 4 (`plan/10:482`); `.github/workflows/typescript-ci.yml:39–40`. | P18 expects it: on a changed asset digest the registry pair joins its numbered set, nine files. `scripts/fixtures/packed-surface/check-cjs.cjs` stays read-only: the tarball acceptance walks the CommonJS condition, and the suite of P18 requires it from the installed kit. |
| PD-17 | The brief asks for one detail section per P0 row, and for C, D–F and the wire lots as later sections. | The brief. | Their tables fix scope, order, Allowed files, exit gates and floors. Before the first builder of a phase starts, the conductor commissions a phase-opening amendment of this plan: one detail section per row of that phase, written against the then-receiving head, in the form of the P0 sections. |
| PD-18 | The spec bounds a lot by lines. plans 09 and 10 also bound it at 12 changed files. | GC:299; `plan/10:15`. | Both hold. The largest sets are P00 (11, data files) and P18 (7, or 9 with the registry pair). |

## Lots — P0

One section per row. The order table gives the dependencies, the builder and reviewer kinds, the shared files, the ceiling and the disk class of each row. A section gives the source, the RED and GUARD cases, the implementation, the exact Allowed list and the literal gate. A case is written `file > name`; an ellipsis continues the previous file. Every gate assumes the [lane preamble](#workstation-rule).

#### Row 0 · PLAN

- Allowed verification: this plan, the spec, the brief, plans 09 and 10, and the grant record, all read-only.
- Allowed (1): `plan/11-BRANCH_GRAPHLM_CORPUS.md` (new), the committed form of this file.
- [ ] GUARD (documentary): the spec on the receiving head is the blob named in the header.
- [ ] GUARD (documentary): every P0 row has a bounded change set, named cases and a literal gate; every anchor of this plan has been read again after a successful `git fetch origin main`, and each moved anchor is recorded.
- [ ] Record: the review of this plan by Muse Wonder and its verdict; the commissioning act; the announcement of P07 to the plan/09 conductor; the open branches and the cut schedule of plans 09 and 10 (GC:305).
- [ ] Open at commissioning, and not blocking P00: the rulings of PD-08 (before P08) and PD-10 (before P17).
- Gate:

```sh
git fetch origin main
test "$(git rev-parse origin/main:spec/SPEC_ENGRAM_GRAPHLM_CORPUS.md)" = 42195578f68552a08cd780b4ba8d27b936dc45da
git diff --check
git status --short --untracked-files=all
node scripts/check-no-python.mjs
```

The authoring checkout could not fetch: its Git metadata is read-only. The first command must succeed in the conductor's checkout before this row is committed. If the second fails, the spec was amended after this plan was written: every GC anchor is read again before any lot starts.

#### P00 · Independent conformance data

- Allowed verification: `V-E`. For this lot only, the GraphLM clone at `/home/antoinefa/src/graphlm`, read through `git cat-file` and never modified. This read is the recorded transport of the bytes; it is not an import from a neighbouring checkout in tracked code.
- Source: GC:68, GC:339; [Grant record](#grant-record); PD-01, PD-02, PD-03.
- [ ] RED (documentary, GC:299): before delivery, the checksum command of the gate exits nonzero and reports ten unreadable files.
- [ ] GREEN (documentary): after delivery it prints ten `OK` lines and exits 0. The command, its standard input, its output and both exits are in the lot record (GC:339).
- [ ] GUARD: `tests/fixtures/corpus/l04/` holds exactly ten regular files, and no path under `tests/fixtures/corpus/l04/fixtures/corpus/`.
- [ ] GUARD: the lock parses and holds no timestamp or host path.
- [ ] Deliver the ten byte sets with these commands, from the repository root:

```sh
G=/home/antoinefa/src/graphlm
PIN=0118045b379cf3a724ce8401ba319e3b82f5af4a
GRANT=72b61133ba9852889795b78e2d0a60cab38d05d2
for p in schemas/engram-corpus-arrow-v1.json schemas/fixture-release-v1.json schemas/source-plan-v1.json \
         fixtures/graph/rows.json fixtures/graph/expected.json schemas/session-handoff-v1.json \
         schemas/latent-query-v1.json schemas/learning-receipt-v1.json fixtures/memory/wire-vectors.json; do
  mkdir -p "tests/fixtures/corpus/l04/$(dirname "$p")"
  git -C "$G" cat-file blob "$PIN:$p" > "tests/fixtures/corpus/l04/$p"
done
git -C "$G" cat-file blob "$GRANT:LICENSE-CONTRACTS" > tests/fixtures/corpus/l04/LICENSE-CONTRACTS
```

- [ ] Author `contracts/corpus-v1.lock.json` (GC:68). It records: the rights decision (the owner's decision of 30/11, Q3 A; licence MIT; the grant commit and branch; the three licensed patterns; the exclusion of GraphLM's `fixtures/corpus/*`; the three destinations and the permitted derivation of P14); the origin `https://github.com/rhanka/graphlm.git` and the content pin; and one entry per file with its upstream path, its vendored path, its byte length, its Git blob and its raw SHA-256, the notice included. One entry per line.
- Allowed (11): `contracts/corpus-v1.lock.json` (new); under `tests/fixtures/corpus/l04/` (all new): `schemas/engram-corpus-arrow-v1.json`, `schemas/fixture-release-v1.json`, `schemas/source-plan-v1.json`, `schemas/session-handoff-v1.json`, `schemas/latent-query-v1.json`, `schemas/learning-receipt-v1.json`, `fixtures/graph/rows.json`, `fixtures/graph/expected.json`, `fixtures/memory/wire-vectors.json`, `LICENSE-CONTRACTS`.
- Size: the lock is authored configuration and counts under the ceiling of 90 lines. The ten vendored files are exempt and reported separately (GC:299).
- Gate:

```sh
sha256sum --check --strict - <<'EOF'
cddedf778f355e820b9f2f7776f9c9803c7b4a3ce4c5c03da33217c15be872a3  tests/fixtures/corpus/l04/schemas/engram-corpus-arrow-v1.json
08c829ecdcb6c242458f719e48f3d2ba84f7bc98a1e3d957a33a9da92d509338  tests/fixtures/corpus/l04/schemas/fixture-release-v1.json
f30de83684fa142f8132cb0ade7a442aebb8c5038163fc2bacd8d091fbe42e87  tests/fixtures/corpus/l04/schemas/source-plan-v1.json
3a861f1a5990a697e9f590a97f0fcf99da06ec0355e089894ec3f185f2f0d214  tests/fixtures/corpus/l04/fixtures/graph/rows.json
6ed44f7ea425308ab4d13d69e7ac692253b6fe3e86e44bca73a0ae5230114168  tests/fixtures/corpus/l04/fixtures/graph/expected.json
c57d88331e3fdb033027daa226bd72f14161ea74581bb2c12e57a374b96f114f  tests/fixtures/corpus/l04/schemas/session-handoff-v1.json
0dc5216bc874f1b63ddcb5188a6f60b6adb0eab27421c877700b1a3d3a0f61ef  tests/fixtures/corpus/l04/schemas/latent-query-v1.json
b81abbc3b269cf036805eb626ff1316b5b5f1e450fc9e1e39d265e5eb4449008  tests/fixtures/corpus/l04/schemas/learning-receipt-v1.json
bf558abde910adcc90b2c82026552be06dfe2debb4627289f155977b320790fa  tests/fixtures/corpus/l04/fixtures/memory/wire-vectors.json
2b192876418bd4f3e0a80605de53759b022ba3d23c48a7e906514ad83fb22e01  tests/fixtures/corpus/l04/LICENSE-CONTRACTS
EOF
test "$(find tests/fixtures/corpus/l04 -type f | wc -l)" -eq 10
test ! -e tests/fixtures/corpus/l04/fixtures/corpus
node -e 'JSON.parse(require("node:fs").readFileSync("contracts/corpus-v1.lock.json","utf8"))'
git diff --check
node scripts/check-no-python.mjs
```

The first nine lines are those the spec prescribes (GC:339). The tenth is the notice (PD-02). No command of this gate is heavy.

#### P01 · Contract assets

- Allowed verification: `V-E`; read-only `contracts/corpus-v1.lock.json` and the ten files of P00.
- Source: GC:68, GC:159, GC:194, GC:340; PD-06.
- [ ] RED: `tests/corpus/contract-assets.test.ts > every locked path has the SHA-256 and the byte length the lock records, the three wire schemas and the memory vectors included`.
- [ ] RED: `… > a one-byte mutation of any of the ten locked files fails verification and names the path` (on a copy in the run directory).
- [ ] RED: `… > a missing locked file and a changed trailing newline each fail verification and name the path` (GC:68).
- [ ] RED: `… > staging copies the permitted bytes into a kit tree with no network access and writes an inventory of path, length and SHA-256` (GC:340).
- [ ] RED: `… > a kit asset whose bytes differ from the kit inventory is refused before use, and a path that leaves the kit root is refused` (GC:159).
- [ ] GUARD: `… > the lock names exactly the nine upstream files and the notice, and no path under GraphLM's fixtures/corpus`.
- [ ] Implement `src/corpus/contract-assets.ts` with three behaviours. (1) Verify the lock against the local bytes. (2) Stage a kit tree in a caller-given directory: the nine files under `l04/<upstream path>`, the Arrow profile under `schemas/engram-corpus-arrow-v1.json`, every `contracts/engram-*.json` present in the checkout under `schemas/`, the notice under `licenses/`, further `{source, kit path}` pairs given by the caller, and the inventory. (3) Read a kit asset under `ENGRAM_CORPUS_KIT` after checking its digest against that inventory. The module opens no socket and reads nothing outside the repository and the kit root.
- Allowed (2): `src/corpus/contract-assets.ts` (new), `tests/corpus/contract-assets.test.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/contract-assets.test.ts tests/multi-links-acceptance.test.ts
node scripts/check-no-python.mjs
```

After this row merges and the hosted matrix is green, the conductor records milestone M-P01.

#### P02 · Committed fixture

- Allowed verification: `V-E`; read-only `tests/fixtures/corpus/l04/schemas/engram-corpus-arrow-v1.json` and `tests/fixtures/corpus/l04/fixtures/graph/expected.json`, for the conventions of role, conversion and decimal offsets; read-only `src/node-id.ts` and `src/extract-core.ts:3599–3608`, for the scoped entity ID rule (GC:441).
- Source: GC:34, GC:38, GC:132–138, GC:146, GC:341; decisions Q1 A and Q2 A; PD-04.
- [ ] RED: `tests/corpus/tiny-repo.test.ts > two independent builds give the same commit, tree and blob OIDs, equal to expected-path.json`.
- [ ] RED: `… > the object pack imports into an empty Git repository and yields the same commit, tree and blobs`.
- [ ] RED: `… > src/entry.ts imports the named dispatch export from ./route and calls dispatch() inside the entry function; src/route.ts defines blue, green and dispatch, carries the JSDoc block tag on the dispatch declaration, and dispatch returns blue() in its single direct return`.
- [ ] RED: `… > both callee ranges slice to the expected tokens and SHA-256 digests, as UTF-8 byte ranges and as UTF-16 code-unit ranges`.
- [ ] RED: `… > the expected fact, evidence and assertion IDs are reproduced by the helper's own derivation from the frozen preimages, with single_valued=[] and both slot keys null`.
- [ ] RED: `… > an unrelated third-file commit changes the commit and the tree and leaves both blobs, both ranges and every expected ID identical`.
- [ ] GUARD: `… > the three frozen entity IDs are the node IDs the ordinary extraction assigns to entry, dispatch and blue on the receiving head`.
- [ ] GUARD: `… > the fixture helper and the test import nothing from src/corpus`.
- [ ] Author the fixture. `tests/fixtures/corpus/tiny/src/entry.ts` and `tests/fixtures/corpus/tiny/src/route.ts` are ASCII, with LF endings and a final newline. `tests/fixtures/corpus/tiny/NOTICE` states the permitted use: owned by engram, under the repository's MIT licence, redistributable, for conformance and evaluation (Q2 A).
- [ ] Author `tests/fixtures/corpus/tiny-repo.ts`. It builds Git A in the run directory, never in the observed worktree, with a fixed non-personal author and committer, fixed dates, a fixed message and an isolated Git configuration (`GIT_CONFIG_GLOBAL=/dev/null`, `GIT_CONFIG_SYSTEM=/dev/null`). It builds the unrelated third-file control commit. It exports the object pack, the frozen facts and the builder of the committed-plan document, which takes the producer pins as a parameter (GC:118). It holds its own SHA-256 and canonical-array derivation of the IDs.
- [ ] Freeze `tests/fixtures/corpus/expected-path.json` (GC:38): the scope and both source references; commit, tree and both blob OIDs; both raw SHA-256 values and the notice digest; the three entity IDs and the two symbol bindings; for each hop `subject_id`, the predicate `calls`, `object_entity_id`, `slot_key: null`, the callee range in UTF-8 and in UTF-16 as decimal strings, the slice SHA-256, the occurrence discriminator, the evidence role, a null conversion, the evidence ID, the fact key and the assertion ID; the producer `@sentropic/engram` (GC:217) and the derivation version string; `single_valued: []`.
- The occurrence discriminator is a pure function of the source blob and of the callee token range, so that it is stable under chunk regrouping and under an edit of another file, and distinct for two calls on one line (GC:94, GC:346). The proposed form is `calls@<start>-<end>` over the UTF-8 range. P02 decides the form and freezes the two literals; P07 implements what P02 froze.
- Allowed (6): `tests/fixtures/corpus/tiny/src/route.ts` (new), `tests/fixtures/corpus/tiny/src/entry.ts` (new), `tests/fixtures/corpus/tiny/NOTICE` (new), `tests/fixtures/corpus/tiny-repo.ts` (new), `tests/fixtures/corpus/expected-path.json` (new), `tests/corpus/tiny-repo.test.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/tiny-repo.test.ts
node scripts/check-no-python.mjs
```

#### P05 · Identity and basis

- Allowed verification: `V-E`; read-only `tests/fixtures/corpus/l04/fixtures/graph/expected.json` and `src/ontology-guardian/canonical.ts`.
- Source: GC:94, GC:101, GC:130–138, GC:155, GC:188, GC:344; decision Q1 A; PD-05.
- [ ] RED: `tests/corpus/identity.test.ts > the slot, fact, assertion and evidence preimages of the L04 identity vectors give their canonical preimage strings and their expected digests`. The expectations are read from `/identities` of the vendored `expected.json`; the fact vector is `sha256:209fec83bf0d19bba2d9f62438bbdee32c665bbe34999b7abb7ba1eeb9a66afc` (GC:188).
- [ ] RED: `… > D(domain, value) is SHA-256 over the domain, one NUL byte and the canonical bytes, and a JSON digest is written sha256:<64 lowercase hex>`.
- [ ] RED: `… > two calls, one parallel predicate and one reciprocal edge give three triples and four assertions` (GC:94).
- [ ] RED: `… > the same emissions shuffled or replayed give the same four IDs; a typed literal and an entity object with the same lexical form differ; a reversed edge differs`.
- [ ] RED: `… > the canonical bytes keep the original Unicode sequence and the array order: a decomposed character is not normalized` (GC:130).
- [ ] RED: `… > strict intake refuses malformed Unicode, a non-finite number, an out-of-range integer and a duplicate object key, and names the offending position`.
- [ ] RED: `… > a missing score, a numeric zero, a default, an aggregate and an unknown origin are five distinguishable observations; calibration is none; the grounding score is separate and nullable` (GC:155).
- [ ] RED: `… > a slot key exists only for a predicate the pinned ontology declares single-valued in the outgoing direction; with single_valued=[] both calls rows have a null slot key` (GC:134).
- This suite reads no file of P02: P05 keeps the single dependency the spec gives it. The identities of the tiny fixture are first reproduced by product code in P06 and P10.
- [ ] Implement `src/corpus/identity.ts`: `D`, the canonical bytes through the graph canonicalizer, strict JSON intake, the four preimage builders of GC:132–138, and the score-basis fields. No NFC normalization on this path.
- Split boundary, if the sizing exceeds 130 lines before work starts: the strict intake first, the identity second (`D`, the canonical bytes, the four preimage builders and the score basis), each half keeping its cases.
- Allowed (2): `src/corpus/identity.ts` (new), `tests/corpus/identity.test.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/identity.test.ts tests/multi-links-acceptance.test.ts
node scripts/check-no-python.mjs
```

#### P03 · Source bytes

- Allowed verification: `V-E`; read-only `tests/fixtures/corpus/tiny-repo.ts`, `tests/fixtures/corpus/expected-path.json`, `tests/fixtures/corpus/l04/schemas/source-plan-v1.json` and `tests/fixtures/corpus/l04/schemas/fixture-release-v1.json`.
- Source: GC:118, GC:121, GC:342; GC:84; PD-05, PD-07.
- [ ] RED: `tests/corpus/sources.test.ts > the committed plan of the tiny fixture is accepted under engram_corpus_committed_plan_v1 and binds schema, plan, source_versions, notice_sha256, cutoff_utc and producer_pins`.
- [ ] RED: `… > the same plan labelled graphlm_source_plan_v1 is refused, and Ajv shows that the document fails the published L11 schema` (GC:119).
- [ ] RED: `… > each source_ref resolves one commit, its tree, a repository-relative path and the matching blob; tree membership, byte range and blob digest are checked before an injected extractor is called`.
- [ ] RED: `… > a dirty worktree file, a symbolic link that leaves the plan and a mismatched digest cannot alter the accepted bytes: the blobs are read by OID under the named tree` (GC:84, GC:121).
- [ ] RED: `… > a wrong notice digest, a purpose or split outside the plan and a commit after the cutoff are each refused with the source named`.
- [ ] RED: `… > the plan's exact bytes give input_schema and the raw input_sha256, and the closed source_plan.inputs is derived in sorted source-row order`.
- [ ] GUARD: `… > the hand-written check and contracts/engram-corpus-committed-plan-v1.json agree, under Ajv, on the accepting plan and on every refusal vector of this suite` (PD-07).
- [ ] Implement: the authored schema `contracts/engram-corpus-committed-plan-v1.json`, which reuses the L04 `source_plan` and `source_versions` child shapes for `plan` and `source_versions` (GC:118); `src/corpus/sources.ts`, which takes the plan through the strict intake of P05, checks its closed shape, reads regular Git blobs by OID and returns the permitted byte views.
- If the plan document of P02 and this schema disagree, the lot stops for a scope amendment: the document belongs to P02.
- Allowed (3): `contracts/engram-corpus-committed-plan-v1.json` (new), `src/corpus/sources.ts` (new), `tests/corpus/sources.test.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/sources.test.ts tests/corpus/contract-assets.test.ts tests/multi-links-acceptance.test.ts
node scripts/check-no-python.mjs
```

#### P04 · Split preflight

- Allowed verification: `V-E`.
- Source: GC:100, GC:122, GC:343.
- [ ] RED: `tests/corpus/split.test.ts > rights and the connected components of family, fork, retained exact duplicate, supplied near-duplicate and derivative edges are checked before an injected extractor is called`.
- [ ] RED: `… > a missing family assignment is quarantined and the refusal names the source`.
- [ ] RED: `… > a renamed exact duplicate in another split is refused and both sources are named`.
- [ ] RED: `… > a transitive clone or fork that crosses splits is refused and the crossing component is named`.
- [ ] RED: `… > a source after the cutoff, and an unresolved required parent, are each refused with the source named`.
- [ ] RED: `… > the versioned boilerplate exclusions are applied before grouping`.
- [ ] GUARD: `… > the one-family, one-split plan of the tiny fixture passes` (GC:118).
- [ ] Implement `src/corpus/split.ts` over the admitted plan of P03. It chooses no family, no exclusion policy and no split: GraphLM supplies them (GC:100).
- Allowed (2): `src/corpus/split.ts` (new), `tests/corpus/split.test.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/split.test.ts tests/corpus/sources.test.ts tests/multi-links-acceptance.test.ts
node scripts/check-no-python.mjs
```

#### P06 · Byte evidence

- Allowed verification: `V-E`; read-only `worked/mixed-corpus/raw/analyze.py`, read as bytes and never executed (`scripts/check-no-python.mjs:36` lists it as data), and the vendored `expected.json`.
- Source: GC:98, GC:138, GC:151, GC:345.
- [ ] RED: `tests/corpus/spans.test.ts > the callee of line 195 of the historical file converts from UTF-16 [7225,7244) to UTF-8 [7245,7264), and its 19 bytes hash to 099f029e61ab4b05a68ea4353464eba521628bff99e350d7f0701d72a686d83f`. The expectation is `/historicalSpan` of the vendored `expected.json`. This author recomputed the range and the digest on the receiving head.
- [ ] RED: `… > the L04 evidence identity is reproduced with its offsets as the decimal strings "88" and "95", and its slice equals /unicode of expected.json`.
- [ ] RED: `… > a byte-order mark, an astral character, a decomposed character and CRLF endings are kept and counted exactly`.
- [ ] RED: `… > a UTF-16 index inside a surrogate pair, and a byte range that cuts a multibyte character, are refused`.
- [ ] RED: `… > with duplicate names only a unique syntax node or a rendition-specific exact anchor promotes a locator to an exact span; a line, a page box or a first text match does not`.
- [ ] RED: `… > line-only evidence has null start, end and slice digest and uses the unanchored preimage` (GC:138).
- [ ] RED: `… > both callee ranges of expected-path.json convert and hash as frozen`.
- [ ] Implement `src/corpus/spans.ts`: zero-based half-open UTF-8 ranges, the conversion of a declared UTF-16 range against the identical decoded bytes with boundary and slice-digest checks, and the inputs of both evidence preimages.
- Allowed (2): `src/corpus/spans.ts` (new), `tests/corpus/spans.test.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/spans.test.ts tests/corpus/identity.test.ts tests/multi-links-acceptance.test.ts
node scripts/check-no-python.mjs
```

#### P12 · Physical schema

- Allowed verification: `V-E`, `V-E-PACK`.
- Source: GC:23, GC:159, GC:168–170, GC:309, GC:351; decision Q3 A.
- First act: rebase after any open branch that lists `package.json` or `package-lock.json` ([Queue rule](#queue-rule)).
- [ ] RED: `tests/corpus/arrow.test.ts > the descriptor is read from $ENGRAM_CORPUS_KIT/schemas/engram-corpus-arrow-v1.json in a staged kit tree, and its bytes hash to cddedf778f355e820b9f2f7776f9c9803c7b4a3ce4c5c03da33217c15be872a3`.
- [ ] RED: `… > the twelve tables are bound in profile order with their field order, primary keys, physical types, signedness, nullability, units and logical types`.
- [ ] RED: `… > schema metadata carries engram.contract, engram.schema_major, engram.ipc, engram.table and engram.required_features with the five features in the profile's order; field metadata copies engram.unit and engram.logical_type exactly` (GC:170).
- [ ] RED: `… > SHA-256 fields are FixedSizeBinary[32], rendition and literal bytes Binary, offsets and lengths UInt64, interval endpoints Int64, ordinals and counts UInt32, scores Float64` (GC:168).
- [ ] RED: `… > a descriptor whose bytes differ from the kit inventory is refused before use`.
- [ ] RED: `… > when the Arrow host cannot be resolved the writer path refuses with a typed error that names apache-arrow, and importing the module does not load the host`.
- [ ] GUARD: `… > src/corpus/arrow.ts reaches the host only through the literal import("apache-arrow")` (GC:309).
- [ ] GUARD: `… > the closure that package-lock.json resolves for apache-arrow@21.2.0 is the recorded set, each package with its integrity and its licence, and none with a preinstall, install or postinstall script` (GC:309). The recorded set is written in the test from the actual manifests of the receiving head, and repeated in the lot record. At the GraphLM pin the closure is `apache-arrow` and `flatbuffers` (Apache-2.0), `json-with-bigint`, `@types/node` and `undici-types` (MIT) and `tslib` (0BSD); the engram closure is checked again, not assumed.
- [ ] Implement `src/corpus/arrow.ts`. Pin `apache-arrow` at exactly `21.2.0` as an optional peer and as the exact development host of the tests. The lock change comes from one recorded npm command, and its diff holds the Arrow closure only.
- Allowed (4): `src/corpus/arrow.ts` (new), `tests/corpus/arrow.test.ts` (new), `package.json`, `package-lock.json`.
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/arrow.test.ts tests/corpus/contract-assets.test.ts tests/multi-links-acceptance.test.ts
$HEAVY npm run test:substrate-tarball
$HEAVY env GRAPHIFY_PACKED_SKIP_BUILD=1 ./scripts/check-packed-surface.sh
node scripts/check-no-python.mjs
```

npm does not install an optional peer on its own, so the packed-surface consumer holds no Arrow host; the lot record states how that absence was observed. Its pass is then the evidence of ordinary startup without the host (GC:351). The form with `GRAPHIFY_PACKED_SKIP_BUILD=1` is that of `plan/10:480`; the gate has just built (`scripts/check-packed-surface.sh:35–37`).

#### P07 · Source occurrences

- Allowed verification: `V-E`, `V-E-LIVE`, all read-only; read-only `tests/fixtures/multi-links/writer-allowlist.json` and `tests/helpers/multi-links-inventory.ts`; read-only `engram-live/grammar-manifest.json`: the grammar this lot stages is its `typescript` entry, and the bytes must equal that entry's SHA-256 before the kit inventory is written (PD-06).
- Source: GC:9, GC:80, GC:126, GC:309, GC:346; PD-15.
- First act: the announcement to the plan/09 conductor, recorded with its date (GC:305). The branch is created only while no open branch of plan/09 or plan/10 lists `src/extract-core.ts`, `src/live-cache-keys.ts`, `src/node-id.ts`, `src/relation-remap.ts` or a file of the neutral package's packed-surface set.
- [ ] RED: `tests/corpus/occurrences.test.ts > a blob that is not valid UTF-8 is refused before the parser is called`.
- [ ] RED: `… > the sink receives the callee token of each call as a half-open UTF-16 range, captured before pair suppression: two calls from one caller to one callee give two occurrences and one ordinary edge`.
- [ ] RED: `… > with both function-body walks active, two calls to the same callee on one line give exactly two occurrences, one per range`.
- [ ] RED: `… > the explicit named import of dispatch in src/entry.ts is reported before the unresolved local target is discarded, and the host binds it to the unique export of src/route.ts in the permitted tree`.
- [ ] RED: `… > an ambiguous binding is refused: two candidate exports, or an export outside the permitted tree`.
- [ ] RED: `… > on the tiny fixture the two occurrences carry the ranges and the discriminators of expected-path.json, and each is bound to the resolved node IDs`.
- [ ] RED: `… > a cold run, a warm cache hit and a legacy cache entry give the same occurrences: a cached result without its occurrence, grammar and source bindings is extracted again from the planned bytes` (GC:80).
- [ ] GUARD: `… > with no sink installed the extraction result of the tiny fixture is deep-equal to that of the receiving base`.
- [ ] GUARD: `… > src/extract-core.ts takes no value import from src/corpus, and the seam markers and the edges.push literal of the call pass are present verbatim` (the literal of `src/extract-core.ts:3790–3794` on the receiving head; the markers of `scripts/build-live.mjs:156`).
- [ ] Implement. In `src/extract-core.ts`: an optional per-extraction sink, typed locally or with `import type`, received as a parameter or a host binding; emissions keyed by the callee token's `[start, end)` range within each parse of one source file. In `src/corpus/occurrences.ts`: the host that checks UTF-8, supplies the sink with the pinned grammar, converts ranges through `src/corpus/spans.ts`, applies the discriminator P02 froze and binds the named import.
- A new writer site, or a moved one, that the inventory reports stops the lot: `tests/fixtures/multi-links/writer-allowlist.json` is not in its Allowed list (GC:307).
- Split boundary, if the sizing exceeds 150 lines before work starts: core range capture first, host import binding second (GC:299). Both halves keep this gate.
- Allowed (3): `src/extract-core.ts`, `src/corpus/occurrences.ts` (new), `tests/corpus/occurrences.test.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY node scripts/build-live.mjs --audit-only
$HEAVY node scripts/build-live.mjs
$HEAVY node scripts/check-live-package.mjs
$HEAVY $VT tests/corpus/occurrences.test.ts tests/corpus/spans.test.ts
$HEAVY $VT tests/live-neutrality.test.ts tests/live-package.test.ts tests/multi-links-acceptance.test.ts tests/live-code-version.test.ts
$HEAVY $VT tests/extract*.test.ts tests/cache*.test.ts
node scripts/check-no-python.mjs
```

Commands three to seven are those the spec prescribes, in its order (GC:324–330). The eighth is the guard of `plan/09:589`: the root extraction suites stay green with no edit to one of their files, and the count of cases at the branch base is recorded. The packed file list of the neutral package is the same before and after.

#### P08 · Accepted fragments

- Allowed verification: `V-E`.
- Source: GC:79, GC:81, GC:124, GC:347; PD-08.
- First act: the recorded ruling of PD-08.
- [ ] RED: `tests/corpus/fragment-input.test.ts > a bounded AST fragment is snapshotted before CLI shaping with its input and fragment digests, its producer and derivation version, its grammar, configuration and profile pins, its typed payload, its diagnostics and its covered ranges`.
- [ ] RED: `… > a supplied validated semantic fragment is admitted beside the AST fragment and keeps its typed extensions, hyperedges included, in the originating fragment` (GC:79).
- [ ] RED: `… > replaying a fragment with the same digest is idempotent: it is recorded once`.
- [ ] RED: `… > an origin that collides with different immutable content rejects the release`.
- [ ] RED: `… > the catalogue records the payload digest and the covered ranges per fragment_id, and its digest moves when one fragment changes` (GC:126).
- [ ] RED: `… > the producer and derivation strings equal those of expected-path.json, and every fragment carries the one producer`.
- [ ] RED: `… > accepted bytes are frozen before narrowing and deduplication: mutating the extraction result after the snapshot does not change the fragment`.
- [ ] GUARD: `… > the ordinary headless extract output is unchanged when the corpus route is off`.
- [ ] Implement `src/corpus/fragment-input.ts`: the `VersionedFragment` type, the writer input as an `AsyncIterable<VersionedFragment>` (GC:124), the freeze and the catalogue. Determinism starts at the frozen fragments; re-running a semantic provider is a new extraction.
- Allowed (2): `src/corpus/fragment-input.ts` (new), `tests/corpus/fragment-input.test.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/fragment-input.test.ts tests/corpus/occurrences.test.ts tests/multi-links-acceptance.test.ts
node scripts/check-no-python.mjs
```

#### P09 · Sources and entities

- Allowed verification: `V-E`; read-only `tests/fixtures/corpus/expected-path.json`.
- Source: GC:163, GC:179, GC:188, GC:348.
- [ ] RED: `tests/corpus/source-rows.test.ts > sources, renditions and scoped entities are projected from frozen fragments; a rendition refers to its source and its ID hashes exactly [source_ref, text_sha256, conversion]` (GC:137).
- [ ] RED: `… > the three mappings are projected with their kinds: an alias whose canonical entity sorts into the other shard, a redirect, and an unlinked mapping with a null canonical_id`.
- [ ] RED: `… > both mentions are projected and join their evidence and their fragment: one resolved, one that keeps its ambiguous candidate set; ambiguity is never a mapping kind`.
- [ ] RED: `… > an unresolved mapping is kept as data with its mapping version, and every declared candidate joins an entity of the mention's scope`.
- [ ] RED: `… > on the tiny fixture the entities rows carry the three entity IDs of expected-path.json in its scope`.
- [ ] Author `tests/fixtures/corpus/typed-fragments.ts`: the eleven typed inputs of GC:188, three mappings, two mentions, two hyperedges and four members, as typed fragment input. `fragment_id`, `mapping_id`, `mention_id` and `hyperedge_id` are producer-assigned. P11 reads this file and does not edit it.
- [ ] Implement `src/corpus/source-rows.ts`: the projectors of `sources`, `renditions`, `entities`, `entity_mappings` and `mentions`.
- Allowed (3): `src/corpus/source-rows.ts` (new), `tests/corpus/source-rows.test.ts` (new), `tests/fixtures/corpus/typed-fragments.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/source-rows.test.ts tests/corpus/fragment-input.test.ts tests/multi-links-acceptance.test.ts
node scripts/check-no-python.mjs
```

#### P10 · Assertions and citations

- Allowed verification: `V-E`; read-only `tests/fixtures/corpus/expected-path.json`.
- Source: GC:82–83, GC:149, GC:155, GC:164, GC:349; decision Q1 A.
- [ ] RED: `tests/corpus/assertion-rows.test.ts > every support is projected as its own assertion row, with its primary evidence at ordinal zero and the other evidence IDs in order`.
- [ ] RED: `… > an independent support beyond the inline citation bound survives through the matching full sidecar`.
- [ ] RED: `… > a sidecar whose citation signature does not match is refused` (GC:83).
- [ ] RED: `… > a legacy undirected edge whose orientation cannot be established is excluded from gold and recorded as source-gap; preserved _src and _tgt are accepted only when both match the unordered endpoints` (GC:149).
- [ ] RED: `… > an entity-only citation stays at entity or mention scope unless assertion support is attested`.
- [ ] RED: `… > each observation keeps basis_label, a nullable raw_score, score_origin, calibration=none and its review status; a numeric zero is kept` (GC:155).
- [ ] RED: `… > source, rendition and slice digests agree across the joined rows, and a missing required foreign key is an error`.
- [ ] RED: `… > on the tiny fixture both calls rows equal expected-path.json: subject, object, null slot key, assertion ID and primary evidence ID`.
- [ ] RED: `… > a memory record_id, a Live relationId, a typed occurrence ID and a v2 edge_key are kept as typed origin refs and never enter the assertion identity` (GC:136, GC:149).
- [ ] Implement `src/corpus/assertion-rows.ts`: the projectors of `assertions`, `evidence` and `assertion_evidence`. No identity is established by a name match.
- Allowed (2): `src/corpus/assertion-rows.ts` (new), `tests/corpus/assertion-rows.test.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/assertion-rows.test.ts tests/corpus/identity.test.ts tests/corpus/spans.test.ts tests/multi-links-acceptance.test.ts
node scripts/check-no-python.mjs
```

#### P11 · Membership and coverage

- Allowed verification: `V-E`; read-only `tests/fixtures/corpus/typed-fragments.ts`, owned by P09.
- Source: GC:165–166, GC:176–178, GC:350.
- [ ] RED: `tests/corpus/membership-rows.test.ts > both hyperedges and all four members of the typed fixture are projected with producer ID, scope, membership semantics, role, ordinal and evidence; a missing ordinal stays null`.
- [ ] RED: `… > an AST role and a semantic role are both carried, each from its originating fragment`.
- [ ] RED: `… > two irreducible roles for one (hyperedge_id, member_id) are reported as an unrepresentable membership, and complete status is withheld`.
- [ ] RED: `… > each fragment has one fragments row whose input_sha256 is the raw SHA-256 of its entire joined source, and exactly one coverage row with matching assertion and unresolved counts`.
- [ ] RED: `… > allowed extension data is stored as canonical JSON in extension_payload, keyed by fragment, with the extraction mode in extension_payload.mode`.
- [ ] RED: `… > a declared unresolved entity is valid data; a broken fragment reference is corruption`.
- [ ] Implement `src/corpus/membership-rows.ts`: the projectors of `hyperedges`, `hyperedge_members`, `fragments` and `coverage`.
- Allowed (2): `src/corpus/membership-rows.ts` (new), `tests/corpus/membership-rows.test.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/membership-rows.test.ts tests/corpus/source-rows.test.ts tests/multi-links-acceptance.test.ts
node scripts/check-no-python.mjs
```

#### P13 · Shards

- Allowed verification: `V-E`; read-only the vendored `expected.json` and `rows.json`.
- Source: GC:24, GC:47, GC:168, GC:190, GC:352.
- [ ] RED: `tests/corpus/shards.test.ts > each table is sorted by the UTF-8 bytes of the canonical primary-key array; row i goes to shard i mod 2 and keeps its order within the shard`.
- [ ] RED: `… > both files of every table are written as <table>/shard-0.arrow and <table>/shard-1.arrow, an empty table included, as uncompressed little-endian Arrow IPC File V5`.
- [ ] RED: `… > a record batch holds at most 64 rows: the 65th row of one shard starts a new batch`.
- [ ] RED: `… > the bytes of all 24 files are identical for any order of the input rows`.
- [ ] RED: `… > the replay adapter feeds the twelve golden tables of L04 release A and of release B to the writer, 35 rows each, and the decoded rows equal /releases/{A,B}/rows`.
- [ ] RED: `… > the replay covers the multibyte literal, the null offset, the cross-shard mapping, the unresolved reference, the two supports and both kinds of hyperedge`.
- [ ] RED: `… > a physical null has a null bitmap entry; decoded 64-bit integers are canonical decimal strings, binary is unpadded base64url and logical JSON columns are parsed values`.
- [ ] Record, without gating: for A and for B, whether the SHA-256 of each emitted shard equals the `files[].sha256` of the golden manifest in `expected.json`. Equality is not required: each manifest authenticates its own physical files (GC:47). The comparison goes to milestone M-P13.
- [ ] Implement `src/corpus/shards.ts`, and `tests/corpus/l04-replay.ts` (GC:190). The adapter returns, for each release, the emitted directory, the decoded tables and the envelope inputs: the labels, plan policy, producer versions, cursor, ontology and withdrawals of the adjacent `manifest`, the `source_plan.inputs`, `source_versions` and `split_manifest.members` built from the input tables, and the file catalogue of the emitted shards. P14 and P18 use it read-only.
- Allowed (3): `src/corpus/shards.ts` (new), `tests/corpus/shards.test.ts` (new), `tests/corpus/l04-replay.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/ tests/multi-links-acceptance.test.ts
node scripts/check-no-python.mjs
```

The third command runs every corpus suite of the head. After this row merges, the conductor records milestone M-P13.

#### P14 · Immutable manifest

- Allowed verification: `V-E`; read-only `tests/fixtures/corpus/l04/schemas/fixture-release-v1.json` and `tests/corpus/l04-replay.ts`.
- Source: GC:96, GC:190, GC:206–229, GC:353; decisions Q1 A and Q3 A; PD-02, PD-07.
- [ ] RED: `tests/corpus/manifest.test.ts > the tracked contracts/engram-corpus-release-v1.json equals, byte for byte, the derivation of the verified fixture schema, and a structural diff shows only the two value constraints and the schema metadata` (GC:213).
- [ ] RED: `… > each of the seven children is committed by the SHA-256 of its canonical bytes; profile_digest hashes the exact descriptor bytes; logical_state_digest covers every logical field of the twelve tables; release_id is D("engram-corpus/release/v1", body)` (GC:206–208).
- [ ] RED: `… > on the L04 replay the sealed A and B have the logical digests sha256:db1be2aea28a925257fffbf4141c55b581ae439d22d0f13084fddc5abe2d1051 and sha256:23e71be8d16e86efce0958432ae39e60a59e3b0bad0219d99507c46303c358a8, and B names the sealed A as parent` (GC:190).
- [ ] RED: `… > the field comparison holds on both profiles: producer and policies.byte_view differ, and every other member has the same shape` (GC:215–227).
- [ ] RED: `… > an unexpected member in a closed child is rejected even when the producer resealed it, and a row-derived child that differs from the projection of the decoded rows is rejected` (GC:229).
- [ ] RED: `… > the body omits tokenizer_digest, encoder_digest and index_manifest; parent is null at genesis; each cursor is {authority, cursor}`.
- [ ] RED: `… > an evidence-only edit changes the commitment` (GC:96).
- [ ] RED: `… > interrupted staging leaves the final path empty`.
- [ ] RED: `… > the handoff schema candidate is closed, carries the stage discriminator for the single committed fixture and for the full L11 paired handoff, and requires the commitments of GC:209, template_pins and mapping_pins included, both of which may be empty`.
- [ ] GUARD: `… > the hand-written envelope check and the producer schema agree, under Ajv, on both sealed replays and on every refusal vector of this suite` (PD-07).
- [ ] Implement `src/corpus/manifest.ts`: the derivation of the producer schema from the verified P00 bytes, the envelope check, the seal, and the atomic staging. Author `contracts/engram-handoff-v1.json`, the one candidate; P18 ships these exact bytes with their digest (GC:209). The committed `contracts/engram-corpus-release-v1.json` is the output of the derivation, never a hand edit; it is a modified copy of a licensed file, and the notice travels with it as PD-02 states: vendored at the l04 path, recorded in the lock, shipped in the kit's `licenses/`.
- Split boundary, if the sizing exceeds 150 lines before work starts: the derivation, the check and the seal first; the handoff candidate and the atomic staging second. Both halves keep their cases.
- Allowed (4): `src/corpus/manifest.ts` (new), `contracts/engram-corpus-release-v1.json` (new, derived), `contracts/engram-handoff-v1.json` (new), `tests/corpus/manifest.test.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/manifest.test.ts tests/corpus/shards.test.ts tests/corpus/contract-assets.test.ts tests/multi-links-acceptance.test.ts
node scripts/check-no-python.mjs
```

#### P15 · Physical verification

- Allowed verification: `V-E`; read-only `tests/corpus/l04-replay.ts`.
- Source: GC:96, GC:170, GC:207, GC:354.
- Each case fails before a handle is returned and names the offending path, field or shard.
- [ ] RED: `tests/corpus/verify-files.test.ts > a truncated footer and a wrong footer offset are refused`.
- [ ] RED: `… > a wrong IPC metadata version, a compressed column, a dictionary-encoded column, a reordered field and a wrong physical type are refused`.
- [ ] RED: `… > a wrong engram.contract and an unknown required feature are refused`.
- [ ] RED: `… > a length, a SHA-256 and a row count that differ from the catalogue are refused`.
- [ ] RED: `… > each of the 24 shards, removed in turn, is reported missing by its path`.
- [ ] RED: `… > a catalogue path that resolves outside the release directory is refused`.
- [ ] RED: `… > buffer lengths and offsets are checked with overflow-safe arithmetic`.
- [ ] GUARD: `… > the 24 files of both sealed L04 replays pass`.
- [ ] Implement `src/corpus/verify-files.ts`.
- Allowed (2): `src/corpus/verify-files.ts` (new), `tests/corpus/verify-files.test.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/verify-files.test.ts tests/corpus/manifest.test.ts tests/multi-links-acceptance.test.ts
node scripts/check-no-python.mjs
```

#### P16 · Logical verification

- Allowed verification: `V-E`; read-only `tests/corpus/l04-replay.ts`.
- Source: GC:21, GC:172–185, GC:207–208, GC:355.
- [ ] RED: `tests/corpus/verify-rows.test.ts > IDs, sort order, logical state and joins are recomputed from the decoded rows, and source_versions, source_plan.inputs and split_manifest equal their row projections exactly`.
- [ ] RED: `… > L06-1: two fragments with different producer labels: the dissenting fragment is rejected, even when both modes are supported`.
- [ ] RED: `… > L06-2: fragments.input_sha256 set to the hash of a proper subrange: the fragment lineage is rejected`.
- [ ] RED: `… > L06-3: the only coverage row of a fragment removed, then a coverage row duplicated in place of another's: both inventories are rejected`.
- [ ] RED: `… > L06-4: ambiguous injected as a mapping kind is rejected; the ambiguity stays in the mention status and its candidate IDs`.
- [ ] RED: `… > L06-5: one scoped row moved to another scope is rejected`.
- [ ] RED: `… > L06-6: an empty range, then a cut inside a multibyte character: both are rejected before resolution`.
- [ ] RED: `… > L06-7: an evidence ID minted with JSON numbers for the two offsets is rejected while the physical UInt64 values stay valid`.
- [ ] RED: `… > L06-8: a rendition ID hashed over a fourth member, the original media digest, is rejected`.
- [ ] RED: `… > each mutation keeps every other row valid and recomputes the enclosing hashes, so that no physical failure masks the target` (GC:172).
- [ ] RED: `… > an orphan row, a duplicate primary key and a changed literal are rejected even with resealed physical hashes`.
- [ ] RED: `… > the eight cases run on decoded rows of both producer profiles`.
- [ ] GUARD: `… > both sealed L04 replays pass with their expected logical digests`.
- [ ] Implement `src/corpus/verify-rows.ts`. It imports the identities of P05, the spans of P06 and the envelope check of P14; it declares none of them again.
- Allowed (2): `src/corpus/verify-rows.ts` (new), `tests/corpus/verify-rows.test.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/ tests/multi-links-acceptance.test.ts
node scripts/check-no-python.mjs
```

The third command runs every corpus suite of the head. After this row merges, the conductor records milestone M-P16.

#### P17 · Headless CLI

- Allowed verification: `V-E`, `V-E-PACK` (read-only, PD-09); read-only `engram-live/grammar-manifest.json`: the staged grammar is its `typescript` entry, and the bytes must equal that entry's SHA-256 before the kit inventory is written (PD-06).
- Source: GC:46, GC:79, GC:194–202, GC:232–240, GC:356; decision Q1 A; PD-09, PD-10.
- First acts: the recorded ruling of PD-10; a rebase on any open branch that lists `src/cli.ts` ([Queue rule](#queue-rule)).
- The cases run the built CLI from a fresh checkout of the tiny fixture in the run directory, with `ENGRAM_CORPUS_KIT` set to a staged kit tree that holds the schemas and the grammar.
- [ ] RED: `tests/corpus/commands.test.ts > engram extract <tiny> --projection training --source-plan <plan> --out <handoff> --require-coverage exits 0, writes one build receipt with disposition built and complete table counts, and writes release/manifest.json with its 24 shards`.
- [ ] RED: `… > engram projection verify <manifest> --source-plan <plan> exits 0 with disposition verified, and observed_release_id equals the expected_release_id it loaded from the sealed build receipt before reading the manifest`.
- [ ] RED: `… > engram projection verify-split <plan> <manifest> exits 0 and writes one receipt` (its body under the ruling of PD-10).
- [ ] RED: `… > the verified path is entry —calls→ dispatch —calls→ blue: both assertion IDs, both primary evidence IDs and both slice digests equal expected-path.json`.
- [ ] RED: `… > an uncommitted edit of the checkout leaves the accepted bytes and the release ID unchanged` (GC:39).
- [ ] RED: `… > a strict build with an uncovered required range exits nonzero with disposition refused, a null release ID and a diagnostic that names the range`.
- [ ] RED: `… > each receipt is a closed body with receipt_digest = D(domain, body); counts and lengths are decimal strings; template_pins and mapping_pins are empty arrays; on refusal the unobserved values are null` (GC:232–237).
- [ ] RED: `… > standard output holds exactly one JSON document and the diagnostics go to standard error; a refusal names the offending input, field or shard`.
- [ ] RED: `… > rebuilding from the frozen fragments gives the same 24 file hashes and the same release ID`.
- [ ] GUARD: `… > engram extract <dir> --no-cluster gives the output of the receiving base`.
- [ ] GUARD: `… > dist/cli.js holds no static import of apache-arrow, and the literal import("apache-arrow") survives in it` (PD-09).
- [ ] Implement: `src/corpus/receipts.ts`, the closed build and verify bodies; `src/corpus/commands.ts`, the three commands over P03–P16; in `src/cli.ts`, the `--projection training` branch of `extract`, taken before the shape conversion narrows the result (GC:79), and the `projection` command group. The ordinary `extract` flags and output keep their meaning outside `--projection training` (GC:194).
- Split boundary, if the sizing exceeds 150 lines before work starts: the receipt bodies first, the CLI wiring second.
- Allowed (4): `src/cli.ts`, `src/corpus/commands.ts` (new), `src/corpus/receipts.ts` (new), `tests/corpus/commands.test.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/commands.test.ts tests/corpus/verify-rows.test.ts tests/multi-links-acceptance.test.ts
$HEAVY npm run test:substrate-tarball
node scripts/check-no-python.mjs
```

P17 runs the tarball acceptance and not `./scripts/check-packed-surface.sh`, on purpose: the lot changes no export map, the acceptance walks the executable entries and therefore the changed CLI (`scripts/substrate-tarball-acceptance.mjs:937–949`), and the guard on `dist/cli.js` holds the Arrow import to its literal lazy form; the packed-surface script checks the published conditions of the export map (`scripts/check-packed-surface.sh:57–59`), which is unchanged here and which P18 checks when it adds `./corpus`.

#### P18 · Packed handoff

- Allowed verification: `V-E`, `V-E-PACK`; read-only `tests/corpus/l04-replay.ts`, `scripts/fixtures/packed-surface/check-cjs.cjs` and `candidate-manifest.json`; read-only `engram-live/grammar-manifest.json`: the grammar the kit ships is its `typescript` entry, and the bytes must equal that entry's SHA-256 before the kit inventory is written (PD-06).
- Source: GC:25, GC:46–48, GC:202, GC:209, GC:309, GC:357–365; decision Q3 A; PD-02, PD-11, PD-16.
- First act: a rebase on every open branch that lists one of its shared files ([Queue rule](#queue-rule)). The expected export keys are those of the receiving head plus `./corpus`.
- [ ] RED: `tests/corpus/handoff.test.ts > @sentropic/engram/corpus resolves in ESM and in CommonJS from the installed kit, exports writeTrainingProjection, verifyRelease and verifySplit, and exports none of advanceFrame, latentQuery and learningReceipt` (GC:202, GC:260).
- [ ] RED: `… > the kit holds its package.json and lockfile v3 with file:tarballs/engram.tgz and apache-arrow at exactly 21.2.0, the cache entry of every remote package and integrity of that lock, the grammar assets, the licences with LICENSE-CONTRACTS, the three engram schemas and the Arrow profile, the nine L04 files, and the per-file inventory` (GC:361–363).
- [ ] RED: `… > from the kit root, npm ci --offline --ignore-scripts --no-audit --no-fund --cache ./npm-cache succeeds with no pre-existing modules and no user npm cache, and the raw integrity of each dependency equals the install lock` (GC:365). The case prints the isolation tier it ran under (PD-11).
- [ ] RED: `… > P0-producer: from the installed writer the three commands exit 0 on real A; the verify receipt is verified with observed_release_id equal to expected_release_id; the grader matches both assertion IDs, both primary evidence IDs and both slice digests to expected-path.json` (GC:46).
- [ ] RED: `… > P0-producer: with each of the 24 shards removed in turn, verify exits nonzero with refused and names the missing path`.
- [ ] RED: `… > P0-producer: a rebuild from the frozen fragments reproduces all 24 file hashes and the release ID`.
- [ ] RED: `… > both L04 replay directories are written by the installed writer through the replay adapter: the decoded rows equal the inputs, and the logical digests are those of GC:47`.
- [ ] RED: `… > handoff.json validates against contracts/engram-handoff-v1.json, names every delivered file with its role, length and SHA-256, and its raw-plan, catalogue, coverage and pin commitments equal those of the build and verify receipts` (GC:209, GC:240). Beside the kit, the delivery has accompaniments (GC:363), and the case enumerates them, each with the role it carries in `handoff.json`: release A (release), the source object pack (source object pack), the frozen fragments (frozen fragment), the receipts (receipt), both L04 replay directories of the previous case (replay fixture) and the grader `tests/fixtures/corpus/expected-path.json` (grader, separately mounted). A handoff that omits one of them fails the case. The role identifiers are those of the P14 schema.
- [ ] RED: `tests/shared-provenance-chunk.test.ts > keeps the public exports map unchanged`, with `./corpus` added to the expected keys and its target pinned (GC:357).
- [ ] GUARD: `tests/corpus/handoff.test.ts > the packed public tarball holds none of the nine files, of the producer schema or of an embedded copy of them under dist` (PD-02).
- [ ] GUARD: `… > dist/corpus.js reaches the Arrow host only through the literal import("apache-arrow"), and importing the entry without the host succeeds` (GC:309).
- [ ] Implement: `src/corpus/index.ts`, the public entry; the `corpus` entry in both maps of `tsup.config.ts`, under the same name (`tsup.config.ts:63–79`, `:111–127`); `apache-arrow` added to `optionalRuntimeDeps` in `tsup.config.ts` (`:37–59`), the one external list that both entry maps and the CLI block share (`:103`, `:135`, `:145`), so that no block inlines the host; `./corpus` in `package.json` with its `types`, `import` and `require` conditions; the import of the entry in `scripts/fixtures/packed-surface/check-esm.mjs`; `scripts/pack-corpus.mjs`, compatible with Node 20, which packs the receiving branch's version and writes the kit `engram-corpus-writer-v1/` and the handoff of GC:359–363. The kit's own manifest and its `file:` reference are generated artefacts, not tracked manifests.
- The suite of this row packs and installs inside its cases, as `tests/memory-substrate-tarball.test.ts` does, and sets its own timeout. The pack step fills the kit cache and needs the network; the install step runs offline.
- Registry pair: if the build changes an asset digest, `registry/entries.v1.json` and `registry/publisher-assets.v1.json` join the numbered set, nine files (PD-16).
- Split boundary, if a split is needed: the export-map change, with `tsup.config.ts`, `package.json`, `check-esm.mjs`, `tests/shared-provenance-chunk.test.ts` and both pack guards, first; the kit builder and the handoff suite second (GC:299). The kit builder counts in full under the ceiling.
- Allowed (7): `src/corpus/index.ts` (new), `scripts/pack-corpus.mjs` (new), `tsup.config.ts`, `package.json`, `scripts/fixtures/packed-surface/check-esm.mjs`, `tests/shared-provenance-chunk.test.ts`, `tests/corpus/handoff.test.ts` (new).
- Gate:

```sh
$HEAVY npm run build
$HEAVY npm run lint
$HEAVY $VT tests/corpus/ tests/shared-provenance-chunk.test.ts tests/multi-links-acceptance.test.ts
$HEAVY npm run test:substrate-tarball
$HEAVY env GRAPHIFY_PACKED_SKIP_BUILD=1 ./scripts/check-packed-surface.sh
node scripts/check-no-python.mjs
```

P18 closes on the engram receipt (GC:357). After it merges, the conductor packs at the merge head, records the digests of the kit inventory, of the handoff and of the handoff schema, and records milestone M-P18. P0-replay and P0-real are GraphLM's receipts.

## Later phases

The three sections below fix, for each later lot, its dependencies, its exact Allowed files, its exit gate, its ceiling, its estimate and its disk class. Muse 1.3 builds and Muse Wonder reviews every row. Every rule of [Commissioning Rules](#commissioning-rules) binds them. Each row inherits `V-E`; a class B row that changes `src/corpus/index.ts`, `src/corpus/commands.ts` or a public entry also inherits `V-E-PACK`. Its gate is the common sequence, build, lint, the row's own suite with `tests/multi-links-acceptance.test.ts`, the pack guards where inherited, then the zero-Python guard, each heavy command under the lock. A phase starts with its phase-opening amendment (PD-17): until that amendment is recorded, no builder of the phase starts.

## C · Paired releases and the pilot data gate

C carries the request's P0-priority EVOL-02 and EVOL-03 through two real revisions and a published head, and precedes D in delivery priority (GC:297). It can start from P0-producer (GC:48). Low estimate: 8.75 engineer-days (GC:374).

| Lot | Depends on | Allowed files | Exit gate, from the spec | Lines ≤ | ETA | Disk |
|---|---|---|---|---:|---:|---|
| **C00** · Corpus publication fence (GC:385) | P18 | `src/storage/publication-fence.ts` (new), `tests/corpus/publication-fence.test.ts` (new) | A file-ticket fence for corpus head paths only, with the memory adapter as a read-only reference (`src/storage/memory-projection.ts:400–417`, `:430–465`, `:475–524`, `:668–708`). Two OS processes race at one path; independent paths make progress; a killed ticket holder is recovered. The memory adapter and its standalone bundling test stay with the memory conductor. | 145 | 0.5 d | A |
| **C01** · Edit projection (GC:386) | P18 | `src/corpus/edits.ts` (new), `tests/corpus/edits.test.ts` (new), `tests/fixtures/corpus/backend-template-v1.json` (new), `tests/fixtures/corpus/backend-fragment.ts` (new) | Validate `engram/engram.corpus-backend@1.0.0` at `sha256:53c669317012318f5a2dcb590dafdd1984620273786a60f472a978e4f100ab2d`, over the exact preimage of GC:143. The fixture producer grounds `default_backend` in the annotated direct return and submits its semantic fragment through P08. Two dispatcher slots, additive `calls`, two independent supports; withdrawing one keeps the other. A missing annotation, pin or unique binding withholds the replacement. | 145 | 1 d | A |
| **C02** · As-of selection (GC:387) | C01 | `src/corpus/as-of.ts` (new), `tests/corpus/as-of.test.ts` (new) | Through the product entry, under the memory-neutrality guard: the gate runs `tests/memory-neutrality.test.ts`. Fold per-authority cursors, then apply per-assertion closed intervals. Point and open intervals, the hole at 3 between [1,2] and [4,5], and a revision with unknown world time. | 125 | 0.75 d | A |
| **C03** · File-set head (GC:388) | C00 | `src/storage/corpus-head.ts` (new), `src/corpus/publish.ts` (new), `src/corpus/index.ts`, `tests/corpus/publish.test.ts` (new) | Serialize on the namespaced fence, re-read the expected digest and generation, publish the durable head and the replay receipt of GC:238. Two OS processes race and one wins. Recovery from a lost acknowledgment and from an A→B→A pointer cycle. | 150 | 1.5 d | B |
| **C04** · Pins and recovery (GC:389) | C02, C03 | `src/corpus/leases.ts` (new), `tests/corpus/leases.test.ts` (new), `src/corpus/commands.ts` | Every hop, alias and byte resolution is bound to one checked handle. 1,000 interleaved A/B reads, clock advancement, a cross-purpose open, crashes on either side of the swap, and a rollback to an eligible A. | 145 | 1 d | B |
| **C05** · Terminal exclusion (GC:390) | C04 | `src/corpus/eligibility.ts` (new), `tests/corpus/eligibility.test.ts` (new) | Revoke the lease after candidate selection: the managed resolver discloses zero withdrawn bytes on the fresh, cached and old-pin paths. GraphLM's acknowledgment of dependent-state invalidation is required for revocable live inputs. | 135 | 1 d | A |
| **C06** · Prefix-only features (GC:391) | P18 | `src/corpus/feature-view.ts` (new), `src/corpus/sources.ts`, `tests/corpus/feature-view.test.ts` (new) | A suffix, a future fix and a hidden test carry canaries. Re-extract from the authorized prefixes only. Scan every feature row, alias, posting, cached excerpt, fragment, evidence handle and allowed file for the canaries and for their derived answers. | 145 | 1 d | A |
| **C07** · Pilot source profiles (GC:392) | P18; C06 on `src/corpus/sources.ts` | `src/corpus/source-profiles.ts` (new), `src/corpus/sources.ts`, `src/corpus/fragment-input.ts`, `tests/corpus/source-profiles.test.ts` (new) | Verify a full L11 plan and consume its permitted TypeScript and Rust inputs with pinned grammars. Cross-scope aliases and an unaudited ambiguous callee give no hard label. Match the plan's raw-versus-prefix field rules. | 140 | 1 d | A |
| **C08** · Paired handoff (GC:393) | C04, C05, C06, C07 | `src/corpus/paired-handoff.ts` (new), `src/corpus/commands.ts`, `tests/corpus/paired-handoff.test.ts` (new), `tests/fixtures/corpus/tiny-repo.ts`, `tests/fixtures/corpus/expected-pair.json` (new) | Real A and B under C01's template and its P08 fragment route. B edits only `route.ts`: the annotated return goes from `blue()` to `green()`. The `entry —calls→ dispatch` assertion and evidence IDs stay identical. The `default_backend` slot persists with a new fact, assertion, evidence ID and callee slice. Both paths, the withdrawal with a surviving support, the unrelated third-file control and zero mixed pins. Deliver A and B, the permitted train and dev manifests and the native verification. | 135 | 1 d | B |

Four points bind the phase-opening amendment of C.

1. **Pointer authority (Q4 A).** `engram projection publish <manifest> --expect <digest@generation|absent> --operation-id <id>` calls `publish(release, expectedHead, operationId)` for one scope and purpose (GC:242). The engram checkpoint conductor owns the head and the rollback. A builder publishes only to test scopes inside its run directory.
2. **The fence duplicates about 70 lines of the memory adapter, on purpose (GC:242).** C00 does not import, move or edit the memory helper.
3. **One release per homogeneous group (GC:395).** At C the producer emits one release per group and a train or dev index of `(group, release_id, source_plan_digest)` entries, bound in the producer handoff.
4. **Derived prefixes (GC:397).** The feature-side source row takes its `tree`, `blob` and `raw_sha256` from the permitted prefix materialization's own Git objects. The original provenance stays in the separately permissioned audit ledger, and the prefix object pack carries no original history. GraphLM owns the native intake, the alignment and the adjudicated precision of L13/G1.

Serial order inside C, from the shared files: `src/corpus/sources.ts` (C06, then C07), `src/corpus/commands.ts` (C04, then C08), `src/corpus/index.ts` (C03), `tests/fixtures/corpus/tiny-repo.ts` (C08, after P02). C00 and C01 may run side by side.

## D–F · Wider coverage, scale and optional indexes

D's independent scale preparation can start after P18. E qualifies deltas and, on GraphLM's recorded need, packing. F depends on a measured need (GC:297). Low estimates: D 8 engineer-days, with the measured machine time of D07 in addition; E 5.5, of which 2.25 for E03 and E04 independently of the optional 3.25-day pack; F 1.5 (GC:375–377).

| Lot | Depends on | Allowed files | Exit gate, from the spec | Lines ≤ | ETA | Disk |
|---|---|---|---|---:|---:|---|
| **D01** · Producer hooks (GC:403) | P08; ships after P18; rebased on any branch that lists a plan/10 row 37 file | `src/extraction-batch.ts`, `src/direct-llm-extract.ts`, `src/corpus/fragment-input.ts`, `tests/corpus/producer-hooks.test.ts` (new) | One release producer, with the extraction mode recorded per fragment. Accepted profile and direct chunks reach the sink before their merges. Refused chunks are excluded; a cache hit replays only with frozen provenance; backpressure propagates. `src/extraction-batch.ts` is a public entry: the row inherits `V-E-PACK`. | 145 | 1 d | B |
| **D02** · Coverage ledger (GC:404) | D01 | `src/corpus/coverage.ts` (new), `tests/corpus/coverage.test.ts` (new), `src/corpus/commands.ts` | One invocation accounts for TypeScript, Markdown and a two-page paper. A late-page assertion beyond 20,000 units, a missing credential and a processed-zero case have distinct receipts. Strict mode withholds publication on any uncovered mandatory range. | 145 | 1 d | B |
| **D03** · Converted evidence (GC:405) | D02 | `src/corpus/renditions.ts` (new), `src/corpus/coverage.ts`, `tests/corpus/renditions.test.ts` (new) | Keep the conversion recipe, the raw and rendition digests, page and bounding box, and repeated quote candidates. Resolve the correct slice from the frozen text. Page-only evidence has null offsets. | 125 | 0.75 d | A |
| **D04** · Bounded joins (GC:406) | P18 | `src/corpus/sort-runs.ts` (new), `tests/corpus/sort-runs.test.ts` (new) | Spill sorted partitions and join through a disk index. Cross-partition IDs and an identical logical digest, with a referenced row in the last partition. Whole-graph allocation fails the test. | 145 | 1.5 d | A |
| **D05** · Large catalogue (GC:407) | D04 | `src/corpus/paged-catalog.ts` (new), `tests/corpus/paged-catalog.test.ts` (new), `src/corpus/shards.ts` | Stream the input inventory, the batch output and the verification under byte and in-flight caps. Page the catalogue under a new physical-profile digest. Detect oversize rows and truncated catalogue chains. The two-shard fixture and its raw digest stay intact (GC:251). | 145 | 1.25 d | B |
| **D06** · Resume (GC:408) | D05 | `src/corpus/checkpoints.ts` (new), `src/corpus/shards.ts`, `tests/corpus/checkpoints.test.ts` (new) | Advance only after a durable batch. Kill between shard and checkpoint, resume from verified hashes and match a clean build exactly. | 125 | 1 d | A |
| **D07** · Scale qualification (GC:409) | D06; the class C slot and floor; GraphLM's streaming verifier | `tests/corpus/volume-fixture.ts` (new), `tests/corpus/volume.test.ts` (new) | Reserve the class C floor for output, spill and replay before each run. Run the physical gates of GC:256, over 512 MiB and over 2 GiB of distinct uncompressed record data, with helpers counted in the 512 MiB aggregate peak RSS. Record the peak RSS and the measured output bytes. GraphLM's streaming verifier crosses a shard boundary and reproduces the resumed digest. | 145 | 1.5 d plus measured run time | C |
| **E01** · Typed buckets (GC:410) | C04; GraphLM records a need beyond its L06 image | `src/corpus/pack-adjacency.ts` (new), `tests/corpus/pack-adjacency.test.ts` (new) | Directory entries join stable IDs, typed objects and evidence in either traversal direction. Permute physical IDs and shards and compare the answers with the full-release oracle. | 145 | 1.5 d | A |
| **E02** · Paged supports (GC:411) | E01; the same recorded need | `src/corpus/support-pages.ts` (new), `tests/corpus/support-pages.test.ts` (new), `src/corpus/commands.ts` | Bound hub and support reads independently at 100,000 entries. Reject a stale view, a missing dictionary and an overflowing offset. Record cold and warm bytes and latency from GraphLM's mapped reader. | 145 | 1 d | B |
| **E03** · Delta composition (GC:412) | C01, C02, C03 | `src/corpus/delta.ts` (new), `tests/corpus/delta.test.ts` (new) | Apply ordered per-authority ranges and explicit old and new revisions. Rename, replacement, independent withdrawal and dictionary remap against a full rebuild. | 145 | 1.25 d | A |
| **E04** · Delta publication (GC:413) | E03, C04 | `src/corpus/publish-delta.ts` (new), `tests/corpus/publish-delta.test.ts` (new), `src/corpus/commands.ts` | Fail closed on a stale base or a missing shard. Replay an acknowledged delta exactly once. Compact and compare the eligible logical state under a competing publisher. | 145 | 1 d | B |
| **E05** · Pack and delta equivalence (GC:414) | E02, E04, C05; the same recorded need | `tests/corpus/pack-delta.test.ts` (new), `tests/corpus/edited-hub.ts` (new) | A clean mapped image and a compacted overlay return identical eligible supports, payload and counts across withdrawal and remapping. Record the native comparison. | 110 | 0.75 d | A |
| **F01** · Index attachment (GC:415) | A measured ANN need on the exact reader; E02 if the optional pack is used | `src/corpus/index-descriptor.ts` (new), `tests/corpus/index-descriptor.test.ts` (new) | Reject a stale encoder, row set, scope, dimension or dictionary. Reopen an eligible release by digest with and without the verified attachment. | 130 | 0.75 d | A |
| **F02** · ANN qualification (GC:416) | F01; E04 for overlays | `src/corpus/attach-index.ts` (new), `src/corpus/index.ts`, `tests/corpus/attach-index.test.ts` (new) | An inserted row resolves at the frozen encoder. Deleted neighbours in base, delta and cache never surface. GraphLM supplies recall@K and the measured lookup cost before the attachment is enabled. | 120 | 0.75 d | B |

Three points bind the phase-opening amendments of D–F.

1. **Conditional rows.** E01, E02 and E05 are commissioned only after GraphLM records a workload or a bound its own L06 image cannot meet (GC:14, GC:102). F01 and F02 are commissioned only on a measured ANN need (GC:104). E03 and E04 do not wait for either.
2. **D07 and the ordinary collection.** `vitest.config.ts:11` collects every `tests/**/*.test.ts`, so `tests/corpus/volume.test.ts` would enter the ordinary `npm test` and the hosted matrix. The amendment of D fixes how the two volume cases stay out of that collection while their absence still fails the D07 gate. No lot solves it by a silent skip.
3. **D07 and disk.** D07 takes a class C slot, which the three plans share, and at least 20 GiB; it measures free space before each run and reserves more if the measured need exceeds the floor (GC:308). Its run directory is under `/home/antoinefa/.cache-tmp/engram-lanes/`, and each scale run is one heavy command under the lock.

Serial order from the shared files: `src/corpus/commands.ts` (D02, E02, E04, with C04 and C08), `src/corpus/shards.ts` (D05, then D06), `src/corpus/coverage.ts` (D02, then D03), `src/corpus/fragment-input.ts` (D01, with C07), `src/corpus/index.ts` (F02, with C03).

## W · Wire fixture lots

The wire lots are independent of the first code release (GC:418). The three JSON Schemas are closed request and receipt envelopes `{domain, body, bodyDigest}`, read from the lock of P00 (GC:260). Four lots run on the pinned fixtures and on injected ports, for 4 engineer-days (GC:276, GC:379).

| Lot | Depends on | Allowed files | Exit gate, from the spec | Lines ≤ | ETA | Disk |
|---|---|---|---|---:|---:|---|
| **W01** · Wire conformance (GC:422) | P01 | `src/corpus/wire.ts` (new), `tests/corpus/wire.test.ts` (new) | Read the common nine-file lock. Verify the three exact schemas, the domains, the request and receipt kinds, the canonical preimages, the UInt64 bounds and the body digests. A wrong domain or hash, or nonempty required features, fails before dispatch. The request body digests of `frame.messages.genesis`, `query.messages.read` and `learning.messages.observed` are those of GC:293. | 145 | 1 d | A |
| **W02** · Event bindings (GC:423) | W01 | `src/corpus/frame-events.ts` (new), `tests/corpus/frame-events.test.ts` (new) | Resolve the authorized observed events, the visible-through cursor and the scoped artifact ranges. Reject a future or foreign event and a slice digest mismatch. The fixture uses an injected journal port. | 135 | 1 d | A |
| **W05** · Bounded query (GC:426) | W01; the L04 fixture handle | `src/corpus/latent-query.ts` (new), `tests/corpus/latent-query.test.ts` (new) | Finite f32 decoding, prefix and depth, caps and tie order on L04's tiny graph. Reject a later prefix, a wrong scorer and a deadline, and distinguish empty from byte-capped. | 150 | 1 d | A |
| **W08** · Learning envelope (GC:429) | W01 | `src/corpus/learning.ts` (new), `tests/corpus/learning.test.ts` (new) | Probability, a strictly later outcome, expiry and censoring. Reject repeated wire roots. Changing the future outcome preserves the feature digest. | 135 | 1 d | A |

Four rules bind these lots.

1. **No export.** `advanceFrame`, `latentQuery` and `learningReceipt` are exported from `@sentropic/engram/corpus` only after their live lots have an owning row and pass their gates (GC:260). None of the four lots lists `src/corpus/index.ts`.
2. **Memory neutrality.** Each test reaches memory behaviour through the product entry under test, with an injected fixture port (GC:307). The gate of W02 runs `tests/memory-neutrality.test.ts`.
3. **A fixture receipt closes no live gate.** G5 and G6 stay `unverified` (GC:276).
4. **Schema checks.** The phase-opening amendment decides, under PD-07, between a hand-written check of the three wire schemas and a declared validator. A declared validator is a root-manifest change: it adds `package.json` and `package-lock.json` to the lot and puts it behind the queue rule.

**Six live lots are not schedulable: they have no owning row** (GC:276, GC:433). They contribute zero days to the commissioned schedule. Their estimates are sizing information for the memory conductor's request.

| Lot | Waits for | Allowed files, if commissioned | Lines ≤ | Sizing | Disk |
|---|---|---|---:|---:|---|
| **W03** · Atomic advance (GC:424) | W02; a live journal commitment | `src/corpus/frame-commit.ts`, `tests/corpus/frame-commit.test.ts` | 150 | 1.5 d | A |
| **W04** · Recovery (GC:425) | W03; an idempotent host tool | `src/corpus/frame-recovery.ts`, `tests/corpus/frame-recovery.test.ts` | 135 | 1 d | A |
| **W06** · Managed read (GC:427) | W05, C05; a live read and disclosure port | `src/corpus/latent-lease.ts`, `tests/corpus/latent-lease.test.ts` | 135 | 1 d | A |
| **W07** · Independent session handoff (GC:428) | W04, W06 | `src/corpus/session-handoff.ts`, `src/corpus/index.ts`, `tests/corpus/session-handoff.test.ts` | 110 | 0.75 d | B |
| **W09** · Root lineage (GC:430) | W08; live dreaming and admission receipts | `src/corpus/learning-lineage.ts`, `tests/corpus/learning-lineage.test.ts` | 140 | 1.25 d | A |
| **W10** · Independent dream handoff (GC:431) | W07, W09; R-E5 installed | `src/corpus/dream-handoff.ts`, `src/corpus/index.ts`, `tests/corpus/dream-handoff.test.ts` | 115 | 0.75 d | B |

## External prerequisites, not built by this plan

| Prerequisite | Owner | What waits for it | Source |
|---|---|---|---|
| The recorded review of this plan and the commissioning act | Conductor; Muse Wonder | Every lot | Row 0 |
| The acknowledgment of the P07 announcement | plan/09 conductor | P07 | GC:305 |
| The ruling on the preimages of the extractor and extraction-profile pins | Spec author, through the conductor | P08 | PD-08 |
| The ruling on the receipt body of `verify-split` | Spec author, through the conductor | P17 | PD-10 |
| An external-directory test entry, and `graphlm::memory::Release::open` recorded on both L04 replay directories | GraphLM | P0-replay | GC:47, GC:50 |
| The producer-aware intake: the L13 mapping of the engram envelope and the adoption of the handoff schema by digest | GraphLM | P0-real, which stays `unverified` until GraphLM runs it | GC:48, GC:209 |
| A full L11 plan: at least three repositories, families, clone clusters and sources, with nonempty train, dev and test populations | GraphLM | C07, C08 | GC:50, GC:119 |
| The acknowledgment of dependent-state invalidation for revocable live inputs | GraphLM | C05 | GC:390 |
| The native verification of A and B, and the frozen-weight comparison that follows | GraphLM | The exit of C08; L13/G1 | GC:393, GC:397 |
| The streaming verifier for large delivery | GraphLM | D07 | GC:256, GC:409 |
| A recorded workload or bound that GraphLM's own L06 image cannot meet | GraphLM | E01, E02, E05 | GC:102 |
| A measured ANN need, the index and recall@K | GraphLM | F01, F02 | GC:104, GC:416 |
| The answer on the per-sleep manifest reading of `dependentManifest` and `affectedManifests` | GraphLM | The wording of W08 and W09; no schema change | GC:291 |
| Three capabilities in successor work after plan/10: the atomic frame head with operation replay and a recoverable tool receipt; the authorized 128-f32 address and scorer binding with final disclosure revalidation; the root-to-training-manifest lineage with invalidation on withdrawal | Memory conductor proposes, the owner commissions | W03, W04, W06, W07, W09, W10; GraphLM's L17/G5 and L19/G6 | GC:268–276 |
| The plan/10 rows the live adapters consume: rows 4, 5, 10, 30–35, 59, 67–70 and their releases | plan/10 | The six live wire lots | GC:264–266 |

## Sources

- **The spec.** `spec/SPEC_ENGRAM_GRAPHLM_CORPUS.md` at the receiving head, read in full: GC §Commissioning rules (GC:303–333), GC §Delivery lots (GC:295–433) and GC §Four decisions for the owner (GC:435–444) are the commissioning inputs.
- **The brief.** `BRIEF-plan-11.md` in the ignored design directory of the authoring checkout: the owner decisions of 30/11, the builder routing and the workstation rule of 28/11.
- **The receiving plans.** `plan/09-BRANCH_LIVE_GIT_INDEXING.md` and `plan/10-BRANCH_MEMORY_SESSION_JOURNAL.md` at the receiving head, for the shape of this plan, the verification sets, the disk classes, the queue and the shared files.
- **The grant.** GraphLM `LICENSE-CONTRACTS` at `72b61133`, and the nine blobs at `0118045b` and at `72b61133`, read in the local clone.
- **Receiving-head facts read by this author.** `package.json`, `tsup.config.ts`, `vitest.config.ts`, `tsconfig.json`, `.github/workflows/typescript-ci.yml`, `scripts/build-live.mjs`, `scripts/check-live-package.mjs`, `scripts/check-packed-surface.sh`, `scripts/substrate-tarball-acceptance.mjs`, `scripts/gen-mcp-memory-assets.mjs`, `scripts/check-no-python.mjs`, `src/extract-core.ts`, `src/ontology-guardian/canonical.ts`, `src/ontology-guardian/diagram-view-shape.ts`, `tests/shared-provenance-chunk.test.ts`, `tests/memory-neutrality.test.ts`, `tests/helpers/multi-links-inventory.ts`, `worked/mixed-corpus/raw/analyze.py` (as bytes).
- **Not executed by this author.** No build, no lint, no test and no gate of any lot. Two computations were run: the recomputation of the nine SHA-256 values and of the notice, and the historical byte span of P06.
- **The review's minors, folded.** `REVIEW-plan-11-wonder.md` in the same design directory: its nine minors M1–M9 are folded in this text. Read for that fold, with no build, lint, test or gate run: `engram-live/grammar-manifest.json` (PD-06); `package-lock.json` and the installed tsup 8.5.1 it resolves (PD-09); the count of the five conditional keywords in the four pinned GraphLM schemas (PD-07).

## Summary

- **52 lots are tabled.** P0 has 19 (P00–P18), C has 9, D has 7, E has 5, F has 2 and the wire section has 10. 41 are commissioned by this plan: P0, C, D, E03, E04 and the four wire fixture lots; some of them wait for a GraphLM input listed under External prerequisites. 5 are conditional on a need GraphLM records: E01, E02, E05, F01, F02. 6 live wire lots have no owning row and are not scheduled.
- **P0 is 13.5 engineer-days at the spec's low estimate, 20 likely and 30 high** (GC:373). Its longest dependency chain is 10.25 days, or 9.75 with the spec's own dependency cells (PD-05). It needs the class B slot four times: P12, P07, P17, P18.
- **GraphLM waits for four milestones**: M-P01, M-P13, M-P16 and M-P18. The first three hand over digests and lane artefacts before the kit.
- **The grant is recorded and verified**: MIT, on the three contract patterns, at `72b61133`; the nine pinned files are the same objects at the content pin. The notice travels with every copy.
- **The corpus plan yields.** It shares files with plans 09 and 10 in four P0 rows: `src/extract-core.ts` in P07, the root manifest and lock in P12 and P18, `src/cli.ts` in P17, and the export surface in P18.
- **Two rulings are open**, and neither blocks P00: the preimages of two producer pins before P08 (PD-08), and the receipt body of `verify-split` before P17 (PD-10).
- **`unverified` at the end of P0, by design**: P0-replay and P0-real, which are GraphLM's receipts; the isolation tier of the workstation, when the namespace probe is refused; every later phase.
