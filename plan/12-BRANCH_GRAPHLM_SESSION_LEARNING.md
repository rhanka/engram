# GraphLM session and learning delivery (`engram`): C08 pair, literal assertions, EVOL-13/14/15

Status: plan only, written 2026-12-26. No code, test or contract changed. Every RED, gate and date is `unverified` until executed.
Target: 2026-12-31. Owner GO of 2026-12-26 ("build them now, in priority"), relayed in the authoring brief; its primary record was not read.
Base: `docs/plan-evol-13-15` at `7c35065fb0328fce03e8e3c716ae805f47d68d7a`.
Builds on `plan/11-BRANCH_GRAPHLM_CORPUS.md` (W01-W10) and `spec/SPEC_ENGRAM_GRAPHLM_CORPUS.md` (cited GC:n).
`plan/BRANCH_TEMPLATE.md`, named in the brief, does not exist in this checkout or its history (`missing source`); the plan/11 lot format is followed.

GraphLM paths below are relative to the GraphLM checkout (read only), branch `feat/graphlm-pilot` at `87a4d66`.

## Rules inherited from plan/11

- One logical change per lot, at most 150 non-test implementation lines and 12 changed files. Split before exceeding.
- Test-first: write the named failing case, observe the failure, implement, pass it.
- Builder is never the reviewer. A lot merges on a green gate and a recorded review GO.
- One heavy command at a time, under the shared lock. Disk floor: class A 5 GiB, class B 10 GiB.
- Zero Python. No `/tmp`. No `git stash`. No AI trailer. No push or release cut from a lot.
- Corpus tests import nothing from `engram-memory/`. No new `{source,target}` row constructor under `src/corpus/`.

Gate preamble, once per lot from the lot's worktree root:

```sh
: "${LOT:?}"; RUN="$HOME/.cache-tmp/engram-lanes/plan12-$LOT"; mkdir -p "$RUN/tmp"
export TMPDIR="$RUN/tmp" TMP="$RUN/tmp" TEMP="$RUN/tmp"
HEAVY='nice -n 19 flock /run/user/1000/engram-heavy.lock'
VT='npx --no-install vitest run --configLoader runner --maxWorkers=1 --no-file-parallelism'
$HEAVY npm ci --legacy-peer-deps && $HEAVY npm run build
```

**G(files)** below means: `$HEAVY $VT <files> tests/memory-neutrality.test.ts tests/multi-links-acceptance.test.ts`, then `$HEAVY npm run lint`, then `node scripts/check-no-python.mjs`. Zero collected cases fails the gate.

## Facts that shape the plan

1. **No producer can seal a usable pair.** `src/corpus/paired-handoff.ts` verifies two sealed sides. `pilot-release.ts` hard-codes `parent: null`, `withdrawn_assertion_ids: []` and `single_valued: []`. The C08 tests build their own releases with `parent: null`.
2. **The current C08 index rule conflicts with GraphLM's split rule.** `paired-handoff.ts` requires one side in train and one in dev. GraphLM refuses a family that crosses splits (`crates/graphlm/src/train/data.rs:510-511`), and its contrast rows need two releases of one family with the same question and different answers (`data.rs:736-754`, `tools/src/dataset-compile.ts:1739-1755`). Lot C3 therefore delivers two lineages (one train, one dev), each with A and B in one split. This changes the pair rule of GC:393 and needs a recorded spec amendment (Q1).
3. **Literal supply from the pinned train/dev sources is small.** `returns_literal` yields zero assertions under a strict rule. Other literal predicates are needed (L1, L2).
4. **EVOL-13/14/15 live adapters need ports that do not exist**: an atomic frame head in the journal transaction, a numeric scorer port and root-to-manifest lineage (GC:269-276).
5. **GraphLM has one consumer pin slot** for the corpus handoff, `.artifacts/session/handoff.json` and `.artifacts/dream/handoff.json` (`crates/graphlm/src/session/frame_delta.rs:2874-2881`, `fixtures/engram/pin.json`). Its own pending question D-B blocks a live G5/G6 pass whatever Engram delivers (Q2).

