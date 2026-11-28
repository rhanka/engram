VERDICT: CHANGES-REQUESTED

# Peer Review (r1) — `SPEC_NER_QUALIFICATION_DATASETS_AND_METRICS.md`

- **Reviewer:** Gemini 4 Carbon (High) — Adversarial Design & Data-Science Review
- **Target:** `/home/antoinefa/src/graphify/.graphify/scratch/design/ner-qualification/SPEC_NER_QUALIFICATION_DATASETS_AND_METRICS.md` (`v0.1.0`, author GPT-6.2 Astra)
- **Brief:** `/home/antoinefa/src/graphify/.graphify/scratch/design/ner-qualification/BRIEF-ner-qualification.md`
- **Architect References:**
  - `r3` snapshot: `/home/antoinefa/src/sentropic/.tmp/rv/llm-mesh-ner-decision.r3.snapshot.md` (`SHA-256: 4ea1f086957acc09caa92565b95cf10a7f87577f82ce31f5a4ae2355365f6148`)
  - Live `r4`: `/home/antoinefa/src/sentropic/spec/SPEC_EVOL_LLM_MESH_NER_AND_DECISION_CHOICE.md` (`Revision r4 · 2026-11-21`)
- **Inspected Git Refs:** `engram` `origin/main` at `2ed59880e6b106e131bdf80b4d9a9dc3064a70f1`; `sentropic` `origin/main` at `d8151a38fcda0422f6910e64a695f74e653d7859`

---

## Executive Summary

The draft is compact (409 lines <= 500-line cap), unusually well-grounded in `engram` (`2ed59880...`) and `r3` (`4ea1f086...`), and byte-accurate on its 12-row Seed JSONL (`SHA-256: 7f296825ac51c26f809242ebdb326bb74cc038affc98088df6d0760c5a648c85`, 16 UTF-16 spans, NFC/NFD astral offsets, repeated strings, and Demo CSV IDs). It also catches genuine integration traps in `engram` (`mergeCliAstAndSemantic` dropping `mentions`/`occurrences` at `src/cli.ts:552-558`, `relocateProposal` taking the first `indexOf` match at `src/entity-linking.ts:291`, and `TypedEntityOccurrenceV1.detector` omitting `"ner"` at `src/types.ts:684`).

