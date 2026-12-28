VERDICT: CHANGES-REQUIRED

# Spec Review — Engram Citation Validator (r1 · Reviewer: Carbon · Author: Neon)

- **Target:** `design/citation-validator/SPEC_ENGRAM_CITATION_VALIDATOR.md` in the former scratch directory (v0.1.0, 663 lines)
- **Brief:** `design/citation-validator/BRIEF-spec.md` in the former scratch directory
- **Verified read-only against:**
  - `E/` — `@sentropic/engram@0.28.0` (`4745f71fc`)
  - `R/` — `radar-immobilier` (`v1.2.32`, `origin/main` @ `6f73efaca`)
  - `DS/` — `sent-tech-design-system` (`@sentropic/design-system-elements@0.6.0`, `origin/main` @ `69769139f`)
  - `T/` — `tkm/bench` (`main` @ `8850ed5`)

## Executive Summary

The draft gets the high-level architecture right: the 3-way ownership split (`@sentropic/engram` engine/CLI/ontology vs. `@sentropic/design-system-elements` UI/CSS/shell vs. untouched `radar-immobilier`), the domain-agnostic task contract, the three-layer zero-egress posture, the pure-JS SHA-256 note for `file://` contexts, the workstation `flock` gate, and the 3 owner questions are well structured, and almost every baseline `file:line` claim checks out against the four pinned repositories.

However, **four blockers (`B1`–`B4`) and four major issues (`M1`–`M4`)** will either corrupt benchmark metrics or fail compilation/test gates during lot execution:
1. **`B1` (Scorer corruption & manifest gate failure):** Setting `office.retained = false` on a human-rejected office causes `T/tools/lotb/golden/score.mjs` to absorb hallucinated candidate matches into `excluded_unresolved` (`0 FP`) and exclude the packet from D4; human `correct`/`assert` omits Canada Post canonical `key` recomputation (`score.mjs` matches on `key` before `value`); `score.mjs` refuses any modified golden file without a matching `--layer2-manifest`; and `E/src/bench-dossier/ingest-golden.ts` rejects `lotb-golden-layer2-v1` outright (`$.summary.runs`).
2. **`B2` (Lot E1 breaks existing v0.2.3 tests & G0 corpus pins):** Bumping `src/annotation-trust/profile.ts` to `0.2.4` and adding `oa:describing` immediately fails `tests/annotation-trust-lot1.test.ts`, `lot6.test.ts`, and `lot7.test.ts` (`worked-correction.jsonld` SHA-256 pin in `corpus.ts`), none of which are in `Allowed Files`.
3. **`B3` (Ontology state-machine, eligibility & parser failures):** Superseding a prior `reject`/`correct` (`§3.2` Row 8), overriding an `unresolved` (`value: null`) Layer-2 slot to `null` (`§3.2` Row 6), omitting `fieldSchema` pin checks in `reduceEntries` `eligible()`, leaving `AI` pipeline provenance (`promptDigest`, `runRef`, `model`) undefined for `results.ndjson`/`layer2.mjs`, and emitting `oa:TextualBody` without `rdf:value` break `parseEntry`, `reduceEntries`, `exportStreamJsonLd`, or W3C Web Annotation validity.
4. **`B4` (DS lot & shell integration mismatches):** `DS1` omits generated committed catalog/schema files and `contracts/types.ts`; `packages/elements/package.json` does not export `./shells/CitationValidator.html`; `<st-citation-validator>`'s A2UI JSON island loader (`input.ts`) cannot read `gzip+base64` `ValidationTaskEnvelope` payloads without either Engram writing runtime JS (violating `§1.2`) or DS owning decompression; static `browser-entry.ts` imports threaten the 150 KiB gzip core budget; and `DS6`'s Playwright `.spec.ts` gate is neither installed nor matched by `vitest.config.ts`.

---

## Findings

### B1 · `BLOCKER` — `scorer-golden` export corrupts `score.mjs` P/R/F1 & D4 scoring and fails `score.mjs` (`--layer2-manifest`) and `ingest-golden.ts` gates