## Lots

### C · The missing C08 pair (first, buildable now)

**Input set.** Engram-authored fixture sources only, committed under `tests/fixtures/corpus/c08/`, `permitted_use=conformance`. These are authored programs: the facts are extracted from them by parser, and the delivery says the sources are a conformance fixture, not pilot evidence.

| Path | Content |
|---|---|
| `tests/fixtures/corpus/c08/pair-set.json` | Lineages, splits, scope, cutoff, the file list of revision A and of revision B |
| `.../train/a/{entry.ts,route.ts,mirror/route.ts}` | `entry` calls `dispatch`; `@defaultBackend dispatch` returns `blue()`; `blue` and `green` each return a distinct string literal; `mirror` gives a second support of the same fact |
| `.../train/b/route.ts` | Only change: `return green();` |
| `.../dev/a/**`, `.../dev/b/route.ts` | Same shape with distinct names, literals and bytes |
| `tests/fixtures/corpus/backend-template-v1.json` | Existing template pin, unchanged |

Revisions are deterministic Git commits built at assembly time (fixed author and date, as `buildPairRepo` in `tests/fixtures/corpus/tiny-repo.ts`). The existing `tiny/` fixture and `expected-pair.json` stay unchanged.

| Lot | Depends on | Files | Tests (RED first) | Gate |
|---|---|---|---|---|
| **C1** Grounding producer in `src/` | none | `src/corpus/backend-ground.ts` (new, moved from the fixture), `tests/fixtures/corpus/backend-fragment.ts` (re-export) | Existing C08 cases stay green; `groundBackend is exported from src/corpus` | G(`tests/corpus/paired-handoff.test.ts`). The move exceeds 150 lines: record it as a pure-move exception. Class A |
| **C2** Seal A, then B with parent A | C1 | `src/corpus/pair-release.ts` (new), `tests/corpus/pair-release.test.ts` (new), `tests/fixtures/corpus/c08/**` (at most 9 files) | `B.body.parent equals A.release_id`; `withdrawn_assertion_ids is non-empty, sorted, taken from A and absent from B rows`; `unchanged entry assertions keep their ids`; `each string literal has object_kind=literal, null object_entity_id, datatype xsd:string and an exact byte span`; `two builds are byte-identical` | G(`tests/corpus/pair-release.test.ts tests/corpus/paired-handoff.test.ts`). Class A |
| **C3** Verifier, command and delivery | C2 | `src/corpus/paired-handoff.ts`, `src/corpus/pair-assembly.ts` (new), `src/corpus/commands.ts`, `tests/corpus/pair-assembly.test.ts` (new), `tests/corpus/paired-handoff.test.ts` | `refuses B whose parent is not A`; `accepts a same-split lineage`; `refuses a family present in two splits`; `refuses a delivery without one train and one dev lineage`; `inventory lists every release_id and logical_state_digest`; `no revocable binding and no acknowledgment are emitted`; `writes release-index.canonical.json` | G(both test files). Class B |
| **C4** Delivery (operations, no code) | C3 | none tracked | Two assemblies; `diff -r` empty; `projection verify` or `verifyCorpusRows` on the four releases; both paired checks exit 0 | Record digests in the pull request and Track |

`C2` emits `returns_literal` only for a function whose every own return is one string literal. The pair thus carries the paths `entry -calls-> dispatch -default_backend-> blue -returns_literal-> "..."` (3 hops), with different answers in A and B; no literal may occur in the subject name or a predicate. C3 extends the pair receipt `paths` with that third hop and a `leaf_literal` for each side (today it ends on an entity leaf, `leaf_object`), and adds the file `tests/fixtures/corpus/expected-pair.json` only if the legacy two-hop receipt changes. The pair gives only a few questions; it does not supply the hundreds that training needs.

**Commands (C4).** `pair-assemble` does not exist yet; C3 creates it.