However, **three blocking defects** and **two major execution/alignment gaps** prevent clean implementation and reproducible scoring without guesswork:
1. **Threshold derivation (`B1`)** breaks mechanically at both extremes of the cited `engram` reference systems (`P_reference = 1.0` collapses bootstrap `L95` to an impossible zero-FP blind gate, while `src/direct-llm-extract.ts` emits zero UTF-16 character offsets on E-docs so `q_reference = 0` triggers a trivial `> 0` pass).
2. **Window-boundary metrics and sealed `W` controls (`B2`)** are not uniquely computable and contradict the corpus-card document arithmetic (notably L's `1 passage per language` per family vs matched `(interior, seam)` twins and `Q`'s single-document denominator).
3. **Offset, determinism, L-tuple, and partial-matching formulas (`B3`)** leave concrete edge cases ambiguous across independent implementers (including a live Node 24 `Intl.Segmenter` disagreement on the spec's own isolated-mark probe `"l'\u0301"`).
4. **Lot budgets/custody (`M1`)** and **monolith Alpine `musl` / `r4` reconciliation (`M2`)** need targeted adjustments before Sol 6.2 executes Lots 1–13.

All seven findings below fit comfortably within the remaining 91-line budget (`409 -> ~465` lines).

---

## Findings

### B1 · BLOCKING — Statistical threshold derivation (`L95` / `U95`) fails mechanically at `P_reference = 1.0` (zero-FP collapse) and `q_reference = 0` (`direct-llm-extract.ts` emits no UTF-16 offsets)

- **Location:** `/home/antoinefa/src/graphify/.graphify/scratch/design/ner-qualification/SPEC_NER_QUALIFICATION_DATASETS_AND_METRICS.md:263-283`
- **Evidence:**
  1. **Zero-offset comparator on E-docs (`q_reference = 0`):** Line 263–265 mandates running `src/pipeline.ts:195-199` + `src/direct-llm-extract.ts:185-223` on calibration to set strict P/R/F1 floors (`Q`, lines 269–270, 282). In `engram` `2ed59880...:src/direct-llm-extract.ts:147-153`, `buildExtractionPrompt` asks the LLM for `'{"nodes":[],"edges":[],"hyperedges":[],"input_tokens":0,"output_tokens":0}'` with `file_type` (`code|document|paper|image|concept|rationale`) and `source_file` only — it emits **zero `Extraction.mentions`, zero UTF-16 `[charStart, charEnd)` intervals, and zero `App` types** (`ApiEndpoint`, `Spec`, `Requirement`, `DataEntity`, `DataField`). Thus strict span `q_reference === 0` across E-docs. Line 272's zero-floor fallback (`require L95(candidate − reference) > 0 on blind`) then admits a candidate with e.g. `2%` recall (`F1 = 0.04`) as "qualified" so long as `L95 > 0`.
  2. **Deterministic `P_reference = 1.0` collapse:** Conversely, for L (`src/entity-linking.ts:696-706`, exact `lexicon`/`pattern`) and AST symbol/file declarations in E, deterministic comparators routinely achieve `FP = 0` (`P_reference = 1.000`) on calibration for multiple `(type, language)` cells. Because every family resample of `TP > 0, FP = 0` has `P* = 1.000`, the 2,000-resample bootstrap lower bound in lines 269 & 273 yields `L95(P_reference) === 1.000`. Under lines 278 & 282 (*"candidate point estimates must satisfy every frozen bound in both FR and EN. Apply quality floors per required supported type"* across all 32 `(type, language)` cells), **a single false positive on 100 blind families (`P_cand = 0.992 < 1.000`) mechanically fails qualification**, even if recall jumps from `0.45` to `0.95`.
- **Fix:**
  1. In `Deriving the thresholds` (lines 263–279), separate **recall/F1 superiority or non-inferiority** from **precision guardrails** when the reference is a deterministic AST/lexicon/regex rule: if `FP_reference === 0` (`P_reference === 1`), do not set `P_floor = L95(P_reference) = 1.0`; instead set `P_floor` via an owner-ratified maximum false-positive tolerance (or Clopper–Pearson lower bound `1 - alpha_FP` paired with `L95(F1_candidate - F1_reference) >= 0`).
  2. Document explicitly that `src/direct-llm-extract.ts` currently produces no UTF-16 mention spans (`q_reference = 0` for strict offsets on E-docs unless wrapped in an offset-relocating adapter, which is prohibited from first-match guessing). When `q_reference === 0`, require **both** `L95(candidate - reference) > 0` **and** a provisional minimum utility floor ratified by the owner at the `freeze` step (`insufficient evidence` until ratified), preventing trivial `F1 ~ 0.02` admission.

---

### B2 · BLOCKING — Window-boundary metrics (`primary window cut`, `513`-probe placement, `W`, `clipped`) are underspecified and conflict with E/M/L corpus document counts and `Q` denominators

- **Location:** `/home/antoinefa/src/graphify/.graphify/scratch/design/ner-qualification/SPEC_NER_QUALIFICATION_DATASETS_AND_METRICS.md:82-85, 107, 114-116, 180-181, 209-220, 282-283`
- **Evidence:**
  1. **Corpus-count & `Q`-denominator contradiction on sealed `W` controls:** Lines 282–283 require **W** (*"the matched seam-excess ceiling"*) on **every** cell in FR and EN, and line 115 states *"Fresh seam/interior controls in the sealed use-case corpora supply empirical boundary scores."* Yet for L (lines 84 & 107), `200` families × `1 passage per language` = `200 FR / 200 EN` (`40 / 160 / 200`), leaving **zero room** for matched `(interior, seam)` twin documents with *"identical entity/context labels"* (line 210). Adding twin documents inside the same split would either change the `400/400` and `200/200` table totals or double-weight seam families in `Q` under line 181 (*"all scheduled, authorized content documents, counted once"*). Conversely, without guaranteed `> 512`-subtoken twin controls in calibration and blind, short repo/journal/manual texts yield `all eligible pairs = 0` (`0/0` in `W` -> `insufficient evidence` on all 9 cells per line 283).
  2. **Undefined `"primary window cut"` under 64-subtoken overlap (line 209):** With overlapped windows `[w_k.start, w_k.end)` (`w_{k+1}.start < w_k.end`, `R3:383`), there is no disjoint partition of text. Line 209 does not state whether a gold span `[s, e)` *"crosses a primary window cut"* iff `∃ k < K - 1 : s < w_k.end && e > w_k.end` (truncated at the right edge of window `k`), `∃ k > 0 : s < w_k.start && e > w_k.start` (truncated at the left edge of window `k`), or falls inside `[w_{k+1}.start, w_k.end)`.
  3. **Unpinned entity offset in `513`-subtoken probes & `W` pair definition (lines 114, 215, 219):** At `maxModelSubtokens = 512`, placements `511` and `512` produce a **single** window (zero cuts), and a `513`-subtoken input only cuts the target entity if the entity's subtokens straddle `w_0.end` (accounting for `R3:383`'s sentence/newline snap in the top 20% of budget). Line 114 pins total document subtokens (`511, 512, 513`) rather than the entity's subtoken interval relative to `w_0.end`, and line 219 (`all eligible pairs`) does not specify whether `W` pairs `(interior, 513-seam)` only while treating `511` and `512` as single-window ceiling controls.
  4. **Ambiguous `"clipped prediction"` (line 220):** *"overlaps the intended occurrence but loses one endpoint"* leaves two-endpoint internal truncation (`gold.start < pred.start < pred.end < gold.end`) and boundary overshoot (`pred.start === gold.start && pred.end > gold.end`) inconsistently classified across implementations.
