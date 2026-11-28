# NER qualification datasets, metrics and acceptance thresholds

**v0.1.4 · 21 November 2026 · Author draft**

Engram owns the entity model, gold, scorer and acceptance evidence. Sentropic owns the service architecture and X-NER. GPT-6.2 Astra max is the assigned author and GPT-6.2 Sol xhigh builds the engram lots. (Brief:6-14, 39)

## Scope and evidence

The architect’s frozen r5, rated SOLID after the Neon convergence review, defines the contract for this revision. Engram qualifies French and English repository enrichment (E), SJ-9 memory annotation (M) and ontology linking (L). Decision `choice` is parked in r5 §1.1. (R5:13-27,199-203)

Each scorecard identifies the service binding (`disabled`, `in-process` or `delegated`), actual serving backend and revision, host class, workload, language, taxonomy, workflow and data class. Record the request’s inference mode (`standard` or `deterministic`) and the descriptor’s execution profile (`qualification` or `production`) independently. A mesh registration identifies a route. The serving receipt identifies the executor. (R5:64-76,106-110,118-128,201-203)

[JUDGMENT] The corpus sizes below are commissioning targets. Engram freezes its empirical thresholds before opening the blind split. The architectural deadline is fixed at 2,500 ms for the complete asynchronous `direct` sweep. Its measured p95, backend baselines, verified whole-bundle digests and production scorecards remain `unverified`. (R5:201-224)

Engram source paths resolve with `git show 2ed59880e6b106e131bdf80b4d9a9dc3064a70f1:<path>` in this repository. That snapshot identifies the package as `@sentropic/engram`. The design inputs below are beside this spec. (`package.json:2-7`)