```sh
OUT=.artifacts/corpus/c08-pair
node dist/cli.js projection pair-assemble --spec tests/fixtures/corpus/c08/pair-set.json \
  --pin tests/fixtures/corpus/backend-template-v1.json --out "$OUT"
for f in train dev; do
  node dist/cli.js projection paired-handoff "$OUT/sides/$f-a.json" "$OUT/sides/$f-b.json" \
    --pin tests/fixtures/corpus/backend-template-v1.json --kit "$OUT/kit" \
    --withdraw-side b --withdraw-assertion "$(cat "$OUT/sides/$f-withdraw.id")" > "$OUT/paired-handoff-$f.json"
done
```

`--withdraw-assertion` names one of the two supports of the B backend fact; the verifier requires the other to survive. `--entry-subject` and `--entry-object` default to `entry_entry` and `route_dispatch`; the dev call passes its own names.

**Expected outputs.** Under `.artifacts/corpus/c08-pair/`:

```text
releases/train/<family>-a/manifest.json + 24 shards     releases/train/<family>-b/...
releases/validation/<family>-a/...                      releases/validation/<family>-b/...
sides/{train,dev}-{a,b}.json                            sides/{train,dev}-withdraw.id
paired-handoff-{train,dev}.json                         handoff.json (catalogue with every file sha256)
kit/inventory.json                                      release-index.canonical.json
schemas/engram-corpus-release-v1.json
```

GraphLM copies the tree under `.artifacts/engram/src/graphlm-intake/c08` and the kit under `c08-kit` (`research/c08-intake-checklist-20261224.md`, step 3). Whether its adapter accepts this layout is `unverified` (Q3).

### Need (1): the rule behind `source_plan_digest`

Two different values share the name. Both use RFC 8785 canonical bytes (`src/ontology-guardian/canonical-core.ts:62-65`).

| Value | Rule | Code |
|---|---|---|
| `handoff.source_plan_digest` | `"sha256:" + hex(SHA-256(UTF8("engram-corpus/pilot-index/v1") + 0x00 + UTF8(RFC8785(handoff.release_index))))` | `src/corpus/pilot-assembly.ts:95`, `digestFor` in `src/corpus/identity.ts` |
| `release_index.*[].source_plan_digest` and `manifest.body.source_plan` | `"sha256:" + hex(SHA-256(UTF8(RFC8785(manifest.source_plan))))`, no domain prefix | `src/corpus/manifest.ts` (`childDigest`), `pilot-assembly.ts:75` |

Neither hashes the L11 plan file: its raw-byte digest is `handoff.input_sha256`. Checked on the delivered copy `.artifacts/engram/handoff-l11-remeasure/`: the top value recomputes to `sha256:0ef3a70b...e687`, and the four per-release values match. GraphLM can recompute both today; C3 also writes the exact preimage bytes for the pair.

### Need (2): section 11 of the GraphLM rulings (dependent-state acknowledgment)

**Confirmed for the planned pair: no binding is revocable, so no acknowledgment is owed.** The inputs are committed fixture blobs at fixed commits, and the sealing path passes no `RevocableBinding` (`src/corpus/eligibility.ts:31`). This is a statement about a pair not yet built; C3 asserts it by test and `handoff.json` records it.
The `withdrawn_assertion_ids` of B is release content, not a revocation of a binding. A stays valid under its own pin. GraphLM is asked to confirm that reading (Q4).

### L · Literal-valued assertions (blocks GraphLM graph training)

**GraphLM row contract, verified in its code.** `object_kind="literal"`, `object_entity_id` null, `literal_datatype` non-empty with no closed list (`crates/graphlm/src/memory/release.rs:1009-1023`; we use `xsd:string`), `literal_bytes` as base64url UTF-8 (`tools/src/dataset-compile.ts:245-248`), unit and language null. Answer at most 512 tokens (`train/data.rs:555`), QA generation 256 (`protocol/pilot-v1.json`, `decoding.qaNewTokens`), copy at most 4096 bytes (`memory/read.rs:19`). Evidence with offsets at every hop (`dataset-compile.ts`, `anchoredEvidence`). Paths of 1 to 3 hops ending on a literal, never traversed backwards (`dataset-compile.ts:255-275`); one surface per subject and (predicate, direction) sequence (`:774-790`); the answer must not appear in the question (`data.rs:617`).