- **Fix:**
  1. Define exact predicates in `Window boundaries` (lines 209–220):
     - `crossesWindowCut(s, e, windows) := ∃ k ∈ [0, K-2] : (s < windows[k].charEnd && e > windows[k].charEnd) || (s < windows[k+1].charStart && e > windows[k+1].charStart)`;
     - `fullyCovered(s, e, windows) := ∃ k ∈ [0, K-1] : windows[k].charStart <= s && e <= windows[k].charEnd`;
     - `clipped(pred, gold) := pred.label === gold.label && min(pred.end, gold.end) > max(pred.start, gold.start) && (pred.start > gold.start || pred.end < gold.end)` (separating `overshoot` when `pred.start < gold.start || pred.end > gold.end`).
  2. In `Unicode and window probes` (line 114) and `Window boundaries` (line 219), require the `513` placement's target entity to span `[w_0.subtokenEnd - a, w_0.subtokenEnd + b)` (`a >= 1, b >= 1`, sentence-snap disabled or padding sentence-free), and compute `W` strictly over matched `(interior, seam-straddling)` pairs (reporting `511` and `512` separately as single-window boundary-cap checks).
  3. Specify a minimum count of sealed `(interior, seam)` control pairs per `(use, language)` (e.g., `>= 20` calibration and `>= 25` blind families) and tag the shifted twin `role: 'seam-control'` so `W` is powered while `Q` counts only the primary document per family.

---

### B3 · BLOCKING — `grapheme-safe endpoints`, determinism tuple/denominator, L linked-tuple FP accounting, and partial bipartite tie-breaking are not uniquely computable

