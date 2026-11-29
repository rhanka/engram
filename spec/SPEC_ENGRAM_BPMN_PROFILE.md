# SPEC — engram BPMN ontology profile `bpmn@2` (round 3 of 3, approved)

| | |
|---|---|
| Status | **Draft, round 3 of 3 (final round).** Not admitted. Instance format embedded by Focus: **variant A, owner decision of 28/11** (§6). Profile id `bpmn@2` (E-1). |
| Date | 2026-11-27 |
| Author | engram spec author session (Fable 5.2) |
| Inputs of this round | `REVIEW-spec-bpmn-r2.md` (verdict CHANGES-REQUIRED, reviewer Neon: R2-B1, R2-M1 to R2-M3, R2-m1 to R2-m4); `BRIEF-spec-bpmn-r3.md`; `ADDENDUM-h2a-needs.md` (unchanged: the format question is open); shared plan `/home/antoinefa/src/h2a/tmp/h-cond/bpmn-4/PLAN.md` |
| Companion files | `example-neutral-as-is.json`, `example-neutral-to-be.json` (same directory). Round 3 changed no byte of either file: every run of this round passes on them (digests in §6.7). |
| Owner request | 2026-11-26, verbatim at PLAN:4. Not reproduced here because it names a client; this file carries no client content (PLAN:7). |

**Scope.** The profile that lets engram hold "the ontology" of BPMN process diagrams: its identity, its types,
its constraints, the two candidate instance formats a Focus dossier may embed, the lowering of a `bpmn@1`
document to semantic BPMN 2.0 XML (no DI, no extension) and its round-trip check, both owned by engram, the
contract asked of bpmn-canvas `./layout` (DI, render, customisation), and the path to admission in the engram
catalog.

**Non-goals.** Extraction of BPMN from source documents (separate workstream, R7 in §0.3); execution semantics;
layout, rendering and theming (bpmn-canvas and the design system); the Focus node schema itself (h2a); the
choice of the render stack and of the future of bpmn-js (owner decision dossier in progress at the design
system, PLAN:20, PLAN:65).

**Tooling constraint.** Everything engram builds for this profile is Node/TS. No Python script, job or image.
The bpmn-moddle resources are vendored as sha256-pinned files; engram takes no npm runtime dependency for them.

---

## Verification rule (design note, round 3)

**Why this note exists.** Two findings of the round-2 review belong to a class already found in round 1: R2-B1
recurs B-2 (2), and R2-M1 partially recurs M-4. The cause was the same both times. A statement about an
external contract was accepted on a reading, on a transcription of that contract in another repository, or on a
run over a sample.

| Statement of round 2 | What supported it | What an execution shows |
|---|---|---|
| A `collection` of `struct` carries the many-valued value slots | engram's transcription of the shape (`EG:src/model-schemas.ts:9`) and the shape check of one excerpt | diagram-core `0.7.0` declares no such schema, and its validator throws on one (DC-4, §3.11) |
| "The table [of excluded slots] is complete" | a diff of own slots against the matching schema type | with inherited slots and every concrete type run through the schema and the reader: two more cases of `documentation`, one more slot, three slots that can hold no value and two types that can have no instance (§3.8, §3.9) |
| W-2 writes schema-valid tags | both examples and one fixture | four slots are schema-invalid under that rule and valid under their slot name, each executed in both forms (§7.2) |

**The rule.** It binds this file and the commits of §9.

| Id | Rule |
|---|---|
| VR-1 | A statement about an external contract — `@sentropic/diagram-core` `0.7.0`, the OMG schemas `BPMN20.xsd` and `Semantic.xsd`, bpmn-moddle `10.3.1` — is tagged `[RUN]` only when the pinned artefact itself was executed on it: the validator of diagram-core, a schema validator on the OMG files, the reference reader. A transcription of the contract in another repository is not the contract. |
| VR-2 | A statement that says "every", "complete" or "total" is backed by a run over the whole population, and the file gives the population: the number of types, of slots, of cells. A run over the examples supports a statement about the examples only. |
| VR-3 | Every run has a control that fails: an input the checker must refuse. A harness that cannot fail proves nothing. |
| VR-4 | The file records the command and the result of each run (§0.4, Appendix A). What was read and not executed is tagged `[FACT]`. What was neither is listed in §0.5. Neither supports a completeness statement. |
| VR-5 | Each run of this round becomes a permanent test in a commit of §9; §0.4 names the commit. Where engram may not import the artefact a test needs, the commit says who runs it (Q-EG-6). |

**What round 3 executed under this rule.** Commands, populations and controls are in §0.4.

| Contract | Run | Population | Result |
|---|---|---|---|
| diagram-core `0.7.0` | `validateProfile` on the generated profile; `validateDocument` on the variant-A document of each example | 131 entity types, 2 port types, 96 relation types; 76 and 149 records | no diagnostic, under the profile id `bpmn@2`. Under the id `bpmn@1` the executor refuses to run a generated profile (§2.1). |
| diagram-core `0.7.0` | the same on generated documents | 1 081 trees, then 108 more: every usable type, every slot, every child type, every target kind of a multi-kind reference slot | no diagnostic; tree to document to tree and document to tree to document are identities on canonical bytes |
| OMG schemas, bpmn-moddle `10.3.1` | lowering, schema validation, parse-back, comparison with NX | 1 054 cells over 108 types and 271 slots; 108 instances that hold every slot at once | all schema-valid, no reader warning, equal with NX |
| OMG schemas, bpmn-moddle `10.3.1` | every slot excluded for a schema or reader reason and every type moved to tier `out` for that reason, in each candidate XML form | 11 slots in 17 forms, 2 types in 2 forms | no form is both schema-valid and read back exactly (§3.8, §3.9) |

---

## Round 3 changes

Finding ids are those of `REVIEW-spec-bpmn-r2.md` (`REV2`). "Run" names the row of §0.4 that holds the command
and the result.

| Finding | How it is folded | Where closed | Run |
|---|---|---|---|
| R2-B1 (1) `collection` of `struct` | The binding uses no `struct` and no `collection` of `struct`. Every type that carries an id and is neither a port nor a relation is an entity, attached by a containment relation record. The two usable types without id are entity records with a synthetic key. `BaseElement.documentation`, `DataAssociation.assignment`, `Definitions.imports` and `CallableElement.ioBinding` are containment relation types. | §3.10; §3.11; M-A (§6.2) | X-3, X-4; probe DC-4 in X-5 |
| R2-B1 (2) vacuous K-4 predicate | Four predicates, each evaluated on the pinned descriptor. K-4: no `isId` slot, 6 concrete types, 2 usable. K-3: an id and single-valued reference slots `sourceRef` and `targetRef`, 4 types. K-2: the two types of §3.3. K-1: the other 108, 100 usable. Every element that carries an id has a reference, so an association, a lane partition or a relationship can point to it. | §3.11 | X-2 |
| R2-B1 (3) three unmapped multi-class slots, and `Activity.loopCharacteristics` | A reference slot whose usable target types are of several kinds is a binary relation type named by the slot id, with roles `holder` and `referent` and an explicit `index`: seven slots, the three of the review among them. The two loop types are both K-1, so `loopCharacteristics` has one carrier. | §3.11; M-A6 | X-2; 27 kind-targeted cells in X-4 |
| R2-B1, fix 3: shape drift between engram and the design system | Recorded with its location on both sides and its executed effect. | DC-4 (§3.11); Q-DS-6; SG-28 | X-5 |
| R2-M1 (1), (2), (4) three slots absent from the excluded table | `bpmn:BaseElement.documentation` is excluded on `bpmn:Definitions` and on `bpmn:Documentation`; `bpmn:Lane.partitionElement` is excluded. Each with the forms executed. | §3.8 | X-6, X-8 |
| R2-M1 (3) four slots schema-invalid under W-2 | W-2 writes the slot name when the descriptor flags the slot **or** when the schema type declares a local element of that name. The four slots are listed; the table of the 25 slot-named slots is derived from the schema. | W-2 (§7.2) | X-7, X-8, X-9 |
| R2-M1 (5) concrete `bpmn:ItemAwareElement` | Tier `out`: the schema has no type and no element for it. | §3.9 | X-6, X-8 |
| R2-M1, completeness | The statement of round 2 is replaced by an exhaustive run: 1 203 cells diffed, 1 054 cells executed, 108 instances holding every slot at once. | §3.8; §7.2; L-1 | X-6, X-7, X-9 |
| R2-M2 tier membership | Tier is a property of a type, given by explicit lists that partition the 120 concrete types: 70 `core`, 38 `extended`, 12 `out`. `bpmn:DataState`, `bpmn:ParticipantMultiplicity`, `bpmn:Assignment` and `bpmn:Property` are rows of §3.2; concrete `bpmn:DataAssociation` is tier `out`. | §3.2; §3.9 | X-2 |
| R2-M3 (1) order of `DataAssociation.sourceRef` in `endpoints` | A data association is an entity record; its two ends are reference relation records with an explicit `index`. Every relation record of a document has exactly two endpoints, one per role: no endpoint position carries data. | §3.4; §3.11; M-A5, M-A6 | X-4; DC-7 in X-5 |
| R2-M3 (2) `struct.targetTypes` exact match | No struct schema remains. The exact-match behaviour is executed and recorded as a rule for any later use of `struct`. | DC-5 (§3.11) | X-5 |
| R2-m1 excerpt | The excerpt is replaced by executed bytes that include the root record, a `bpmn:Definitions.rootElements` record and the documentation of the process. The complete documents of both examples pass diagram-core `validateDocument` and engram `checkSemanticShape`. | §6.2 | X-3, X-10 |
| R2-m2 commit sizing | The tables of L1b are JSON data files; L1b and L2a may each split in two. | §9.1 | — |
| R2-m3 children and text in one element | Executed again by the scratch writer; part of the fixture of L3a. | §7.5 | X-11 |
| R2-m4 baselines | engram `origin/main` is `1876e6dc0`; design system `origin/main` is `e53923b38`. No difference on the files this specification cites. | §0.2 | X-1 |

**Found by executing, beyond the review.**

| Id | Finding | Where |
|---|---|---|
| N-R3-1 | diagram-core `0.7.0` cannot run a generated profile under the id `bpmn@1`: that id is one of four retained legacy identities, bound to the legacy adapter and to the digest of the shipped skeleton. The same profile runs under `bpmn@2`. | §2.1, fact 8; DC-1 |
| N-R3-2 | A `collection` of `struct` is not refused with a diagnostic by diagram-core `0.7.0`: `validateDocument` throws a `TypeError`. | DC-4 |
| N-R3-3 | Three slots can hold no value, because the only type they admit is of tier `out`: `bpmn:Collaboration.participantAssociations`, `bpmn:CallConversation.participantAssociations`, `bpmn:Collaboration.choreographyRef`. | §3.8 |
| N-R3-4 | The descriptor order of child slots is schema-invalid for ten types. The two rows that round 2 marked "not executed" are executed. | §3.1 |
| N-R3-5 | diagram-core checks the tree shape per relation type: a record with two parents through two different containment types is accepted. The engram validator owns that check. | DC-8; M-A9 |
| N-R3-6 | A fold group of a diagram-core view accepts only an entity type with the container capability or `foldable: true`. The generated profile sets neither yet. Read, not executed. | DC-11; Q-DS-1 |
| N-R3-7 | Five line numbers that `REV2` gives for the descriptor differ from the pinned bytes; this file uses the lines resolved mechanically. | §0.2 |

The table of round 2 and the list VC-1 to VC-15 of the verification pass of 27/11 are kept, unchanged, in
Appendix B: other sections still cite those ids.

---

## 0. Reading guide

### 0.1 Tags

| Tag | Meaning |
|---|---|
| `[FACT]` | Read first-hand at the cited `alias:path:line`. Every `EG:`, `G0:`, `M3:`, `COV:`, `DCP:` and `BC:` citation was opened in the verification pass of 27/11; every `DS:` citation of §2.1, §3.11 and §6.2 was opened in round 3 on `origin/main`. A `[FACT]` about an external contract is a reading, not an execution (VR-4). |
| `[RUN]` | Executed in round 3, in the scratch directory `/tmp/bpmn-r3` (Node 22.22.1, zero Python). Where a run id follows (`X-7`), §0.4 gives the command, the population, the control and the result; Appendix A gives the output. The scratch scripts belong to no repository. |
| `[RUN, 27/11]` | Executed in the verification pass of 27/11 and not again in round 3, on bytes that have not changed since. Used for statements that concern no external contract (ND-2). |
| `[REVIEW]` | Stated by the round-1 design review. Kept for the review's own judgments and for its measurements on the round-1 bytes only. |
| `[JUDGMENT]` | Proposal or inference of the author. Open to correction by the owner of the part. |
| `source-gap` | A source that could not be opened or an action that could not be executed. Registered in §11. |

### 0.2 Citation aliases and evidence base

| Alias | What was read | Version / state |
|---|---|---|
| `PLAN` | `/home/antoinefa/src/h2a/tmp/h-cond/bpmn-4/PLAN.md`, whole file, 65 lines | working file, state of 27/11 |
| `REV` | `REVIEW-spec-bpmn-r1.md`, whole file | round-1 review |
| `REV2` | `REVIEW-spec-bpmn-r2.md`, whole file, 167 lines | round-2 review |
| `ADD` | `ADDENDUM-h2a-needs.md`, whole file, 15 lines | 26/11 23:20, cancellation of 23:40 included |
| `MD` | `resources/bpmn/json/bpmn.json` of bpmn-moddle `10.3.1` as installed in `/home/antoinefa/src/bpmn-canvas/node_modules/bpmn-moddle/`, 2957 lines, 60 407 bytes | `[RUN, 27/11]` Every `MD:` line and range of rounds 1 and 2 was resolved mechanically against the bytes: 281 numeric tokens in §3, plus those of §2, §4 and §7. `[RUN]` Round 3: every line or range added in round 3 was printed by the scratch reader of the descriptor, and every `MD:` range and type line of the final text was checked (X-13). A range covers the lines of a property between its braces. Six line references of `REV2` differ from the pinned bytes: `ItemAwareElement` is at 923, not 920; `loopDataInputRef` at 2400-2402, not 2398-2401; `messagePath` at 1750-1751, not 1456; `dataPath` at 1768-1769, not 1491; `ComplexBehaviorDefinition.condition` at 2664-2665, not 2434; `.event` at 2668-2669, not 2439. The findings they support hold. `10.3.1` was the `latest` dist-tag of the public registry on 27/11. |
| `XSD` | `Semantic.xsd` (1562 lines) and `BPMN20.xsd` (37 lines) in `/home/antoinefa/src/bpmn-canvas/node_modules/.cache/bpmn-xsd/` | OMG files of 2010-05-01. `[RUN]` sha256 recomputed, equal to `BC:tests/fixtures/xsd/SOURCE.md:15-19` (§2.2). |
| `LINT` | `config/recommended.js` and the rule sources `rules/label-required.js`, `rules/superfluous-label.js`, `rules/conditional-event.js` of bpmnlint `11.15.0` in `/home/antoinefa/src/bpmn-canvas/node_modules/bpmnlint/` | installed version `11.15.0`, exact pin at `BC:package.json:101` |
| `BC` | `@sentropic/bpmn-canvas`, repository `/home/antoinefa/src/bpmn-canvas`, read with `git show origin/main:<path>` | `origin/main` = `0477e92d89d7ef19c61cf216106ba2ea941225dd`, version `0.4.0` (`BC:package.json:3`). The working tree is on `workbench/functions-20261018-block-a` at `05f73788`; among the cited files it differs from `origin/main` in `src/profile/envelope.ts`, `index.ts`, `native-contracts.ts` and `validate.ts` only. |
| `EG` | engram repository `/home/antoinefa/src/graphify`, read with `git show origin/main:<path>` | `origin/main` = `1876e6dc09318a6f26b7b13eb4d1a65640f663d5` in round 3; `570eaead59742582c87a107830f3a868835c8e30` in the verification pass. `[RUN]` X-1: no line differs between the two under `src/ontology-guardian/`, `spec/` and `src/model-schemas.ts`, so every `EG:`, `G0:`, `M3:`, `COV:` and `DCP:` citation holds on both. The working tree is on `feat/process-std-ontology-studio`; it holds neither `src/ontology-guardian/` nor the G0 specification. |
| `G0` | `EG:spec/SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md`, 1491 lines | sha256 `e6362445f87d6581ac31224c2dc44e15214b3a7debc2afff2b3d25b8b37ff8f6` |
| `M3` | `EG:tests/fixtures/pinned-sources/corpus/d87220cd60e37bd069709caeb6d3a27edfab7176175cbce13ff883ccb2117789.bytes`, 6445 lines: the frozen specification of the diagram model (r4), one metamodel across the generic, ArchiMate, BPMN and UML families | Named as provenance of the engram diagram lot (`EG:src/ontology-guardian/diagram-registry.ts:35-38`). Corpus entry `spec:frozen`. |
| `COV` | `EG:tests/fixtures/pinned-sources/corpus/7b29e147873287402a271d8b95e86bc0d39cd320152bbd8c6b1f6ef4c6e87505.bytes`, 855 lines: the design-system specification of the BPMN moddle coverage (design A′) | Byte copy of `spec/SPEC_EVOL_GD_BPMN_MODDLE_COVERAGE.md` of the design-system repository at revision `f6f3ba37`. Corpus entry `ds:SPEC_BPMN_MODDLE`, kind `evidence`. Round 2 cited it as an engram `spec/` file: no such file exists in engram (VC-1). |
| `DCP` | `EG:tests/fixtures/pinned-sources/corpus/ee4299f403e84041254537bdbb0c058079200be6b668230200f241a86dc30223.bytes`, 240 lines: `packages/diagram-core/src/profile.ts` at the same design-system revision | Corpus entry `ds:profile.ts`, kind `native-source`. |
| `DS` | design-system repository `/home/antoinefa/src/sent-tech-design-system`, read with `git show` and `git archive`: the whole of `packages/diagram-core/`, of which this file cites `src/profile.ts`, `document.ts`, `attributes.ts`, `validate.ts`, `bindings.ts`, `refs.ts`, `profiles/index.ts`, `profiles/skeletons.ts`, `profiles/generic2.ts`, the package manifest and the `diagram-core-v*` tags | `origin/main` = `e53923b38d802a70dbdc0874e77964ba77925b97` in round 3; `58602017b537f040160900cd73567bee23ae4bdb` in the verification pass. The git tree of `packages/diagram-core` is the same at both, `1844d7b5e3ff4677e0ce83f7646227473b3c23a7`. `@sentropic/diagram-core` `0.7.0` is the version of the manifest on that tree; no tag carries it (SG-26). Round 3 built and executed it (Appendix A). `DS:…/x.ts` abbreviates `DS:packages/diagram-core/src/x.ts`. Nothing else of that repository was opened (SG-20). |
| `H2A` | `/home/antoinefa/src/h2a/packages/focus/src/model.ts`, lines 26–33 and 96–107; `package.json:4` | working tree, branch `docs/org-raci-wp7-hinfra`, h2a `0.91.0` |

`[FACT]` History of the evidence. The author run of round 2 had no working shell: its shell tool failed with
`EROFS: read-only file system, mkdir` on a session directory under `/home/antoinefa/.cache-tmp/`, so that run
read files by exact path only and took every statement about `origin/main` from the review. The verification
pass of 27/11 had a working shell. One trace of the same cause remains: the shell still exports `TMPDIR` to that
read-only directory, and a tool that creates temporary files fails with the same `EROFS` unless `TMPDIR` is set
to a directory under `/tmp` for the command. This was done for every run of the verification pass and of round 3.

`[FACT]` PLAN citations in this file refer to the 65-line state: contract chain rows 1 to 4 at PLAN:15–18, HOLD
at PLAN:20, pin rule at PLAN:22, gate for h2a at PLAN:24, h2a part at PLAN:28–32, open questions at PLAN:36–38,
engram part at PLAN:42–52, engram line 1 output at PLAN:55–58, owner statements at PLAN:62–65.

### 0.3 Statements about the binding sources, verified

Round 1 relayed nine statements without opening their targets; the review corrected three. All nine were read
first-hand on engram `origin/main` in the verification pass. `[FACT]` for every row.

| Id | Statement | Location | Status |
|---|---|---|---|
| R1 | I-9: "No second diagram metamodel: diagram-core types remain the single shape; the guardian references both admitted profile shapes through explicit, versioned adapters and invents no third shape." | `G0:82` | verified, exact quotation |
| R2 | DIA row: "Diagram profiles: generic@1, A-prime generated BPMN profiles in diagram-core, archimate@1 and uml@1 skeletons, future C4". MECH row: "BPMN mechanism artifacts: pinned moddle descriptors, profile-mechanism schemas, lint rules, F1 exchange shape". | `G0:95-96` | verified, exact quotations |
| R3 | R-4: "An ontology without a corpus is not admitted to the catalog; it stays a draft outside the catalog." For the BPMN mechanism family, the tenant-private family and A-prime generated-BPMN entries, admission additionally requires every receipt of G0 §5.4, "without any skeleton fallback". | `G0:209` | verified |
| R4 | Receipt arms `bpmn-parity` (`:414-426`) and `bpmn-bijection` (`:427-433`); `theme-invariance` (`:469-483`); eight arms in total (`:373-381`, `G0:783`) | `EG:src/ontology-guardian/catalog.ts` | verified |
| R5 | The registry pins **one file** of bpmn-canvas: `tests/fixtures/pinned-sources/bpmn-canvas-canonical-ts.bytes`, the bytes of `src/profile/canonical.ts` at `05f73788`, sha256 `287d8cb87beb7384fc89a8d6141681010dcba50ee895aaadc3b31345541191ba`, the JCS canonicaliser `profile-c14n/2`. It is not a pin of the bpmn-canvas package nor of a lowering runtime. | `EG:src/ontology-guardian/diagram-registry.ts:63`, `diagram-corpus.ts:779-788` | verified |
| R6 | `archi-profile.ts` declares `archi@1` only (`:88-110`). `archimate@2` is declared in `diagram-profiles.ts:202-242`. | those files | verified |
| R7 | "Native BPMN extraction is a separate workstream, strictly outside this specification" (`:32`). The view catalog lists `bpmn` as a view kind (`:1181`), "out of scope (§5.1) — omitted from `profile.yaml`, kept in catalog `entry.yaml` as `readiness: "waiting-engram"`" (`:1226`). Admitting `bpmn@1` as a diagram profile does not by itself clear that readiness. | `EG:spec/SPEC_ENGRAM_PROFILE_VIEW_MECHANISM.md` | verified |
| R8 | **No diagram profile is admitted today.** The records of `generic@2`, `archimate@2`, `uml@2` and `archi@1`, and of the contract artifact `diagram-presentation@1`, are all `lifecycle: "draft"` with `receipts: []` and `resultEvidence: { evidenceState: "unresolved" }`. The file header states: "no receipt exists, so every record is draft/superseded and every admission test expects missing-receipt until U-QUAL resolves (DS + Engram)". | `EG:src/ontology-guardian/diagram-registry.ts:2-4`, `:93`, `:103`, `:178`, `:231`, `:237`, `:302`; `archi-profile.ts:162`, `:172`, `:176`; `EG:tests/ontology-guardian-diagram-admission.test.ts:2-3` | verified |
| R9 | Owner decision G2, verbatim: « Engram governs profiles, schemas, fixtures and migrations. The Design System retains and publishes the generic @sentropic/diagram-core executor, layout and rendering. Consumers pin profiles; no second diagram metamodel. » | `G0:22` | verified |

Statements read for the first time in the verification pass. They bind this profile and were absent from
rounds 1 and 2. `[FACT]` for every row.

| Id | Statement | Location |
|---|---|---|
| R10 | The frozen diagram-model specification gives, for BPMN, the active target "bpmn@2, bpmndi@1, dc@1, di@1, bioc@1, color@1, sem@1 via A′" and the retained source "bpmn@1 skeleton"; "@1 means retained source; @2 means replacement/generated target"; "bpmn@1 stays registered/readable and is never silently migrated or removed by this specification". | `M3:64`, `M3:6423`, `M3:318` |
| R11 | "F1 moddle JSON is the pivot. XML stays at test/exchange edges." And: "The complete model is SemanticDocument / ViewDocument across generic, archimate, bpmn and uml. A family is data over that model." | `M3:318`, `M3:58` |
| R12 | "Engram governs generated profile/corpus pins, DS implements shared kernel/view execution, bpmn-canvas owns F1 and canonicalization", and the existing twin-library parity belongs to the owner of the private business profile. "No Python is run for this specification or added to implementation; existing twin receipts are supplied by their owners." | `M3:890` |
| R13 | "Generated-BPMN DIA: All bpmn-parity receipts: each implementing library × each claimed proof set × each declared phase/readiness selection, plus bpmn-bijection. […] Bijection does not replace parity." | `M3:1079` |
| R14 | The bijection receipt is "descriptor coverage 100 percent plus the moddle JSON to DiagramState round trip, with the latest bpmn-moddle as a test dependency". | `G0:816` (b), `G0:798`, `M3:1092` |
| R15 | The design A′ maps every instance of a concrete type that has an id to an **entity**, a containment slot to a composition slot where "the child entity records `owner = { parent, slot, index }`", a contained value without id to a structured value, and a reference to a typed reference attribute. It keeps "the D1 condition as a gate": "no `bpmn@2` document is persisted outside fixtures before the bijection passes on the multi-view fixture". | `COV:247-257`, `COV:82-84` |
| R16 | "The exchange pivot is the moddle object model serialised as JSON ("moddle JSON"), not XML." The same passage records an owner rule relayed by a conductor: « un seul modèle JSON moddle de bout en bout, XML seulement en sortie ». And: "No second semantic model: the authoritative exchanged model is F1 JSON; `DiagramState` is its bijective typed image (T1/T2)." | `COV:42-44`, `COV:697-699` |
| R17 | In `@sentropic/diagram-core`, `bpmn@1` is the id of the declared skeleton and one of "the four retained @1 identities"; it is registered in the default registry. The same two lines exist in every tag from `diagram-core-v0.1.0` to `diagram-core-v0.6.1`, whose manifests carry `publishConfig.access: "public"`. A registry throws when an id is registered twice. | `DS:packages/diagram-core/src/profiles/skeletons.ts:28`, `bindings.ts:55`, `:74`, `profiles/index.ts:32-36`; `DCP:112-120` |

`[FACT]` PLAN:44 still reads "Admitted diagram profiles today: generic@2, archimate@2, uml@2,
diagram-presentation@1". Against R8 that sentence is wrong. This run is read-only outside this directory, so the
plan was not edited: engram corrects it (Q-EG-4).

### 0.4 Runs of round 3

Scratch directory `/tmp/bpmn-r3` (Node 22.22.1, zero Python). Nothing was written outside that directory and
the folder of this file. No repository was modified: sources were read with `git show origin/main:…` and
`git archive origin/main`. Pinned artefacts: `@sentropic/diagram-core` `0.7.0`, built from the sources of
`origin/main` (Appendix A); bpmn-moddle `10.3.1`, bpmnlint `11.15.0`, xmllint-wasm `5.3.0` and saxen `11.2.0`
from the installed `node_modules` of bpmn-canvas; the OMG schema files of its cache; the bpmn-canvas codec and
the engram shape checker built from `origin/main` of their repositories.

"Usable" means of tier `core` or `extended` (§3.9). A "cell" is one generated document. VR-5: the last column
names the commit of §9 that turns the run into a permanent test.

| Id | Run (script) | Population | Result | Control that fails | Commit |
|---|---|---|---|---|---|
| X-1 | Pins (`misc.mjs`): sha256 of the four descriptor files, of the licence file, of the five OMG schema files and of their copies in bpmn-moddle; `resourcesDigest`. Baselines: `git rev-parse`, `git diff`. | 4 + 1 + 5 + 5 files | All equal to §2.2. `resourcesDigest` = `2c117c6928ba7c37e075d3a2684ea897f8b10fac68c3255fcb78dbecff12e308`. The five OMG files without carriage returns equal the five bpmn-moddle copies. engram `570eaead5` → `1876e6dc0`: no line differs under `src/ontology-guardian/`, `spec/`, `src/model-schemas.ts`. Design system `58602017` → `e53923b38`: the git tree of `packages/diagram-core` is the same, `1844d7b5e3ff4677e0ce83f7646227473b3c23a7`. | — | L1a |
| X-2 | Descriptor counts, classes, slot carriers, tiers (`counts.mjs`, `audit.mjs`, `tables.mjs`) | 137 types, 318 own properties | The counts of §3.1. Classes over the 120 concrete types: 108 K-1, 2 K-2, 4 K-3, 6 K-4; over the 108 usable: 100, 2, 4, 2. Tiers: 70 + 38 + 12 = 120. Of 113 reference slots, 10 have usable targets of several kinds and 6 have no usable target. No type has a K-2 or K-3 supertype. Schema-required slots are the same on every usable holder of a slot. | — | L1b |
| X-3 | Variant A on both examples (`dc.mjs`): `generateProfile(id)`, `fromTree(T, id)`, then `validateProfile(profile, "scoped-constraints@1")` and `validateDocument(doc, { registry, bindings })`, for the ids `bpmn@2` and `bpmn@1`, with a scoped row, a legacy row and no table; `toTree`. | 2 trees, 76 and 149 records | Id `bpmn@2`, scoped row: `validateProfile` `[]`; `validateDocument` `[]` on both; `toTree(fromTree(T)) = T` and `fromTree(toTree(D)) = D` on canonical bytes. Id `bpmn@1`: refused in the three configurations (§2.1, fact 8). | the three refusals under `bpmn@1`; X-5 | L1c, L2f, L2g |
| X-4 | Variant A on generated trees (`dcmatrix.mjs`): each tree of X-7 put in normal form N-3, plus one tree per (multi-kind reference slot, holder type, target kind) | 1 054 + 27 = 1 081 trees; 5 103 entity, 55 port and 4 614 relation records | `validateDocument` `[]` and both identities of B-G on all 1 081. Every declared record type is instantiated at least once: 102 of 102 concrete entity types, 2 of 2 port types, 96 of 96 relation types. The 27 kind-targeted trees are also lowered: schema-valid, no reader warning, equal with NX. | X-5 | L2g, L3a |
| X-5 | Controls and probes on diagram-core (`dcneg.mjs`): mutations of the to-be document; small probe profiles | 21 + 7 mutations, 7 probes | 21 mutations refused with the expected code (§3.11). 6 mutations accepted that the engram validator must refuse, 1 accepted that is not an error (M-A9). Probes: DC-4, DC-5. | each mutation is a control of X-3 | L2f |
| X-6 | Descriptor against schema (`diff.mjs`): for every concrete type and every non-virtual slot of its flattened list, the carrier in the schema type of that type: attribute, slot-named element, element of the child type or of its substitution group, text | 120 types, 1 203 cells | 928 cells have a carrier (374 attribute, 410 containment, 141 scalar or reference element, 3 text). 275 have none; each of the 275 is an excluded slot of §3.8 or belongs to a type of tier `out`. None is left open. | the 29 open cells of the first pass, before the carrier rule read a schema reference by name | L1b |
| X-7 | Slot coverage matrix (`matrix.mjs`): one document per (usable type, slot), per child type of a containment slot and per literal of an enumeration slot; lowered by the scratch writer of W-1 to W-7; validated against `BPMN20.xsd` with xmllint-wasm; read by bpmn-moddle; projected; compared with NX | 108 types, 271 slots, 1 054 cells: 232 attribute, 122 scalar or reference element, 61 slot-named child, 596 type-named child, 40 literals, 3 text | 1 054 of 1 054: schema-valid, no reader warning, equal with NX. All 108 usable types are reachable by containment from `bpmn:Definitions`. | the 34 failing cells of the first pass: 12 + 12 `loopCharacteristics` cells written under the slot name, 2 `choreographyRef` cells, 8 generator defects | L2c, L3a |
| X-8 | Excluded forms (`probes.mjs`): each candidate XML form of each slot excluded for a schema or reader reason, of the two types moved to tier `out` for that reason, and of the four slots of case (ii) of W-2 under the rule of round 2 and of round 3 | 17 + 2 + 8 forms | The table of §3.8: no form is both schema-valid and read back exactly. Each of the four slots is schema-invalid under the type name of its child; under its own name it is valid and read into the right slot with the right type. | the four slot-named forms pass | L1b, L3b |
| X-9 | Instances that hold every slot at once (`tables.mjs`), first alternative of each schema choice | 108 types, 734 slots set | Schema order (W-4): 108 of 108 schema-valid, no warning, equal with NX; the same trees through M-A: `validateDocument` `[]` and B-G on 108 of 108. | descriptor order instead of schema order: schema-invalid for 10 types (§3.1) | L2b |
| X-10 | engram shape checker `checkSemanticShape` of `origin/main` (`egshape.mjs`) | 2 + 1 162 documents; 2 probes for DC-4 | `null` (accepted) on all. Probes: a `collection` of `struct` as a value, and as a schema in a type definition: `null` for both, where diagram-core throws. | entities as an array, a missing `schemaVersion`, a key `parent` on an entity, a collection of collection: refused, each with its path | L2f |
| X-11 | Children and text in one element; a redundant `xsi:type`; strings; NX-4 (`probes.mjs`) | 2 expressions; 6 strings × 3 positions; 5 inputs × 2 examples | §7.5. | the five NX-4 inputs differ after NX | L2c, L3a |
| X-12 | Both examples: chain A (`examples.mjs`, `attrs.mjs`), chain B with the bpmn-canvas codec of `origin/main` (`chainb.mjs`), the 25 rules of §4.3 with bpmnlint (`misc.mjs`), the structural and normal-form rules S-1 to S-9, S-11, N-1, N-2, N-7 and the type part of C-01 (`last.mjs`) | 2 trees; the checker also on the 1 162 generated trees | §6.7 and §7.5: the bytes and digests of the verification pass, unchanged. No lint finding. No structural finding on 2 + 1 162 trees. | a task without name: `label-required` reports; ten mutations: each refused by its rule | L2a, L2b, L2c, L2e |
| X-13 | Citations, structure and neutrality of this file (`cite.mjs`, `lintmd.mjs`), run on the final text | the 24 tokens `MD:bpmn.json:<line or range>`; the 139 type lines of §3.2, §3.9 and §3.10; the 26 slot ranges added in round 3; the 30 defaults of §3.7; every table row; every id of the families X, DC, VR, ND, SG, M-A, VC, NX, W, LY and Q; this file and the two examples | No range outside 1 to 2957; every type line equals the line of the type entry in the pinned bytes; the 26 ranges and the 30 defaults, with value and lines, equal those of the reader. Every table row has the column count of its header; every id used is defined, except the two closed questions Q-DS-2 and Q-EG-1. No client term of the plan in the three files. | — | — |

The actions V-1 to V-5 of the verification pass of 27/11 and their results are in Appendix B. Round 3 ran again
every one of them that touches an external contract (V-3, V-4, V-5); V-1 and V-2 are readings.

### 0.5 What round 3 did not do

| Id | Not done | Closes when |
|---|---|---|
| ND-1 | The writer, the validator, the generator and the mapping of engram do not exist: every run used a scratch prototype (Appendix A). The runs prove the rules, not a module. | commits L1c, L2a to L2c, L2f, L2g (§9) |
| ND-2 | Of the engram-only rules of §4.3, only the type part of C-01 was coded again in round 3. The run of C-02, C-03, C-05, C-07, C-08, C-10 and C-17 on both examples is the one of 27/11, on the same bytes; C-04, C-06, C-18, C-20 and C-21 have never been coded. | commits L2d-1, L2d-2 |
| ND-3 | The rule sources of bpmnlint other than `label-required`, `superfluous-label` and `conditional-event` were not read. The 25 rules were executed. | commits L2e-1 to L2e-5 |
| ND-4 | Nothing of bpmn-canvas `./layout` was executed: it does not add DI to a document without DI today (§7.1). | Q-BC-2 |
| ND-5 | Of the design-system repository, only `packages/diagram-core` was read and built. The Focus bridge was not read. | Q-DS-4 |
| ND-6 | The published tarball of `@sentropic/diagram-core` `0.7.0` was not fetched. The runs used a bundle of the sources of `origin/main`, whose manifest carries that version; no tag `diagram-core-v0.7.0` exists in the repository. | Q-DS-3 |
| ND-7 | The fold-group check of a diagram-core view (DC-11) was read, not executed: no view document was built. | Q-DS-1 |
| ND-8 | No variant-B envelope was sealed: no published profile identity exists (SG-3). | Q-BC-6 |

---

## 1. Decisions in one page