**Predicates and counts.** Prototype measurement of 2026-12-26 on the `base` views of the pinned train (semver, yup) and dev (ow, regex) blobs, with the plan's grammar WASMs. Calls are resolved by unique name inside one file, plus `this.x()`, `self.x()` and `Self::x()`. Test sources were not read. **These are estimates, not producer output.**

| Predicate | Extracted from | Datatype | train | dev |
|---|---|---|---:|---:|
| `calls` (entity edge) | function and method bodies | - | 96 | 21 |
| `has_member` (entity edge) | top-level object literal to property | - | 34 | 0 |
| `reads_constant` (entity edge) | identifier bound to an extracted constant | - | 1 | 0 |
| `has_return_type` | declared return annotation, exact source slice | `xsd:string` | 120 | 190 |
| `has_doc_summary` | first line of the doc comment, exact slice | `xsd:string` | 10 | 61 |
| `has_value` | constant or object property with a literal initializer | `xsd:string` | 35 | 0 |
| `default_of_<name>` | parameter default literal | `xsd:string` | 4 | 1 |
| `throws_message` | literal first argument of a thrown constructor | `xsd:string` | 2 | 0 |
| `returns_literal` | every own return is the same literal | `xsd:string` | 0 | 0 |

| Distinct answers after GraphLM's path rules | train 1 / 2 / 3 hops | dev 1 / 2 / 3 hops |
|---|---|---|
| Forward edges only | 171 / 26 / 13 | 245 / 37 / 6 |
| Entity edges also walked in reverse, as `derivePaths` does | 171 / 53 / 53 | 245 / 69 / 23 |

Multi-hop total: about **198** with reverse steps, **82** forward only. This is short of "hundreds" with any margin, and most end on a return type, a weak question. `calls` then `returns_literal`, GraphLM's example, has zero instances on these sources. Return types are stored as the literal text of the annotation; no type is inferred.
No synthetic or invented fact is added to the pinned releases. If GraphLM needs more multi-hop rows, the options are a new source-plan version with literal-rich repositories (GraphLM-owned, L11 is never edited) or an authored fixture labelled as such (Q5).

| Lot | Depends on | Files | Tests (RED first) | Gate |
|---|---|---|---|---|
| **L1** Call scope: methods, self calls, members | none | `src/corpus/pilot-ast.ts`, `tests/corpus/pilot-calls.test.ts` (new) | `this.x() and self.x() resolve only to a unique definition of the same owner`; `ambiguous or shadowed names emit nothing`; `test modules are excluded`; `existing function-call assertion ids are unchanged` | G(`tests/corpus/pilot-calls.test.ts tests/corpus/pilot-handoff.test.ts`). Class A |
| **L2** Literal supports | L1 (shared output shape) | `src/corpus/pilot-literals.ts` (new), `src/corpus/pilot-ast.ts`, `tests/corpus/pilot-literals.test.ts` (new) | `evidence slice bytes equal literal_bytes`; `a non-literal or escaped value emits nothing`; `a literal over 4096 bytes emits nothing`; `two distinct returns emit no returns_literal`; `verifyCorpusRows accepts the release` | G(`tests/corpus/pilot-literals.test.ts tests/corpus/pilot-handoff.test.ts`). Class A |
| **L3** New pilot delivery (operations) | L2 | none tracked (`scripts/pack-corpus-pilot.mjs`, unchanged) | Two assemblies, empty `diff -r`, native verification of four releases, measured counts replace the table above | New `handoff.json` digest and four new release ids. `19b1fe74...` stays valid and is not overwritten |

L3 changes only the pilot delivery. The pair needs no rebuild for literals: it carries them from C2.

### W · EVOL-13 advanceFrame, EVOL-14 latentQuery, EVOL-15 learningReceipt