- **Location:** `/home/antoinefa/src/graphify/.graphify/scratch/design/ner-qualification/SPEC_NER_QUALIFICATION_DATASETS_AND_METRICS.md:186-188, 199-202, 225-226, 244-246`
- **Evidence:**
  1. **`grapheme-safe endpoints` disagrees across standard JS definitions on line 201's own test vector:** Line 200 requires `"grapheme-safe endpoints"` and line 201 tests `"isolated marks"` (such as `R3:368, 700`'s `"l'\u0301"`). Verified in Node 24: `new Intl.Segmenter('fr', { granularity: 'grapheme' }).segment("l'\u0301")` produces boundaries **`[0, 1, 3]`** (UAX #29 GB9 attaches `\u0301` to `'`, forbidding index `2`) and `[0, 5, ...]` on ZWJ `"👩‍💻"`, whereas `R3:367-368, 374`'s regex rule (`[\p{L}\p{N}]\p{M}*` + non-split UTF-16 surrogate pair) treats index `2` in `"l'\u0301"` and internal ZWJ code points as legal boundaries. Without naming the exact boundary predicate, Lot 5 (`Offset oracle`) and `@sentropic/llm-mesh/ner` can reject each other's valid spans.
  2. **Determinism hashes local-only fields and leaves `"repeat comparisons"` ambiguous (lines 244–245):** Line 245 hashes `(label,start,end,text,wordStart,wordEnd,windowIndex)`. Neither black-box SaaS adapters nor `r4`'s `NerSpan` (`R4:90`: `{ labelId, charStart, charEnd, text, confidence }`) expose `wordStart`, `wordEnd`, or `windowIndex`. Moreover, for $N$ documents replayed $R \ge 3$ times, `"changed-doc count / repeat comparisons"` could mean $\frac{1}{N(R-1)}\sum_{d=1}^N\sum_{r=2}^R \mathbf{1}[S_{d,r}\neq S_{d,1}]$, pairwise $\binom{R}{2}N$, or document-level $\frac{1}{N}\sum_d \mathbf{1}[\exists r > 1 : S_{d,r}\neq S_{d,1}]$, which differ by $1.5\times$–$2\times$ at $R=3$.
  3. **L end-to-end linked-tuple FP denominator (line 225):** *"L reports end-to-end P/R/F1 over exact `(doc,type,start,end,partition,recordId)` tuples for uniquely linkable gold."* Filtering predictions to uniquely linkable gold mentions would omit false `resolution === "linked"` predictions emitted on NIL/ambiguous gold (such as `l4` `DFC-999 -> null`) or on unannotated background text from L's `FP` count.
  4. **Partial-mode bipartite tie-breaking omits the algorithm and outer side (line 187):** On `G = {g_1 = [0, 10)}` and `P = {p_1 = [0, 8), p_2 = [0, 10)}`, sorting vertices by `(start, end)` puts `p_1` (`IoU = 0.8`) before `p_2` (`IoU = 1.0`). Left-outer Kuhn DFS matches `(p_1, g_1)` (`IoU = 0.8`) and cannot augment `p_2`, whereas right-outer Kuhn DFS from `g_1` (visiting edges by descending IoU) matches `(p_2, g_1)` (`IoU = 1.0`). While cardinality `TP = 1` is invariant, any matched-pair diagnostic attribution diverges unless the objective or outer side is fixed.
- **Fix:**
  1. Pin `"grapheme-safe endpoints"` (line 200) explicitly to UAX #29 extended grapheme cluster boundaries via `new Intl.Segmenter('und', { granularity: 'grapheme' })` under the run manifest's pinned Node/ICU version (and note on isolated marks like `"l'\u0301"` that index `2` is **not** a valid UAX #29 span endpoint).
  2. In `Determinism` (line 245), hash canonical `(labelId, charStart, charEnd, text)` for the cross-backend span-set digest (keeping `(wordStart, wordEnd, windowIndex)` in an optional local white-box trace digest), and define both `docDriftRate = |{d : ∃ r ∈ [2..R], S_{d,r} ≠ S_{d,1}}| / N` and `replayMismatchRate = Σ_{d=1}^N Σ_{r=2}^R 1[S_{d,r} ≠ S_{d,1}] / (N * (R - 1))`.
  3. In `Use-case outcomes` for L (line 225), define the predicted tuple set as **all emitted occurrences with `resolution === 'linked'`** across all scheduled L documents, and the gold tuple set as all gold occurrences with a unique `recordId`, so false unique links on NIL/ambiguous/background text count as `FP` in linked-tuple `P` and `F1`.
  4. In `Strict and partial spans` (line 187), specify lexicographic maximum-cardinality, maximum-total-IoU bipartite matching `(max |M|, max Σ IoU, lexicographically smallest sorted (goldOrdinal, predOrdinal) pair list)` so matched pairs as well as `TP` are algorithm-independent.

---

### M1 · MAJOR — Lot 4 / Lot 6 `<= 150`-line total-diff cap conflicts with atomic 16-placement `511/512/513` probes and blind custody; Lots 1–13 omit paths, `vitest` gates, and CLI ownership

- **Location:** `/home/antoinefa/src/graphify/.graphify/scratch/design/ner-qualification/SPEC_NER_QUALIFICATION_DATASETS_AND_METRICS.md:114, 166, 170-175, 355-360, 368-387`
- **Evidence:**
  1. **150-LOC cap vs readable multi-window fixtures (lines 114, 166, 369–370, 377, 379):** Line 369 counts *"all added and removed source, fixture, test and documentation lines across the whole lot"* (`<= 150` lines) while line 370 requires *"normal readable records"* and line 166 forbids splitting a family across commits/splits. One window-probe family (`2 languages × 2 NFC/NFD forms × 4 placements` at `511/512/513` subtokens, line 114) spans ~5,000+ words (`400–560` readable lines before gold/tests), exceeding Lot 6's `135`-line budget (`L379`) by `> 3×`. Likewise, committing `2,000` E/M/L documents + dual annotations + adjudication + rights receipts in `140`-line Lot 4 slices (`L377`) would require `150–300+` editorial commits.
  2. **Sealed blind custody vs repo commits (lines 170–175 vs 377):** Committing all E/M/L tranches directly into the repository under Lot 4 would expose the `1,000` sealed blind documents and gold to repo readers/agents, violating lines 170–171 & 175 (*"Keep public and sealed files in their respective custody"*).
  3. **Missing file paths, runner commands, and CLI lot (`tools/` vs `scripts/`, lines 355–360, 372–386):** `engram` `origin/main` (`2ed59880...`) has `scripts/`, `src/`, and `tests/` (verified via `git ls-tree`: **no `tools/` directory exists**), runs scoped tests with `vitest run <path>` plus `node scripts/check-no-python.mjs` (`package.json:33-57`), and `R4:186` adds `scripts/ner.mk` (`test-ner-engram`). Yet line 355 invokes `node tools/ner-qualification.mjs` (`verify`/`run`/`freeze`/`replay`), no lot in 1–13 declares ownership of building that CLI, and none of Lots 1–13 name target `src/`/`tests/`/`scripts/` paths or executable test commands.
- **Fix:**
  1. Align CLI path to `scripts/ner-qualification.mjs` (matching `engram`'s `scripts/` convention and `R4:186`'s `scripts/ner.mk`) and name the exact lot(s) that build `verify`, `run`, `freeze`, and `replay` (e.g., `verify` in Lot 3, `run`/`freeze` in Lot 12, `replay` in Lot 13).
  2. Add concrete target file paths (`src/ner-qualification/...`, `tests/ner-qualification/...`) and the red-to-green gate (`npx vitest run <test-file> && node scripts/check-no-python.mjs`) to Lots 1–13.
  3. Synthesize `511/512/513`-subtoken probe padding deterministically in code from compact seed templates + allowlisted syllables (keeping Lot 6 <= 135 LOC), keep only Seed + small open dev tranches in git, and store full calibration/sealed-blind corpus bundles in content-addressed external custody referenced in git solely by `CorpusRef` + `datasetDigest` (matching `APP_CONTEXT_CORPUS_REF` in `src/ontology-guardian/app-context-registry.ts:37-48`).

---

### M2 · MAJOR — Local ONNX section assumes `glibc` `onnxruntime-node` despite monolith Alpine `musl` (`BRIEF:8`), omits `R3:411,426` ORT guards, and misses concrete `r4` breaking moves

- **Location:** `/home/antoinefa/src/graphify/.graphify/scratch/design/ner-qualification/SPEC_NER_QUALIFICATION_DATASETS_AND_METRICS.md:63, 200, 245, 256-258, 298-315, 332, 378, 388-401`
- **Evidence:**
  1. **Monolith Alpine `musl` consequence (`BRIEF:8` vs `SPEC:312, 396`):** `BRIEF:8` states *"the same contract runs inside the monolith or is delegated to a separate service."* In `sentropic` (`R3:7, 390`), `api/Dockerfile` runs on `node:24-alpine3.23` (`musl`), where `glibc`-linked `onnxruntime-node@1.24.3` cannot load. Consequently, `r4` (`SPEC_EVOL_LLM_MESH_NER_AND_DECISION_CHOICE.md:106, 153, 204`) switched `local-onnx` to **`onnxruntime-web/wasm` under Node (1 WASM thread in a worker pool)** and added API event-loop lag and Alpine RSS qualification checks, while promoting first-party **`knowledgator/gliner-x-small` FP32** ahead of community `dilys-ai/gliner-x-base-int8` (`R4:131-133`) and dropping `V1Compat` (`R4:121`). Even if `onnxruntime-node@1.24.3` were kept on `glibc`, `SPEC:312-314` omits `R3:411`'s ORT `1.31.1` opset fallback for `dilys-ai/gliner-x-base-int8` and `R3:426`'s `enableCpuMemArena: false` / `enableMemPattern: false` RSS bounds.
  2. **Concrete `r4` contract shifts missing from `Decisions to reconcile with r4` (lines 388–401):** Comparing against live `r4` (`SPEC_EVOL_LLM_MESH_NER_AND_DECISION_CHOICE.md:72, 84-99, 108, 142-144, 197-198`):
     - `NerRequest.text` drops from `512 KiB` (`R3:261`) to **`32 KiB` UTF-8** (`256 KiB` JSON, `128` windows, `2,048` spans, `R4:89`) — requiring chunking or size budgeting for repository files/dreaming inputs `> 32 KiB` — and **rejects lone UTF-16 surrogates** at request validation (`R4:89`), contradicting Lot 5's lone-surrogate offset fixture (`SPEC:378`);
     - `NerPortV1.extract` replaces `createNerService` consumer calls, `NerSpan` renames `{ labelId, charStart, charEnd, text, confidence: number | null }` and drops `wordStart`/`wordEnd`/`windowIndex` (`R4:90-91`), and `NerResult` drops `kind: 'experimental-spans'` in favor of `receipt.experimental: true` (`R4:91-92` vs `SPEC:256`);
     - Pre-admission HTTP refusals and connection failures carry **`receipt: null`** (`R4:72, 91`), whereas `SPEC:258, 332` requires a `NerReceipt` on every error and dispatch refusal;
     - V1 mesh fallback policy is **`none`** (`R4:98`), primary SaaS target is **Fastino `fastino/gliner2.5-multi-v1`** (`$0.03/M` input tokens, `store: false`, `truncate_overflow_text: false`, `R4:108, 142`), and `r3`'s 6 GOs (`GO-3..GO-6` belonged to `immo` Decision `choice`) collapse to **2 NER GOs** (`GO-1` local corpus terms, `GO-2` external SaaS egress/spend, `R4:197-198` vs `SPEC:63`).
- **Fix:**
  1. In `Local execution` (lines 312–315), include `R3:426`'s `enableCpuMemArena: false, enableMemPattern: false` and `R3:411`'s ORT `1.31.1` opset compatibility note against `r3`, while explicitly naming in `Decisions to reconcile with r4` (lines 395–400) the Alpine `musl` monolith move to `onnxruntime-web/wasm` (1-thread worker pool + event-loop lag & RSS metrics), first-party `knowledgator/gliner-x-small` FP32 priority, and removal of `V1Compat`.
  2. Add the remaining `r4` move points to lines 395–400: `32 KiB` `NerRequest.text` cap & lone-surrogate request rejection (adjusting Lot 5 to test negative request rejection if `r4` holds), `NerPortV1` / `NerSpan` `{labelId, confidence: number | null}` without word/window indices, harness-synthesized failure records when `receipt === null` on pre-admission/network errors, V1 `fallback: 'none'` (distinguishing mesh-level no-fallback from SJ-9's ordered model list), Fastino `gliner2.5-multi-v1` SaaS specifics, and the `6 -> 2` owner GO reduction.

---

### m1 · MINOR — Cost per 1,000 documents and all-terminal-call latency quantiles can be biased downward by fast unbilled errors

- **Location:** `/home/antoinefa/src/graphify/.graphify/scratch/design/ner-qualification/SPEC_NER_QUALIFICATION_DATASETS_AND_METRICS.md:230-240`
- **Evidence:**
  - Line 233 includes timeouts at observed elapsed time in *"all-terminal-call quantiles"*, and line 237 computes `1000 × Σcost / N` over scheduled documents `N`. Unlike timeouts (`>= budgetMs`), fast terminal failures (e.g., `2 ms` HTTP `429`/`503` or validation refusals with `$0` provider charge) pull raw all-call `p50`/`p95` **downward** and dilute `Σcost / N_scheduled`, making a partially failing route appear faster and cheaper than a 100%-completing route when completion floor `< 1.0`.
- **Fix:**
  - In all-call latency quantiles, right-censor failed/timed-out calls at `max(observedMs, budgetMs)` (or `+∞`) alongside the separate successful-call `p50`/`p95`, and report both `1000 × Σcost / N_scheduled` and `1000 × Σcost / N_completed` (`N/A` if `N_completed === 0`).

---

### m2 · MINOR — Seed L tuple format (`id | null`) and prose nesting rule leave `ambiguous` vs `unlinked` and nested profile pairs implicit

- **Location:** `/home/antoinefa/src/graphify/.graphify/scratch/design/ner-qualification/SPEC_NER_QUALIFICATION_DATASETS_AND_METRICS.md:126, 156-160`
- **Evidence:**
  - Line 126 encodes Seed L mentions as `[label, start, end, idOrNull]` (`null` in `l4` for missing `DFC-999`), whereas full L gold (lines 159–160) must separate `unlinked` (`candidateIds: []`) from `ambiguous` (`candidateIds: [id1, id2, ...]`, `tests/entity-linking.test.ts:142-145`).
  - Line 156–157 states *"Use independent nested labels only if both referents are in scope. Treat the filename inside a whole file path as part of that single File mention"*, leaving other common overlaps (e.g., `DataEntity` or `CodeSymbol` inside an `ApiEndpoint` path `/api/users`, or `TrackWorkpackage` prefix inside `TrackItem`) open to annotator drift prior to IAA.
- **Fix:**
  - Clarify at line 126/160 that Seed's 4th element `null` means `unlinked` (NIL) only while full L gold stores explicit `{ resolution: 'linked' | 'ambiguous' | 'unlinked', recordId: string | null, candidateIds: string[] }`, and require the corpus guideline manifest to publish an explicit `(outerType, innerType)` nesting matrix per profile before dual blind annotation starts.

---

## Prompt Checklist & Dataset Matrix Verification

| Mandatory Check | Status | Notes |
|---|---|---|
| Every dataset has source, licence, languages, guideline, gold process, split, anonymisation, digest or `unverified` | **Partial (see B2, m2)** | All 5 cards (`Seed`, `E`, `M`, `L`, `Unicode/window probes`) specify FR+EN, source, MIT/rights ledger, guideline, 2-annotator + 3rd-modeler adjudication, split, PII/client-free anonymisation + D7 screen, and JCS SHA-256 digest (with unbuilt corpora/adjudication/licensing explicitly marked `unverified`). Blocked only on `B2` (sealed `W` twin counts vs `400/400` and `200/200` card totals). |
| Metrics are exactly computable (spans, offsets NFC/NFD, windowing) | **Changes needed (B2, B3, m1)** | Strict span matching and seed UTF-16 arithmetic are exact; `primary window cut`, `513` entity placement, `W` pair set, `clipped`, `grapheme-safe endpoints`, `determinism` tuple/denominator, `L` FP set, and partial tie-breaking require exact formulas (`B2`, `B3`). |
| Every threshold rests on a measured baseline or is marked provisional (none on preference) | **Changes needed (B1)** | Zero preference-based numbers; all 9 cells are marked provisional/`unverified` and `2,500 ms` is grounded in `S2:225`/`R3:453`, but the `L95`/`U95` bootstrap derivation fails on `P_ref = 1.0` and `q_ref = 0` (`B1`). |
| Harness is Node-only and its ONNX path is real | **Pass against `r3`; needs `r4`/Alpine guard (M2)** | Pure Node (zero Python), real `@huggingface/tokenizers@0.2.0` + `onnxruntime-node@1.24.3` + `PinnedOnnxArtifactManifestV2` against `r3`, verified seed script in Node; needs `R3:411,426` ORT opset/arena notes and `r4` `onnxruntime-web/wasm` monolith Alpine coverage (`M2`). |
| Lots are test-first, `<= 150` lines, Sol 6.2 | **Changes needed (M1)** | Assigned to GPT-6.2 Sol xhigh, Lot 1 is small gold + scorer (`145`), nominal caps `<= 145`, red-first descriptions; needs concrete paths/`vitest` gates, `scripts/` CLI lot ownership, programmatic probe padding, and external blind custody so fixture lines do not blow 150 LOC (`M1`). |
| Points `r4` may move are named | **Partial (M2)** | Names 6 architectural themes (`L388-401`), but misses `onnxruntime-web/wasm` for Alpine monolith, `32 KiB` text cap & lone-surrogate rejection, `NerSpan` field removals, `receipt: null` on pre-admission/network errors, `knowledgator/gliner-x-small` FP32 first, Fastino `gliner2.5-multi-v1`, and `6 -> 2` GOs (`M2`). |
| Language & forbidden-word check | **Pass** | English throughout; `409` lines (`<= 500`); zero forbidden French terms or derivatives found. |

---

## Anchor Spot-Checks (16 Verified Anchors; >= 12 Required)

All `engram` anchors were verified via `git -C /home/antoinefa/src/graphify show 2ed59880e6b106e131bdf80b4d9a9dc3064a70f1:<path>`; `R3` anchors via `/home/antoinefa/src/sentropic/.tmp/rv/llm-mesh-ner-decision.r3.snapshot.md`; `sentropic` anchors via `d8151a38fcda0422f6910e64a695f74e653d7859`.

| # | Spec Citation | Target Anchor Verified | Verification Result |
|---:|---|---|---|
| 1 | `SPEC:17` | `engram` `package.json:2-7` | **Exact:** `"name": "@sentropic/engram"`, `"version": "0.28.0"` (working tree checkout is older `@sentropic/graphify`, justifying `SPEC:16`'s `2ed59880...` rule). |
| 2 | `SPEC:22` | `sentropic` `.tmp/rv/llm-mesh-ner-decision.r3.snapshot.md` | **Exact:** SHA-256 `4ea1f086957acc09caa92565b95cf10a7f87577f82ce31f5a4ae2355365f6148` matches byte-for-byte; live `spec/SPEC_EVOL_LLM_MESH_NER_AND_DECISION_CHOICE.md` is indeed `r4`. |
| 3 | `SPEC:127, 338-346` | Seed JSONL block (`SPEC:130-143`) | **Exact:** Executed in Node; SHA-256 equals `7f296825ac51c26f809242ebdb326bb74cc038affc98088df6d0760c5a648c85`; 12 rows, 16 mentions, 2 empty docs; `e2` `[11,17)` = `"Écluse"`, `e3` `[11,18)` = `"E\u0301cluse"`, `m3` second `"TASK-12"` = `[27,34)`. |
| 4 | `SPEC:33, 56-58` | `engram` `src/cli.ts:533-558, 3844-3862, 3874` | **Exact:** `mergeCliAstAndSemantic` returns `{ nodes, edges, hyperedges, input_tokens, output_tokens }`, silently dropping `Extraction.mentions` and `occurrences`. |
| 5 | `SPEC:37, 265` | `engram` `src/direct-llm-extract.ts:83-95, 119-125, 147-153, 185-223` | **Exact line citation, exposes `B1`:** `mergeExtractions` preserves `mentions`/`occurrences` across chunks (`L122-123`), but `buildExtractionPrompt` (`L147-153`) never requests `mentions` or character offsets. |
| 6 | `SPEC:51, 57-59` | `engram` `src/entity-linking.ts:65-74, 275-306, 538-561, 647-706` & `src/types.ts:676-688` | **Exact:** `LlmSpanProposal` has no offsets; `relocateProposal` (`L291`) calls `region.indexOf(span)` (misciting repeated strings); `resolveEntityCandidate` (`L538-561`) revalidates `registry_record_id` against `registryIndex.ids.has(...)`; `TypedEntityOccurrenceV1.detector` (`L684`) is `"lexicon" \| "pattern" \| "llm"`. |
| 7 | `SPEC:26, 36, 46, 54` | `engram` `profiles/app-context/v1/profile.yaml:5-139` | **Exact:** All 7 E types (`Spec`, `Requirement`, `DataEntity`, `DataField`, `ApiEndpoint`, `CodeSymbol`, `File`), 7 M types (`TrackWorkpackage`, `TrackItem`, `TrackDecision`, `File`, `CodeSymbol`, `Branch`, `Commit`), and UI `Component` (`L87-95`) match declared line ranges. |
| 8 | `SPEC:26, 54, 87, 105` | `engram` `tests/fixtures/profile-demo/{graphify/ontology-profile.yaml:5-49, references/components.csv:1-3, references/tooling.csv:1-3, raw/manuals/manual.md:1-9}` | **Exact:** `Component` (`CMP-001`/`DFC-001`, `CMP-002`/`DPS-002`) and `Tool` (`TOOL-001`/`DTF-001`, `TOOL-002`/`Demo Inspection Light`/`DIL-002`) match Seed `l1..l3` verbatim. |
| 9 | `SPEC:63-66` | `engram` `plan/10-BRANCH_MEMORY_SESSION_JOURNAL.md:141-145, 173, 200-201, 1335-1363` | **Exact:** `X-NER`, rows `71b` (`SJ-9-L1`), `71c` (`SJ-9-L2`), `72` (`SJ-9`), and `R-S3` match exact roles, dependencies, and split contingency (`L173`). |
| 10 | `SPEC:42, 69-71, 253` | `engram` `spec/SPEC_ENGRAM_SESSION_JOURNAL_AND_CONTEXT_QUERY.md:139-164, 449-498, 591-604, 675, 868-870` | **Exact:** Five `AnnotationRoutePolicyV1.mode` values (`llm, heuristic, finetuned, rl, off`, `L462`), D6 reader disclosure table (`L486-491`), `ModelContentAuthorizationPolicyV1` (`L868-870`), and Gate A owner-set thresholds (`L604`) all match. |
| 11 | `SPEC:46, 70-71, 153` | `engram` `spec/SPEC_ENGRAM_METAMODEL_AND_LINEAGE_REGISTRY.md:29-34, 645` & `SPEC_ENGRAM_SESSION_FRONT_AND_EXTRACTION.md:380-400, 877-894` | **Exact:** T-M-C rule (`S0:29-34`), `MM_PRIVACY_DENYLIST_VIOLATION` (`S0:645`), `ExtractedCandidateItem` (`S1:380-400`), and `D6=refs` / `D7` `ConfidentialityDenyListV1` / `D8=bounded` `PiiArmorStamp` (`S1:878-894`) match. |
| 12 | `SPEC:233, 253` | `engram` `spec/SPEC_ENGRAM_CONTEXTUAL_GRAPH_AND_PROMPT_LOOP.md:222-226` | **Exact:** `EngramAnnotationServicePortV1` unifies `'direct'` (`<= 2_500 ms` async sweep) and `'dreaming'` batch passes. |
| 13 | `SPEC:70-71, 176` | `engram` `src/ontology-guardian/{app-context-registry.ts:32-48,315-326, catalog.ts:325-340,404-411, canonical.ts:59-71, types.ts:94-103}` | **Exact:** `digestOfPreimage` computes SHA-256 over RFC 8785 JCS UTF-8 bytes (`canonical.ts:59-71`); public vs `private:${string}` lineage (`catalog.ts:330-340`) and `private-reference` (`L411`) match. |
| 14 | `SPEC:65` | `sentropic` `packages/llm-mesh/package.json:2-3` | **Exact:** `"name": "@sentropic/llm-mesh"`, `"version": "0.38.4"` at `d8151a38fcda0422f6910e64a695f74e653d7859`. |
| 15 | `SPEC:303-305` | `R3:105, 120-125, 647` (`dilys-ai/gliner-x-base-int8` pins) | **Exact:** Revision `ddaf1b4f42d2a981546daa0ed6eb34fffefff34a`, `onnx/model_quantized.onnx` `369,862,229` B (`ae4c15be...`), `tokenizer.json` `16,335,050` B (`619d3790...`), and `knowledgator/gliner-multilingual-synthetic` caveat match `R3:105`. |
| 16 | `SPEC:122, 214-217` | `engram` `LICENSE:1-13` & `R3:260-268, 365-384` | **Exact:** MIT licence notice condition (`LICENSE:12-13`), `maxModelSubtokens <= 512`, `promptAndSpecialSubtokens + 16 > maxModelSubtokens` refusal, `windowOverlapSubtokens = 64`, `maxWindowWords = 300`, and `add_special_tokens: false` all match. |