| # | Decision | Tag |
|---|---|---|
| D1 | Profile id `bpmn`, version `1`, written `bpmn@1` as a working label, status `draft`. The id `bpmn@1` is already the id of the shipped design-system skeleton, the frozen diagram-model specification names the generated profile `bpmn@2`, and diagram-core `0.7.0` runs the generated profile under `bpmn@2` and refuses it under `bpmn@1`: the final label is an open decision (§2.1). | `[JUDGMENT]`; collision `[FACT]` R10, R17; refusal `[RUN]` X-3 |
| D2 | The metamodel is **the pinned bpmn-moddle descriptor** (`BPMN20` package, bpmn-moddle 10.3.1). `bpmn@1` is generated from it. Hand-written data is limited to small tables: tiers (§3.9), excluded slots (§3.8), types without id (§3.10), classification (§3.11), required slots derived from the OMG schema (§4.2), rule sheet (§4.3). | `[JUDGMENT]` applying R1, R2 |
| D3 | Type names are the BPMN 2.0 names as bpmn-moddle qualifies them (`bpmn:UserTask`). One profile type per descriptor type, same name. No alias, no renaming. The diagram-core binding adds one relation type per containment slot and one per reference slot whose targets are of several kinds, each named by its slot id (§3.11): no other type is added. | `[JUDGMENT]` |
| D4 | Port types are `bpmn:DataInput` and `bpmn:DataOutput` only. Relation records are the connecting objects with one source and one target: sequence flow, message flow, association, conversation link. Every other type that carries an id is an entity record, a data association included (§3.11). Control-flow and message-flow ends attach to entities; attachment geometry is DI. The diagram-core shape does not require a port at a relation end. The pinned A′ design classifies differently: every type with an id is an entity (R15); the choice between the two classifications is open (Q-DS-5). | `[JUDGMENT]`; shape `[FACT]` §3.3; `[RUN]` §3.11 |
| D5 | The **profile** is a diagram-core `Profile` in every case (I-9). The **instance format** a dossier embeds is not decided here: variant A (diagram-core semantic document) or variant B (bpmn-canvas `DocumentEnvelope` v1), **owner decision pending** (§6). In both variants the semantic content is the same tree and the lowering pivot is that tree. | `[JUDGMENT]`; open status `[FACT]` PLAN:64, ADD:8-9 |
| D6 | Customisation is presentation only: generic style config, `--st-*` variables, client values only in a DS theme passed with `--theme-css`. It adds no type, no slot, no meaning, changes no verdict. A tenant lint policy is another kind of artifact (§5). | `[FACT]` PLAN:16; `[JUDGMENT]` for the proofs |
| D7a | engram lowers a `bpmn@1` document to **semantic BPMN 2.0 XML, without DI and without extension**, and owns the round-trip check (receipt `bpmn-bijection`). XML is an output only, as R11 and R16 require. | `[FACT]` PLAN:15, agreed 26/11 |
| D7b | bpmn-canvas `./layout` adds the DI to that XML and renders, with the customisation of D6. | `[FACT]` PLAN:16, agreed 26/11 |
| D8 | engram and bpmn-canvas both pin bpmn-moddle 10.3.1. engram vendors the resource files, pinned by sha256, with no npm runtime dependency. Each side runs a digest-equality test. | `[FACT]` PLAN:15, PLAN:22; digests `[RUN]` §2.2 |
| D9 | Admission follows G0 as implemented: a `draft` catalog record, then receipts in the closed shapes of `catalog.ts`. A generated BPMN base needs the bijection receipt **and** parity receipts from two implementing libraries over the pinned parity corpus (R13); how `bpmn@1` meets or amends that gate is a decision (§8.3). | `[FACT]` §8 |
| D10 | A BPMN in a dossier is live and foldable, never a pre-rendered static picture. Fold state is presentation and never enters the canonical source (§6.1). | `[FACT]` PLAN:62, ADD:10-11 |

**Owner statement honoured (verbatim, PLAN:62, ADD:11):** « Les diagrammes sont repliables pas statiques ».
"Static render only for exports and print" is an inference of the design system, not owner words (PLAN:63,
ADD:11); this file does not rely on it.

**Answer to PLAN:36** (does the BPMN graph schema already exist: name, version, path). `[FACT]` No BPMN profile
is declared in the engram catalog on `origin/main`: a search for `bpmn@` followed by a digit returns nothing in
`EG:src/ontology-guardian/`. What exists is the skeleton `bpmn@1` in the design-system sources that engram pins
(§2.1), and the frozen specification that names the generated target `bpmn@2` (R10). `[FACT]` This draft
proposes the name `bpmn`, version `1`, at
`.graphify/scratch/design/bpmn-ontology/SPEC_ENGRAM_BPMN_PROFILE.md`, with the neutral examples
`example-neutral-as-is.json` and `example-neutral-to-be.json` in the same directory. Nothing is committed and
nothing is admitted.

---

## 2. Identity

### 2.1 Profile id and version

- `[JUDGMENT]` **id** `bpmn`; **version** `1`; catalog key `bpmn@1`; lifecycle `draft` until §8 is complete.
- `[JUDGMENT]` A new major is required when any of these changes: the descriptor pin (unless the type and slot
  sets are byte-identical), the excluded-slot table, the normal form (§4.4), the normalisation NX (§7.5), or a
  rule moving to error level. Additions to the corpus and re-issued receipts do not change the version.

**Open: the id `bpmn@1` is already taken, and the binding sources name the generated profile `bpmn@2`.**
`[FACT]`, read in the verification pass:

| # | Fact | Location |
|---|---|---|
| 1 | The design-system skeleton is declared with `BPMN_SKELETON_PROFILE_ID = "bpmn@1"`, `name: "bpmn"`, `version: 1`, `completeness: "skeleton"`, entity types `process`, `participant`, `lane`, `task`, `subProcess`, `event`, `gateway`, one port type `flowPort`, relation types `sequenceFlow`, `messageFlow`, `association`, `flowElementContainment`. engram pins those bytes (sha256 `0a01fd2569e68c2b99ca754f28dc7cbbbd9a1d491ffa9981161cae3bbf56b54e`). | `EG:tests/fixtures/pinned-sources/ds-skeletons-ts.bytes:28`, `:46-111`; `EG:src/ontology-guardian/diagram-registry.ts:60` |
| 2 | The frozen specification of the diagram model names `bpmn@2` as the generated target and `bpmn@1` as the retained skeleton, and states that `bpmn@1` "stays registered/readable and is never silently migrated or removed by this specification". | R10 |
| 3 | The design A′ plans no migration from `bpmn@1` to `bpmn@2` and the removal of `bpmn@1`, under an arbitration that rests on "private package, no consumer". | `COV:427-439` |
| 4 | That premise no longer describes the package: `bpmn@1` is a retained legacy identity of `@sentropic/diagram-core`, registered in its default registry, in every tag from `0.1.0` to `0.6.1` and on `origin/main` (`0.7.0`), with `publishConfig.access: "public"`. Whether the tarballs are on the registry was not checked (SG-21). | R17 |
| 5 | A profile id is `<name>@<major>`: "the major is part of the identity, so `bpmn@1` and `bpmn@2` coexist". A registry refuses a second profile with the same id. | `DCP:21-22`, `DCP:112-120` |
| 6 | The three other completed profiles are declared as `generic@2`, `archimate@2`, `uml@2`, all drafts today (R8); their `@1` records are `lifecycle: "superseded"` with `supersededBy` and a migration reference. No `bpmn` record exists among them. | `EG:src/ontology-guardian/diagram-registry.ts:120-159`, `:205-209` |
| 7 | G0 rule R-2: "Every published version is immutable: bytes under (id, version) never change; any change is a new version". | `G0:207` |
| 8 | `[RUN]` X-3. diagram-core `0.7.0` treats `bpmn@1` as one of "the four retained @1 identities": the only adapter a binding row may name for it is `legacy-constraints@1`, and without a table the executor verifies the registered `bpmn@1` against the digest of the shipped skeleton. With the generated profile registered under `bpmn@1`, `validateDocument` returns, on both examples: with a scoped row, "executor binding for bpmn@1 must use legacy-constraints@1, not scoped-constraints@1"; with no table, "binding for bpmn@1 does not match the registered bytes"; with a legacy row, 82 and 176 diagnostics, because that adapter reads neither supertypes nor a relation end that targets a relation. Registered under `bpmn@2` with a scoped row, the same profile and the same documents give no diagnostic. | `DS:packages/diagram-core/src/bindings.ts:52-62`, `:74`, `:262-267`; `validate.ts:1700`, `:1718`; table of §6.2 |

| Exit | Content | Effect |
|---|---|---|
| E-1 | The generated profile takes the id `bpmn@2`, as facts 2 and 6 already say. The skeleton `bpmn@1` stays registered and is recorded as superseded, like the three others. | Every `bpmn@1` in this file, in PLAN and in the h2a schema becomes `bpmn@2`. Mechanical rename. No contract change. |
| E-2 | The label `bpmn@1` is kept for the generated profile. | The skeleton must be removed from a package that ships it as a retained identity, and the statement of fact 2 must be amended. Round 2 described this exit as one recorded owner confirmation that the skeleton "was never published outside private fixtures": fact 4 contradicts that premise. Fact 8 adds a third condition: a release of diagram-core that no longer binds `bpmn@1` to the legacy adapter. Until then no variant-A document under `bpmn@1` validates, and the round trip of the bijection receipt cannot run on the executor under that id. |

`[JUDGMENT]` The exit matters under both variants: a registry that ships the skeleton resolves `bpmn@1` to
seven entity types, and cannot register a second `bpmn@1` (fact 5); and the executor on which the bijection
receipt is defined (R14) runs the generated profile under `bpmn@2` only (fact 8). Recommendation: E-1. It is
what the frozen specification already states, it follows the precedent, it removes nothing, and it is the only
exit that works with diagram-core `0.7.0` as it is. The decision belongs to the owner with the design system
(Q-OWN-2). Until then this file writes `bpmn@1` as a working label, as PLAN:15 and ADD:2 do; every executed byte
of §6.2 carries `bpmn@2`.

`[FACT]` In the catalog, the pin of a diagram profile is `{ id: "<name>", version: "<major>.0.0", contentDigest }`
and its canonical reference is `engram:<name>@<major>`: `{ id: "generic", version: "2.0.0" }` with
`"engram:generic@2"` (`EG:src/ontology-guardian/diagram-registry.ts:46`, `:116`), `{ id: "archi", version:
"1.0.0" }` with `"engram:archi@1"` (`archi-profile.ts:125`, `:163`). `[JUDGMENT]` For this profile:
`{ id: "bpmn", version: "1.0.0", contentDigest }` and `engram:bpmn@1` (or `2.0.0` and `engram:bpmn@2` under E-1).

### 2.2 Pins

**Descriptor resources (D8).** bpmn-moddle `10.3.1`, directory `resources/bpmn/json/`. `[RUN]` X-1. Bytes and sha256
recomputed in the verification pass and again in round 3 on the installed files; they equal the values of REV §C.1.

| File | Bytes | Lines | sha256 | Role in `bpmn@1` |
|---|---|---|---|---|
| `bpmn.json` | 60 407 | 2957 | `ae16ae96f24115f461ac6f57133546b88306fb37542f2d70c49f67b14d9400e7` | The metamodel: package `BPMN20`, prefix `bpmn`, URI `http://www.omg.org/spec/BPMN/20100524/MODEL` (`[FACT]` `MD:bpmn.json:2-4`) |
| `bpmndi.json` | 4 077 | 193 | `047c57936c9c9cce6d5d9da7c07e80fbdcb8dfa00ac734f60e97b680f44d03aa` | Presentation package, pinned to prove its exclusion |
| `dc.json` | 1 774 | 99 | `91e124b7af094303e60af5f493e56587705af34de926a43915f469bbbbce42e9` | same |
| `di.json` | 4 866 | 238 | `dfe43b92531ea584c90a043c66c43ec2caeafc9473b11b00609cc679ddf74057` | same |

`[RUN]` Licence file of the package: `LICENSE`, MIT, "Copyright (c) 2014 camunda Services GmbH", sha256
`3082b548bd9c98364ebbed1cbd40bfe1721c7edf2376f26f25fb06c729cc077a`. `10.3.1` is the `latest` dist-tag of the
public registry on 27/11: it is "the latest bpmn-moddle" that R14 asks for.

`[JUDGMENT]` Pin discipline, applying PLAN:15 and PLAN:22:

1. engram copies the four files byte for byte into its tree (path at engram's discretion, proposed
   `src/bpmn-profile/vendor/bpmn-moddle-10.3.1/`), with the upstream licence file and a `PINS.json` that lists
   `{ path, bytes, sha256 }` for each file.
2. engram code reads the vendored bytes only. No `import` of `bpmn-moddle` exists outside test files. The package
   may appear in `devDependencies` as the independent parser of the round-trip test (§7.5), never in
   `dependencies`.
3. **Digest-equality test, engram side:** recompute the sha256 of each vendored file and compare with the table
   above; recompute `resourcesDigest` and compare with the recorded constant.
4. **Digest-equality test, bpmn-canvas side:** recompute the sha256 of the same four files in its installed
   `node_modules/bpmn-moddle/resources/bpmn/json/` and compare with the same table and the same constant.
5. `resourcesDigest` is the sha256 of the RFC 8785 canonical JSON of the four `{ path, sha256 }` pairs sorted by
   `path`, where `path` is the path of the file inside the bpmn-moddle package, with forward slashes
   (`resources/bpmn/json/bpmn.json`). It is the single value both repositories quote, and the `contentDigest` of
   the `moddleTestPin` of the receipts (§8.2). `[RUN]` Its value for the table above is
   `2c117c6928ba7c37e075d3a2684ea897f8b10fac68c3255fcb78dbecff12e308`.
6. A change of pin is one coordinated change of the table and of the constant in both repositories. A side that
   moves alone fails its own test.

**Other pins.**

| Pin | Value | Tag |
|---|---|---|
| XML mapping of the descriptor | `tagAlias: "lowerCase"`, `typePrefix: "t"` | `[FACT]` `MD:bpmn.json:2953-2956` |
| Presentation packages (excluded from semantics) | `bpmndi`, `dc`, `di`, plus the colour packages `bioc`, `color` | `[FACT]` the six reserved prefixes at `BC:src/io/moddle-json.ts:113` |
| Lint baseline | bpmnlint `11.15.0` | `[FACT]` `BC:package.json:101`, `BC:src/profile/lint-bridge.ts:41` |
| OMG XSD, test-only, validation of lowered XML | `BPMN20.xsd` 1 941 bytes `a07c159cb0594573dd7c97b1370dd116112378f377e43c89a8bf512ac5030705`; `Semantic.xsd` 62 507 bytes `c4318842f7d2bbc262d7954c9452c501db16f0868eac0b8732ec5d7fb384d9a7`; `BPMNDI.xsd` 4 010 bytes `f0dff1cd559d1514d8ebfc8c646f58402bcaced27ec22e2aa6456c2dcc80b038`; `DC.xsd` 1 324 bytes `a2f90e5ad9bb48c6915e4e034b4e27ac838264a1d4f27bfc70dbdfc69351312d`; `DI.xsd` 3 470 bytes `8220b179c175572df74e08a51bffabe957867962035cee7b5fee0b6acb4c4498` | `[FACT]` `BC:tests/fixtures/xsd/SOURCE.md:15-19`; `[RUN]` the five cached files recomputed, equal |
| XSD validator, test-only | `xmllint-wasm`, range `^5.3.0` in the manifest, `5.3.0` installed | `[FACT]` `BC:package.json:119`, `BC:tests/fixtures/xsd/SOURCE.md:56` |
| JSON canonicaliser | RFC 8785; engram already pins the bytes of bpmn-canvas `canonical.ts`, `profile-c14n/2` (R5) | `[FACT]` |
| bpmn-canvas extension package `sem` | Not part of `bpmn@1`: the lowering carries no extension (D7a, C-20) | `[FACT]` descriptor and checksum at `BC:src/io/index.ts:32-33` |

`[FACT]` bpmn-canvas does not commit the OMG XSD files: their redistribution terms are unclear
(`BC:tests/fixtures/xsd/SOURCE.md:3-6`, `:25-41`); its tests resolve them from `BPMN_XSD_DIR`, then from the
untracked cache `node_modules/.cache/bpmn-xsd/`, then by download with sha256 verification (`:45-52`).
`[JUDGMENT]` engram applies the same rule: the XSD files are not committed; the test helper verifies the same
digests.

`[RUN]` A second source of the same schemas exists inside the pin. bpmn-moddle `10.3.1` ships
`resources/bpmn/xsd/` with the five files, with line feeds where the OMG files have carriage return and line
feed: once the carriage returns are removed, the OMG bytes have the sha256 of the bpmn-moddle copies, for all
five (`BPMN20.xsd` `4c5e3d2c8e14c9e51cd0fc9f857ab9f53d761d04ba405be0e652efe8953204a7`, `Semantic.xsd`
`aa37542753e49d53838fc91da3581cf2de28dabd0244ce71ace1baaa707fdadc`). `[JUDGMENT]` The engram test helper may
read them from the pinned test dependency instead of downloading: no network in the test run, and the schema
moves with the descriptor pin. Whether that is acceptable under the redistribution terms above is for engram to
settle (Q-EG-5); the files stay uncommitted in both cases.

### 2.3 Pin shapes

| Shape | Fields | Used where |
|---|---|---|
| G0 `Pin` | `{ id, version, contentDigest }`. `version` is exact: one to three numeric parts, optional pre-release and build parts, no range, no tag (`[FACT]` `EG:src/ontology-guardian/types.ts:14-18`, `admission.ts:111-114`, `G0:144`). `contentDigest` is 64 lower-case hexadecimal digits (`types.ts:5-11`). | Every guardian and catalog boundary, every receipt (§8) |
| bpmn-canvas `IdentityPin` | `{ id, version, sha256 }`, three-part version (`[FACT]` `BC:src/profile/envelope.ts:7`, `BC:src/profile/contracts.ts:98`) | Only inside a variant-B envelope (§6.3) |

`[JUDGMENT]` The two shapes are never mixed: a `sha256` field never appears in a catalog record and a
`contentDigest` never appears in an envelope. `bpmn:Definitions.exporterVersion` is a free string of the
document, not a pin and not a library version: the examples carry `1.0.0-draft.2` in round 2 and will carry
`1.0.0` at admission.

---

## 3. Type system

### 3.1 Generation rule (A-prime)

`[JUDGMENT]` `bpmn@1` is the image of the pinned descriptor under these rules. `T` is a type entry of
`MD:bpmn.json`, `p` one of its properties.

| Rule | Descriptor fact | Profile element |
|---|---|---|
| G-1 | type `T` | one type `bpmn:T`, abstract iff `isAbstract` is true, supertypes = `superClass` |
| G-2 | `p` with a primitive or enumeration type | scalar slot `bpmn:T.p`, default = `default` when present |
| G-3 | `p` with a class type, not `isReference` | containment slot `bpmn:T.p`, allowed child types = the class and its subtypes |
| G-4 | `p` with `isReference` | reference slot `bpmn:T.p`, target = the class and its subtypes |
| G-5 | `isMany` | upper bound `*`, capped by the limits of §4.1; else `1` |
| G-6 | `isVirtual` | slot excluded (§3.8) |
| G-7 | `isId` | identity slot; the type is id-bearing |
| G-8 | enumeration `E` | closed value set `bpmn:E` |
| G-9 | `p` with `"replaces": "<Super>#<name>"` | `p` takes the place of the inherited slot of that name: the flattened slot list of `T` holds **one** slot with that name, with the type of `p`, at the position of `p` among the own properties of `T`. The inherited slot is not duplicated. |
| G-10 | flattening | the slot list of a concrete type = the slots of its supertypes in `superClass` order, depth first, each supertype once, then its own properties in descriptor order, after G-9. This order fixes the declaration and the attribute order of the lowering (W-3). The order of child elements comes from the OMG schema (W-4). |

`[RUN]` The descriptor holds exactly two `replaces`, and no `redefines`: `bpmn:Process.laneSets`
(`MD:bpmn.json:132-135`, flag at `:134`) and `bpmn:Process.flowElements` (`:138-141`, flag at `:140`), both over
`FlowElementsContainer`. With G-9 and G-10 applied, no type has two slots with the same name; `bpmn:Process` has
21 slots, one `laneSets` and one `flowElements`.
`[JUDGMENT]` G-9 and G-10 mirror what the bpmn-moddle descriptor builder does.

`[RUN]` X-9. The descriptor order is **not** always the order of the OMG schema. One instance of each of the
108 usable types, holding every slot at once, was written twice: with its children in the order of the schema
content model (W-4), and with its children in descriptor order (G-10). In schema order all 108 are
schema-valid. In descriptor order ten are schema-invalid:

| Types | Descriptor order | Schema order | Schema validator, in descriptor order |
|---|---|---|---|
| `bpmn:Process`, `bpmn:GlobalTask`, `bpmn:GlobalManualTask`, `bpmn:GlobalUserTask`, `bpmn:GlobalScriptTask`, `bpmn:GlobalBusinessRuleTask`: the slots of `bpmn:CallableElement` | `ioSpecification` (`MD:bpmn.json:1693`) before `supportedInterfaceRef` (`:1700`) | `supportedInterfaceRef` first (`XSD:Semantic.xsd:136-137`) | "Element 'supportedInterfaceRef': This element is not expected" |
| `bpmn:LinkEventDefinition`, a type of tier `core` | `target` (`:824-826`) before `source` (`:829-832`) | `source`, then `target` (`XSD:Semantic.xsd:966-967`) | "Element 'source': This element is not expected" |
| `bpmn:OutputSet` | `inputSetRefs` (`:1106-1109`) before `optionalOutputRefs` (`:1112-1115`) and `whileExecutingOutputRefs` | `inputSetRefs` last | "Element 'optionalOutputRefs': This element is not expected. Expected is ( inputSetRefs )" |
| `bpmn:DataObjectReference`, `bpmn:DataStoreReference` | `dataState` (`:935-936`), inherited first, before `auditing`, `monitoring` and `categoryValueRef` of `bpmn:FlowElement` | the children of the flow element first | "Element 'auditing': This element is not expected" |

Two more inversions exist and have no effect. `bpmn:TimerEventDefinition` lists `timeCycle` before
`timeDuration` and the schema the reverse, but the three time slots are one `choice`
(`XSD:Semantic.xsd:1520-1524`) and at most one is present (§4.2). `bpmn:Participant` lists
`participantMultiplicity` (`:1930-1931`) before `endPointRefs` (`:1934-1937`), which is excluded (§3.8).

This is why W-4 takes the child order from the schema. Round 2 had executed the first two rows; all four are
executed now. Commit L2b keeps the run, with the descriptor order as its failing control.

`[RUN]` X-2. Mechanical counts on the pinned bytes: 137 types, of which 17 abstract and 120 concrete; 114 of the
concrete types carry an id; 9 enumerations; 318 own properties, of which 167 `isAttr`, 102 `isMany`, 113
`isReference` (43 of them `isMany`); 30 defaults; 10 virtual properties; 2 `isBody` properties
(`bpmn:Documentation.text`, `bpmn:Expression.body`); 13 types with several supertypes; one `isId` property.
The same counts are in `COV:123-140`, obtained there from the bpmn-moddle registry. `[FACT]` The `isId` property
is `bpmn:BaseElement.id` (`MD:bpmn.json:429-432`); the nine enumerations are at `MD:bpmn.json:2822-2952`.

`[RUN]` Scalar types of the slots: 71 `String`, 23 `Boolean`, 6 `Integer` (`bpmn:Activity.startQuantity`,
`.completionQuantity`, `bpmn:ParticipantMultiplicity.minimum`, `.maximum`, `bpmn:DataStore.capacity`,
`bpmn:StandardLoopCharacteristics.loopMaximum`), **no `Real`**. Four slots have the generic type `Element`:
`bpmn:Relationship.source` and `.target` (references to any element, tier `extended`) and two slots of
`bpmn:ExtensionElements` (tier `out`). One slot has a type outside the package: `bpmn:Definitions.diagrams`.

Slot ids are written `<declaring type>.<property>`.

### 3.2 Entity types of tier `core`

`[FACT]` Every row: type entry at `MD:bpmn.json:<line>`, supertypes as listed there. `[RUN, 27/11]` Every line of
this table and of the tables of §3.3 to §3.7 was resolved mechanically against the pinned bytes; `[RUN]` the type
lines of this table were checked again on the final text (X-13).
`[JUDGMENT]` The grouping, the "concept" wording and the selection of rows (§3.9).

| BPMN 2.0 concept | Type (= `$type`) | Line | Direct supertypes |
|---|---|---|---|
| Document root | `bpmn:Definitions` | 2757 | BaseElement |
| Collaboration | `bpmn:Collaboration` | 1988 | RootElement |
| Participant (pool) | `bpmn:Participant` | 1912 | InteractionNode, BaseElement |
| Process | `bpmn:Process` | 102 | FlowElementsContainer, CallableElement |
| Lane set | `bpmn:LaneSet` | 178 | BaseElement |
| Lane | `bpmn:Lane` | 196 | BaseElement |
| Task (untyped) | `bpmn:Task` | 2490 | Activity, InteractionNode |
| User task | `bpmn:UserTask` | 244 | Task |
| Manual task | `bpmn:ManualTask` | 238 | Task |
| Service task | `bpmn:ServiceTask` | 2328 | Task |
| Send task | `bpmn:SendTask` | 2497 | Task |
| Receive task | `bpmn:ReceiveTask` | 2522 | Task |
| Script task | `bpmn:ScriptTask` | 2553 | Task |
| Business rule task | `bpmn:BusinessRuleTask` | 2570 | Task |
| Sub-process | `bpmn:SubProcess` | 2347 | Activity, FlowElementsContainer, InteractionNode |
| Ad-hoc sub-process | `bpmn:AdHocSubProcess` | 2583 | SubProcess |
| Transaction | `bpmn:Transaction` | 2609 | SubProcess |
| Call activity | `bpmn:CallActivity` | 2476 | Activity, InteractionNode |
| Start event | `bpmn:StartEvent` | 585 | CatchEvent |
| End event | `bpmn:EndEvent` | 579 | ThrowEvent |
| Intermediate catch event | `bpmn:IntermediateCatchEvent` | 567 | CatchEvent |
| Intermediate throw event | `bpmn:IntermediateThrowEvent` | 573 | ThrowEvent |
| Boundary event | `bpmn:BoundaryEvent` | 673 | CatchEvent |
| Event definition: message | `bpmn:MessageEventDefinition` | 837 | EventDefinition |
| Event definition: timer | `bpmn:TimerEventDefinition` | 784 | EventDefinition |
| Event definition: error | `bpmn:ErrorEventDefinition` | 706 | EventDefinition |
| Event definition: escalation | `bpmn:EscalationEventDefinition` | 726 | EventDefinition |
| Event definition: cancel | `bpmn:CancelEventDefinition` | 700 | EventDefinition |
| Event definition: compensation | `bpmn:CompensateEventDefinition` | 764 | EventDefinition |
| Event definition: conditional | `bpmn:ConditionalEventDefinition` | 856 | EventDefinition |
| Event definition: link | `bpmn:LinkEventDefinition` | 813 | EventDefinition |
| Event definition: signal | `bpmn:SignalEventDefinition` | 871 | EventDefinition |
| Event definition: terminate | `bpmn:TerminateEventDefinition` | 720 | EventDefinition |
| Exclusive gateway | `bpmn:ExclusiveGateway` | 354 | Gateway |
| Parallel gateway | `bpmn:ParallelGateway` | 382 | Gateway |
| Inclusive gateway | `bpmn:InclusiveGateway` | 368 | Gateway |
| Event-based gateway | `bpmn:EventBasedGateway` | 313 | Gateway |
| Complex gateway | `bpmn:ComplexGateway` | 333 | Gateway |
| Data object | `bpmn:DataObject` | 1179 | FlowElement, ItemAwareElement |
| Data object reference | `bpmn:DataObjectReference` | 1279 | ItemAwareElement, FlowElement |
| Data store | `bpmn:DataStore` | 1239 | RootElement, ItemAwareElement |
| Data store reference | `bpmn:DataStoreReference` | 1264 | ItemAwareElement, FlowElement |
| IO specification | `bpmn:InputOutputSpecification` | 1151 | BaseElement |
| Input set / output set | `bpmn:InputSet`, `bpmn:OutputSet` | 1052, 1089 | BaseElement |
| Text annotation | `bpmn:TextAnnotation` | 2156 | Artifact |
| Group | `bpmn:Group` | 2174 | Artifact |
| Category / value | `bpmn:Category`, `bpmn:CategoryValue` | 2213, 2238 | RootElement / BaseElement |
| Shared definitions | `bpmn:Message`, `bpmn:Signal`, `bpmn:Error`, `bpmn:Escalation`, `bpmn:ItemDefinition` | 1553, 885, 1477, 740, 1572 | RootElement |
| Expressions | `bpmn:Expression`, `bpmn:FormalExpression` | 1520, 1534 | BaseElement / Expression |
| Documentation | `bpmn:Documentation` | 533 | BaseElement |
| Loop markers | `bpmn:StandardLoopCharacteristics`, `bpmn:MultiInstanceLoopCharacteristics` | 2450, 2375 | LoopCharacteristics |
| Data state | `bpmn:DataState` | 910 | BaseElement |
| Participant multiplicity | `bpmn:ParticipantMultiplicity` | 1968 | BaseElement |
| Assignment of a data association | `bpmn:Assignment` | 1217 | BaseElement |
| Property | `bpmn:Property` | 1126 | ItemAwareElement |

`[RUN]` X-2. The table names 63 concrete types. The last four rows were added in round 3 (R2-M2): §3.6, §4.2 and
C-17 already used these types as `core` types. Every type of this table is an entity in the diagram-core binding
(class K-1, §3.11).

`[FACT]` Abstract types, never instantiated (`isAbstract: true`): `Gateway` (298), `RootElement` (388),
`BaseElement` (425), `Event` (552), `ThrowEvent` (599), `CatchEvent` (633), `EventDefinition` (693),
`ConversationNode` (1377), `FlowElement` (1602), `FlowElementsContainer` (1662), `CallableElement` (1681),
`FlowNode` (1716), `InteractionNode` (1892), `ChoreographyActivity` (2056), `Artifact` (2231), `Activity` (2258),
`LoopCharacteristics` (2368).

`[FACT]` Two types are concrete in the descriptor and are never instances: `bpmn:ItemAwareElement` (923) and
`bpmn:DataAssociation` (941). They are of tier `out` (§3.9).

Notes that matter for modelling:

- `[FACT]` A pool is a `bpmn:Participant`; a black-box pool has no `processRef` (the slot is optional,
  `MD:bpmn.json:1940-1943`).
- `[FACT]` `bpmn:CallActivity.calledElement` is a `String`, not an id reference (`MD:bpmn.json:2483-2485`).
- `[FACT]` Message flows can only end on an `InteractionNode` (`MD:bpmn.json:1852-1861`): participants, tasks,
  sub-processes, call activities and events inherit it (`:1913-1915`, `:2491-2493`, `:2348-2351`, `:2477-2479`,
  `:554-556`); gateways do not (`:300-302`).
- `[FACT]` Expanded versus collapsed sub-process, pool orientation, marker visibility of an exclusive gateway
  and message visibility are attributes of `bpmndi:BPMNShape` / `bpmndi:BPMNEdge`
  (`MD:bpmndi.json:50`, `:55`, `:60`, `:69`, `:118`). They are presentation, not part of `bpmn@1`. This is why
  fold state never enters the canonical source (D10).

### 3.3 Port types

`[JUDGMENT]` BPMN 2.0 has no port metaclass for control flow. The only BPMN types that behave as ports (typed
attachment points owned by a node, to which a relation end binds) are the data inputs and outputs.

| Port type | Line | Owned through | Bound by |
|---|---|---|---|
| `bpmn:DataInput` | `MD:bpmn.json:972` | `bpmn:InputOutputSpecification.dataInputs` (1157-1159), `bpmn:ThrowEvent.dataInputs` (606-608), `bpmn:MultiInstanceLoopCharacteristics.inputDataItem` (2410-2414) | `bpmn:DataInputAssociation.targetRef` |
| `bpmn:DataOutput` | `MD:bpmn.json:1012` | `bpmn:InputOutputSpecification.dataOutputs` (1162-1164), `bpmn:CatchEvent.dataOutputs` (646-648), `bpmn:MultiInstanceLoopCharacteristics.outputDataItem` (2417-2421) | `bpmn:DataOutputAssociation.sourceRef` |

`[FACT]` The specification object is owned by `bpmn:Activity.ioSpecification` (`MD:bpmn.json:2277-2281`) or
`bpmn:CallableElement.ioSpecification` (`:1693-1697`).

`[JUDGMENT]` Consequences:

- Sequence flows, message flows and associations connect entity to entity. Docking points and waypoints are DI.
- A boundary event is an entity with the reference `bpmn:BoundaryEvent.attachedToRef`, not a port of its host.
- `[FACT]` The diagram-core shape does not require a port at a relation end: a role lists the kinds it accepts
  in `targets`, and `["entity"]` is the common case (`DCP:42-51`; helper `pair` with the default
  `targets = ["entity"]` at `EG:src/ontology-guardian/diagram-profiles.ts:45-47`; `archi@1` at
  `archi-profile.ts:74-76`). `archimate@2` and `archi@1` declare `portTypes: []`
  (`diagram-profiles.ts:220`, `archi-profile.ts:94`). No default port is synthesised, in a document or in a
  projection.
- `[FACT]` A port record carries `owner`, `name` and `direction` (`in`, `out` or `inout`) besides its
  attributes (`EG:src/ontology-guardian/diagram-native-types.ts:29`). `[JUDGMENT]` `bpmn:DataInput` declares
  `directions: ["in"]`, `bpmn:DataOutput` `["out"]`; the owner is the record of the object of the "Owned
  through" column.

`[FACT]` The mapping table of the pinned design A′ has no port and no relation for the semantic package: it maps
every instance of a type with an id to an entity and every reference to a typed reference attribute (R15). Under
that mapping `bpmn:DataInput`, `bpmn:SequenceFlow` and `bpmn:MessageFlow` are entities. This file keeps ports
and relations because the brief asks for them and because the shape has them natively; which classification the
design-system executor and bridge need is Q-DS-5. Nothing outside §3.11, §6.2 and commits L1c, L2f, L2g
depends on the answer.

### 3.4 Relation types — reified (BPMN connecting objects)

`[FACT]` Lines in `MD:bpmn.json`. These relations are elements: they carry an id, a name and attributes.

| Relation type | Line | Source slot | Target slot | Own slots | Contained in |
|---|---|---|---|---|---|
| `bpmn:SequenceFlow` | 1630 | `sourceRef` → FlowNode (1648-1651) | `targetRef` → FlowNode (1654-1657) | `conditionExpression` (1641-1645), `isImmediate` (1636-1638), `name` (1609-1611) | `flowElements` of a process or sub-process (1674-1676) |
| `bpmn:MessageFlow` | 1841 | `sourceRef` → InteractionNode (1852-1855) | `targetRef` → InteractionNode (1858-1861) | `messageRef` → Message (1864-1867), `name` (1847-1849) | `bpmn:Collaboration.messageFlows` (2009-2011) |
| `bpmn:Association` | 2188 | `sourceRef` → BaseElement (2199-2202) | `targetRef` → BaseElement (2205-2208) | `associationDirection` (2194-2196) | `artifacts` of a process (144-146), sub-process (2361-2363) or collaboration (2014-2016) |
| `bpmn:DataInputAssociation` | 1139 | `sourceRef`* → ItemAwareElement (947-950) | `targetRef` → ItemAwareElement (953-955) | `transformation` (958-962), `assignment`* (965-967) | `bpmn:Activity.dataInputAssociations` (2295-2297), `bpmn:ThrowEvent.dataInputAssociations` (611-613) |
| `bpmn:DataOutputAssociation` | 1145 | same, inherited from `bpmn:DataAssociation` (941) | same | same | `bpmn:Activity.dataOutputAssociations` (2300-2302), `bpmn:CatchEvent.dataOutputAssociations` (651-653) |

`[JUDGMENT]` This table is the BPMN view: the five connecting objects of tier `core`. In the diagram-core binding
(§3.11) the first three, and `bpmn:ConversationLink` (1294) in tier `extended`, are relation records: each has
one source and one target. A data association is an entity record: its `sourceRef` is many-valued and ordered,
and its two ends are carried by reference relation records with an explicit position (R2-M3). `[FACT]` Concrete
`bpmn:DataAssociation` (941) declares these slots; only its two subtypes can be instances (§3.9).

### 3.5 Relation types — reference slots

`[FACT]` Lines in `MD:bpmn.json`. `[JUDGMENT]` Each reference slot is a relation named by its slot id; the
instance has no identity of its own. In the diagram-core binding a reference slot is an attribute when its usable
targets are of one kind, and a relation type of that name when they are of several kinds (§3.11).