The six live lots had no owning row (GC:276). **This plan is proposed as their owning row under the owner GO**; J1 also needs the memory conductor's grant because plan/11 forbids corpus lots under `engram-memory/`. The three functions stay unexported until their live lot passes (GC:260).

| Lot | EVOL | Depends on | Files | Tests (RED first) | Gate |
|---|---|---|---|---|---|
| **W01** Wire conformance | all | none | `src/corpus/wire.ts`, `tests/corpus/wire.test.ts` | Three schemas, domains, canonical preimages, UInt64 bounds; wrong domain or hash and non-empty required features fail before dispatch | G, A |
| **W02** Event bindings | 13 | W01 | `src/corpus/frame-events.ts`, `tests/corpus/frame-events.test.ts` | Future or foreign event and slice digest mismatch are refused (injected port) | G, A |
| **W08** Learning envelope | 15 | W01 | `src/corpus/learning.ts`, `tests/corpus/learning.test.ts` | Probability in (0,1], strictly later outcome, expiry, censoring, repeated roots refused, feature digest stable | G, A |
| **W05** Bounded query | 14 | W01 | `src/corpus/latent-query.ts`, `tests/corpus/latent-query.test.ts` | Finite f32, prefix, depth, caps, tie order; later prefix, wrong scorer and deadline refused; empty differs from truncated | G, A |
| **J1** Atomic frame head in the journal | 13 | W01; memory conductor grant | `engram-memory/session-front-engine.ts`, `src/session-front/journal.ts`, `tests/session-front-frame-commit.test.ts` (new) | Replay lookup before parent compare in one transaction; two writers give one successor; original receipt bytes survive head advance | `$HEAVY $VT tests/session-front-frame-commit.test.ts tests/session-front-ingest.test.ts`, lint, no-python. Class A. No second frame store |
| **W03** Atomic advance | 13 | W02, J1 | `src/corpus/frame-commit.ts`, `tests/corpus/frame-commit.test.ts` | Genesis, successor, exact retry, changed retry, two writers; missing capability commits nothing | G, A |
| **W04** Recovery | 13 | W03 | `src/corpus/frame-recovery.ts`, `tests/corpus/frame-recovery.test.ts` | Death before and after publication and before acknowledgment gives original bytes and one tool effect (idempotent test tool) | G, A |
| **W06** Managed read and scorer port | 14 | W05; C05 code in `leases.ts`, `eligibility.ts` | `src/corpus/latent-lease.ts`, `tests/corpus/latent-lease.test.ts` | Revalidation before reply; withdrawn neighbour and revoked lease give zero selections and bytes | G, A |
| **W07** Independent session handoff | 13+14 | W04, W06 | `src/corpus/session-handoff.ts`, `src/corpus/index.ts`, `tests/corpus/session-handoff.test.ts` | The emitted bundle meets the contract below and reuses no L04 frame root or producer | G, B |
| **W09** Root lineage | 15 | W08 | `src/corpus/learning-lineage.ts`, `tests/corpus/learning-lineage.test.ts` | Withdrawn root yields `revoked` with affected manifests; independent root preserved; repeats count once | G, A |
| **W10** Independent dream handoff | 15 | W07, W09; R-E5 installed host | `src/corpus/dream-handoff.ts`, `src/corpus/index.ts`, `tests/corpus/dream-handoff.test.ts` | Receipts bound to real admission or patch dispositions, zero-change included | G, B |

W07 and W10 both edit `src/corpus/index.ts`: serial.

#### What GraphLM's `handoff.json` files must contain

**Session, `.artifacts/session/handoff.json` (W07).** Sources: `crates/graphlm/src/session/mod.rs:785-880`, `:1080-1410`, `frame_delta.rs:3037-3160`, `tools/src/continuity.ts:1495-1730`.