- **Target:** `SPEC_ENGRAM_CITATION_VALIDATOR.md:64, 443–454, 614, 655–663`
- **Evidence:**
  1. **Whole-office rejection suppresses FPs instead of penalizing them:** At `:450`, when an entire office is rejected (`wrong-subject` / `out-of-scope` / `duplicate`), the spec sets `office.retained = false` and `office.presence_label = "human_rejected"`. In `T/tools/lotb/golden/score.mjs:523–524, 575–585, 602–607`, `retained: false` encodes *presence-unresolved* offices: any candidate office pairing with a `retained: false` golden office is absorbed into `tallies[f].excluded_unresolved` (`0 FP`) rather than scored as an unmatched candidate `FP` (`score.mjs:639–651`). Furthermore, in `T/tools/lotb/golden/layer2.mjs:1449–1455`, any `!o.retained` entry sets `primary = { status: "unresolved", reason: "incomplete_inventory", office_key: null }`, causing `scoreD4` (`score.mjs:784–788`) to exclude the packet from D4 accuracy. By contrast, `layer2.mjs:1388–1390` **omits** (`continue`) genuinely absent offices (`PRESENCE_ABSENT`) from `golden.offices`.
  2. **Missing Canada Post canonical `key` recomputation on human `correct` / `assert`:** At `:447–448`, `trusted` slots replace `fields[sub].value` and `label` (while `:451` sets `key: null` only on rejected sub-fields), never recomputing `fields[sub].key` or `office.office_key`. In `score.mjs`, 1-to-1 office assignment uses **only** `fields[sub].key` (`identityCanonOf`, `score.mjs:660–669`), `full_address` completeness checks **only** `fields.{street,city,province,postal_code,country}.key` (`fullGoldenComplete`, `score.mjs:671–679`), and `matchField` (`score.mjs:498–500`) returns `"tp"` whenever `gKey !== null && gKey === cKey` **before** consulting `value` (`gRaw`). Leaving stale AI `key`s after a human correction awards `TP` to candidates outputting the old wrong value and `FP+FN` to valid surface variants (e.g. `"QC"` vs `"Québec"` where `genericKey` differs), while human-added missing offices (`assert`) carry `key: null` and fail both office pairing and `fullGoldenComplete`. Note that `canonicalOfficeRecord`, `borough-table.v1.json`, and `canonical-tables.v1.json` live in `T/tools/lotb/golden/` (`layer2.mjs:67–70`), not in `@sentropic/engram`.
  3. **Mandatory `--layer2-manifest` refusal in `score.mjs` and schema mismatch in `ingest-golden.ts`:** Spec `:453` and Q3 Option A (`:659`) state that a trailing `{ type: "summary", schema_version: "lotb-golden-layer2-v1", ... }` line binds provenance for `score.mjs` and `E/src/bench-dossier/ingest-golden.ts` with zero changes to `score.mjs`. Verified against code:
     - `T/tools/lotb/golden/layer2.mjs:2007–2008` emits **no** summary line in golden NDJSON (and sorts by `sha256Hex(a.id)`, not raw `id`). `score.mjs:212–220` (`readGolden`) discards `summary`, and `score.mjs:1326–1353, 1374–1378, 1685–1687` (`verifyLayer2Manifest`) **requires** `--layer2-manifest` and throws if `layer2Manifest.golden_sha256 !== sha256Hex(goldenText)` or if `layer2_sha256` / `borough_table_sha256` / `canonical_tables_sha256` do not match `T/tools/lotb/golden/layer2.mjs`.
     - `E/src/bench-dossier/ingest-golden.ts:81–118` (`readConvergeGolden`) and `E/src/bench-dossier/metrics-records-score.ts:45–74` (`parseGoldenRecordUnit`) do **not** accept `lotb-golden-layer2-v1`; they parse `engram scrap converge` NDJSON (`{ id, fields: { office: { verdict, aligned, unmatched } } }`) and throw `BAD_SHAPE` at `$.summary.runs` (`ingest-golden.ts:94–95`) on the summary object in `:453`.