| Relation (slot id) | Line | Target | Upper bound |
|---|---|---|---|
| `bpmn:Participant.processRef` | 1940-1943 | Process | 1 |
| `bpmn:Lane.flowNodeRef` | 217-220 | FlowNode | * |
| `bpmn:BoundaryEvent.attachedToRef` | 685-688 | Activity | 1 |
| `bpmn:ExclusiveGateway.default`, `bpmn:InclusiveGateway.default`, `bpmn:ComplexGateway.default`, `bpmn:Activity.default` | 360-363, 374-377, 346-349, 2271-2274 | SequenceFlow | 1 |
| `bpmn:DataObjectReference.dataObjectRef` | 1286-1289 | DataObject | 1 |
| `bpmn:DataStoreReference.dataStoreRef` | 1271-1274 | DataStore | 1 |
| `bpmn:MessageEventDefinition.messageRef` | 843-846 | Message | 1 |
| `bpmn:SignalEventDefinition.signalRef` | 877-880 | Signal | 1 |
| `bpmn:ErrorEventDefinition.errorRef` | 712-715 | Error | 1 |
| `bpmn:EscalationEventDefinition.escalationRef` | 732-735 | Escalation | 1 |
| `bpmn:CompensateEventDefinition.activityRef` | 776-779 | Activity | 1 |
| `bpmn:LinkEventDefinition.target` / `.source` | 824-826 / 829-832 | LinkEventDefinition | 1 / * |
| `bpmn:SendTask.messageRef`, `bpmn:ReceiveTask.messageRef` | 2514-2517, 2545-2548 | Message | 1 |
| `bpmn:InputSet.dataInputRefs`, `bpmn:OutputSet.dataOutputRefs` | 1063-1066, 1095-1098 | DataInput / DataOutput | * |
| `bpmn:ItemAwareElement.itemSubjectRef`, `bpmn:Message.itemRef` | 929-932, 1564-1567 | ItemDefinition | 1 |
| `bpmn:Group.categoryValueRef` | 2180-2183 | CategoryValue | 1 |
| `bpmn:Lane.partitionElementRef` | 207-210 | BaseElement | 1 |
| `bpmn:MultiInstanceLoopCharacteristics.loopDataInputRef` / `.loopDataOutputRef` | 2400-2402 / 2405-2407 | ItemAwareElement | 1 |
| `bpmn:FlowNode.incoming`, `bpmn:FlowNode.outgoing` | 1723-1726, 1729-1732 | SequenceFlow | * (materialised inverse, rule N-3) |

### 3.6 Containment slots

`[FACT]` Lines in `MD:bpmn.json`. Containment defines the tree of the document and the scope of an element.
The table lists the slots that shape a `core` document. It is not the complete list: `[RUN]` X-2, 85 containment
slots are held by a usable type, and each is a relation type of the generated profile (§3.11).

| Slot id | Line | Children |
|---|---|---|
| `bpmn:Definitions.rootElements` | 2795-2797 | RootElement* |
| `bpmn:Collaboration.participants` / `.messageFlows` / `.artifacts` | 2004-2006 / 2009-2011 / 2014-2016 | Participant* / MessageFlow* / Artifact* |
| `bpmn:Process.laneSets` / `.flowElements` / `.artifacts` | 132-135 / 138-141 / 144-146 | LaneSet* / FlowElement* / Artifact* |
| `bpmn:FlowElementsContainer.laneSets` / `.flowElements` | 1669-1671 / 1674-1676 | inherited by SubProcess; replaced on Process (G-9) |
| `bpmn:SubProcess.artifacts` | 2361-2363 | Artifact* |
| `bpmn:LaneSet.lanes`, `bpmn:Lane.childLaneSet` | 184-186, 223-227 | Lane*, LaneSet |
| `bpmn:ThrowEvent.eventDefinitions`, `bpmn:CatchEvent.eventDefinitions` | 620-622, 660-662 | EventDefinition* |
| `bpmn:Activity.ioSpecification` / `.dataInputAssociations` / `.dataOutputAssociations` / `.loopCharacteristics` / `.properties` | 2277-2281 / 2295-2297 / 2300-2302 / 2322-2323 / 2290-2292 | see §3.3, §3.4 |
| `bpmn:InputOutputSpecification.dataInputs` / `.dataOutputs` / `.inputSets` / `.outputSets` | 1157-1159 / 1162-1164 / 1167-1169 / 1172-1174 | DataInput* / DataOutput* / InputSet* / OutputSet* |
| `bpmn:SequenceFlow.conditionExpression` | 1641-1645 | Expression |
| `bpmn:TimerEventDefinition.timeDate` / `.timeCycle` / `.timeDuration` | 790-808 | Expression |
| `bpmn:ConditionalEventDefinition.condition` | 862-866 | Expression |
| `bpmn:ItemAwareElement.dataState` | 935-936 | DataState |
| `bpmn:Participant.participantMultiplicity` | 1930-1931 | ParticipantMultiplicity |
| `bpmn:BaseElement.documentation` | 435-437 | Documentation* |
| `bpmn:DataAssociation.transformation` / `.assignment` | 958-962 / 965-967 | FormalExpression / Assignment* |
| `bpmn:Assignment.from` / `.to` | 1223-1227 / 1230-1234 | Expression |
| `bpmn:Process.properties`, `bpmn:Event.properties` | 127-129, 560-562 | Property* |

### 3.7 Scalar slots with a default, and enumerations

`[FACT]` Defaults at `MD:bpmn.json:<line>`. They matter because the canonical form carries them explicitly
(rule N-1).

| Slot id | Default | Line |
|---|---|---|
| `bpmn:Definitions.expressionLanguage` | `http://www.w3.org/1999/XPath` | 2773-2776 |
| `bpmn:Definitions.typeLanguage` | `http://www.w3.org/2001/XMLSchema` | 2779-2782 |
| `bpmn:Activity.isForCompensation` / `.startQuantity` / `.completionQuantity` | `false` / `1` / `1` | 2265-2268 / 2305-2308 / 2316-2319 |
| `bpmn:SubProcess.triggeredByEvent` | `false` | 2355-2358 |
| `bpmn:AdHocSubProcess.cancelRemainingInstances` | `true` | 2601-2604 |
| `bpmn:ReceiveTask.instantiate` | `false` | 2533-2536 |
| `bpmn:Gateway.gatewayDirection` | `Unspecified` | 305-308 |
| `bpmn:EventBasedGateway.instantiate` / `.eventGatewayType` | `false` / `Exclusive` | 319-322 / 325-328 |
| `bpmn:StartEvent.isInterrupting` | `true` | 591-594 |
| `bpmn:CatchEvent.parallelMultiple` | `false` | 640-643 |
| `bpmn:BoundaryEvent.cancelActivity` | `true` | 679-682 |
| `bpmn:CompensateEventDefinition.waitForCompletion` | `true` | 770-773 |
| `bpmn:DataObject.isCollection`, `bpmn:DataInput.isCollection`, `bpmn:DataOutput.isCollection`, `bpmn:ItemDefinition.isCollection` | `false` | 1186-1189, 983-986, 1023-1026, 1588-1591 |
| `bpmn:DataStore.isUnlimited` | `true` | 1256-1259 |
| `bpmn:TextAnnotation.textFormat`, `bpmn:Documentation.textFormat` | `text/plain` | 2166-2169, 544-547 |
| `bpmn:MultiInstanceLoopCharacteristics.isSequential` / `.behavior` | `false` / `All` | 2381-2384 / 2387-2390 |
| `bpmn:StandardLoopCharacteristics.testBefore` | `false` | 2456-2459 |
| `bpmn:ParticipantMultiplicity.minimum` / `.maximum` | `0` / `1` | 1971-1974 / 1977-1980 |

`[FACT]` Three more defaults sit on types outside tier `core`: `bpmn:Extension.mustUnderstand` = `false`
(455-458), `bpmn:ExtensionAttributeDefinition.isReference` = `false` (497-500),
`bpmn:ChoreographyActivity.loopType` = `None` (2080-2083). `[RUN]` X-2, X-13. 27 defaults in the table plus these three
is the complete list of 30; each is checked against the descriptor, with its value and its lines.

`[FACT]` Enumerations (closed value sets): `ProcessType` (2824), `GatewayDirection` (2838),
`EventBasedGatewayType` (2855), `RelationshipDirection` (2866), `ItemKind` (2883), `ChoreographyLoopType`
(2894), `AssociationDirection` (2911), `MultiInstanceBehavior` (2925), `AdHocOrdering` (2942).

### 3.8 Excluded slots

A slot of this table is not a slot of `bpmn@1`. A document that carries one is refused (S-3). An exclusion is
global, or holds on one concrete type only when the slot is inherited and the schema type of that one type has
no place for it.

**Excluded by decision.**

| Slot | Reason | Tag |
|---|---|---|
| `bpmn:Definitions.diagrams` (`MD:bpmn.json:2800-2802`) | Presentation: its value type is `bpmndi:BPMNDiagram`. DI is added by bpmn-canvas after the lowering (D7b). It is the only slot of the package whose value type lies outside the package. | `[FACT]`; uniqueness `[RUN]` X-2 |
| Virtual slots: `bpmn:FlowNode.lanes` (1735-1739), `bpmn:DataInput.inputSetRef` / `.inputSetWithOptional` / `.inputSetWithWhileExecuting` (989-1007), `bpmn:DataOutput.outputSetRef` / `.outputSetWithOptional` / `.outputSetWithWhileExecuting` (1029-1047), `bpmn:InteractionNode.incomingConversationLinks` / `.outgoingConversationLinks` (1896-1907), `bpmn:CategoryValue.categorizedFlowElements` (2244-2248) | Runtime inverses (G-6). Ten slots. | `[FACT]` lines; count `[RUN]` X-2 |
| Extension mechanism: `bpmn:BaseElement.extensionElements` (446-447), `bpmn:BaseElement.extensionDefinitions` (440-443), `bpmn:Definitions.extensions` (2790-2792) | The lowering carries no extension (D7a). | `[FACT]` lines; `[JUDGMENT]` rule (C-20) |

**Excluded because no XML form is both schema-valid and read back exactly.** `[RUN]` X-8: every form below was
written, validated against the OMG schema with xmllint-wasm `5.3.0` and read by bpmn-moddle `10.3.1`. `bpmn@1`
requires both L-5 (schema-valid output) and B-I (exact parse-back).

| Slot | Form | Schema | Reference reader |
|---|---|---|---|
| `bpmn:Activity.boundaryEventRefs` (2284-2287), derived inverse of `bpmn:BoundaryEvent.attachedToRef` | child `<boundaryEventRefs>` | invalid: "This element is not expected" (`tActivity`, `XSD:Semantic.xsd:8-25`) | read |
| `bpmn:ItemDefinition.import` (1594-1597), a reference to a type without id | attribute `import` | invalid: "The attribute 'import' is not allowed" (`XSD:Semantic.xsd:917-925`) | warning "unresolved reference" |
| `bpmn:Transaction.protocol` (2615-2617) | attribute `protocol` | invalid: `tTransaction` declares `method` only (`XSD:Semantic.xsd:1530-1536`) | read |
| `bpmn:Participant.endPointRefs` (1934-1937) | descriptor name `<endPointRefs>` | invalid | read |
| | schema name `<endPointRef>` (`XSD:Semantic.xsd:1112`) | valid | warning "unparsable content"; value dropped |
| `bpmn:ConversationNode.messageFlowRefs` (1396-1399) | descriptor name `<messageFlowRefs>` | invalid | read |
| | schema name `<messageFlowRef>` (`XSD:Semantic.xsd:368`) | valid | warning "unparsable content"; value dropped |
| `bpmn:ParticipantAssociation.innerParticipantRef` (1954-1957), `.outerParticipantRef` (1960-1963) | attributes, as the descriptor says | invalid | read |
| | child elements, as the schema says (`XSD:Semantic.xsd:1126-1127`) | valid | two warnings; both values dropped |
| `bpmn:GlobalScriptTask.script` (2638-2640) | attribute, as the descriptor says | invalid | read |
| | child `<script>`, as the schema says (`XSD:Semantic.xsd:776`) | valid | warning "unparsable content"; value dropped |
| `bpmn:Lane.partitionElement` (`MD:bpmn.json:213-214`; `XSD:Semantic.xsd:939`, a local element of the abstract type `tBaseElement`) | `<partitionElement id="…" />` | invalid: "The type definition is abstract" | read as `bpmn:BaseElement` |
| | type-named child, `<process id="…" />` in the lane | invalid: "This element is not expected" | read into the slot |
| | `<partitionElement xsi:type="bpmn:tProcess" id="…" />` | valid | no warning, but read as `bpmn:BaseElement`: the subtype is lost. The slot is not flagged `xsi:type` in the descriptor, so the reader ignores the attribute. |
| `bpmn:BaseElement.documentation` (435-437) **on `bpmn:Definitions`** | `<documentation>` child of `<definitions>` | invalid: `tDefinitions` does not extend `tBaseElement` and has no such child (`XSD:BPMN20.xsd:12-28`) | read |
| `bpmn:BaseElement.documentation` **on `bpmn:Documentation`** | one `<documentation>` nested in a `<documentation>` | valid, through the wildcard of `tDocumentation` (`XSD:Semantic.xsd:559`, at most one) | read |
| | two nested | invalid: "This element is not expected" | read |

The last row is excluded because the slot is many-valued and the schema admits one item at most, by a wildcard
that is not a declared position: W-4 has no place for it.

**Slots that can hold no value.** `[RUN]` X-7. The only type each admits is of tier `out` (§3.9), so no value
is ever valid. They are excluded so that no profile element is declared for them.

| Slot | Admits only |
|---|---|
| `bpmn:Collaboration.participantAssociations` (`MD:bpmn.json:2028-2030`), `bpmn:CallConversation.participantAssociations` (1351-1353) | `bpmn:ParticipantAssociation`, which cannot be lowered (row above) |
| `bpmn:Collaboration.choreographyRef` (2043-2046) | a reference to a `bpmn:Choreography` |

`[RUN]` **Completeness, by exhaustive runs** (VR-2), in place of the statement of round 2:

1. X-6: over the 120 concrete types, the flattened slot lists hold 1 203 non-virtual cells (type, slot). 928
   have a carrier in the schema type of their type. Each of the other 275 is an excluded slot of this section
   or a slot of a type of tier `out`. No cell is left without a decision.
2. X-7: a carrier in the schema is not enough, since the reader must also read the form back. Every one of the
   1 054 cells of the usable types was lowered, validated and read back: all pass.
3. X-9: one instance per usable type that holds every slot at once: all 108 pass.

Commit L1b regenerates the diff of point 1 and fails on any difference; commits L2c and L3a hold points 2 and 3.

`[JUDGMENT]` Consequences. The schema requires both references of a `bpmn:ParticipantAssociation` (§4.2), so
that type cannot be lowered at all and is of tier `out`. Several excluded slots are slots of `core` types:
`bpmn:Activity.boundaryEventRefs`, `bpmn:ItemDefinition.import`, `bpmn:Transaction.protocol`,
`bpmn:Participant.endPointRefs`, `bpmn:Lane.partitionElement`, the two slots of `bpmn:Collaboration`, and
`documentation` on the definitions and on a documentation. A `bpmn@1` document cannot carry them; a source that
holds one is not representable without loss. Whether that is acceptable is Q-OWN-1.

### 3.9 Coverage tiers

`[JUDGMENT]` All descriptor types are declared, because the metamodel is the descriptor (D2) and the type
bijection B-T (§7.4) is total. A tier states what a document may use and what the chain guarantees. **A tier is
a property of a type.** A slot has no tier: a non-excluded slot of a type may be used wherever the type may, and
the tier of a value is the tier of its own type.

`[RUN]` X-2: the three lists below partition the 120 concrete types: 70 + 38 + 12. No type is in two lists and
none is missing.

| Tier | Types | Guarantee |
|---|---|---|
| `core`, 70 types | The 63 types named in the rows of §3.2 (the four added in round 3 included), the two port types of §3.3, the five connecting objects of §3.4 | Validated, lowered and round-trip checked by engram; laid out and rendered by bpmn-canvas. Each type has at least one corpus case at admission: positive, unless a rule of §4.3 refuses the type (today `bpmn:ComplexGateway`, rule `no-complex-gateway`), in which case negative. |
| `extended`, 38 types | `Interface` (8), `Operation` (31), `EndPoint` (65), `Auditing` (71), `GlobalTask` (77), `Monitoring` (90), `Performer` (96), `GlobalManualTask` (232), `Rendering` (262), `HumanPerformer` (268), `PotentialOwner` (274), `GlobalUserTask` (280), `Relationship` (395), `ImplicitThrowEvent` (904), `InputOutputBinding` (1194), `ConversationLink` (1294), `ConversationAssociation` (1319), `CallConversation` (1339), `Conversation` (1358), `SubConversation` (1364), `GlobalConversation` (1409), `PartnerEntity` (1415), `PartnerRole` (1434), `CorrelationProperty` (1453), `CorrelationKey` (1501), `CorrelationPropertyRetrievalExpression` (1744), `CorrelationPropertyBinding` (1762), `Resource` (1780), `ResourceParameter` (1798), `CorrelationSubscription` (1822), `MessageFlowAssociation` (1872), `GlobalScriptTask` (2627), `GlobalBusinessRuleTask` (2645), `ComplexBehaviorDefinition` (2658), `ResourceRole` (2674), `ResourceParameterBinding` (2701), `ResourceAssignmentExpression` (2722), `Import` (2737). Line of the type entry in `MD:bpmn.json` in brackets. | Validated, lowered and round-trip checked by engram: each is in the runs X-4, X-7 and X-9. Rendering is not guaranteed. Rule C-21 reports each instance at level `warn`. |
| `out`, 12 types | Choreography: `Choreography` (2135), `ChoreographyTask` (2121), `SubChoreography` (2107), `CallChoreography` (2088), `GlobalChoreographyTask` (2142). Extension mechanism: `Extension` (452), `ExtensionDefinition` (469), `ExtensionAttributeDefinition` (484), `ExtensionElements` (511). Not lowerable: `ParticipantAssociation` (1948, §3.8). No instance possible: `ItemAwareElement` (923), `DataAssociation` (941). | Declared for the type bijection only. An instance in a `bpmn@1` document is an error (S-2). |

`[RUN]` X-6, X-8. The last two types are concrete in the descriptor and are never instances:

- `bpmn:ItemAwareElement` has no `isAbstract` flag (`MD:bpmn.json:923-937`), and the schema has neither a type
  `tItemAwareElement` nor an element for it. `<itemAwareElement>` is schema-invalid wherever it is written, and
  the reader reports "unparsable content". It only types references and gives its slots to its seven concrete
  subtypes.
- `bpmn:DataAssociation` (`MD:bpmn.json:941`) has a schema type and an element (`XSD:Semantic.xsd:437-438`),
  but no content model of the schema refers to that element, and no non-excluded containment slot of the
  descriptor has that type: the slots hold `bpmn:DataInputAssociation` or `bpmn:DataOutputAssociation`.
  `<dataAssociation>` in a task is schema-invalid and unparsable.

`[RUN]` X-7: every one of the 108 usable types is reachable from `bpmn:Definitions` through non-excluded
containment slots. So the tier `out` list is complete for the reason "no instance possible".

### 3.10 Types without id

`[RUN]` X-2. Seven descriptor types carry no `isId` property in their flattened slot list: six concrete
(`Extension`, `ExtensionDefinition`, `ExtensionAttributeDefinition`, `ExtensionElements`, `InputOutputBinding`,
`Import`) and the abstract `InteractionNode`. Eight entries have no `superClass`: these seven and
`BaseElement`, which declares the id (`MD:bpmn.json:425`, `452`, `469`, `484`, `511`, `1194`, `1892`, `2737`).
`COV:137-140` gives the same seven.

| Type | Line | Tier | Representation in a `bpmn@1` document |
|---|---|---|---|
| `bpmn:Extension`, `bpmn:ExtensionDefinition`, `bpmn:ExtensionAttributeDefinition`, `bpmn:ExtensionElements` | 452, 469, 484, 511 | `out` | None. Refused (C-20). |
| `bpmn:Import` | 2737 | `extended` | A value without identity: an ordered item of `bpmn:Definitions.imports` (`MD:bpmn.json:2785-2787`) with three string slots (`:2740-2752`). |
| `bpmn:InputOutputBinding` | 1194 | `extended` | A value without identity: an ordered item of `bpmn:CallableElement.ioBinding` (`MD:bpmn.json:1706-1711`), holding three references (`:1197-1212`). |
| `bpmn:InteractionNode` | 1892 | — | Abstract. Never instantiated; it only types the ends of a message flow and of a conversation link. |

`[JUDGMENT]` No BPMN id is synthesised for a value without identity. N-2 applies to id-bearing elements only. A
value without identity is addressed by its owner id, its slot and its ordinal; nothing may reference it.
`[RUN]` Nine reference slots target a type without id. Four are typed by the abstract `InteractionNode`
(`bpmn:MessageFlow.sourceRef`, `.targetRef`, `bpmn:ConversationLink.sourceRef`, `.targetRef`): every concrete
subtype of `InteractionNode` carries an id, so these references always resolve to an id-bearing element. Four
belong to the extension mechanism. The ninth is `bpmn:ItemDefinition.import` (`MD:bpmn.json:1594-1597`), which
targets the concrete `bpmn:Import`; it is excluded (§3.8).

In the tree a value without identity is a nested object without `id`. In the diagram-core binding it is an
entity record whose key is derived from that address (class K-4, §3.11). Round 2 made it a `struct` value: both
slots that hold such a value are many-valued, and diagram-core `0.7.0` has no collection of struct (DC-4).
`[FACT]` The design A′ plans a structured value for a contained value without id (`COV:252`); it has the same
obstacle for these two slots.

### 3.11 Binding to the diagram-core `Profile` shape

`[RUN]` Round 3 rewrote this section. Rounds 1 and 2 bound the profile to the shape as engram transcribes it;
`REV2` showed that the transcription and the executor differ (R2-B1). Every statement tagged `[RUN]` below was
executed on `@sentropic/diagram-core` `0.7.0` itself, in the runs X-3, X-4, X-5, X-9 and X-10 of §0.4, with a
scratch prototype of the generator and of the mapping (Appendix A). The binding is needed in **both** instance
variants: the catalog record of `bpmn@1` has `profileShape: "diagram-profile"` (§8.1) whatever a dossier
embeds, and the bijection receipt is defined on the diagram-core state (R14). Only variant A also embeds that
state in a dossier (§6.2).

| Source | What it holds |
|---|---|
| `DS:packages/diagram-core/src/` | The executor, read and executed in round 3: `profile.ts` (declarations `:28-89`, constraints `:169-180`, `Profile` at `:227-240`), `document.ts`, `attributes.ts`, `validate.ts` (`validateDocument` at `:1636`), `bindings.ts`, `resolver.ts`, `canonical.ts`, `refs.ts`, `profiles/skeletons.ts`, `profiles/generic2.ts` |
| `DCP` | The pinned `profile.ts` of an earlier revision: `ProfileId` (`:21-22`), `EntityTypeDeclaration` (`:26-32`), `PortTypeDeclaration` (`:34-39`), `RelationRoleDeclaration` (`:44-51`), `HierarchyDeclaration` (`:60-65`), `RelationTypeDeclaration` (`:67-74`), `ProfileLimits` (`:86-90`), `Profile` (`:92-104`), `createProfileRegistry` (`:112-126`) |
| `EG:src/ontology-guardian/diagram-profiles.ts` | The governed declarations `generic@2` (`:87-161`), `archimate@2` (`:202-242`), `uml@2` (`:253-311`): the shape as engram writes it today |
| `EG:src/ontology-guardian/diagram-native-types.ts:6-34`, `diagram-document-shape.ts:7-59`, `EG:src/model-schemas.ts:2-9` | engram's transcription of attribute values, attribute schemas and the document shape, and its checker `checkSemanticShape` |
| `EG:src/ontology-guardian/digests.ts:24-69` | `DiagramProfileProjection`, `contentDiagramPreimage`, `contentDiagramDigest` |

**Contract facts of diagram-core `0.7.0`.** Each one constrains the binding. "Run" gives the probe of X-5 or the
run that executed the fact; lines are those of `DS:packages/diagram-core/src/` on `origin/main`.

| Id | Fact | Location | Run |
|---|---|---|---|
| DC-1 | A run needs, for every profile a document declares, a binding row that names its adapter and pins its `contentDiagramDigest`. Without a table only the four retained ids `generic@1`, `archimate@1`, `bpmn@1`, `uml@1` run, with the adapter `legacy-constraints@1` and against the digest of the shipped declaration. A row for one of these four ids must name the legacy adapter; a row for another id must not. | `bindings.ts:52-62`, `:74`, `:235-241`, `:248-267`; `validate.ts:1680`, `:1700`, `:1718` | X-3: three refusals under `bpmn@1` (§2.1) |
| DC-2 | Supertypes, relation ends that target a relation, and target-type checks belong to the adapter `scoped-constraints@1`. The legacy adapter reads the own attributes of a type only and refuses a relation end that targets a relation. | `validate.ts:391`, `:543` | X-3: 82 and 176 diagnostics under a legacy row |
| DC-3 | An attribute schema is a scalar (`text`, `boolean`, `date`, `quantity`, `enum`, `reference`), a `struct`, or a `collection` whose `item` is a scalar and whose `maxItems` is mandatory. A collection value holds scalar values, in an array. | `attributes.ts:33-36`, `:77-100` | — |
| DC-4 | A `collection` of `struct` is not validated: `validateDocument` throws `TypeError: validateScalar(...) is not iterable`, whatever the item. The item validator has no `struct` arm and its result is spread. engram's transcription accepts that schema and that value (`EG:src/model-schemas.ts:9`, `EG:src/ontology-guardian/diagram-document-shape.ts:10`, `:29-32`): `checkSemanticShape` returns `null` for both (X-10). The two shapes differ. | `attributes.ts:128`, `:358` | three probes: a valid item, an undeclared field, an undeclared type; a collection of text passes |
| DC-5 | `struct.targetTypes` is matched exactly, without ancestry: with `["Expression"]`, a value of the subtype `FormalExpression` is refused with `struct-type-not-allowed`; with both names it passes. **Rule for any later use of `struct`: `targetTypes` lists every concrete assignable type.** | `validate.ts:276` | three probes |
| DC-6 | A reference schema has one `refKind`. Its `targetTypes` is checked for `refKind: "entity"` only, on the resolved ancestry of the target. The type of a referenced port or relation is not checked. | `attributes.ts:69-74`; `validate.ts:227-236` | `reference-target-type`, `reference-type-mismatch` |
| DC-7 | A relation end names a role: "Not a position: `endpoints[0]` means nothing". A relation has "two or more typed endpoints". A role lists the kinds it accepts among `entity`, `port`, `relation`, has a mandatory maximum, and may restrict entity types, matched on ancestry. No such restriction exists for a port or a relation end. | `document.ts:38`, `:53`; `profile.ts:57-66`; `validate.ts:556`, `:604` | `endpoint-target-not-allowed`, `endpoint-cardinality-violation`; endpoints listed target first are accepted |
| DC-8 | A hierarchy is checked per relation type: one parent per child in a `tree`, no cycle. The check takes ends of any kind. Two relation types that share a hierarchy id are still checked apart. | `validate.ts:665-741` | `hierarchy-multiple-parents`, `hierarchy-cycle`; two parents through two types: accepted |
| DC-9 | A port names its `owner`, which must resolve to an entity. | `document.ts:70`; `validate.ts:450` | `reference-type-mismatch` |
| DC-10 | A local id matches `^[A-Za-z0-9][A-Za-z0-9._-]*$`. A record key equals the record id. An entity type declared `abstract` is refused as the type of a record. | `refs.ts:57`; `validate.ts:1589`, `:421` | `malformed-ref`, `record-key-mismatch`, `abstract-instantiated` |
| DC-11 | A fold group of a view may bind only an occurrence whose entity type has the container capability, inherited, or declares `foldable: true` itself. | `validate.ts:2047`, `:2475`; `profile.ts:39-40` | `[FACT]`, not executed (ND-7) |

**Classification of the descriptor types.** One class per concrete type. `[RUN]` X-2: each predicate was
evaluated on the pinned descriptor; the counts are its result, not an expectation.

| Class | Predicate | Concrete types | Usable | Record |
|---|---|---|---|---|
| K-2 port | The two types of §3.3, by decision D4. Side condition, checked: every containment slot that admits one is held by entity types only (DC-9). | 2: `bpmn:DataInput`, `bpmn:DataOutput` | 2 | port |
| K-3 relation | The type carries an id and has reference slots named `sourceRef` and `targetRef`, both single-valued. | 4: `bpmn:SequenceFlow`, `bpmn:MessageFlow`, `bpmn:Association`, `bpmn:ConversationLink` | 4 | relation, ends in `endpoints` |
| K-4 value | The flattened slot list holds no `isId` slot. | 6: `bpmn:Import`, `bpmn:InputOutputBinding`, and the four extension types of tier `out` | 2 | entity, with a derived key |
| K-1 entity | Every other concrete type. | 108 | 100 | entity |

- Three more types have slots `sourceRef` and `targetRef` and fail the K-3 predicate because `sourceRef` is
  many-valued: `bpmn:DataAssociation`, `bpmn:DataInputAssociation`, `bpmn:DataOutputAssociation`
  (`MD:bpmn.json:947-950`). They are K-1 (see "Reference slots" below).
- Every element that carries an id is a record with a reference of its own: `entity:`, `port:` or `relation:`.
  So `bpmn:Association`, `bpmn:Lane.partitionElementRef` and `bpmn:Relationship` can point to any of them. The
  types that round 2 placed in a value class (`Expression`, `FormalExpression`, `Documentation`, `Assignment`,
  `StandardLoopCharacteristics`, `ParticipantMultiplicity`, `DataState`) are K-1.
- No type has a K-2 or K-3 supertype. A port type and a relation type have no supertype in the shape, so their
  attributes are written flattened; entity types use `supertypes`.
- By tier: `core` holds 65 K-1, 2 K-2 and 3 K-3 types; `extended` holds 35 K-1, 1 K-3 and 2 K-4 types.

**Carrier of each slot.** `[RUN]` X-2, over the 318 own properties of the descriptor.

| Carrier | Rule | Own properties |
|---|---|---|
| record key | the `isId` slot | 1 |
| attribute, scalar | a `String`, `Boolean`, `Integer` or enumeration slot that is not excluded | 106 |
| attribute, reference | a reference slot whose usable target types are all of one kind: `reference`, or `collection` of `reference` when many-valued | 73: 60 to entities, 6 to ports, 7 to relations |
| endpoint | the slots `sourceRef` and `targetRef` of a K-3 type | 8 |
| containment relation type | a slot with a class type that is not a reference | 90; 85 relation types are declared, 5 slots have no usable holder or no usable child type |
| reference relation type | a reference slot whose usable target types are of several kinds | 8; 7 relation types are declared, 1 slot belongs to a type of tier `out` |
| derived | `bpmn:FlowNode.incoming`, `.outgoing` (N-3) | 2 |
| none | excluded (§3.8: 16 slots), virtual (10), or with no usable target type (4, all on types of tier `out`) | 30 |

**Reference slots.** `[RUN]` X-2. Of the 113 reference slots of the descriptor, ten have usable target types
of several kinds, and a reference attribute has one `refKind` (DC-6):

| Slot | Line in `MD:bpmn.json` | Target type | Kinds of the usable targets | Carrier |
|---|---|---|---|---|
| `bpmn:Association.sourceRef`, `.targetRef` | 2199-2202, 2205-2208 | `BaseElement` | entity, port, relation | endpoints of a K-3 record; each role accepts the three kinds |
| `bpmn:Lane.partitionElementRef` | 207-210 | `BaseElement` | entity, port, relation | relation type |
| `bpmn:MultiInstanceLoopCharacteristics.loopDataInputRef`, `.loopDataOutputRef` | 2400-2402, 2405-2407 | `ItemAwareElement` | entity, port | relation type each |
| `bpmn:DataAssociation.sourceRef`, `.targetRef` | 947-950, 953-955 | `ItemAwareElement` | entity, port | relation type each |
| `bpmn:Relationship.source`, `.target` | 411-414, 417-420 | `Element` | entity, port, relation | relation type each |
| `bpmn:ExtensionElements.valueRef` | — | `Element` | — | none: tier `out` |

Six more reference slots have no usable target type, four of the extension mechanism and two of choreography;
they are excluded or belong to types of tier `out`. Every other reference slot is an attribute.

`[JUDGMENT]` A reference relation type is named by the slot id, is `directed`, and has two roles of
cardinality 1..1: `holder`, the element that holds the slot, and `referent`, the element it points to. It has
one attribute, `index`, the position of the item in the slot, 0 for a single-valued slot. One record per item.
This is what §3.5 already says of a reference slot: "a relation named by its slot id".

`[JUDGMENT]` Why a data association is an entity and not a relation record. Its `sourceRef` is many-valued and
ordered (N-6), and a relation end has no position (DC-7). An order written in the `endpoints` array would rest
on a behaviour the contract disclaims. As an entity, a data association has its ends in reference relation
records, where the order is the explicit `index`. One more gain: an output association often has no source at
all, as `DataOutputAssociation_Request` in both examples, and as a relation record it would have one endpoint,
against "two or more typed endpoints" (DC-7). `[RUN]` X-3, X-4: **every relation record of a `bpmn@1` document
has exactly two endpoints, one per role**; no statement of this file depends on the position of an endpoint.

**Containment and order.** `[FACT]` A record has no parent field: an entity is `{ id, profile, type,
attributes }` (`DS:…/document.ts:28-35`) and the engram checker refuses any other key (X-10). Containment is a
relation type that declares `hierarchy: { id, shape, parentRole, childRole }` (`DS:…/profile.ts:75-80`):
`contains` in `generic@2` (`DS:…/profiles/generic2.ts:106-120`), `flowElementContainment` in the skeleton
(`DS:…/profiles/skeletons.ts:92-101`). The collections of a document are records keyed by reference, not arrays:
"Insertion order then carries no meaning, the canonical serialisation sorts keys […] Every order that matters is
an explicit field" (`DS:…/document.ts:12-16`). `[JUDGMENT]` So, for `bpmn@1`:

- each containment slot is one relation type named by its slot id (`bpmn:Process.flowElements`), `directed`,
  with roles `parent` and `child` of cardinality 1..1, the attribute `index`, and
  `hierarchy: { id: "bpmn:containment", shape: "tree", parentRole: "parent", childRole: "child" }`;
- **every** contained node, of any class, is attached by one relation record of the type of its slot. `[RUN]`
  X-4: a hierarchy end may be an entity, a port or a relation (DC-8), under the scoped adapter (DC-2). Round 2
  left this open and gave a relation child the attributes `container` and `index`; they are withdrawn;
- `parent` accepts the kinds of the usable types that hold the slot: an entity for most slots, also a port for
  `bpmn:ItemAwareElement.dataState`, also a relation for `bpmn:FlowElement.auditing` and `.monitoring`, only a
  relation for `bpmn:SequenceFlow.conditionExpression`, the three kinds for `bpmn:BaseElement.documentation`;
- `child` accepts the kinds of the usable child types: entities and relations for `flowElements` and
  `artifacts`, relations for `bpmn:Collaboration.messageFlows` and `.conversationLinks`, ports for the six slots
  that hold data inputs or outputs, entities elsewhere;
- on the entity side a role lists entity types (DC-7): the slot type for `child`; for `parent` the declaring
  type, or the exact list of the usable types that hold the slot when one of its subtypes does not. That is the
  case of the two slots replaced on `bpmn:Process` (G-9) and of `documentation` (§3.8). `[RUN]` X-5: a
  documentation attached to the definitions, and a process as parent of
  `bpmn:FlowElementsContainer.flowElements`, are refused with `endpoint-target-not-allowed`;
- a port also carries its native `owner`, equal to its containment parent (DC-9). `[RUN]` X-2: the holders of
  the six slots that admit a port are all entity types.

`[FACT]` The design A′ plans another mechanism, "owner composition", where the child records
`owner = { parent, slot, index }` (`COV:251`, `M3:316`). diagram-core `0.7.0` has no such field
(`DS:…/document.ts:28-35`).

**Profile fields.**

| Field | Shape in diagram-core `0.7.0`, `[FACT]` | `bpmn@1` content, `[JUDGMENT]`; counts `[RUN]` X-2, X-3 |
|---|---|---|
| `id` | `ProfileId`, written `<name>@<major>` (`DS:…/profile.ts:23-24`) | The admitted label of §2.1. Every run of this round used `bpmn@2`: the executor refuses `bpmn@1` (DC-1). |
| `name`, `version` | a string and a number | `"bpmn"`, and the major of the label |
| `completeness` | `"complete"` or `"skeleton"` (`:231`) | `"complete"` |
| `entityTypes` | `{ id, label, attributes, abstract?, container?, foldable?, supertypes? }` (`:28-43`) | 131: every descriptor type that is not K-2 or K-3. `supertypes` = the descriptor `superClass`; `attributes` = the own attribute-carried slots, inherited through `supertypes`; `label` = the BPMN type name. `abstract: true` on 29: the 17 abstract types, and the 12 types of tier `out` so that the executor itself refuses an instance (DC-10). `container` and `foldable`: not set yet (DC-11, Q-DS-1). |
| `portTypes` | `{ id, label, directions, attributes? }` (`:45-50`) | 2: `bpmn:DataInput` with `["in"]`, `bpmn:DataOutput` with `["out"]`, attributes flattened |
| `relationTypes` | `{ id, label, direction, roles, attributes?, hierarchy? }`; a role is `{ role, cardinality: { min, max }, targets, entityTypes? }` (`:59-66`, `:82-89`) | 96: the 4 K-3 types, with roles `source` and `target` of cardinality 1..1 (the schema requires both ends of each, §4.2) and their attributes flattened; 85 containment types; 7 reference types |
| attribute schemas | DC-3 | `text`, `boolean`, `enum`, `quantity` with `units: ["unit"]` and `integer: true` (the six `Integer` slots, and `index` with `min: 0`), `reference`, `collection` of `reference` with `maxItems: 10000` (S-10). **No `struct`, no `collection` of `struct`, no `date`.** `required: true` on the schema-required slots of §4.2 that are attributes, and on `index`. |
| `constraints` | the closed union of `:169-180` | `[{ kind: "acyclic-hierarchy", hierarchyId: "bpmn:containment" }]`. The ends of the K-3 types are restricted by `entityTypes` on their roles (`bpmn:FlowNode`, `bpmn:InteractionNode`, `bpmn:BaseElement`), not by a relationship matrix: a matrix needs one tuple per pair of concrete types. |
| `limits` | `{ maxEntities?, maxRelations?, maxEndpointsPerRelation? }` (`:182-186`) | `{ maxEndpointsPerRelation: 2 }`, as the skeleton declares (`DS:…/profiles/skeletons.ts:104`). The limits of S-10 are stated on the tree and enforced by the engram validator, so that both variants accept the same documents. |
| `notes` | `string[]`, never hashed | Pins of §2.2, tier table, excluded slots, rule sheet id, as strings |
| digest | `contentDiagramDigest` = sha256 of the canonical bytes of `{ completeness, constraints, entityTypes, limits, portTypes, profile, relationTypes }`, an absent limit hashed as `null` (`DS:…/bindings.ts:134-153`; same in `EG:…/digests.ts:51-69`) | The `contentDigest` of the record (§8.1). For the scratch declaration under the id `bpmn@2`: preimage of 80 574 bytes, digest `c03a1571360e3bc5502b3569a644412fbb6469e92eaa70ccad50b29873a22547`. A prototype value, not a pin: it changes with any name of this section. |