- `schema: "graphlm_session_handoff_v1"`; one `producer` across all envelopes, not starting with `graphlm`.
- `frame.artifactBytesBase64url` and `frame.messages`: `genesis`, `genesisReply`, `successor`, `successorReply`, `racingWriter`, `racingConflict`, `conflictingRetry`, `retryConflict`. Each is `{envelope, canonicalPreimage}` with `envelope = {domain, body, bodyDigest}`.
- `query.messages`: `read`, `readReply`, `withdrawnReply`, `emptyReply`, `byteCapped`, `truncatedReply`, `wrongScorer`, `wrongScorerReply`, `laterPrefix`, `laterPrefixReply`, `deadline`, `deadlineReply`, `revokedReply`.
- `query.context`: `prefixFence`, `scorerDigest`, `expectedSelection` (canonical order), `withheldLogicalId`, `prefix`, `prefixDigest`, at least two distinct `suffixes`.
- Optional `negatives` and `externalAttestation {producerId, engramCommit, releaseManifestDigest, transportDigest, evolMilestones:["EVOL-13","EVOL-14"], attestationDigest}`. We emit the attestation.
- Acceptance: at least two committed frame roots absent from GraphLM's local stores and L04 vectors, eight query receipts, and the raw file SHA-256 equal to a `received` pin.

**Dream, `.artifacts/dream/handoff.json` (W10).** Sources: `crates/graphlm/src/dream/mod.rs:585-882`, `tests/dream_handoff.rs`.

- `producer` (not `graphlm-local-fixture`), `scope`, `purpose`, `policyDigest`; scope and policy digest must not reuse the L04 fixture.
- `learning.messages`: `observed`, `observedReply`, `changedOutcome`, `changedOutcomeReply`, `missingOutcome`, `censoredReply`, `withheld`, `withheldReply`, `revokedReply`, `expiredReply`; optional `earlyOutcome`, `repeatedRoots`, `invalidProbability`.
- `learning.context`: `nowMs`, `features {cutoff, tokens, selected}`, `withdrawnRoot`, `independentRoot`, `affectedManifests`.
- `negatives`, `rawGraph`, `cycles` (cycle input: `cycleId`, `operationId`, `nowMs`, `baseDigest`, `parentAdapterDigest`, `budgetSlots`, `withdrawnRoots`, `revokedManifests`, `forceZeroChange`, `candidateGroups`, `trajectories`). Admission and patch receipt digests are needed by `tools/src/replay-eval.ts:600-632`.

## Parallel lanes and schedule

Three build lanes. Heavy commands stay serial on the workstation. A dependent lot may start on its predecessor's branch head and rebases after review. Dates assume work on 27/12 (Sunday) and same-day review.

| Day | Lane 1 (pair and literals) | Lane 2 (EVOL-13) | Lane 3 (EVOL-14 and 15) |
|---|---|---|---|
| 26/12 Sat | C1; C2 starts | W01 | L1 |
| 27/12 Sun | C2; C3 starts | W02 | W08, L2 |
| 28/12 Mon | **C3, C4: pair delivered 18:00** | J1 | W05 |
| 29/12 Tue | L3: literal pilot delivery | W03 | W06 |
| 30/12 Wed | fix round for GraphLM intake of the pair | W04 | W09 |
| 31/12 Thu | buffer, review fixes | **W07: session handoff (EVOL-13+14)** | W10 only if its host is installed |

W02, W08 and W05 are independent after W01. L1-L2 are independent of C. J1 is the critical item: it waits for a grant and edits the memory journal.

| Item | Planned date | Grade of the result |
|---|---|---|
| C08 pair | **28/12** | Built from authored fixtures, verified natively |
| Literal pilot delivery | **29/12** | New delivery; counts to be measured |
| EVOL-13 `advanceFrame` | fixture port 27/12; journal-backed 30/12; in handoff **31/12** | No slack; slips if J1 is not granted on 27/12 |
| EVOL-14 `latentQuery` | fixture 28/12; managed read 29/12; in handoff **31/12** | Scorer is Engram's injected one until Q7 is answered |
| EVOL-15 `learningReceipt` | envelope 27/12; lineage **30/12** | Injected lineage and admission receipts only |

## What cannot fit before 31/12