- **Fix:**
  1. Remove whole-office human-rejected records (`wrong-subject`, `out-of-scope`, `duplicate`) from `golden.offices` (recording the removal in `verdicts.json` / a companion adjudication manifest) so candidate hallucinations score as `FP` and zero-office packets recompute `primary.status = "empty"`.
  2. Recompute `fields[sub].key` and `office_key` via the exact Canada Post canonicalizer + borough table on every human `correct` and `assert`. Either keep `engram validate export` domain-agnostic (emitting canonical `verdicts.json` + generic slot overrides) and add a small `tkm/bench` Layer-2 adjudication step importing `layer2.mjs` (`canonicalOfficeRecord`, `resolvePrimary`) to write **both** `golden.human-adjudicated.ndjson` and `layer2.human-adjudicated.manifest.json`, or vendor the pure canonicalizer tables into the `startup-address` profile and emit the companion `--layer2-manifest` JSON alongside the NDJSON. Update Q3 Option A (`:659`) and remove the inaccurate `ingest-golden.ts` `lotb-golden-layer2-v1` claim at `:64, 453`.

---

### B2 · `BLOCKER` — Lot E1 (`v0.2.4` ontology bump) breaks existing Lot 1, Lot 6, and Lot 7 tests & G0 corpus pins outside `Allowed Files`

- **Target:** `SPEC_ENGRAM_CITATION_VALIDATOR.md:160–162, 345–369, 606–607`
- **Evidence:** Spec `:368` asserts *"every existing v0.2.3 test, fixture, and G0 corpus pin remains green without modification"*, and Lot E1 (`:606`) restricts `Allowed Files` to `src/annotation-trust/{profile,types,parse}.ts` and `tests/annotation-trust-field.test.ts` under gate `npm run test:annotation-trust-types && vitest run tests/annotation-trust*.test.ts`. Four existing checks in `E/` directly fail:
  1. `E/tests/annotation-trust-lot1.test.ts:13–33, 63–65` reads `E/spec/SPEC_ONTOLOGY_ANNOTATION_TRUST_AND_FEEDBACK.md:50–70` from disk and asserts `standardTerms` equals the spec's `§1` table term-for-term. Adding `"oa:describing"` to `profile.ts:12` without updating `SPEC_ONTOLOGY_ANNOTATION_TRUST_AND_FEEDBACK.md:53` fails `lot1.test.ts:65`.
  2. `E/tests/annotation-trust-lot1.test.ts:78` asserts `expect(PROFILE_VERSION).toBe("0.2.3")`, and `:101–103` asserts `verifyPins({ ...TEMPLATE_REF, templateVersion: "0.2.4" }, UNVERIFIED_RULE_SHEET_PIN)` **throws** `/template pin/`. Setting `PROFILE_VERSION = "0.2.4"` makes `:78` fail and turns `:101` into a no-op that does not throw.
  3. `E/tests/annotation-trust-lot6.test.ts:9–13, 274–281` builds `worked` entries with `TEMPLATE_REF` and `PROFILE_PIN` (whose `version` and `contentDigest` hash `PROFILE_VERSION` and `template`, `E/src/annotation-trust/profile.ts:58–65`) and asserts `formatJsonLd(wDoc)` equals `E/tests/fixtures/annotation-trust/worked-correction.jsonld` (`:281`). Bumping `PROFILE_VERSION` changes `vocabulary` and `contentDigest` in `wDoc`, failing `lot6.test.ts:281`; updating `worked-correction.jsonld` then fails the raw-byte SHA-256 check in `E/src/annotation-trust/corpus.ts:11–12` and `E/tests/annotation-trust-lot7.test.ts:56, 67, 73` (`ANNOTATION_TRUST_CORPUS_REF === "engram:annotation-trust-feedback-corpus/0.2.3"`).
  4. `E/tsconfig.annotation-trust-types.json:8–16` explicitly enumerates `tests/annotation-trust-lot2a.test.ts`..`lot6.test.ts`, so `npm run test:annotation-trust-types` (`E/package.json:113`) never type-checks `tests/annotation-trust-field.test.ts` or `tests/annotation-trust-field-reduce.test.ts`.
- **Fix:** Add `spec/SPEC_ONTOLOGY_ANNOTATION_TRUST_AND_FEEDBACK.md`, `tsconfig.annotation-trust-types.json`, `tests/annotation-trust-lot1.test.ts`, `tests/fixtures/annotation-trust/worked-correction.jsonld`, `src/annotation-trust/corpus.ts`, and `tests/annotation-trust-lot7.test.ts` to the `Allowed Files` of the ontology lots (splitting E1/E2 into E1a/E1b/E2 so each stays ≤ 150 lines), update `lot1.test.ts:101` to mutate `templateVersion` to `"0.2.5"`, and reword `:368` to promise backward compatibility for **v0.2.3 runtime `Entry` records** (`parseEntry` / `reduceEntries` / `exportStreamJsonLd`) while advancing the profile, golden JSON-LD fixture, and G0 corpus manifest pins to `0.2.4`.