**Attribute kinds.**

| Descriptor slot | Attribute of the shape |
|---|---|
| `String` | `text` |
| `Boolean` | `boolean` |
| `Integer` (six slots, §3.1) | `quantity` with `units: ["unit"]` and `integer: true`, as `uml@2` does (`EG:…/diagram-profiles.ts:284-285`) |
| `Real` | no slot of the package has this type (§3.1): no mapping is needed |
| enumeration `E` | `enum` with the literal values of §3.7 |
| reference slot of one kind, upper bound 1 | `reference` with that `refKind`; `targetTypes` = the slot type for entities, the usable concrete types for ports and relations (DC-6) |
| reference slot of one kind, upper bound `*` | `collection` of such references; a collection value is an ordered array, so the order of the slot is kept; `maxItems` = the collection limit of S-10 |
| reference slot of several kinds | no attribute: a reference relation type |
| `sourceRef` and `targetRef` of a K-3 type | the `endpoints` of the relation record |
| containment slot | no attribute: a containment relation type |
| required slot (§4.2) | `required: true` on an attribute; cardinality 1..1 on the roles of a K-3 type. The lower bound of a containment slot or of a reference relation slot is not expressible on a relation type: the engram validator checks it (S-11). |
| slot with a default | an attribute schema has no default: the default stays in the generated table, and documents carry the value (N-1) |
| `bpmn:FlowNode.incoming`, `.outgoing` | not stored: derived inverses, rebuilt in the tree (N-3) |

**What the executor checks and what stays in the engram validator.** `[RUN]` X-5, on mutations of the to-be
document under the id `bpmn@2`. Baseline: no diagnostic.

| Refused by diagram-core `0.7.0` | Code |
|---|---|
| reference attribute to an id that does not exist | `dangling-reference` |
| reference attribute of another kind (an entity where a relation is expected) | `reference-type-mismatch` |
| reference attribute to an entity of a type outside `targetTypes` | `reference-target-type` |
| attribute the type does not declare | `attribute-not-in-schema` |
| record of an abstract type, or of a type of tier `out` | `abstract-instantiated` |
| sequence flow whose source is a participant | `endpoint-target-not-allowed` |
| relation without one of its ends; relation with three endpoints | `endpoint-cardinality-violation`; `limit-exceeded` |
| required attribute missing (`targetNamespace`; `index` of a containment record) | `attribute-required-missing` |
| enumeration literal outside the set; integer slot with a fraction | `enum-value-not-allowed`; `quantity-not-integer` |
| data input port with direction `out`; port whose owner is not an entity | `port-direction-not-allowed`; `reference-type-mismatch` |
| two parents through the same containment type; a cycle inside one containment type | `hierarchy-multiple-parents`; `hierarchy-cycle` |
| documentation attached to the definitions; a process as parent of a replaced slot | `endpoint-target-not-allowed` |
| record key different from the record id; local id with a leading underscore | `record-key-mismatch`; `malformed-ref` |

| Accepted by diagram-core `0.7.0`; refused by the engram validator | Rule |
|---|---|
| a record with no containment record | M-A9 |
| a record with two parents through two different containment types (DC-8); `toTree` refuses it | M-A9 |
| two children of one parent and slot with the same `index` | M-A9 |
| a child whose type the slot does not admit, when the child is a port or a relation: a message flow in `flowElements` (DC-7) | S-2 |
| a reference to a port or a relation of a type the slot does not admit (DC-6) | C-01 |
| a port whose `owner` differs from its containment parent | M-A9 |

One mutation is accepted and is not an error: the endpoints of a relation listed target first. The roles
identify the ends (DC-7).

`[JUDGMENT]` Open points with the design system. Q-DS-1: the names `index`, `holder`, `referent` and
`bpmn:containment`; which entity types declare `container` or `foldable`, without which no fold group binds a
sub-process or a pool in a diagram-core view (DC-11, D10): the flag enters `contentDigest`, so it is settled
before admission. Q-DS-5: the pinned design A′ classifies every id-bearing type as an entity, which removes
ports, K-3 relations and every reference of several kinds at once; this file keeps ports and relations (D4).
Q-DS-6: the missing `struct` arm of DC-4 and the drift between the two repositories.

`[FACT]` A reference is not a bare id: it is `<kind>:<localId>` (DC-10; `DS:…/refs.ts:22-28`, `:74-77`). A
leading underscore, legal in an XML id, is refused. This is why S-5 requires a leading letter (VC-4). `[RUN]`
X-5.

---

## 4. Constraints and cardinalities

`[JUDGMENT]` A document is **valid under `bpmn@1`** when no structural constraint of §4.1 fails, no required
slot of §4.2 is missing and no rule of §4.3 at level `error` reports. Findings at level `warn` are reported and
do not change validity. The same definition applies in both instance variants (§6): the rules are stated on the
semantic tree, and variant A reaches the tree through its mapping.

### 4.1 Structural constraints (generated, tier 1)

`[JUDGMENT]` Enforced by the engram validator, generated from the descriptor and the tables of §3.

| Id | Constraint |
|---|---|
| S-1 | The root is one `bpmn:Definitions`. |
| S-2 | Every contained object carries a registered, concrete `$type` assignable to the type of its slot. A type of tier `out` is refused. |
| S-3 | An unknown slot, an excluded slot (§3.8), a `$attrs` member, a generic element: refused. |
| S-4 | Scalars are typed: `String`, `Boolean`, `Integer`, or a literal of the enumeration of the slot. No slot of the package has the type `Real` (§3.1). |
| S-5 | Ids match `^[A-Za-z][A-Za-z0-9_.-]{0,255}$` and are unique in the document. The pattern is inside `xsd:ID`, the schema type of `id` (`XSD:Semantic.xsd:98`), inside the id pattern of bpmn-canvas (`BC:src/profile/native-contracts.ts:38`, which also accepts a leading underscore) and inside the local-id pattern of diagram-core (`DS:packages/diagram-core/src/refs.ts:57`, which refuses a leading underscore and accepts a leading digit). A leading letter is the only start all three accept. |
| S-6 | A slot without `isMany` holds one value; a slot with `isMany` holds an array. |
| S-7 | A reference is the id string of an element of the same document (C-01). |
| S-8 | No `null` anywhere. |
| S-9 | Every string is XML 1.0 character data: no control character other than tab, line feed and carriage return, no unpaired surrogate, no U+FFFE or U+FFFF. Without this the lowering is not total (L-1). |
| S-10 | Limits: at most 10 000 items per array slot, containment depth at most 64, at most 100 000 nodes per document, elements and values without id together. One set of limits, stated on the tree and enforced by the engram validator, so that both variants accept the same documents; the generated profile declares `maxItems: 10000` on its collections and no limit on entities or relations (§3.11). |
| S-11 | The required slots and exclusive groups of §4.2. |

`[RUN]` X-12. S-1 to S-9 and S-11, with N-1, N-2 and N-7, were coded again in round 3 in a scratch checker and
run on both examples and on the 1 162 generated trees of X-7 and X-9: no finding. Ten mutations of an example
are each refused by their rule. S-10 was not coded.

`[FACT]` The bpmn-canvas codec applies checks of the same kind on its side: root type
(`BC:src/io/moddle-json.ts:150`); registered, concrete and assignable `$type` (`:288-293`); unknown property
(`:311-318`); scalar typing (`:182-193`); non-empty, unique ids (`:191`, `:353-357`); array shape (`:198-207`).
Its limits are wider: depth 256 (`:260`), 1 000 000 elements (`:265`), 1024 attributes per element
(`:211-212`), 64 MiB (`:154-156`). A valid `bpmn@1` document is therefore inside both sets of limits. One
difference: the codec accepts `$attrs` members (`:301`, `:312`), which S-3 refuses.

### 4.2 Required slots (lower bounds) and exclusive groups

`[FACT]` The descriptor carries no lower bound. Lower bounds come from the OMG schema (`XSD:BPMN20.xsd`, 37
lines; `XSD:Semantic.xsd`, 1562 lines, 133 complex types). A slot is required when its attribute has
`use="required"` or its element, outside a `choice`, has `minOccurs` of at least 1 (the schema default when
`minOccurs` is absent). Line numbers are those of the cached files. `[RUN]` The tables below were written by
hand in round 2 and derived mechanically in the verification pass: the derivation gives 50 required slots and
2 exclusive groups, the same slots at the same lines. `[RUN]` X-2, round 3, with a schema reader written again:
the same 50 slots and 2 groups. 45 are slots of usable types, 15 in the first table below and 30 in the second;
5 belong to types of tier `out`. A required slot is required on every usable type that holds it. Commit L1b
makes that derivation a permanent test.

**Tier `core`.**

| Slot | Bound | Schema line |
|---|---|---|
| `bpmn:Definitions.targetNamespace` | 1 | `BPMN20.xsd:22` |
| `bpmn:SequenceFlow.sourceRef`, `.targetRef` | 1 each | `Semantic.xsd:1373-1374` |
| `bpmn:MessageFlow.sourceRef`, `.targetRef` | 1 each | `:1015-1016` |
| `bpmn:Association.sourceRef`, `.targetRef` | 1 each | `:70-71` |
| `bpmn:BoundaryEvent.attachedToRef` | 1 | `:117` |
| `bpmn:DataAssociation.targetRef` (input and output associations) | 1 | `:443` |
| `bpmn:InputOutputSpecification.inputSets`, `.outputSets` | at least 1 each | `:909-910` |
| `bpmn:ConditionalEventDefinition.condition` | 1 | `:328` (no `minOccurs`) |
| `bpmn:LinkEventDefinition.name` | 1 | `:969` |
| `bpmn:Assignment.from`, `.to` | 1 each | `:59-60` |

**Tier `extended`.** Schema names; the descriptor slot has the same name, or its plural for a repeated element
(`operation` is `bpmn:Interface.operations`, `MD:bpmn.json:19-21`). Commit L1b binds each schema name to its
slot through the XML mapping of the descriptor.

| Type | Required | Schema line |
|---|---|---|
| `bpmn:Import` | `namespace`, `location`, `importType` | `BPMN20.xsd:32-34` |
| `bpmn:Interface` | `name`; at least one `operation` | `Semantic.xsd:871`; `:869` |
| `bpmn:Operation` | `name`; `inMessageRef` | `:1078`; `:1074` |
| `bpmn:Resource` | `name` | `:1274` |
| `bpmn:Relationship` | `type`; at least one `source`; at least one `target` | `:1245`; `:1242-1243` |
| `bpmn:ConversationLink` | `sourceRef`, `targetRef` | `:356-357` |
| `bpmn:ConversationAssociation` | `innerConversationNodeRef`, `outerConversationNodeRef` | `:345-346` |
| `bpmn:ParticipantAssociation` (now tier `out`: these two slots have no usable form, §3.8) | `innerParticipantRef`, `outerParticipantRef` | `:1126-1127` |
| `bpmn:MessageFlowAssociation` | `innerMessageFlowRef`, `outerMessageFlowRef` | `:1026-1027` |
| `bpmn:InputOutputBinding` | `operationRef`, `inputDataRef`, `outputDataRef` | `:895-897` |
| `bpmn:CorrelationProperty` | at least one `correlationPropertyRetrievalExpression` | `:393` |
| `bpmn:CorrelationPropertyRetrievalExpression` | `messagePath`; `messageRef` | `:418`; `:420` |
| `bpmn:CorrelationPropertyBinding` | `dataPath`; `correlationPropertyRef` | `:406`; `:408` |
| `bpmn:CorrelationSubscription` | `correlationKeyRef` | `:432` |
| `bpmn:ResourceParameterBinding` | `expression`; `parameterRef` | `:1306`; `:1308` |
| `bpmn:ResourceAssignmentExpression` | `expression` | `:1284` |
| `bpmn:ComplexBehaviorDefinition` | `condition` | `:304` |

**Tier `out`**, listed so that the table covers the whole schema: `bpmn:ChoreographyActivity` needs at least two
`participantRef` and one `initiatingParticipantRef` (`:238`, `:241`); `bpmn:ChoreographyTask` needs one or two
`messageFlowRef` (`:261`).

**Exclusive groups** (schema `choice`).

| Type | Rule | Schema line |
|---|---|---|
| `bpmn:TimerEventDefinition` | At most one of `timeDate`, `timeDuration`, `timeCycle`. None is required. | `:1520-1524` |
| `bpmn:ResourceRole` and its subtypes | Either `resourceRef`, with optional parameter bindings, or `resourceAssignmentExpression`; not both. A parameter binding requires `resourceRef`. | `:1317-1323` |

**Differences with REV M-4.** Found in round 2 and absent from the review's list: the three slots of
`bpmn:Import`; the lower bound 1 on `Interface.operation` and on
`CorrelationProperty.correlationPropertyRetrievalExpression`; `expression` on `bpmn:ResourceParameterBinding`
and `bpmn:ResourceAssignmentExpression`; the two exclusive groups. One correction: `bpmn:ResourceRole.resourceRef`
is not required unconditionally; it sits in a `choice` (`:1317-1323`). `[RUN]` The mechanical derivation confirms
each of these points.

**Profile rules that are not schema rules.**

| Slot | Bound | Note |
|---|---|---|
| `id` of every id-bearing element | 1 | N-2. The schema makes `id` optional (`Semantic.xsd:98`). |
| `bpmn:Definitions.exporter`, `.exporterVersion` | 0 | Optional in the schema (`BPMN20.xsd:25-26`) and in `bpmn@1`. `[FACT]` On bpmn-canvas `origin/main` the envelope requires `targetNamespace` and `exporterVersion` only when the compiled profile admits these scalars (`BC:src/profile/envelope.ts:62-73`). |

`[FACT]` The schema type `tActivity` (`Semantic.xsd:8-25`) has no element or attribute for
`boundaryEventRefs`: the exclusion of §3.8 is confirmed.

### 4.3 Semantic rules (tier 2) and the rule sheet

**Rule sheet `bpmn@1/rules/1`.** `[FACT]` bpmnlint `11.15.0` ships 26 recommended rules
(`LINT:config/recommended.js:3-28`). bpmn-canvas registers 27 rule factories (`BC:src/profile/lint-bridge.ts:47-75`):
those 26 plus `conditional-event` (`:49`), which `recommendedRuleNames()` (`:78-80`) therefore does not return.
`[JUDGMENT]` To remove the ambiguity the rule sheet **names its rules one by one** and never refers to
`recommendedRuleNames()`:

| Stage | Rules | Count |
|---|---|---|
| Semantic tree, level `error` as upstream | `ad-hoc-sub-process`, `conditional-flows`, `end-event-required`, `event-based-gateway`, `event-sub-process-typed-start-event`, `label-required`, `link-event`, `no-complex-gateway`, `no-disconnected`, `no-duplicate-sequence-flows`, `no-gateway-join-fork`, `no-implicit-split`, `no-implicit-end`, `no-implicit-start`, `single-blank-start-event`, `single-event-definition`, `start-event-required`, `sub-process-blank-start-event` | 18 |
| Semantic tree, level `warn` as upstream | `fake-join`, `global`, `no-inclusive-gateway`, `superfluous-gateway`, `superfluous-label`, `superfluous-termination` | 6 |
| Semantic tree, added by decision, level `error` | `conditional-event` | 1 |
| Post-layout, on the XML with DI, owned by bpmn-canvas | `no-bpmndi` (`error`), `no-overlapping-elements` (`warn`) | 2 |

So 25 rules are evaluated on a `bpmn@1` document and 2 on the laid-out output: 27 in total, the 27 factories.
The levels of the first two rows are the upstream levels, unchanged (`LINT:config/recommended.js:3-28`: 19
`error` and 7 `warn`, one of each being a DI rule). `[RUN]` X-12. The 25 rules, at these levels, report nothing on
either example (§6.7); a task without name makes `label-required` report.

`[FACT]` In the catalog a rule sheet is a pinned unit sheet with its rule ids and, per selection, the complete
effective settings: `{ sheetPin, ruleIds, selections: [{ phase, readinessPolicy, settings, severityPolicyDigest,
rules }] }` (`EG:src/ontology-guardian/catalog.ts:188-216`, `G0:711`, `G0:733`). `severityPolicyDigest` is the
sha256 of the canonical `{ phase, readinessPolicy, settings }` (`EG:src/ontology-guardian/digests.ts:318-324`,
`G0:742`), not the digest of this table as round 2 wrote (VC-9). The severity vocabulary of a BPMN entry is the
native one, `off`, `info`, `warn`, `error`, without translation (`G0:733`,
`EG:src/ontology-guardian/diagnostics.ts:897`). `[JUDGMENT]` The table above is the content of the settings:
one setting per rule, with its level. Which `phase` and which `readinessPolicy` the semantic-tree selection
uses, among the five lint stages and the two policies of the mechanism (`diagnostics.ts:261`, `:977`), is not
chosen here (Q-EG-2); the two DI rules form another selection, at `post-layout`.

`[JUDGMENT]` Why `conditional-event` is in: it is the lint counterpart of the required slot
`bpmn:ConditionalEventDefinition.condition` (§4.2). `[FACT]` Its scope is narrower than the slot: it only looks
at events of an executable process and reports when the condition has no body
(`BC:node_modules/bpmnlint/rules/conditional-event.js:20-32`, `:50-52`).

`[JUDGMENT]` Consequence of keeping the upstream levels: `no-complex-gateway` is `error`, so a document that
holds a `bpmn:ComplexGateway` is not valid under `bpmn@1`; `no-inclusive-gateway` is `warn`, so an inclusive
gateway is reported and accepted. Switching a rule off or changing a level is a change of the rule sheet, hence
a decision (Q-OWN-1), not a customisation (§5.3).

**The definition of a sheet rule is its pinned source.** The summaries below help the reader; where they differ
from the source, the source wins. Three sources were read, and read again in the verification pass
(`label-required`, `superfluous-label`, `conditional-event`); the others are summarised from general knowledge
of bpmnlint (SG-8).

| Id | Summary | Sheet rules |
|---|---|---|
| C-09 | Outgoing flows of a conditionally forking gateway or activity are the default flow or carry a condition. | `conditional-flows` |
| C-11 | Start and end structure of processes and sub-processes. | `start-event-required`, `end-event-required`, `single-blank-start-event`, `sub-process-blank-start-event`, `event-sub-process-typed-start-event`, `no-implicit-start`, `no-implicit-end` |
| C-12 | Event definitions: at most one per event; link, conditional and event-based-gateway shapes are well formed. | `single-event-definition`, `link-event`, `conditional-event`, `event-based-gateway` |
| C-13 | Flow hygiene: no implicit split, no join on an activity, no gateway that both joins and forks, no gateway with one flow in and one out, no unconnected node, no duplicate flow, no superfluous termination. | `no-implicit-split`, `fake-join`, `no-gateway-join-fork`, `superfluous-gateway`, `no-disconnected`, `no-duplicate-sequence-flows`, `superfluous-termination` |
| C-14 | Naming, stated exactly below. | `label-required`, `superfluous-label` |
| C-15 | Shared definitions (message, signal, error, escalation) are named, unique by name and referenced. | `global` |
| C-16 | Restrictions of the baseline on gateway kinds and ad-hoc sub-processes. | `no-inclusive-gateway`, `no-complex-gateway`, `ad-hoc-sub-process` |

**C-14, exactly as the sources state it.**

- `[FACT]` `label-required` (`BC:node_modules/bpmnlint/rules/label-required.js:18-58`, helpers `:68-76`),
  level `error`. An element must carry a `name` that is not blank after trimming when it is:
  (a) a `bpmn:FlowNode`, **except** a `bpmn:ParallelGateway`, a `bpmn:EventBasedGateway` (`:20-25`), any
  gateway with at most one outgoing flow (`:27-30`, `:68-72`) and any `bpmn:SubProcess` (`:32-37`);
  (b) a `bpmn:SequenceFlow` that has a `conditionExpression` (`:39-42`);
  (c) a `bpmn:Participant`; (d) a `bpmn:Lane` (`:45-56`).
  Data objects and artifacts are not checked (`:44`). Whether a gateway forks is read from its `outgoing`,
  which N-3 materialises.
- `[FACT]` `superfluous-label` (`BC:node_modules/bpmnlint/rules/superfluous-label.js:23-40`, helpers
  `:51-74`), level `warn`. A `bpmn:SequenceFlow` with a non-blank `name` is reported unless it has a
  `conditionExpression`, or it is the `default` flow of its source, or its source is an exclusive or inclusive
  gateway with more than one outgoing flow.
- `[RUN, 27/11]` Against these two statements, counted on the bytes of the examples, which have not changed: in
  `example-neutral-to-be.json` the three unnamed flow nodes are `Gateway_ApprovalMerge` (exclusive, one
  outgoing flow), `Gateway_Split` and `Gateway_Join` (parallel): all three are exempt. Every other flow node,
  both participants and all lanes are named in both files. The named sequence flows are `Flow_Approved_Yes` and
  `Flow_NeedsApproval_Yes` (condition) and `Flow_Approved_No` and `Flow_NeedsApproval_No` (default flows): none
  is superfluous. bpmnlint `11.15.0` reports nothing for either rule on either file, again in round 3 (X-12). Round 1 worded C-14 more
  strictly than the rule; that wording is withdrawn.

**engram-only rules.** No sheet rule covers them. They are outside lint parity and covered by negative corpus
cases.

| Id | Rule | Level |
|---|---|---|
| C-01 | Every reference resolves to an element of an allowed type in the same document. | error |
| C-02 | A sequence flow, its source and its target are contained in the same process or sub-process. It crosses neither a sub-process boundary nor a pool boundary. | error |
| C-03 | The target of a sequence flow is neither a start event nor a boundary event; its source is not an end event. | error |
| C-04 | `incoming` and `outgoing` of a flow node equal the sequence flows that end and start on it, in the order of N-3. | error |
| C-05 | A message flow connects two different participants, or interaction nodes that belong to two different participants. | error |
| C-06 | A process is referenced by at most one participant of a collaboration. | warn |
| C-07 | (a) A lane references flow nodes that are direct children of the container owning its lane set. (b) A flow node is referenced by at most one leaf lane of a lane set. (c) When a container has a lane set, each of its flow nodes is referenced by a leaf lane. | (a), (b): error. (c): warn |
| C-08 | `default` references one of the outgoing sequence flows of its owner; that flow carries no condition. | error |
| C-10 | A boundary event is contained in the same container as its host, has at least one event definition and no incoming flow. `cancelActivity: false` is not combined with an error, cancel or compensation definition. | error |
| C-17 | Data: `dataObjectRef` resolves to a data object of the same or an enclosing container; the target of a data input association is a data input or property of its owner; the sources of a data output association, when present, are data outputs or properties of its owner; every data input is listed in an input set. | error |
| C-18 | An event sub-process (`triggeredByEvent: true`) has no incoming and no outgoing sequence flow. | error |
| C-20 | No extension: `extensionElements`, `extensionDefinitions` and `bpmn:Definitions.extensions` are absent (§3.8). The lowering has nowhere to write them (D7a). | error |
| C-21 | An instance of a type of tier `extended` is reported once per element. | warn |

`[JUDGMENT]` Ids C-09 and C-11 to C-16 are kept from round 1 for traceability; C-19 of round 1 (no
presentation) is now S-3.

### 4.4 Normal form

`[JUDGMENT]` A canonical tree is in normal form. Authoring tools may accept less and normalise before the
document is stored.

| Id | Rule | Basis |
|---|---|---|
| N-1 | Every slot that has a descriptor default is present with an explicit value. An absent optional slot and an empty array are different; empty arrays are not written. | Same contract as the bpmn-canvas codec, `defaults: "explicit"` (`BC:src/io/moddle-json.ts:45-50`, `:331-336`) |
| N-2 | Every id-bearing element has an id, including nested ones (expressions, event definitions, input and output sets, associations). Values without identity have none (§3.10). | Needed for comparison by id and for C-01 |
| N-3 | Every flow node carries `incoming` and `outgoing` whenever the set is non-empty, ordered by the position of the flow in the `flowElements` of the container. | The pinned lint rules read them (`label-required`, `superfluous-label`); the order makes them derivable |
| N-4 | The tree holds no `$attrs`, no generic element and no namespace declaration. Namespace declarations and `xsi:type` attributes exist only in the XML syntax: the writer emits them by rule (W-1, W-5) and the parse-back removes them by rule (NX, §7.5). Any other foreign attribute is refused, in a document (S-3) and at parse-back (NX-4). | Closes REV B-4 |
| N-5 | Ids are stable across versions of a process: an element that persists from as-is to to-be keeps its id; a new element gets a new id; an id is never reused for another element. | Enables comparison by id |
| N-6 | Array order is data. It is preserved by every mapping and is part of every digest. Recommended order of `rootElements`: collaboration, processes, then shared definitions. | Determinism |
| N-7 | No string slot holds the empty string. A string written as element text (a body, a text child) is not made of white space only. An absent value is an absent slot. | Keeps the XML round trip exact. `[RUN]` The reference reader loses an empty or white-space-only body and returns a white-space-only text child as empty; an empty attribute survives (§7.5). The rule is kept uniform. |

---

## 5. Customisation: presentation only

### 5.1 What exists in bpmn-canvas

`[FACT]` Read on `origin/main` in the verification pass.

- Three looks: `standard` (upstream notation), `legend` (opt-in look that draws only the shapes it can draw
  faithfully and falls back to the upstream renderer) and `colored` (`BC:README.md:17-18`, `:96-101`).
- A look is parameterised by tokens; a host declares its formats as `{ id, label, profile, tokens }`
  (`BC:README.md:116`, `:357-361`).
- The package refuses to publish when brand terms are present without a signed override: the check runs at
  `prepublishOnly` (`BC:package.json:88`; `BC:scripts/check-brand-release.mjs:60-80`).

### 5.2 Presentation customisation

`[FACT]` Agreed on 26/11 (PLAN:16): customisation = generic style config + `--st-*` variables, client values
only in a design-system theme passed with `--theme-css`, no client name in bpmn-canvas.

| Carrier | Owner | Content |
|---|---|---|
| Generic style config | bpmn-canvas | Which look, which shapes and markers, placements, pages. Named by function, never by client. |
| `--st-*` variables | design system | The token names the render reads. |
| Theme passed with `--theme-css` | design system, per tenant | The client values of those tokens. The only place where a client value exists. |

`[JUDGMENT]` Presentation customisation **may**:

- style and place any `bpmn@1` element;
- draw a pattern of standard elements differently. Example without a client name: a text annotation whose text
  starts with a bracketed keyword and that is associated with a task gets a badge instead of the standard
  annotation shape. The document still holds the `bpmn:TextAnnotation` and the `bpmn:Association`, unchanged;
- choose the initial fold state of sub-processes and pools (D10).

It **must not**:

- introduce a `$type`, a slot or a meaning (a role encoded in a colour, a flow kind encoded in a line style);
- change a verdict: no rule is added, removed or moved between `warn` and `error`;
- require content that only one tenant can read in the canonical source, or put a client name in a `bpmn@1`
  document, in the Focus node or in bpmn-canvas;
- emit a semantic node or attribute into the XML.

`[FACT]` In G0 a theme is an artifact of kind `theme`, bound by `{ themeDigest, appliesTo }` and admitted on a
"Receipt that applying the theme changes no semantic digest", the arm `theme-invariance` (`G0:754`, `G0:771`,
`G0:804`; §8.2). `[JUDGMENT]` In a dossier, the Focus node carries an optional **reference** to a style config
or theme id, never inline branding (PLAN:28). The canonical source is byte-identical whatever the reference.

`[JUDGMENT]` The bpmn-canvas extension `sem:Info` (layout hints; package at `BC:src/io/index.ts:32-33`) is not
part of `bpmn@1` (C-20). If `./layout` needs hints, they are an input beside the semantic XML, never inside it
(Q-BC-5).

### 5.3 A tenant lint policy is not customisation

`[REVIEW]` M-1: raising a severity or adding a check changes validation verdicts; in G0 that is a rule sheet
carried by an artifact of kind `profile`, not a theme. `[JUDGMENT]` `bpmn@1` defines none. If a tenant ever
needs one, it is a separate governed artifact layered on `bpmn@1`, with its own receipts; it can only add
findings or raise levels, and it never appears in a style config or a theme.

### 5.4 Proofs that customisation stays presentation

| Id | Proof | Owner |
|---|---|---|
| P-1 | By construction: `lowerToSemanticXml(doc)` has no style, theme or overlay parameter (§7.2). The semantic XML cannot depend on customisation. | engram |
| P-2 | G0 `theme-invariance`: applying the theme changes none of `contentDigest`, `pinsDigest`, `resultDigest` (§8.2). | library that applies the theme; receipt stored by the guardian |
| P-3 | Post-layout invariance B-L (§7.4): the semantic content of `layout(X, styleConfig)` equals the semantic content of `X`, for every style config under test. | bpmn-canvas; engram provides the comparison rule |
| P-4 | Brand check at publication (§5.1) and a neutral-content scan of every corpus document and of every Focus `config` value used in tests. | bpmn-canvas; engram for its corpus |

---

## 6. Instance format — variant A (owner decision, 28/11)

Owner, 28/11, answer to D1: « D1: c'est design system qui gere le format oui A - mais bpmn-canvas est censé faire partie du design system, a lui de se le reapproprier proprement, pas a toi de te prendre la tete ». The dossier embeds a diagram-core semantic document under `bpmn@2`; the format is owned by the design system. Variant B below is kept for the record only; its lots (§9.3) are not built. Q-EG-6, answered by the design system on 28/11: engram tests may depend on `@sentropic/diagram-core` as a devDependency pinned to the exact published version and checked by its sha512.

`[FACT]` PLAN:64: "OPEN, owner to decide: format embedded by Focus, diagram-core document under `bpmn@1` (DS
common format, I-9) or bpmn-canvas DocumentEnvelope v1." A design-system message that presented this as decided
was withdrawn (PLAN:64, ADD:8-9), and the conductor ruling that followed it is cancelled (ADD:13). ADD:9 asks
round 2 to keep both as documented variants. This section does that and states no preference of the author.

### 6.1 What both variants share

| Id | Common ground |
|---|---|
| CG-1 | **Same semantic content.** A process is one semantic tree `T`: a JSON tree rooted at `bpmn:Definitions`; an element is an object with `$type` and its slots under their descriptor names; contained elements are nested objects or arrays; a reference is the id string of its target, or an array of id strings; scalars are JSON strings, booleans and numbers. `T` is in normal form (§4.4). The two example files hold exactly this tree. |
| CG-2 | **Same validity.** §4, stated on `T`. |
| CG-3 | **Same lowering pivot.** `lowerToSemanticXml` writes `T` (§7.2). Variant A reaches `T` through its mapping; variant B holds `T`. |
| CG-4 | **Same chain at render time.** Canonical source → engram validates and lowers → semantic XML → bpmn-canvas `./layout` adds DI → render with the style config. Nothing derived is stored in the dossier. |
| CG-5 | **Same fallback.** The readable table of PLAN:30 is derived from the source: one row per flow node in document order, with pool, lane, type, name and the names of its outgoing flows. |

`[FACT]` The encoding of CG-1 is the one of the bpmn-canvas codec "F1" (`BC:src/io/moddle-json.ts:33-37`,
`:300-303`, `:343-351`, `:132`, `:338-339`, `:182-193`); G0 and the frozen diagram-model specification call it
the F1 exchange shape and the pivot (R2, R11). `[RUN]` Both example files are fixed points of that codec at
`origin/main` (§6.7). `[JUDGMENT]` engram writes its own reader and writer for it; it does not import the codec.

**Live and foldable (D10).** Owner words: « Les diagrammes sont repliables pas statiques » (PLAN:62).
`[JUDGMENT]` Requirements that follow, identical for both variants:

| Id | Requirement |
|---|---|
| F-1 | The dossier embeds the semantic source. A picture is never the source of a diagram. |
| F-2 | What can fold is explicit in the source: the content of a `bpmn:SubProcess` is its `flowElements`; pools and lanes are participants and lane sets. Both variants keep that hierarchy. |
| F-3 | Fold state is presentation (§3.2, last note). It is never in a `bpmn@1` document; folding never changes the canonical source or its digest. Its initial value comes from the style config, its live value is view state of the renderer. `[FACT]` diagram-core does the same: `collapsed` is a field of a group of the view document, not of the semantic document (`EG:src/ontology-guardian/diagram-native-types.ts:76`). |
| F-4 | Folding and unfolding in the reader does not call engram again: the semantic XML is the same for every fold state (LY-8, §7.3). |

`[JUDGMENT]` A diagram that folds in the reader needs render code on the page; a build-time picture alone does
not meet D10. What is produced at build time and what runs in the page belongs to the decision dossier of the
design system on the render stack (PLAN:20, PLAN:65). "Static only for exports" is not an owner statement
(PLAN:63) and is not assumed here.

### 6.2 Variant A — diagram-core semantic document under `bpmn@1`

**What a dossier embeds:** a diagram-core semantic document whose `profileRefs` holds the admitted label of the
profile and nothing else.

`[RUN]` This section is executed (X-3, X-4, X-5, X-9, X-10): the complete document of each example and 1 189
generated documents were validated by `@sentropic/diagram-core` `0.7.0` and by the engram shape checker, and
mapped back to their tree. One fact about the label follows from the runs and concerns both variants (§2.1,
fact 8): diagram-core `0.7.0` runs the generated profile under the id `bpmn@2` and refuses it under the id
`bpmn@1`. Every byte quoted in this section was produced under `bpmn@2`.

`[FACT]` Document shape (`DS:packages/diagram-core/src/document.ts:131-142`; engram's transcription at
`EG:src/ontology-guardian/diagram-native-types.ts:21-34`, checker at `diagram-document-shape.ts:36-59`):

| Field | Form |
|---|---|
| `documentId` | a document reference, `document:<localId>` |
| `schemaVersion` | `{ major, minor }`; diagram-core `0.7.0` writes and accepts `{ major: 1, minor: 1 }` (`DS:…/document.ts:167`) |
| `revision` | a non-negative integer |
| `profileRefs` | array of profile ids |
| `typeDefinitions` | record of `{ id, profile, baseType, label?, attributes }` |
| `entities` | record keyed by reference of `{ id, profile, type, attributes }` |
| `relations` | record of `{ id, profile, type, endpoints: [{ role, target }], attributes }` |
| `ports` | record of `{ id, profile, type, owner, name, direction, attributes }` |
| `resources` | record of `{ id, uri, mediaType, contentHash, byteLength? }` |
| `extensions` | array of `{ namespace, schemaVersion, scope, validation, contentHash, source? }` |

A record refuses any other key; attribute values have the forms of §3.11.

`[JUDGMENT]` Mapping M-A between `T` and the document. It replaces the mapping of round 2, which placed some
elements in attribute values and relied on a collection the executor does not have (R2-B1).