| Citation | Source |
|---|---|
| R5 | Frozen architect’s r5, SHA-256 `516badc0ada2948d4cb946cfed4bb2b8bd97ed7a1211929481f3ec27e4648ec4`. Line citations refer to these bytes. [Frozen r5 snapshot](ner-service.r5.snapshot.md) |
| Carbon | Findings B1–B3, M1–M2 and m1–m2, lines 29–124. [Carbon's review of v0.1.0](REVIEW-ner-qualification-r1.md) |
| Carbon R2 | Findings m1–m3 on v0.1.1, lines 54–88. [Carbon's round-2 review](REVIEW-ner-qualification-r2.md) |
| Carbon R3 | `APPROVE-WITH-MINORS` on v0.1.3, findings m1–m3 at lines 48–79. [Carbon's round-3 review](REVIEW-ner-qualification-r3.md) |
| Δr5 | Architect’s r4-to-r5 diff, SHA-256 `730df0c7ca3ff2758aa59120a4707040620025183df88286d19224082e398591`. [Frozen change set](ner-service.r4-to-r5.diff) |
| Brief | `BRIEF-ner-qualification.md:6-39`, owner relay on engram’s remit and authorship. |
| Plan / SJ | `plan/10-BRANCH_MEMORY_SESSION_JOURNAL.md:141-145,1335-1363` / `spec/SPEC_ENGRAM_SESSION_JOURNAL_AND_CONTEXT_QUERY.md:441-498` |
| S0 / S1 / S2 | `spec/SPEC_ENGRAM_METAMODEL_AND_LINEAGE_REGISTRY.md:29-34` / `spec/SPEC_ENGRAM_SESSION_FRONT_AND_EXTRACTION.md:380-400` / `spec/SPEC_ENGRAM_CONTEXTUAL_GRAPH_AND_PROMPT_LOOP.md:222-226` |
| App / Demo | `profiles/app-context/v1/profile.yaml:5-139` / `tests/fixtures/profile-demo/graphify/ontology-profile.yaml:5-49` |

## Where a span enters engram

### E · Code and docs

Code runs through AST and Git extraction, then graph construction. Text documents enter semantic extraction in chunks. The CLI merges the results. Finalization supplies community labels, descriptions and citation projection.
(`src/pipeline.ts:195-199`, `src/pipeline.ts:222-223`, `src/cli.ts:3844-3862`, `src/cli.ts:3874`, `src/skill-runtime.ts:463-476`)

[JUDGMENT] Request mentions on exact excerpts of each original file or source page before fragment merge. Carry its source digest, locator and raw span into `Extraction.mentions` and evidence.
Bind the source-backed types `CodeSymbol`, `File`, `ApiEndpoint`, `Spec`, `Requirement`, `DataEntity` and `DataField` to App. Score code comments, signatures and documentation separately.
A repeated reference can enrich an existing AST node without creating a second declaration. (App:5-32, 60-77, 96-122, `src/direct-llm-extract.ts:83-92`, `src/direct-llm-extract.ts:119-125`, `src/types.ts:153-162`)

### M · Memory annotation (SJ-9)

SJ-9 shares one annotation service between asynchronous `direct` steps and `dreaming` batches. Its `finetuned` path consumes the published `NerPortV1` selected at the composition root. Each workflow has its own ordered model policy. The service gates model-attributed proposals and cited amendments. Only replay-qualified models can feed a context. (SJ:154-164,449-453,462-479,598-604,675, R5:199-203,232-234)

[JUDGMENT] Identify explicit `TrackWorkpackage`, `TrackItem`, `TrackDecision`, `File`, `CodeSymbol`, `Branch` and `Commit` mentions in synthetic event text. Bind each to its same-space event and author-model reference.
Structured event IDs and committed facts come from the journal. A mention can support a proposed decision or selector. Authority to change status stays with the owning template and gate.
These labels are scoped examples selected from pinned profiles. (App:33-59, 105-139, SJ:139-149, S0:29-34, S1:380-400)

### L · Ontology linking

`linkEntities` loads the profile and registry partition. It runs lexicon/pattern detectors, verifies raw spans, and resolves exact labels or aliases to `linked`, `ambiguous` or `unlinked`. A model's record-ID hint is revalidated.
(`src/entity-linking.ts:65-74`, `src/entity-linking.ts:538-561`, `src/entity-linking.ts:647-706`, `src/types.ts:676-688`)

[JUDGMENT] Supply a verified NER occurrence at the span-proposal step. Keep the same resolver and score both the mention and its final registry outcome. Start with the demo registry types `Component` and `Tool`.
Namespace type IDs by profile pin. For example, Demo's equipment `Component` and App's UI `Component` have different definitions. An ambiguous alias has no selected ID. (Demo:9-16, 37-49, App:87-95, `tests/entity-linking.test.ts:130-145`)

Two integration tests follow from the code. The CLI's AST/semantic merge returns nodes, edges, hyperedges and token counts. A mention added only to the semantic fragment can disappear there.
The linker's text-only proposal path uses the first verbatim match, and its detector enum currently lists `lexicon`, `pattern` and `llm`. [JUDGMENT] Test E at the persisted citation and L at the resolved occurrence.
Carry the NER offsets and provenance through an offset-aware adapter and test the second occurrence of a repeated string. (`src/cli.ts:533-558`, `src/finalize-enriched-graph.ts:185-196`, `src/entity-linking.ts:275-306`,
`src/types.ts:676-688`)

## Service placement, release and disclosure

Each composition root registers `llm-mesh.ner` for `sentropic.llm-mesh.ner/v1`. Exercise the three exclusive `ServiceBindingV1` selections. The API defaults to `disabled` and acquires zero service dependencies. An `in-process` binding resolves one `executorRef`. A `delegated` binding resolves one `registrationRef` and pins the serving generation, full HTTPS base URL, descriptor and deployment evidence. A mixed or unresolved selection fails preflight. Exercise readiness, per-invocation authority, drain and close on the selected handle. (R5:31-88)

| Binding under test | Qualification witness in the configured environment |
|---|---|
| `disabled` | Drive E, M and L in both workflows. Count zero NER loads, dispatches, provider calls, model spans and success receipts. Verify normal consumer progress with enrichment explicitly disabled/pending. This conformance verdict has no recognition, inference latency or per-completion cost score. |
| `in-process` × `local-onnx` | Drive the shipped Alpine API and the offline engram workstation root separately. Check readiness, inference, citations and receipt `backendId` against the pinned runtime. A missing bundle leaves enrichment pending. |
| `in-process` × `saas` | Bind the API to the synthetic profile and host-custodied credential. Check the Fastino codec, disclosure, provider hop, settlement and caller elapsed time. Include zero-dispatch denials. |
| `delegated` × `local-onnx` | Exercise the installed client against the authenticated API mount and `apps/ner-host`. Compare each result, including failures and receipts, with the shared in-process contract. Match deterministic spans and traces on identical attested builds. |
| `delegated` × `saas` | Require separate mesh and provider-egress grants. Run the same synthetic population as the in-process SaaS binding. Attribute execution and settlement to the receipt’s serving backend and measure the HTTPS route separately. |

The consumer calls `NerPortV1.extract(request, {signal?}?)` from the neutral `@sentropic/llm-mesh/ner` contract. Cluster-mesh exposes `./llm-mesh/ner`, `loadLlmMeshNer` and `createRemoteNerClient` at `./services/ner`. Only a serving composition selects the separate `llm-mesh/ner/host` catalog entry and lazy `loadLlmMeshNerHost(modules)` loader. The packed remote-only install must run with the host leaf unloaded and the tokenizer and ONNX runtime peers absent. The host-selected tuple must load its pinned engine offline. Both leaves target `>=0.39.0 <0.40.0`. (R5:102,228-234)

X-NER supplies the matched package versions and pack integrities, V2 manifest and vectors, in-process API witness, delegated image digest and wire/auth evidence. PR #465 row 71b coordinates ranges and existing supported tuples with Sentropic. Row 71c retains the neutral export and single-declaration guards, permits the serving-only loader and tests the packed remote-only install. Row 72 consumes those witnesses before R-S3 and injects the selected port into SJ-9. Both placements use the same result validator. The standalone root selects the local factory. Corpus work can start before X-NER. (R5:226-236)

**Custody follows the serving destination.** D6 selects the reader view, D7 screens private names and aliases, and D8 bounds authorized extracts. References-only retains the fingerprint and leaves enrichment pending. A mesh invocation grant and a provider-egress grant cover different boundaries. Test text and label descriptions at each boundary, including a permitted mesh request whose serving host denies provider egress. The receipt and verified source citation accompany any admitted NER proposal. (SJ:482-498,868-870, S0:645, S1:878-894, R5:124-128,199)

This campaign’s provider view contains steward-verified synthetic payloads only. Require the named test account, endpoint, region/retention policy and bounded test budget before opening a connection. A signed synthetic manifest covers both text and labels. Exercise real-origin denials with safe stand-ins and verify zero outbound provider bytes. Real held-out or production content requires GO-2 and the corresponding data grant. A future authorized real-data campaign needs its own manifest, rights, splits and thresholds. (R5:124-128,195-203,326-329)

## Datasets and gold

FR and EN identify the language of prose, comments or narration. Each E/M/L card has 200 independent source families, allocated 20/80/100 to development/calibration/sealed blind. The table counts **primary documents**. Paired window controls, placement-parity fixtures and sizing sweeps carry separate manifest roles and denominators. (Brief:21-37, R5:199-203,209-224, [JUDGMENT])

| Corpus | FR / EN | Development / calibration / blind documents | Source and release status |
|---|---:|---:|---|
| Open Seed v0.1.0 | 6 / 6 | 12 / 0 / 0 | Literal bytes below. Gold review and release rights `unverified`. |
| E · Code and docs | 400 / 400 | 80 / 320 / 400 | One code snippet and one companion document per language/family. Adjudicated release `unverified`. |
| M · Session annotation | 400 / 400 | 80 / 320 / 400 | Two fictional steps per language/family, also one dreaming batch. Adjudicated release `unverified`. |
| L · Registry linking | 200 / 200 | 40 / 160 / 200 | One passage per language/family. Adjudicated release `unverified`. |
| Open Unicode/window probes | 128 / 128 | 256 / 0 / 0 per policy | Deterministically generated regression inputs with original-text gold. Released vectors `unverified`. |

**E.** Use repository-owned TypeScript fixtures and paired documentation as examples of structure. Independently author the synthetic primary families with invented declarations, repeated references, API paths, schemas, requirements, no-entity comments and lookalikes. Annotate
all seven E types under App. Report code and docs separately. (`tests/extract-ts-interface-extends.test.ts:28-51`, `tests/direct-llm-extract.test.ts:34-41`, App:5-32, 60-122)

**M.** Author synthetic proposals, corrections, omitted references and repeated decisions against invented same-space events, actor roles and paths. Annotate all seven M types, the source event and the expected disclosure view. Direct sees one step at a time. Dreaming receives
its ordered batch on the same split. (`tests/memory-l3-fixture.ts:47-63`, `tests/memory-journal-replay.test.ts:60-72`, SJ:154-162, 470-498)

**L.** Use the Demo manual and its two component and two tool rows as the fixture pattern. Author synthetic procedures and partitions with unique aliases, homonyms, missing records and French aliases. Include familiar records with unseen mentions and sealed record families. Score
`Component` and `Tool` against the pinned registry. (`tests/fixtures/profile-demo/raw/manuals/manual.md:1-9`, Demo:37-49, `tests/entity-linking.test.ts:99-145`)

**Open probes.** Generate 16 bilingual families × 2 languages × 2 Unicode forms × 4 placements from compact templates, a seed and allowlisted padding syllables. Give each target a persistent occurrence ID. For 513, choose a mention spanning at least two segmented planner words, such as `src/écluse.ts`, `DEC-07` or `Demo Inspection Light`. Generate and hash the bytes in Node and verify placement with the pinned reference planner. Keep sealed families independent. (R5:155-160, Carbon R2:54-62)

**Commissioned window controls.** Per use/language, reserve at least 20 calibration and 25 blind families with an interior target in a scheduled primary. Pair that primary with one shifted twin tagged `role: 'seam-control'` for W. The same target must span at least two segmented planner words in both members. For E do this in each medium and for M replace the target step in its otherwise identical dreaming batch. Keep the family, split, entity and immediate context fixed. (Carbon:43-57, Carbon R2:54-62)

At those minima the extra twins across both languages are E 80/100, M 40/50 and L 40/50 for calibration/blind. The 800 calibration and 1,000 blind primaries keep their original weights. Verify minima independently for every population sent to a backend. The 256 open probes exercise the scorer and runner only.

**Placement and sizing fixtures.** Give both placements the same digest-bound FR/EN excerpts, ordered labels, original-coordinate gold and frozen policy. Include zero spans, a repeated occurrence, a Unicode boundary and a two-window seam. Pair these with pre-admission refusals, admitted failures, persistence failures and uncertain delivery in controlled fixtures. Save expected result arms, receipt obligations and dispatch counts separately from recognition gold. (R5:107-120,199-203)

For the first `direct` profile, tag one- and two-window excerpts after label framing under the exact tokenizer. Include 2,047/2,048/2,049-byte inputs, a third-window case, an unready host and contention. Freeze the eligible schedule and intentional refusal controls before running. In a separate refusal-budget check, require each over-limit, unready or authorization/disclosure control to return its expected refusal within the remaining sweep budget. Report capacity exclusions and pending work separately. A scheduled eligible failure, including `429 OVER_CAPACITY` under contention, stays in the primary denominator with all its missed gold. An opaque provider needs equivalent admitted input/token-limit evidence to qualify for `direct`. Use a separate `dreaming` schedule for longer excerpts. (R5:201-203,209-224)

**Rights and provenance for every card.** Proposed release licence for newly authored fixtures is MIT, with its notice. Record contribution path, blob digest, actual SPDX terms/notice, origin class, reviewer and rights to modify, redistribute and transmit to each destination.
Engram's software licence does not establish rights to imported material. Omit unresolved material from released bundles. (`LICENSE:1-13`, Brief:26-28)

Use identical commissioned synthetic primaries for cross-placement comparisons. A separately authorized source-derived supplement has its own view, allowed destinations, digest, denominators and thresholds. Keep that supplement local or mesh-to-ONNX under the current grants. Require origin evidence for public fixture text and schema descriptions before including them in the synthetic provider view. The scorecard’s claim is limited to the population it measured. (R5:128,195-203,329)

### Seed with reproducible bytes

The 12 JSONL rows supply four documents per use, 16 mentions and two empty documents. The link IDs come from the Demo fixture. Each row is `[id,language,use,text,mentions]`. Each mention is `[label,start,end]` in decoded UTF-16 units. In the seed's fourth L field an ID means
unique `linked`, and `null` means `unlinked` (NIL) only. The full L schema also represents `ambiguous`. (Carbon:117-124, `tests/fixtures/profile-demo/references/components.csv:1-3`, `tests/fixtures/profile-demo/references/tooling.csv:1-3`)

Seed SHA-256 is `7f296825ac51c26f809242ebdb326bb74cc038affc98088df6d0760c5a648c85` over the literal UTF-8 JSONL, one LF after every row including the last, fences excluded. The combining escape occupies six ASCII bytes before JSON decoding.

```jsonl
["e1","en","E","Call parseFrame in src/frame.ts.",[["CodeSymbol",5,15],["File",19,31]]]
["e2","fr","E","🔧 Appeler Écluse.",[["CodeSymbol",11,17]]]
["e3","fr","E","🔧 Appeler E\u0301cluse.",[["CodeSymbol",11,18]]]
["e4","en","E","Try again after the queue clears.",[]]
["m1","en","M","Decision DEC-07 cites TASK-12.",[["TrackDecision",9,15],["TrackItem",22,29]]]
["m2","fr","M","La tâche TASK-12 cite src/tri.ts.",[["TrackItem",9,16],["File",22,32]]]
["m3","en","M","Reopen TASK-12, then close TASK-12.",[["TrackItem",7,14],["TrackItem",27,34]]]
["m4","fr","M","La vérification est terminée.",[]]
["l1","en","L","Replace DFC-001 with DPS-002.",[["Component",8,15,"CMP-001"],["Component",21,28,"CMP-002"]]]
["l2","fr","L","Utiliser DTF-001 sur DFC-001.",[["Tool",9,16,"TOOL-001"],["Component",21,28,"CMP-001"]]]
["l3","en","L","Use the Demo Inspection Light.",[["Tool",8,29,"TOOL-002"]]]
["l4","fr","L","Le composant DFC-999 manque.",[["Component",13,20,null]]]
```

[JUDGMENT] In `e2` the symbol occupies `[11,17)`. In `e3` the same symbol occupies `[11,18)`. Both begin after the two-code-unit wrench. In `m3` the second occurrence begins at 27.
A decoder that searches for the first matching substring will miscite it even though the returned text slices cleanly.

### Annotation, split and custody

1. A steward reviews source lineage and rights for text, labels, descriptions, metadata and gold. Screen final bytes with versioned D7 rules and a second reader. Exclude personal data, client names, secrets, identifying paths and reversible lookup tables. Record synthetic generation separately from de-identification. Recompute offsets after any edit. (Brief:26-28, S0:645, S1:877-894)
2. Mark the smallest complete explicit referent under the ordered profile. Include the full qualified symbol, relative path and extension, leading slash of an API path, or multiword registry name. Exclude delimiters, French determiners and sentence punctuation. Preserve internal marks, slashes and apostrophes. Mark every repeated occurrence. Generic and implied references have empty gold. (App:5-139, Demo:5-18)
   Before independent annotation, publish a digest-bound `(outerType, innerType)` allow/deny matrix per profile, default deny. The E guideline denies `File` inside its own path and `CodeSymbol`/`DataEntity` inside an `ApiEndpoint` by substring alone. M denies `TrackWorkpackage` from a `TrackItem` prefix. Allow a nested pair only where the matrix permits two explicit referents. (Carbon:117-124)
3. Store `docId, familyId, role, use, language, textSha256, profilePin` and ordered `(labelId,charStart,charEnd,verbatim,occurrenceId)` gold. M adds source event, workspace, reader and disclosure. L adds registry digest, partition and the following record.
   `{resolution: 'linked' | 'ambiguous' | 'unlinked', recordId: string | null, candidateIds: string[]}`. A unique link has its ID and singleton candidate list. Ambiguous gold has a null ID and at least two sorted distinct candidates. Unlinked gold has a null ID and `[]`. (SJ:154-162, `src/entity-linking.ts:538-561`, Carbon:117-124)
4. Two bilingual annotators mark final documents independently, blind to predictions and each other. Measure their exact labeled F1, boundary disagreements, event linkage and registry outcome by type and language. A third engram data modeler adjudicates against the
   source/profile, records the reason and signs the gold digest. Report unresolved counts in a challenge queue. Reapply guideline changes across affected splits before sealing.
5. Before allocation group source, template skeleton, near-duplicates, translations, normalization variants, session steps, registry-family holdouts and seam twins across corpora. Keep seed relatives in development. Allocate whole independent groups in seeded hash order within
   frozen type, language, negative and length strata. Persist actual counts, required per-label positives, negatives, NIL/ambiguity, long inputs and repeat cases. Compare the mix to available aggregate workload statistics. A support shortfall calls for new families.
6. Hash the exact original UTF-8 bytes of each document and every gold, split, guideline/nesting matrix, registry, rights, adjudication and probe file. Include unique sorted paths, lengths, hashes, corpus version, generator revision/seed, source blobs and tokenizer/profile pins.
   Compute `datasetDigest = SHA256(UTF8(JCS(manifest)))` excluding its own digest. The suite binds member digests, views and split digests, including the open seed. (`src/ontology-guardian/canonical.ts:59-71`, `src/ontology-guardian/types.ts:94-103`)
7. Of the corpus materials, git holds only the Seed, compact open fixtures/dev tranches and generator code. Keep the full calibration and sealed blind bundles, texts, gold and rights material in access-controlled, content-addressed external custody. Git refers to those bundles
   solely by `CorpusRef` and `datasetDigest`. The custodian verifies hashes, supplies authorized input views to the runner, joins predictions to sealed gold and releases aggregate evidence to tuners. A changed member invalidates dependent evidence.
   (`src/ontology-guardian/app-context-registry.ts:37-48`, R5:201-202, Carbon:75-89)

## Metrics and denominators

[JUDGMENT] The primary quality population Q is all scheduled, authorized `role: 'primary'` documents in the frozen scope. Count each original file/page, step or passage once per workflow/run. Multiple chunks, windows, repeats and shifted twins do not add primary documents. One
failed required chunk fails that document, contributes all positive gold as FN and lowers completion. Record both members of a failed whole-batch call as failed when they depend on it.

A valid empty success on positive gold is a false empty. Report its count and rate over positive primaries, plus errors/invalid responses, scheduled, eligible, completed, negative and excluded counts with reasons. Report disclosure-denied inputs in a separate denominator at each boundary. Measure unauthorized dispatches per denied input and require zero. References-only or disabled decisions taken before scheduling have consumer conformance rows outside Q. An eligible scheduled failure still contributes its document’s missed gold. Report whole-suite counts and every FR/EN, label, E medium and workflow slice. (R5:109-114,126-128,199-203)

### Strict and partial spans

Compare original UTF-16 intervals per document and label. Exact match requires both endpoints equal. For partial matching compute intersection-over-union of the two half-open intervals and admit edges with IoU ≥ 1/2. Use one-to-one matching independently for exact and partial.

For either graph maximize, in order, match cardinality then the sum of exact rational IoUs, then choose the lexicographically smallest sorted list of `(goldOrdinal,predOrdinal)` pairs. Use zero-based ordinals from frozen gold and the validated prediction list before matching.
With gold `[0,10)` and predictions `[0,8)`, `[0,10)`, partial selects the second prediction. Extra duplicates are FP. A wrong label creates both an FP and an FN. (Carbon:61-74)

`TP = matches`, `FP = predictions − TP`, `FN = gold − TP`. Compute `P=TP/(TP+FP)`, `R=TP/(TP+FN)` and `F1=2TP/(2TP+FP+FN)` per type. Micro pools counts before division. Macro averages each metric equally over declared types with gold support. Report FP-only types and the fraction
of empty-gold documents given a span. For a populated cell display 0 on a zero divisor and flag the undefined denominator. Both sets empty gives N/A. Missing required gold support makes its gate indeterminate. Strict scores govern admission. (R5:201-203)

### Offsets on the original text

For `NerSpan {labelId,charStart,charEnd,text,confidence}`, require a requested label, integers `0 ≤ charStart < charEnd ≤ request.text.length` and `text === request.text.slice(charStart,charEnd)`. Confidence is finite in `[0,1]` or `null` when the profile permits. Record optional UTF-8 byte coordinates as the byte lengths of the two original prefixes. (R5:107-108)

Use UAX #29 extended grapheme boundaries from `new Intl.Segmenter('und', {granularity: 'grapheme'})` on the untouched string in the pinned Node/ICU build, including index 0 and the terminal length. For `"l'\u0301"` the legal endpoints are `[0,1,3]`, so index 2 fails. `"👩‍💻"`
has boundaries `[0,5]`. Reject a lone surrogate or invalid wire UTF-8 at request admission with zero inference. (R5:107-108,155-160, Carbon:63-70)

Keep case changes, tokenization and normalization in a model-side projection with a mapping back to original occurrences. Exercise straight/curly elisions, elided and non-elided `h`, ligatures, NBSP, isolated marks, NFC/NFD twins, ZWJ, astral prefixes and repeated strings. For a
provider, pin its documented offset unit. Convert code points or UTF-8 bytes with a precomputed original boundary map and verify round-trip and verbatim slice. Reject ambiguous units, missing offsets and slice mismatches. Use repeated-occurrence gold to catch a wrong occurrence
even when its slice is valid. (R5:155-160)

For each Unicode form report valid emitted spans / all emitted spans at validation, and exact typed gold occurrences recovered / all gold occurrences. A malformed result fails the whole call, with zero spans consumed. Record invalid attempts even when the adapter rejects them.
Match twins using their preassigned occurrence IDs and report paired misses and endpoint shifts. Zero emissions cannot establish mapper conformance.

On seed `e3` the shortened `[11,17)` can pass slice validation, yet yields one strict FP and one FN. IoU is 6/7, so partial gives one TP. On `m3` both equal surfaces slice cleanly. Only `[27,34)` cites the second occurrence.

### Window boundaries

Use the pinned local reference planner to record ordered windows `w` with half-open global character, content-subtoken and word bounds, framing cost and total tensor length. Define `C = min(qualified model cap,512)` and reserve label/special framing once per window.
Encode each segmented word with `add_special_tokens: false`, drop empty encodings before dense indexing and pack whole words. Split a word at grapheme boundaries only if it exceeds an empty window's content budget. Refuse an indivisible over-budget atom. Verify reference input IDs and first-subtoken alignment. (R5:157-159)

Require total length ≤ C, up to 64 overlap subtokens and at least one word of forward progress. Project inclusive word-grid endpoints to the global text before exact deduplication by maximum confidence and deterministic same-label suppression. Preserve permitted cross-label nesting. Pin overlap, width and framing per descriptor. An over-budget label frame must produce a whole-call refusal. (R5:107,157-159)

For `K` windows and gold `[s,e)`, `crossesWindowCut` holds iff some `0 ≤ k < K−1` has `s < w[k].charEnd < e` or `s < w[k+1].charStart < e`. `fullyCovered` holds iff some window has `w[k].charStart ≤ s && e ≤ w[k].charEnd`. Mere overlap membership and touching a boundary do not count as crossing. (Carbon:45-56)

At C=512 generate interior, 511, 512 and 513 placements. Totals count unwindowed content plus framing once. Verify 511 and 512 each fit one window. For 513 use sentence-free padding and a target spanning at least two segmented planner words with nonempty encodings, with a target word on each side of the first cut.
Require target subtoken bounds `[w[0].subtokenEnd−a,w[0].subtokenEnd+b)` with `a,b ≥ 1` and independently check `s < w[0].charEnd < e`. Use C−1/C/C+1 for a lower cap and record it. Invalid constructions fail fixture verification. (Carbon R2:54-62)

The W pair is **interior versus seam-straddling only**. Use the same target of at least two segmented, nonempty planner words in both members. Shift neutral padding outside the fixed context to hold length and labels constant. The interior target crosses no cut. The seam target has a target word on each side of the first window's right edge and is fully covered by an overlap window.
Report a shortfall if the pinned policy cannot produce that pair. Keep the 511/512 single-window checks, oversized single-word grapheme splits and intentionally uncovered/over-width stress cases in separate counts. Include a target after a dropped zero-subtoken word. (R5:158-159, Carbon R2:54-62)

For each preregistered pair score the designated occurrence by strict labeled match. `W = (#interior-correct/seam-missed − #seam-correct/interior-missed) / #eligible pairs`. Include both-correct and both-missed in the denominator, and a failed call as a miss. Report both discordant counts, pair support and FN/gold for each placement. Zero pairs or unmet family minima give `insufficient evidence`. (Carbon:47-57)

For a same-label prediction require `min(pred.end,gold.end) > max(pred.start,gold.start)` before assigning either boundary flag. The prediction is `clipped` if `pred.start > gold.start || pred.end < gold.end`. It `overshoots` if `pred.start < gold.start || pred.end > gold.end`.
The flags can coincide. A strict interior subspan is clipped, a pure extension only overshoots. Count seam gold with each flag or multiple overlapping fragments, final excess exact duplicates, uncovered gold, dropped input and non-advancing strides.

Use the same reference-defined pairs for W across bindings. In a deterministic windowed local recipe, require the bounded qualification `trace` on `experimental-spans`. Match its `callId` to the receipt and verify window ordinals, global half-open UTF-16 ranges, prompt/framing and text/total subtoken counts against the frozen planner. Validate every `spanIndex`, `windowIndex` and inclusive `wordStart`/`wordEnd` against the returned prediction and its original-text projection. An identical delegated build must preserve that trace. For an opaque provider, report W from the reference pairs, tail recovery and truncation from the response, and internal windows as `unverified`. A claim about an executor’s internal cap requires observed executor evidence. (R5:118-120,155-160,201-203)

### Downstream utility

E reports exact gold occurrences with a persisted source citation / all gold, by code and docs, and new grounded mentions beyond the comparator. M reports exact gold with the correct same-space event / eligible gold, ungrounded admitted proposals and unauthorized disclosures per workflow. A reference-only outcome leaves enrichment pending. (SJ:154-162, 482-498, 591-604, R5:199)

For L, predicted tuples are **all** emitted `resolution === 'linked'` occurrences across all scheduled eligible primary passages. Gold tuples are all uniquely linkable gold. Match `(doc,type,start,end,partition,recordId)` exactly one-to-one. A unique prediction on NIL, ambiguous
or background text is FP. The wrong ID for a unique gold yields both FP and FN. Also report resolver accuracy on exact spans, the fraction of ambiguous-or-NIL gold assigned any unique link at its exact occurrence, and an oracle-span run of the frozen resolver.
(`src/entity-linking.ts:538-561`, Carbon:65-74)

### Latency, completion and cost

For every scheduled call, measure caller elapsed time on a monotonic clock through validated result and terminal persistence, or through the observed failure. Time the complete `direct` sweep from before scheduling through result/error handling and citation or resolution work. Time the complete `dreaming` batch separately. The caller clock includes transport and terminal persistence on a successful remote call. Keep cold startup/readiness separate from the live sweep. (R5:114-126,205-224)

Read monotonic service durations from `receipt.timingsMs` for `elapsed`, `queue`, `tokenize`, `inference`, `provider`, `decodeValidate` and `settle`. Validate the timing keys and each observed finite, nonnegative duration. Settlement timing ends at terminal record preparation. Retain measured zero as `0` and `null` as unobservable or inapplicable (reported `unverified`). A null receipt supplies no service timings. Measure caller, mesh and downstream intervals independently and identify their clocks and sources. Use observed caller wall time for the acceptance percentile. (R5:110-120,203,222-224)

Within each frozen population, compute nearest-rank p50/p95, rank `ceil(q × n)`, on **observed times for all terminal outcomes**, including fast refusals and timeouts. Report success-only, cold and warm distributions, counts, failures, completion and length bins. For continuity with the earlier scorecard, also publish a failure-penalized series using `max(observedMs,budgetMs)` for failures. Label it separately. Dreaming reports completed documents per batch wall-second. (R5:203,222-224, Carbon:107-113)

For each workflow and V1 binding (`fallback: 'none'`), fix `N_scheduled` before execution by counting all distinct eligible primaries scheduled under the manifest’s pinned expected backend. `N_completed` counts completed primaries from that same cohort. Report `1000 × Σcost / N_scheduled` and `1000 × Σcost / N_completed` in USD, with `N/A` on a zero denominator. Both rates use the cohort’s total reconciled spend, including charges for failed or uncertain dispatches. Allocate each batch charge once across its members. (R5:110-126,201-203, Carbon:107-113, Carbon R3:71-78)

Break down completions and spend by actual `receipt.backendId` and `receipt.servedEngineRef`. The initial backend IDs are `local-onnx-wasm`, `local-onnx-native` and `fastino-gliner`. Record `requestedBackendId` and transport placement separately. For `receipt: null` or `receipt.backendId === null`, report the outcome count and reconciled spend in an `unknown-identity` subtotal. Those primaries stay in the binding’s `N_scheduled` and their charges enter `Σcost` exactly once. Keep probes, seam twins, warm-ups and replays in separate passes. (R5:110-126,201-203, Carbon R3:73-78)

For `inputTokens`, `outputTokens`, `inputBytes` and `windows` retain measured, provider-reported or unreported provenance per counter. Keep the receipt’s cost status, integer USD micro-units or null, tariff/invoice and settlement reference. A local CPU run incurs zero provider charge. Its metered CPU/RAM and amortized host cost belong in the allocation ledger. Delegation adds transport and allocated serving capacity. Preserve unknown provider liability through reconciliation and report the affected spend metric as `unverified`. (R5:110,122-126,203)

### Determinism

Schedule `N` distinct documents with `R ≥ 3` independent uncached executions each across fresh and warm sessions. Request `mode: 'deterministic'` for a pinned deterministic recipe. Read `receipt.mode`, the execution recipe/build digests, `receipt.backendId` and `receipt.servedEngineRef` from each authoritative receipt. Check them against the request, descriptor, attestation and profile. A silent switch to standard mode or another backend fails qualification. An unsupported deterministic request must return pre-admission `UNQUALIFIED` with zero dispatch. A hosted standard-mode repeat series measures variation within its own synthetic scope. (R5:106-120,201-203)

Fix request order, labels/descriptions, seed, tokenizer, normalization, CPU/threads, precision, thresholds, suppression and tie breakers. Check the returned order against the contract before scoring. Reassemble chunks to the original document. Sort `(labelId,charStart,charEnd,text)` tuples by start, end, label ID and text (ordinal UTF-16 string order). Retain duplicates and hash the UTF-8 JCS array with SHA-256 as `S[d,r]`. (R5:118-120,157-159,203, Carbon:65-72)

Compare each replay only to that document's first run. Set `I[d,r]=1` if either result failed or `S[d,r] ≠ S[d,1]`, otherwise 0. Report `docDriftRate = count(d with any I[d,r]=1 for r=2..R) / N` and `replayMismatchRate = sum(I[d,r], d=1..N, r=2..R) / (N × (R−1))`. Count failures separately. A missing scheduled row invalidates evidence.

For each document, pair predictions from replay `r` and run `1` one-to-one by exact `(labelId, charStart, charEnd, text)`. Within each duplicate key, pair successive occurrences in canonical order through the shorter list, breaking ties by original validated prediction ordinal. Report changed documents, duplicate counts and nullable-confidence presence. For matched pairs with numeric confidence on both sides, report the pair count, confidence-bit equality and maximum absolute score drift. Both confidence metrics are `N/A` when there are zero such pairs. Added, dropped or shifted spans change `S[d,r]` and enter the two drift rates above. (Carbon R3:74-79)

Hash the ordered window/span/word indices in a separate trace digest. The comparison digests omit per-call IDs, clocks, transport and cost. Require zero local deterministic label/offset drift and zero prediction/trace mismatches across identical attested in-process and delegated recipes. Check each call’s receipt linkage before comparing digests. Engram freezes the permitted rates from synthetic standard-mode SaaS repeats. A SaaS deterministic claim requires an attested, qualified deterministic recipe. (R5:118-120,157-159,203)

## Acceptance by mode, backend and use

**Current status.** Each enabled cell is provisional. Engram signs criteria and blind evidence per use, language, workflow, actual backend, execution recipe and placement/host class. Run E code and docs separately. Disabled conformance awaits its zero-effect witness. No backend in the supplied inputs has a measured engram baseline or blind pass. (R5:199-205,222-224, SJ:598-604)

**Hard limits.** Require zero invalid original-text/byte offsets, unauthorized egress, unexpected backend/served identity or mode, missing/invalid authoritative success receipts, silent truncation, illegal local windows, cross-partition links and experimental annotations published to production. A failed or denied call leaves enrichment pending. Force known word-grid candidates or provider replies through the mapper/codec in NFC and NFD, including the second identical occurrence. Every designated control must return its exact original endpoints and requested byte coordinates. Score live recognition separately. (R5:107-128,157-160,199-203)

**Placement parity is a qualification gate.** Run the shared result fixtures through both ports and both registered HTTP mounts using the same validator. Require zero envelope, error, receipt or trace losses on the serving-to-caller path. For independent runs on identical attested deterministic builds, also require exact canonical span and trace-index parity. Use the “Mode parity” fixtures to compare the serving envelope field for field and validate per-call values on independent executions. A parity breach fails the binding. Missing required parity evidence yields `insufficient evidence` for that scope. (R5:84-88,109-120,203)

### Measuring the 2,500 ms direct threshold

Qualify each proposed `direct` binding on the **complete asynchronous sweep**. Allow at most one NER call, 2 KiB of UTF-8 text and two actual token windows after framing. Check both input ceilings before dispatch where observable. Require an equivalent admitted input/token limit for opaque services. Direct has one warm worker per initial local binding and zero inference queue wait. Pass the lesser of the NER allocation and the remaining sweep deadline, reserving time for finalization. Oversized work stays pending for a separately qualified `dreaming` schedule. (R5:126,205-209)

| Initial component allocation | Local or in-process | Delegated HTTPS |
|---|---:|---:|
| Engram selection, policy, scheduling and citation/resolution | 500 ms | 500 ms |
| Endpoint lookup, credential/proof, TLS and round trip | 0 ms | 350 ms |
| Service authorization, validation, admission and queue tolerance | 150 ms | 150 ms |
| Tokenization and inference, including any SaaS hop | 1,650 ms | 1,300 ms |
| Decode, result validation, settlement and receipt persistence | 200 ms | 200 ms |
| **Complete sweep** | **2,500 ms** | **2,500 ms** |

These allocations are sizing targets. At S12b/S12c and the shipped S18d/S19d image checkpoints, collect **at least 20 independent cold starts and at least 100 scheduled eligible warm sweeps per binding** in independent load blocks. Record the CPU model, OS/architecture, image, Node/ICU/ORT and recipe digests. Cover Alpine WASM, glibc WASM, glibc native where supported and a representative dev host. Use the frozen FR/EN one- and two-window fixtures for the eligible warm schedule. Only this schedule counts toward the warm minimum and supplies both warm percentiles. Measure intentional refusal controls in the separate refusal-budget check. Exercise idle and expected contention, fresh/reused TLS and cold/cached token acquisition. Measure approved outbound SaaS time separately. Record caller wall time, service stages, queue, event-loop lag, CPU, process/worker RSS and cgroup peak. (R5:209-224, Carbon R3:48-56)

Start with a **1 GiB incremental NER peak RSS** ceiling and **at least 25% headroom** under the measured host/container limit with baseline app load plus NER. In a memory-capped benchmark measure cold mapping, warm residency, worst-case two-window activations, competing API load, sustained repeats and teardown. Record the confirmed RAM requirement per CPU/OS/build. Missing memory limits, an OOM or sustained growth block activation. (R5:220-224)

**Pass** requires both the all-terminal p95 and the success-only p95 of whole-sweep caller time on the scheduled eligible warm sweeps. Each must be defined and `≤ min(2,500 ms, frozen workload ceiling)`. Capacity refusals and timeouts on eligible sweeps enter the all-terminal series and count as missed completions. Require compliant end-to-end deadlines, the frozen completion floor and sufficient headroom under the qualified load. A cold request to an unready binding must refuse within budget. Reject late success and count the missed completion even if both percentiles pass. A WASM miss leaves that binding disabled for `direct`. Measure the separately pinned native recipe and enable it only on its own pass. The API may explicitly select a qualified delegated host. Dreaming has independent batch, throughput, time and cost gates. (R5:142,207-224, Carbon R3:48-56)

In a synthetic gate test with a 2,000 ms workload ceiling, use 10 eligible contention refusals at 5 ms, 85 successes at 1,800 ms and five successes at 2,200 ms. The all-terminal p95 is 1,800 ms (rank 95 of 100). The success-only p95 is 2,200 ms (rank 86 of 90), so the gate fails. (Carbon R3:48-56)

### Deriving and freezing empirical thresholds

1. On **development**, fit score cutoffs, ordered labels/descriptions, overlap, chunking and resolver policy. Pin them before calibration. Preregister population, strata, minimum independent positive/negative families, comparator, metrics, confidence rules, and how false-positive
   burden will be measured. Derive required support from the smallest effect that would change the downstream decision and tolerable interval width. Store numerical requirements in the manifest. The paired-window minima above additionally apply. (R5:201-202, SJ:598-604)
2. On **calibration**, run the frozen use-case comparator and candidate on the same originals and disclosure view. E uses the current AST/declaration and document extraction path. `buildExtractionPrompt` asks for nodes and edges without original UTF-16 mentions. The native strict
   E-docs reference therefore has zero exact-span recall/F1 on positive gold. Count only genuinely source-located comparator outputs. Reject first-match relocation. M uses the SJ-9 heuristic when available. L uses lexicon/pattern plus the frozen resolver. An unavailable
   comparator is `unverified`. (`src/pipeline.ts:195-199`, `src/direct-llm-extract.ts:147-153,185-223`, SJ:462-478, `src/entity-linking.ts:693-706`, Carbon:31-39)
3. Use a prior qualified run on the same binding, load and tariff as the operational reference. For a first binding, measure capacity, review burden and actual charges in calibration. Engram records the workload’s useful operating range and freezes its limits. Keep each measurement scoped to its actual serving backend and placement. A mock or a published price alone supplies no acceptance baseline. (R5:122,185-195,201-203,222-224)
4. Compute one-sided `L95` and `U95` as the 5th and 95th nearest-rank percentiles of 2,000 seeded bootstrap replicates. Resample independent families with replacement, retaining translations, steps, twins and all predictions together. Use the same draws for paired
   candidate–reference differences. For timing/cost also resample independent load blocks and record their count. Freeze the algorithm, strata and seed. For rare binary events report exact one-sided binomial upper bounds on independent families with any event, including zero
   observed events. Sparse/undefined bounds require additional support. (Carbon:31-39, [JUDGMENT])
5. **Precision guardrail.** For a supported reference with observed FP and positive precision use `P_floor = L95_cal(P_ref)`. If `FP_ref=0` with true positives, a bootstrap of perfect precision collapses to 1. Use `P_floor = 1−alpha_FP`, where `0 < alpha_FP < 1` is the maximum false-discovery fraction `FP/(TP+FP)` that engram freezes for the scope from calibration exposure and acceptable review burden. Require positive prediction support and `L95_blind(F1_candidate−F1_ref) ≥ 0` as a separate paired gate. Apply the same precision guardrail when a real comparator emits zero predictions and reference precision lacks a denominator. An absent tolerance leaves the cell `insufficient evidence`. (Carbon:31-39, R5:201-203,328)
6. **Recall, F1 and utility.** For supported positive references freeze `L95_cal(q_ref)` as the floor. For recall/F1 also require paired non-inferiority `L95_blind(q_candidate−q_ref) ≥ 0`, or superiority `> 0` if preregistered. For each defined zero reference or collapsed zero floor require **both** `L95_blind(q_candidate−q_ref) > 0` and `q_candidate ≥ q_min`. Engram freezes a positive `q_min` from the downstream workload before blind release. This applies to native E-docs strict recall/F1 and any supported zero precision/utility metric. An undefined useful floor gives `insufficient evidence`. For example, 125 TP and one FP give precision 125/126. Compare it to the recorded guardrail and test the paired F1 gate. (Carbon:31-39, R5:201-203,328)
7. Freeze `U95_cal` ceilings for W, operational errors, latency, allocated cost per 1,000 and excess false unique links, and `L95_cal` floors for completion and throughput. For rare errors report the family-event upper bound. Apply the direct threshold above, any tighter measured capacity and applicable authorized spend ceiling. Apply structural zero checks on their first violation. Freeze local deterministic drift at zero and SaaS drift against its measured limits. Publish estimates, intervals, supports, failure counts and missing data. (R5:201-224)
8. Before disclosing blind inputs, engram signs numerical limits, `q_min`/`alpha_FP` where applicable, support, comparator, calibration and policy digests. Score the fixed candidate and paired comparator on the blind schedule. Apply each point bound and required paired-confidence gate per supported required type, micro/macro aggregate and language. Apply operational and downstream bounds to their named workload. A blind failure stays in history. Tuning requires fresh sealed families and a new freeze. (R5:201-203, SJ:603-604)

**Reading the matrix.** Q gates strict per-type and micro/macro P/R/F1. W gates matched-pair seam excess with its minimum support. O gates measured cold/warm p50/p95, completion, both cost denominators, drift and applicable throughput, queue, RSS and event-loop budgets. Each enabled cell also requires the shared mode-parity test for its placement and the fixed-build comparison where applicable. Split the ONNX columns by actual WASM/native backend and qualified host. Apply the measured whole-sweep threshold to every enabled `direct` cell. Partial matching and unobservable provider internals remain diagnostic unless a profile claims a verified internal property. (R5:199-224)

| Use and downstream gate (in addition to Q/W/O) | Disabled | In-process ONNX | In-process SaaS | Delegated → ONNX | Delegated → SaaS |
|---|---|---|---|---|---|
| E · Persisted exact citation recall ≥ E floor on code and docs | Zero NER effects after merge | Q/W/O, source digest and citation | Q/W/O, synthetic E, price/identity | Q/W/O, same-build parity after mesh hop | Q/W/O, synthetic E, service receipt and provider settlement |
| M · Same-space grounded recall ≥ M floor, every admitted proposal cites its event | Pending/disabled in both workflows | Q/W/O in direct and dreaming | Q/W/O on invented sessions, including disclosure denial | Q/W/O per workflow within remaining sweep/batch budget | Q/W/O on synthetic sessions, both grants at serving boundary |
| L · Linked-tuple F1 ≥ L floor, false-unique rate ≤ L ceiling | Zero NER evidence at resolver | Q/W/O, registry/partition pinned | Q/W/O on synthetic records and aliases | Q/W/O, identical resolver and partition | Q/W/O on synthetic L, false links counted over all passages |

Issue `pass` only for a complete, unexpired scope meeting every gate. A witnessed breach is `fail` and takes precedence. Unmeasured, unsupported, unverifiably pinned or missing mandatory evidence yields `insufficient evidence`. Block production activation in either case. A passing synthetic SaaS
experiment establishes performance on that synthetic scope only. The disabled verdict attests suppression. SJ Gate A separately determines eligibility for a memory view. (R5:124-128,195,199-203, SJ:598-604)

## Node qualification harness and receipts

### Request, authority and failure witnesses

The Node runner imports the **installed** `NerPortV1` and shared validators. Resolve a closed descriptor and profile by exact reference. Send `schemaVersion`, optional `correlationId`, `descriptorRef`, `profileRef`, `mode` (`standard` or `deterministic`), language, untouched text, ordered labels/descriptions and relative `budgetMs`. Pass an AbortSignal out of band. The composition root supplies verified principal, workspace and policy. (R5:64-86,106-116)

Validate and freeze the request. Check authorization, qualification and the reservation of concurrency and possible cost before dispatch. Persist the dispatch marker, settle or release once on a known terminal outcome, and retain uncertain liabilities for reconciliation. The service generates `callId`. The bounded caller correlation ID is independent of authority and retry policy. (R5:112-126)

Test both sides of every deployed limit. V1 caps text at **32 KiB UTF-8**, JSON request and response at **256 KiB** each, labels at 32 unique IDs of ≤64 bytes, descriptions at ≤256 bytes each, windows at 128 and spans at 2,048. Lower profile limits prevail, including the direct ceilings. Oversize, unknown fields, invalid encoding or excessive output fails the whole call at the relevant stage. Verify zero dispatch for invalid input. (R5:88,107-114,209)

[JUDGMENT] E05b owns the caller chunker in `src/ner-qualification/consumers.ts` for repository files/pages and `dreaming` inputs over 32 KiB UTF-8. Freeze overlapping exact source excerpts cut at grapheme boundaries within the call’s byte limit. Preserve the step/document ID, original digest and each chunk’s base UTF-16 and UTF-8 offsets. Verify full source coverage.
Reassemble predictions in the original document’s UTF-16 and UTF-8 coordinates. Deduplicate exact cross-chunk matches at the same global occurrence before scoring the document once. Check `source.slice(base+charStart,base+charEnd)` at the persisted citation using the UTF-16 base. Keep caller chunks distinct from model windows. The one-call `direct` profile defers an oversized excerpt to `dreaming`.
In `tests/ner-citations.test.ts`, place a multibyte grapheme across the byte cap and the second identical mention in the overlap. Require both original mentions at their global UTF-16 and UTF-8 ranges, each exactly once. (R5:107-108,157-159,199, Carbon R3:60-67)

**Neutral service authentication.** Use the cluster-mesh `ServiceTokenVerifierPort` with its lazy, serving-only `@sentropic/oauth-verify` adapter and locked peer. Verify that the service-auth dependency closure excludes `@sentropic/llm-gateway` and run the packed serving fixture with that package absent. The client’s `ServiceDpopCredentialBrokerPort` obtains a DPoP-bound service token and signs each route request. Verify the registered TLS origin, issuer, exact audience, signed key binding, scope, method/URL proof and shared replay protection. The request-scoped `VerifiedInvocationContextPort` resolves the signed `service_binding` against the active workspace grant, generation and policy. The embedded API and standalone local root use their own verified authority and enter the same admission procedure. (R5:84-98)

Run `GET {baseUrl}/ready` and `POST {baseUrl}/extract` against both registered base paths, `/api/v1/llm-mesh/v1/ner` for the API and `/llm-mesh/v1/ner` for the dedicated host. Check `ner:readiness` and `ner:invoke` separately. Send the ready response’s exact strong `ETag` as `If-Match` on extract. A Bearer credential or invalid/replayed proof gives 401, insufficient scope or a revoked grant gives 403, and unavailable verification gives 503. Verify zero execution on these refusals, a wrong registered path, stale/missing precondition or an expired/second-hop registration. A scoped readiness probe performs zero inference. Test warm-up, generation change, expiry and drain. (R5:76-98,112)

Forward the remaining policy-clamped budget and enforce the caller deadline. V1 permits zero or one serving attempt, at most one delegated hop and `fallback: 'none'`. Keep timeout, 429, credential drift, truncation and bad offsets as failed outcomes. Reconcile an uncertain reservation or dispatch against the admitted call. SJ-9 can schedule later enrichment separately. (R5:114-128, SJ:470-479)

### Mode parity

**A single `NerResult` covers in-process and delegated extraction.** Use the installed serializer and closed validator on both paths. Every arm carries `schemaVersion: 1` and `correlationId`. Check the normalized opaque correlation, status/code and body together on HTTP, including errors emitted by service auth. Capture the actual serving envelope and compare the entire decoded client result in a loopback fixture, including its authoritative receipt and any trace. A proxy-added wrapper, dropped field, fabricated receipt or extra spans fails the gate. (R5:84-88,109-116,124)

| Fixture on the shared contract | Required result and receipt |
|---|---|
| Production or qualification success, including zero spans | `ok: true` with `kind: 'spans'` in production or `kind: 'experimental-spans'` in qualification, validated spans and a persisted `NerReceipt`. Qualification receipts carry `experimental: true`. Only the authorized experimental success can carry a bounded trace. Production ingestion rejects experimental results. |
| Invalid/oversized input, unauthorized invocation, stale binding, unsupported deterministic recipe | `ok: false`, `kind: 'error'`, `error: {code}`, `receipt: null`, `callStatus: 'refused-pre-admission'` for an explicit refusal before reservation in either placement. Assert zero attempts and egress using fixture counters. |
| Admitted terminal error, including a failure before the first engine attempt | `ok: false`, `kind: 'error'`, `error: {code}` and the persisted authoritative `NerReceipt`. Check dispatch, attempts (0 or 1), actual identity when observed, outcome and settlement against the serving record. |
| Delivery failure or unconfirmed terminal persistence | The error has `receipt: null`. Use `callStatus: 'not-sent'` only with proof of no delivery. Uncertain delivery, a lost response or an untrusted/malformed reply after send gives `callStatus: 'unknown'`. A failed terminal write gives `RECEIPT_UNAVAILABLE` with `unknown` in both placements. Withhold spans and reconcile the admitted call. |

Only the null-receipt error arm carries `callStatus`. Every error is span-free. Validate the shared HTTP mapping on the wire, including `400 INVALID_REQUEST`, `413 INPUT_TOO_LARGE`, `401 UNAUTHENTICATED`, `403 UNAUTHORIZED`, `409 BINDING_MISMATCH`, `412 STALE_BINDING`, `428 PRECONDITION_REQUIRED`, `422 UNQUALIFIED`, `429 OVER_CAPACITY`, `502 INVALID_RESULT`, `503 UNAVAILABLE` / `RECEIPT_UNAVAILABLE` and `504 DEADLINE_EXCEEDED`. A terminal cancellation can yield `503 CANCELLED` on a live connection. HTTP 200 is reserved for success. Record exactly one caller outcome and observed elapsed time for every scheduled call, including outcomes with a null receipt. (R5:109-126)

Exercise the same frozen authorized requests, denial controls and admitted failures in-process and through each registered mount. Within a single delegated call, require the serving and received envelopes to agree field for field. Across independent calls verify the same result arm, error/receipt disposition, mode, actual executor and recipe whenever observed. Validate each call’s own IDs, timestamps, measured timings, placement/generation and settlement against its own evidence. For identical attested deterministic builds, compare ordered spans and window/word-index digests on fresh and warmed runs. Inject a changed backend, lost error receipt, altered trace and changed result arm as negative controls. A receipt-null transport outcome has its own delivery witness. (R5:109-126,201-203)

### Local ONNX and delegated attestation

Import `PinnedOnnxArtifactManifestV2` from the neutral leaf. Pin the **canonical whole-manifest digest** out of band in the trusted descriptor and qualification scope. Use SHA-256 over the UTF-8 JCS manifest bytes with the published inventory order. It binds `schema_version: 2`,
`adapter_id`, `graph_profile`, `artifact_source_uri`, full `source_revision`, `publisher_trust`, `upstream_build_provenance` and every file’s role/path/length/SHA-256. Migrate any stored legacy configuration to a complete V2 pin before load. (R5:106,162-172)

Verify model or split graphs, external tensors, tokenizer and configs against that pin in read-only custody. Reject missing/extra files, symlinks, duplicate inventory entries or conflicting role/path assignments, path substitution and bad external ranges. Audit bounded graph
imports/operators/opsets and nested graphs/tensors before creating a session. Feed the verified bytes to the loader. Pin JS/WASM assets, package integrity and serving image **separately**. C1–C6 cover rights, publisher/export provenance, inventory, graph safety, training-data
terms and scans of the exact dependency closure and image as well as qualification. (R5:162-172)

| Local candidate, in qualification order | Pinned upstream graph | Bytes and model SHA-256 |
|---|---|---|
| First-party `knowledgator/gliner-x-small` quantized, revision `d51a0984d11084a55f9df3899d9dbf7704f580f5` | `onnx/model_quantized.onnx`, first witness after C1–C4 | 172,716,978 · `d76b3349fd4bfe44573221c0912ed459f432d14317552fdc65935dabcb833c4a` |
| Community `dilys-ai/gliner-x-base-int8`, revision `ddaf1b4f42d2a981546daa0ed6eb34fffefff34a` | `onnx/model_quantized.onnx`, INT8 comparison | 369,862,229 · `ae4c15be479ced9b81dee0d8605d1c74448fd75349de6e72405dd31910b89e54` |
| First-party Small FP32, same first-party revision | `onnx/model.onnx`, quality control in a separately memory-capped host | 688,773,285 · `6b349feedf138431e22be9bc26221511e2774503517c8713c0531bee499d4164` |

The shared tokenizer file is 16,335,050 bytes with SHA-256 `619d3790cf59a0e50afdf04239db19093568fbd8d806963e35d54a8fb71d099c`. Each graph/file digest above identifies upstream bytes. The verified whole V2 `bundleDigest` for each candidate remains `unverified`. Require the pinned whole bundle at preflight, load, run and replay, or equivalent authenticated serving attestation for the same bundle/image/generation. Record Apache-2.0 model notices and the unresolved `knowledgator/gliner-multilingual-synthetic` terms. GO-1 covers the named residual training-data risk. DanKau remains quarantined. (R5:164-182,328)

**Pinned CPU recipes.** The optional peers are pure-JS `@huggingface/tokenizers@0.2.0`, `onnxruntime-web@1.31.1` and `onnxruntime-node@1.24.3`. Lock the tokenizer plus the selected runtime in the serving root with package integrity and script-disabled installs. For single-thread Alpine WASM, load `onnxruntime-web/wasm` off the main thread, set `ort.env.wasm.numThreads = 1` and disable proxy workers. Verify ESM/WASM names, lengths and SHA-256 in the separate runtime inventory. Map `ort.env.wasm.wasmPaths` to the read-only assets before session creation. Exercise the externalized loader and worker in the built Node 24 API image with network denied, including real session creation, inference and golden token/offset comparison. (R5:134-142,157-159)

The native comparison runs on pinned `node:24-bookworm-slim` or a supported dev host. Stage the audited CPU binary offline with `ONNXRUNTIME_NODE_INSTALL=skip`, lock OS/architecture, binary and shared-library hashes, and run sequentially with two intra-op threads and one inter-op thread. A runtime change gets its own descriptor/profile and measurements. Record actual `local-onnx-wasm` or `local-onnx-native` in the receipt. Use Node/TypeScript throughout fixture generation, inference, scoring and replay. (R5:110,138-142,220-224)

**Standalone local adapters.** From `@sentropic/llm-mesh/ner/host`, open `createLocalNerHost({ workspace, policy, artifactRoot, profileStore, receiptStore, runtime, clock, limits })`. It returns a bound `NerPortV1` plus readiness/drain/close controls. Drive the same trusted service offline from an authorized workspace, without a listener, enrollment or provider credentials. Verify each adapter through the published host. (R5:73,116,144-153)

| Host port | Offline qualification witness |
|---|---|
| `authorize` | Bind process authority to the workspace and policy revision on each invocation. A wrong workspace, disallowed content class or references-only view yields zero dispatch. |
| `qualification` | Verify the immutable profile/evidence digest, signer or trusted pin, expiry, workload, descriptor, artifact/runtime and taxonomy. Changed evidence refuses. Authorized fixtures use the separate experimental profile. |
| `admission` | Exercise the process semaphore, one initial slot, deadline-bounded queue and zero waiting for direct. A saturated call refuses. On cancellation hold the slot until work drains and settle/release it once. CPU provider liability is zero. |
| `receipts` | Use an isolated workspace-local metadata journal with atomic dispatch and terminal records keyed by service `callId`. Force a terminal write failure, require the shared null-receipt error and reconcile the outstanding marker on restart. |

### SaaS offers and authorized synthetic execution

The 21 November 2026 survey provides documentary evidence. Each live deployment measurement remains `unverified`. Pin the selected endpoint/account, model, provider-backed immutable deployment revision or equivalent attestation, offset unit, tariff and policy. Rebind and requalify on change. (R5:185-195)

| Offer in r5 §5 | Evidence available for qualification planning |
|---|---|
| **Fastino GLiNER 2.5 Multi, first candidate** | `POST https://api.fastino.ai/v1/chat/completions`, bearer key, `fastino/gliner2.5-multi-v1`. Catalog USD $0.03/M input tokens and $0/M output, Apache-2.0 model. Immutable served revision, enforceable region/failover and account retention/ZDR terms `unknown`. (R5:191) |
| Superlinked SIE Serverless multilingual GLiNER | SIE API key, `POST https://api.superlinked.com/v1/extract/urchade/gliner_multi-v2.1`, catalog USD $0.0907/M tokens. Advertised US/EU options. Route-specific residency, retention and immutable revision `unknown`. (R5:192) |
| Hugging Face dedicated Inference Endpoints | Protected custom endpoint/container. Published CPU examples USD $0.033/hour (AWS) and $0.060/hour (Azure). Record selected region, account terms and image/artifact digests. Qualified instance price and actual deployment pin `unknown`. (R5:193) |

Begin with hermetic Fastino fixtures. Build one explicit entity schema from allowlisted labels with `include_spans: true`, `include_confidence: true`, `store: false` and `truncate_overflow_text: false`. Require both `x_fastino.truncated === false` and `x_fastino.default_schema_applied === false`. A missing or true flag yields `INVALID_RESULT`. Check one bounded terminal choice, served identity, unit conversion and original-text offsets. Map provider 425 (“Deployment is warming”) to one admitted `UNAVAILABLE` error with its authoritative receipt, one attempt and zero retries. The provider bearer credential stays at the serving host. (R5:124-136,160,191-195)

A bounded live probe, readiness evidence and this campaign’s provider calibration/blind inputs all use steward-verified synthetic text and descriptions under the test grant. The rule applies through either mesh target. A mutable alias can support exploratory experimental observations. A passing pinned deployment requires immutable identity, measured performance and the applicable policy evidence. Real held-out text requires the same external authorization as production under GO-2 and a separately commissioned scope. (R5:87,124-128,185-203,329)

### Evidence and replay

| Object | Bound contents and checks |
|---|---|
| Run manifest | Bind `CorpusRef`, suite/view/split and source hashes, scorer/comparator revisions, taxonomy/registry, ordered labels, thresholds, chunk/window policy, seeds, fixture roles and load schedule. Pin binding, inference mode, trusted execution profile, expected backend and recipe/build, image/host class, V2 bundle or immutable deployment, Node/ICU/tokenizer/ORT, package integrities, grants, budgets and tariff. Record cold session boundaries and excluded warm-up. Interleave comparator/candidate blocks. (R5:106-110,118-128,201-224) |
| Service receipt and caller record | Keep one outcome per scheduled call. Verify the serving `callId`, correlation, `descriptorRef`/`profileRef`, binding/generation, policy/qualification digests and experimental stamp. Read `requestedBackendId`, actual `backendId` and `servedEngineRef`, artifact digest or served revision, `mode`, recipe/build digests, UTC bounds, `timingsMs`, dispatch, attempts, error/outcome, usage and cost provenance, and residency/retention ref. When execution identity is unobserved the actual ID and engine ref are both null. Keep null-receipt and null-backend outcomes in the scheduled binding’s totals and report their `unknown-identity` count and reconciled spend. A receipt-null row retains its error, `callStatus` and caller elapsed time. Join only validated opaque references. (R5:109-126,203) |
| Controlled evidence | Store predictions/gold, original source bytes, the planner projection, any call-linked trace, caller intervals, failure-penalized diagnostics, load measurements and settlements in digest-bound sidecars. Keep input text, label IDs/descriptions, mentions, spans and auth material out of receipts and logs. A trace carries indices, ranges and counts only. Keep blind joins in engram custody and publish aggregate support, errors, parity verdicts and metrics. (R5:110-122,199-203) |
| `NerQualificationProfileV1` | Bind the service/descriptor digest, artifact or immutable served deployment, decoder/runtime/host, placement, inference recipe, taxonomy, locale/workflow, request/label/window budgets, confidence cutoff/overlap, authorized data/residency/retention/cost, split/scorer, metrics/thresholds, signed evidence digest and expiry. The experimental profile authorizes collection. Production admission requires current, passing evidence for every enabled workload/host. A changed bound input invalidates that scope. (R5:106,118-128,199-203) |

**Check the open seed independently.** With `SPEC` set to this file, the following Node command verifies the published bytes.

```sh
node --input-type=module - "$SPEC" <<'NODE'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const source = readFileSync(process.argv[2], 'utf8')
const bytes = source.split('\n```jsonl\n')[1].split('```\n')[0]
const digest = createHash('sha256').update(bytes, 'utf8').digest('hex')
if (digest !== '7f296825ac51c26f809242ebdb326bb74cc038affc98088df6d0760c5a648c85') throw Error('seed digest mismatch')
console.log(digest)
NODE
```

**Rerun a campaign.** The proposed CLI lives at `scripts/ner-qualification.mjs`. In the locked Node environment, set `RUN` to the immutable manifest, `DATASET_SHA` to the trusted suite digest and `BINDING_SHA` to the trusted binding digest. An enabled binding pins the ONNX whole bundle or the immutable served deployment. Calibration and blind runs execute the frozen comparator and candidate. Set `LIMITS` to engram’s signed limits and `CAL`, `FREEZE` and `BLIND` to distinct custody locations. `REPORT_SHA` comes from the signed blind assessment. The following commands exercise the offline path.

```sh
node scripts/ner-qualification.mjs verify --manifest "$RUN" --dataset-sha256 "$DATASET_SHA" --binding-sha256 "$BINDING_SHA"
node scripts/ner-qualification.mjs run --manifest "$RUN" --split calibration --output "$CAL"
node scripts/ner-qualification.mjs freeze --manifest "$RUN" --calibration "$CAL" --limits "$LIMITS" --output "$FREEZE"
node scripts/ner-qualification.mjs run --manifest "$RUN" --split blind --freeze "$FREEZE" --output "$BLIND"
node scripts/ner-qualification.mjs replay --manifest "$RUN" --freeze "$FREEZE" --bundle "$BLIND" --expect-report-sha256 "$REPORT_SHA"
```

For an approved non-hermetic collection, use the E04a target below in place of each inference run. Set `RUN_MANIFEST` to the immutable phase-specific manifest and `NER_RECEIPT_DIR` to the corresponding output. The blind manifest binds the signed freeze. Restrict egress to the manifest’s approved endpoint. Verification, freeze, scoring and replay remain offline. (R5:242-244,319-320)

```sh
make -f scripts/ner.mk run-ner-qualification RUN_MANIFEST="$RUN_MANIFEST" OUT="$NER_RECEIPT_DIR" ENV=test-engram-ner
```

For `disabled`, use its manifest and trusted pins with `verify` above. Set `CONF` to the conformance bundle path and `CONF_REPORT_SHA` to the digest from its signed assessment.

```sh
node scripts/ner-qualification.mjs run --manifest "$RUN" --suite conformance --output "$CONF"
node scripts/ner-qualification.mjs replay --manifest "$RUN" --bundle "$CONF" --expect-report-sha256 "$CONF_REPORT_SHA"
```

Offline `replay` may omit `--freeze` only for a verified `disabled` manifest and conformance bundle. Verify the zero-call witness for every scheduled consumer. Enabled blind replay requires its matching signed freeze and must reproduce the signed report from original outcomes, gold, timings, parity evidence and settlement. Fresh inference creates new receipts and may incur spend. CLI, commissioned corpora and live measurements remain `unverified`. (R5:201-203,242-244,319-322, Carbon R2:80-88)

## Test-first implementation lots

R5 §7 assigns **66 delivery lots and 191 agent-hours**. Sentropic owns 56 lots (162.5 h), including X-NER. Engram owns the **10 lots below (28.5 h)**. GPT-6.2 Sol xhigh builds the engram work. The numbered qualification lots from v0.1.2 are mapped to their r5 owners below. Where a number is shared, the table specifies the check each owner delivers. Corpus authoring, independent annotation/adjudication and provider or owner wait time are sized separately. (Brief:39, R5:238-244,257-324)

Start each lot with the failing witness and finish with the same scope green. The LOC targets include source, tests, fixtures, Makefile edits and generated changes. Split at a green boundary before exceeding 150 changed lines per commit. E00 provides the locked runner in `scripts/ner.mk` from the first lot. Each test scope below is relative to the engram repository and runs with this command. The locked test environment denies outbound connections and allows isolated loopback TLS fixtures for remote conformance. (R5:242-244,313-322)

```sh
make -f scripts/ner.mk test-ner-engram SCOPE="$TEST_SCOPE" ENV=test-engram-ner
```

| r5 engram lot | Hours | LOC | v0.1.2 qualification lot(s) | Failing witness and bounded delivery | Test scope |
|---|---:|---:|---|---|---|
| E00 | 2 | 140 | 3 · runner/verify | A changed pin, external network dependency or disallowed untracked source must fail. Own `scripts/ner.mk`, the CLI’s `verify` operation and `src/ner-qualification/manifest.ts`. Exercise the existing zero-Python guard on an untracked, non-ignored `requirements-ner-test.txt` in a disposable checkout. | `tests/ner-runner.test.ts` |
| E01a | 2.5 | 140 | 4 · corpus and splits | A changed label, leaked family, real-origin provider view or sealed body in git fails. Pin taxonomy, nesting, rights, development/calibration/blind assignments and external `CorpusRef` digests in `corpus.ts`. | `tests/ner-taxonomy.test.ts` |
| E01b | 3 | 145 | 1 · seed and scorer | Require 16 TP, 0 FP, 0 FN on the literal seed self-score. Fail on duplicate reuse, a greedy IoU match, a failed positive omitted from FN or a split leak. Own `scorer.ts` and the seed fixture. | `tests/ner-scoring.test.ts` |
| E01c | 2 | 130 | 2 · aggregates and 12 · freeze criteria | A missing FR type, failed eligible document or wrong blind shape must change support or verdict. Own `aggregate.ts` and the support, paired bounds and threshold-freeze checks, including zero-reference floors. | `tests/ner-aggregates.test.ts` |
| E02 | 3 | 145 | 5 · offsets and 7 · local host | A wrong pin, network access, shifted repeated citation or undurable terminal receipt fails. Consume the installed local factory, four adapters and whole V2 bundle. Exercise real inference and original-coordinate controls in `local.ts` and `offsets.ts`. | `tests/ner-local.test.ts` |
| E03 | 3.5 | 145 | 8 · mesh and placement parity | A disabled dispatch, wrong route, expired generation, disclosure failure, changed error arm or receipt loss fails. Drive both registered mounts through the shared validator. Own `mesh.ts` and the in-process/delegated parity fixtures. | `tests/ner-remote.test.ts` |
| E04a | 3.5 | 145 | 6 · windows, 9 · SaaS, 11 · operations and 12 · run | `E04a-1` rejects false seams and altered traces with window probes in `windows.ts`. `E04a-2` tests operations and determinism in `operations.ts`, including missing error rows, wrong backend/mode or timings, both direct p95s, sizing, cost and replay drift. `E04a-3` tests `saas.ts` with provider fixtures and wires `run` in `scripts/ner-qualification.mjs` to the campaign target in `scripts/ner.mk`. | `tests/ner-qualification.test.ts` |
| E04b | 3.5 | 140 | 12 · signed freeze/verdict and 13 · replay | A changed freeze, omitted held-out call or unreconciled cost claim breaks assessment. Own `freeze`, `decision.ts`, offline `replay.ts` and aggregate publication. Disabled conformance replays its signed digest without a threshold freeze. | `tests/ner-replay.test.ts` |
| E05a | 3 | 145 | 10 · M consumer | A synchronous or over-budget direct path, shared dreaming policy, hidden retry or graph claim after failure fails. Drive SJ-9 through `consumers.ts`. Activation consumes the passing profile and parity evidence. | `tests/ner-enrichment.test.ts` |
| E05b | 2.5 | 135 | 10 · E and L consumers | A dropped repository citation, a first-match relocation of a repeated mention or a uniquely selected ambiguous link fails. Own the `> 32 KiB` caller chunker in `consumers.ts` and the multibyte, repeated-mention seam test for repository and `dreaming` inputs. Verify persisted E citations and the exact L partition, occurrence and resolver outcome. | `tests/ner-citations.test.ts` |

Unqualified module paths in the table are under `src/ner-qualification/`. E00 and E05a also run `make -f scripts/ner.mk check-no-python ENV=test-engram-ner`. The runner applies the existing guard to tracked files and untracked files that Git includes. The three E04a commits share the table’s single r5 estimate. Each must stay within 150 changed lines and pass `make -f scripts/ner.mk test-ner-engram SCOPE=tests/ner-qualification.test.ts ENV=test-engram-ner`. E04a-3 adds the E04a `run-ner-qualification` gate for approved non-hermetic collection. E04b replays stored evidence offline. E01 data and scoring work can begin immediately. E02/E03 consume the packed X-NER candidate before E04 gathers qualification evidence. (R5:226-244,313-324, Carbon R3:60-67)

## Owner GO

| Decision | Scope and default |
|---|---|
| **GO-1 · Local training-data provenance** | Only if terms remain unresolved for a named local production candidate, the owner may accept that specific residual corpus risk or require a checkpoint with verifiable terms. The default is qualification-only. Model/encoder licensing, artifact integrity, graph checks and empirical qualification remain mandatory. (R5:168-172,328) |
| **GO-2 · External processing and spend on real data** | After immutable served-revision, residency and retention evidence, the owner may authorize a named provider/account, region, data classes and spend ceiling for real engram content, including real held-out text. Default to local/mesh processing without SaaS egress for real data. Live synthetic evaluation uses its approved test budget and synthetic grant. (R5:124-128,195,329) |

Engram signs the thresholds and evidence. The conductor selects and measures runtimes. These are delivery responsibilities within the two-decision boundary above. (R5:201-203,326-329)

## Prior qualification review dispositions

| Finding | Retained qualification witness |
|---|---|
| Carbon B1 · Threshold extremes | Pair the precision guardrail with the F1 comparison. A zero reference requires a positive useful floor and a positive paired gain. Engram signs both before blind release. |
| Carbon B2 and round 2 m1 · Window population | Use actual multiword straddles at 513 and in W, independent 511/512 controls and the 20/25-family minima. Count shifted twins separately from primaries. |
| Carbon B3 and m2 · Scorer and gold | Pin UAX #29/Node/ICU, deterministic one-to-one matching, both drift denominators, three resolver outcomes, all predicted unique links and the nesting matrix. |
| Carbon M1 and round 2 m3 · Delivery and custody | Map the qualification work into the r5 lots above. Keep full calibration/blind bundles external, exercise the untracked-file guard, and replay disabled conformance from its signed evidence. |
| Carbon M2 and round 2 m2 · Service evidence | Distinguish planner projections, observed traces, caller wall time and authoritative receipts. Exercise the frozen result union on both placements. |
| Carbon m1 · Operational bias | Publish both scheduled/completed cost denominators and a separately labelled failure-penalized latency series alongside the measured all-terminal distribution. |

## r5 alignment — dispositions

| Frozen decision | Disposition for engram qualification |
|---|---|
| Shared result, failure envelope and receipt (§§2–3) | E03 exercises the same serializer and validator in-process and through both mounts, including auth refusals, admitted failures and uncertain persistence/delivery. E04a requires complete outcome rows and same-build deterministic span/trace parity. |
| Neutral auth and X-NER handoff (§§2, 6.2) | E03 tests the registered full base path, the gateway-independent `ServiceTokenVerifierPort` and the workspace grant. E02/E03 consume the appropriate host-selected and remote-only packed tuples. PR #465 rows 71b/71c/72 bind the selected port into SJ-9. |
| Local composition, pins and candidates (§4) | E02 uses the four standalone adapters, exact tokenizer/WASM/native recipes and whole V2 bundle. The first-party quantized graph is first, Dilys INT8 is the comparison and FP32 is a separately sized control. |
| Observable inference and provider outcomes (§§3–5) | E04a reads actual mode/recipe, measured stages and backend identity from the receipt, validates window traces and preserves null observations. Fastino’s two false flags and one-attempt 425 error are hermetic fixtures. |
| Direct sizing and datasets (§6.1) | E01a pins FR/EN workload and control populations. E04a measures both direct input ceilings, cold/warm load and host headroom. E05a requires the measured 2,500 ms complete-sweep gate. Dreaming has its own evidence. |
| Delivery and owner remit (§§7–8) | The ten-row crosswalk assigns all qualification work within engram’s 28.5 h. GO-1 and GO-2 are the only owner decisions. Production passes await measured, signed evidence. |

## Review round 3 — dispositions

| Finding | Disposition in v0.1.4 |
|---|---|
| m1 · Applied | The direct gate requires both warm p95s on the eligible schedule. Intentional refusal controls have a separate deadline check. (Carbon R3:48-56) |
| m2 · Applied | E04a has three test-first commits under its r5 gate. E05b owns the shared caller chunker and its chunk-seam test. (Carbon R3:60-67) |
| m3 · Applied | Scheduled cost includes reconciled `unknown-identity` charges. Confidence drift uses one-to-one exact matches with two numeric confidences. (Carbon R3:71-79) |

## Summary

- `E00`, `E01a`, `E01b` and `E01c` pin the runner, FR/EN families, scorer, support and pre-blind criteria. `E02` exercises the offline host, its four adapters, pinned tokenizer/runtime and verified V2 artifact.
- `E03` checks in-process and delegated result/receipt parity through both mounts with neutral service auth. `E04a` and `E04b` collect receipt-backed mode, timings and identity, compare replay spans and reproduce the signed assessment.
- `E05a` checks both warm `direct` p95s against the tighter of 2,500 ms and the frozen workload ceiling. Dreaming has its own policy. `E05b` verifies chunk seams, persisted citations and exact registry outcomes.
- R5 assigns engram 10 of 66 lots (28.5 h). The two owner GOs cover local training-data provenance and real-data SaaS processing/spend. Backend qualification awaits measurements.