---

### B3 · `BLOCKER` — Ontology state-machine, pin-eligibility, `AI` provenance, and JSON-LD body bugs in `§2.1` & `§3.1–3.2`

- **Target:** `SPEC_ENGRAM_CITATION_VALIDATOR.md:248–274, 354–389, 607, 612–613, 626`
- **Evidence:**
  1. **Superseding own verdict (`§3.2` Row 8, `:388`) violates terminal state guards:** Row 8 specifies `"New assert / correct / reject with replacesHuman: prevDecisionRev"`. In `E/src/annotation-trust/profile.ts:17, 22–24` and `reduce.ts:51–58, 114–116`, `"corrected"` and `"rejected"` are **terminal** on the judged revision:
     - After a human `reject` of `aiRev` (veto at `rev 2`, `head.selected === null`, `rev 1` is `"rejected"`), `confirm(judged: 1)`, `correct(judged: 1, ...)`, and `correct(judged: 2, ...)` **all throw** in `reduce.ts:57–58` (`rev 1` is terminal; `rev 2` is not in `values`). Replacing a veto **must** emit `assert(value, replacesHuman: 2)`.
     - After a human `correct` at `rev 2` (`rev 1` is terminal `"corrected"`, `head.selected === 2`), a later `correct` or `reject` **must** set `judged: 2` (with `2` in `exposure.shown` per `parse.ts:66`) and `replacesHuman: 2` — targeting `judged: 1` throws `unlisted transition` in `reduce.ts:58` and `revision 1 invalidated twice` in `export.ts:21`.
     - Confirming an already-`confirmed` revision throws (`"confirmed"` is not in `confirm.from`, `profile.ts:22`).
  2. **Overriding `unresolved` / `disputed_correlated` slots to `null` (`§3.2` Row 6, `:386`) throws in `reduce.ts`:** In `T/tools/lotb/golden/layer2.mjs:1200–1208`, `disputed_correlated` and `unresolved` sub-fields emit `value: null, key: null`. If `proposed.aiEntry` (`:249`) asserts `value: null` and the reviewer selects *"Missing value — assert genuinely absent"* (`correct(judged: aiRev, value: null)` per `:386`), `reduce.ts:100–101` throws `"correct needs a different value"` because `valuesEqual(null, null)` is `true`.
  3. **Missing `fieldSchema` pin check in `reduceEntries` `eligible()` (`§3.1`, `:365–367`):** `E/src/annotation-trust/reduce.ts:37, 127–128` checks `at.vocabulary` only when `v.value.kind === "class"`. Without extending `at` (e.g. `fieldSchema?: Pin | null`, `field?: string`) and `eligible(v)` for `v.value.kind === "field"`, a `field` value carrying a mismatched `schema` pin or wrong `field` name still evaluates to `trust: "trusted"` / `"provisional"`, violating `E/spec/SPEC_ONTOLOGY_ANNOTATION_TRUST_AND_FEEDBACK.md:46, 126` (*"An unknown pin or digest withholds the value"*).
  4. **Underspecified `AI` provenance and invalid `OntologyCitation` on `sha256: null` (`§2.1`, `:249, 263, 273`):** `E/src/annotation-trust/parse.ts:44–46` requires every `pipeline` `AI` actor to provide `model`, `modelVersion` (`string | null`), `promptDigest` (64-hex digest), and `runRef`. Neither `E/src/scrap/extract.ts:306–311, 406` (no `promptDigest`, no `runRef`, and no per-row `model` on non-`mesh:` runs) nor `T/tools/lotb/golden/layer2.mjs:1460–1476` (3 cross-family runs per packet, no `promptDigest`) supplies these fields directly. Moreover, `parse.ts:87` requires `isTrimmedStr(c.source_file)` on every `OntologyCitation` in `Entry.evidence.citations`, whereas `ResolvedCitation` (`:263, 273`) permits `sha256: null` (`unverified_quote` / `missing-snapshot`).
  5. **Invalid W3C `oa:TextualBody` when `value === null` (`§3.1`, `:361`):** Omitting `"rdf:value"` while keeping `"@type": "oa:TextualBody"` violates W3C Web Annotation Data Model §3.2.4, which requires `rdf:value` on `TextualBody`.