| Id | Rule |
|---|---|
| M-A1 | One record per node of the tree, and no node inside an attribute value: K-1 and K-4 nodes in `entities`, K-2 nodes in `ports`, K-3 nodes in `relations` (§3.11). |
| M-A2 | Key and `id` of the record of a node that carries an id: `<kind>:<BPMN id>`, with kind `entity`, `port` or `relation`. A reference value carries the same prefixed form. S-5 makes every BPMN id a legal local id that starts with a letter. |
| M-A3 | Containment: every node except the root has exactly one relation record of the containment type of its slot. Key: `relation:0.<local id of the child>`. Ends: `parent`, `child`. Attribute `index`: the position of the child in its slot, from 0; 0 in a single-valued slot. The rule is the same for a child of any class. A port also carries the native `owner`, equal to its parent, and the native `name`, which holds its BPMN id; the BPMN `name` slot, when present, is the attribute `name`. |
| M-A4 | A value without id (K-4) is an entity record whose key is its address: `entity:0.<local id of its owner>.<slot name>.<index>`. `toTree` drops the key. A key that starts with a digit never collides with a BPMN id (S-5). |
| M-A5 | Scalar and enumeration slots are attributes. A reference slot whose usable targets are of one kind is a `reference` attribute, or a `collection` of references in the order of the slot. The two ends of a K-3 node are its `endpoints`, with roles `source` and `target`. |
| M-A6 | A reference slot whose usable targets are of several kinds: one relation record per item, of the type named by the slot id. Key: `relation:1.<local id of the holder>.<slot name>.<index>`. Ends: `holder`, `referent`. Attribute `index`. |
| M-A7 | `incoming` and `outgoing` are not stored. `toTree` rebuilds them by N-3, from the sequence flows in document order. |
| M-A8 | The root `bpmn:Definitions` is an entity record. `documentId` is `document:<id of the definitions>`; `schemaVersion` is `{ major: 1, minor: 1 }`; `revision` is `0` for a document produced by `fromTree`. `typeDefinitions` and `resources` are empty records and `extensions` is an empty array: `bpmn@1` has no extension (C-20). |
| M-A9 | Normal form of a document. (a) Keys as M-A2, M-A3, M-A4, M-A6. (b) The `index` values of the children of one parent and slot, and of the items of one holder and slot, are 0 to n−1 without gap or repeat. (c) Endpoints are listed in the order of the roles of the type: `parent`, `child`; `holder`, `referent`; `source`, `target`. The order carries no information (DC-7); it is fixed so that the bytes are determined. (d) Every record except the root has exactly one containment record; every record is reachable from the root by containment; the `owner` of a port is its containment parent. (e) The document holds no record other than those of M-A1, M-A3 and M-A6. |
| M-A10 | A document is valid under variant A when diagram-core `validateDocument` returns no diagnostic, M-A9 holds, and `toTree(D)` is valid under §4. The executor does not check M-A9 (b) and (d), nor the type of a port or relation child or referent (§3.11, second table): the engram validator does. |
| M-A11 | B-G (§7.4): `toTree(fromTree(T)) = T` for every valid `T`, and `fromTree(toTree(D)) = D` for every valid document `D`, on canonical bytes. |

**Executed on the two examples.** `[RUN]` X-3, X-10. Command, with the exports of diagram-core `0.7.0`:
`validateDocument(fromTree(T, id), { registry: createProfileRegistry([profile]), bindings: { schemaVersion: "1", rows: [bindingRowFor(profile, adapter)] } })`,
where `profile = generateProfile(id)`.

| | `example-neutral-as-is.json` | `example-neutral-to-be.json` |
|---|---|---|
| Records: entities, ports, relations | 27, 0, 49 | 49, 1, 99 |
| Relation records: containment, K-3, reference | 37, 11, 1 | 72, 23, 4 |
| Canonical bytes of the document (`serialiseDocument`), id `bpmn@2`; sha256 | 23 426; `edd2b62aab3dbbcf61a99ff35940c9c84831b5f73717e587aecef81177f3fed0` | 45 579; `ba7aafbfd75b3cb4305fb08d3648352b16d5bfa533c91e738872dc2d71af828a` |
| `validateProfile(profile, "scoped-constraints@1")`, id `bpmn@2` | `[]` | `[]` |
| **`validateDocument`, id `bpmn@2`, row `scoped-constraints@1`** | **`[]`** | **`[]`** |
| engram `checkSemanticShape` on the complete document | `null` (accepted) | `null` (accepted) |
| `toTree(fromTree(T)) = T`, RFC 8785 bytes | equal | equal |
| `fromTree(toTree(D)) = D`, canonical bytes | equal | equal |
| `validateDocument`, id `bpmn@1`, row `scoped-constraints@1` | refused, 1 diagnostic `type-definition-conflict`: "executor binding for bpmn@1 must use legacy-constraints@1, not scoped-constraints@1" | the same |
| `validateDocument`, id `bpmn@1`, row `legacy-constraints@1` | 82 diagnostics: `attribute-not-in-schema`, `reference-type-mismatch`, `endpoint-target-not-allowed` | 176 diagnostics, same codes |
| `validateDocument`, id `bpmn@1`, no table | refused, `type-definition-conflict`: "binding for bpmn@1 does not match the registered bytes" | the same |
| `validateDocument`, id `bpmn@2`, no table | refused, `type-definition-conflict`: "no executor binding row selects an adapter for profile bpmn@2" | the same |

The node counts agree with §6.7: 38 nodes are 27 entities and 11 K-3 relations, with 37 containment records for
the 37 nodes that are not the root; 73 nodes are 49 entities, 1 port and 23 K-3 relations, with 72 containment
records. The reference records are the ends of the data associations: one in the as-is file, four in the to-be
file. The digests are those of the scratch prototype; commit A2 regenerates the documents.

**Excerpt of `fromTree(as-is)`**: 12 of its 76 records, bytes as executed, re-indented. It is not a closed
document: it names records that are not shown.

```json
{
  "documentId": "document:Definitions_PurchaseRequest",
  "schemaVersion": { "major": 1, "minor": 1 },
  "revision": 0,
  "profileRefs": ["bpmn@2"],
  "typeDefinitions": {},
  "entities": {
    "entity:Definitions_PurchaseRequest": { "id": "entity:Definitions_PurchaseRequest", "profile": "bpmn@2", "type": "bpmn:Definitions",
      "attributes": { "name": { "kind": "text", "value": "Purchase request approval (as-is)" },
                      "targetNamespace": { "kind": "text", "value": "https://example.org/bpmn/neutral/purchase-request" },
                      "expressionLanguage": { "kind": "text", "value": "http://www.w3.org/1999/XPath" },
                      "typeLanguage": { "kind": "text", "value": "http://www.w3.org/2001/XMLSchema" },
                      "exporter": { "kind": "text", "value": "engram-neutral-corpus" },
                      "exporterVersion": { "kind": "text", "value": "1.0.0-draft.2" } } },
    "entity:Process_PurchaseRequest": { "id": "entity:Process_PurchaseRequest", "profile": "bpmn@2", "type": "bpmn:Process",
      "attributes": { "name": { "kind": "text", "value": "Purchase request approval" },
                      "isExecutable": { "kind": "boolean", "value": false } } },
    "entity:Documentation_Process": { "id": "entity:Documentation_Process", "profile": "bpmn@2", "type": "bpmn:Documentation",
      "attributes": { "text": { "kind": "text", "value": "Current state: paper request form, approval by the line manager, manual re-keying of the approved request by purchasing." },
                      "textFormat": { "kind": "text", "value": "text/plain" } } },
    "entity:Lane_Manager": { "id": "entity:Lane_Manager", "profile": "bpmn@2", "type": "bpmn:Lane",
      "attributes": { "name": { "kind": "text", "value": "Line manager" },
                      "flowNodeRef": { "kind": "collection", "items": [
                        { "kind": "reference", "value": "entity:Task_ReviewRequest" },
                        { "kind": "reference", "value": "entity:Gateway_Approved" } ] } } },
    "entity:Gateway_Approved": { "id": "entity:Gateway_Approved", "profile": "bpmn@2", "type": "bpmn:ExclusiveGateway",
      "attributes": { "name": { "kind": "text", "value": "Approved?" },
                      "gatewayDirection": { "kind": "enum", "value": "Diverging" },
                      "default": { "kind": "reference", "value": "relation:Flow_Approved_No" } } },
    "entity:Expression_Approved": { "id": "entity:Expression_Approved", "profile": "bpmn@2", "type": "bpmn:Expression",
      "attributes": { "body": { "kind": "text", "value": "The line manager approves the request" } } }
  },
  "relations": {
    "relation:0.Process_PurchaseRequest": { "id": "relation:0.Process_PurchaseRequest", "profile": "bpmn@2", "type": "bpmn:Definitions.rootElements",
      "endpoints": [ { "role": "parent", "target": "entity:Definitions_PurchaseRequest" },
                     { "role": "child", "target": "entity:Process_PurchaseRequest" } ],
      "attributes": { "index": { "kind": "quantity", "value": 1, "unit": "unit" } } },
    "relation:0.Documentation_Process": { "id": "relation:0.Documentation_Process", "profile": "bpmn@2", "type": "bpmn:BaseElement.documentation",
      "endpoints": [ { "role": "parent", "target": "entity:Process_PurchaseRequest" },
                     { "role": "child", "target": "entity:Documentation_Process" } ],
      "attributes": { "index": { "kind": "quantity", "value": 0, "unit": "unit" } } },
    "relation:0.Gateway_Approved": { "id": "relation:0.Gateway_Approved", "profile": "bpmn@2", "type": "bpmn:Process.flowElements",
      "endpoints": [ { "role": "parent", "target": "entity:Process_PurchaseRequest" },
                     { "role": "child", "target": "entity:Gateway_Approved" } ],
      "attributes": { "index": { "kind": "quantity", "value": 3, "unit": "unit" } } },
    "relation:Flow_Approved_Yes": { "id": "relation:Flow_Approved_Yes", "profile": "bpmn@2", "type": "bpmn:SequenceFlow",
      "endpoints": [ { "role": "source", "target": "entity:Gateway_Approved" },
                     { "role": "target", "target": "entity:Task_RekeyOrder" } ],
      "attributes": { "name": { "kind": "text", "value": "Yes" } } },
    "relation:0.Flow_Approved_Yes": { "id": "relation:0.Flow_Approved_Yes", "profile": "bpmn@2", "type": "bpmn:Process.flowElements",
      "endpoints": [ { "role": "parent", "target": "entity:Process_PurchaseRequest" },
                     { "role": "child", "target": "relation:Flow_Approved_Yes" } ],
      "attributes": { "index": { "kind": "quantity", "value": 14, "unit": "unit" } } },
    "relation:0.Expression_Approved": { "id": "relation:0.Expression_Approved", "profile": "bpmn@2", "type": "bpmn:SequenceFlow.conditionExpression",
      "endpoints": [ { "role": "parent", "target": "relation:Flow_Approved_Yes" },
                     { "role": "child", "target": "entity:Expression_Approved" } ],
      "attributes": { "index": { "kind": "quantity", "value": 0, "unit": "unit" } } }
  },
  "ports": {},
  "resources": {},
  "extensions": []
}
```

What the excerpt shows: the root record and one `bpmn:Definitions.rootElements` record (R2-m1); the
documentation of the process as an entity with its containment record, where round 2 had a collection of struct;
a sequence flow as a child of `flowElements` and as the parent of its condition, a relation at both ends of a
containment record (DC-2, DC-8); a many-valued reference of one kind as an ordered collection; a reference to a
relation (`default`).

**Excerpt of `fromTree(to-be)`**: the data input port and one data association, 5 of its 149 records.

```json
{
  "ports": {
    "port:DataInput_Request": { "id": "port:DataInput_Request", "profile": "bpmn@2", "type": "bpmn:DataInput",
      "owner": "entity:IoSpecification_DetermineRoute", "name": "DataInput_Request", "direction": "in",
      "attributes": { "name": { "kind": "text", "value": "Purchase request" },
                      "isCollection": { "kind": "boolean", "value": false } } }
  },
  "entities": {
    "entity:DataInputAssociation_Request": { "id": "entity:DataInputAssociation_Request", "profile": "bpmn@2", "type": "bpmn:DataInputAssociation",
      "attributes": {} }
  },
  "relations": {
    "relation:0.DataInput_Request": { "id": "relation:0.DataInput_Request", "profile": "bpmn@2", "type": "bpmn:InputOutputSpecification.dataInputs",
      "endpoints": [ { "role": "parent", "target": "entity:IoSpecification_DetermineRoute" },
                     { "role": "child", "target": "port:DataInput_Request" } ],
      "attributes": { "index": { "kind": "quantity", "value": 0, "unit": "unit" } } },
    "relation:1.DataInputAssociation_Request.sourceRef.0": { "id": "relation:1.DataInputAssociation_Request.sourceRef.0", "profile": "bpmn@2", "type": "bpmn:DataAssociation.sourceRef",
      "endpoints": [ { "role": "holder", "target": "entity:DataInputAssociation_Request" },
                     { "role": "referent", "target": "entity:DataObjectReference_Request" } ],
      "attributes": { "index": { "kind": "quantity", "value": 0, "unit": "unit" } } },
    "relation:1.DataInputAssociation_Request.targetRef.0": { "id": "relation:1.DataInputAssociation_Request.targetRef.0", "profile": "bpmn@2", "type": "bpmn:DataAssociation.targetRef",
      "endpoints": [ { "role": "holder", "target": "entity:DataInputAssociation_Request" },
                     { "role": "referent", "target": "port:DataInput_Request" } ],
      "attributes": { "index": { "kind": "quantity", "value": 0, "unit": "unit" } } }
  }
}
```

Here one slot, `sourceRef`, points to an entity and its sibling `targetRef` to a port: the two kinds a
reference attribute cannot name together (DC-6).

**Executed on generated documents.** `[RUN]` X-4, X-9. The two examples do not hold every type. 1 081 trees,
one per cell of the slot matrix of §7.5 and one per (reference slot of several kinds, holder type, target
kind), then 108 trees that hold every slot of one type at once, were mapped, validated and mapped back:
`validateDocument` returns `[]` on all 1 189, and both identities of M-A11 hold on all. Every concrete entity
type, both port types and all 96 relation types are instantiated at least once. The 27 kind-targeted trees give
each of `bpmn:Lane.partitionElementRef`, `bpmn:Relationship.source` and `.target`, and both ends of
`bpmn:Association`, a target of each of the three kinds, and each end of a data association and each of the two
loop data references a target of each of their two kinds.

`[JUDGMENT]` Integrity under A: the digest of the document is the sha256 of its RFC 8785 canonical JSON, with
the canonicaliser engram already pins (R5). No field of bpmn-canvas is involved.

### 6.3 Variant B — bpmn-canvas `DocumentEnvelope` version `"1"`

**What a dossier embeds:** the envelope below, whose `tree` is the tree `T` of CG-1.

`[FACT]` Shape on `origin/main`: `IdentityPin` at `BC:src/profile/envelope.ts:7`, `ProfileIdentity` at `:8-11`,
`DocumentEnvelope` at `:12-15`. Lines 1 to 58 of that file are the same in the working tree; one block at line 59
grew from 13 to 26 lines, so everything after it is 13 lines lower than in round 1.

```
{
  "documentVersion": "1",
  "profileIdentity": { "mechanismVersion", "schemaVersion", "profile", "version", "sha256",
                       "base": { "id", "version", "sha256" },
                       "descriptors": [ { "id", "version", "sha256" } ] },
  "tree": { "$type": "bpmn:Definitions", ... },
  "bindings": [ { "ownerId", "role", "targetId" } ],
  "semanticRevision": "<sha256 hex>"
}
```

- `[FACT]` `semanticRevision` is the sha256 of the RFC 8785 canonical JSON of
  `{ tree, profileIdentity, bindings }` with bindings sorted (`BC:src/profile/envelope.ts:16-24`,
  `BC:src/profile/canonical.ts:19-23`, `:71-74`).
- `[FACT]` `validateEnvelope` (`envelope.ts:45-83`) refuses a `null` anywhere (`:52-56`), bindings that are not
  sorted or not valid (`:59-60`, `:80`), a root that is not `bpmn:Definitions` (`:64`), a tree that still holds
  presentation (`:74-78`) and a revision that does not match (`:81`). `targetNamespace` and `exporterVersion`
  are required only when the compiled profile admits these scalars (`:62-73`). The projection it compares with
  refuses every member that is not a declared scalar, containment or reference, `$attrs` included (`:119-120`).
- `[FACT]` Validation against a compiled profile (`BC:src/profile/validate.ts:60-132`) no longer compares the two
  identities at one line, as the working tree does (`validate.ts:66` at `05f73788`). On `origin/main` an ordered
  compatibility preflight decides (`validate.ts:68-83`, `BC:src/profile/compatibility.ts:38-76`): a
  `documentVersion` other than `"1"` is refused with `document-version-unsupported` (`:43`); a missing version
  or identity with `profile-metadata-missing` (`:44`); another profile or another major with
  `profile-major-mismatch` (`:65`); the same version with another digest with `profile-digest-mismatch`
  (`:66`); another minor or patch with a migration or downgrade code (`:68-73`); any remaining difference is
  refused (`:74`). This is how an unknown version is refused. A revision that does not match gives
  `profile-schema` (`validate.ts:84`).
- `[FACT]` A reference that resolves to nothing is collected as an adapter finding `reference-dangling`, level
  `error` (`validate.ts:85-88`, `:106-114`); it refuses under the readiness policy `draft` and is reported under
  `accept` (`:118-124`).
- `[JUDGMENT]` For `bpmn@1`: `bindings` is `[]`; `profileIdentity` is the identity of a neutral profile that
  bpmn-canvas would compile and publish for `bpmn@1`, written `{ profile: "bpmn", version: "1.x.y" }` with a
  three-part version. No such published identity was found (SG-3), so no envelope can be sealed today: a
  sealed document needs the profile digest and the revision digest. Tools seal; authors write trees.
- `[JUDGMENT]` The diagram-core view (entities, ports, relations) is then a derived projection, computed by
  M-A for queries, for comparison and for the bijection receipt, never authored and never stored in a dossier.
  It is registered under the id the executor runs (§2.1, fact 8), whatever the envelope names.

### 6.4 Side by side

| Dimension | Variant A — diagram-core document | Variant B — `DocumentEnvelope` v1 |
|---|---|---|
| **I-9** (`G0:82`): "No second diagram metamodel: diagram-core types remain the single shape; the guardian references both admitted profile shapes through explicit, versioned adapters and invents no third shape" | The embedded instance has the shape that `generic@2`, `archimate@2`, `uml@2` and `archi@1` use. No exception to record. REV Section B: compliant. | **The reviewer finds that B contradicts I-9** (REV B-2 (1), Section B). Its evidence: (1) the text of I-9, and G0 §1.2, which names the design-system meta-model (`SemanticDocument`, `ViewDocument`) as the reference for diagram semantics; (2) B makes a bpmn-canvas `DocumentEnvelope` the canonical instance in Focus and in engram, and turns the diagram-core document into an unauthored projection: a second diagram document shape; (3) the seal embeds the `ProfileIdentity` and the `SupportBinding[]` of bpmn-canvas, which the review also reads as a breach of neutrality I-4. If the owner elects B, the review asks for an explicit recorded amendment of I-9 and of G0 §1.2. |
| What the author checked of that finding, `[FACT]` | I-9 reads as quoted (`G0:82`). G0 §1.2 reads: "The DS meta-model (SemanticDocument, ViewDocument, nominal references, transactional commands, versioned migration) is the reference for diagram semantics" (`G0:131`, repeated at `G0:133`). `M3:58`: "The complete model is SemanticDocument / ViewDocument across generic, archimate, bpmn and uml." | I-4 reads: "engram depends on no host; ontology contracts are data-only contracts with injected ports and import no graphology, coordination, identity, design-system or model-routing library" (`G0:77`). `G0:96` classes the "F1 exchange shape" among the BPMN mechanism artifacts; it does not name the envelope, whose source file is one of the bpmn-canvas files G0 pins (`G0:27`). I-9 and §1.2 are written about profile shapes and the reference for diagram semantics; neither names the format a dossier embeds. That reading is the review's and the decision is the owner's. |
| What the binding sources say about the tree, `[FACT]` | "No second semantic model: the authoritative exchanged model is F1 JSON; `DiagramState` is its bijective typed image (T1/T2). Two representations of the same information, proven equal, are not two divergent implementations" (`COV:697-699`). | "F1 moddle JSON is the pivot. XML stays at test/exchange edges" (`M3:318`). Owner rule recorded in the pinned design A′, relayed there by a conductor: « un seul modèle JSON moddle de bout en bout, XML seulement en sortie » (`COV:42-44`). These passages speak of the bare tree, not of the bpmn-canvas envelope around it. |
| **h2a need 1** (ADD:2): one versioned envelope, schema id `bpmn@1`, version validated before the build, unknown version refused | The document is the envelope. It carries the version of its shape, `schemaVersion: { major, minor }`, and the schema id and major of the profile in `profileRefs`. h2a accepts exactly the admitted label of §2.1 and the pinned shape major, and refuses anything else. `[RUN]` The label the executor runs today is `bpmn@2`: a document under `bpmn@1` does not validate on diagram-core `0.7.0` (§2.1, fact 8). | `documentVersion` plus `profileIdentity.profile` and `.version`. h2a accepts `"1"`, `"bpmn"` and major `1`, and refuses anything else. The literal `bpmn@1` is not in the envelope: it is derived from two fields. Checking `semanticRevision` needs the canonicaliser, in h2a or in the bridge. |
| **h2a need 2** (ADD:3): the design-system bridge accepts that same envelope, no conversion in h2a | Native input of the bridge, which depends on diagram-core 0.6.1 (PLAN:17). BPMN scene support in the bridge is still to come (PLAN:17), in both variants. The bridge itself was not read (SG-20). | The bridge needs a second input path for a document that is not a diagram-core document, or converts it internally. No conversion in h2a, but a conversion exists in the design system. |
| **h2a need 3** (ADD:4): one canonical source in the dossier, never two | The document. The tree, the XML and the DI are derived at render time and not stored. | The envelope. The diagram-core projection, the XML and the DI are derived and not stored. |
| **Live and foldable** (D10) | F-1 to F-4 hold. Hierarchy is carried by relation records of `tree` hierarchies, which is what the design-system views fold over (`EG:spec/SPEC_ENGRAM_PROFILE_VIEW_MECHANISM.md:1224`); fold state is `collapsed` on a group of the view document, not in the semantic document (`EG:src/ontology-guardian/diagram-native-types.ts:76`). `[FACT]` In diagram-core `0.7.0` a fold group binds only an entity type with the container capability or `foldable: true` (DC-11): the profile must set one of them on the types that fold (Q-DS-1). Read, not executed. | F-1 to F-4 hold. Hierarchy is the nesting of the tree. A reader that folds through the design system still needs the projection of M-A, with the same flags (DC-11). |
| **Executed in round 3** | `[RUN]` The generated profile, the complete document of each example and 1 189 generated documents: no diagnostic from diagram-core `0.7.0`; both directions of the mapping exact (§6.2). Under the id `bpmn@2`. | `[RUN]` The tree an envelope would hold: fixed point of the bpmn-canvas codec of `origin/main`, lowering, schema validation, round trip (§6.7, §7.5). No envelope was sealed, since no published identity exists (SG-3): `validateEnvelope` and the compatibility preflight were read, not executed. |
| **Design-system engine replacing bpmn-js** (PLAN:20, PLAN:65, decision pending) | The dossier holds the design-system common format. Replacing bpmn-js changes no stored document; the lowering and `./layout` remain as the path to BPMN XML interchange and to the bijection proof. ADD:15, written under the cancelled ruling, describes this chain; it is quoted here only as a description of variant A. | The dossier holds a bpmn-canvas format. An engine that replaces bpmn-js keeps a reader of `DocumentEnvelope` v1, or the stored dossiers are migrated. The tree itself is plain BPMN 2.0 semantics and does not depend on bpmn-js; `profileIdentity` and `bindings` depend on the bpmn-canvas profile mechanism. |
| **Coupling** | No field of bpmn-canvas in the canonical source. The stored form depends on the binding of §3.11: executed on diagram-core `0.7.0`, with names and a classification the design system must still confirm (Q-DS-1, Q-DS-5); on a binding row for the scoped adapter (DC-1); and on the label exit of §2.1, which fixes the id in `profileRefs`. | The seal depends on a profile compiled and published by bpmn-canvas, and on its compatibility matrix (§6.3). The label exit of §2.1 still matters for the diagram-core projection that the bijection receipt needs. |
| **Fit with the 26/11 split** | Lowering = `toTree`, then write. One more step, inside engram. | Lowering writes the tree directly. The reason round 1 gave for the envelope (bpmn-canvas lowers it without translation) no longer applies: engram lowers. |
| **Fidelity and authoring** | Needs M-A and its proof B-G, which the bijection receipt needs in both variants (R14). Verbose: one record per node and one containment record per contained node, typed attributes. `[RUN]` The as-is example is 76 records and 23 426 canonical bytes, for a tree of 38 nodes and 5 878 canonical bytes. Uniform with the other diagram profiles. | One to one with the metamodel. Concise tree, as the example files show. A sealed envelope cannot be written by hand. |
| **Cost for engram** (§9) | Common commits, plus A1 and A2: about 0.25 build day. | Common commits, plus B1 to B3: about 0.25 to 0.5 build day, plus the amendment of I-9 and G0 §1.2, plus a dependency on a bpmn-canvas publication. |
| **Cost elsewhere** | Design system: resolve the skeleton id (§2.1); answer Q-DS-1, Q-DS-5 and Q-DS-6; a binding row for the generated profile (DC-1); BPMN scene support on diagram-core documents, with fold on container or foldable types (DC-11). h2a: validate `schemaVersion` and `profileRefs`. bpmn-canvas: `./layout` on semantic XML (needed in both variants). | Design system: second input path or conversion in the bridge; the skeleton id (§2.1), a binding row and the answers to Q-DS-1 and Q-DS-5 for the projection that the bijection receipt needs. bpmn-canvas: compile and publish the neutral identity, keep envelope v1 stable, and `./layout`. h2a: validate three fields, possibly the revision. Owner: record the amendment. |

`[REVIEW]` Section B also describes a variant B′, the bare tree with an external G0 `Pin` and no envelope, and
ranks it above B if a tree is preferred; it needs the same exception to I-9. It is not one of the two variants
put to the owner (PLAN:64) and is not developed here. The passages of `M3` and `COV` quoted above are about
that bare tree.

### 6.5 Decision status

**Owner decision pending** (Q-OWN-0). Until it is recorded:

- not blocked: every common commit of §9.1 (pins, tables, generator, catalog draft, tree validator, lowering,
  parse-back, round trip, the mapping M-A and B-G, rules, corpus of trees, `bpmn-bijection` receipt);
- waiting: the commits of §9.2 or of §9.3; the final form of the two example files; the `source` field of the
  h2a schema; step A-7 (§8.4);
- unchanged: h2a wires nothing before the owner's decisions on the render stack and on bpmn-js (ADD:6,
  PLAN:20).

### 6.6 Requirements on the Focus node (schema owned by h2a)

`[FACT]` Today the Focus model knows `DiagramSyntax = "mermaid" | "plantuml"`
(`H2A:packages/focus/src/model.ts:30`) and a `DiagramNode` with `kind`, `syntax`, a string `source` and `alt`
(`:99-104`). PLAN:28 proposes `diagramType: "bpmn"`, a canonical `source` and an optional `config`.

`[JUDGMENT]` What engram asks of that node:

| Field (name at h2a's discretion) | Requirement |
|---|---|
| schema label | `bpmn@1` (or the label of §2.1) once admitted; `bpmn@1-draft` before. A builder refuses any other label or version (ADD:2, PLAN:30). Read from `profileRefs` and `schemaVersion` under A, from `documentVersion` and `profileIdentity` under B. |
| `source` | Under A: the diagram-core document. Under B: the sealed envelope, and the bare tree as long as no identity is published. Never XML, never DI, never a picture, never a tenant-specific document. |
| `config` | Optional reference to a style config or theme id (§5.2). Never inline tokens that carry a brand (PLAN:28). |
| build | Validate (§4), lower with engram (§7.2), add DI with bpmn-canvas `./layout` (§7.3), render through the pinned design-system bridge (PLAN:17, PLAN:29). The build runs in a Node child process without a browser (PLAN:24). The diagram the reader gets is live and foldable (D10). |
| fallback | The table of CG-5. |

### 6.7 Neutral examples

Two files, a neutral purchase-request approval, no client content:

| File | Content |
|---|---|
| `example-neutral-as-is.json` | Paper form, review by the line manager, manual re-keying by purchasing, order sent to a supplier pool. |
| `example-neutral-to-be.json` | Portal submission, rule-based routing, approval sub-process with a non-interrupting timer, automatic order creation in parallel with a notification. |

**Format of the files.** Each file is the semantic tree `T` of CG-1 in normal form: the content both variants
share. Under B it is the value of `tree`; under A it is the image of the document by `toTree`. A file is
neither a variant-A document nor a sealed envelope: those are generated once the format is decided (commits A2
or B3), from these trees.

**State of the files.** `exporterVersion` is `1.0.0-draft.2` in both (m-2). In the to-be file the condition of
`Flow_NeedsApproval_Yes` is a `bpmn:FormalExpression` (m-3); the condition of `Flow_Approved_Yes` stays a plain
`bpmn:Expression` in both files, so that both cases of W-5 are exercised. Elements that persist keep their id
(N-5), for instance: the pools, `Lane_Requester` and `Lane_Manager`, the start event, `Task_ReviewRequest`
(moved into a sub-process), `Gateway_Approved`, `Task_SendOrder` (moved to another lane), the two message flows.
`Flow_Approved_Yes` keeps its id with a new target. `[RUN]` X-12. 28 ids are common to the two files and none
changes type. Neither the verification pass nor round 3 changed a byte of either file.

**Verification status.** `[RUN]` X-3, X-10, X-12. Every row was executed again in round 3 on the same bytes, with
prototypes written again from this file, and gives the result of the verification pass. The rows of variant A
are new. One row was not run again and is marked.

| | `example-neutral-as-is.json` | `example-neutral-to-be.json` |
|---|---|---|
| sha256 of the file | `18cb94d92d8d2f34c60971b307a0582999a2b6ba83b63e9b8b08b1c1f04f18f4` | `3a7cb62dab4e36465eff00314e82f4e1a54a6c885ae8f3646ad57f7134a6eeee` |
| Bytes; sha256 of the RFC 8785 canonical JSON | 9 394; `510bedbfafede13d314906b0ecff48c42f0d924002af7b826ab798db4d6eca36` | 18 613; `7944763e37fdfd038be963ea05acde94b236bb7c21d99b681a775d3f2b3b9fc8` |
| Typed nodes; sequence flows | 38; 8 | 73; 20 |
| Neutrality scan (client terms of the plan), on the two files and on this file (X-13) | no hit | no hit |
| Structural and normal-form rules S-1 to S-9, S-11, N-1, N-2, N-7, and the type part of C-01, scratch checker of round 3 | no finding | no finding |
| N-3, by `toTree(fromTree(T)) = T` | holds | holds |
| `[RUN, 27/11]` C-02, C-03, C-05, C-07 (a, b, c), C-08, C-10, C-17, scratch checker of the verification pass | no finding | no finding |
| bpmn-canvas codec of `origin/main`: `hydrate` then `project` returns the same canonical bytes | yes | yes |
| bpmn-canvas serialiser, options `{ format: true, preamble: true }` | no diagnostic, 6 111 bytes | no diagnostic, 12 299 bytes |
| The 25 rules of §4.3 with bpmnlint `11.15.0`, C-14 included | no finding | no finding |
| Lowering by the scratch writer of W-1 to W-7: bytes, sha256 | 6 618; `7b1ab203c01ed328b065a4c7d764a17dd7b508ce558f25f548914727f48df6d4` | 13 213; `a3e3cb646ec3075f16987575812123074c591a4576f2fde889542f69142bcfec` |
| Lowered XML against the OMG schema (xmllint-wasm `5.3.0`) | valid | valid |
| Round trip of §7.5 | fails without NX, exact with NX | fails without NX, exact with NX |
| Variant-A document by M-A, id `bpmn@2` (§6.2): records | 76: 27 entities, 0 ports, 49 relations | 149: 49 entities, 1 port, 99 relations |
| diagram-core `0.7.0` `validateDocument`, scoped row | `[]` | `[]` |
| engram `checkSemanticShape` on that document | accepted | accepted |
| B-G, both directions | exact | exact |

Coverage of the pair, `[RUN, 27/11]` counted on the files, whose bytes have not changed:

| Construct | as-is | to-be |
|---|---|---|
| Two pools, one black-box | yes | yes |
| Lanes | 3 | 3 (one replaced) |
| Tasks | manual ×2, user, send | user ×2, business rule, service ×3, send |
| Sub-process with nested flow | — | yes |
| Events | start, end ×2, intermediate catch (message) | start ×2, end ×4, intermediate catch (message), boundary (timer, non-interrupting) |
| Gateways | exclusive with default and condition | exclusive ×3 (two splits, one merge), parallel split and join |
| Sequence flows | 8 | 20 |
| Message flows and messages | 2 / 2 | 2 / 2 |
| Expressions | one `bpmn:Expression` condition | one `bpmn:Expression` condition, one `bpmn:FormalExpression` condition, one `bpmn:FormalExpression` timer duration |
| Data object and reference, output association | yes | yes (two data objects) |
| Data input port, IO specification, input association | — | yes |
| Text annotation and association | yes | yes |
| Documentation | yes | yes |

`not covered` by the pair, added in commit L3b: call activity, event sub-process, receive and script tasks,
intermediate throw event, inclusive and event-based gateways, complex gateway (negative case), the eight other
event definitions, data store, group, loop markers, nested lanes, transaction, ad-hoc sub-process.

---

## 7. Lowering (engram), layout (bpmn-canvas) and round trip (engram)

### 7.1 What exists in bpmn-canvas

`[FACT]` `origin/main` is `0477e92d` (§0.2). It and the working branch (`05f73788`) have diverged from their
common ancestor `fea609ab`: five commits on one side, thirty-nine on the other. In content, `origin/main` holds
what the branch holds and more: under `src/`, 37 files differ, 9 762 lines added and 96 removed; in the whole
tree 2 233 files differ, 2 148 of them under `tests/`. The review's "40 files and about 9 800 added lines" is
the `src/` figure. Files added on `origin/main` include `completion.ts`, `normalize.ts`, `import.ts`,
`lot4-export.ts`, `lot4-layout.ts`, `lot4-render.ts`, `lot5-canvas.ts` and `native-canvas.ts`.

Every row below is `[FACT]`, read with `git show origin/main:<path>`.

| Topic | State on `origin/main` |
|---|---|
| Entry points | `./io`, `./layout`, `./profile` (`BC:package.json:49-52`, `:54-57`, `:67-70`) |
| Codec exports | `./io` exports `hydrate`, `project`, `projectWithDiagnostics`, `parseF1Xml` (`BC:src/io/index.ts:158`), `canonicalJsonBytes` (`:169`), `serializeBpmn`, `serializeBpmnWithDiagnostics` (`:184`). `[RUN]` `hydrate`, `project`, `parseF1Xml` and `serializeBpmnWithDiagnostics` were called in the verification pass and again in round 3 (§7.5, X-12). SG-10 of round 1 is closed. |
| `./profile` | `BC:src/profile/index.ts` has 24 lines; it exports `semanticRevision` and the types `DocumentEnvelope`, `ProfileIdentity` (`:8-9`), `validate` (`:12`), `complete` (`:18`), `normalize` (`:19`), `createNativeProfileCanvas` (`:21`), `resolveTheme` (`:23`), `mapExport`, `prepareExport`, `serializePrepared` (`:24`) |
| `./layout` | "Pure swimlane layout, with no modeler and no DOM in `layoutProcess`. `parseProcesses` reads a BPMN document and needs a DOM (a browser, or jsdom)" (`BC:src/layout/index.ts:1-8`). `parseProcesses` throws without `DOMParser` (`BC:src/internal/processModel.ts:36`). The on-demand layout states: "Existing DI is moved, DI is never generated" (`BC:src/internal/layout/autoLayout.ts:4`). |
| Canvas and DI | "The BPMN XML is authoritative. The canvas never generates DI, never lays out on import" (`BC:README.md:43-44`); a document without `BPMNDiagram` gives the state `error` with `missing-di` (`:86`); `renderDiagrams` "needs a browser DOM" (`:236-237`) |
| Pinned dependencies | bpmn-auto-layout `1.3.0`, bpmn-js `~18.30.1`, bpmn-moddle `10.3.1`, bpmnlint `11.15.0`, saxen `11.2.0` (`BC:package.json:98-103`); dev: jsdom `^25.0.1` (`:113`), xmllint-wasm `^5.3.0` (`:119`) |
| What its writer emits | `[RUN, 27/11]` The serialiser, which calls the bpmn-moddle writer (`BC:src/io/serialize-bpmn.ts:31-46`, call at `:41`), omits every attribute whose value equals the descriptor default (`parallelMultiple="false"`, `startQuantity="1"`, the two language attributes). The engram writer writes every slot the tree holds. Both outputs parse back to the same tree, because the projection writes defaults explicitly (N-1). |

`[JUDGMENT]` Consequence: adding DI to a schema-valid semantic XML that has none, in Node, is a deliverable that
bpmn-canvas still has to build (PLAN:16, PLAN:24). engram needs nothing from bpmn-canvas to build and test
§7.2, §7.4 (except B-L) and §7.5.

### 7.2 engram: `lowerToSemanticXml`

`[JUDGMENT]` One pure function: `lowerToSemanticXml(document) → { xml, diagnostics }`. `document` is the
canonical instance of the elected variant; the function reaches the tree `T` (CG-3) and writes it. It has no
style, theme or overlay parameter (P-1).

| Id | Requirement |
|---|---|
| L-1 | Total on every valid `bpmn@1` document, tiers `core` and `extended`. An invalid document is refused with a typed code and nothing is written. `[RUN]` X-7, X-9: every usable type, with every slot and every child type, was lowered. |
| L-2 | Semantic preservation: ids, types, slots and array order are written unchanged. Nothing semantic is added, dropped, renamed or re-identified. |
| L-3 | No DI and no extension: no `bpmndi`, `dc` or `di` element or namespace, no `extensionElements`, no foreign attribute. |
| L-4 | Deterministic: the same tree gives the same bytes (W-7). |
| L-5 | The output validates against the pinned OMG `BPMN20.xsd`, which includes `Semantic.xsd`. Checked in tests only (B-X). |
| L-6 | Node/TS, no DOM, no network, no npm runtime dependency: the function reads the vendored descriptor bytes and generated tables, nothing else. |
| L-7 | `diagnostics` carries the `warn` findings of §4.3. It never changes the XML. |

Writer rules. `[FACT]` The descriptor facts they use: `isAttr` (`MD:bpmn.json:15`), `isBody` (`:541`),
`xml.serialize` with the values `"xsi:type"` (`:2706-2708`) and `"property"` (`:1695-1697`), `tagAlias` and
`typePrefix` (`:2953-2956`). `[RUN]` 15 slots have `"xsi:type"` and 6 have `"property"`; no slot is both
`isAttr` and `isMany`. `[JUDGMENT]` The rules:

| Id | Rule |
|---|---|
| W-1 | Document: the XML declaration, then the root `bpmn:definitions`. Namespace declarations, on the root only, before every other attribute: `xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"` always; `xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"` if and only if W-5 writes at least one `xsi:type`. No default namespace, no other declaration. |
| W-2 | Tag of a contained element: **the slot name** when (i) the slot has `xml.serialize` equal to `"property"` or `"xsi:type"` in the descriptor, or (ii) the schema type of the owner declares a local element of that name; **otherwise the type name** of the child with its first letter in lower case. Always with the prefix `bpmn:`. Case (ii) is a table derived from the schema, below. |
| W-3 | Attributes: `xsi:type` first when W-5 applies, then the slots with `isAttr` in G-10 order. Every such slot the tree holds is written, a value equal to the descriptor default included. A reference with `isAttr` writes the target id. |
| W-4 | Children: the other slots, in the order of the content model of the schema type of the owner, base types first. A child written under a slot name takes the position of the element of that name. A child written under a type name takes the position of the reference to its element, or to the head of the substitution group of its element (table generated from the schema in commit L1b). Two slots at the same position keep G-10 order. Items of one slot keep the array order. A reference without `isAttr` is a child element named by the slot whose text is the target id. A scalar without `isAttr` is a child element named by the slot, with text. The `isBody` slot is the text of its element. A slot for which the schema type has no position is an error: it cannot happen for a valid document (§3.8). |
| W-5 | `xsi:type="bpmn:t<TypeName>"` on a child written under its slot name, if and only if the slot has `xml.serialize = "xsi:type"` and the `$type` of the child differs from the declared type of the slot. A slot written under its name without that flag admits one usable child type, its declared type, and never needs the attribute: `[RUN]` X-2, true of the ten such slots. |
| W-6 | Nothing else is written: no comment, no processing instruction, no DI, no extension. |
| W-7 | Bytes: UTF-8 without BOM. The declaration is exactly `<?xml version="1.0" encoding="UTF-8"?>` followed by a line feed. Line feed only, two-space indentation, one final line feed. An element without child and without text is one empty-element tag, with one space before `/>`. An element that has text is written on one line, its children first and without white space between them, then the text. Attributes are separated by one space and quoted with `"`. Booleans are `true` and `false`; integers are decimal, without sign for zero and positive values and without leading zero. Escaping: `&`, `<`, `>` in text; the same plus `"` in attributes; tab, line feed and carriage return in attribute values and carriage return in text are written as character references. No CDATA section. |

`[RUN]` X-2, X-7, X-8. **Slots written under their name.** 85 containment slots are held by a usable type. 25
are written under the slot name: the 21 that the descriptor flags (15 with `xsi:type`, 6 with `property`), and
four that it does not flag and that the schema declares as local elements:

| Slot | `MD:bpmn.json` | Local element in the schema |
|---|---|---|
| `bpmn:CorrelationPropertyRetrievalExpression.messagePath` | 1750-1751 | `XSD:Semantic.xsd:418`, type `tFormalExpression` |
| `bpmn:CorrelationPropertyBinding.dataPath` | 1768-1769 | `XSD:Semantic.xsd:406`, type `tFormalExpression` |
| `bpmn:ComplexBehaviorDefinition.condition` | 2664-2665 | `XSD:Semantic.xsd:304`, type `tFormalExpression` |
| `bpmn:ComplexBehaviorDefinition.event` | 2668-2669 | `XSD:Semantic.xsd:305`, type `tImplicitThrowEvent` |

The W-2 of round 2 had case (i) only. It wrote these four under the type name, as the bpmn-moddle writer does.
Each of the four was written in both forms (X-8): under the type name, `<bpmn:formalExpression>` or
`<bpmn:implicitThrowEvent>`, the document is schema-invalid ("This element is not expected"); under the slot
name it is valid and the reader puts the child in the right slot with the right type. The
other 60 containment slots are written under the type name of the child; for 16 of them that name is also the
slot name (`documentation`, `dataState`, `assignment`, …). Commit L1b derives the table of case (ii) from the
schema and fails if it is not these four, and checks that each of the 21 flagged slots has an element of its
name in the schema.

`[RUN]` X-7, X-9. With these rules every one of the 1 054 cells and of the 108 full instances is schema-valid
and read back exactly. Round 2 had closed two other gaps found by building the writer: W-7 fixed neither the
empty-element form nor the scalar formats, without which L-4 is not defined; W-4 named no tie-break. The case
round 2 left unexercised, an element that has both children and text, is executed (§7.5).

Illustration, from the to-be example. `[RUN]` Output of the scratch writer; it is byte-identical to the hand
derivation of round 2, indentation apart.

```xml
<bpmn:boundaryEvent id="Event_ApprovalOverdue" name="Two days elapsed" parallelMultiple="false" cancelActivity="false" attachedToRef="SubProcess_Approval">
  <bpmn:outgoing>Flow_Overdue_Reminder</bpmn:outgoing>
  <bpmn:timerEventDefinition id="TimerEventDefinition_ApprovalOverdue">
    <bpmn:timeDuration xsi:type="bpmn:tFormalExpression" id="Expression_ApprovalOverdue">P2D</bpmn:timeDuration>
  </bpmn:timerEventDefinition>
</bpmn:boundaryEvent>
<bpmn:sequenceFlow id="Flow_Approved_Yes" name="Yes" sourceRef="Gateway_Approved" targetRef="Gateway_ApprovalMerge">
  <bpmn:conditionExpression id="Expression_Approved">The line manager approves the request</bpmn:conditionExpression>
</bpmn:sequenceFlow>
```

### 7.3 bpmn-canvas: contract asked of `./layout` and of the render

`[JUDGMENT]` One function, name at bpmn-canvas' discretion, of the form
`addDi(semanticXml, styleConfig?) → { xml, diagnostics }`, and the render that consumes its output.

| Id | Requirement |
|---|---|
| LY-1 | Accepts the schema-valid semantic XML of §7.2, which has no `BPMNDiagram`. Nothing else comes from engram. |
| LY-2 | Adds DI only: one shape per drawable element, one edge per sequence flow, message flow, association and data association, each `bpmnElement` resolving to an id of the input. |
| LY-3 | Semantic invariance, stated on the tree: the tree parsed from the output, DI apart, equals the tree parsed from the input; no extension is written into the semantic part. The bytes may differ: a writer may drop an attribute that equals its default (§7.1). Checked by B-L. |
| LY-4 | Deterministic for a given input, style config and package version. |
| LY-5 | Runs in Node without a browser (PLAN:24). If a minimal DOM is needed it ships with the package and is stated. Status today: `unverified` (PLAN:16). |
| LY-6 | The output validates against `BPMN20.xsd` with `BPMNDI.xsd`, `DC.xsd` and `DI.xsd`. |
| LY-7 | Customisation as in §5.2 only. |
| LY-8 | Fold (D10): the DI and the render support live collapse and expand of sub-processes without a new lowering. Fold state never goes back into the semantic part. |

The two DI rules of the sheet, `no-bpmndi` and `no-overlapping-elements`, are evaluated on this output by
bpmn-canvas (§4.3).

### 7.4 Checks

| Check | Statement | Owner, commit |
|---|---|---|
| B-T, types | The generated declaration and the pinned descriptor are in bijection: every descriptor type has exactly one declared type of the same name (131 entity types, 2 port types and 4 relation types for the 137 types), every enumeration one value set, and every slot held by a usable type exactly one carrier of §3.11, with the same bounds and target types, and the reverse. The differences are listed in the evidence: the excluded slots of §3.8, the `abstract` flag on the types of tier `out` (§3.9), the derived slots of N-3, the slots that only types of tier `out` hold, and the defaults, which the shape cannot carry (N-1). | engram, L1c |
| B-I, instances | For every positive corpus tree `T`: `NX(project(parse(lowerToSemanticXml(T)))) = T` on RFC 8785 canonical bytes (§7.5). `[RUN]` X-7, X-9, X-12: both examples, 1 054 cells, 108 full instances, with the scratch writer. | engram, L2c |
| B-X, schema | Every lowered corpus document validates against the pinned XSD (L-5). | engram, L2c |
| B-G, graph | M-A11: tree to document to tree, and document to tree to document, are identities on canonical bytes. This is the round trip G0 names in the bijection receipt (R14), so it is required in both instance variants. `[RUN]` X-3, X-4, X-9: both examples and 1 189 generated trees, with the scratch mapping, each document validated by diagram-core `0.7.0`. | engram, L2g |
| B-N, negatives | Every negative corpus document is refused with the expected code. | engram, L3b |
| B-L, layout invariance | For `X = lowerToSemanticXml(T)` and `X'` the output of `./layout`: the tree parsed from `X'`, without `bpmn:Definitions.diagrams` and after NX extended to the three DI namespace declarations, equals `T`; every `bpmnElement` of `X'` resolves to an id of `T`; every drawable element of `T` has at least one shape or edge. | bpmn-canvas, in its own test run; engram publishes NX and the comparison rule and does not import bpmn-canvas |
| B-S, theme invariance | G0 `theme-invariance` (§8.2). | the library that applies the theme |

`parse` is the reference XML reader, bpmn-moddle `10.3.1`, used as a test-only dependency: an implementation
engram did not write. `project` is a test helper that walks the parsed model with the vendored descriptor and
emits the encoding of CG-1, with every default written explicitly, including every `$attrs` member and every
generic child the reader reports.

`[FACT]` The pinned design A′ names the same three round trips: T1 (JSON to state to JSON) and T2 (state to
JSON to state) are B-G; T3, "XML edge", is B-I; T4 is descriptor coverage, B-T (`COV:593-599`). There the XML
edge is run "by bpmn-moddle inside the tests" (`COV:43`). Here the writer of the XML edge is engram's own
(D7a, agreed 26/11) and the reader stays bpmn-moddle. `[JUDGMENT]` The evidence file of the bijection receipt
holds the three results, B-T, B-G and B-I with B-X; whether the receipt may be issued on B-I alone is Q-EG-2.

Round 1 defined two more checks, B-D (DI coverage) and B-O (overlay invariance), on an XML with DI produced by
bpmn-canvas inside an engram test. Both are withdrawn: B-D is now part of B-L on the bpmn-canvas side, and B-O
duplicated the G0 `theme-invariance` arm (REV B-3 (3)).

### 7.5 Round-trip equality, and the evidence on the two examples

**The failure.** `[REVIEW]` B-4 and §D, executed with the bpmn-canvas codec on the round-1 bytes: the parsed
tree differs from the source tree by `$attrs` members only. Round 1 forbade `$attrs` in a document and did not
strip them at parse-back, so its B-I could not hold for any document.

**The fix: normalise, strictly.** `[JUDGMENT]` One function NX is applied to the parsed tree before the
comparison. It removes the artefacts of the XML syntax and nothing else.

| Id | Rule |
|---|---|
| NX-1 | On the root only: remove the `$attrs` member `xmlns:bpmn` when its value is exactly `http://www.omg.org/spec/BPMN/20100524/MODEL`, and the member `xmlns:xsi` when its value is exactly `http://www.w3.org/2001/XMLSchema-instance`. |
| NX-2 | On any element: remove the `$attrs` member `xsi:type` when its value is `bpmn:t` followed by the local name of the element's own `$type` (`bpmn:tFormalExpression` on `$type: "bpmn:FormalExpression"`). |
| NX-3 | Remove a `$attrs` object left empty. |
| NX-4 | Everything else is kept, so the comparison fails: another prefix or URI, a default namespace, a declaration below the root, an `xsi:type` that does not name the `$type`, any other foreign attribute, any generic element. |

`[JUDGMENT]` Why NX is exact. W-1 writes those two declarations on the root and no other; W-5 writes that
`xsi:type` and no other; W-6 writes nothing foreign. NX-1 and NX-2 remove exactly what W-1 and W-5 add. So for a
tree in normal form, the comparison of B-I can only fail on a real difference of content, or on a foreign
attribute that N-4 forbids anyway.

**Evidence: executed.** `[RUN]` X-12. Verification pass of 27/11, and again in round 3 with a writer, a projection
and NX written again from this file, on the same bytes of both examples (digests in §6.7). Both runs give the
table below. Chain A is the chain of B-I: scratch writer of W-1 to W-7, reference reader bpmn-moddle `10.3.1`, scratch
`project`, NX, comparison of RFC 8785 bytes. Chain B replaces the writer and the projection by those of
bpmn-canvas at `origin/main` (`hydrate`, `serializeBpmnWithDiagnostics`, `parseF1Xml`, `project`).

| | as-is | to-be |
|---|---|---|
| Chain A, lowering | 6 618 bytes, deterministic, one namespace declaration, no `xsi:type`, no DI, no extension | 13 213 bytes, deterministic, two namespace declarations, two `xsi:type="bpmn:tFormalExpression"`, no DI, no extension |
| Chain A, reference reader | no warning | no warning |
| Chain A, differences before NX | `$.$attrs["xmlns:bpmn"]`: 1 attribute on 1 element | `$.$attrs["xmlns:bpmn"]`, `$.$attrs["xmlns:xsi"]`, `xsi:type` at `$.rootElements[1].flowElements[5].eventDefinitions[0].timeDuration` and at `$.rootElements[1].flowElements[25].conditionExpression`: 4 attributes on 3 elements |
| Chain A, removed by | NX-1, NX-3 | NX-1 twice, NX-2 twice, NX-3 |
| Chain A, comparison | **different without NX, equal with NX** | **different without NX, equal with NX** |
| Chain A, OMG schema | valid | valid |
| Chain B, serialiser, options `{ format: true, preamble: true }` | 6 111 bytes, no diagnostic | 12 299 bytes, no diagnostic |
| Chain B, differences before NX | the same 1 attribute | the same 4 attributes on 3 elements |
| Chain B, comparison | different without NX, equal with NX | different without NX, equal with NX |
| Chain B, OMG schema | valid | valid |
| Crossed: XML of chain A read by the bpmn-canvas reader; XML of chain B read by the scratch projection | equal with NX, both | equal with NX, both |

The artefacts are exactly those round 2 predicted by reading the rules. The plain `bpmn:Expression` condition
of `Flow_Approved_Yes` gets no `xsi:type` in either file.

`[RUN]` X-11. **NX-4, five negative inputs**, each made from the XML of chain A, on both files. In every case the
comparison fails and names the attribute that NX kept:

| Input | Kept by NX |
|---|---|
| attribute `data-origin="x"` on a task | `$attrs["data-origin"]` on that task; the reader also warns: "unknown attribute <data-origin>" |
| `xsi:type="bpmn:tTask"` on a `bpmn:userTask` | `$attrs["xsi:type"]` on that task: it does not name the element's `$type` |
| `xmlns:bpmn` declared again on `bpmn:process` | `$attrs["xmlns:bpmn"]` on the process: not on the root |
| `xmlns:acme="urn:example:acme"` on the root | `$attrs["xmlns:acme"]` on the root: not a pinned declaration |
| a default namespace `xmlns` on the root | `$attrs["xmlns"]` on the root |

`[RUN]` X-7. **The fifteen slots flagged `xsi:type`, and every other slot.** The fixture of the verification
pass, one tree of 90 nodes over the 14 slots of type `Expression` and `bpmn:Lane.childLaneSet`, is replaced by
the slot matrix, which contains it: one document per usable type, per slot, and per child type of a containment
slot. 29 cells are on the fifteen flagged slots: the 14 that put a `bpmn:FormalExpression` in a slot of type
`Expression` write `xsi:type`; the 15 others do not, `childLaneSet` among them. All 1 054 cells of the matrix:
schema-valid, no reader warning, different without NX, equal with NX.

`[RUN]` X-11. **Children and text in one element** (R2-m3). A `bpmn:FormalExpression` condition that carries a
`language`, two `documentation` children and a body with `&`, `<`, `>` and `"`; and a plain `bpmn:Expression`
with one `documentation` and a body. W-7 writes the children first, without white space, then the text:
`<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression" id="E" language="urn:l"><bpmn:documentation id="D1" textFormat="text/plain">Note</bpmn:documentation>…x &gt; 1 &amp;&amp; y &lt; "2"</bpmn:conditionExpression>`.
Schema-valid, no reader warning, equal with NX. `REV2` reached the same result on its own input. The case is
part of the fixture of L3a.

`[RUN]` X-11. **One input NX accepts although the writer never produces it:** `xsi:type="bpmn:tExpression"` on a
`conditionExpression` whose type is already `bpmn:Expression`. The reader keeps the attribute, NX-2 removes it
because it names the element's own `$type`, and the tree is the same. It carries no information, and B-L needs
it accepted, since another writer may emit it.

`[RUN]` X-11. **Strings without content** (N-7), each written by the scratch writer and read back:

| Value | In an attribute | As element text (`isBody`) | As a text child |
|---|---|---|---|
| empty string | kept | lost: the slot comes back absent | kept |
| white space only | kept | lost | comes back as the empty string |
| tab, line feed and carriage return; `&`, `<`, `>`, `"`; leading and trailing space; accented, CJK and astral characters | kept | kept | kept |

So N-7 is needed for bodies and for text children; it is stricter than the round trip needs for attributes.
It is kept as one rule (SG-17 closed).

**Status of this evidence: executed for the rules, not for the module.** What is established: with a writer
that follows W-1 to W-7, B-I holds on both examples and on every cell of the slot matrix, and fails as required
on the negative inputs. What is not: the engram module does not exist; commit L2c makes these runs permanent tests on it.

### 7.6 Lint and parity

`[JUDGMENT]` engram evaluates the 25 semantic-tree rules of the sheet (§4.3) with its own implementation, no
bpmnlint at run time. This is validation: it decides whether a document is valid under `bpmn@1` (§4).

`[FACT]` It is not what G0 calls parity. The arm `bpmn-parity` binds a claimed proof set of the pinned parity
corpus, the compiled lint evidence of the bpmn-canvas profile mechanism, and one verdict per rule of a
`(phase, readinessPolicy)` selection; it is required from each of two implementing libraries, which G0 names as
"the JavaScript library and its twin" (§8.2, §8.3). A comparison of an engram rule implementation with bpmnlint
over a neutral corpus, as round 2 described here, has none of these fields.

`[JUDGMENT]` So the comparison of the engram findings with those of bpmnlint `11.15.0`, as sets of
`(rule, element id, level)` over the corpus, stays a test of the engram module (commits L2e-1 to L2e-5): it
proves that the engram rules mean what the pinned sources mean. Whether it also feeds a receipt depends on the
exit of §8.3: under X-2 its verdicts fill the `ruleVerdicts` of a `family-corpus` receipt; under X-1 the parity
receipts come from the two existing libraries and engram's test stays internal.

---

## 8. Admission

Every field name and line number of this section was read on engram `origin/main` in the verification pass:
`[FACT]` unless tagged otherwise. This section adds no field of its own. It replaces the text of round 2, which
was written from the review and held seven errors (VC-5 to VC-11).

### 8.1 Catalog record

`bpmn@1` enters the catalog as three objects, in the containers of the existing diagram profiles:

| Object | Shape | Precedent |
|---|---|---|
| `OntologyRecord` | G0 §1.4 (`G0:156-180`) | `baseRecord`, `EG:src/ontology-guardian/diagram-registry.ts:85-108`; `archi-profile.ts:160-166` |
| `OntologyPayload` | G0 §5.3 (`G0:696-729`); `catalog.ts:287-340` | `profilePayload`, `diagram-registry.ts:213-249`; `archi-profile.ts:169-180` |
| `RegistryEnvelope` | G0 §5.2; `catalog.ts:146-184` | `envelopeOf`, `diagram-registry.ts:251-282`; `archi-profile.ts:183-195` |

| Field | Value for `bpmn@1`, `[JUDGMENT]` on the precedent |
|---|---|
| `namespace`, `owner` | `"diagram"`, `"engram"`, as the other records (`diagram-registry.ts:33-34`); their header calls these "the specified candidate identities, not registry evidence" (`:5-6`) |
| `id`, `version` | `"bpmn"`, `"1.0.0"` (§2.1) |
| `lifecycle` | `"draft"`; the four states are `draft`, `published`, `deprecated`, `superseded` (`G0:166`) |
| `completeness`, `visibility` | `"complete"`, `"public"` |
| `profileShape`, `artifactKind` | `"diagram-profile"`, `"base"` (`G0:769`) |
| `profileRef` | `{ canonicalRef: "engram:bpmn@1", contentDigest }` |
| `profilePin`, `stack` | the pin of §2.1, and the list that holds it alone |
| `digests` | `{ contentDigest, pinsDigest, resultEvidence }`. `contentDigest` is the `contentDiagramDigest` of the declaration (§3.11). `pinsDigest` is the digest of `{ deltaDigest, layers, mappingDigest, ruleSheets }` (`digests.ts:73-97`): the profile pin as the only layer and the rule sheet pins. `resultEvidence` is `{ evidenceState: "unresolved" }` until the `resultDigest` is computed (`digests.ts:282-309`). |
| `ruleSheets` | one `{ sheetPin, ruleIds, selections }` per unit sheet (`catalog.ts:212-216`), from §4.3 |
| `corpusRef` | `{ ref, digest }`; which corpus it names depends on the exit of §8.3 |
| `artifactBinding` | `{ artifactKind: "base", basePin, bijectionEvidence }` (`catalog.ts:250-256`, `G0:752`). `basePin` is the profile's own pin and `bijectionEvidence` is `{ evidenceState: "unresolved" }`, as in `diagram-registry.ts:243-247`; it becomes `{ evidenceState: "resolved", receiptRef }` when the bijection receipt exists. |
| `receipts` | `[]` |
| `lineage`, `conflictPolicy`, `compatibility` | `{ parents: [], mappings: [], migrations: [] }`; `"engram:g0-conflicts@1"`; the transitional, unqualified executor and adapter references (`diagram-registry.ts:41-44`) |
| `provenance` | `{ sourceRef, sourceRevision }`: this specification once committed, and its revision |
| `migrations`, `consumers`, `linkedTools` | `[]` |

`[FACT]` `family` and `generatedBpmn` are not record or payload fields. They belong to the admission
projection `AdmissionEntry` (`admission.ts:58-84`), whose context fields "are not additions to the serialized
§5.3 payload" (`:56-57`). For `bpmn@1` that projection has `family: "DIA"`, `artifactKind: "base"`,
`profileShape: "diagram-profile"`, `generatedBpmn: true`, and a `qualificationScope` with `libraries`,
`proofSets`, `selections` and `bijectionLibrary` (`:49-54`). `generatedBpmn: true` is accepted only with family
`DIA` and kind `base` (`:145`).

`[JUDGMENT]` On entry `bpmn@1` is in the state of `generic@2`, `archimate@2`, `uml@2` and `archi@1` today (R8):
a draft that refuses admission with `missing-receipt`.

### 8.2 Receipts

**Base fields of every receipt** (`catalog.ts:372-394`, `G0:781-791`):

| Field | Constraint |
|---|---|
| `receiptKind` | one of eight arms (`catalog.ts:373-381`) |
| `corpusDigest` | must equal the `corpusDigest` of the entry, for every required receipt (`admission.ts:668`) |
| `libraryId`, `libraryVersion` | `libraryVersion` is exact (`admission.ts:311`); a requirement is matched by kind, library, version and proof set (`:530-539`) |
| `validatorRole` | `"retained-check"`, `"transitional-oracle"` or `"qualified-ds-execution"` (`catalog.ts:347`) |
| `verdict` | `"pass"` or `"fail"`; admission requires `"pass"` (`admission.ts:663`) |
| `issuedAt` | date of the library's own test run |
| `evaluatedStack` | `{ stack, pinsDigest, resultEvidence }` (`catalog.ts:349-353`). The stack and `pinsDigest` must equal the entry's; `resultEvidence` must be resolved and carry the same `resultDigest` as the entry (`admission.ts:671-682`). It is the digest of the evaluated result, not of an evidence file. |
| `transitionQualification` | `{ claim: "oracle-witness", parityMatrixDigest }` with `transitional-oracle`; `{ claim: "reference-qualified", parityMatrixDigest, qualifiedExecutorPin, gateEvidenceRef }` with `qualified-ds-execution`; absent with `retained-check` (`catalog.ts:355-362`, `:390-394`; `admission.ts:549-585`) |

A receipt with `verdict: "pass"` whose `resultEvidence` is `{ evidenceState: "unresolved" }` is refused with
`missing-receipt`, and so is an entry whose own `resultEvidence` is unresolved (`G0:818`, `admission.ts:483-485`).

**Arm `bpmn-bijection`** (`catalog.ts:427-433`, `G0:798`; checks at `admission.ts:771-778`).

| Field | Constraint | How `bpmn@1` fills it (`[JUDGMENT]`) |
|---|---|---|
| `descriptorCoverage` | `{ covered, total }`, safe integers, `total` greater than zero, `covered === total` (`admission.ts:773-776`). G0: "descriptor coverage 100 percent" (`G0:816`). The unit is not fixed by G0 or by the code. | Result of B-T, counted as the design A′ counts it: types and properties (`COV:598`). For the package `BPMN20`: 137 types and 318 own properties, `{ covered: 455, total: 455 }` (§3.1). To confirm: Q-EG-2. |
| `roundTripEvidenceRef` | non-empty string (`admission.ts:772`); G0: "moddle JSON to DiagramState round-trip record" (`G0:798`) | Reference to the evidence file of B-G over the corpus, with B-I and B-X beside it (§7.4): one result per document, with digests. |
| `moddleTestPin` | a G0 `Pin` (`admission.ts:348-349`); G0: "latest bpmn-moddle as test dependency" | `{ id: "bpmn-moddle", version: "10.3.1", contentDigest: resourcesDigest }` (§2.2); `10.3.1` is the latest version on 27/11. |
| `severityPolicyDigest` | `Digest` or `null`. `null` is accepted only when the entry has no rule sheet; otherwise the digest must name a selection of the entry (`admission.ts:854-869`, `:697-699`). | The digest of the selection of §4.3. Round 2 wrote `null`: with a pinned rule sheet that receipt is refused (VC-8). |

Base fields for this arm: `libraryId` and `libraryVersion` name the engram BPMN module, declared as
`qualificationScope.bijectionLibrary`, the one producer of this receipt (`admission.ts:175`); `validatorRole` is
proposed as `"retained-check"`, without `transitionQualification`, as the admission test does for this arm
(`EG:tests/ontology-guardian-g0-admission.test.ts:48`, `:59`); it is refused once the gate requires the
reference role (`admission.ts:569-571`).

**Arm `bpmn-parity`** (`catalog.ts:414-426`, `G0:797`; checks at `admission.ts:734-770`).

| Field | Constraint |
|---|---|
| `proofBindings.proofSet` | `"published-corpus"` (176 cases) or `"local-expectations"` (486 vectors), "never conflated" (`G0:822`); no other value (`admission.ts:157`) |
| `proofBindings.corpusAuthority` | `{ tag, manifestDigest }`. `tag` must be `PINNED_CORPUS_AUTHORITY_TAG = "profile-corpus-v1.0.0"` (`catalog.ts:343`, `admission.ts:737`); `manifestDigest` must equal the `corpusDigest` of the entry (`:740`) |
| `proofBindings.unicodeLockDigest` | lock on UCD 15.0.0, absent only where no text, case or prefix rule applies |
| `proofBindings.profilePin`, `.ruleSheetPins` | equal to the entry's (`admission.ts:743-744`) |
| `proofBindings.severityPolicyDigest` | the digest of one `(phase, readinessPolicy)` selection of the entry (`admission.ts:759-767`) |
| `proofBindings.compiledLintEvidence` | `{ scope: "public", compiledOptions, settings }` or `{ scope: "private-reference", ownerReceiptRef }` (`catalog.ts:404-411`). The compiled options are those of the bpmn-canvas profile mechanism: `mechanismVersion: "1"`, a `profileDigest`, a `phase` among `import`, `pre-normalize`, `post-normalize`, `post-layout`, `release`, a `readinessPolicy` `draft` or `accept`, compiled rules and bindings (`EG:src/ontology-guardian/diagnostics.ts:261`, `:280-288`, `:962-1000`) |
| `ruleVerdicts` | one entry per rule of the selection: `ruleId`, `severity`, `verdict` in `"off"`, `"pass"`, `"diagnostic"`, `"not-evaluated"`, `parity` in `"proven"`, `"open"`, optional `studyDisposition` (`catalog.ts:364-370`). A missing row, a `not-evaluated` row or a severity that differs from the selection refuses (`admission.ts:423-462`). |

Round 2 listed five of these fields flat and missed `proofBindings`, `corpusAuthority`, `profilePin` and
`severityPolicyDigest` (VC-10).

**Arm `family-corpus`** (`catalog.ts:434-440`, `G0:799`), the arm of every diagram profile that is not a
generated BPMN one (`admission.ts:116-120`): `family`, `fixtureDigest` (the manifest digest of the family
conformance corpus, equal to the entry `corpusDigest`, `admission.ts:789`), `severityPolicyDigest`,
`ruleVerdicts`. It matters for exit X-2 of §8.3.

**Arm `theme-invariance`** (`catalog.ts:469-483`), required for artifacts of kind `theme` (`admission.ts:148`):
`styledProfilePin`, `semanticDigestsBefore` and `semanticDigestsAfter` (each with `contentDigest`, `pinsDigest`,
`resultDigest`), `severityPolicyDigest`. The two triples must be equal field by field (`admission.ts:832-843`).
`[JUDGMENT]` For a theme applied to `bpmn@1`: `styledProfilePin` is the G0 `Pin` of `bpmn@1` (P-2).

**Who executes.** G0 states: "The guardian stores receipts and executes no library itself" (`G0:777`) and "The
guardian adds no evaluator and runs no additional runtime in CI for this gate: receipts are produced by each
library's own test run and submitted as catalog evidence" (`G0:820`). `[JUDGMENT]` Consequence for the 26/11
split: the generator, the validator, the lowering and the rules of `bpmn@1` form a library module of the engram
repository, outside `src/ontology-guardian/`. Its own test run produces the evidence and the receipts (commit
L4a). The guardian imports none of it; its admission check only reads stored receipts.

### 8.3 The gate for a generated BPMN base: a decision is needed

`[FACT]` What the gate requires, as written and as implemented:

| # | Fact | Location |
|---|---|---|
| 1 | For `generatedBpmn: true` the required receipts are `bpmn-parity`, in place of the family receipt, and `bpmn-bijection`. | `admission.ts:148-153` |
| 2 | Parity needs at least two libraries in the scope and at least one claimed proof set: "both implementing libraries and every claimed proof set required". One receipt per library, per proof set, per selection. | `admission.ts:154-155`, `:175-185`; R13 |
| 3 | G0 names the libraries: "each implementing library means the two existing libraries that implement the shared contracts (the JavaScript library and its twin […]), each producing its own pass receipt over the same parity corpus (profile-corpus-v1.0.0) and the unicode-case/1 table (UCD 15.0.0)". The admission test names them `canvas` and `twin`, and a third producer `bijection`. | `G0:816` (a); `EG:tests/ontology-guardian-g0-admission.test.ts:35-37` |
| 4 | The twin is a Python repository, "an existing parity oracle only; G0 introduces no Python component, job, image or evaluator (I-7)"; "existing twin receipts are supplied by their owners". | `G0:28`; R12 |
| 5 | The corpus authority tag is fixed and its manifest digest must equal the entry `corpusDigest`; every required receipt, the bijection one included, must carry that same `corpusDigest`. | `admission.ts:737-741`, `:668` |
| 6 | "Bijection does not replace parity"; a missing parity receipt refuses "even with a passing bijection receipt". | R13; `M3:1092` |

`[JUDGMENT]` Two consequences that round 2 did not see. A parity receipt for `bpmn@1` cannot be an existing
one: it binds the pin, the stack, the `pinsDigest` and the `resultDigest` of the new entry, so each library must
run again. And the entry corpus of a generated BPMN base is the pinned parity corpus of the lint mechanism, not
a neutral BPMN corpus; under the gate as written the neutral corpus of this file is evidence named by
`roundTripEvidenceRef`, not the corpus of the entry.

| Exit | Content | Needs |
|---|---|---|
| X-1, gate as written | The parity receipts come from the two existing implementations of the lint contracts, bpmn-canvas and its twin, each from its own test run over the pinned parity corpus, bound to the pins and selections of `bpmn@1`. The bijection receipt comes from the engram BPMN module, as `bijectionLibrary`. engram's own rule implementation is not part of the gate. | No contract change. A new run of each library: for the twin, a Python test run outside engram, which the owner must allow or refuse against the zero-Python rule. A neutral profile compiled in the bpmn-canvas mechanism, which is also what variant B needs (SG-3). Agreement of both owners to issue receipts (Q-BC-7). |
| X-2, amendment | For a neutral generated base the receipt set becomes `bpmn-bijection` and `family-corpus` with family `DIA`: one validator library, the engram BPMN module, over the neutral corpus, with one verdict per rule of the sheet. | An owner-recorded amendment of `G0:797-798`, `G0:820`, `M3:1079` and of `admission.ts:150`. |

Withdrawn: the exit X-1 of round 2, where the two libraries were the engram module and bpmn-canvas. It meets the
count of fact 2 but not the definition of fact 3, and it would oblige the engram module to produce compiled lint
evidence of the bpmn-canvas mechanism over the pinned corpus. Also excluded: declaring `generatedBpmn: false`
to take the ordinary path. The profile is generated from the moddle descriptors, so R3 applies; the flag would
be false.

`[JUDGMENT]` Recommendation, revised. Round 2 recommended its X-1 on one condition, that the wording of
`G0:816` accept the engram module as an implementing library. The wording, now read, names the two existing
libraries: the condition fails. The author now recommends X-2. It keeps the split agreed on 26/11 (engram
validates, lowers and proves; bpmn-canvas lays out), it needs no Python run and no publication in the
bpmn-canvas mechanism, and it uses the receipt arm of every other diagram profile. Its cost is one recorded
amendment. X-1 remains possible if the owners of the two libraries issue the receipts. The decision belongs to
the guardian owner and to the owner (Q-OWN-3).

`[JUDGMENT]` Either way nothing blocks the draft record and the bijection evidence (A-1 to A-4). `[FACT]` The
other diagram records wait on `U-QUAL`, an unresolved qualification shared by the design system and engram
(`diagram-registry.ts:2-6`, `M3:1066`); their payloads carry executor and adapter references marked
unqualified (`:41-44`). Whether `bpmn@1` waits on it too is Q-EG-3.

### 8.4 Steps

| Step | Owner | Output | Exit criterion |
|---|---|---|---|
| A-1 | engram | Commits L1a to L1d: vendored pins and digest-equality test, tables, generator, `draft` catalog record | B-T green; the record refuses admission with `missing-receipt`, like the other diagram profiles |
| A-2 | engram | Commits L2a to L2c: tree validator, lowering, parse-back, round trip | B-I and B-X green on both examples |
| A-3 | engram | Commits L2d to L2g, L3a, L3b: rules, mapping M-A, corpus (the two examples, the slot matrix, one case per `core` type, one negative case per error rule and per structural refusal), manifest with digests | B-G green; manifest reviewed |
| A-4 | engram | Commit L4a: bijection evidence (B-T, B-G, B-I, B-X) and the `bpmn-bijection` receipt | the admission check no longer reports `bpmn-bijection` as missing |
| A-5 | bpmn-canvas | Digest-equality test; `./layout` on semantic XML (§7.3); B-L in its test run; the two post-layout rules | LY-1 to LY-8; answers to Q-BC-1 … Q-BC-7 |
| A-6 | owner, with engram and the design system | Decisions: instance format (§6), label (§2.1), gate exit (§8.3), rule levels and tiers (Q-OWN-1) | recorded |
| A-7 | engram; the two library owners under X-1 | Variant commits (§9.2 or §9.3); commit L4b: the receipts of the elected exit, `theme-invariance` hook | receipts stored |
| A-8 | owner | Publication decision under G0 §1.5 (`G0:184-196`); engram governs profiles (R9) | decision recorded; the lifecycle becomes `published` |
| A-9 | h2a, design system | The schema label switches from `bpmn@1-draft`; bridge version and digest pinned (PLAN:17-18) | PLAN rows 3 and 4 |

`[FACT]` About step A-5 of round 1: the registry pin R5 is a pin of the JSON canonicaliser, not of the
bpmn-canvas package; `bpmn@1` adds nothing to it. And admitting `bpmn@1` does not clear the `waiting-engram`
readiness of the `bpmn` view (R7); that readiness is reassessed on its own in commit L4c.

`[JUDGMENT]` Corpus rules: neutral content only (PLAN:7). Third-party reference models may be added only with
their licence recorded; bpmn-canvas already uses three models of the OMG interchange test suite under
CC BY 3.0 (`BC:README.md:24-26`), and the design A′ lists the same three for its bijection corpus (`COV:626`).

---

## 9. Commit plan and estimate for engram

`[JUDGMENT]` Rules of the plan, taken from REV Section E:

- Every commit is test-first: the test lands first and fails, then the code makes it pass, in the same commit.
- Every commit holds **at most 150 counted lines**. Counted lines are the production TypeScript lines the commit
  adds or changes. Tests, fixtures, vendored resources and documents are not counted. The counter the repository
  uses was not opened; if it counts differently, the split below is redone, not the limit.
- **Static tables are JSON data files** (tiers, excluded slots, classes, required slots, child order,
  slot-named slots), each with the test that regenerates it from the descriptor and the schema. A JSON data file
  is not a TypeScript line, whatever the counter does with generated code (R2-m2).
- Node/TS only, zero Python. `bpmn-moddle` `10.3.1` and `xmllint-wasm` are test-only dependencies.
- VR-5: each run of §0.4 is the test of a commit below. The tests that execute diagram-core need
  `@sentropic/diagram-core` as a test-only dependency of the engram BPMN module, outside
  `src/ontology-guardian/`; whether engram allows it is Q-EG-6. If not, the design system runs them and
  supplies the result as evidence.
- No commit of §9.1 waits for bpmn-canvas, except L4b under exit X-1.

Changes of round 3: the generator (L1c) declares the relation types of §3.11 and its test runs
`validateProfile`; the mapping (L2f, L2g) follows M-A of round 3; the corpus holds the slot matrix; L1b and L2a
may split.

### 9.1 Common commits (identical under variant A and variant B)

| Commit | Scope, test first | Counted lines | Depends on |
|---|---|---|---|
| L0 | This file after round 3; decisions of step A-6 | documents | — |
| L1a | Vendor the four bpmn-moddle resource files, the licence file and `PINS.json`. Test: the four sha256 of §2.2 and `resourcesDigest` (X-1). | about 70 | L0 |
| L1b | Descriptor reader (G-1 to G-10) and schema reader, and the JSON tables: tiers, excluded slots, classes K-1 to K-4, slot carriers, required slots and exclusive groups, child order, slot-named slots. Tests: the counts of §3.1; the three tier lists partition the 120 concrete types; each class equals its predicate; every one of the 1 203 cells has a carrier, an exclusion or a tier `out` (X-6); the required-slot, child-order and slot-named tables equal their derivation from the schema; the `replaces` and flagged slot lists equal their derivation from the descriptor. **If the counted lines pass 150, split:** L1b-1 descriptor reader and descriptor-only tables, L1b-2 schema reader and schema-derived tables. | about 140, or 80 + 90 | L1a |
| L1c | Generator: descriptor and tables to the diagram-core `Profile` declaration of §3.11. Tests: B-T; `validateProfile` returns no diagnostic (X-3); no `struct` and no `collection` of `struct` in any schema; the count of entity, port and relation types. | about 145 | L1b |
| L1d | Profile bundle: `contentDiagramDigest`, `draft` record, payload and envelope in the shape of §8.1. Test: the admission check refuses with `missing-receipt`. | about 120 | L1c |
| L2a | Tree validator: S-1 to S-11, N-1 to N-7. Tests: both examples valid; one refusal per rule (the ten controls of X-12 and the rest). **May split:** L2a-1 structural rules, L2a-2 normal form. | about 145, or 95 + 60 | L1b |
| L2b | `lowerToSemanticXml` on a tree: W-1 to W-7, L-1 to L-7. Tests: golden bytes for both examples (the digests of §6.7); determinism; the 108 instances that hold every slot (X-9), with the descriptor-order control. | about 145 | L2a |
| L2c | NX-1 to NX-4 (production, shared with bpmn-canvas for B-L). Test-only: reference parse, `project` helper, the cell generator. Tests: B-I and B-X on both examples and on the 1 054 cells (X-7); the five NX-4 refusals; the strings of N-7. | about 50 | L2b |
| L2d-1 | engram-only rules C-01 to C-08. | about 140 | L2a |
| L2d-2 | engram-only rules C-10, C-17, C-18, C-20, C-21; exclusive groups. | about 130 | L2d-1 |
| L2e-1 … L2e-5 | The 25 sheet rules over five commits, each rule written from its pinned source and tested on a positive and a negative tree, and compared with bpmnlint `11.15.0` on the same trees: start and end (C-11, seven rules, two commits), event definitions and conditional flows (C-12 and C-09, five rules), flow hygiene (C-13, seven rules), naming, globals and restrictions (C-14, C-15, C-16, six rules). The last commit adds the rule sheet and its selection. A commit that would pass 150 counted lines is split again. | at most 150 each | L2a |
| L2f | `fromTree`: tree to diagram-core document (M-A1 to M-A8). Tests: `checkSemanticShape` accepts the document (X-10); diagram-core `validateDocument` returns no diagnostic on both examples (X-3) and the 21 mutations are refused (X-5), under Q-EG-6. | about 110 | L1c, L2a |
| L2g | `toTree`: document to tree, with the N-3 rebuild, and the document checks M-A9. Tests: B-G in both directions on both examples and on the 1 189 generated trees (X-4, X-9); the six mutations that the executor accepts are refused (X-5). | about 130 | L2f |
| L3a | Corpus, part 1: the two examples; the slot matrix as a generated corpus, with the kind-targeted cells; the fixture with children and text in one element (R2-m3); the NX-4 inputs; manifest with sha256. Tests: B-I, B-X, B-G and the rules over the manifest. | about 90, plus fixtures | L2c, L2g, L2e-5 |
| L3b | Corpus, part 2: one hand-written case per `core` type, one negative case per error rule, per structural refusal and per excluded form of §3.8 (X-8). Tests: B-N; manifest digest guard. | about 110, plus fixtures | L3a |
| L4a | Bijection evidence file (B-T, B-G, B-I, B-X) and the `bpmn-bijection` receipt in the shape of §8.2, with resolved evidence. Test: the admission check with the stored receipt. | about 120 | L3b, L1d |
| L4b | The receipts of the exit of §8.3: under X-1, binding of the two parity receipts supplied by their owners; under X-2, the `family-corpus` receipt of the engram module and the amendment text. Hook for `theme-invariance`. | about 130 | L4a, step A-6; the two library owners under X-1 |
| L4c | Catalog promotion, dossier for the owner's publication decision, reassessment of the view readiness (R7). | about 70 | L4b |

`[RUN]` A measure from the scratch prototypes of round 3 (Appendix A), which have no error codes, no limits and
no typing: descriptor reader with G-9 and G-10, 105 lines; schema reader, 123; tables and the carrier
derivation, 139; writer of W-1 to W-7 with the parse-back, the projection, NX and the canonicaliser, 197, of
which the writer is about 110; profile generator, `fromTree`, `toTree` and the N-3 rebuild together, 271, of
which the generator is about 85, `fromTree` about 55 and `toTree` about 60. They show that the figures above are
plausible, not that they are met. The cell generator (167 lines) is test code.

### 9.2 Commits of variant A only

| Commit | Scope, test first | Counted lines | Depends on |
|---|---|---|---|
| A1 | The validator and `lowerToSemanticXml` accept a document: `schemaVersion` is the pinned shape major, `profileRefs` is exactly the admitted label; M-A10; then the tree rules through `toTree`. | about 90 | L2g, L2b |
| A2 | The examples and the corpus are emitted as documents, with digests. | about 40, plus generated files | A1 |

### 9.3 Commits of variant B only

| Commit | Scope, test first | Counted lines | Depends on |
|---|---|---|---|
| B1 | Envelope seal and verification: `documentVersion`, identity fields, `semanticRevision` with the pinned canonicaliser. | about 110 | L2a |
| B2 | Identity of the neutral profile published by bpmn-canvas, recorded as pins; text of the amendment of I-9 and G0 §1.2 for the owner. | about 40, plus documents | a bpmn-canvas publication; the owner |
| B3 | `lowerToSemanticXml` accepts an envelope; the examples and the corpus are sealed. | about 50, plus generated files | B1, B2 |

### 9.4 Estimate

`[FACT]` PLAN:51 estimated half a day for the profile spec and the neutral example, and about one build day for
admission. `[REVIEW]` Section E: about 2.0 to 2.5 build days for a first usable state, 3.0 to 3.5 for full
admission, review included.

`[JUDGMENT]` Build days, 2:2 review included:

| Scope | Commits | Estimate | Round 2 said |
|---|---|---|---|
| First usable state: profile, pins, lowering, round trips, the two examples, the slot matrix, `bpmn-bijection` receipt | L1a to L1d, L2a to L2c, L2f, L2g, L3a without the rule tests, L4a | 2.75 to 3.25 | 2.5 to 3.0 |
| Full common scope | adds L2d-1, L2d-2, L2e-1 to L2e-5, L3b, L4b, L4c | 4.25 to 4.75 in total | 4.0 to 4.5 |
| Variant A | A1, A2 | adds 0.25 | adds 0.25 |
| Variant B | B1 to B3 | adds 0.25 to 0.5, and waits for a bpmn-canvas publication and for the amendment | same |

The common scope grows by a quarter of a day: the cell generator and the exhaustive tests of the Verification
rule. Under exit X-1 the full scope also waits for two library owners; under X-2 it waits for one amendment.
The critical path inside engram is L1a → L1b → L2a → L2b → L2c; nothing on it waits for another team. Two
decisions outside engram gate L1d and L2f onward: the label (§2.1), since the executor runs the generated
profile under `bpmn@2` only, and Q-EG-6. If Q-EG-2 rules that the XML round trip alone satisfies the bijection
receipt, L2f and L2g return to variant A.

---

## 10. Open questions per owner

| Id | To | Question |
|---|---|---|
| Q-OWN-0 | owner | **Decided 28/11: variant A (§6).** |
| Q-OWN-1 | owner | Rule sheet and tiers: complex gateways refused and inclusive gateways reported, as upstream; twelve types in tier `out`: choreography, the extension mechanism, `bpmn:ParticipantAssociation`, and the two types that can have no instance (§3.9); tier `extended` reported at `warn`; eleven slots excluded for lack of a form that is both schema-valid and read back exactly, three because they can hold no value (§3.8). Acceptable for `bpmn@1`? |
| Q-OWN-2 | owner, design system | Label: `bpmn@2`, as the frozen diagram-model specification already says, with the skeleton kept and superseded (E-1); or `bpmn@1`, which needs the skeleton removed from the package that ships it, that specification amended, and a release of diagram-core that no longer binds `bpmn@1` to the legacy adapter (E-2) (§2.1). Executed in round 3: diagram-core `0.7.0` runs the generated profile under `bpmn@2` and refuses it under `bpmn@1`. |
| Q-OWN-3 | owner, guardian | Gate exit (§8.3): X-1, receipts from the two existing lint libraries, the twin's Python run included; or X-2, an amendment that admits a neutral generated base on `bpmn-bijection` and `family-corpus`. And, only if variant B is elected: amendment of I-9 and G0 §1.2. |
| Q-EG-2 | engram, guardian | For the bijection receipt: does the evidence need the round trip with the diagram-core state (B-G), as `G0:798` words it, or does the XML round trip agreed on 26/11 (B-I) suffice? Unit of `descriptorCoverage` (455 types and properties proposed). `validatorRole` (`retained-check` proposed). The `(phase, readinessPolicy)` selections of `bpmn@1` and the content of `effectiveRuleSet` in the `resultDigest` for rules whose body is a pinned lint source (`digests.ts:273-304`). |
| Q-EG-3 | engram, guardian | Does `bpmn@1` wait on `U-QUAL` like the other diagram profiles (R8)? |
| Q-EG-4 | engram | Correct the sentence of PLAN:44 (R8). |
| Q-EG-5 | engram | XSD files for the tests: read from `resources/bpmn/xsd/` of the pinned bpmn-moddle test dependency, or downloaded from OMG as bpmn-canvas does (§2.2)? |
| Q-EG-6 | engram, guardian | The Verification rule asks that the tests of L1c, L2f and L2g execute diagram-core itself (VR-1, VR-5). May the engram BPMN module, outside `src/ontology-guardian/`, take `@sentropic/diagram-core` as a test-only dependency, given I-4 (`G0:77`)? If not, the design system runs `validateProfile` and `validateDocument` on the generated profile and corpus and supplies the result as evidence. |
| Q-BC-1 | bpmn-canvas | Digest-equality test on its side against the table of §2.2 and `resourcesDigest` (`2c117c69…`): agreed? Where does the constant live? |
| Q-BC-2 | bpmn-canvas | `./layout` on a semantic XML without DI, in Node: version and date (PLAN:16, PLAN:37). Is a DOM needed (LY-5)? |
| Q-BC-3 | bpmn-canvas | B-L in its own test run, with NX as published by engram: agreed? Its writer drops attributes that equal a default (§7.1): B-L compares trees, not bytes. |
| Q-BC-4 | bpmn-canvas | Fold (LY-8): one diagram with live folding, or one plane per collapsed sub-process? |
| Q-BC-5 | bpmn-canvas | Layout hints of `sem:Info`: can they become an input beside the semantic XML? |
| Q-BC-6 | bpmn-canvas | Variant B, and exit X-1: identity of the neutral profile (`profile`, `version`, base and descriptor pins), where it is generated, and stability of envelope v1. |
| Q-BC-7 | bpmn-canvas, owner of the twin | Exit X-1 only: `bpmn-parity` receipts from each test run, bound to the pins of `bpmn@1`, in the shape of §8.2. |
| Q-DS-1 | design system | Left after round 3 (§3.11): the names `index`, `holder`, `referent` and the hierarchy id `bpmn:containment`; which BPMN entity types declare `container` or `foldable`, without which no fold group binds a sub-process or a pool (DC-11, D10); whether the executor should check, across containment types, that a record has one parent (DC-8). Answered by executing diagram-core `0.7.0` in round 3: a hierarchy may hold a relation or a port at either end (DC-8); a reference has one `refKind`, so a slot with targets of several kinds is a relation type (DC-6); a struct target type is matched exactly (DC-5); a collection holds scalars only (DC-3, DC-4); `maxEndpointsPerRelation: 2` and `maxItems: 10000` are accepted. |
| Q-DS-3 | design system | Are the tagged releases of diagram-core that ship the skeleton `bpmn@1` on the registry, and who consumes that id (Q-OWN-2)? |
| Q-DS-4 | design system | Bridge export name and version for BPMN scenes (PLAN:38); render stack (PLAN:20); what document the bridge accepts (need 2 of h2a, SG-20). |
| Q-DS-5 | design system, engram | Two designs exist for the generated BPMN profile. The pinned design A′ generates it in diagram-core, as `bpmn@2`, with every id-bearing type as an entity, references as typed attributes and containment as owner composition (R15, `G0:95`). This file, after the agreement of 26/11 (PLAN:15), generates it in engram, with 2 port types, 4 relation types for connecting objects, 85 containment relation types and 7 reference relation types, executed on diagram-core `0.7.0` (§3.11). The all-entity classification would need none of the 7 and no port. Which classification do the executor and the bridge need, and which repository holds the generator? |
| Q-DS-6 | design system, engram | diagram-core `0.7.0` throws a `TypeError` on a `collection` of `struct` instead of returning a diagnostic, and engram's transcription of the shape accepts that schema and that value (DC-4, SG-28). Which side changes: a `struct` arm in the collection validator, or a refusal in the shape? Does a governed profile other than `bpmn@1` use the construct? |
| Q-H2A-1 | h2a | Field names of the `bpmn` diagram node; where the schema label is validated in each variant; under variant B, who checks `semanticRevision`. |

Closed by round 3, by execution: the shape questions listed in the row Q-DS-1; the item ND-2 of Appendix B.4
(the mapping M-A is executed). Closed by the verification pass: Q-DS-2 (a diagram-core document carries `schemaVersion: { major, minor }`,
§6.2); the content of `basePin` and `bijectionEvidence` (§8.1); the wording of `G0:816` (§8.3). Closed since
round 1: Q-EG-1 (the nine relayed statements: §0.3), the port question of Q-DS-1 (no port is required at a
relation end, §3.3), the codec entry point of Q-BC-2 (`./io`, and engram no longer needs it).

---

## 11. Source-gap register

**Closed or narrowed.**

| Id | Gap | State now |
|---|---|---|
| SG-1 | engram `origin/main` not readable | Closed. Read with `git show` in the verification pass (§0.3, §8). |
| SG-2 | diagram-core `Profile` shape not located | Closed. Round 3 read the executor itself and executed it (§3.11, DC-1 to DC-10). Names still to confirm: Q-DS-1. |
| SG-4 | bpmn-canvas read at `05f7378`, wrong `origin/main` | Closed. `origin/main` `0477e92d` read (§6.3, §7.1). |
| SG-5 | sha256 of `bpmn.json` not computed | Closed. Recomputed for the four files, again in round 3 (§2.2, X-1). |
| SG-6 | examples not executed | Closed for the current bytes (§6.7, §7.5), again in round 3. |
| SG-7 | OMG `Semantic.xsd` not readable | Closed. Read whole in round 2; derived mechanically in the verification pass and again in round 3 (§4.2). |
| SG-10 | no visible entry point for `hydrate` / `project` | Closed. `./io` exports them, and they were called (§7.1), again in round 3 (X-12). |
| SG-12 | whether overlays avoid stored support bindings | Superseded. The overlay model is replaced by §5; `bindings` exists only under variant B, as `[]`. |
| SG-13 | hand counts of types and enumerations | Closed. Recounted mechanically (§3.1). |
| SG-14 | No working shell in the author run of round 2 | Closed. |
| SG-15 | The wording of I-9, of G0 §1.2 and of `G0:816` was not read by the author | Closed. Read; §6.4 and §8.3 use the text. |
| SG-16 | Divergences between descriptor order and schema order | Closed. Every usable type was written with all its slots at once in both orders: ten types are schema-invalid in descriptor order (§3.1, X-9). |
| SG-17 | Behaviour of the reference reader on empty and white-space-only strings | Closed. Executed again in round 3 (§7.5). |
| SG-18 | Other `replaces` flags in the descriptor | Closed. Exactly two; no `redefines` (§3.1). |
| SG-19 | `validatorRole`, admissible `proofSet`, unit of `descriptorCoverage`, content of `basePin` | Narrowed. `basePin`, the closed proof sets and the corpus authority are known (§8.1, §8.2); the coverage unit and the role are proposals (Q-EG-2). |
| SG-22 | The runs used scratch prototypes and the bpmn-canvas codec from sources, not a built package | Narrowed. Round 3 rebuilt every prototype from the text of this file, reproduced the bytes of the verification pass, and ran them over every usable type and slot. They are still not the engram module (ND-1). |
| SG-24 | The mapping M-A was not executed, and its classification differs from the pinned design A′ | Closed for the execution: a prototype of `fromTree` and `toTree` ran on 2 + 1 189 trees, validated by diagram-core `0.7.0` (§6.2). The difference with the design A′ stays open as Q-DS-5. |

**Open.**

| Id | Gap | Effect | Closed by |
|---|---|---|---|
| SG-3 | The neutral profile identity, descriptor documents and base document of bpmn-canvas were not located. | Variant B cannot be sealed; exit X-1 has no compiled profile to bind. No effect on variant A, on exit X-2 or on the common commits. | Q-BC-6 |
| SG-8 | Sources of the pinned lint rules: 3 of 25 read (`label-required`, `superfluous-label`, `conditional-event`). All 25 were executed on the examples, in the verification pass and in round 3. | The summaries of C-09, C-11, C-12, C-13, C-15, C-16 are from general knowledge. | L2e-1 to L2e-5, each rule written from its source |
| SG-9 | No DI generation for a DI-less document and no DOM-free render in bpmn-canvas (§7.1). | LY-1 to LY-8 are requirements, not observations. | Q-BC-2 |
| SG-11 | The Focus node with `diagramType` does not exist in the h2a model read (`H2A:packages/focus/src/model.ts:30`, `:99-104`). | §6.6 states requirements only. | Q-H2A-1 |
| SG-20 | The design-system Focus bridge was not read: of that repository, only `packages/diagram-core`. | The cells of §6.4 about the bridge rest on PLAN:17. | Q-DS-4 |
| SG-21 | Whether the diagram-core releases that ship the skeleton `bpmn@1` are on the registry was not checked. | Fact 4 of §2.1 states what the tags and manifests show, not who installed them. | Q-DS-3 |
| SG-23 | The `(phase, readinessPolicy)` selections of `bpmn@1`, and G0 §7 on the `resultDigest`, were not worked out. | The `severityPolicyDigest` and the `resultDigest` of the entry have no value yet. | Q-EG-2 |
| SG-25 | The fold-group check of a diagram-core view (DC-11) was read, not executed. | That a sub-process or a pool of a `bpmn@1` document folds in a design-system view under variant A is a requirement on the profile (`container` or `foldable`), not an observation. No effect on the chain of CG-4, where bpmn-canvas renders. | Q-DS-1 |
| SG-26 | "diagram-core `0.7.0`" is the source tree of `origin/main`, whose manifest carries that version. No tag `diagram-core-v0.7.0` exists; the registry tarball was not fetched. | The runs hold for that source tree (git tree `1844d7b5…`). A published `0.7.0` built from another tree is not covered. | Q-DS-3 |
| SG-27 | Of the engram-only rules, only the type part of C-01 was coded again in round 3; C-04, C-06, C-18, C-20 and C-21 have never been coded. | The result of C-02, C-03, C-05, C-07, C-08, C-10 and C-17 on the two examples is the one of 27/11, on the same bytes (ND-2). | L2d-1, L2d-2 |
| SG-28 | engram's transcription of the shape accepts a `collection` of `struct` (`EG:src/model-schemas.ts:9`, `diagram-document-shape.ts:10`, `:29-32`; executed, X-10); the executor throws on one (DC-4). | A document that engram's shape checker accepts can crash the design-system validator. `bpmn@1` no longer uses the construct; the other governed profiles were not checked for it. | Q-DS-6 |

---

## Appendix A — Commands and results of round 3 (VR-4)

Environment: Node 22.22.1, `TMPDIR=/tmp`, scratch directory `/tmp/bpmn-r3`, zero Python. The directory belongs to
one run and is not kept: this appendix is the record. Every script is run as `node <script>` from the scratch
directory.

### A.1 Pinned artefacts and how they were built

| Artefact | Command | Result |
|---|---|---|
| `@sentropic/diagram-core` `0.7.0` | `git -C /home/antoinefa/src/sent-tech-design-system archive origin/main packages/diagram-core \| tar -x -C ds`, then `esbuild ds/packages/diagram-core/src/index.ts --bundle --format=esm --platform=node --outfile=diagram-core-0.7.0.mjs` | `origin/main` = `e53923b38d802a70dbdc0874e77964ba77925b97`; git tree of the package `1844d7b5e3ff4677e0ce83f7646227473b3c23a7`, the same at `58602017`; manifest version `0.7.0`; last commit that touches the package `c3341b72`, 26/11; no tag `diagram-core-v0.7.0`. Bundle: 526 969 bytes, sha256 `bb565a64406650eb31ce143c5aa6c5df495bc615fdec5968d420f6b3d02117bf` |
| engram shape checker | `git -C /home/antoinefa/src/graphify archive origin/main src/ontology-guardian src/model-schemas.ts \| tar -x -C eg`, then `esbuild eg/src/ontology-guardian/diagram-document-shape.ts --bundle --format=esm --platform=node --outfile=eg-shape.mjs` | `origin/main` = `1876e6dc09318a6f26b7b13eb4d1a65640f663d5`. Bundle: 8 784 bytes, sha256 `8ed149c0b1361cb19e47b09c10ca1acef240e39d6439e62d6641bf8f4ec405a0` |
| bpmn-canvas codec | `git -C /home/antoinefa/src/bpmn-canvas archive origin/main src package.json \| tar -x -C bc`, then `esbuild bc/src/io/index.ts --bundle --format=esm --platform=node --outfile=bc-io.mjs` | `origin/main` = `0477e92d89d7ef19c61cf216106ba2ea941225dd`. Bundle: 595 169 bytes, sha256 `8349233192859bb0d19bdc4274df1e5e6a24c5017229c9d8f55264639d220e04` |
| esbuild | `/home/antoinefa/src/bpmn-canvas/node_modules/.bin/esbuild` | version `0.28.2`; used to strip types and bundle, nothing else |
| bpmn-moddle, bpmnlint, xmllint-wasm, saxen | imported from `/home/antoinefa/src/bpmn-canvas/node_modules/` | `10.3.1`, `11.15.0`, `5.3.0`, `11.2.0`, read from their manifests |
| OMG schema files | read from `/home/antoinefa/src/bpmn-canvas/node_modules/.cache/bpmn-xsd/` | the five sha256 of §2.2 |

### A.2 Scratch scripts

Prototypes written in round 3 from the text of this file. They belong to no repository.

| Script | Lines | sha256, first 16 digits | Content |
|---|---|---|---|
| `lib/desc.mjs` | 106 | `55d22e1442b23e6e` | descriptor reader: flattening G-9 and G-10, counts, line resolver |
| `lib/xsd.mjs` | 123 | `dcb29fd7303c2ff0` | reader of `BPMN20.xsd` and `Semantic.xsd`: types, content models, substitution groups |
| `lib/model.mjs` | 139 | `1ee873aa62e7d1b7` | tables of §3.8 and §3.9, classes, schema carrier of a slot (W-2, W-4), required slots |
| `lib/lower.mjs` | 197 | `de357cef3d10ac9d` | writer of W-1 to W-7, reference parse, projection, NX, RFC 8785, schema validation |
| `lib/gen.mjs` | 167 | `0c8b46021dff0004` | cell generator: minimal valid instance of a type, placement, one document per cell |
| `lib/binding.mjs` | 271 | `045b1c72e2e6bad5` | profile generator of §3.11, `fromTree`, `toTree`, N-3 |
| `counts.mjs` | 20 | `f5efca324af9574d` | X-2: counts of §3.1 |
| `audit.mjs` | 33 | `daae250791c9f266` | X-2: classes, carriers, slots of several kinds |
| `diff.mjs` | 27 | `83addc1bc43c0c38` | X-6 |
| `matrix.mjs` | 57 | `4018477a266c7243` | X-7 |
| `examples.mjs` | 16 | `d842ce0c35439548` | X-12: chain A |
| `dc.mjs` | 37 | `0ba54b67377b4e7b` | X-3 |
| `dcmatrix.mjs` | 59 | `5839c11a138fcba5` | X-4 |
| `dcneg.mjs` | 77 | `586c54f6e2b5e62f` | X-5 |
| `probes.mjs` | 113 | `2de0b0fc00308837` | X-8, X-11 |
| `tables.mjs` | 75 | `55d0cac8c2cbfb95` | X-2, X-9: order, required slots, tiers, slot-named slots |
| `misc.mjs` | 43 | `91cc7c37ef08aef8` | X-1, X-12: pins, lint |
| `egshape.mjs` | 32 | `97b2adc24828b353` | X-10 |
| `chainb.mjs` | 26 | `852293c173907c80` | X-12: chain B |
| `attrs.mjs` | 21 | `70a66eb5b5bee894` | X-12: attributes kept before NX, both chains |
| `last.mjs` | 70 | `d5295b885d240593` | X-12: structural and normal-form checker |
| `cite.mjs` | 46 | `1b4db5bd8bb41139` | X-13: citations, defaults, neutrality |
| `lintmd.mjs` | 29 | `4e341c86920842bd` | X-13: table columns, ids |

### A.3 Output of the runs

Verbatim, except lines cut at the right and repeated lines removed where marked `…`.

`$ node dc.mjs`

```

=== profile id bpmn@2 ===
validateProfile(scoped-constraints@1): []
contentDiagramDigest: c03a1571360e3bc5502b3569a644412fbb6469e92eaa70ccad50b29873a22547 | preimage bytes 80574
 example-neutral-as-is.json: records {"entities":27,"ports":0,"relations":49} canonical bytes 23426 sha256 edd2b62aab3dbbcf61a99ff35940c9c84831b5f73717e587aecef81177f3fed0
   validateDocument, scoped row : []
   validateDocument, legacy row : 1 diagnostic(s): type-definition-conflict | first: bindings.rows[0] — executor binding for bpmn@2 must use scoped-constraints@1, not legacy-constraints@1
   validateDocument, no bindings: 1 diagnostic(s): type-definition-conflict | first: bindings.bpmn@2 — no executor binding row selects an adapter for profile bpmn@2
   B-G toTree(fromTree(T)) = T : true | fromTree(toTree(D)) = D : true
 example-neutral-to-be.json: records {"entities":49,"ports":1,"relations":99} canonical bytes 45579 sha256 ba7aafbfd75b3cb4305fb08d3648352b16d5bfa533c91e738872dc2d71af828a
   validateDocument, scoped row : []
   validateDocument, legacy row : 1 diagnostic(s): type-definition-conflict | first: bindings.rows[0] — executor binding for bpmn@2 must use scoped-constraints@1, not legacy-constraints@1
   validateDocument, no bindings: 1 diagnostic(s): type-definition-conflict | first: bindings.bpmn@2 — no executor binding row selects an adapter for profile bpmn@2
   B-G toTree(fromTree(T)) = T : true | fromTree(toTree(D)) = D : true

=== profile id bpmn@1 ===
validateProfile(scoped-constraints@1): []
contentDiagramDigest: 3b98c78ca2330abe5538ec39712b8f7f1b1d5dd137a89d3877c431796b3d1294 | preimage bytes 80574
 example-neutral-as-is.json: records {"entities":27,"ports":0,"relations":49} canonical bytes 23426 sha256 f46873a5cfcd13ad579209b8175b2521cc54688363a751fd12161fd605a72b28
   validateDocument, scoped row : 1 diagnostic(s): type-definition-conflict | first: bindings.rows[0] — executor binding for bpmn@1 must use legacy-constraints@1, not scoped-constraints@1
   validateDocument, legacy row : 82 diagnostic(s): attribute-not-in-schema, reference-type-mismatch, endpoint-target-not-allowed | first: entities.entity:DataObjectReference_Request.attributes.name — attribute name is not decl…
   validateDocument, no bindings: 1 diagnostic(s): type-definition-conflict | first: bindings.rows[0] — binding for bpmn@1 does not match the registered bytes
   B-G toTree(fromTree(T)) = T : true | fromTree(toTree(D)) = D : true
 example-neutral-to-be.json: records {"entities":49,"ports":1,"relations":99} canonical bytes 45579 sha256 571b21fa57dfa5356878067a2f7a30b5bad8e3c2cd5dbea0f02d98a0bb557dd2
   validateDocument, scoped row : 1 diagnostic(s): type-definition-conflict | first: bindings.rows[0] — executor binding for bpmn@1 must use legacy-constraints@1, not scoped-constraints@1
   validateDocument, legacy row : 176 diagnostic(s): attribute-not-in-schema, reference-type-mismatch, endpoint-target-not-allowed | first: entities.entity:DataObjectReference_Order.attributes.name — attribute name is not decla…
   validateDocument, no bindings: 1 diagnostic(s): type-definition-conflict | first: bindings.rows[0] — binding for bpmn@1 does not match the registered bytes
   B-G toTree(fromTree(T)) = T : true | fromTree(toTree(D)) = D : true
```

`$ node dcmatrix.mjs`

```
trees 1081 = matrix 1054 + kind-targeted 27 | validateDocument [] and B-G both ways: 1081 | fail 0
kind-targeted cells also lowered: schema-valid, no warning, equal with NX: 27 of 27
records validated in total {"entities":5103,"ports":55,"relations":4614}
distinct record types instantiated: entity 102 of 102 | port 2 of 2 | relation 96 of 96
never instantiated: none
…
```

`$ node dcneg.mjs`

```
baseline: 0
-- refused natively by diagram-core
 reference attribute to an id that does not exist                           -> dangling-reference (1)
 reference attribute of another kind (entity where a relation is expected)  -> reference-type-mismatch (2)
 reference attribute to an entity of a type outside targetTypes             -> reference-target-type (1)
 attribute the type does not declare                                        -> attribute-not-in-schema (1)
 instance of an abstract type (bpmn:FlowNode)                               -> abstract-instantiated, endpoint-target-not-allowed (2)
 instance of a type of tier out (bpmn:Choreography)                         -> abstract-instantiated (1)
 sequence flow whose source is a participant                                -> endpoint-target-not-allowed (1)
 sequence flow without target                                               -> endpoint-cardinality-violation (1)
 relation with three endpoints                                              -> limit-exceeded, endpoint-cardinality-violation (2)
 missing required attribute (targetNamespace)                               -> attribute-required-missing (1)
 enumeration literal outside the set                                        -> enum-value-not-allowed (1)
 integer slot with a fraction                                               -> quantity-not-integer (1)
 data input port with direction out                                         -> port-direction-not-allowed (1)
 port whose owner is not an entity                                          -> reference-type-mismatch (1)
 two parents through the same containment type                              -> hierarchy-multiple-parents (1)
 containment cycle inside one containment type                              -> hierarchy-cycle (1)
 documentation attached to the definitions (per-type exclusion of §3.8)     -> endpoint-target-not-allowed (1)
 a process as parent of the replaced slot FlowElementsContainer.flowElements (G-9) -> endpoint-target-not-allowed (1)
 containment record without index                                           -> attribute-required-missing (1)
 record key different from the record id                                    -> dangling-reference, record-key-mismatch (6)
 leading underscore in a local id                                           -> malformed-ref (1)
-- accepted by diagram-core, refused by the engram validator
 entity record with no containment record (orphan)                          -> [] (accepted)
 node with two parents through two different containment types              -> [] (accepted)
 two children with the same index in one slot                               -> [] (accepted)
 message flow record as a child of flowElements                             -> [] (accepted)
 reference attribute to a port of another type (dataInputRefs -> a data output) -> [] (accepted)
 port whose owner differs from its containment parent                       -> [] (accepted)
 endpoints listed target first                                              -> [] (accepted)
-- contract probes
 struct, targetTypes [Expression], value of type Expression                 -> [] (accepted)
 struct, targetTypes [Expression], value of the subtype FormalExpression    -> struct-type-not-allowed @ entities.entity:h.attributes.a
 struct, targetTypes [Expression, FormalExpression], value FormalExpression -> [] (accepted)
 collection of struct, one struct item                                      -> THROWS TypeError: validateScalar(...) is not iterable (cannot read property undefined)
 collection of struct, item with an undeclared field                        -> THROWS TypeError: validateScalar(...) is not iterable (cannot read property undefined)
 collection of struct, item of an undeclared type                           -> THROWS TypeError: validateScalar(...) is not iterable (cannot read property undefined)
 collection of text (control)                                               -> [] (accepted)
```

`$ node diff.mjs`

```
concrete types 120 cells (type x non-virtual flattened slot) 1203 with a carrier 928 {"attribute":374,"containment":410,"none":275,"element":141,"body":3}
divergences 275 | not covered by an exclusion or tier out: 0
…
OPEN:
```

`$ node matrix.mjs`

```
usable concrete types 108 | placeable 108 | not placeable: none
cells 1054 | lowered 1054 | pass (schema-valid, no reader warning, equal with NX) 1054 | fail 0 | ms 3298
different without NX (differentBefore): 1054 of 1054
pass by carrier form {"containment, type-named":596,"attribute":232,"element":122,"containment, slot-named":61,"attr/scalar":40,"body":3}
```

`$ node examples.mjs`

```
example-neutral-as-is.json file bytes 9394 sha256 18cb94d92d8d2f34c60971b307a0582999a2b6ba83b63e9b8b08b1c1f04f18f4 | jcs sha256 510bedbfafede13d314906b0ecff48c42f0d924002af7b826ab798db4d6eca36 nodes 38
  lowered bytes 6618 sha256 7b1ab203c01ed328b065a4c7d764a17dd7b508ce558f25f548914727f48df6d4 deterministic true | moddle warnings 0 | equal before NX false | equal after NX true | XSD errors 0 []
example-neutral-to-be.json file bytes 18613 sha256 3a7cb62dab4e36465eff00314e82f4e1a54a6c885ae8f3646ad57f7134a6eeee | jcs sha256 7944763e37fdfd038be963ea05acde94b236bb7c21d99b681a775d3f2b3b9fc8 nodes 73
  lowered bytes 13213 sha256 a3e3cb646ec3075f16987575812123074c591a4576f2fde889542f69142bcfec deterministic true | moddle warnings 0 | equal before NX false | equal after NX true | XSD errors 0 []
```

`$ node tables.mjs`

```
== E2 one instance per type holding every slot at once
  schema order (W-4): types 108 | slots set 734 | schema-valid, no warning, equal with NX: 108
  same trees through M-A: validateDocument [] and B-G both ways: 108 of 108
  control, descriptor order (G-10): schema-invalid for 10 types:
    GlobalTask                 Element 'supportedInterfaceRef': This element is not expected. Expected is one of ( ioBinding, resourceRole, performer, humanPerformer, potentialOwner
    Process                    Element 'supportedInterfaceRef': This element is not expected. Expected is one of ( ioBinding, auditing, monitoring, property, laneSet, flowElement, a
    GlobalManualTask           Element 'supportedInterfaceRef': This element is not expected. Expected is one of ( ioBinding, resourceRole, performer, humanPerformer, potentialOwner
    GlobalUserTask             Element 'supportedInterfaceRef': This element is not expected. Expected is one of ( ioBinding, resourceRole, performer, humanPerformer, potentialOwner
    LinkEventDefinition        Element 'source': This element is not expected.
    OutputSet                  Element 'optionalOutputRefs': This element is not expected. Expected is ( inputSetRefs ).
    DataStoreReference         Element 'auditing': This element is not expected.
    DataObjectReference        Element 'auditing': This element is not expected.
    GlobalScriptTask           Element 'supportedInterfaceRef': This element is not expected. Expected is one of ( ioBinding, resourceRole, performer, humanPerformer, potentialOwner
    GlobalBusinessRuleTask     Element 'supportedInterfaceRef': This element is not expected. Expected is one of ( ioBinding, resourceRole, performer, humanPerformer, potentialOwner
  static inversions (descriptor position before, schema position after):
    bpmn:CallableElement.ioSpecification before bpmn:CallableElement.supportedInterfaceRef => GlobalTask,Process,GlobalManualTask,GlobalUserTask,GlobalScriptTask,…(6)
    bpmn:TimerEventDefinition.timeCycle before bpmn:TimerEventDefinition.timeDuration => TimerEventDefinition
    bpmn:LinkEventDefinition.target before bpmn:LinkEventDefinition.source => LinkEventDefinition
    bpmn:OutputSet.inputSetRefs before bpmn:OutputSet.optionalOutputRefs => OutputSet
    bpmn:OutputSet.inputSetRefs before bpmn:OutputSet.whileExecutingOutputRefs => OutputSet
    bpmn:ItemAwareElement.dataState before bpmn:FlowElement.auditing => DataStoreReference,DataObjectReference
    bpmn:ItemAwareElement.dataState before bpmn:FlowElement.monitoring => DataStoreReference,DataObjectReference
    bpmn:ItemAwareElement.dataState before bpmn:FlowElement.categoryValueRef => DataStoreReference,DataObjectReference
…
== E8 required slots derived from the schema
  required slots (usable slot table): 48 | schema choices reached from concrete types: 2 choice@Semantic.xsd:1317, choice@Semantic.xsd:1520
…
== E10 tiers
  core 70 distinct 70 | unknown: none | abstract or out: none
…
  partition: 120 of 120
  classes of core: {"K-1":65,"K-2":2,"K-3":3} | of extended: {"K-1":35,"K-4":2,"K-3":1}
…
== E11 containment slots written under the slot name (W-2)
  containment slots held by a usable type: 85 | slot-named: 25 | type-named: 60 | mixed: 0
…
  type-named slots whose type name equals the slot name: 16 | by rule: flag 21 local 4 type 60
  flagged slots among all own properties: 21 | flagged but not slot-named here: none
```

`$ node audit.mjs`

```
K-1 108 | usable 100 
K-2 2 | usable 2 :: DataInput, DataOutput
K-3 4 | usable 4 :: ConversationLink, SequenceFlow, MessageFlow, Association
K-4 6 | usable 2 :: Extension[out], ExtensionDefinition[out], ExtensionAttributeDefinition[out], ExtensionElements[out], InputOutputBinding, Import
usable by class {"K-1":100,"K-4":2,"K-2":2,"K-3":4}
  has sourceRef/targetRef: DataAssociation sourceRef many: true targetRef many: false => K-1
  has sourceRef/targetRef: DataInputAssociation sourceRef many: true targetRef many: false => K-1
  has sourceRef/targetRef: DataOutputAssociation sourceRef many: true targetRef many: false => K-1
  has sourceRef/targetRef: ConversationLink sourceRef many: false targetRef many: false => K-3
  has sourceRef/targetRef: SequenceFlow sourceRef many: false targetRef many: false => K-3
  has sourceRef/targetRef: MessageFlow sourceRef many: false targetRef many: false => K-3
  has sourceRef/targetRef: Association sourceRef many: false targetRef many: false => K-3
…
value types (K-4) and the slots that hold them: bpmn:BaseElement.extensionElements[excluded], bpmn:ExtensionDefinition.extensionAttributeDefinitions*[out], bpmn:CallableElement.ioBinding*, bpmn:Definitions.imports*, bpmn:Defini…
profile: entityTypes 131 (abstract 29) portTypes 2 relationTypes 96 = K-3 4 + containment 85 + reference 7
attribute kinds: {"text":69,"reference":52,"collection<reference>":24,"enum":9,"boolean":23,"quantity":98}
```

`$ node egshape.mjs`

```
exports: checkSemanticShape
example-neutral-as-is.json bpmn@2 checkSemanticShape -> null
example-neutral-as-is.json bpmn@1 checkSemanticShape -> null
example-neutral-to-be.json bpmn@2 checkSemanticShape -> null
example-neutral-to-be.json bpmn@1 checkSemanticShape -> null
generated documents checked: 1162 | refused by checkSemanticShape: 0
  control: entities as an array -> "entities"
  control: missing schemaVersion -> "schemaVersion"
  control: extra key parent on an entity -> "entities.entity:Process_PurchaseRequest.parent"
  probe: collection-of-struct VALUE on an entity -> null
  probe: collection-of-struct SCHEMA in a type definition -> null
  control: collection-of-collection SCHEMA -> "typeDefinitions.T.attributes.0.item"
```

`$ node misc.mjs`

```
bpmnlint 11.15.0 | recommended rules 26 error 19 warn 7
sheet rules evaluated on the semantic tree: 25 error 19 warn 6
 example-neutral-as-is.json: rules run 25, findings 0 
 example-neutral-to-be.json: rules run 25, findings 0 
 control (a task without name): label-required:Task_FillForm:error
== E7 pins
  resources/bpmn/json/bpmn.json 60407 2956 ae16ae96f24115f461ac6f57133546b88306fb37542f2d70c49f67b14d9400e7
  resources/bpmn/json/bpmndi.json 4077 192 047c57936c9c9cce6d5d9da7c07e80fbdcb8dfa00ac734f60e97b680f44d03aa
  resources/bpmn/json/dc.json 1774 98 91e124b7af094303e60af5f493e56587705af34de926a43915f469bbbbce42e9
  resources/bpmn/json/di.json 4866 237 dfe43b92531ea584c90a043c66c43ec2caeafc9473b11b00609cc679ddf74057
  resourcesDigest 2c117c6928ba7c37e075d3a2684ea897f8b10fac68c3255fcb78dbecff12e308
  LICENSE 3082b548bd9c98364ebbed1cbd40bfe1721c7edf2376f26f25fb06c729cc077a | bpmn-moddle 10.3.1 | xmllint-wasm 5.3.0
  BPMN20.xsd    1941 a07c159cb0594573dd7c97b1370dd116112378f377e43c89a8bf512ac5030705 | CR removed 4c5e3d2c8e14c9e51cd0fc9f857ab9f53d761d04ba405be0e652efe8953204a7 = moddle copy true
  Semantic.xsd  62507 c4318842f7d2bbc262d7954c9452c501db16f0868eac0b8732ec5d7fb384d9a7 | CR removed aa37542753e49d53838fc91da3581cf2de28dabd0244ce71ace1baaa707fdadc = moddle copy true
  BPMNDI.xsd    4010 f0dff1cd559d1514d8ebfc8c646f58402bcaced27ec22e2aa6456c2dcc80b038 | CR removed 1bfaab6a1e3b4184055100b15d1404e3414601fd47768feb7e932b4cd49fe77f = moddle copy true
  DC.xsd        1324 a2f90e5ad9bb48c6915e4e034b4e27ac838264a1d4f27bfc70dbdfc69351312d | CR removed b325cd3c0d03628d5a4e10f78a1e8816b4344a2b35c459b4f5ca1a9c71097590 = moddle copy true
  DI.xsd        3470 8220b179c175572df74e08a51bffabe957867962035cee7b5fee0b6acb4c4498 | CR removed 62fa0d89138ac5de62152061be07c899a74e7b983c0486dc6803113e1a5f94a2 = moddle copy true
== soft negative: two parents through two different containment types
  diagram-core: [] (accepted)
  toTree: node entity:Task_ReviewRequest is contained twice
```

`$ node chainb.mjs`

```
   options {"format":true,"preamble":true} bytes 6111 sha256 12bb96ac8e202d924049492b460c2a5bb19626388c67332fafcd30c2c3374d1e diagnostics 0
   options {"format":false,"preamble":true} bytes 5617 sha256 aa7aa7be2487dfb2e8261a9544266a8adc28dae1ce9fd5fa6258709ed3997e77 diagnostics 0
   options {"format":true,"preamble":false} bytes 6072 sha256 9578c9c6ac160314527a3b4dff1f0bb7fcfca282e5038965de0c568f96c09055 diagnostics 0
   options {"format":false,"preamble":false} bytes 5578 sha256 ebcea2ff75b5f98c41752511993763155633277f478b9e28d72ef1cf131c41ff diagnostics 0
example-neutral-as-is.json | codec fixed point true | serialiser bytes 6111 diagnostics [] | schema valid | equal before NX false with NX true | crossed A->canvas reader true B->scratch projection true
   options {"format":true,"preamble":true} bytes 12299 sha256 31311f8d73f4824f1a21df374290ce120fdbbeba377b6561aa9a7835db5bd602 diagnostics 0
   options {"format":false,"preamble":true} bytes 11191 sha256 abb5354a9ce142d660ad2911ae0c3f04e0ef630ad16af9252e5bcea250cc1b8b diagnostics 0
   options {"format":true,"preamble":false} bytes 12260 sha256 e074ac2ae0982fcc2d31fd935500fb7b34e8da3f4391024dfd58546e7a135790 diagnostics 0
   options {"format":false,"preamble":false} bytes 11152 sha256 d134fcd8422d4be23a96072d92cbb866d3bcb28d72be62df3fb45107c02a2fb6 diagnostics 0
example-neutral-to-be.json | codec fixed point true | serialiser bytes 12299 diagnostics [] | schema valid | equal before NX false with NX true | crossed A->canvas reader true B->scratch projection true
```

`$ node attrs.mjs`

```
example-neutral-as-is.json 
  chain A: 1 attribute(s) on 1 element(s): $.$attrs["xmlns:bpmn"] | xmlns decls in XML: 1 | xsi:type in XML: 0 | warnings 0
  chain B: 1 attribute(s): the same as chain A | parse diagnostics 0
  NX-4 input data-origin: task tag userTask | reader warnings: 1 unknown attribute <data-origin>
example-neutral-to-be.json 
  chain A: 4 attribute(s) on 3 element(s): $.$attrs["xmlns:bpmn"] ; $.$attrs["xmlns:xsi"] ; $.rootElements[1].flowElements[5].eventDefinitions[0].timeDuration.$attrs["xsi:type"] ; $.rootElements[1].flowElements[25].conditionExp…
  chain B: 4 attribute(s): the same as chain A | parse diagnostics 0
  NX-4 input data-origin: task tag userTask | reader warnings: 1 unknown attribute <data-origin>
```

`$ node last.mjs`

```
example-neutral-as-is.json S/N findings: 0 
example-neutral-to-be.json S/N findings: 0 
generated trees checked: 1162 | with a finding: 0 
  control null                               -> S-8 $.name
  control unknown slot                       -> S-3 $.colour: unknown slot
  control excluded slot                      -> S-3 $.documentation: excluded slot
  control leading underscore id              -> S-5 $.rootElements[2]: id _m ; S-7 $.rootElements[0].messageFlows[0].messageRef: Message_PurchaseOrder resolves to nothing
  control dangling reference                 -> S-7 $.rootElements[0].participants[0].processRef: Nope resolves to nothing
  control default missing                    -> N-1 $.expressionLanguage: default not explicit
  control required missing                   -> S-11 $.targetNamespace: required
  control empty string                       -> N-7 $.name: empty
  control tier out type                      -> S-2 $.rootElements[4]: tier out Choreography
  control control character                  -> S-9 $.name
ids as-is 38 to-be 73 common 28 type changes 0
isAttr and isMany: 0 | entries without superClass: BaseElement,Extension,ExtensionDefinition,ExtensionAttributeDefinition,ExtensionElements,InputOutputBinding,InteractionNode,Import
```

`$ node probes.mjs`

```
== E1 excluded slots: candidate forms
 Definitions.documentation
  documentation child of definitions                         schema: INVALID (Element 'documentation': This element is not expected. Expected is one of ( import, extension, )
                                                             reader: no warning | documentation read: ["x"]
 Documentation.documentation
  one documentation nested in a documentation                schema: valid   
                                                             reader: no warning | outer: {"$type":"bpmn:Documentation","id":"A","documentation":[{"$type":"bpmn:Documentation","id":"B","text":"in","textFormat":"text/plain"}],"te…
  two documentations nested in a documentation               schema: INVALID (Element 'documentation': This element is not expected.)
                                                             reader: no warning | outer: {"$type":"bpmn:Documentation","id":"A","documentation":[{"$type":"bpmn:Documentation","id":"B","text":"in","te
 Lane.partitionElement
  slot-named, no xsi:type                                    schema: INVALID (Element 'partitionElement': The type definition is abstract.)
                                                             reader: no warning | $type read: bpmn:BaseElement
  type-named child <process>                                 schema: INVALID (Element 'process': This element is not expected. Expected is one of ( documentation, extensionE)
                                                             reader: no warning | slot read: ["$type","id","partitionElement"]
  slot-named with xsi:type="bpmn:tProcess"                   schema: valid   
                                                             reader: no warning | $type read: bpmn:BaseElement
 Activity.boundaryEventRefs
  child <boundaryEventRefs>                                  schema: INVALID (Element 'boundaryEventRefs': This element is not expected. Expected is one of ( documentation, )
                                                             reader: no warning
 ItemDefinition.import
  attribute import                                           schema: INVALID (Element 'itemDefinition', attribute 'import': The attribute 'import' is not allowed.)
                                                             reader: 1 warning(s): unresolved reference <x>
 Transaction.protocol
  attribute protocol                                         schema: INVALID (Element 'transaction', attribute 'protocol': The attribute 'protocol' is not allowed.)
                                                             reader: no warning
 Participant.endPointRefs
  descriptor name <endPointRefs>                             schema: INVALID (Element 'endPointRefs': This element is not expected. Expected is one of ( documentation, exten)
                                                             reader: no warning | read: ["E"]
  schema name <endPointRef>                                  schema: valid   
                                                             reader: 1 warning(s): unparsable content <bpmn:endPointRef> detected
  | read: undefined
 ConversationNode.messageFlowRefs
  descriptor name <messageFlowRefs>                          schema: INVALID (Element 'messageFlowRefs': This element is not expected. Expected is one of ( documentation, ex)
                                                             reader: no warning | read: ["MF"]
  schema name <messageFlowRef>                               schema: valid   
                                                             reader: 1 warning(s): unparsable content <bpmn:messageFlowRef> detected
 ParticipantAssociation.innerParticipantRef / outerParticipantRef
  attributes (descriptor form)                               schema: INVALID (Element 'participantAssociation', attribute 'innerParticipantRef': The attribute 'innerParticip)
                                                             reader: no warning | read: {"$type":"bpmn:ParticipantAssociation","id":"PA","innerParticipantRef":"P1","outerParticipantRef":"P2"}
  child elements (schema form)                               schema: valid   
                                                             reader: 2 warning(s): unparsable content <bpmn:innerParticipantRef> detected
 colum | read: {"$type":"bpmn:ParticipantAssociation","id":"PA"}
 GlobalScriptTask.script
  attribute script (descriptor form)                         schema: INVALID (Element 'globalScriptTask', attribute 'script': The attribute 'script' is not allowed.)
                                                             reader: no warning | read: "x"
  child <script> (schema form)                               schema: valid   
                                                             reader: 1 warning(s): unparsable content <bpmn:script> detected
 neste | read: undefined
 ItemAwareElement / DataAssociation (tier out)
  <itemAwareElement> as a root child                         schema: INVALID (Element 'itemAwareElement': This element is not expected. Expected is one of ( import, extensio)
                                                             reader: 1 warning(s): unparsable content <bpmn:itemAwareElement> detected
  <dataAssociation> in a task                                schema: INVALID (Element 'dataAssociation': This element is not expected. Expected is one of ( documentation, ex)
                                                             reader: 1 warning(s): unparsable content <bpmn:dataAssociation> detected
 Four slots the round-2 rule W-2 wrote under a type name: both forms, documents built by the cell generator
  CorrelationPropertyRetrievalExpression.messagePath as <formalExpression> (round-2 W-2) schema: INVALID (Element 'formalExpression': This element is not expected. Expected is one of ( documentation, e)
                                                             reader: no warning | slot read: ["messagePath"] $type bpmn:FormalExpression
  CorrelationPropertyRetrievalExpression.messagePath as <messagePath> (round-3 W-2) schema: valid   
                                                             reader: no warning | slot read: ["messagePath"] $type bpmn:FormalExpression
  CorrelationPropertyBinding.dataPath as <formalExpression> (round-2 W-2) schema: INVALID (Element 'formalExpression': This element is not expected. Expected is one of ( documentation, e)
                                                             reader: no warning | slot read: ["dataPath"] $type bpmn:FormalExpression
  CorrelationPropertyBinding.dataPath as <dataPath> (round-3 W-2) schema: valid   
                                                             reader: no warning | slot read: ["dataPath"] $type bpmn:FormalExpression
  ComplexBehaviorDefinition.condition as <formalExpression> (round-2 W-2) schema: INVALID (Element 'formalExpression': This element is not expected. Expected is one of ( documentation, e)
                                                             reader: no warning | slot read: ["condition"] $type bpmn:FormalExpression
  ComplexBehaviorDefinition.condition as <condition> (round-3 W-2) schema: valid   
                                                             reader: no warning | slot read: ["condition"] $type bpmn:FormalExpression
  ComplexBehaviorDefinition.event as <implicitThrowEvent> (round-2 W-2) schema: INVALID (Element 'implicitThrowEvent': This element is not expected. Expected is ( event ).)
                                                             reader: no warning | slot read: ["event"] $type bpmn:ImplicitThrowEvent
  ComplexBehaviorDefinition.event as <event> (round-3 W-2)   schema: valid   
                                                             reader: no warning | slot read: ["event"] $type bpmn:ImplicitThrowEvent
== E3 mixed content, redundant xsi:type, strings
  children + body, FormalExpression and Expression: schema valid | warnings 0 | equal before NX false | equal with NX true
          <bpmn:conditionExpression xsi:type="bpmn:tFormalExpression" id="E" language="urn:l"><bpmn:documentation id="D1" textFormat="text/plain">Note</bpmn:documentation><bpmn:documentation id="D2" textFormat="text/plain">Note…
          <bpmn:conditionExpression id="E2"><bpmn:documentation id="D3" textFormat="text/plain">Plain</bpmn:documentation>plain text</bpmn:conditionExpression>
  xsi:type="bpmn:tExpression" on a plain Expression          schema: valid   
                                                             reader: no warning | $attrs {"xsi:type":"bpmn:tExpression"} -> after NX null
  empty                        attribute: kept | body: LOST (absent) | text child: kept
  space only                   attribute: kept | body: LOST (absent) | text child: CHANGED to ""
  tab LF CR                    attribute: kept | body: kept | text child: kept
  & < > "                      attribute: kept | body: kept | text child: kept
  leading and trailing space   attribute: kept | body: kept | text child: kept
  non-ASCII                    attribute: kept | body: kept | text child: kept
== NX-4 negatives
  example-neutral-as-is.json:
    data-origin on a task: differs, kept UserTask["data-origin"]
    xsi:type=bpmn:tTask on a typed task: differs, kept UserTask["xsi:type"]
    xmlns:bpmn again on process: differs, kept Process["xmlns:bpmn"]
    xmlns:acme on the root: differs, kept Definitions["xmlns:acme"]
    default xmlns on the root: differs, kept Definitions["xmlns"]
  example-neutral-to-be.json:
    data-origin on a task: differs, kept UserTask["data-origin"]
    xsi:type=bpmn:tTask on a typed task: differs, kept UserTask["xsi:type"]
    xmlns:bpmn again on process: differs, kept Process["xmlns:bpmn"]
    xmlns:acme on the root: differs, kept Definitions["xmlns:acme"]
    default xmlns on the root: differs, kept Definitions["xmlns"]
```


---

## Appendix B — Record of round 2 (unchanged)

The table of round 2, the verification pass of 27/11 and its actions, as they stood before round 3. Other
sections cite the ids VC-1 to VC-15 and V-1 to V-5. Where a row is superseded by round 3, the row of "Round 3
changes" at the top of this file prevails.

### B.1 Round 2 changes

Finding ids are those of `REVIEW-spec-bpmn-r1.md` (`REV`). The last column is the result of the verification
pass of 27/11 (actions V-1 to V-5, §0.4).

| Finding | How it is folded | Where closed | Verification status (27/11) |
|---|---|---|---|
| B-1 lowering split, pin discipline | engram lowers to semantic BPMN 2.0 XML without DI and without extension and owns the round-trip check; bpmn-canvas `./layout` adds DI and renders. bpmn-moddle 10.3.1 resources vendored in engram as sha256-pinned files, no npm runtime dependency, one digest-equality test on each side. The false dependency of engram lots on bpmn-canvas is removed. Every row of REV Section A is applied. | Scope; D7a, D7b, D8 (§1); §2.2; §5; §6.6; §7.2, §7.3, §7.4; §8.4; §9; §10 | **Verified.** PLAN:15, :16, :22 re-read. The four digests recomputed, equal (§2.2); `resourcesDigest` computed. W-1 to W-7 executed by a scratch writer: schema-valid, round-trip exact with NX (§7.5). Two gaps found by building it and closed: W-7 did not fix the empty-element form nor the scalar formats; W-4 had no tie-break. LY-3 reworded at tree level (§7.3). |
| B-2 (1) instance format and I-9 | No format is chosen. Variant A (diagram-core semantic document, `profileRefs: ["bpmn@1"]`) and variant B (bpmn-canvas `DocumentEnvelope` v1) are written side by side, each with its I-9 analysis, the three needs of h2a, the replacement of bpmn-js and its cost. The reviewer's finding that B contradicts I-9 is stated with its evidence. Choice marked **owner decision pending**. | §6.1–§6.5; D5 (§1) | **Verified; still open.** I-9 and G0 §1.2 read first-hand (`G0:82`, `G0:124-133`): the quotations are exact. Four statements of the binding sources about the two representations were found and added to §6.4, without a choice: `M3:58`, `M3:318`, `COV:42-44`, `COV:697-699`. |
| B-2 (2) diagram-core `Profile` shape unmapped | Binding of the generated profile to the shape: profile fields, type classification, attribute kinds, bounded collections, no port required at a relation end. | §3.11; D4 (§1) | **Corrected.** The shape was read on `origin/main`. Five assumed names of round 2 were wrong: records are maps keyed by reference, not arrays; a record has no parent field, containment is a hierarchy relation type; `struct` is `{ type, fields }` and `collection` is `{ items }`; a relation type declares `roles`, a relation instance `endpoints`; `limits` has three fixed fields. §3.11 and §6.2 are rewritten; the new excerpt passes the engram shape checker. New finding: the pinned A′ design classifies every id-bearing type as an entity (`COV:247-257`), unlike K-1 to K-4 (Q-DS-5). |
| B-2 (3) id collision with the design-system skeleton `bpmn@1` | Stated as an open decision with its two exits; this file keeps the working label `bpmn@1`. | §2.1; Q-OWN-2 (§10) | **Verified and strengthened.** The skeleton was read (`ds-skeletons-ts.bytes:28`, `:46-111`). The frozen M3 specification names `bpmn@2` as the generated target and keeps `bpmn@1` registered (`M3:64`, `:318`, `:6423`). The id `bpmn@1` ships in every tagged release of diagram-core. The premise of exit E-2 does not hold as written. |
| B-3 admission and receipts | Catalog record, receipt base and the three receipt arms written with the field names of `catalog.ts`, `admission.ts` and G0 §5.4–§5.5; no custom field. The guardian executes no library. The two-library `bpmn-parity` gate is stated with its exits. | §8.1–§8.3; §7.6 | **Corrected.** `catalog.ts`, `admission.ts`, G0 §5.3–§5.5 and M3 §7.4.4 read first-hand. Seven statements of round 2 were wrong or incomplete (listed below, VC-5 to VC-11). §8 is rewritten; exit X-1 of round 2 is withdrawn and the recommendation of §8.3 is revised. |
| B-4 round trip fails on `$attrs` | Parse-back normalisation NX-1..NX-4 (pinned namespace declarations and redundant `xsi:type`), strict refusal of every other foreign attribute; evidence on both examples; dedicated fixture. | N-4 (§4.4); §7.5; commit L3a (§9) | **Proven by execution** on the current bytes of both examples: the round trip fails without NX and passes with NX, with exactly the artefacts predicted (1 attribute; 4 attributes on 3 elements). Five NX-4 negative inputs fail as required. A fixture over the 15 slots serialised with `xsi:type` passes. |
| M-1 customisation | Presentation customisation = generic style config + `--st-*` variables + DS theme passed with `--theme-css`; proofs: G0 `theme-invariance`, post-layout invariance B-L, brand check. A tenant lint policy is a separate G0 `profile` layer, not customisation. | §5 | **Verified.** PLAN:16; `G0:754`, `G0:771`, `G0:804`; `catalog.ts:263-267`, `:469-483`; `admission.ts:148`. |
| M-2 bpmn-canvas read on a stale branch | `origin/main` is `0477e92d`; `./io` exports close SG-10; `./layout` boundary stated; the behavioural changes are taken over. | §0.2; §6.3; §7.1; §11 | **Closed.** Every `BC:` citation re-read with `git show origin/main:…`. Four cited files differ from the working tree; their line numbers are replaced. One change the review did not list: the identity comparison of `validate.ts` is replaced by a compatibility preflight (§6.3). "40 files ahead" is corrected: the branches diverge (§7.1). |
| M-3 three relayed errors (R5, R6, R8) | Corrected; R7 clarified; the sentence of PLAN:44 is flagged for correction by engram. | §0.3; A-5 (§8.4) | **Verified.** R1 to R9 read first-hand, all as stated. |
| M-4 required slots, non-id types, `replaces` | Required-slot table rebuilt from the cached OMG `BPMN20.xsd` and `Semantic.xsd`; rule G-9 for `replaces`; the seven types without id are classified. | §4.2; G-9 (§3.1); §3.10 | **Verified mechanically.** The derivation from the XSD gives 50 required slots and 2 exclusive groups: identical to the hand table. Exactly two `replaces`. Seven types without id. New: six descriptor slots have no form that is both schema-valid and readable by the reference reader; they are excluded and one type moves to tier `out` (§3.8, §3.9). |
| M-5 C-14 versus `label-required`; 27 versus 26 rules | C-14 rewritten from the rule source; the rule sheet names 25 rules explicitly, the two DI rules belong to the post-layout stage. | §4.3 | **Verified.** 26 recommended rules, 27 factories, three rule sources re-read. The 25 rules executed with bpmnlint 11.15.0 on both examples: no finding. One statement corrected: `severityPolicyDigest` is not the digest of the rule table (VC-9). |
| M-6 lots not buildable | §9 is a list of test-first commits of at most 150 counted lines, including engram's lowering; commits that depend on the format are listed per variant. | §9 | **Revised after V-1.** The tree-to-document mapping moves to the common commits, because G0 defines the bijection receipt on it (VC-7); the parity commit follows the exit of §8.3. Estimate updated. |
| m-1 stale PLAN line numbers | PLAN re-read at 65 lines; every citation checked. | §0.2 and throughout | **Verified.** Every `PLAN:` and `ADD:` citation of this file checked against the text. |
| m-2 pin shapes, `exporterVersion` | G0 `Pin` and bpmn-canvas `IdentityPin` distinguished; `exporterVersion` is `1.0.0-draft.2` in both examples and is never a pin. | §2.3; examples | **Verified.** `types.ts:14-18`, `admission.ts:111-114`, `envelope.ts:7`, `contracts.ts:98`. Catalog pins of diagram profiles are `{ id: "<name>", version: "<n>.0.0", … }`. |
| m-3 engram baseline, `FormalExpression` | Baseline `570eaead5`; the to-be example carries one `bpmn:FormalExpression` condition and one timer duration, the as-is example one plain `bpmn:Expression`. | §0.2; §6.7; §7.5 | **Verified.** `570eaead5` and `32961e329` are identical on the guardian files (`git diff`, empty). Both `xsi:type` cases executed. |
| m-4 source-gap register | Gaps closed or narrowed; new gaps registered. | §11 | **Updated.** SG-1, SG-2, SG-4, SG-5, SG-6, SG-13 to SG-19 closed or narrowed by this pass; five new gaps registered. |

### B.2 Verification pass of 2026-11-27

The author run of round 2 had no working shell. This pass had one. It ran the five actions of §0.4 in the
scratch directory `/tmp/bpmn-r2-verify` (Node 22.22.1, zero Python). Nothing was written outside that directory
and the folder of this file, and no repository was modified: sources were read with `git show origin/main:…` and
`git archive`.

**What the verification changed in this file.** A row is a statement of round 2 that a first-hand reading or a
run showed wrong, incomplete or unproven.

| Id | Was | Is now | Where |
|---|---|---|---|
| VC-1 | `EG:spec/SPEC_EVOL_GD_BPMN_MODDLE_COVERAGE.md` cited as an engram file | That file is a design-system specification. engram pins a byte copy as corpus evidence. Alias `COV`. | §0.2, §2.1 |
| VC-2 | Exit E-2: record that the skeleton `bpmn@1` "was never published outside private fixtures" | The skeleton id ships in every tagged release of diagram-core, and the frozen M3 specification keeps it registered. E-2 needs an amendment and a removal. | §2.1 |
| VC-3 | Variant A excerpt with arrays, `parent`, `slot`, `{ kind: "struct", value }` | Document shape as on `origin/main`; new excerpt checked by `checkSemanticShape`. Containment and order are relation records and explicit indexes. | §3.11, §6.2 |
| VC-4 | Ids match `^[A-Za-z_]…` | Ids start with a letter: diagram-core local ids refuse a leading underscore. | S-5 (§4.1) |
| VC-5 | `family` and `generatedBpmn` listed as catalog record fields | They are fields of the admission projection, not of the serialised payload. | §8.1 |
| VC-6 | `basePin` and `bijectionEvidence`: content `unknown` | `basePin` is the profile's own pin; `bijectionEvidence` is `{ evidenceState: "unresolved" }` until the receipt exists. | §8.1 |
| VC-7 | `roundTripEvidenceRef` = evidence of the XML round trip; the graph check B-G optional under variant B | G0 defines the bijection receipt as the round trip between moddle JSON and the diagram-core state, with descriptor coverage. B-G is needed in both variants. | §7.4, §8.2, §9 |
| VC-8 | `severityPolicyDigest: null` on the bijection receipt | `null` is refused when the entry pins a rule sheet; the receipt carries the selection digest. | §8.2 |
| VC-9 | `severityPolicyDigest` = digest of the rule table; `evaluatedStack.resultEvidence.digest` = digest of the evidence file | The first is the sha256 of the canonical `{ phase, readinessPolicy, settings }`; the second is the `resultDigest` of the evaluated stack. | §4.3, §8.2 |
| VC-10 | `bpmn-parity` fields listed flat | They sit in `proofBindings`, with `corpusAuthority`, `profilePin` and `severityPolicyDigest`; the corpus authority tag is fixed and its manifest digest must equal the entry `corpusDigest`. | §8.2 |
| VC-11 | Exit X-1: the two implementing libraries are the engram module and bpmn-canvas | G0 names the JavaScript library and its existing twin, over the pinned parity corpus. X-1 as written in round 2 is withdrawn; the recommendation is revised. | §8.3 |
| VC-12 | Envelope validation refuses a different `profileIdentity` at `validate.ts:66` | On `origin/main` a compatibility preflight with typed codes replaces that comparison. | §6.3 |
| VC-13 | Five `MD:` ranges one line too long; "bpmn-canvas `origin/main` is 40 files ahead" | Ranges corrected; `src/` differs by 37 files, and the two branches have diverged. | §3.3, §3.6, §7.1 |
| VC-14 | Excluded slots: "other slots with no schema counterpart: `unknown`" | Mechanical list: `bpmn:Transaction.protocol` and five slots whose schema form the reference reader cannot read; `bpmn:ParticipantAssociation` moves to tier `out`. | §3.8, §3.9 |
| VC-15 | Round trip: status `partial`, by reading | Executed, both examples and a fixture. | §7.5 |

**Limits that remain.** The scratch writer is a prototype of W-1 to W-7, not the engram module. The Focus bridge
of the design system and the registry copies of its packages were not read. The lint rule sources other than
three, and the `(phase, readinessPolicy)` selections of `bpmn@1`, are still open. §11 lists them.

### B.3 Verification actions of 27/11 and results (§0.4 of round 2)

Scratch directory `/tmp/bpmn-r2-verify`. Pinned tools: bpmn-moddle `10.3.1`, bpmnlint `11.15.0`, xmllint-wasm
`5.3.0`, all from the installed `node_modules` of bpmn-canvas; bpmn-canvas codec run from the sources of
`origin/main` (`git archive`), not from a built package.

| Id | Action | Result |
|---|---|---|
| V-1 | engram `origin/main`: `catalog.ts` (483 lines), `admission.ts` (1094), `types.ts`, `digests.ts`, `diagnostics.ts`, `diagram-registry.ts`, `diagram-profiles.ts`, `archi-profile.ts`, `diagram-native-types.ts`, `diagram-document-shape.ts`, `model-schemas.ts`, `ds-skeletons-ts.bytes`, G0 §0.3, §1, §5.3–§5.6, the admission tests, and the three pinned sources `M3`, `COV`, `DCP` | R1 to R9 verified; R10 to R17 found. §2.1, §3.11, §6.2 and §8 corrected (VC-1 to VC-11). |
| V-2 | bpmn-canvas `origin/main`: `src/profile/{envelope,native-contracts,validate,index,canonical,contracts,lint-bridge,compatibility}.ts`, `src/layout/index.ts`, `src/internal/processModel.ts`, `src/internal/layout/autoLayout.ts`, `src/io/{index,moddle-json,serialize-bpmn}.ts`, `package.json`, `README.md`, `tests/fixtures/xsd/SOURCE.md`, `scripts/check-brand-release.mjs` | Every `BC:` citation holds on `origin/main`, with new line numbers for the four changed files (§6.3, §7.1). One behavioural change found (VC-12). |
| V-3 | sha256 of the four descriptor files and of the five cached XSD files | All nine equal to the recorded values (§2.2). `resourcesDigest` = `2c117c6928ba7c37e075d3a2684ea897f8b10fac68c3255fcb78dbecff12e308`. |
| V-4 | On the current bytes of both examples: codec fixed point, serialisation, XSD validation, the 25 rules of §4.3, the round trip of §7.5 with and without NX, NX-4 negatives, the structural and normal-form rules of §4. Complements: an expression fixture, the descriptor-versus-schema divergences, strings without content. | All pass (§6.7, §7.5). Round trip: fails without NX, exact with NX. The examples need no change. |
| V-5 | Mechanical counts on the descriptor; resolution of every `MD:` citation; mechanical derivation of §4.2 and of the child order from the XSD; descriptor-versus-schema diff | 137 types, 17 abstract, 120 concrete, 114 concrete with an id, 9 enumerations, 318 own properties, 30 defaults, 10 virtual, 1 `isId`, 2 `replaces`, 0 `redefines`, 15 slots serialised with `xsi:type`, 6 with `property`, no slot of type `Real` (§3.1). §4.2: 50 required slots and 2 exclusive groups, identical to the hand table. Six slots excluded (§3.8). |

### B.4 What the verification pass did not do (§0.5 of round 2)

| Id | Not done | Closes when |
|---|---|---|
| ND-1 | The writer, the validator and the rules of engram do not exist: the runs used a scratch prototype of W-1 to W-7 and of NX. | commits L2a to L2c (§9) |
| ND-2 | The tree-to-document mapping M-A was not executed (no `fromTree`, no `toTree`); only the shape of one excerpt was checked. | commits L2f, L2g |
| ND-3 | The rule sources of bpmnlint other than `label-required`, `superfluous-label` and `conditional-event` were not read. | commits L2e-1 to L2e-5 |
| ND-4 | Nothing of bpmn-canvas `./layout` was executed: it does not add DI to a document without DI today (§7.1). | Q-BC-2 |
| ND-5 | The design-system repository beyond the six files of `DS`, and the registry copies of its packages, were not read. | Q-DS-3, Q-DS-4 |