1. **Live EVOL-15 dream handoff (W10) as a qualified delivery.** It needs an installed dreaming host (R-E5, rows 67-70, installation `unverified`), live admission or patch receipts and outcomes observed after a real cutoff. A bundle built from injected ports would not be an independent producer proof and will not be presented as one.
2. **Live G5 and G6.** They need GraphLM's pin decision (D-B), its GPU runs and its audit after our delivery. G6 cannot close this year on this plan.
3. **Hundreds of multi-hop literal questions from the current L11 sources**, with comfortable margin over the 100 multi-hop floor of the sealed cohort (`protocol/llm-judges-v1.json:265-266`). Measured potential is about 198 on train and dev before judge filtering.
4. **GraphLM intake exit 0 for the pair**: it depends on GraphLM blockers B1-B8 (`research/c08-intake-checklist-20261224.md`), outside this plan.
5. **An npm release** exporting the three functions: the release train belongs to the conductor.

If a day is lost, cut in this order: W10, W09, L3, then EVOL-14 live read (W06). C1-C4 are kept.

## Open questions for GraphLM

| Id | Question | Blocks | Our default |
|---|---|---|---|
| Q1 | Do you accept two same-split lineages (train, dev) instead of one train side and one dev side? | C3 | Yes |
| Q2 | Which pin slot holds the session and dream handoff digests (your D-B)? | live G5/G6 | Deliver files and digests; you pin |
| Q3 | Which directory layout, `handoff.json` and `kit/inventory.json` shape does your adapter expect for two A/B lineages? The pair's `input_sha256` is not the L11 plan: how do you bind it? | C4 intake | Layout above |
| Q4 | Confirm that `withdrawn_assertion_ids` of B needs no section 11 acknowledgment. | C4 intake | No acknowledgment |
| Q5 | Are `has_return_type`, `has_doc_summary`, `has_value`, `default_of_*`, `throws_message` usable? If 198 is too few, will you issue a new source-plan version, or accept a labelled authored fixture? | training | Extract all; add no invented fact |
| Q6 | A and B keep unchanged assertions, evidence and renditions, but `checkNoMixedReads` rejects any sharing between releases (`tools/src/engram-intake.ts:737-749`). Will you narrow it to unrelated releases? | C4 intake | Keep shared rows |
| Q7 | Which scorer and encoder digests, and which scoring function, must a live latent read use? | EVOL-14 live | Injected scorer, declared digest |
| Q8 | Must `committedRoot` follow your `graphlm/frame-root/v1` preimage (`session/frame.rs:1032`), or is it opaque to the handoff check? | W03 | Publish our own preimage rule |
| Q9 | Are the dream `cycles` and `rawGraph` required from the producer, and with what minimum? | W10 | At least three cycles |
| Q10 | Will a late delivery (31/12) still be consumed, and by what hour? | schedule | Send as each lot lands |

## GraphLM answers (2026-12-26, relayed by the GraphLM session; they override earlier assumptions)

- Two lineages, distinct families; A and B of a lineage stay in the same split.
- Delivery layout: `c08/a` and `c08/b`, each with `handoff.json`, `schemas/`, `releases/{train,validation}/<family>/`; one `kit/inventory.json` with the four `release_id` and `logical_state_digest`; one `paired-handoff.json` for both lineages. `input_sha256` is the SHA-256 of the delivered `pair-set.json`; the L11 plan stays unchanged. No exit 0 of the GraphLM intake is promised.
- No revocable binding, so no acknowledgement; a withdrawal recorded in B is not a revocation.
- Predicates to align first: `calls`, `returns_literal`, `const_value` (instead of `has_value`).
- Test releases are needed after the pair, for the literal lot. No new source plan without an owner decision; an authored fixture counts as conformance, not as pilot evidence.
- Scorer and encoder: unknown, inject ours with a declared digest. Publish our `committedRoot` rule. Dream handoff needs `rawGraph` and at least three cycles.
- Last reception 2026-12-31 12:00 Montreal time, digest measurement only.
- Priority: the A/B pair on 2026-12-28, then literals with test releases.