- **Fix:**
  - Specify the exact supersede transition table in `§3.2` Row 8 (`veto` → `assert(replacesHuman)`; `correct` → `correct|reject(judged: head.selected.revision, replacesHuman: head.decision)` with `head.selected.revision` in `exposure.shown`; `confirm` → `correct|reject(judged: aiRev, replacesHuman: head.decision)`).
  - When `proposed.aiEntry` holds `value: null`, map "confirm absent" to `confirm(judged: aiRev)` (or mark unresolved AI proposals `ambiguous: true` so `ai.validation === "uncertain"`), reserving `correct(..., value: null)` strictly for non-null AI proposals.
  - Define exact `AI` actor construction for `--results` (e.g. CLI `--model-label` fallback + deterministic `promptDigest` from `buildPrompt(mission)` and `runRef` from results file SHA-256) and `--golden` (either appending one `AI` `assert` per answering run `1..K` so `reduceEntries` produces true per-model `EvaluationPair`s, or documenting the exact converged pipeline actor convention). Exclude `sha256: null` citations from `Entry.evidence.citations` (make `ResolvedCitation.ontologyCitation` nullable).
  - Extend `reduceEntries` `at` and `eligible()` (`reduce.ts:37, 127–128`) to verify `fieldSchema` pin (and `field` name), and export `value: null` bodies in `export.ts` as `{ absent: true, schema: v.schema, field: v.field }` (omitting `"@type": "oa:TextualBody"`, matching verdict bodies at `export.ts:51`).

---

### B4 · `BLOCKER` — DS lots (`DS1`, `DS5a`, `DS6`) and `E8` shell handoff fail `@sentropic/design-system-elements` build, export, budget, and test contracts

- **Target:** `SPEC_ENGRAM_CITATION_VALIDATOR.md:133, 148–179, 510–518, 615, 623, 627, 629`
- **Evidence:**
  1. **`DS1` (`:623`) fails `catalog:check` under its `Allowed Files`:** `DS/packages/elements/package.json:70–71` runs `node dist/generator/main.js --check` (requiring `npm run build:node` first), which verifies freshness of committed `packages/elements/catalog.json`, `packages/elements/envelope.json`, and `packages/elements/schemas/CitationValidator.v1.json` (`DS/packages/elements/src/generator/main.ts:43–58`, `emit.ts:419–477`) — none of which are in `DS1`'s `Allowed Files`. In addition, `DS/packages/elements/src/contracts/types.ts:17` defines a separate `IntentName` union (`"select" | "open" | "choose-option" | "comment"`) not listed in `DS1`'s `Allowed Files`, preventing `citation-validator.ts` from declaring the new intents.
  2. **Unexported shell asset (`:133, 615, 629`):** `DS/packages/elements/package.json:28–61` exports `"./shells/manifest.json": "./dist/shells/manifest.json"` (`:38`), **not** `./shells/*` or `./shells/CitationValidator.html`. Importing/resolving `@sentropic/design-system-elements/shells/CitationValidator.html` in `E8` throws `ERR_PACKAGE_PATH_NOT_EXPORTED`.
  3. **Incompatible envelope & compression handoff (`:133, 148, 510–518`):** `DS/packages/elements/scripts/build-shells.mjs:47` emits `<st-citation-validator><!-- st-envelope --></st-citation-validator>`, and `DS/packages/elements/src/element/dom/input.ts:32–38` only parses a direct child `<script type="application/json">` conforming to `DS/packages/elements/envelope.json:36–39` (`{ contract: "1.0", root: { id: "root", component: "CitationValidator", ... } }`). It cannot read `<script type="application/octet-stream" id="engram-validator-payload" data-encoding="gzip+base64">` (`:510`) or a bare `ValidationTaskEnvelope` (`:148`). Conversely, if `E8` injects custom JS to gunzip `#engram-validator-payload` and set `el.envelope`, Engram is authoring browser runtime JS and mutating the DS shell's `<script type="module">` CSP hash (`build-shells.mjs:37`), violating `:133` (*"embeds the pre-built shell asset ... verbatim"*).
  4. **150 KiB gzip core bundle budget in `DS5a` (`:627`):** `DS/scripts/elements-browser-artifacts.test.mjs:23–26, 56` enforces `CORE_BUDGET_GZIP_BYTES = 153600` (gzip-9) across all static imports of `browser-entry.ts` (`DS/packages/elements/scripts/build-browser.mjs:184–188`). Unless `citation-validator-element.svelte` loads its engine (`DOMPurify`, `@sentropic/design-system-svelte` controls, `fflate`, SHA-256 sealer) via a lazy `import()` chunk classified as `engine:citation-validator` in `build-browser.mjs` (matching `decision-dossier-element.svelte:21–24`), DS's root `npm test` will fail the core size guard.
  5. **`DS6` (`:629`) Playwright gate is a no-op:** `@playwright/test` is not installed in `sent-tech-design-system` (`DS/package.json:30–46` ships `puppeteer-core`; `apps/docs` and `packages/skills` ship `playwright-core`), and `DS/packages/elements/vitest.config.ts:36` sets `include: ["tests/**/*.test.ts"]`, so `npm --prefix packages/elements test` (`vitest run`) ignores `tests/citation-validator-e2e.spec.ts` completely.
- **Fix:**
  - Add `packages/elements/src/contracts/types.ts`, `packages/elements/catalog.json`, `packages/elements/envelope.json`, and `packages/elements/schemas/CitationValidator.v1.json` to `DS1` `Allowed Files`, and run `build:node` before `catalog:check` in `DS1`'s gate.
  - Add `"./shells/*": "./dist/shells/*"` to `packages/elements/package.json` in `DS6`.
  - Wrap `ValidationTaskEnvelope` inside the standard A2UI envelope `{ contract: "1.0", root: { id: "root", component: "CitationValidator", task } }`, and support `<script type="application/octet-stream" data-encoding="gzip+base64">` child islands directly inside DS's `input.ts` / `citation-validator-element.svelte` so `E8` injects **only** the compressed data island inside `<!-- st-envelope -->` with zero Engram JS and zero CSP script-hash rewriting.
  - Load the validator engine lazily (`chunk: "citation-validator"` in `citation-validator-element.svelte` + `build-browser.mjs` group rule) so `browser-entry.ts` stays within `CORE_BUDGET_GZIP_BYTES` while `build-shells.mjs:97` (`codeSplitting: false`) still emits a single-file shell (and confirm `DOMPurify` + Svelte + DS UI stays `<= 150 KiB` gzip-6 in `build-shells.mjs:7`, or explicitly budget a shell exception if measured above 150 KiB).
  - Implement `DS6`'s real-browser `file://` E2E test using `puppeteer-core` / `playwright-core` in a `.test.ts` (or `node --test` guard) that actually runs in `DS6`'s gate.

---

### M1 · `MAJOR` — `startup-address` profile misses `terminal-audit.jsonl` on `--capture`, loading 116 instead of 120 blind `eval` packets

- **Target:** `SPEC_ENGRAM_CITATION_VALIDATOR.md:61, 299–313, 465–479, 612–613`
- **Evidence:** In `T/tools/lotb/golden/draw.mjs:1090, 1184–1200, 1258`, `pass1/<alias>/state.jsonl` contains **only** the 233 HTML packets (`116` in `eval`), with every HTML packet's `status` normalized to `"ok"` (`draw.mjs:1258`), while the 8 `S3_TERM_*` terminal-audit packets (`4` in `eval`, making `116 + 4 = 120`) are written to a separate sibling file `pass1/terminal-audit.jsonl` (`{ group_id, id, status, pages: [], llm_extracted: false, audit_mode: "deterministic" }`, read via `--terminal-audit` in `T/tools/lotb/golden/layer2.mjs:1972–2005, 2319`). Consequently, `--results` and `--mode blind-author` over `--capture <pass1/alias>` only iterate 116 `eval` packets, and `--golden` mode fails to find `state.jsonl` rows for the 4 terminal-audit IDs.
- **Fix:** Support `[--terminal-audit <jsonl>]` in `startup-address` (`E6b`/`E9`) — and when `--golden` is passed without `--terminal-audit`, materialize terminal-audit entities directly from golden rows with `primary.status === "terminal_audit"` (`captureStatus = primary.reason`, `layer2.mjs:1999`) — so all 120 `eval` blind packets are present across `--golden`, `--results`, and `--mode blind-author`.

---

### M2 · `MAJOR` — `--max-snapshot-bytes` quote-window truncation (`§2.2`) is circular (`E4a` → `E4b`) and hides uncited addresses in `blind-author` and AI-FN review

- **Target:** `SPEC_ENGRAM_CITATION_VALIDATOR.md:213, 282–292, 573–574, 609–610`
- **Evidence:** Step 2 (`sanitize.ts`, Lot `E4a`, `:287, 609`) truncates `sanitizedHtml` above `262144` bytes while preserving *"±4 KiB semantic windows around every resolved citation offset"*, **before** Step 3 (`resolve.ts`, Lot `E4b`, `:288–292, 610`, which depends on `E4a` at `:574`) computes citation offsets on `sanitizedHtml`. Worse, `sources` is content-addressed by `sha256` (`:174`), and in `--mode blind-author` (`:305`) or whenever AI missed an address (False Negative), no citation offset exists for that address at build time — mid-document truncation silently excises the passage the human reviewer needs to find and cite. Also note that `E/src/scrap/extract.ts:38` (`textOf`) currently strips `<script type="application/ld+json">` along with all `<script>` tags, so `FrozenSource.plainText` (`:217`) must explicitly distinguish `textOf(rawHtml)` from extracted `jsonLdBlocks[]`.
- **Fix:** Do not mid-page-truncate `sanitizedHtml` around AI quotes in `E4a`. Semantic tag-only HTML across ~265 pages compresses well under 1 MiB with `gzip -6`; keep full sanitized prose by default (using an optional high tail-cap such as `4 MiB` only when explicitly requested via `--max-snapshot-bytes`, applied *after* `resolve.ts` if ever enabled, and prohibited in `blind-author` mode).

---

### M3 · `MAJOR` — HTML sanitizer (`§2.2`) permits inline `style` attributes inside Shadow DOM, enabling UI overlay/spoofing from untrusted HTML

- **Target:** `SPEC_ENGRAM_CITATION_VALIDATOR.md:284–286, 530, 541, 609, 624`
- **Evidence:** Spec `:284` strips only *"style containing `url(`"* rather than all `style` attributes, and `DS2` (`:624`) mounts `sanitizedHtml` directly into `<st-citation-validator>`'s Shadow DOM (not a sandboxed `<iframe>`). Untrusted scraped pages with `style="position:fixed;inset:0;z-index:2147483647"` or `opacity:0` / `font-size:0` / `width:9999px` can cover or spoof the Verdict Pane inside the ShadowRoot, hide text, or cause horizontal overflow on `390×844` phones (`:526, 530`). `:284` also names `<meta http-equiv>` instead of all `<meta>` tags and omits `<video>`, `<audio>`, `<source>`, `<track>`, `<picture>`, `<math>`, `xlink:href`, `ping`, and `formaction`.
- **Fix:** Specify a strict **tag + attribute allowlist** in both `sanitize.ts` (`E4a`) and runtime DOMPurify (`DS2`): allow only the semantic tags in `:286` and `ALLOWED_ATTR = ["colspan", "rowspan", "headers", "scope", "lang", "dir", "data-inert-link"]` — stripping **all** `style`, `class`, `id`, `href`, `src`, `srcset`, `xlink:href`, `ping`, `formaction`, and `on*` attributes.

---

### M4 · `MAJOR` — Multiple lots (`E7`, `DS2`, `DS4`, `DS5a`, `DS5b`) exceed a realistic ≤ 150-line (code + RED tests) ceiling

- **Target:** `SPEC_ENGRAM_CITATION_VALIDATOR.md:566, 614, 624, 626–628`
- **Evidence:** Spec `:566` enforces **≤ 150 non-blank, non-comment lines (production code + tests combined)** per lot. In `E/src/annotation-trust/`, `export.ts` alone is 118 lines + `lot6.test.ts` 288 lines (`SPEC_ONTOLOGY_ANNOTATION_TRUST_AND_FEEDBACK.md:464` had to split `2a`/`2b` and `4a`/`4b` to stay ≤ 145 lines). Five lots here pack 250–400 lines of scope:
  - `E7` (`:614`, ≤ 145): `verdicts.json` canonical serializer + `scorer-golden` projector (field & whole-office overrides, Canada Post keys, D4 `resolvePrimary`) + multi-stream JSON-LD 1.1 export + privacy-safe `summary` + tests for all 4 formats.
  - `DS2` (`:624`, ≤ 150): `citation-source-pane.svelte` + cross-node DOM range highlighter & badges + 3-tab switcher (HTML / Text / JSON-LD) + full-text search stepper + tests.
  - `DS4` (`:626`, ≤ 150) & `DS5a` (`:627`, ≤ 150): all 8 ontology verdict flows + modals/forms + tests (`DS4`), and custom element + desktop split-pane + `< 960px` mobile tabs & sticky bar + filter/jump navigator + themes + tests (`DS5a`).
  - `DS5b` (`:628`, ≤ 140): pure-JS FIPS 180-4 SHA-256 (~80 lines alone) + RFC 8785 canonicalizer + `Entry` sealer + JSON save/load + `localStorage` cache + Node `crypto` parity tests.
- **Fix:** Split `E7` → `E7a` (`verdicts.json` + `jsonld` + `summary`) / `E7b` (`scorer-golden` + D4 recompute), `DS2` → `DS2a` (DOM range highlight + badges) / `DS2b` (3-tab source pane + text search), `DS4` → `DS4a` (Confirm / Reject / Uncertain) / `DS4b` (Correct / Missing-value / Supersede), and `DS5b` → `DS5b1` (pure-JS RFC 8785 + SHA-256 + parity tests) / `DS5b2` (Entry sealer + Save/Load + draft cache).

---

### m1 · `MINOR` — Imprecise `file:line` range on `pdf-citation-match.ts` and missing line range on `OWNER-REQUESTS.md`

- **Target:** `SPEC_ENGRAM_CITATION_VALIDATOR.md:17, 35`
- **Evidence:** At `:35`, `R/ui/src/lib/signals/pdf-citation-match.ts:61–70` is cited for `normalizeForMatch` and *"skeleton match tolerating elisions"*. At `6f73efaca`, `normalizeForMatch` spans `:61–76`, `ELLIPSIS_MARKERS` is `:84`, `buildSkeletonIndex` is `:94–110`, and `findCitationInPage` (recursive skeleton window segmentation) is `:167–220`. At `:17`, `T/docs/cadrage/OWNER-REQUESTS.md` omits `:136–141`.
- **Fix:** Cite `R/ui/src/lib/signals/pdf-citation-match.ts:61–76, 84–110, 167–220` at `:35` and `T/docs/cadrage/OWNER-REQUESTS.md:136–141` at `:17`.

---

### m2 · `MINOR` — CLI synopsis in `§4.1` omits `--scope` (`§3.2`) and `--allow-sealed` (`§2.3`, `§5`)

- **Target:** `SPEC_ENGRAM_CITATION_VALIDATOR.md:308, 373, 464–479, 547`
- **Evidence:** `:373` references user-supplied `--scope` and `:308, 498, 547` define `--allow-sealed` for `--half sealed`, but neither flag appears in the `engram validate` CLI block at `:464–479`.
- **Fix:** Add `[--scope <scope-ref>]`, `[--allow-sealed]`, and `[--terminal-audit <jsonl>]` to `§4.1` (`:464–479`).

---

### m3 · `MINOR` — Mobile quote-selection capture (`§3.2`, `§4.3`, `DS3`) loses browser `Selection` across tab switches and touch taps

- **Target:** `SPEC_ENGRAM_CITATION_VALIDATOR.md:383–385, 526–530, 625–626`
- **Evidence:** Under `< 960px` (`:526`), `Fields` and `Source` are separate tabs, yet `:383–385` and `DS3` (`:625`) rely on selecting text in the Source Pane to attach quotes when correcting or adding missing values. On iOS Safari and Android Chrome, tapping a button or switching tabs clears `window.getSelection()`, and native selection callouts collide with floating popovers. Furthermore, `:383` does not state whether quote selection is optional when a human enters a correction (`E/src/annotation-trust/profile.ts:54` sets `require_source_file: false` for human acts).
- **Fix:** Clarify in `§3.2` and `DS3`–`DS4` that quote selection on human `correct` / `assert` is optional (`require_source_file: false`), and on `< 960px` provide an explicit *"Select quote on page"* mode banner on the `Source` tab that caches the last non-empty `selectionchange` range before tap-blur and confirms via a sticky bottom action button.
