# Engram Citation Validator (Data Engine, Annotation Ontology & DS Contract)

**Version 0.3.3 · E4a parse5 HTML projection amendment · 4 December 2026**

**Specification path:** `.graphify/scratch/design/citation-validator/SPEC_ENGRAM_CITATION_VALIDATOR.md`

**Author:** Neon (spec author) · **Status:** Targeted spec fold round 4 after r3 review (`REVIEW-spec-r3-carbon.md`), 28/11 DS-agreement & Studio-switch addendum, and conductor rulings on `m1`–`m4`. Amended in v0.3.2 after Fable 5.2’s Engram lot review (`REASSURANCE-engram-lots-fable.md`, §6) and in v0.3.3 for the `parse5` shared HTML projection (`DESIGN-NOTE-e4a-parse5.md` r3).

> **Scope & Confidentiality Notice:** Read-only ground truth verified against four pinned repositories. Zero Python. Zero customer data, startup names, real entity identifiers, or real URLs appear anywhere in this specification; all data examples and test fixtures are strictly synthetic.

---

## 0. Owner Request, Binding Addenda, Baseline Pins & Review Closure

### 0.1 Owner Request & Binding Addenda

> « Je veux un validateur avec citation. On a deja integré un validateur engram dans immo. Je veux le meme sur du html (affichage avec citations). Il faut que le composant soit 100% gere par engram + design system merci. L iterateur specifique aux entites de startup pourrait etre appliqué sur le golden set dss 120 blind. Je pourrais faire la validation si l ui est bonne »
>
> — Recorded in `T/docs/cadrage/OWNER-REQUESTS.md:136–141` (R23).

1. **Binding Addendum — 240-Packet Golden Set & Sealed-Half Lock (29 November 2026, owner decision relayed by tkm):**
   The validator covers all **240 drawn groups** of the Lot B golden set (**241 member packets** total): half `eval` (**120 groups / 120 member packets**: 116 HTML + 4 terminal-audit) and half `sealed` (**120 groups / 121 member packets**: 117 HTML + 4 terminal-audit). The `sealed` half is read **once only** by the single finalist score, then opened to owner validation. The entity iterator runs over all 240 groups (241 packets) once unlocked; verdicts are exported **per half** (`eval` / `sealed`), and the `sealed` half MUST remain unreadable to the validator until the single finalist score receipt has been recorded.

2. **Binding Addendum — Viewer & Validator UI Moved to the Design System (28 November 2026 evening, owner correction relayed by i-cond + DS note):**
   > « immo a un viewer de citation engram. Celles-ci permettent de voir les détections dans le contexte. Il y avait un validateur et viewer de citation dans engram, mais on a pris la décision de déplacer ça dans le design system. »

   **Consequence:** Both the citation **viewer** and the citation **validator UI** live in `@sentropic/design-system-svelte` (`CitationValidator` family: `CitationSourceView`, `CitationEntityCard`, `CitationVerdictBar`, and top-level orchestrator `CitationValidator`), extracted from immo's `SignalPdfOverlay.svelte`, `pdf-citation-match.ts` / `pdf-text-search.ts`, and `SignalClassFeedback.svelte`, so `radar-immobilier` (`^0.37.2`), Engram Studio (migrating off `@sentropic/cited-source-viewer ^0.2.0` in Lot `E11`), and `tkm`/engram consume the same DS component family. **Engram owns the data side only:** citation provenance (`original → converted → citation`), frozen-source integrity & zero-egress data preparation, verdict records in the annotation ontology (per-value verdicts with required `fieldKey` and `valueRef`, all five per-value commands including `needs-elicitation(question)`, and entity-level verdicts as a pure DS UI shortcut emitting one event per field), the entity iterator & task contract, per-half deterministic scorer exports, the CLI that assembles an offline HTML dossier (or JSON bundle) from the DS-provided host template, and Engram Studio's cutover lot (`E11`) to DS `CitationSourceView`. **Zero engram-owned viewer/UI code and zero Design System build lots appear in this specification.** Section 2 exposes the single self-contained **Data Contract for the Design System** consumed and emitted by `CitationSourceView`, `CitationEntityCard`, `CitationVerdictBar`, and `CitationValidator` with zero `immo` or `tkm` types.

### 0.2 Verified Source Pins (Read-Only Ground Truth)

All `file:line` citations in this specification are verified directly against four pinned repositories:

| Prefix | Repository | Ref & Commit | Role in this spec |
|---|---|---|---|
| `E/` | `@sentropic/engram` (`0.28.0`) | `origin/main` @ `c7ac6db02` (byte-identical on cited annotation-trust/scrap/bench-dossier files at `4745f71fc`) | Data engine, annotation ontology, citations, `scrap`, `bench-dossier`, CLI |
| `R/` | `radar-immobilier` (`v1.2.32`) | `origin/main` @ `6f73efaca` (local checkout `HEAD` @ `43c873e0d`) | Reference for existing immo-owned PDF viewer & feedback UX (unchanged in v1) |
| `DS/` | `sent-tech-design-system` (`@sentropic/design-system-svelte@0.51.0`) | `origin/main` @ `69769139f` | Owner of the `CitationValidator` Svelte 5 family (`CitationSourceView`, `CitationEntityCard`, `CitationVerdictBar`) & offline host shell (specified and built in DS repo) |
| `T/` | `tkm/bench` (Lot B) | `main` @ `8850ed5` | Structure/schemas only for the 240-group golden set, `layer2.mjs`, and `score.mjs` |

### 0.3 Verified Baseline Facts

1. **Immo's existing viewer/validator screen is immo code, to be superseded later by the DS family.**
   - `R/ui/package.json:22` already depends on `@sentropic/design-system-svelte` (`^0.37.2`).
   - `R/ui/src/lib/components/maps/SignalPdfOverlay.svelte` (2,678 lines) renders PDFs via `pdfjs-dist` with single/multi-signal props (`page` `:148`, `bbox` `:149`, `excerpt` `:162`, `signals` `:169`, `navSignals` `:177`), optional normalized `bbox` highlights (`drawBboxHighlight` `:1032`) or text-layer citation matching (`drawTextHighlight` `:1093`), per-signal badges (`pdf-hl-badge` `:1174–1192`), and two-way hover/focus linking (`hoveredSignalId` `:289`, `applyExternalHover` `:301`, `onSignalHover` `:282, 1194–1210`).
   - `R/ui/src/lib/signals/pdf-citation-match.ts` implements pure citation matching handling elisions (`« […] »`, `[...]`, `…`), split numbers, and numeric-identifier boilerplate guards: `normalizeForMatch` (`:61–76`), `ELLIPSIS_MARKERS` (`:84`), `buildSkeletonIndex` (`:94–110`), `findTextOccurrenceInPage` (`:117–142` at `origin/main` `6f73efaca`), `findCitationInPage` (`:167–258` at `origin/main` `6f73efaca`; `:139–230` at local `HEAD` `43c873e0d`), and `itemsOverlappingRanges` (`:272–287` at `origin/main` `6f73efaca`; `:244–259` at local `HEAD` `43c873e0d`). In-document multi-page search lives in `R/ui/src/lib/signals/pdf-text-search.ts:11–43` (`buildTextIndex`, `findMatches`, `nextMatchIndex`, `prevMatchIndex`).
   - `R/ui/src/lib/components/maps/SignalClassFeedback.svelte:1–63` implements thumbs-up/down with snapshot-on-begin state capture, required `nextClass`, class-filtered `reasonCode`, and optional comment (`R/packages/immo-mcp/src/signal-contract.ts:12–32`, `signal-tools.ts:11–57`, `class-reasons.ts:2–37`).

2. **Engram already owns the canonical validation ontology (`engram:annotation-trust-feedback@0.2.3`, successor to `0.2.2`).**
   - `E/spec/SPEC_ONTOLOGY_ANNOTATION_TRUST_AND_FEEDBACK.md:1–7, 29–34, 48–73, 142–161` (`v0.2.3` on `origin/main`, folding post-implementation follow-ups cleanly into `v0.2.2` cited in `BRIEF-spec.md:7` while preserving D1 A and D2 B unchanged) defines the single PROV-O / W3C Web Annotation verdict ontology:
     - **D1 A:** Engram ontology grounded on PROV-O and W3C Web Annotation terms.
     - **D2 B:** Confirmations given with a displayed AI proposal remain trusted human decisions marked `anchored` and excluded from the independent `blind` accuracy rate; corrections and rejections form `known-error`.
   - Lots 1–7 are shipped in `E/src/annotation-trust/` and pinned by strict tests:
     - `profile.ts:9–84` (`PROFILE_ID = "annotation-trust-feedback"`, `PROFILE_VERSION = "0.2.3"`, `PREFIXES`, 36-IRI `standardTerms`, `validation` state machine including `open → ["awaiting-elicitation"]` at `:20`, `PROFILE_PIN`, `TEMPLATE_REF`, `UNVERIFIED_RULE_SHEET_PIN`, `citation_policy.require_source_file = false` at `:54`);
     - `types.ts:6–65` (`Channel`, `HUMAN_CHANNELS`, `REJECT_REASONS`, `Value`, `AI`, `Human`, `Exposure`, `Decide`, `Inquire` including `{ kind: "needs-elicitation"; judged: number; question: string }` at `:30, 64`, `Entry`, `ReadModel`, `EvaluationPair`);
     - `parse.ts:17–96` (closed runtime parser checking exact keys, pins, RFC 3339 UTC instants, `rationale` / `classReasonCode` non-empty strings `:34`, `AI` `pipeline` provenance `:44–46`, `exposure.shown` containing `action.judged` `:66`, `needs-elicitation` requiring `jd()` and `isNonEmptyStr(action.question)` `:77`, `evidence` requiring exact `citations` + `evidenceRefs` `:86`, `OntologyCitation.source_file` trimmed non-empty `:87`, and `contentDigest === digestOfPreimage(rest)` `:93–94`);
     - `reduce.ts:15–251` (closed §3 transition fold `:15–124` including `needs-elicitation` at `:21, 64–67, 82–86, 204` transitioning an `open` target to `"awaiting-elicitation"` while requiring `replacesHuman === null` and leaving `ReadModel.human === null` / `trust: "withheld"`, `eligible()` `:127–128`, §4 `EvaluationPair` derivation `:148–201`, `reportEvaluation` `:213–251`);
     - `export.ts:9–118` (pure JSON-LD 1.1 export view with single-invalidation check `:20–22`, verdict bodies omitting `oa:TextualBody` `:50–51`, value bodies `:52–55` narrowing `v.kind === "class" ? ... : tb(v.text)` at `:54`, and `needs-elicitation` emitting `"oa:motivatedBy": { "@id": "oa:questioning" }` at `:71–72`);
     - `corpus.ts:7–16` (G0 SHA-256 fixture pins for `prefix-bindings.json` and `worked-correction.jsonld`).
   - **Existing pin invariants:** `E/tests/annotation-trust-lot1.test.ts:13–33, 63–65, 78, 101–103`, `lot6.test.ts:8–13, 274–281`, `lot7.test.ts:56, 67, 73`, and `E/tsconfig.annotation-trust-types.json:8–16` freeze `PROFILE_VERSION === "0.2.3"`, the 36-IRI `standardTerms` table, and G0 fixture hashes. Section 4.1 adds `kind: "field"` strictly additively inside `v0.2.3` with zero churn on those frozen files.

3. **Engram already owns citation provenance, frozen `scrap` captures, and `bench-dossier` parsers.**
   - Converted-document provenance (`original → converted → citation`): `E/src/converted-provenance.ts:1–57` (`engram_cited_source_provenance_v1`, `sources/provenance.json`, `ConvertedOrigin`).
   - Exhaustive & EN-L2 merge citations: `E/spec/SPEC_CITATIONS.md:60–106`, `E/src/citations.ts:47–59, 134–170, 242–275` (`extractionCitationKey`, `unionExtractionCitations`), `E/src/types.ts:573–621` (`OntologyCitation`), `E/src/source-grounding.ts:13–53, 303–325` (`normalizeForMatch`, `windowQuote` producing `…` elisions, `verifyVerbatim`, `buildNormToRawMap`).
   - Frozen `scrap` capture & extraction outputs:
     - `E/src/scrap/capture.ts:4–7, 22, 151, 155–163, 178, 187`: `ScrapStatus`, `ScrapPage`, `ScrapRecord` in `state.jsonl`, raw HTML at `snapshots/<sha256>.html`; local `textOf` (`:22`) stays crawl-only (link keywords `:151` and `< 300`-char `empty_js_shell` gate `:178`, never prompts or grounding).
     - `E/src/scrap/extract.ts:7–8, 33, 70–83, 124–165, 186–245, 306–311, 399–406`: `packetPrompt` (`:153–165`) reads raw snapshot bytes and projects `plainText` via the shared `parse5@7.3.0` projector `projectHtmlSnapshot` (`E/src/scrap/html-snapshot.ts`, replacing regex `textOf` at `:38` and stripping all `<script>` including JSON-LD and `<style>`), `buildPrompt` (`:70–83`), `loadMission` (`:125–135`), `results.ndjson` rows (`{ value, quote, sha256 }`, unverified `{ value: null, quote: null, sha256: null, reason: "unverified_quote" }`, failure rows `{ id, url, error, error_detail, fields: null }`, optional `mesh: { provider, model }`, trailing `{ type: "summary", mission_digest, ... }`).
     - `E/src/scrap/quote-match.ts:1–24, 138–170`: `decodeHtmlEntitiesOnce`, `quoteMatches` (raw callers), and `quoteMatchesPredecoded` (single-pass pre-decoded `plainText` matcher used by `extract.ts` `fieldsOf` and `E4b`).
   - `E/src/bench-dossier/ingest-golden.ts:81–118` (`readConvergeGolden`), `E/src/bench-dossier/metrics-records-score.ts:9–74` (`parseCluster`, `parseGoldenRecordUnit`), and `E/src/bench-dossier/metrics-parsers.ts:62–100` (`parseGoldenUnit`) enforce strict `engram scrap converge` invariants — specifically `(verdict === "insufficient") === (n_answered < 2)` (`N_ANSWERED_MISMATCH`), `kAns >= 2` on every `aligned` cluster, and `unit.kind !== "insufficient"` on every sub-field inside `aligned[idx].fields`.
   - Packaging, Studio & CLI invariants: `E/scripts/gen-st-tokens.mjs:6–24` keeps ESM-only DS build dependencies strictly in `devDependencies` (pre-generating a static TS asset at build time so runtime `dependencies` and `E/scripts/substrate-installed-acceptance.mjs:13–24` `verifyLockedClosure` stay clean). `E/src/cli.ts:2822, 3281` has no top-level `engram validate` command yet. `E/studio/package.json:23–24` (`studio/package-lock.json:12, 1307`) currently depends on `@sentropic/cited-source-viewer` (`^0.2.0`) alongside `@sentropic/design-system-svelte` (`^0.34.69`); `E/studio/src/App.svelte:22–31, 599–693, 1014–1025`, `E/studio/src/lib/citedSources.js:35–50, 114–116, 389–391`, `E/studio/vite.config.js:58–63`, `E/studio/README.md:85`, `E/studio/src/tests/citedSourceViewer.test.js:13, 104–158, 227`, and `E/studio/src/tests/citedSourceResolverSeam.test.js:16–27` host path-addressed (`rawRef`/`source_file`) markdown/PDF/HTML sources, optional `"Ouvrir"` `sourceHref`, overlay `onClose`, `Entité | Sélection` grouped thread navigation, and provenance-hop labels — verified at build/publish time by `npm --prefix studio test && npm run build:studio && node scripts/assert-studio-app.mjs` (`E/package.json:88, 109`, `E/scripts/assert-studio-app.mjs:16–25`).

4. **TKM Lot B golden set structure & scorer contract (structure only; zero customer data).**
   - `T/tools/lotb/golden-draw.manifest.json:18–24, 67–80, 326–348`: **240 drawn groups / 241 member packet IDs** (**233 HTML packets** referencing **532 unique frozen snapshots** + **8 `S3_TERM_*` terminal-audit packets**), split post-Pass-1 into **120 `eval` groups (120 member IDs: 116 HTML + 4 terminal-audit)** and **120 `sealed` groups (121 member IDs: 117 HTML + 4 terminal-audit)**. Custody mandates `0700` dirs, `0600` files, and zero plaintext seeds or customer data committed.
   - `T/tools/lotb/golden/draw.mjs:1090, 1150–1200, 1258`: `pass1/<alias>/state.jsonl` holds the 233 HTML packets (`status: "ok"`); the 8 terminal-audit packets live in `pass1/terminal-audit.jsonl` (`status`, `:1193`) and `custody/terminal-audit.jsonl` (`capture_status` + `stratum_id`, `:1150–1166`).
   - `T/tools/lotb/mission.golden.json:6–47`: `office` (`kind: "record"`, `max_values: 3`, 7 sub-fields: `street`, `unit`, `city`, `province`, `postal_code`, `country`, `office_role`) + `overflow_canadian_offices` (`kind: "scalar"`, `max_values: 1`).
   - `T/tools/lotb/golden/layer2.mjs:79, 83, 345, 831–888, 1388–1476, 1696–1756, 1971–2049`: exports `canonicalOfficeRecord`, `officeIdentityKey`, `resolvePrimary`, `defaultBoroughTable`, `canonicalTables`, `sha256Hex`, `cmpLex`, and `assertCustodyOutPath`; emits `lotb-golden-layer2-v1` NDJSON sorted by `cmpLex(sha256Hex(a.id), sha256Hex(b.id))` with no summary line plus `lotb-golden-layer2-manifest-v1`.
   - `T/tools/lotb/golden/score.mjs:212–220, 489–508, 575–607, 660–679, 784–788, 951–962, 1326–1378, 1550–1554, 1685–1699`: zero-dep ESM scorer requiring `--layer2-manifest` (verifying 4 SHA-256 digests), Canada Post canonical `key`s, `PRESENCE_ABSENT` omission (never `retained: false` for rejected offices), and `requireSealedLock` (`sealedSlate.model_aliases ?? sealedSlate.arms ?? []` + `sealedRunsLog`).

### 0.4 Review Closure Tables

#### v0.3.3 changelog — E4a `parse5` HTML projection amendment (`DESIGN-NOTE-e4a-parse5.md` r3)

- **§0.3 (`S:66–67`)** — `extract.ts` switches `packetPrompt` from regex `textOf` to the shared `parse5@7.3.0` `projectHtmlSnapshot` (`src/scrap/html-snapshot.ts`), `capture.ts:22` stays crawl-only, and `quote-match.ts` adds `quoteMatchesPredecoded`.
- **§2.2 (`S:350–361`)** — Pins `{ name: "engram.html.sanitized", version: "1" }` alongside `{ name: "engram.html.plainText", version: "1" }` and documents the containment invariant (`plainText` contains `sanitizedHtml` text plus non-displayed `<title>`, head `<noframes>`, `<noscript>`, and control prose).
- **§3.1 (`S:1195–1212`)** — Specifies the single-decode UTF-8 BOM rule, `parse5@7.3.0` HTML-namespace/EOF/`template` JSON-LD slicing, closed 9-row element/boundary/`sanitizedHtml` table (`<form>` unwrap, 17 `div` wrappers, single-space boundaries, pending-space emission, single escaping), `ALLOWED_HTML_ATTRS` value grammar and dropped page `data-inert-link`, deliberate capture differences + mandatory pre-merge custodian aggregate diff, `html-projection.v1.json` vectors, and single-pass `quoteMatchesPredecoded` in `E4b` Pass 2.
- **§6.1 & §6.3 (`S:1766`, `S:1813`)** — Ratifies `E4a`’s 3-step cumulative budget (≤ 140 counted lines per step, ≤ 360 total, lockfiles and static vector JSON excluded), 12 Allowed Files, r3 REDs, and updated build lot gate (`build:server`, `tests/scrap-*.test.ts`, tarball acceptance, `check-no-python.mjs`).

#### v0.3.2 changelog — Engram lot amendments

- **A1** · §2.4, §5.1 — Export and verify require the matching bundle for base streams and complete slot coverage.
- **A2** · §3.2, §4.2 — Frozen capture times and explicit AI entry preimages make revision 1 and the manifest reproducible.
- **A3** · §6.3 — E3a owns types and bundle/entity validation. E3b owns verdict, ledger and overrides validation and `sealEntry`. E4a can start independently.
- **A4** · §6.3 — E5a owns iteration and projection, E5b owns custody and resume, and E4c takes the tail cap and converted-source provenance.
- **A5** · §3.2 — Results use the mesh model, declared model or CLI label in order, and take effort from the row.
- **A6** · §6.3 — E8a assembles bundles and accepts an explicit shell. E8b snapshots the published DS shell.
- **A7** · §6.3 — One registered helper writes feature files. The writer inventory gates both E8 lots, E9 and E11.
- **A8** · §6.1, §6.3 — Lot budgets define their own counting and overage rules. E5a/b, E6b and E7a/b may use synthetic JSON fixtures.
- **A9** · §6.3 — E3a supplies a module-and-test TypeScript project for every gate from E3a through E10.
- **A10** · §2.3, §4.2 — `allowedActions` and `sealEntry` enforce the human-head guard. V1 blind authoring produces independent decisions without evaluation pairs.
- **A11** · §6.3 — E11 budgets Studio source repairs caused by the DS upgrade. The E8 and E10 tarball gates build `dist/` first.
- **Related edits** · In §2 the client projects `assert` with `evaluationRole: null`, `createdAt` uses the latest scoped capture instant (epoch sentinel if none is dated), and `--out-bundle` always inlines the complete payload. The tail cap respects Unicode code-point boundaries and `originalRef` requires a bundle-relative locator. Terminal-audit slots carry `proposed: null` in `blind-author`, and human `receiptRef` uses `ledger.bundleDigest`. Export and verify check pins against the bundle’s ontology context and enforce the sealed lock on the base bundle. `verify` accepts `--allow-sealed`, `--sealed-score-receipt` and `--sealed-slate`. Resume appends fresh proposals at `k+1` on stale streams and refuses AI appends to blind-authored streams. E5a projects actions from slot metadata, and E8a sets mode `0600` on overwrite. Gates use lane-local `TMPDIR`, `sh -ec` for command chains and an `engram-memory` build in fresh lanes.

#### 0.4.1 Review r3 Closure Table (v0.3.1 — Targeted Fold Round 4)

| Finding | Root Cause Verified in r3 / Conductor Ruling | Resolution in v0.3.1 |
|---|---|---|
| **B1** | §2 & §4.2 omitted required `fieldKey` + `valueRef` on `AnnotationVerdictEvent` (and `confirm` supersede target), omitted `needs-elicitation(question)` command, omitted the entity-level verdict UI shortcut contract, and required DS's zero-dep standalone shell to seal 24-key `Entry` records with undefined `pinsDigest`/`resultDigest` preimages | §2.1–2.5 (`ValueRefWire`, required `fieldKey` & `valueRef` on every `AnnotationVerdictEvent`, unified supersede rule covering `confirm`/`correct`/`assert`/`veto`, `needs-elicitation(question)` command in `AllowedVerdictAction` & `VerdictIntent`, deterministic entity-level UI shortcut emitting one event per eligible field, `VerdictLedgerWire.events[]` keeping DS 100% free of browser-side JCS/crypto sealing), §4.2–4.3 (Tables A & B with `fieldKey`/`valueRef` and `needs-elicitation`, `OverridesFile`, exact `E3` `sealEntry` deterministic preimages for `pinsDigest`/`resultDigest`/`commandDigest`/UUIDv4 `requestId`/`evidenceRefs: []`/`contentDigest`), §5.1, §6.3 (`E2`, `E3`, `E5`, `E7a`, `E7b`) |
| **B2** | Missing Engram Studio switch lot off `@sentropic/cited-source-viewer ^0.2.0` (`E/studio/package.json:23`) and three `CitationSourceView` contract gaps blocking Studio cutover (64-hex-only keys, missing `"markdown"` & required CLI-only HTML fields, omitted `sourceHref` / `onClose` / `groups`/`scope` / `resolvedDisplayLabel`) | §0.3 item 3, §1, §2.2 & §2.4 (`"markdown"` modality, `FrozenSourceRef`/`FrozenSourcePayload`/`CitationRecord`/`CitationSourceViewProps` keyed by `sourceId: string` with optional `sha256` in §2 while `E3` enforces `sourceId === sha256` on `engram validate` captures, optional `plainText`/`jsonLdBlocks` & `html`/`sanitizedHtml` on HTML payloads, `resolvedDisplayLabel`, `title`, `sourceHref`, `onClose`, and `groups`/`scope`/`onScopeChange`/`onGroupFocusChange`), §6.2–6.3 (**Lot `E11`** — Studio switches from `@sentropic/cited-source-viewer ^0.2.0` to DS `CitationSourceView` after DS ships and before the old package is retired) |
| **m1** *(conductor ruling)* | "Missing value" mapping absent from §2.3 and ambiguous between `reject(reason)` and `correct(null)` in §4.2 | **Stated once in §2.3 (no reject alternative):** "missing value" maps exclusively to `correct(value)` with `value: null` on the judged slot (paired with `confirm` when already `null`, `correct(nonNull)` for AI FN, and `assert(null)` when unproposed/blind; `reject(reason)` reserved strictly for ontology veto); aligned in §4.2 Table A and §4.3 Artifacts 3–4 |
| **m2** *(conductor ruling)* | Lot `E1` failed `npm run test:annotation-trust-types` at `E/src/annotation-trust/export.ts:54` because `export.ts` was omitted from `E1` `Allowed Files` | §6.3 Lot `E1`: added `src/annotation-trust/export.ts` to `E1` `Allowed Files` (explicit `v.kind === "note"` narrowing in `E1`, keeping full `field` JSON-LD export + reducer tests in `E2`) |
| **m3** *(conductor ruling)* | Lot `E8` `Allowed Files` omitted the generated TS shell module written by `scripts/gen-cv-shell.mjs` and imported by `bundle-html.ts` | §5.2 & §6.3 Lot `E8`: added `src/citation-validator/cv-shell.generated.ts` to `E8` `Allowed Files` (excluded from counted hand-authored lines alongside `package-lock.json`, initialized with a minimal placeholder containing `<!-- st-citation-validator-data -->`) |
| **m4** *(conductor ruling)* | Omitted top-level `CitationValidatorProps`, offline optimistic `SlotVerdictState` projection, and partial-adjudication semantics in `--format converge-golden` | §2.4 (`CitationValidatorProps` including `iterator` / controlled `entity` + `cursor`, `autoAdvance?: boolean` default `false`, `onVerdict`, `onExportVerdicts`), §2.3 (6-row optimistic `nextSlotVerdictState` table covering all 6 intents for offline `file://` sessions), §4.3 Artifact 4, §4.5 & §6.3 (`E7b`: `--format converge-golden` emits `unanimous`/`absent` only when every reviewable slot of the packet has a `trusted` human decision or `veto`, emitting `verdict: "insufficient", n_runs: 2, n_answered: 0` otherwise) |

#### 0.4.2 Review r2 Closure Table (v0.3.0)

| Finding | Root Cause Verified in r2 | Resolution in v0.3.0 |
|---|---|---|
| **B1** | 28/11 evening owner addendum unfolded; DS UI/lots embedded in engram spec; DOM offset logic (`domAnchors`) kept in `E4b` | §0.1, §1, **§2 (self-contained "Data Contract for the Design System" — props & events of `CitationSourceView`, `CitationEntityCard`, `CitationVerdictBar` with zero immo/tkm types)**, §3.1 (`E4b` restricted to data-side SHA-256, provenance, and text/JSON-LD locator hints — zero `domAnchors` / zero viewer code), §6 (every DS lot and every engram-owned UI removed) |
| **B2** | DS `@sentropic/design-system-elements` compile, catalog, `EngineSource`, and shell-budget failures | **Resolved by B1** — all DS lots live exclusively in `sent-tech-design-system`; zero DS lots remain in this spec |
| **B3** | `--format converge-golden` emitted `n_runs: 1, n_answered: 1 \| 0`, throwing `N_ANSWERED_MISMATCH` in `parseGoldenRecordUnit` (`metrics-records-score.ts:13–14, 21, 54–55`) & `parseGoldenUnit` (`metrics-parsers.ts:72–77`) | §4.3 Artifact 4 (`n_runs: 2, n_answered: 2` on resolved `unanimous`/`absent` records, clusters, sub-fields, and scalars with consensus runs `["human:adjudicated:1", "human:adjudicated:2"]`; `verdict: "insufficient", n_runs: 2, n_answered: 0` on unadjudicated / `terminal_audit` / office with any `uncertain` sub-field) + **§4.5 worked 4-packet synthetic example** verified line-by-line against both parsers + `readConvergeGolden` |
| **M1** | Missing revision-1 `aiEntry` on `office[i].__presence` for proposed offices; `capture.__terminal_audit` absent from `fieldSchema`; `Uncertain` enabled on non-open / human-decided / blind slots; blank `rationale`/`classReasonCode` fails `parse.ts:34` | §2.2–2.3 (`allowedActions`, blank-field omission), §3.2 (explicit `office[i].__presence` slot on EVERY office proposed & empty; deterministic synthetic read-only `capture.__terminal_audit` in `fieldSchema` keeping `mission.digest` over raw `mission.json` bytes), §4.2 (Table B `Uncertain` row & guards; `E7b` veto/restore precedence) |
| **M2** | Lot ceiling did not specify *added/modified* lines; `E6a` and `T1` exceeded 150 lines; `E8` lacked `package-lock.json` / runtime closure discipline | §6.1 (explicitly **≤ 150 counted added/modified lines** in lot diff), §6.3 (`E6a` split → `E6a1` + `E6a2`; `E8` uses build-time `devDependency` shell snapshot mirroring `gen-st-tokens.mjs` + `--ds-shell` override + `package-lock.json` & `test:substrate-tarball` gate), §6.4 (`T1` split → `T1a` + `T1b`) |
| **m1** | Sealed-half receipt guard omitted on `--half split` / unsplit exports carrying sealed streams; `sealed-runs-log.json` check underspecified | §3.2 (`Array.isArray(sealedRunsLog) && sealedRunsLog.length === 1 && typeof sealedRunsLog[0] === "string" && (sealedSlate.model_aliases ?? sealedSlate.arms ?? []).includes(sealedRunsLog[0])`), §4.3, §5.1, §5.3 & `E7a`/`T1b` (receipt required whenever ANY sealed stream or file would be emitted: `--half sealed`, `--half split` with sealed streams, or omitted `--half` with sealed streams) |
| **m2** | Line span on `findCitationInPage` & `itemsOverlappingRanges` | §0.3 item 1 (verified spans on both `origin/main` `6f73efaca` `:167–258, :272–287` and local `HEAD` `43c873e0d` `:139–230, :244–259`) |

---

## 1. Split of Ownership

```mermaid
flowchart LR
  subgraph ENGRAM["@sentropic/engram (Data Engine, Ontology, CLI & Studio Cutover — Zero Viewer UI)"]
    IN["Inputs: frozen snapshots (sha256),\nstate.jsonl + terminal-audit.jsonl,\nmission, results / golden, --resume"]
    PREP["SHA-256 check + zero-egress\nallowlist HTML prep + provenance\n(original -> converted -> citation)"]
    ITER["Generic entity iterator +\nsealed-half receipt lock +\nstartup-address profile"]
    ONT["Annotation ontology\n(v0.2.3 additive field extension)"]
    PACK["CLI bundle / offline HTML assembler\n(data islands injected verbatim into\nDS-published standalone host shell)"]
    EXP["Per-half deterministic exporter\n(verdicts, overrides, converge-golden,\nJSON-LD 1.1, aggregate summary)"]
    STUDIO["Engram Studio (Lot E11)\nswitches off @sentropic/cited-source-viewer\nto DS CitationSourceView"]
    IN --> PREP --> ITER --> PACK
    ITER --> ONT
    EXP --> ONT
  end

  subgraph DS["@sentropic/design-system-svelte (100% Viewer & Validator UI)"]
    CSV["CitationSourceView\n(HTML/PDF/Markdown rendering, elision/skeleton\nmatching, highlights, text search)"]
    CEC["CitationEntityCard\n(entity fields, values, citation chips,\ntwo-way hover/focus)"]
    CVB["CitationVerdictBar\n(ontology verdict controls, reasons,\nnavigator, phone-first UX)"]
    SHELL["DS-owned standalone offline HTML\nhost shell (--st-* tokens, CSP)"]
    SHELL --- CSV
    SHELL --- CEC
    SHELL --- CVB
  end

  subgraph TKM["tkm/bench (Lot B Scorer)"]
    ADJ["adjudicate-core.mjs + adjudicate.mjs\n(imports layer2.mjs: Canada Post keys,\nD4 primary, layer2 manifest)"]
    SCORER["score.mjs (unchanged,\nverifies --layer2-manifest)"]
    ADJ --> SCORER
  end

  subgraph IMMO["radar-immobilier (Unchanged in v1)"]
    IMMO_APP["May later adopt\n@sentropic/design-system-svelte\nCitationValidator family"]
  end

  ENGRAM -- "§2 Data Contract\n(props, bundle & events)" --> DS
  DS -- "verdicts.json\n(VerdictLedgerWire.events[])" --> EXP
  DS -- "--resume" --> IN
  CSV -. "Lot E11 cutover" .-> STUDIO
  EXP -- "per-half overrides.json" --> ADJ
  DS -. "future adoption" .-> IMMO_APP
```

### 1.1 Responsibility Matrix

| Concern | `@sentropic/engram` | Design System (`@sentropic/design-system-svelte`) | `tkm/bench` | `radar-immobilier` |
|---|---|---|---|---|
| Reading inputs (`state.jsonl`, `terminal-audit.jsonl`, `snapshots/<sha256>.html`, `results.ndjson`, Layer-2 golden NDJSON, `mission.json`, `--half-map`, `--sealed-score-receipt`, `--resume`) | **Owns** | Never touches capture formats or filesystem | Owns baseline golden artifacts | Unchanged in v1 |
| SHA-256 capture verification, `original → converted → citation` provenance chain, build-time zero-egress HTML sanitization, data-side grounding status & text/JSON-LD locator hints | **Owns** (data side only; zero DOM offset calculation) | Consumes frozen sources & locators; runs runtime sandboxing/DOMPurify | — | Unchanged in v1 |
| Citation viewer & validator UI: HTML/PDF/Markdown rendering, elision (`[…]`) & split-number skeleton matching, DOM/canvas `<mark>` highlighting, multi-page text search, two-way hover/focus, phone-first layout, light/dark `--st-*` theming, touch targets, offline HTML host shell | **Zero UI, zero viewer code, zero renderer CSS** | **100% owner** (`CitationSourceView`, `CitationEntityCard`, `CitationVerdictBar`, `CitationValidator`, offline host shell) | — | Unchanged in v1; future consumer of DS family |
| Annotation ontology (`engram:annotation-trust-feedback@0.2.3` additive `field` arm, compatible with `0.2.2`), closed parser, reducer, deterministic `Entry` sealing (`E3b` `sealEntry`), D2 B evaluation pairs, JSON-LD 1.1 export | **Owns** | Emits `AnnotationVerdictEvent` conforming to §2 (exports unsealed `VerdictLedgerWire.events[]` in standalone shell with zero browser-side JCS/crypto sealing) | — | Unchanged (zero pin churn) |
| Generic entity iterator, 29/11 sealed-half receipt lock, blind labels, `startup-address` profile, CLI offline bundle/HTML assembler | **Owns** | Consumes `ValidationIterator` / `CitationValidatorBundle` | Supplies `--half-map` & finalist receipt | Unchanged in v1 |
| Engram Studio viewer migration off `@sentropic/cited-source-viewer ^0.2.0` | **Owns** (Lot `E11` after DS ships, before `@sentropic/cited-source-viewer` is retired) | Ships `CitationSourceView` supporting `sourceId`, `markdown`, `html`, `pdf`, `sourceHref`, `onClose`, `resolvedDisplayLabel`, and `groups`/`scope` | — | Unchanged in v1 |
| Per-half deterministic exports (`verdicts`, `overrides`, `converge-golden`, `jsonld`, `summary`) | **Owns** (`engram validate export`) | Triggers local `verdicts.json` download in offline shell | — | Unchanged in v1 |
| Canada Post canonicalization, D4 `resolvePrimary`, `lotb-golden-layer2-v1` + `--layer2-manifest` projection | Zero Canada Post duplication | Zero domain knowledge | **Owns** (`T1a`/`T1b` importing `layer2.mjs` → `score.mjs` untouched) | Unchanged in v1 |

### 1.2 Hard Boundary Rules

1. **Engram owns the data side only:** Engram MUST NOT author any Svelte/DOM viewer component, DOM `textContent` offset highlighter (`domAnchors`), layout/highlight/modal CSS, or browser UI runtime JavaScript. `E8a` injects **only** non-executable JSON / gzip+base64 data islands into the DS-provided standalone HTML host shell, leaving the DS shell's CSP `<meta>` and module `<script>` byte-for-byte untouched.
2. **Design System owns 100% of the UI and its own implementation plan:** All visual components (`CitationSourceView`, `CitationEntityCard`, `CitationVerdictBar`, orchestrator `CitationValidator`), visual quote-to-DOM / PDF matching, highlighting, responsive phone ergonomics, accessibility, theming, and offline shell bundling live in `sent-tech-design-system` (zero DS lots in this specification).
3. **Zero domain coupling in the §2 Data Contract:** Section 2 contains zero `immo` types (no signal/class/map types) and zero `tkm` types (no startup, office, postal-code, stratum, or Lot B types).
4. **Zero Canada Post / Lot B scorer duplication in engram:** Engram emits domain-agnostic per-half `verdicts.json` and `overrides.json` (plus `converge-golden` for `E/src/bench-dossier/ingest-golden.ts`). `tkm/bench` Lots `T1a`/`T1b` project `overrides.json` into `score.mjs`-ready `lotb-golden-layer2-v1` NDJSON + `--layer2-manifest` directly via `layer2.mjs`, keeping `score.mjs` completely untouched.

---

## 2. Data Contract for the Design System

> **Self-Contained Handoff Section:** This section is the complete, standalone data contract between `@sentropic/engram` (producer of validation tasks & consumer of verdicts) and `@sentropic/design-system-svelte`'s `CitationValidator` component family (`CitationSourceView`, `CitationEntityCard`, `CitationVerdictBar`, `CitationValidator`).
> - **Purity by construction:** Pure structural TypeScript interfaces — the Design System requires **zero runtime dependency on `@sentropic/engram`** and **zero browser-side JCS/SHA-256 `Entry`-sealing**.
> - **Domain neutrality:** Contains **zero `immo` types** and **zero `tkm` types**. Any consumer (web document extraction, PDF compliance review, knowledge-graph studio viewer, registry verification) uses the exact same shapes.
> - **Ontology conformance:** All verdict events map 1-to-1 to the engram annotation ontology (`engram:annotation-trust-feedback`, `v0.2.3` on `origin/main`, backward-compatible successor to `v0.2.2`; PROV-O / W3C Web Annotation terms; D1 A & D2 B). Verdicts are strictly per VALUE (`fieldKey` + `valueRef` REQUIRED on every verdict event); an entity-level verdict is a pure DS UI shortcut emitting one event per eligible field. No ad-hoc verdict taxonomy is permitted.

### 2.1 Shared Primitive & Ontology Wire Types

```ts
/** 64 lowercase hexadecimal characters (SHA-256). */
export type Sha256Hex = string;

/** RFC 3339 UTC timestamp string (millisecond precision recommended, e.g. "2026-11-29T14:05:12.000Z"). */
export type UtcInstant = string;

/** Closed content-addressed ontology pin (mirrors E/src/ontology-guardian/types.ts). */
export interface OntologyPinWire {
  readonly id: string;
  readonly version: string;
  readonly contentDigest: Sha256Hex;
}

/** Neutral ontology template pin (mirrors E/src/annotation-trust/profile.ts:62-65). */
export interface TemplateRefWire {
  readonly lineage: "engram";
  readonly templateId: "annotation-trust-feedback";
  readonly templateVersion: "0.2.3";
  readonly templateDigestSha256: `sha256:${string}`;
}

/** Closed rejection reason vocabulary (mirrors REJECT_REASONS in E/src/annotation-trust/types.ts:10-12). */
export type RejectReasonCode =
  | "wrong-subject"
  | "contradicted"
  | "insufficient-evidence"
  | "obsolete"
  | "duplicate"
  | "out-of-scope";

export interface RejectReasonOption {
  readonly code: RejectReasonCode;
  readonly label: string;
  readonly description: string;
}

/** Validation workflow mode governing D2 B exposure semantics. */
export type ValidationMode = "review-proposed" | "blind-author";

/** Human UI channels defined by engram:annotation-trust-feedback. */
export type HumanUiChannel = "ui-thumbs" | "ui-select";

/** Ontology validation states (profile.ts:13). */
export type ValidationState =
  | "unreviewed"
  | "uncertain"
  | "awaiting-elicitation"
  | "human-asserted"
  | "confirmed"
  | "corrected"
  | "rejected";

/** Ontology trust outcomes (profile.ts:32). */
export type TrustState = "provisional" | "trusted" | "withheld";

/** Ontology evaluation roles under D2 B (profile.ts:34). */
export type EvaluationRole = "blind" | "known-error" | "anchored" | "unscored";

/** Actions the reviewer is legally allowed to invoke on a slot's current reduced state. */
export type AllowedVerdictAction =
  | "confirm"
  | "correct"
  | "reject"
  | "assert"
  | "uncertain"
  | "needs-elicitation";

/** Content-addressed reference to one immutable ontology value revision in a slot stream. */
export interface ValueRefWire {
  /** Committed ontology stream revision of the referenced value record (>= 1). */
  readonly revision: number;
  /** Optional contentDigest of that committed Entry when known (always populated by engram on initial & resumed streams). */
  readonly contentDigest?: Sha256Hex;
}

/** Ontology context attached to a validation session/bundle. */
export interface AnnotationOntologyContext {
  readonly profileId: "annotation-trust-feedback";
  /** "0.2.3" on engram origin/main (backward-compatible successor to 0.2.2; identical PROV-O / OA terms & D2 B rules). */
  readonly profileVersion: "0.2.3";
  readonly templateRef: TemplateRefWire;
  readonly profilePin: OntologyPinWire;
  readonly ruleSheetPin: OntologyPinWire;
  /** Pin over canonicalized fieldSchema. */
  readonly fieldSchemaPin: OntologyPinWire;
  /** Stream scopeRef shared by all slots in this session (e.g. "local:citation-validator:<profileId>"). */
  readonly scopeRef: string;
}

/** Minimal W3C/Engram citation record persisted in Entry.evidence.citations (parse.ts:87 requires trimmed non-empty source_file). */
export interface OntologyCitationWire {
  readonly source_file: string;
  readonly docSha?: Sha256Hex;
  readonly rawRef?: string;
  readonly modality?: SourceModality;
  readonly page?: number | string;
  readonly section?: string;
  readonly paragraph_id?: string;
  readonly bbox?: NormalizedBbox;
  readonly quote?: string;
  readonly quoteSpan?: readonly [start: number, end: number];
  readonly source_location?: string;
  readonly confidence?: CitationConfidence;
}
```

### 2.2 Frozen Sources, Citations with Locators, Entities & Fields

```ts
export type SourceModality = "html" | "pdf" | "markdown" | "ocr-markdown" | "plain-text";
export type CitationConfidence = "EXTRACTED" | "INFERRED";
/** Normalized [0..1] top-left rectangle for paginated/image modalities (optional; often absent). */
export type NormalizedBbox = readonly [x0: number, y0: number, x1: number, y1: number];

/** Provenance chain tracing original document -> converted representation -> citation. */
export interface SourceProvenanceChain {
  /** Relative or opaque locator of the cited artifact (e.g. "snapshots/<sha256>.html" or converted markdown path). */
  readonly sourceFile: string;
  /** Content-addressed SHA-256 digest of the frozen source bytes (always populated on frozen captures; optional for path-only sources). */
  readonly docSha?: Sha256Hex;
  /** Optional reference to the upstream original document when citation targets a converted artifact. */
  readonly originalRef?: string;
  /** Optional conversion pipeline identifier (e.g. "pdf-ocr"). */
  readonly convertedVia?: string;
}

/** Lightweight source descriptor carried on each entity (no heavy document bytes). */
export interface FrozenSourceRef {
  /**
   * Primary source key within the session/bundle.
   * On `engram validate` frozen captures, Lot E3a enforces `sourceId === sha256` (64-hex);
   * live viewers (such as Engram Studio) may pass a bundle-relative path (e.g. "corpus/casebook.pdf").
   */
  readonly sourceId: string;
  /** Optional content-addressed SHA-256 of raw frozen capture bytes (REQUIRED & 64-hex in `engram validate` bundles). */
  readonly sha256?: Sha256Hex | null;
  readonly modality: SourceModality;
  /** Blind-safe display label (e.g. "Document 1 (sha256:a1b2c3d4)"). */
  readonly displayLabel: string;
  readonly rawBytes?: number;
  readonly httpStatus?: number;
  readonly capturedAt?: UtcInstant;
  /** False by default; true only if an explicit post-grounding tail cap was applied. */
  readonly truncated?: boolean;
  readonly provenance?: SourceProvenanceChain;
}

/** Heavy source body loaded lazily by CitationSourceView via resolveSource(). */
export type FrozenSourcePayload =
  | {
      readonly kind: "html";
      readonly sourceId: string;
      readonly sha256?: Sha256Hex | null;
      /**
       * Build-time zero-egress allowlist-sanitized HTML (zero scripts, zero style attr, zero remote URLs),
       * pinned as named projection `{ name: "engram.html.sanitized", version: "1" }` (`HTML_SANITIZED_PROJECTION`,
       * carried on DS `HtmlPayload.projection` when offline bundles supply UTF-8 `sanitizedHtml` bytes while
       * `SourceArtifact.sha256` still names raw `artifactSha256`). Always populated by engram E4a; live hosts
       * (e.g. Engram Studio) may instead supply raw HTML in `html` and rely on DS's runtime HTML sanitizer.
       * At least one of `sanitizedHtml` or `html` MUST be present.
       */
      readonly sanitizedHtml?: string;
      /** Raw or pre-sanitized HTML markup for live HTTP-hosted viewers (sanitized by DS before render). */
      readonly html?: string;
      /**
       * Optional pre-extracted prose projection pinned as `{ name: "engram.html.plainText", version: "1" }`
       * (`HTML_PLAIN_TEXT_PROJECTION`, bound to `artifactSha256` on `TextSpan` hints). Always populated by
       * engram E4a; contains every text run of `sanitizedHtml` in order with matching word boundaries plus
       * non-displayed `<head>`/`<title>`/head-`<noframes>`/`<noscript>`/control prose (`displayed: false`),
       * and excludes all `<script>` tags including JSON-LD.
       */
      readonly plainText?: string;
      /** Optional verbatim <script type="application/ld+json"> blocks, separate from plainText (always populated by engram E4a). */
      readonly jsonLdBlocks?: readonly string[];
      /** Optional post-hop display label when resolver hops from a converted intermediate to its upstream original. */
      readonly resolvedDisplayLabel?: string;
    }
  | {
      readonly kind: "pdf";
      readonly sourceId: string;
      readonly sha256?: Sha256Hex | null;
      readonly data: Uint8Array | ArrayBuffer;
      /** Optional post-hop display label (e.g. after hopping from an OCR markdown intermediate to the bundled PDF). */
      readonly resolvedDisplayLabel?: string;
    }
  | {
      readonly kind: "markdown" | "ocr-markdown" | "plain-text";
      readonly sourceId: string;
      readonly sha256?: Sha256Hex | null;
      readonly plainText: string;
      readonly resolvedDisplayLabel?: string;
    };

/** Async or synchronous source loader passed to CitationSourceView. */
export type ResolveSourcePayload = (
  source: FrozenSourceRef,
  signal?: AbortSignal,
) => Promise<FrozenSourcePayload> | FrozenSourcePayload;

/** Modality-agnostic locator hints supplied by engram (pure data — never DOM node offsets). */
export interface CitationLocator {
  /** Optional leading text context to disambiguate short 1-2 word quotes. */
  readonly prefix?: string;
  /** Optional trailing text context to disambiguate short 1-2 word quotes. */
  readonly suffix?: string;
  /** Optional [start, end) character span in FrozenSourcePayload.plainText. */
  readonly textSpan?: readonly [start: number, end: number];
  /** Optional locator inside FrozenSourcePayload.jsonLdBlocks[] when grounded in JSON-LD. */
  readonly jsonLd?: {
    readonly blockIndex: number;
    readonly start: number;
    readonly end: number;
  };
  /** 1-based page number for PDF / paginated modalities. */
  readonly page?: number;
  /** Optional normalized [0..1] bounding box (fast-path for PDF/image when present). */
  readonly bbox?: NormalizedBbox;
  /** Optional structural heading/section anchor for HTML/markdown sources. */
  readonly section?: string;
  /** Optional structural paragraph anchor identifier. */
  readonly paragraphId?: string;
  /** Optional pre-rendered human locator label (e.g. "p. 4 · Section 2"). */
  readonly sourceLocation?: string;
}

/** Data-side grounding outcome computed by engram (DS still runs visual matching/highlighting). */
export type CitationGroundingStatus =
  | "exact"
  | "normalized"
  | "jsonld"
  | "elided"
  | "unverified"
  | "missing-snapshot";

/** One citation linked to one or more entity fields. */
export interface CitationRecord {
  /** Stable deterministic citation identifier (EN-L2 extractionCitationKey). */
  readonly citationId: string;
  /** Source key matching FrozenSourceRef.sourceId, or null when ungrounded/unverified. */
  readonly sourceId: string | null;
  /** Optional frozen-source SHA-256 (always equal to sourceId on grounded `engram validate` captures). */
  readonly sourceSha256?: Sha256Hex | null;
  /** Verbatim cited passage (may contain elision markers such as "[…]", "[...]", or "…"). */
  readonly quote: string | null;
  /** Structured locator hints for DS viewer navigation and disambiguation. */
  readonly locators: CitationLocator;
  /** Data-side grounding verification status. */
  readonly groundingStatus: CitationGroundingStatus;
  readonly confidence?: CitationConfidence;
  /** Optional short badge label (defaults to 1-based "[1]"). */
  readonly badgeLabel?: string;
  /**
   * Valid OntologyCitationWire when sourceId !== null (guaranteed trimmed non-empty source_file).
   * MUST be null when sourceId === null and MUST be excluded from verdict citations so
   * parseEntry never sees an empty source_file.
   */
  readonly ontologyCitation: OntologyCitationWire | null;
}

/** Generic schema descriptor for one top-level scalar or record field. */
export interface FieldSchemaItem {
  readonly name: string;
  readonly kind: "scalar" | "record";
  readonly maxValues: number; // >= 1
  readonly label: string;
  readonly instruction?: string;
  readonly enumValues?: readonly string[];
  /** True for non-editable confirmation-only slots (e.g. terminal source audit status). */
  readonly readOnly?: boolean;
  readonly subFields?: readonly {
    readonly name: string;
    readonly label: string;
    readonly instruction?: string;
    readonly enumValues?: readonly string[];
  }[];
}

/** Summary of the latest human decision on a slot (projected from ontology ReadModel.human). */
export interface HumanDecisionSummary {
  readonly decisionRevision: number;
  readonly kind: "value" | "veto";
  readonly action: "assert" | "confirm" | "correct" | "reject";
  /** Selected value revision (null when kind === "veto"; equals aiRevision after confirm, decisionRevision after correct/assert). */
  readonly selectedRevision: number | null;
  /** Immutable value reference of the selected value (null when kind === "veto"). */
  readonly selectedValueRef: ValueRefWire | null;
  /** Revision judged by this decision (null for unjudged assert). */
  readonly judgedRevision: number | null;
  readonly value: string | null;
  readonly rejectReason?: RejectReasonCode;
  readonly rationale?: string;
  readonly actorRef: string;
  readonly decidedAt: UtcInstant;
  readonly evaluationRole: EvaluationRole | null;
}

/** Pre-reduced ontology state of one slot, driving CitationVerdictBar without duplicating the reducer in DS. */
export interface SlotVerdictState {
  /** Current highest committed revision in this slot's stream (0 if empty). */
  readonly revision: number;
  readonly subjectVersion: Sha256Hex;
  /** Latest AI assert revision in this slot, or null if unproposed / blind-author. */
  readonly aiRevision: number | null;
  readonly aiValidation: ValidationState | null;
  /** All AI revisions displayed to the reviewer in this slot (for exposure.shown on supersede). */
  readonly displayedAiRevisions: readonly number[];
  readonly humanHead: HumanDecisionSummary | null;
  readonly effectiveValue: string | null;
  readonly trust: TrustState;
  /** True when a resumed prior decision targeted an older subjectVersion (rendered as stale/withheld). */
  readonly stale: boolean;
  /**
   * Legal ontology actions currently enabled for this slot:
   * - "uncertain" and "needs-elicitation" are included ONLY when an open aiRevision exists AND
   *   humanHead === null (never in blind-author, never on unproposed slots, never after confirm/correct/assert/veto).
   * - "reject" is omitted when humanHead?.kind === "veto" (re-rejecting a terminal rev is illegal).
   * - "confirm" is omitted when humanHead?.action === "confirm" (re-confirm is a no-op).
   */
  readonly allowedActions: readonly AllowedVerdictAction[];
}

/** One reviewable field slot on an entity card. */
export interface EntityFieldSlot {
  /** Deterministic StreamRef.slot key (e.g. "record[0].line1", "record[0].__presence", "flag_a"). */
  readonly slotKey: string;
  /** Optional record-card grouping key (e.g. "record[0]"); null for top-level scalar slots. */
  readonly groupKey: string | null;
  /** "presence" marks a whole-group presence/veto slot on a record card; "member" is a regular field. */
  readonly groupRole?: "presence" | "member";
  readonly fieldName: string;
  readonly subFieldName: string | null;
  /** Canonical schema field path written into ontology Value.field (e.g. "record.line1", "record"). */
  readonly fieldPath: string;
  readonly label: string;
  readonly readOnly?: boolean;
  /**
   * Proposed AI assertion for this slot. MUST be null in mode === "blind-author" so zero
   * AI proposals reach the reviewer's screen.
   */
  readonly proposed: null | {
    readonly aiRevision: number;
    /** Immutable value reference for the proposed AI assertion (valueRef.revision === aiRevision). */
    readonly valueRef: ValueRefWire;
    readonly value: string | null;
    readonly ambiguous: boolean;
    readonly agreement?: {
      readonly label: string;
      readonly nExtracting: number;
      readonly totalRuns: number;
      readonly crossFamily: boolean;
      readonly conflictingValues?: readonly string[];
    };
  };
  /** Ordered citations grounding this slot (may be empty). */
  readonly citations: readonly CitationRecord[];
  /** Current reduced ontology state for this slot. */
  readonly currentState: SlotVerdictState;
}

/** One reviewable entity yielded by engram's iterator. */
export interface ValidationEntityItem {
  /** Opaque stable entity ID (never logged to console/stdout). */
  readonly entityId: string;
  /** Blind-safe title shown in UI chrome (e.g. "Item 001 / 120"). */
  readonly displayLabel: string;
  readonly subtitle?: string;
  /** Generic optional corpus partition tag (opaque string, e.g. "split-a" or "split-b"). */
  readonly partition?: string;
  /** SHA-256 over canonical { sourceShas, fieldSchemaPin }. */
  readonly subjectVersion: Sha256Hex;
  /** Opaque capture/availability status badge (e.g. "ok", "unavailable"). */
  readonly sourceStatus?: string;
  /** Optional queue triage tag (e.g. "unresolved", "disputed", "consensus", "empty"). */
  readonly priorityTag?: string;
  /** Ordered frozen source descriptors referenced by this entity's citations. */
  readonly sources: readonly FrozenSourceRef[];
  /** Ordered field slots displayed on CitationEntityCard. */
  readonly slots: readonly EntityFieldSlot[];
}
```

### 2.3 Verdict Events in the Annotation Ontology

Every verdict action emitted by `CitationVerdictBar` targets **one immutable value record in one field slot** and maps deterministically to one `Entry` of `engram:annotation-trust-feedback` (`v0.2.3`, backward-compatible with `v0.2.2`), under `E/src/annotation-trust/parse.ts` and `reduce.ts`. For `uncertain` and `needs-elicitation`, `allowedActions` requires an open AI revision and `ReadModel.human === null`. `sealEntry` checks both against the reduced stream before appending, including when a human `assert` left the AI revision open.

In v1 a `blind-author` stream contains no AI assertion. Its human `not-shown` assertions are trusted, with `evaluationRole: null`. Blind pairing requires a later AI assertion in the same stream and is outside v1. When there are no evaluation pairs, `--format summary` emits an empty list (`[]`) of `reportEvaluation` groups. An emitted group with zero `blind` pairs has `blind: 0` and `rate: null`.

```ts
/** Exact ontology action intent emitted by CitationVerdictBar (all five per-value commands + unjudged assert). */
export type VerdictIntent =
  | { readonly kind: "confirm"; readonly judgedRevision: number }
  | {
      readonly kind: "correct";
      readonly judgedRevision: number;
      /** Replacement value (trimmed non-empty string, or null for canonical "missing value"); MUST differ from judged revision's value. */
      readonly value: string | null;
      /** Optional closed reason code describing why the judged value was corrected. */
      readonly classReasonCode?: RejectReasonCode;
    }
  | {
      readonly kind: "reject";
      readonly judgedRevision: number;
      /** Mandatory closed rejection reason (REJECT_REASONS). */
      readonly reason: RejectReasonCode;
    }
  | {
      readonly kind: "assert";
      /** Newly authored value (trimmed non-empty string or null for explicit absence). */
      readonly value: string | null;
      readonly classReasonCode?: RejectReasonCode;
    }
  | {
      readonly kind: "uncertain";
      /** MUST target an open AI revision when currentState.humanHead === null. */
      readonly judgedRevision: number;
    }
  | {
      readonly kind: "needs-elicitation";
      /** MUST target an open AI revision when currentState.humanHead === null. */
      readonly judgedRevision: number;
      /** Mandatory trimmed non-empty elicitation question (whitespace-only fails closed per parse.ts:77). */
      readonly question: string;
    };

/** Exposure proof required by D2 B (parse.ts:50-54, 66). */
export type VerdictExposure =
  | { readonly proposal: "not-shown" }
  | { readonly proposal: "shown"; readonly shown: readonly number[] };

/** Captured quote returned by CitationSourceView when reviewer optionally highlights text on the page. */
export interface CapturedQuoteSelection {
  readonly sourceId: string;
  readonly sourceSha256?: Sha256Hex | null;
  readonly quote: string;
  readonly locators: CitationLocator;
  readonly ontologyCitation: OntologyCitationWire;
}

/**
 * Verdict event emitted by CitationVerdictBar (and bubbled by CitationValidator) to engram / host app.
 *
 * Binding serialization invariants:
 * 1. Snapshot-on-begin: fieldKey, valueRef, subjectVersion, expectedRevision, replacesHuman, and
 *    judgedRevision MUST be captured when the reviewer begins the verdict interaction so background
 *    refreshes cannot race.
 * 2. Required fieldKey & valueRef (B1): fieldKey MUST equal EntityFieldSlot.slotKey (and stream.slot).
 *    valueRef MUST be non-null with valueRef.revision === intent.judgedRevision on all five per-value
 *    commands (confirm | correct | reject | uncertain | needs-elicitation), and MUST be null ONLY on
 *    unjudged assert (intent.kind === "assert").
 * 3. Blank-string rules (parse.ts:34, 77): rationale and classReasonCode MUST be trimmed and omitted
 *    completely when empty or whitespace-only (NEVER serialized as ""). On needs-elicitation,
 *    intent.question MUST be a trimmed non-empty string (whitespace-only fails closed).
 * 4. Exposure rule (parse.ts:66): confirm / correct / reject MUST set exposure.proposal = "shown"
 *    with exposure.shown containing intent.judgedRevision (and all displayedAiRevisions on supersede);
 *    uncertain and needs-elicitation on a shown proposal also set exposure = { proposal: "shown",
 *    shown: [aiRevision] }. In blind-author mode with no AI proposal shown, assert sets
 *    exposure = { proposal: "not-shown" }.
 * 5. Citations rule (parse.ts:87): citations[] contains ONLY OntologyCitationWire entries with
 *    non-empty trimmed source_file (never null-sourceId placeholders); [] is always valid.
 * 6. Unified target & supersede rule:
 *    - When humanHead === null: all five per-value commands target proposed.valueRef
 *      (valueRef.revision === proposed.aiRevision, replacesHuman: null).
 *    - When humanHead?.kind === "value" (confirm, correct, or assert in review-proposed mode):
 *      follow-up correct or reject MUST target humanHead.selectedValueRef
 *      (revision = humanHead.selectedRevision — which is aiRevision after confirm because
 *      reduce.ts:88-93 never inserts confirm's decision revision d into values, and is
 *      decisionRevision after correct or assert) with replacesHuman = humanHead.decisionRevision.
 *      In blind-author mode, replacing a prior assert emits assert with valueRef: null and
 *      replacesHuman = humanHead.decisionRevision.
 *    - When humanHead?.kind === "veto": ONLY assert (valueRef: null, replacesHuman =
 *      humanHead.decisionRevision) is permitted.
 *    - uncertain and needs-elicitation are permitted ONLY when an open aiRevision exists AND
 *      humanHead === null.
 */
export interface AnnotationVerdictEvent {
  readonly stream: {
    readonly scopeRef: string;
    readonly subjectRef: string; // ValidationEntityItem.entityId
    readonly slot: string;       // EntityFieldSlot.slotKey (MUST equal fieldKey)
  };
  /** REQUIRED per-value field slot key (EntityFieldSlot.slotKey; MUST equal stream.slot). */
  readonly fieldKey: string;
  /**
   * REQUIRED immutable target value reference:
   * - non-null ({ revision === intent.judgedRevision, contentDigest? }) on confirm | correct | reject | uncertain | needs-elicitation;
   * - null ONLY on unjudged assert.
   */
  readonly valueRef: ValueRefWire | null;
  readonly subjectVersion: Sha256Hex;
  readonly expectedRevision: number;
  readonly replacesHuman: number | null;
  /** Canonical schema field path (EntityFieldSlot.fieldPath), written into ontology Value.field. */
  readonly fieldPath: string;
  readonly intent: VerdictIntent;
  /** "ui-thumbs" for 1-tap confirm / reject; "ui-select" for correct / assert / uncertain / needs-elicitation. */
  readonly channel: HumanUiChannel;
  readonly exposure: VerdictExposure;
  /** Optional trimmed non-empty comment (omitted when blank). */
  readonly rationale?: string;
  /** Optional supporting or counter citations (only non-null OntologyCitationWire items; [] valid). */
  readonly citations: readonly OntologyCitationWire[];
  /** Explicit opaque reviewer identifier (never inferred from OS/browser telemetry). */
  readonly actorRef: string;
  /** UTC RFC 3339 millisecond timestamp. */
  readonly recordedAt: UtcInstant;
}
```

#### Canonical "Missing Value" Mapping (`m1`)

In the validator UI, **"missing value"** (judging that the source genuinely has no value for the judged slot) maps **exclusively** to **`correct(value)` with `value: null`** targeting the judged slot's `valueRef` (`{ kind: "correct", judgedRevision, value: null }`, optional `classReasonCode`). There is **no `reject(reason)` alternative** for "missing value":
- Because `reduce.ts:100` enforces `!valuesEqual(target.value, action.value)`, `correct(value: null)` applies whenever the judged slot currently holds a non-null value.
- When the judged slot already holds `value: null` and is genuinely absent, the reviewer uses `confirm` (not `correct(null)`); when the judged slot holds `value: null` and a value IS present in the source, the reviewer uses `correct(value: nonNullString)`; when no prior revision exists (`blind-author` or unproposed slot), absence is authored via `assert(value: null)`.
- `reject(reason)` remains strictly an ontology veto command (e.g. whole-group `groupRole === "presence"` veto or explicit closed-reason veto), never a second encoding of "missing value".

#### Entity-Level Verdict UI Shortcut (`B1`)

Every ontology verdict is strictly per-value (`(scopeRef, entityId, fieldKey)` stream + required `valueRef`); there is **no** entity-level verdict event type. An **entity-level verdict** (e.g. one-tap **Confirm Entity** on a consensus card or **Reject Entity** with a closed `RejectReasonCode`) is a pure DS UI shortcut enabled via `enableEntityShortcut`:
1. On invocation, `CitationVerdictBar` snapshots all eligible slots of `entity.slots` up front and iterates them in deterministic array order (`0 .. entity.slots.length - 1`).
2. It skips any slot with `slot.readOnly === true` and any slot whose `slot.currentState.allowedActions` omits the requested action.
3. On whole-entity **Reject Entity**, whenever a record group defines a `groupRole === "presence"` slot whose `allowedActions` includes `"reject"`, the shortcut emits `reject(reason)` on that `presence` slot and skips its subordinate `groupRole === "member"` slots (avoiding redundant member vetoes under whole-group removal), while still emitting `reject(reason)` on eligible top-level scalar slots.
4. For each remaining eligible slot, it invokes `onVerdict(event)` **once per field** — each event carrying that slot's own `stream`, required `fieldKey`, required `valueRef`, `expectedRevision`, `replacesHuman`, `exposure`, and `citations`.
5. If an `onVerdict(event)` call rejects mid-batch, emission halts immediately and retains remaining unsubmitted slots for retry without re-emitting already-accepted slots.

#### Optimistic Client-Side `SlotVerdictState` Projection (`m4`)

DS never duplicates `E/src/annotation-trust/reduce.ts`. During an offline `file://` session (before running `engram validate --resume`), DS applies this closed 6-row projection `nextSlotVerdictState(prev, event, mode, proposedValue)` when `onVerdict(event)` resolves (let `d = event.expectedRevision + 1`, and let `canCorrect = !slot.readOnly && slot.groupRole !== "presence"`):

| `event.intent.kind` | `revision` & `aiValidation` | `humanHead` | `effectiveValue` & `trust` | `allowedActions` |
|---|---|---|---|---|
| `confirm` | `d`; `aiValidation = "confirmed"` if `judgedRevision === prev.aiRevision` | `{ decisionRevision: d, kind: "value", action: "confirm", selectedRevision: judgedRevision, selectedValueRef: event.valueRef, judgedRevision, value: proposedValue, ..., evaluationRole: "anchored" }` | `proposedValue` / `"trusted"` | `canCorrect ? ["correct", "reject"] : ["reject"]` (re-confirm omitted; `uncertain`/`needs-elicitation` omitted) |
| `correct` | `d`; `aiValidation = "corrected"` if `judgedRevision === prev.aiRevision` | `{ decisionRevision: d, kind: "value", action: "correct", selectedRevision: d, selectedValueRef: { revision: d }, judgedRevision, value: event.intent.value, ..., evaluationRole: "known-error" }` | `event.intent.value` / `"trusted"` | `["correct", "reject"]` |
| `reject` | `d`; `aiValidation = "rejected"` if `judgedRevision === prev.aiRevision` | `{ decisionRevision: d, kind: "veto", action: "reject", selectedRevision: null, selectedValueRef: null, judgedRevision, value: null, rejectReason: event.intent.reason, ..., evaluationRole: "known-error" }` | `null` / `"withheld"` | `["assert"]` (re-rejecting terminal rev is illegal) |
| `assert` | `d`; `prev.aiValidation` unchanged | `{ decisionRevision: d, kind: "value", action: "assert", selectedRevision: d, selectedValueRef: { revision: d }, judgedRevision: null, value: event.intent.value, ..., evaluationRole: null }` | `event.intent.value` / `"trusted"` | `mode === "blind-author" ? ["assert"] : (canCorrect ? ["correct", "reject"] : ["reject"])` |
| `uncertain` | `d`; `aiValidation = "uncertain"` | `null` (`reduce.ts:82–86, 204`) | `null` / `"withheld"` (`reduce.ts:209`) | Unchanged (`prev.allowedActions`) |
| `needs-elicitation` | `d`; `aiValidation = "awaiting-elicitation"` | `null` (`reduce.ts:82–86, 204`) | `null` / `"withheld"` (`reduce.ts:209`) | Unchanged (`prev.allowedActions`) |

### 2.4 Component Props & Events (`CitationSourceView`, `CitationEntityCard`, `CitationVerdictBar`, `CitationValidator`)

All event handlers follow Svelte 5 callback-prop naming (`on*`):

#### 1. `CitationSourceView` (Source Rendering, Matching, Highlighting, Search & Overlay/Thread Modes)

```ts
export type SourceViewMode = "rendered" | "plain-text" | "jsonld";

/** Optional multi-entity thread group for consumers hosting selection-scope citation threads (e.g. Engram Studio). */
export interface CitationSourceGroup {
  readonly id: string;
  readonly label: string;
  readonly sources: readonly FrozenSourceRef[];
  readonly citations: readonly CitationRecord[];
}

export interface CitationSourceViewProps {
  /** Source descriptors for the active entity (keyed by sourceId). */
  readonly sources: readonly FrozenSourceRef[];
  /** Currently displayed sourceId (null when entity has no sources). */
  readonly activeSourceId: string | null;
  /** Lazy offline or live source loader supplied by engram / host app. */
  readonly resolveSource: ResolveSourcePayload;
  /** All citations for the active entity (DS matches & highlights those targeting activeSourceId). */
  readonly citations: readonly CitationRecord[];
  /** Currently selected/scrolled citation ID (DS scrolls highlight into view and pulses badge). */
  readonly activeCitationId: string | null;
  /** Externally hovered/focused citation ID for two-way hover highlight linking. */
  readonly hoveredCitationId?: string | null;
  /** Active display tab for HTML sources (ignored on PDF/markdown). Defaults to "rendered". */
  readonly viewMode?: SourceViewMode;
  /** Enables optional touch-safe text selection banner to capture a quote for CitationVerdictBar. */
  readonly quoteCaptureMode?: boolean;
  /** Optional controlled in-document search query. */
  readonly searchQuery?: string;
  /** Optional overlay/panel header title (e.g. active entity label in Studio central overlay). */
  readonly title?: string;
  /**
   * Optional raw-source link callback ("Ouvrir" in HTTP-hosted viewers such as Engram Studio).
   * MUST be omitted or return null in zero-egress offline HTML dossiers (hides the link).
   */
  readonly sourceHref?: (source: FrozenSourceRef) => string | null;
  /** Optional multi-entity thread groups (e.g. Studio Entité | Sélection thread navigation). */
  readonly groups?: readonly CitationSourceGroup[];
  /** Active group index when `groups` is supplied. */
  readonly activeGroupIndex?: number;
  /** Active thread scope when `groups` is supplied ("entity" = active group only; "selection" = whole thread). */
  readonly scope?: "entity" | "selection";

  // --- Events ---
  readonly onSelectSource?: (sourceId: string) => void;
  readonly onViewModeChange?: (mode: SourceViewMode) => void;
  readonly onSelectCitation?: (citationId: string) => void;
  readonly onHoverCitation?: (citationId: string | null) => void;
  readonly onCaptureQuote?: (selection: CapturedQuoteSelection) => void;
  readonly onCancelQuoteCapture?: () => void;
  /** Optional overlay close callback (renders close button when supplied, e.g. Engram Studio). */
  readonly onClose?: () => void;
  readonly onScopeChange?: (scope: "entity" | "selection") => void;
  readonly onGroupFocusChange?: (groupIndex: number, citationIndex: number) => void;
  /** Diagnostic callback reporting whether DS visually located each citation on the active source. */
  readonly onCitationLocate?: (result: {
    readonly citationId: string;
    readonly status: "located" | "unlocated";
    readonly rangeCount: number;
  }) => void;
}
```

#### 2. `CitationEntityCard` (Entity Header, Grouped Fields, Values & Citation Chips)

```ts
export interface CitationEntityCardProps {
  /** Active entity item supplied by engram's iterator. */
  readonly entity: ValidationEntityItem;
  /** Field schema governing group headings, labels, readOnly flags, and maxValues. */
  readonly fieldSchema: readonly FieldSchemaItem[];
  /** "blind-author" hides all proposed AI values/agreements. */
  readonly mode: ValidationMode;
  /** Currently focused slot key (synchronizes with CitationVerdictBar). */
  readonly activeSlotKey: string | null;
  /** Currently active citation ID (highlights the matching chip). */
  readonly activeCitationId: string | null;
  /** Externally hovered citation ID from CitationSourceView (two-way hover link). */
  readonly hoveredCitationId?: string | null;
  /** Enables "Add missing record" button when current record count < fieldSchema.maxValues. */
  readonly allowAddGroup?: boolean;

  // --- Events ---
  readonly onSelectSlot?: (slotKey: string) => void;
  readonly onJumpToCitation?: (citationId: string, slotKey: string) => void;
  readonly onHoverCitation?: (citationId: string | null) => void;
  readonly onAddGroup?: (fieldName: string) => void;
  readonly onRequestGroupVeto?: (groupKey: string, presenceSlotKey: string) => void;
}
```

#### 3. `CitationVerdictBar` (Ontology Verdict Controls, Reason/Comment & Entity Navigator)

```ts
export interface ValidationQueueCursor {
  readonly index: number;              // 0-based active entity index
  readonly total: number;              // total entities in session (e.g. 120 or 241)
  readonly reviewedCount: number;      // count of entities with all required slots decided
  readonly hasPrev: boolean;
  readonly hasNext: boolean;
  readonly nextUnreviewedIndex: number | null;
}

export type NavigateTarget =
  | { readonly kind: "prev" | "next" | "next-unreviewed" }
  | { readonly kind: "index"; readonly index: number };

export interface CitationVerdictBarProps {
  /** Active entity (carries `entity.slots` used by optional entity-level UI shortcuts). */
  readonly entity: ValidationEntityItem;
  /** Active slot being judged (scalar, record sub-field, record __presence, or readOnly audit slot). */
  readonly slot: EntityFieldSlot;
  /** Optional override slot list for entity-level shortcuts (defaults to `entity.slots`). */
  readonly slots?: readonly EntityFieldSlot[];
  /** Enables entity-level UI shortcut actions (Confirm Entity / Reject Entity) emitting one event per eligible field (§2.3). */
  readonly enableEntityShortcut?: boolean;
  /** Schema definition for slot.fieldName (provides enumValues, readOnly, label). */
  readonly fieldSchemaItem: FieldSchemaItem;
  readonly mode: ValidationMode;
  readonly ontology: AnnotationOntologyContext;
  /** Closed rejection reasons rendered in reject / correct controls. */
  readonly rejectReasons: readonly RejectReasonOption[];
  /** Explicit opaque reviewer identifier. */
  readonly actorRef: string;
  /** Optional quote captured from CitationSourceView to attach to correct / assert / reject. */
  readonly capturedQuote?: CapturedQuoteSelection | null;
  /** Optional queue cursor for integrated Prev / i of N / Next / Next-unreviewed navigation. */
  readonly cursor?: ValidationQueueCursor;
  readonly disabled?: boolean;

  // --- Events ---
  /** Emits one complete, ontology-compliant verdict event per judged slot (including entity-level shortcut fan-out); rejection keeps unsaved draft for retry. */
  readonly onVerdict: (event: AnnotationVerdictEvent) => void | Promise<void>;
  /** Requests CitationSourceView to enter optional quote-capture mode for this slot. */
  readonly onRequestQuoteCapture?: (slotKey: string) => void;
  /** Clears an attached capturedQuote draft. */
  readonly onClearCapturedQuote?: () => void;
  readonly onNavigate?: (target: NavigateTarget) => void;
}
```

#### 4. `CitationValidator` (Top-Level DS Orchestrator, `m4`)

```ts
export interface CitationValidatorProps {
  /** Lazy pull-based queue driver supplied by engram (supply either `iterator` OR controlled `entity` + `cursor`). */
  readonly iterator?: ValidationIterator;
  /** Controlled active entity when not using `iterator`. */
  readonly entity?: ValidationEntityItem;
  /** Controlled queue cursor when not using `iterator`. */
  readonly cursor?: ValidationQueueCursor;
  /** Lazy offline/live source loader forwarded to CitationSourceView. */
  readonly resolveSource: ResolveSourcePayload;
  /** Field schema governing group headings, labels, readOnly flags, enumValues, and maxValues. */
  readonly fieldSchema: readonly FieldSchemaItem[];
  /** Shared annotation ontology context attached to emitted verdict events. */
  readonly ontology: AnnotationOntologyContext;
  /** Closed rejection reasons rendered in CitationVerdictBar. */
  readonly rejectReasons: readonly RejectReasonOption[];
  /** Workflow mode governing D2 B exposure semantics ("blind-author" hides all AI proposals). */
  readonly mode: ValidationMode;
  /** Explicit opaque reviewer identifier. */
  readonly actorRef: string;
  /** Whether submitting a verdict automatically advances to the next slot/entity. Defaults to `false`. */
  readonly autoAdvance?: boolean;
  /** Enables entity-level UI shortcut controls on CitationVerdictBar (emitting one event per eligible field). */
  readonly enableEntityShortcut?: boolean;
  /** Optional raw-source link resolver forwarded to CitationSourceView (omit/return null for zero-egress offline HTML). */
  readonly sourceHref?: (source: FrozenSourceRef) => string | null;
  /** Optional theme override ("auto" | "light" | "dark"). */
  readonly theme?: "auto" | "light" | "dark";
  readonly disabled?: boolean;

  // --- Events ---
  /** Emits one ontology-compliant per-value verdict event; rejection preserves unsaved draft for retry. */
  readonly onVerdict: (event: AnnotationVerdictEvent) => void | Promise<void>;
  /** Exports the session's VerdictLedgerWire (containing `events[]` in DS's standalone offline shell). */
  readonly onExportVerdicts?: (ledger: VerdictLedgerWire) => void | Promise<void>;
  /** Controlled navigation callback (used alongside controlled `entity` + `cursor`). */
  readonly onNavigate?: (target: NavigateTarget) => void;
  readonly onAddGroup?: (entityId: string, fieldName: string) => void;
}
```

#### 5. Queue Iterator & Offline Single-File Bundle Handoff (`ValidationIterator` & `CitationValidatorBundle`)

To handle 240+ entities cleanly on mobile without loading every frozen source into memory at once, engram provides both a **pull-based iterator interface** (for live Svelte apps) and a **self-contained offline bundle contract** (for standalone offline HTML dossiers assembled by `engram validate`):

```ts
export interface ValidationItemSummary {
  readonly index: number;
  readonly entityId: string;
  readonly displayLabel: string;
  readonly partition?: string;
  readonly priorityTag?: string;
  readonly decidedSlots: number;
  readonly totalSlots: number;
}

/** Lazy pull-based iterator implemented by engram for the DS CitationValidator orchestrator. */
export interface ValidationIterator {
  readonly total: number;
  getCursor(): ValidationQueueCursor;
  getItem(index: number, signal?: AbortSignal): Promise<ValidationEntityItem> | ValidationEntityItem;
  listSummaries?(): Promise<readonly ValidationItemSummary[]> | readonly ValidationItemSummary[];
  prefetch?(index: number): void;
}

/**
 * Self-contained offline manifest island injected by engram into DS's standalone HTML shell:
 *   <script type="application/json" id="engram-cv-manifest">...</script>
 * Paired with an optional gzip-6 base64 bulk payload island when entities/sources are externalized:
 *   <script type="application/octet-stream" id="engram-cv-payload" data-encoding="gzip+base64">...</script>
 */
export interface CitationValidatorBundleManifest {
  readonly schema: "engram.citation-validator.bundle/v1";
  /** SHA-256 over RFC 8785 canonical bytes of { profile, mode, partitionScope, ontology, fieldSchema, sources, entities }. */
  readonly bundleDigest: Sha256Hex;
  /** Latest scoped capture instant in UTC milliseconds, or 1970-01-01T00:00:00.000Z when none is available (§3.2). */
  readonly createdAt: UtcInstant;
  readonly profile: {
    readonly id: string;
    readonly version: string;
    readonly label: string;
  };
  readonly mode: ValidationMode;
  readonly partitionScope: string; // opaque corpus partition label, e.g. "split-a" | "split-b" | "all" | "unsplit"
  readonly ontology: AnnotationOntologyContext;
  readonly fieldSchema: readonly FieldSchemaItem[];
  readonly rejectReasons: readonly RejectReasonOption[];
  readonly defaultAuthorRef?: string;
  readonly theme?: "auto" | "light" | "dark";
  /** External gzip+base64 island reference for HTML. Standalone --out-bundle JSON inlines the complete payload. */
  readonly payloadRef?: {
    readonly islandId: "engram-cv-payload";
    readonly encoding: "gzip+base64";
    readonly compressedBytes: number;
    readonly uncompressedSha256: Sha256Hex;
  };
  /** Inline payload fields (present iff payloadRef is omitted); sources keyed by FrozenSourceRef.sourceId. */
  readonly sources?: Readonly<Record<string, FrozenSourcePayload>>;
  readonly entities?: readonly ValidationEntityItem[];
  /** Committed revision 1..k ontology streams (initial AI revision 1 plus any resumed human revisions). */
  readonly streams?: readonly SerializedOntologyStreamWire[];
}

export interface CitationValidatorBulkPayload {
  readonly schema: "engram.citation-validator.payload/v1";
  readonly bundleDigest: Sha256Hex; // MUST match manifest.bundleDigest
  /** Frozen source payloads keyed by FrozenSourceRef.sourceId (equal to 64-hex sha256 in `engram validate` bundles). */
  readonly sources: Readonly<Record<string, FrozenSourcePayload>>;
  readonly entities: readonly ValidationEntityItem[];
  /** Committed revision 1..k ontology streams (initial AI revision 1 plus any resumed human revisions). */
  readonly streams: readonly SerializedOntologyStreamWire[];
}

export interface SerializedOntologyStreamWire {
  readonly stream: { readonly scopeRef: string; readonly subjectRef: string; readonly slot: string };
  readonly subjectVersion: Sha256Hex;
  readonly partition?: string;
  /** Committed revision 1..N Entry records conforming to engram:annotation-trust-feedback@0.2.3. */
  readonly entries: readonly Record<string, unknown>[];
}

/**
 * Verdict ledger exported by DS's standalone offline shell and consumed by engram (--resume / export / verify).
 *
 * Purity & zero-crypto split (B1):
 * - DS's standalone offline shell writes `events[]` (ordered AnnotationVerdictEvent records emitted during
 *   the session) and MAY omit `streams` and `verdictsDigest` — zero browser-side JCS/SHA-256/Entry sealing.
 * - `export` and `verify` require the originating `--bundle <bundle.json>`. Its validated `streams[]`
 *   supply the base revisions and its `entities[].slots[]` include untouched slots and packets.
 *   Missing base data or a digest mismatch causes `export` and `verify` to exit 2.
 * - Engram's E3b `sealEntry` appends `events[]` in order to the base, including on `--resume` (§5.1).
 *   Canonical verdicts.json carries sealed `streams[]` and `verdictsDigest` (§4.3 Artifact 1).
 * - At least one of `events` or `streams` MUST be present (otherwise fail closed).
 */
export interface VerdictLedgerWire {
  readonly schema: "engram.citation-validator.verdicts/v1";
  readonly bundleDigest: Sha256Hex;
  readonly authorRef: string;
  readonly partitionScope: string;
  readonly profile: { readonly id: string; readonly version: string };
  readonly ontology: {
    readonly profileId: "annotation-trust-feedback";
    readonly profileVersion: "0.2.3";
    readonly templateDigestSha256: `sha256:${string}`;
  };
  /** Chronological per-value verdict events exported directly by DS's standalone offline shell (zero Entry sealing in DS). */
  readonly events?: readonly AnnotationVerdictEvent[];
  /** Sealed ontology streams (optional on raw DS offline export; REQUIRED on engram-sealed canonical verdicts.json). */
  readonly streams?: readonly SerializedOntologyStreamWire[];
  /** SHA-256 over RFC 8785 canonical streams[] (optional on raw DS offline export; REQUIRED on engram-sealed verdicts.json). */
  readonly verdictsDigest?: Sha256Hex;
}
```

### 2.5 Self-Contained Synthetic Contract Example (Domain-Neutral)

All identifiers, digests, and text below are strictly synthetic and domain-neutral:

```json
{
  "entity": {
    "entityId": "item-synth-001",
    "displayLabel": "Item 001 / 010",
    "subtitle": "Public Register Record",
    "subjectVersion": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "sourceStatus": "ok",
    "priorityTag": "majority",
    "sources": [
      {
        "sourceId": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "modality": "html",
        "displayLabel": "Document 1 (sha256:bbbbbbbb)",
        "rawBytes": 4210,
        "httpStatus": 200,
        "capturedAt": "2026-11-28T10:00:00.000Z",
        "truncated": false,
        "provenance": {
          "sourceFile": "snapshots/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.html",
          "docSha": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
        }
      }
    ],
    "slots": [
      {
        "slotKey": "record[0].__presence",
        "groupKey": "record[0]",
        "groupRole": "presence",
        "fieldName": "record",
        "subFieldName": null,
        "fieldPath": "record",
        "label": "Record 1 presence",
        "proposed": {
          "aiRevision": 1,
          "valueRef": {
            "revision": 1,
            "contentDigest": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
          },
          "value": "present",
          "ambiguous": false
        },
        "citations": [],
        "currentState": {
          "revision": 1,
          "subjectVersion": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "aiRevision": 1,
          "aiValidation": "unreviewed",
          "displayedAiRevisions": [1],
          "humanHead": null,
          "effectiveValue": "present",
          "trust": "provisional",
          "stale": false,
          "allowedActions": ["confirm", "reject", "uncertain", "needs-elicitation"]
        }
      },
      {
        "slotKey": "record[0].line1",
        "groupKey": "record[0]",
        "groupRole": "member",
        "fieldName": "record",
        "subFieldName": "line1",
        "fieldPath": "record.line1",
        "label": "Primary line",
        "proposed": {
          "aiRevision": 1,
          "valueRef": {
            "revision": 1,
            "contentDigest": "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"
          },
          "value": "100 Rue Erreur",
          "ambiguous": false
        },
        "citations": [
          {
            "citationId": "cit:bbbbbbbb:001",
            "sourceId": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            "sourceSha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            "quote": "100 Rue Synthétique",
            "locators": {
              "prefix": "Correspondence: ",
              "suffix": ", Ville-Exemple",
              "textSpan": [142, 161]
            },
            "groundingStatus": "exact",
            "confidence": "EXTRACTED",
            "badgeLabel": "[1]",
            "ontologyCitation": {
              "source_file": "snapshots/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.html",
              "docSha": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
              "modality": "html",
              "quote": "100 Rue Synthétique",
              "quoteSpan": [142, 161],
              "confidence": "EXTRACTED"
            }
          }
        ],
        "currentState": {
          "revision": 1,
          "subjectVersion": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
          "aiRevision": 1,
          "aiValidation": "unreviewed",
          "displayedAiRevisions": [1],
          "humanHead": null,
          "effectiveValue": "100 Rue Erreur",
          "trust": "provisional",
          "stale": false,
          "allowedActions": ["confirm", "correct", "reject", "uncertain", "needs-elicitation"]
        }
      }
    ]
  },
  "emittedVerdictEvent": {
    "stream": {
      "scopeRef": "local:citation-validator:generic-register",
      "subjectRef": "item-synth-001",
      "slot": "record[0].line1"
    },
    "fieldKey": "record[0].line1",
    "valueRef": {
      "revision": 1,
      "contentDigest": "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"
    },
    "subjectVersion": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    "expectedRevision": 1,
    "replacesHuman": null,
    "fieldPath": "record.line1",
    "intent": {
      "kind": "correct",
      "judgedRevision": 1,
      "value": "100 Rue Synthétique",
      "classReasonCode": "contradicted"
    },
    "channel": "ui-select",
    "exposure": { "proposal": "shown", "shown": [1] },
    "rationale": "Matches verbatim footer text",
    "citations": [
      {
        "source_file": "snapshots/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.html",
        "docSha": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
        "modality": "html",
        "quote": "100 Rue Synthétique",
        "quoteSpan": [142, 161],
        "confidence": "EXTRACTED"
      }
    ],
    "actorRef": "reviewer:owner",
    "recordedAt": "2026-11-29T14:05:12.000Z"
  }
}
```

---

## 3. Engram Data Pipeline & First Profile (`startup-address`)

### 3.1 Frozen-Source Preparation, Provenance & Data-Side Grounding (`E4a`–`E4c`)

Engram prepares every frozen source and verifies data-side grounding deterministically at bundle build time — with **zero DOM offset calculation (`domAnchors` removed; DS `CitationSourceView` owns all visual DOM/PDF highlighting)**, **zero mid-page truncation**, and **zero inline `style` attributes**:

1. **Snapshot integrity check (`E4b`):** For each referenced `sha256`, read `snapshots/<sha256>.html`, compute `sha256Hex(rawBytes)`, and exit `2` if actual digest ≠ referenced `sha256` (fail closed on corrupt captures). If a `sha256` file is missing on disk, emit `groundingStatus: "missing-snapshot"`, `ontologyCitation: null`, and preserve the raw `quote` for inspection.
2. **Shared `parse5` HTML projection & strict allowlist preparation (`src/scrap/html-snapshot.ts` + `src/citation-validator/sanitize.ts`, Lot `E4a`) — NO mid-page truncation:**
   - **Single decode & BOM rule:** `projectHtmlSnapshot(rawBytes: Uint8Array)` (portable `Uint8Array` + `TextDecoder`/`TextEncoder`, zero `node:fs` or `Buffer`) decodes once via `new TextDecoder("utf-8", { fatal: false, ignoreBOM: false }).decode(rawBytes)` — stripping at most one leading UTF-8 BOM (`EF BB BF` at byte `0`), preserving any second leading or interior `U+FEFF` verbatim in `decoded`, and replacing malformed UTF-8 bytes with `U+FFFD` — then parses once via `parse5@7.3.0` `parse(decoded, { scriptingEnabled: true, sourceCodeLocationInfo: true })` (data AST only; zero execution or network I/O). `sanitizeHtml(input: Uint8Array | string)` passes `Uint8Array` straight through and UTF-8-encodes a `string` once at entry; `packetPrompt` reads raw `Uint8Array` bytes via `readFileSync(snapshotPath)`. `E4b` verifies `sha256Hex(rawBytes)` on untouched bytes before BOM handling.
   - **Step 2a (Verbatim JSON-LD extraction):** Walk `childNodes` of the `scriptingEnabled: true` AST without descending into `<template>` `node.content`. Inspect only actual `script` elements in the HTML namespace (`http://www.w3.org/1999/xhtml`), descending through `<svg>`/`<math>` to reach HTML integration points (`svg > foreignObject`, `math > annotation-xml` with HTML/XHTML encoding) while ignoring foreign-namespace scripts. Match the parsed `type` attribute’s ASCII-lowercased, whitespace-trimmed MIME essence before `;` against `application/ld+json`. Printed `<script>` text in `#text`, comments, `<plaintext>`, `<xmp>`, `<noembed>`, `<noframes>`, and `<noscript>` yields zero blocks. Sort qualifying scripts by `sourceCodeLocation.startOffset` and slice `decoded` from `startTag.endOffset` to `endTag.startOffset`, or `decoded.length` for EOF-terminated scripts without `</script>`, preserving empty `""` blocks, duplicates, padding whitespace, CRLFs, and interior `U+FEFF` verbatim.
   - **Step 2b (`plainText` shared projection & deliberate capture differences):** Both `packetPrompt` and `sanitizeHtml` share `projectHtmlSnapshot(rawBytes).plainText` (`HTML_PLAIN_TEXT_PROJECTION = { name: "engram.html.plainText", version: "1" }`), strictly distinct from `jsonLdBlocks[]`. Compared with `extract.ts:38`’s regex `textOf`, `plainText` deliberately decodes HTML5 character references (including non-HTML-4.01 names such as `&commat;`/`&period;` and legacy semicolonless references such as `&amp`/`&copy`, whereas `decodeHtmlEntitiesOnce` on stored claims requires semicolon-terminated HTML 4.01/`&apos;`/numeric forms), keeps adjacent inline element siblings joined without inserting spaces (`<span>100 King St W</span><span>Toronto, ON</span>` → `100 King St WToronto, ON`, `<label>City</label><span>Paris</span>` → `CityParis`, `<wbr>` → `""`), and drops text inside `svg`/`math` (including `foreignObject`/`annotation-xml`), `template`, `iframe`/`frame`/`object`/`embed`/`video`/`audio`/`canvas` fallbacks, and HTML/conditional comments. Before merging `E4a`, the custodian runs an offline aggregate comparison on the 532 frozen Lot B snapshots (never run by Vitest, CI, or the lot gate; zero entity IDs, URLs, addresses, or quotes per §5.3 item 3) verifying `empty_after_projection_count === 0` and recording sign-off on `shrink_gt_10pct_count` and `newly_unverified_quote_count` (`{ inline_adjacency, dropped_subtree, entity_decoder_gap }`). `scrap import` recomputes `prompt_sha256` from `packetPrompt`, so pre-`E4a` prompts whose page text changes must be re-prompted.
   - **Step 2c (Closed element, boundary & `sanitizedHtml` table):** Walk `#document` in repaired tree order for `plainText` (emitting `" "` before/after every `Boundary = yes` node, then collapsing `/\s+/g` to `" "` and `.trim()`), and walk the first `<body>` child of `<html>` (including parser-inserted `<tbody>`) for `sanitizedHtml` (`HTML_SANITIZED_PROJECTION = { name: "engram.html.sanitized", version: "1" }`); a document without `<body>` (e.g. `<frameset>`) yields `sanitizedHtml: ""`. Closed 9-row node table:
     1. *Document/section roots* (`html`, `head`, `body`, `frameset`): kept + boundary in `plainText`; `html`/`head` outside `<body>` omitted (head `<noframes>` contributes to `plainText` only), `body` serialized without wrapper tag, stray inner root/frameset unwrapped with single-space boundary.
     2. *Retained block, list, table & `<br>`* (`address`, `article`, `aside`, `blockquote`, `br`, `caption`, `dd`, `div`, `dl`, `dt`, `footer`, `h1`–`h6`, `header`, `li`, `main`, `nav`, `ol`, `p`, `pre`, `section`, `table`, `tbody`, `td`, `tfoot`, `th`, `thead`, `tr`, `ul`): kept + boundary in `plainText`; retained with validated `ALLOWED_HTML_ATTRS` (`<br>` void).
     3. *Retained inline phrasing & `<a>`* (`b`, `code`, `em`, `i`, `small`, `span`, `strong`, `a`): kept, no boundary; retained (`a` rewritten to `<span data-inert-link="true">` plus validated `lang`/`dir`).
     4. *Unwrapped body block wrappers* (`center`, `details`, `dialog`, `dir`, `fieldset`, `figcaption`, `figure`, `hgroup`, `legend`, `listing`, `menu`, `noembed`, `noframes`, `plaintext`, `search`, `summary`, `xmp`): kept + boundary in `plainText`; wrapped as zero-attribute `<div>…</div>`.
     5. *Unwrapped `<form>`* (`form`): kept + boundary in `plainText`; unwrapped with single-space boundary around children (no `<form>`/`<div>` wrapper).
     6. *Title, `<noscript>` & prose-kept controls* (`title`, `noscript`, `button`, `option`, `optgroup`, `select`, `textarea`, `output`): kept + boundary in `plainText` (never `input[value]`/`placeholder`; outer `<noscript>` `#text` re-parsed once via `parseFragment(raw, { scriptingEnabled: false })` and walked with this exact closed table and zero `jsonLdBlocks` collection, without re-parsing nested `<noscript>`); single-space boundary (`" "`) with subtree omitted in `sanitizedHtml` (`displayed: false`).
     7. *Void rule, stripped controls & embedded/media subtrees* (`hr`, `input`, `img`, `area`, `datalist`, `svg`, `math`, `iframe`, `frame`, `object`, `embed`, `video`, `audio`, `picture`, `canvas`): entire subtree dropped + boundary in `plainText`; single-space boundary (`" "`) with subtree omitted in `sanitizedHtml`.
     8. *Non-visual, metadata, `<wbr>` & comments* (`script`, `style`, `template` skipping `node.content`, `meta`, `link`, `base`, `source`, `track`, `param`, `wbr`, `#comment`, `#documentType`): dropped, no boundary; stripped (`""`).
     9. *All other HTML elements* (`label`, `sub`, `sup`, `u`, `s`, `mark`, `q`, `cite`, `abbr`, `time`, `kbd`, `samp`, `var`, `dfn`, `data`, `bdi`, `bdo`, `ruby`, `rt`, `rp`, `font`, `colgroup`, `col`, custom elements): kept, no boundary; unwrapped inline with no tag and no added space.
     In `sanitizedHtml`, track a pending space across inline text so single-space boundaries separate inline neighbours without injecting spaces at container/block edges (reset on every retained block/`<div>`/`<br>` open/close tag and at end; flush `" "` once before the next `#text` or retained inline element carrying non-empty text unless adjacent text is already ASCII whitespace). Escape text nodes once (`&`, `<`, `>`) and attribute values once (`&`, `"`, `<`, `>`).
   - **Step 2d (Strict closed attribute allowlist & value grammar):** Keep **ONLY**:
     ```ts
     export const ALLOWED_HTML_ATTRS = [
       "colspan", "rowspan", "headers", "scope", "lang", "dir", "data-inert-link",
     ] as const;
     ```
     Always drop any page-supplied `data-inert-link` attribute and emit `data-inert-link="true"` solely when rewriting `<a>` to `<span>`. Trim ASCII whitespace and retain an allowlisted attribute only when its element and value match: `colspan` on `td`/`th` (`/^[1-9][0-9]{0,2}$/`), `rowspan` on `td`/`th` (`/^(?:0|[1-9][0-9]{0,3})$/`), `scope` on `th` (ASCII-lowercased in `{"row","col","rowgroup","colgroup"}`), `headers` on `td`/`th` (`/^[A-Za-z0-9_.:-]+(?:\s+[A-Za-z0-9_.:-]+)*$/`, length `≤ 256`, internal whitespace collapsed to `" "`), `dir` on any retained element or rewritten `<a>` (ASCII-lowercased in `{"ltr","rtl","auto"}`), and `lang` on any retained element or rewritten `<a>` (`/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/`, length `≤ 35`). Strip **ALL other attributes unconditionally** — including **every `style` attribute**, `class`, `id`, `href`, `src`, `srcset`, `poster`, `background`, `xlink:href`, `ping`, `formaction`, `action`, `aria-*`, `data-*` (except synthetic `data-inert-link`), and all `on*` event attributes.
   - **Step 2e (Zero mid-page truncation & deterministic vectors):** `E4a` returns `{ sanitizedHtml, plainText, jsonLdBlocks, truncated: false }` (`E4c` owns any post-grounding tail cap) and pins deterministic cross-repo vectors in `tests/fixtures/citation-validator/html-projection.v1.json`.
3. **Data-side grounding, direct capture provenance & locator hints (`resolve.ts`, Lot `E4b` — zero viewer code):**
   - For direct frozen HTML captures, populate `provenance = { sourceFile: "snapshots/<sha256>.html", docSha: sha256 }`.
   - **Data-side grounding verification (text/JSON-LD only — zero DOM traversal):**
     - **Pass 1 (Exact):** literal substring match in `plainText` → `groundingStatus: "exact"`, recording `locators.textSpan` (`[start, end)` in `plainText`) plus ~24-char `locators.prefix` / `locators.suffix` context strings (enabling DS's `CitationSourceView` to disambiguate short 1–2 word values).
     - **Pass 2 (Whitespace & single-pass claim entity normalization):** match against pre-decoded `plainText` without running `decodeHtmlEntitiesOnce` a second time on `plainText`, via `quoteMatchesPredecoded` (`E/src/scrap/quote-match.ts`: fold `U+00A0` and `/\s+/g` to `" "` on `plainText`, test whitespace-folded `quote` first, then fall back once to `decodeHtmlEntitiesOnce(quote)`) and a reverse offset map back to `plainText` (matching DS §2.4’s HTML span normalization rather than accent/case folding) → `groundingStatus: "normalized"`, recording `textSpan` and `prefix`/`suffix`.
     - **Pass 3 (JSON-LD):** if absent from `plainText`, search `jsonLdBlocks[]` (exact then whitespace-normalized) → `groundingStatus: "jsonld"`, recording `locators.jsonLd = { blockIndex, start, end }`.
     - **Pass 4 (Elided quotes):** if `quote` contains ellipsis markers (`…`, `[…]`, `[...]`, `...`, such as quotes produced by `E/src/source-grounding.ts:309–310`), strip markers and verify non-trivial segments against `plainText` via `verifyVerbatim` / normalized matching → `groundingStatus: "elided"`, recording the first segment's `textSpan` + `prefix`/`suffix` while leaving full multi-segment visual highlighting to DS's `CitationSourceView`.
     - **Pass 5 (Unverified):** if still unmatched (e.g. `reason: "unverified_quote"` in `E/src/scrap/extract.ts:214`), record `groundingStatus: "unverified"` with empty locators so DS renders an explicit ungrounded indicator without dropping the claim.
   - **EN-L2 deduplication & `ontologyCitation` guard:** Multiple annotators citing the same `(docSha, quoteSpan|excerpt)` collapse deterministically via `extractionCitationKey` (`E/src/citations.ts:134–170`), retaining per-run attribution in `proposed.agreement`. On grounded frozen captures, `E4b` sets `sourceId = sha256` (and `sourceSha256 = sha256`); whenever `sourceId === null` (`sourceSha256 === null`), `ontologyCitation` MUST be `null` (never emitted with a blank `source_file`).

4. **Post-grounding options (`E4c`)**
   - **Optional safety tail-cap (`--max-snapshot-bytes <bytes>`):** Omitted by default (`truncated: false`). Refused with exit `2` in `--mode blind-author`. When explicitly supplied in `review-proposed` mode (minimum `131072` bytes), applied strictly after Pass 1–5 as a tail cap on a Unicode code-point boundary beyond the last grounded `textSpan` end offset and sets `truncated: true`.
   - For hosts supplying converted provenance (e.g. PDF → markdown), map `ConvertedOrigin` (`E/src/converted-provenance.ts:50–57`) to `FrozenSourceRef.provenance`. Emit `originalRef` only when the original has a bundle-relative locator. The `startup-address` CLI reads direct HTML captures.

### 3.2 First Profile: `startup-address` (240 Golden Groups / 241 Packets)

The `startup-address` profile adapts Lot B artifacts into the generic §2 `CitationValidatorBundleManifest` + `CitationValidatorBulkPayload`:

- **Inputs accepted:**
  1. `--capture <dir>`: frozen capture directory containing `state.jsonl` (233 HTML packets; `T/tools/lotb/golden/draw.mjs:1090, 1258`) and `snapshots/<sha256>.html` (`E/src/scrap/capture.ts:156, 187`).
  2. `--terminal-audit <jsonl>` (optional with `--golden`; required for full 120 / 241 coverage with `--results` or `--mode blind-author`): loads the 8 `S3_TERM_*` terminal-audit packets (`4` in `eval`, `4` in `sealed`) from either `pass1/terminal-audit.jsonl` (`status`, `draw.mjs:1193`) or `custody/terminal-audit.jsonl` (`capture_status`, `draw.mjs:1159`). The parser accepts `row.capture_status ?? row.status`, validates against `ScrapStatus`, and strips any `stratum_id` before constructing entities. When `--golden` is provided without `--terminal-audit`, terminal-audit entities are auto-materialized directly from golden rows where `primary.status === "terminal_audit"` (`sourceStatus = primary.reason`, `T/tools/lotb/golden/layer2.mjs:1999`, `sources = []`).
  3. `--mission <file>`: parsed via `loadMission` (`E/src/scrap/extract.ts:125–135`), e.g. `T/tools/lotb/mission.golden.json`.
  4. **Synthetic read-only `capture.__terminal_audit` schema item (M1):** `mission.golden.json:6–47` declares only `office` and `overflow_canadian_offices`. The `startup-address` profile deterministically appends one synthetic read-only schema item to `bundle.fieldSchema`:
     ```ts
     {
       name: "capture.__terminal_audit",
       kind: "scalar",
       maxValues: 1,
       label: "Terminal capture audit status",
       readOnly: true,
     }
     ```
     Appending it deterministically for the profile keeps `ontology.fieldSchemaPin` invariant across `eval`, `sealed`, `all`, and partial/synthetic slices (so `--resume` never fails `eligible()` pin checks across slices), while `mission.digest` (`E/src/scrap/extract.ts:134`) remains computed strictly over raw `mission.json` bytes for `converge-golden` and `score.mjs` compatibility.
  5. **Proposed values source (mutually exclusive; omit both for `--mode blind-author`):**
     - `--results <results.ndjson>`: single-run `engram scrap extract` / `scrap import` output (`E/src/scrap/extract.ts:194–244, 399–406`).
     - `--golden <layer2-golden.ndjson>`: Layer-2 converged golden output (`T/tools/lotb/golden/layer2.mjs:1460–1521`), projecting each office's `fields[sub]` (`value`, `label`, `cross_family`, `votes`, `member_quotes`) + `overflow` + `primary` + `snapshot_sha256s`. When `member_quotes` lacks `attribution.snapshot_sha256`, the adapter resolves each quote across `snapshot_sha256s` via `quoteMatches`.
- **Frozen timestamps:** After half selection, normalize each included packet’s `captured_at` from its capture or terminal-audit record to UTC millisecond precision. An absent timestamp (e.g. a golden-only audit packet) uses `1970-01-01T00:00:00.000Z` as an unknown-time sentinel. Reject a malformed timestamp. Initial AI `recordedAt` uses the packet’s instant. Manifest `createdAt` is the latest available capture instant, or the sentinel if none exist. Neither reads the wall clock.
- **Exact `AI` `pipeline` provenance construction (`E/src/annotation-trust/parse.ts:44–46`, `SPEC_ONTOLOGY_ANNOTATION_TRUST_AND_FEEDBACK.md:85`):**
  The revision-1 AI envelope and digest preimages are specified in §4.2. Its actor satisfies `parseEntry`'s closed `actor.pipeline` schema (`kind: "ai"`, `actorRef`, `model`, `channel: "pipeline"`, own property `modelVersion: string | null`, 64-hex `promptDigest`, `runRef`, optional `effort`, `promptId`, `inputDigest`):
  - **From `--results <results.ndjson>`:**
    - `model`: `row.mesh?.model ?? row.model_declared ?? flags.modelLabel` (exit `2` if none available).
    - `modelVersion`: `row.mesh ? `${row.mesh.provider}/${row.mesh.model}` : null`.
    - `actorRef`: `"pipeline:engram-scrap:" + model`.
    - `promptDigest`: `sha256Hex(buildPrompt(mission, names, ""))` (`E/src/scrap/extract.ts:70–83`).
    - `promptId`: `"mission:" + mission.digest.slice(0, 16)` (`extract.ts:134`).
    - `runRef`: `flags.runRef ?? ("results:sha256:" + sha256Hex(rawResultsBytes).slice(0, 16))`.
    - `effort`: `row.effort_declared` (omitted if absent); `inputDigest`: `entity.subjectVersion`.
    - Sets `ambiguous: true` on `fields === null` failure rows or sub-fields carrying `reason: "unverified_quote"`.
  - **From `--golden <layer2-golden.ndjson>` (converged pipeline actor convention):**
    - Revision 1 records ONE converged Layer-2 AI `assert` (`model: "layer2-converge(" + record.runs.join("+") + ")"`, or `"layer2-terminal-audit"` when `record.runs.length === 0`; `modelVersion: null`; `actorRef: "pipeline:layer2-converge"`; `promptDigest: sha256Hex(buildPrompt(mission, names, ""))`; `promptId: "mission:" + mission.digest.slice(0, 16)`; `runRef: "layer2:sha256:" + sha256Hex(rawGoldenBytes).slice(0, 16)`; `inputDigest: entity.subjectVersion`).
    - Sets `ambiguous: true` whenever `field.label ∈ {"unresolved", "disputed_correlated"}` or `office.retained === false`, so `reduceEntries` (`E/src/annotation-trust/reduce.ts:69–71, 206`) holds `ai.validation = "uncertain"` and `trust = "withheld"` until human adjudication.
- **Explicit slot generation (`office[i].__presence` on EVERY office — M1):**
  - **Every proposed office `office[i]`** (`i = 0..k-1`, up to `max_values = 3`) emits:
    1. An explicit presence slot `office[i].__presence` (`groupKey: "office[i]"`, `groupRole: "presence"`, `fieldName: "office"`, `subFieldName: null`, `fieldPath: "office"`, `proposed.value = "present"`) carrying a committed revision-1 AI `assert` entry (`{ kind: "field", schema: fieldSchemaPin, field: "office", value: "present" }`, with `ambiguous: true` if `office.retained === false`). This guarantees whole-office `reject` (`{ kind: "reject", judged: 1, reason }`) always targets an existing `open` `ValueAt` revision in `reduceEntries` (`E/src/annotation-trust/reduce.ts:54–59, 109–120`).
    2. The 7 sub-field slots `office[i].street`, `office[i].unit`, `office[i].city`, `office[i].province`, `office[i].postal_code`, `office[i].country`, `office[i].office_role` (`groupKey: "office[i]"`, `groupRole: "member"`).
  - **Packets with `offices: []`** (HTML zero-address strata `S2_*` or abstention strata `S3_SNAP_*`) emit an explicit `office[0].__presence` slot (`groupKey: "office[0]"`, `groupRole: "presence"`, `fieldPath: "office"`, `proposed.value = null` with revision-1 AI `assert` `{ kind: "field", schema: fieldSchemaPin, field: "office", value: null }` in `review-proposed` mode, or `proposed: null` in `blind-author` mode) so the reviewer can confirm genuine absence in one tap OR trigger `onAddGroup("office")` to author unproposed `office[0].*` slots.
  - **Scalar overflow slot:** `overflow_canadian_offices` (`groupKey: null`, `fieldPath: "overflow_canadian_offices"`).
  - **Terminal-audit packets (`S3_TERM_*`, `sources: []`, `sourceStatus !== "ok"`):** emit one read-only slot `capture.__terminal_audit` (`groupKey: null`, `fieldName: "capture.__terminal_audit"`, `fieldPath: "capture.__terminal_audit"`, `readOnly: true`, `proposed.value = captureStatus` with revision-1 AI `assert` in `review-proposed`, `proposed: null` in `blind-author`).
- **Half-map scoping & 29/11 sealed-half custody lock (tightened per m1):**
  - `--half-map <json>` requires `--half <eval|sealed|all>` (exit `2` if omitted, matching `T/tools/lotb/golden/score.mjs:1694–1696`).
  - `--half eval`: selects strictly the **120 `eval` member packets** (116 HTML + 4 terminal-audit). Every `sealed` packet and every snapshot referenced exclusively by `sealed` packets is **never read into `sources` or `entities`** (zero sealed bytes in output).
  - `--half sealed` (121 sealed member packets: 117 HTML + 4 terminal-audit) or `--half all` (**all 240 drawn groups / 241 member packets**: 233 HTML + 8 terminal-audit): **REFUSED with exit code 2** unless **BOTH**:
    1. `--allow-sealed` is passed, **AND**
    2. `--sealed-score-receipt <path>` points to a valid recorded single-finalist sealed score proof:
       - **(a) `score.mjs` `metrics.json`:** `schema_version === "lotb-golden-score-v1"`, `half === "sealed"`, `sealed_lock.enforced === true`, non-empty string `sealed_lock.model_alias`, `half_map_sha256 === sha256Hex(JSON.stringify(halfMap))`, and when `--golden` is passed `golden_sha256 === sha256Hex(goldenBytes)`; **OR**
       - **(b) custodian `sealed-runs-log.json` cross-checked against `--sealed-slate <json>` (`T/tools/lotb/golden/score.mjs:951–962`):** strictly satisfies:
         ```ts
         Array.isArray(sealedRunsLog)
           && sealedRunsLog.length === 1
           && typeof sealedRunsLog[0] === "string"
           && (sealedSlate.model_aliases ?? sealedSlate.arms ?? []).includes(sealedRunsLog[0])
         ```
  - If the receipt is missing, malformed, unlocked, or has a digest/slate mismatch, `engram validate` exits `2` before reading any sealed packet or snapshot.
- **Ordering (`--sort`):** `input` (default, preserving Pass-1 shuffled order) or `priority` (`unresolved` → `disputed` → `unverified-quote` → `majority` → `consensus` → `empty` → `terminal-audit`, deterministic tie-break on `sha256Hex(entityId)`).

---

## 4. Annotation Ontology Extension, State Machine & Deterministic Exports

### 4.1 Strictly Additive Extension Inside `engram:annotation-trust-feedback@0.2.3`

All verdicts MUST be persisted as immutable, digest-sealed `Entry` records of `engram:annotation-trust-feedback` (`E/spec/SPEC_ONTOLOGY_ANNOTATION_TRUST_AND_FEEDBACK.md:48–73`, `E/src/annotation-trust/types.ts:55–65`).

To keep **100% of existing Lots 1–7 tests, `worked-correction.jsonld`, and G0 corpus pins untouched and green without bumping `PROFILE_VERSION`** (`PROFILE_VERSION` stays `"0.2.3"`, backward-compatible successor to `"0.2.2"`; `profile.ts`, `corpus.ts`, `SPEC_ONTOLOGY_ANNOTATION_TRUST_AND_FEEDBACK.md`, `tests/fixtures/annotation-trust/*`, and `tests/annotation-trust-lot{1..7}.test.ts` are **never edited**), extracted field values land as a strictly additive union arm:

1. **Additive `Value` arm (`E/src/annotation-trust/types.ts:14`):**
   ```ts
   export type Value =
     | { kind: "class"; vocabulary: Pin; code: string }
     | { kind: "note"; text: string }
     | { kind: "field"; schema: Pin; field: string; value: string | null };
   ```
   - `schema`: `Pin` (`id`, `version`, `contentDigest`) over the normalized `fieldSchema`.
   - `field`: trimmed non-empty canonical field path (e.g. `"office.street"`, `"office"`, `"overflow_canadian_offices"`, `"capture.__terminal_audit"`).
   - `value`: trimmed non-empty string, or `null` for explicit absence on the frozen document.
2. **Additive extension term declaration (`E/src/annotation-trust/field-extension.ts` — new sibling file):**
   - Declares `export const FIELD_EXTENSION_TERMS = deepFreeze({ motivation: ["oa:describing"] });` reusing the existing `oa:` prefix (`profile.ts:11`, `prefix-bindings.json`) with zero mutation to `profile.ts`'s 36-IRI `standardTerms` table.
3. **Closed parser (`E/src/annotation-trust/parse.ts:17–21`):**
   - `checkValue` accepts `kind === "field"` with exact keys `["kind", "schema", "field", "value"]`, `pinProblem(v.schema, "schema") === null`, `isTrimmedStr(v.field)`, and `v.value === null || isNonEmptyStr(v.value)`. Empty `""` or whitespace-only strings fail closed.
4. **Reducer equality, pin eligibility & D2 B evaluation pairing (`E/src/annotation-trust/reduce.ts:34–37, 98–101, 127–128, 150, 154`):**
   - `valuesEqual` (`:34–36`): adds `a.kind === "field" && b.kind === "field" ? a.field === b.field && a.value === b.value && pinsEqual([a.schema], [b.schema]) : false`.
   - `correct` target guard (`:98–99`): requires matching `kind`, matching `schema` pin, matching `field` name, and `!valuesEqual(t.value, e.action.value)`.
   - **Pin & field eligibility (`reduce.ts:37, 127–128`, `SPEC:46, 126`):** `reduceEntries` extends `at` additively with optional `fieldSchema?: Pin | null; field?: string` (100% backward-compatible for all existing v0.2.3 callers):
     ```ts
     const eligible = (v: ValueAt): boolean =>
       v.subjectVersion === at.subjectVersion
       && (v.value.kind !== "class" || (at.vocabulary !== null && pinsEqual([v.value.vocabulary], [at.vocabulary])))
       && (v.value.kind !== "field" || (at.fieldSchema != null
           && pinsEqual([v.value.schema], [at.fieldSchema])
           && (at.field === undefined || v.value.field === at.field)));
     ```
     An unknown, missing, or mismatched `fieldSchema` pin or wrong `field` name withholds the value (`trust: "withheld", effective: null`).
   - `EvaluationPair` derivation (`:150, 154`): admits `kind === "class" || kind === "field"`, keeping `note` excluded per `SPEC:144, 155`.
5. **W3C Web Annotation compliant JSON-LD 1.1 export (`E/src/annotation-trust/export.ts:52–55`, `SPEC:53–54`):**
   - Existing `class` and `note` branches remain byte-identical (`worked-correction.jsonld` and `lot6.test.ts:281` untouched).
   - For `v.kind === "field"`:
     - When `v.value !== null`: `"oa:motivatedBy": { "@id": "oa:describing" }`, `"oa:hasBody": { "@type": "oa:TextualBody", "rdf:value": v.value, schema: structuredClone(v.schema), field: v.field }`.
     - When `v.value === null`: `"oa:motivatedBy": { "@id": "oa:describing" }`, `"oa:hasBody": { absent: true, schema: structuredClone(v.schema), field: v.field }` — omitting `"@type": "oa:TextualBody"` (matching `export.ts:51`).

### 4.2 Exact Reviewer Action & Supersede State Machine (`B1`, `M1` & `m1` Closed)

Every slot stream is keyed by `StreamRef = { scopeRef, subjectRef: entity.entityId, slot: slot.slotKey }`, where `scopeRef` defaults to `"local:citation-validator:<profile.id>"` (overridable via `--scope`). Every incoming `AnnotationVerdictEvent` MUST carry **REQUIRED `fieldKey`** (`=== slot.slotKey === stream.slot`) and **REQUIRED `valueRef`** (`non-null` with `valueRef.revision === intent.judgedRevision` on all five per-value commands `confirm | correct | reject | uncertain | needs-elicitation`; `null` ONLY on unjudged `assert`). Entity-level UI shortcuts (§2.3) arrive as one independent `AnnotationVerdictEvent` per eligible field slot.

#### Table A — Initial Human Verdicts (`ReadModel.human === null`)

| Reviewer Action | Precondition on AI Head (`aiRev`) | Required Event `fieldKey` / `valueRef` | Exact Ontology `action` | `actor.channel` | `exposure` | Reason / Comment / Citations | Derived `validation` / `trust` & `evaluationRole` (D2 B) | Spec Citation |
|---|---|---|---|---|---|---|---|---|
| **Confirm** shown AI value (including confirming `value: null` absent or `ambiguous: true` `unresolved`) | `aiRev` exists & is `open` (`unreviewed` / `uncertain` / `awaiting-elicitation`) | `slot.slotKey` / `proposed.valueRef` (`revision: aiRev`) | `{ kind: "confirm", judged: aiRev }` | `"ui-thumbs"` | `{ proposal: "shown", shown: [aiRev] }` | Optional trimmed non-empty `rationale` (omitted if blank); valid (`sourceId !== null`) slot citations | `confirmed` / `trusted`; `anchored` | `SPEC:91, 111, 148`; `profile.ts:13, 22` |
| **Reject** shown AI value (ontology veto: e.g. whole-office `office[i].__presence` veto or explicit closed-reason veto; **not** UI "missing value") | `aiRev` exists & is `open` | `slot.slotKey` / `proposed.valueRef` (`revision: aiRev`) | `{ kind: "reject", judged: aiRev, reason }` | `"ui-thumbs"` | `{ proposal: "shown", shown: [aiRev] }` | Mandatory `reason: RejectReason`; optional trimmed non-empty `rationale`; optional counter-citation | `rejected` (terminal) / `withheld` (veto); `known-error` | `SPEC:113, 116, 149`; `reduce.ts:109–120` |
| **Correct / Missing value** on shown AI value to `newVal` (`newVal !== aiVal`; canonical **"missing value"** maps exclusively to `correct(value: null)` on non-null `aiVal` per §2.3 — no `reject` alternative) | `aiRev` exists, is `open`, and **`newVal !== aiVal`** (NEVER `null → null`) | `slot.slotKey` / `proposed.valueRef` (`revision: aiRev`) | `{ kind: "correct", judged: aiRev, value: { kind: "field", schema, field, value: newVal } }` | `"ui-select"` | `{ proposal: "shown", shown: [aiRev] }` | Optional trimmed `classReasonCode` & `rationale` (omitted if blank); optional citation (`require_source_file: false`) | `aiRev` → `corrected` (terminal); new rev `human-asserted` / `trusted`; `known-error` | `SPEC:95, 112, 116, 149`; `reduce.ts:94–108`; `profile.ts:54` |
| **Add present value** when AI asserted `null` (AI FN, or `ambiguous: true` `unresolved`) | `aiRev` exists with `aiVal === null`, `newVal !== null` | `slot.slotKey` / `proposed.valueRef` (`revision: aiRev`) | `{ kind: "correct", judged: aiRev, value: { kind: "field", schema, field, value: newVal } }` | `"ui-select"` | `{ proposal: "shown", shown: [aiRev] }` | `classReasonCode: "insufficient-evidence"` (or `"contradicted"`); optional trimmed `rationale` & citation | `aiRev` → `corrected`; new rev `human-asserted` / `trusted`; `known-error` (AI FN) | `SPEC:112, 149`; `reduce.ts:94–108` |
| **Add unproposed record/slot** OR **author blind value / blind absence (`null`)** | No prior `aiRev` in this slot | `slot.slotKey` / `null` | `{ kind: "assert", value: { kind: "field", schema, field, value: newValOrNull } }` | `"ui-select"` | `{ proposal: "not-shown" }` if `mode === "blind-author"` (and no AI seen); else `{ proposal: "shown", shown: [] }` | Optional trimmed `rationale` & citation (`require_source_file: false`) | `human-asserted` / `trusted`, no evaluation pair in v1 | `SPEC:91, 108, 151–152, 155`; `reduce.ts:75–81, 170–180` |
| **Uncertain / Defer** | **`aiRev` exists, is `open`, AND `ReadModel.human === null`** (disabled in `blind-author`, disabled on unproposed slots, disabled after any human decision) | `slot.slotKey` / `proposed.valueRef` (`revision: aiRev`) | `{ kind: "uncertain", judged: aiRev }` | `"ui-select"` | `{ proposal: "shown", shown: [aiRev] }` | Optional trimmed non-empty `rationale` (omitted if blank); optional citation | `aiRev` → `uncertain` / `withheld`; `ReadModel.human` remains `null`; no pair | `SPEC:110, 124, 155`; `profile.ts:13, 21`; `reduce.ts:19, 82–86, 204` |
| **Needs-elicitation** (`question`) | **`aiRev` exists, is `open`, AND `ReadModel.human === null`** (exact same state guard as `uncertain`) | `slot.slotKey` / `proposed.valueRef` (`revision: aiRev`) | `{ kind: "needs-elicitation", judged: aiRev, question }` | `"ui-select"` | `{ proposal: "shown", shown: [aiRev] }` | Mandatory trimmed non-empty `question` (`parse.ts:77`; fail closed on whitespace-only); optional trimmed `rationale` & citation | `aiRev` → `awaiting-elicitation` / `withheld`; `ReadModel.human` remains `null`; no `EvaluationPair` (JSON-LD `oa:questioning`) | `SPEC:110, 124, 155`; `profile.ts:13, 20`; `parse.ts:77`; `reduce.ts:21, 64–67, 82–86, 204`; `export.ts:71–72` |

#### Table B — Exact Supersede & Post-Inquiry State Machine

Because `corrected` and `rejected` are **terminal** (`SPEC:116`, `profile.ts:17`), a revision cannot be invalidated twice (`export.ts:20–22`), a confirmed revision cannot be confirmed again (`SPEC:116`, `profile.ts:22`), `uncertain` and `needs-elicitation` require an `open` target (`reduce.ts:19, 21, 82–86`), and `confirm`/`correct`/`reject` MUST list `action.judged` in `exposure.shown` (`parse.ts:66`), every follow-up transition MUST obey this closed table (every event carries required `fieldKey === slot.slotKey` and `valueRef` matching the target below):

| Current Slot State (`ReadModel`) | Reviewer's New Choice | Required Event `valueRef` | Exact Valid Entry | `replacesHuman` | `exposure` | Enforced By |
|---|---|---|---|---|---|---|
| `human === null`, `ai.validation ∈ {"uncertain", "awaiting-elicitation"}` (open inquiry state) | `confirm` / `correct` (`v2 !== aiVal`) / `reject` / `uncertain` / `needs-elicitation` | `proposed.valueRef` (`revision: aiRev`) | **Follows Table A** (`judged: aiRev`) | `null` | `{ proposal: "shown", shown: [aiRev] }` | `profile.ts:13, 20–22`, `reduce.ts:64–67, 82–86, 204` (`uncertain` & `needs-elicitation` leave `ReadModel.human === null` and `aiRev` `open`) |
| `human === null`, no `aiRev` (`blind-author` or unproposed) | `uncertain` or `needs-elicitation` | — | **Disallowed** (`allowedActions` omits both) | — | — | `parse.ts:74, 76–77`, `reduce.ts:83–85` |
| Any `human !== null` (`confirm` / `correct` / `assert` / `veto`) | `uncertain` or `needs-elicitation` | — | **Disallowed** (`allowedActions` omits both) | — | — | `allowedActions` and the `sealEntry` pre-check on `ReadModel.human`. The reducer checks the judged revision is open and can accept an inquiry after a human `assert`. |
| `human.action === "confirm"` (`decision: d`, `selected: aiRev`) | Same value (re-confirm) | — | **No-op** (append nothing) | — | — | `SPEC:116`, `profile.ts:22` |
| `human.action === "confirm"` (`decision: d`, `selected: aiRev`) | Replacement `v2 !== aiVal` (or `null` for missing value if `aiVal !== null`) | `humanHead.selectedValueRef` (`revision: aiRev`, NEVER `d`) | `{ kind: "correct", judged: aiRev, value: v2 }` | `d` | `{ proposal: "shown", shown: [aiRev] }` | `SPEC:112, 116`, `reduce.ts:23, 64–67, 88–93, 94–108` (`confirm` never inserts `d` into `values`) |
| `human.action === "confirm"` (`decision: d`, `selected: aiRev`) | Veto (reject) | `humanHead.selectedValueRef` (`revision: aiRev`, NEVER `d`) | `{ kind: "reject", judged: aiRev, reason }` | `d` | `{ proposal: "shown", shown: [aiRev] }` | `SPEC:113, 130`, `reduce.ts:24, 88–93, 109–120` |
| `human.action === "correct"` (`decision: d`, `selected: d`, `aiRev` terminal `"corrected"`) | New value `v3 !== v2` (including `null` or restoring `aiVal`) | `humanHead.selectedValueRef` (`revision: d`) | `{ kind: "correct", judged: d, value: v3 }` | `d` | `{ proposal: "shown", shown: [...displayedAiRevs, d] }` | **MUST judge `d`**, never terminal `aiRev`; row-3 pairing preserved via `displayedAiRevs` (`SPEC:150, 155`, `parse.ts:66`, `reduce.ts:184–185`, `export.ts:21`) |
| `human.action === "correct"` (`decision: d`, `selected: d`) | Veto (reject) | `humanHead.selectedValueRef` (`revision: d`) | `{ kind: "reject", judged: d, reason }` | `d` | `{ proposal: "shown", shown: [...displayedAiRevs, d] }` | **MUST judge `d`** (`SPEC:113`, `reduce.ts:114–120`) |
| `human.action === "assert"` (`decision: d`, `selected: d`) in **blind** mode | New value `v2` (including `null`) | `null` | `{ kind: "assert", value: v2 }` | `d` | `{ proposal: "not-shown" }` | `SPEC:155` (preserves `not-shown` exposure, no `blind` pairing in v1) |
| `human.action === "assert"` (`decision: d`, `selected: d`) in **review-proposed** mode | New value `v2 !== v1` or veto | `humanHead.selectedValueRef` (`revision: d`) | `{ kind: "correct" \| "reject", judged: d, ... }` | `d` | `{ proposal: "shown", shown: [...displayedAiRevs, d] }` | `SPEC:112–113`, `parse.ts:66`, `reduce.ts:23–24` |
| `human.kind === "veto"` (`decision: d`, `selected: null`, `judged` terminal `"rejected"`) | Supply value `v2` (or restore `aiVal` / restore `office[i].__presence` with `"present"` / assert `null`) | `null` | **`{ kind: "assert", value: v2 }`** | `d` | `{ proposal: "shown", shown: displayedAiRevs }` (or `{ proposal: "not-shown" }` if no AI existed) | **MUST emit `assert`** (`confirm`/`correct`/`reject` on terminal rev or non-value rev `d` all throw in `reduce.ts:55–58`; `SPEC:108, 116, 130`; row-3 pairing in `reduce.ts:172–173`) |
| `human.kind === "veto"` (`decision: d`, `judged` terminal `"rejected"`) | Re-reject same terminal rev | — | **Disallowed** (`allowedActions` omits `"reject"`) | — | — | `SPEC:116`, `export.ts:21` |

#### Author, Timestamp, Provenance & Deterministic Entry Sealing (`E3b` `sealEntry` — `B1`)

DS's standalone offline shell stays 100% free of browser-side JCS/SHA-256/`Entry`-envelope code and exports chronological `VerdictLedgerWire.events[]` (§2.4). Engram's Lot `E3b` `sealEntry(event, ctx, seq)` deterministically seals every `AnnotationVerdictEvent` into a 24-key `Entry` passing `parseEntry(entry, { live: false })` (`E/src/annotation-trust/parse.ts:24, 29, 86, 93–94`) on `--resume`, `export`, and `verify`:

- **Pre-sealing invariants:** Assert `event.fieldKey === event.stream.slot` (trimmed non-empty); assert `event.valueRef !== null && event.valueRef.revision === event.intent.judgedRevision` on `confirm | correct | reject | uncertain | needs-elicitation` and `event.valueRef === null` on `assert`; assert `event.intent.question` trimmed non-empty on `needs-elicitation` (`parse.ts:77`); compute `revision = event.expectedRevision + 1`. For `uncertain` and `needs-elicitation`, reduce the committed prefix and refuse unless the judged AI revision is open and `ReadModel.human === null`.
- **Deterministic `eventHash` & `requestId`:** Let `h = sha256(jcs(event))` (64 lowercase hex via RFC 8785 `E/src/ontology-guardian/canonical.ts:59–99`). Derive a deterministic canonical lowercase UUIDv4-formatted `requestId` passing `parse.ts:33`:
  ```ts
  `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, "0")}${h.slice(18, 20)}-${h.slice(20, 32)}`
  ```
- **`actor` & recorder refs:** `receiptRef = "local-ui:" + ledger.bundleDigest.slice(0, 16) + ":" + h.slice(0, 12) + ":" + seq`; `actor = { kind: "human", actorRef: event.actorRef, channel: event.channel, receiptRef }` (where `actorRef` is an explicit opaque reviewer ID — never inferred from OS/browser telemetry); `recorderRef = "engram:citation-validator/1.0.0"`; `policyRef = "engram:citation-validator-policy/1.0.0"`; `authorityReceiptRef = receiptRef`.
- **`recordedAt`:** `event.recordedAt` (UTC RFC 3339 millisecond timestamp, `parse.ts:34`).
- **Blank text omission (`parse.ts:34`):** Trim `rationale` and `classReasonCode` and **omit the key completely** when empty or whitespace-only (NEVER serialize `""`).
- **`evidence` (`parse.ts:86–88`):** `{ citations: event.citations, evidenceRefs: [] }`, where `citations` contains **only** `OntologyCitationWire` items with a trimmed non-empty `source_file` (`[]` is always valid per `profile.ts:54`).
- **Deterministic preimage digests (`parse.ts:29, 93–94`):**
  - `pinsDigest = sha256(jcs({ template: ontology.templateRef, profile: ontology.profilePin, ruleSheet: ontology.ruleSheetPin, fieldSchema: ontology.fieldSchemaPin }))`
  - `resultDigest = sha256(jcs(action))`
  - `commandDigest = sha256(jcs({ stream, subjectVersion: event.subjectVersion, expectedRevision: event.expectedRevision, replacesHuman: event.replacesHuman, actor, action }))`
  - `contentDigest = digestOfPreimage(rest)` (RFC 8785 JCS SHA-256 over the entry excluding `contentDigest`, verified on ingest by `parseEntry` at `parse.ts:93–94`).

**Initial AI entry.** For each proposed slot, build the entry before computing `proposed.valueRef` or `bundleDigest`. Use the slot’s `stream`, `subjectVersion = entity.subjectVersion`, `template = ontology.templateRef`, `profile = ontology.profilePin`, `revision = 1`, `expectedRevision = 0`, `replacesHuman = null`, the §3.2 pipeline actor and that packet’s frozen `recordedAt`. Set `action = { kind: "assert", value: { kind: "field", schema: ontology.fieldSchemaPin, field: slot.fieldPath, value: proposed.value } }`, adding `ambiguous: true` only when §3.2 marks the proposal ambiguous. Set `evidence = { citations: slot.citations.map(c => c.ontologyCitation).filter(c => c !== null), evidenceRefs: [] }` in slot order. Omit optional entry keys, including `exposure`.

Use the same `recorderRef`, `policyRef`, `pinsDigest` and `resultDigest` rules above. Compute `commandDigest = sha256(jcs({ stream, subjectVersion, expectedRevision, replacesHuman, actor, action }))`. Use that digest as `h` in the UUIDv4 formatter above, set `authorityReceiptRef = "local-ai:" + commandDigest`, then compute `contentDigest = digestOfPreimage(rest)`. The sealed entry must pass `parseEntry(entry, { live: false })`. Set `proposed.valueRef = { revision: 1, contentDigest }`. V1 creates no AI entry in `blind-author` mode.

### 4.3 Per-Half Deterministic Export Contracts (`engram validate export` & `tkm/bench/adjudicate.mjs`)

Every export command is **byte-deterministic** (running twice on identical inputs yields identical SHA-256 digests; zero wall-clock timestamps inside exported records) and enforces the **29/11 sealed-half receipt lock (tightened per m1)**:

> **Binding Export Sealed-Lock Guard (`m1`):** Both `engram validate export` and `T/tools/lotb/golden/adjudicate.mjs` MUST require `--allow-sealed` AND a verified `--sealed-score-receipt` (per §3.2) whenever **ANY** `sealed` stream or `sealed` output file would be emitted — specifically:
> 1. `--half sealed`,
> 2. `--half split` whenever the input ledger, base bundle or `--half-map` contains any `partition === "sealed"` stream/entity, **OR**
> 3. omitted `--half` whenever the ledger or base bundle carries `partitionScope === "sealed"` / `partitionScope === "all"` or contains any sealed stream/entity.
>
> Failure exits `2` before reading or emitting any sealed record.

#### Artifact 1 — Canonical Verdict Ledger (`verdicts.json` / `verdicts.<half>.json`)

Schema `engram.citation-validator.verdicts/v1` (extending §2.4 `VerdictLedgerWire` with sealed `streams[]`, derived `effective[]`, and required `verdictsDigest`), RFC 8785 sorted keys, trailing `\n` (for `startup-address`, `partition` / `partitionScope` carries `"eval" | "sealed" | "all" | "unsplit"`). Any raw DS offline ledger carrying unsealed `events[]` is deterministically sealed via `E3b` `sealEntry` on the matching `--bundle` base before export/verify:

```json
{
  "authorRef": "reviewer:owner",
  "bundleDigest": "<64-hex>",
  "effective": [
    {
      "decidedAt": "2026-11-29T14:05:12.000Z",
      "decidedBy": "reviewer:owner",
      "entityId": "pkt-synth-001",
      "evaluationRole": "known-error",
      "judgedAiValue": "100 Rue Erreur",
      "partition": "eval",
      "rationale": "Exact street from footer",
      "rejectReason": "contradicted",
      "slotKey": "office[0].street",
      "trust": "trusted",
      "validation": "human-asserted",
      "value": "100 Rue Synthétique"
    }
  ],
  "ontology": {
    "profileId": "annotation-trust-feedback",
    "profileVersion": "0.2.3",
    "templateDigestSha256": "sha256:<64-hex>"
  },
  "partitionScope": "eval",
  "profile": { "id": "startup-address", "version": "1.0.0" },
  "schema": "engram.citation-validator.verdicts/v1",
  "streams": [
    {
      "entries": [ /* revision 1..N Entry[] passing parseEntry */ ],
      "partition": "eval",
      "stream": { "scopeRef": "local:citation-validator:startup-address", "slot": "office[0].street", "subjectRef": "pkt-synth-001" },
      "subjectVersion": "<64-hex>"
    }
  ],
  "verdictsDigest": "<64-hex over canonical streams>"
}
```

#### Artifact 2 — Generic Per-Half Adjudication Overrides (`engram validate export --format overrides`)

Schema `engram.citation-validator.overrides/v1`, emitted by `@sentropic/engram` with zero domain canonicalization logic, consumed by `T/tools/lotb/golden/adjudicate.mjs` (Lots `T1a`/`T1b`):

- **Whole-group presence precedence (`M1`):** When `office[i].__presence` reduces to `human.kind === "veto"`, `office[i]` lands in `removedGroups` and any earlier sub-field decisions in `office[i]` are excluded from `slots` for that group. If `office[i].__presence` is later superseded via `assert("present", replacesHuman: d)` (Table B), `human.kind` becomes `"value"` and `office[i]` is restored (absent from `removedGroups`, with its sub-field decisions active again).

```ts
export interface OverridesFile {
  readonly schema: "engram.citation-validator.overrides/v1";
  readonly profile: { readonly id: string; readonly version: string };
  readonly half: "eval" | "sealed" | "unsplit";
  readonly bundleDigest: string;
  readonly verdictsDigest: string;
  readonly entities: readonly {
    readonly entityId: string;
    readonly half?: "eval" | "sealed";
    /** Record groups whose __presence slot reduced to human.kind === "veto" -> REMOVED from golden.offices. */
    readonly removedGroups: readonly {
      readonly groupKey: string;         // e.g. "office[0]"
      readonly reason: RejectReason;
      readonly revision: number;
      readonly actorRef: string;
      readonly decidedAt: string;
      readonly contentDigest: string;
    }[];
    /** Per-slot adjudicated outcomes (excluding slots inside removedGroups). */
    readonly slots: readonly {
      readonly slotKey: string;
      readonly groupKey: string | null;
      readonly fieldName: string;
      readonly subFieldName: string | null;
      /**
       * "human_verified" (confirm) | "human_corrected" (correct, including canonical missing-value correct(null))
       * | "human_asserted" (assert)
       * | "human_rejected" (sub-field veto -> value: null, penalized as FP if candidate claims a value)
       * | "unresolved" (human chose uncertain or unclosed needs-elicitation -> excluded by score.mjs isExcludedLabel).
       */
      readonly label: "human_verified" | "human_corrected" | "human_asserted" | "human_rejected" | "unresolved";
      readonly value: string | null;
      readonly verdict: {
        readonly revision: number;
        readonly action: "confirm" | "correct" | "assert" | "reject" | "uncertain" | "needs-elicitation";
        readonly evaluationRole: EvaluationRole | null;
        readonly actorRef: string;
        readonly decidedAt: string;
        readonly contentDigest: string;
      };
    }[];
  }[];
  readonly overridesDigest: string;      // sha256 over RFC 8785 canonical entities
}
```

#### Artifact 3 — `score.mjs`-Native Golden NDJSON + `--layer2-manifest` (`T/tools/lotb/golden/adjudicate.mjs`, Lots `T1a`/`T1b`)

`adjudicate-core.mjs` (`T1a`) and `adjudicate.mjs` (`T1b`) import `canonicalOfficeRecord`, `officeIdentityKey`, `resolvePrimary`, `defaultBoroughTable`, `canonicalTables`, `sha256Hex`, `cmpLex`, and `assertCustodyOutPath` directly from `T/tools/lotb/golden/layer2.mjs` (`:79, 83, 345, 831, 881, 1696, 1734, 1749`) and emit **two files** accepted verbatim by `T/tools/lotb/golden/score.mjs` with zero changes to `score.mjs`:

1. **`golden.human-adjudicated.<half>.ndjson`** (mode `0600` under `data/work/lotb/`, containing strictly the packets of `<half>` — 120 for `eval`, 121 for `sealed`; **NO `{ type: "summary" }` line**; sorted by `cmpLex(sha256Hex(a.id), sha256Hex(b.id))` matching `layer2.mjs:2007–2008`):
   - **Whole-office human rejection** (`removedGroups` containing `office[i]`): **REMOVE** the office from `golden.offices` (`PRESENCE_ABSENT`, `layer2.mjs:1388–1390`; **NEVER** emit `retained: false`, which would absorb hallucinated candidates into `excluded_unresolved` with `0 FP` in `score.mjs:575–607` and drop the packet from D4 in `layer2.mjs:1449–1455`, `score.mjs:784–788`).
   - **Human `confirm`, `correct`, or `assert` on an existing or newly added office:** apply human `value`s to the 7 raw sub-fields (including canonical "missing value" `correct(value: null)` producing `{ value: null, key: null, label: "human_corrected", human_verdict }`, which is outside `isExcludedLabel` at `score.mjs:489–491`, so abstaining candidates score `TN` and hallucinating candidates score `FP` at `score.mjs:504–506`), **recompute ALL 7 canonical keys + `office_key` + `flags` via `canonicalOfficeRecord(rawValues, { boroughTable })` and `officeIdentityKey(canon) ?? ("human:slot:" + groupKey)`** (`layer2.mjs:831–888`), set `office.retained = true`, `office.presence_label = "present"`, and stamp `fields[sub].label` (`"human_verified" | "human_corrected" | "human_asserted"`) and `fields[sub].human_verdict`.
   - **Single sub-field human `reject` (veto on one sub-field of a retained office):** set `fields[sub] = { value: null, key: null, label: "human_rejected", human_verdict }` and recompute interdependent office keys (`office_key`, `flags`). Because `"human_rejected"` is outside `isExcludedLabel` (`score.mjs:489–491`), abstaining candidates score `TN` and hallucinating candidates score `FP` (`score.mjs:504–506`).
   - **Human `uncertain` or unclosed `needs-elicitation` (`awaiting-elicitation`) on a sub-field:** set `fields[sub] = { value: null, key: null, label: "unresolved", human_verdict }`, excluded cleanly by `isExcludedLabel` (`score.mjs:489–491`).
   - **Overflow, `assessable`, & D4 `primary`:** update `overflow` (`value: "true" | null`, `label`), keep `assessable: false` only on `terminal_audit` packets, and recompute `primary` via `resolvePrimary(offices.filter(o => o.retained), overflow)` (`layer2.mjs:1696–1721`) unless `terminal_audit` or an unreviewed `retained === false` office remains.
2. **`layer2.human-adjudicated.<half>.manifest.json`** (passing all 4 SHA-256 gates in `verifyLayer2Manifest`, `score.mjs:1326–1354`):
   - `schema_version: "lotb-golden-layer2-manifest-v1"`, `layer2_source: "tools/lotb/golden/layer2.mjs"`, `layer2_sha256`, `borough_table_sha256`, `canonical_tables_sha256`, `golden_sha256`, `mission_digest`, plus `human_adjudicated: true`, `half`, `baseline_golden_sha256`, `overrides_digest`, `verdicts_digest`, and aggregates-only `adjudication_counts`.

#### Artifact 4 — `bench-dossier` Export (`engram validate export --format converge-golden`, `B3` Closed)

`E/src/bench-dossier/ingest-golden.ts:81–118` (`readConvergeGolden`), `E/src/bench-dossier/metrics-records-score.ts:9–74` (`parseCluster`, `parseGoldenRecordUnit`), and `E/src/bench-dossier/metrics-parsers.ts:62–100` (`parseGoldenUnit`) enforce three strict invariants on every `engram scrap converge` NDJSON row:
1. Top-level record field and every scalar field MUST satisfy `(verdict === "insufficient") === (n_answered < 2)` (`metrics-records-score.ts:54–55`, `metrics-parsers.ts:72–77`) — otherwise both parsers throw **`N_ANSWERED_MISMATCH`**.
2. Every `aligned[idx]` cluster MUST satisfy `kAns >= 2` (`metrics-records-score.ts:13–14`), and **every sub-field** inside `aligned[idx].fields` MUST satisfy `unit.kind !== "insufficient"` AND `subVote.n_answered === kAns` (`metrics-records-score.ts:20–22`). Because `kAns < 4` (`kAns === 2`), `subVote.runs` stays optional (`metrics-records-score.ts:26`), while `parseCluster` treats every cluster as majority-gated (`kAns < 4`, `:38`).
3. `verdict === "absent"` or `"insufficient"` MUST have `aligned: [], unmatched: []` on record fields (`metrics-records-score.ts:59–61`) and `value: null` on scalar fields (`metrics-parsers.ts:78–80, 97`), whereas `verdict === "unanimous"` MUST have non-empty `aligned` / non-null `value` (`metrics-records-score.ts:64`, `metrics-parsers.ts:98`).

Accordingly, `--format converge-golden` encodes adjudicated human truth as a **2-run synthetic consensus** (`runs: ["human:adjudicated:1", "human:adjudicated:2"]`, `n_runs: 2`), enforcing strict **partial-adjudication semantics (`m4`)**:

- **Packet-completeness rule (`m4`, pairing directly with `B1`'s one-tap entity-level `confirm` shortcut):** `--format converge-golden` emits `unanimous`/`absent` **ONLY when every reviewable slot of the packet** (excluding sub-fields inside vetoed `removedGroups` and `readOnly` `capture.__terminal_audit`) has a `trusted` human decision (`confirm` / `correct` / `assert`) or `veto` (`reject`) — zero `unreviewed` (`provisional`), zero `uncertain`, zero `awaiting-elicitation`, and zero `stale` slots. Whenever a packet is **partially adjudicated** (e.g. a reviewer edited one sub-field of `office[0]` while leaving sibling sub-fields `unreviewed`/`provisional`), unadjudicated, `terminal_audit`, or has any reviewable slot in `uncertain` / `awaiting-elicitation` / `stale`, **every field of that packet** emits `verdict: "insufficient", n_runs: 2, n_answered: 0` (and counts under `missing` in trailing `summary.run_stats`).
- **Fully adjudicated non-empty record (`office` with >= 1 retained office):**
  - Top-level `office`: `{ verdict: "unanimous", n_runs: 2, n_answered: 2, aligned: [ ... ], unmatched: [] }`.
  - Each `aligned[idx].fields` contains **all 7 mission sub-fields** (`street`, `unit`, `city`, `province`, `postal_code`, `country`, `office_role`):
    - Non-null human value → `{ verdict: "unanimous", value, n_runs: 2, n_answered: 2 }`.
    - Null (`human_corrected` to `null` / `confirmed` `null` / `human_asserted` `null`) or `human_rejected` sub-field → `{ verdict: "absent", value: null, n_runs: 2, n_answered: 2 }`.
- **Fully adjudicated absent record (`offices: []` confirmed/asserted absent or all offices vetoed):**
  - `{ verdict: "absent", n_runs: 2, n_answered: 2, aligned: [], unmatched: [] }`.
- **Partially adjudicated packet, unadjudicated packet, `terminal_audit` packet, OR any reviewable slot carrying `uncertain` / `awaiting-elicitation` / `stale`** (cannot emit `insufficient` inside `aligned[idx].fields` per `metrics-records-score.ts:21`):
  - `{ verdict: "insufficient", n_runs: 2, n_answered: 0, aligned: [], unmatched: [] }`.
- **Scalar field (`overflow_canadian_offices`):**
  - Fully adjudicated packet, resolved present (`"true"`): `{ verdict: "unanimous", value: "true", n_runs: 2, n_answered: 2, runs: { "human:adjudicated:1": { value: "true", quote }, "human:adjudicated:2": { value: "true", quote } } }`.
  - Fully adjudicated packet, resolved absent (`null`): `{ verdict: "absent", value: null, n_runs: 2, n_answered: 2, runs: { "human:adjudicated:1": { value: null, quote: null }, "human:adjudicated:2": { value: null, quote: null } } }`.
  - Partially adjudicated / unadjudicated / `terminal_audit` / `uncertain` / `awaiting-elicitation` / `stale` packet: `{ verdict: "insufficient", value: null, n_runs: 2, n_answered: 0, runs: { "human:adjudicated:1": { status: "missing" }, "human:adjudicated:2": { status: "missing" } } }`.
- **Mandatory trailing summary line (`ingest-golden.ts:85–104`):**
  - `{ type: "summary", mission_digest, runs: ["human:adjudicated:1", "human:adjudicated:2"], ids: N, run_stats: { "human:adjudicated:1": { answered, failed: 0, missing }, "human:adjudicated:2": { answered, failed: 0, missing } } }` (where `answered + missing === N`).

#### Artifact 5 — Pure JSON-LD 1.1 (`--format jsonld`) & Aggregate Summary (`--format summary`)

- `--format jsonld`: emits one JSON-LD 1.1 document per stream via `exportStreamJsonLd` (`E/src/annotation-trust/export.ts:9–86`).
- `--format summary`: aggregates-only JSON (zero entity IDs, values, or quotes) containing per-half completion counts, verdict action & `RejectReason` tallies, and **value-redacted** `reportEvaluation` aggregates (`E/src/annotation-trust/reduce.ts:213–251`: `model`, `modelVersion`, `promptDigest`, `channel`, `blind`, `agreements`, `rate`, `knownErrors`, `anchored`, `unscored`, `ceiling`, `confusionCount` — explicitly omitting `confusions[]` raw `ai`/`human` field values).

### 4.4 Worked Synthetic Example A — `overrides.eval.json` → `score.mjs` Golden + Manifest

All identifiers, addresses, postal codes, and digests below are 100% synthetic (canonical keys and `sha256Hex(id)` ordering verified directly against `T/tools/lotb/golden/layer2.mjs:831–888, 1696–1721, 2007`):

**1. Input `overrides.eval.json` (from `engram validate export --format overrides --half eval`):**

```json
{
  "schema": "engram.citation-validator.overrides/v1",
  "profile": { "id": "startup-address", "version": "1.0.0" },
  "half": "eval",
  "bundleDigest": "1111111111111111111111111111111111111111111111111111111111111111",
  "verdictsDigest": "2222222222222222222222222222222222222222222222222222222222222222",
  "entities": [
    {
      "entityId": "pkt-synth-001",
      "half": "eval",
      "removedGroups": [],
      "slots": [
        { "slotKey": "office[0].street", "groupKey": "office[0]", "fieldName": "office", "subFieldName": "street", "label": "human_corrected", "value": "100 Rue Synthétique", "verdict": { "revision": 2, "action": "correct", "evaluationRole": "known-error", "actorRef": "reviewer:owner", "decidedAt": "2026-11-29T14:05:12.000Z", "contentDigest": "3333333333333333333333333333333333333333333333333333333333333333" } },
        { "slotKey": "office[0].unit", "groupKey": "office[0]", "fieldName": "office", "subFieldName": "unit", "label": "human_verified", "value": "Suite 200", "verdict": { "revision": 2, "action": "confirm", "evaluationRole": "anchored", "actorRef": "reviewer:owner", "decidedAt": "2026-11-29T14:05:14.000Z", "contentDigest": "4444444444444444444444444444444444444444444444444444444444444444" } },
        { "slotKey": "office[0].city", "groupKey": "office[0]", "fieldName": "office", "subFieldName": "city", "label": "human_verified", "value": "Ville-Exemple", "verdict": { "revision": 2, "action": "confirm", "evaluationRole": "anchored", "actorRef": "reviewer:owner", "decidedAt": "2026-11-29T14:05:15.000Z", "contentDigest": "5555555555555555555555555555555555555555555555555555555555555555" } },
        { "slotKey": "office[0].province", "groupKey": "office[0]", "fieldName": "office", "subFieldName": "province", "label": "human_verified", "value": "QC", "verdict": { "revision": 2, "action": "confirm", "evaluationRole": "anchored", "actorRef": "reviewer:owner", "decidedAt": "2026-11-29T14:05:16.000Z", "contentDigest": "6666666666666666666666666666666666666666666666666666666666666666" } },
        { "slotKey": "office[0].postal_code", "groupKey": "office[0]", "fieldName": "office", "subFieldName": "postal_code", "label": "human_corrected", "value": "H0H 0H0", "verdict": { "revision": 2, "action": "correct", "evaluationRole": "known-error", "actorRef": "reviewer:owner", "decidedAt": "2026-11-29T14:05:18.000Z", "contentDigest": "7777777777777777777777777777777777777777777777777777777777777777" } },
        { "slotKey": "office[0].country", "groupKey": "office[0]", "fieldName": "office", "subFieldName": "country", "label": "human_verified", "value": "Canada", "verdict": { "revision": 2, "action": "confirm", "evaluationRole": "anchored", "actorRef": "reviewer:owner", "decidedAt": "2026-11-29T14:05:19.000Z", "contentDigest": "8888888888888888888888888888888888888888888888888888888888888888" } },
        { "slotKey": "office[0].office_role", "groupKey": "office[0]", "fieldName": "office", "subFieldName": "office_role", "label": "human_verified", "value": "hq_ca", "verdict": { "revision": 2, "action": "confirm", "evaluationRole": "anchored", "actorRef": "reviewer:owner", "decidedAt": "2026-11-29T14:05:20.000Z", "contentDigest": "9999999999999999999999999999999999999999999999999999999999999999" } }
      ]
    },
    {
      "entityId": "pkt-synth-002",
      "half": "eval",
      "removedGroups": [
        { "groupKey": "office[0]", "reason": "wrong-subject", "revision": 2, "actorRef": "reviewer:owner", "decidedAt": "2026-11-29T14:06:01.000Z", "contentDigest": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }
      ],
      "slots": []
    },
    {
      "entityId": "pkt-synth-003",
      "half": "eval",
      "removedGroups": [],
      "slots": [
        { "slotKey": "office[0].street", "groupKey": "office[0]", "fieldName": "office", "subFieldName": "street", "label": "human_asserted", "value": "250 Avenue Fictive", "verdict": { "revision": 1, "action": "assert", "evaluationRole": null, "actorRef": "reviewer:owner", "decidedAt": "2026-11-29T14:07:01.000Z", "contentDigest": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" } },
        { "slotKey": "office[0].city", "groupKey": "office[0]", "fieldName": "office", "subFieldName": "city", "label": "human_asserted", "value": "Bourg-Test", "verdict": { "revision": 1, "action": "assert", "evaluationRole": null, "actorRef": "reviewer:owner", "decidedAt": "2026-11-29T14:07:02.000Z", "contentDigest": "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc" } },
        { "slotKey": "office[0].province", "groupKey": "office[0]", "fieldName": "office", "subFieldName": "province", "label": "human_asserted", "value": "ON", "verdict": { "revision": 1, "action": "assert", "evaluationRole": null, "actorRef": "reviewer:owner", "decidedAt": "2026-11-29T14:07:03.000Z", "contentDigest": "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd" } },
        { "slotKey": "office[0].postal_code", "groupKey": "office[0]", "fieldName": "office", "subFieldName": "postal_code", "label": "human_asserted", "value": "K1A 0A0", "verdict": { "revision": 1, "action": "assert", "evaluationRole": null, "actorRef": "reviewer:owner", "decidedAt": "2026-11-29T14:07:04.000Z", "contentDigest": "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" } },
        { "slotKey": "office[0].country", "groupKey": "office[0]", "fieldName": "office", "subFieldName": "country", "label": "human_asserted", "value": "Canada", "verdict": { "revision": 1, "action": "assert", "evaluationRole": null, "actorRef": "reviewer:owner", "decidedAt": "2026-11-29T14:07:05.000Z", "contentDigest": "ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff" } },
        { "slotKey": "office[0].office_role", "groupKey": "office[0]", "fieldName": "office", "subFieldName": "office_role", "label": "human_asserted", "value": "sole_office_ca", "verdict": { "revision": 1, "action": "assert", "evaluationRole": null, "actorRef": "reviewer:owner", "decidedAt": "2026-11-29T14:07:06.000Z", "contentDigest": "1212121212121212121212121212121212121212121212121212121212121212" } }
      ]
    }
  ],
  "overridesDigest": "3434343434343434343434343434343434343434343434343434343434343434"
}
```

**2. Output `golden.human-adjudicated.eval.ndjson` (emitted by `adjudicate.mjs`, sorted by `sha256Hex(id)`: `pkt-synth-002` `062266…`, `pkt-synth-003` `5d2d82…`, `pkt-synth-001` `736694…`, zero summary line):**

```json
{"id":"pkt-synth-002","n_runs":3,"runs":["annotator-a","annotator-b","annotator-c"],"mission_digest":"<64-hex>","assessable":true,"offices":[],"overflow":{"value":null,"label":"consensus_3of3","cross_family":true,"votes":{}},"primary":{"status":"empty","reason":null,"office_key":null},"tallies":{"retained":0,"human_removed":1},"snapshot_sha256s":["<64-hex>"]}
{"id":"pkt-synth-003","n_runs":3,"runs":["annotator-a","annotator-b","annotator-c"],"mission_digest":"<64-hex>","assessable":true,"offices":[{"office_key":"t1:ON:K1A0A0","retained":true,"presence_label":"present","flags":[],"fields":{"street":{"value":"250 Avenue Fictive","key":"250 fictive ave","label":"human_asserted"},"unit":{"value":null,"key":null,"label":"human_asserted"},"city":{"value":"Bourg-Test","key":"bourg test","label":"human_asserted"},"province":{"value":"ON","key":"ON","label":"human_asserted"},"postal_code":{"value":"K1A 0A0","key":"K1A0A0","label":"human_asserted"},"country":{"value":"Canada","key":"CA","label":"human_asserted"},"office_role":{"value":"sole_office_ca","key":"sole_office_ca","label":"human_asserted"}},"label_provenance":"human_asserted"}],"overflow":{"value":null,"label":"consensus_3of3","cross_family":true,"votes":{}},"primary":{"status":"placed","reason":null,"office_key":"t1:ON:K1A0A0"},"tallies":{"retained":1,"human_added":1},"snapshot_sha256s":["<64-hex>"]}
{"id":"pkt-synth-001","n_runs":3,"runs":["annotator-a","annotator-b","annotator-c"],"mission_digest":"<64-hex>","assessable":true,"offices":[{"office_key":"t1:QC:H0H0H0","retained":true,"presence_label":"present","flags":[],"fields":{"street":{"value":"100 Rue Synthétique","key":"100 synthetique st","label":"human_corrected"},"unit":{"value":"Suite 200","key":"200","label":"human_verified"},"city":{"value":"Ville-Exemple","key":"ville exemple","label":"human_verified"},"province":{"value":"QC","key":"QC","label":"human_verified"},"postal_code":{"value":"H0H 0H0","key":"H0H0H0","label":"human_corrected"},"country":{"value":"Canada","key":"CA","label":"human_verified"},"office_role":{"value":"hq_ca","key":"hq_ca","label":"human_verified"}},"label_provenance":"human_corrected"}],"overflow":{"value":null,"label":"consensus_3of3","cross_family":true,"votes":{}},"primary":{"status":"placed","reason":null,"office_key":"t1:QC:H0H0H0"},"tallies":{"retained":1,"human_corrected":2},"snapshot_sha256s":["<64-hex>"]}
```

**3. Companion `layer2.human-adjudicated.eval.manifest.json` (passed as `--layer2-manifest` to `score.mjs`):**

```json
{
  "schema_version": "lotb-golden-layer2-manifest-v1",
  "protocol": "docs/cadrage/lotb/GOLDEN-PROTOCOL.md",
  "layer2_source": "tools/lotb/golden/layer2.mjs",
  "layer2_sha256": "<sha256 of T/tools/lotb/golden/layer2.mjs>",
  "borough_table_sha256": "<sha256 of JSON.stringify(defaultBoroughTable())>",
  "canonical_tables_sha256": "<sha256 of JSON.stringify(canonicalTables())>",
  "mission_digest": "<sha256 of tools/lotb/mission.golden.json>",
  "golden_sha256": "<sha256 of golden.human-adjudicated.eval.ndjson>",
  "human_adjudicated": true,
  "half": "eval",
  "baseline_golden_sha256": "<sha256 of baseline golden-pass1.ndjson>",
  "overrides_digest": "3434343434343434343434343434343434343434343434343434343434343434",
  "verdicts_digest": "2222222222222222222222222222222222222222222222222222222222222222",
  "adjudication_counts": {
    "packets": 3,
    "offices_removed": 1,
    "offices_added": 1,
    "slots_verified": 5,
    "slots_corrected": 2,
    "slots_asserted": 6,
    "slots_rejected": 0,
    "slots_unresolved": 0
  }
}
```

### 4.5 Worked Synthetic Example B — `--format converge-golden` (`B3`, Passing `parseGoldenRecordUnit` & `parseGoldenUnit`)

Output of `engram validate export --format converge-golden --half eval --mission mission.golden.json` over 4 synthetic packets covering every `Verdict` branch (`unanimous` record, `absent` record, mixed `unanimous` + `absent` sub-fields with `unanimous` scalar overflow, and `insufficient` for a `terminal_audit`, partially adjudicated, `uncertain`, or `awaiting-elicitation` packet):

```json
{"id":"pkt-synth-001","fields":{"office":{"verdict":"unanimous","n_runs":2,"n_answered":2,"aligned":[{"fields":{"street":{"verdict":"unanimous","value":"100 Rue Synthétique","n_runs":2,"n_answered":2},"unit":{"verdict":"unanimous","value":"Suite 200","n_runs":2,"n_answered":2},"city":{"verdict":"unanimous","value":"Ville-Exemple","n_runs":2,"n_answered":2},"province":{"verdict":"unanimous","value":"QC","n_runs":2,"n_answered":2},"postal_code":{"verdict":"unanimous","value":"H0H 0H0","n_runs":2,"n_answered":2},"country":{"verdict":"unanimous","value":"Canada","n_runs":2,"n_answered":2},"office_role":{"verdict":"unanimous","value":"hq_ca","n_runs":2,"n_answered":2}}}],"unmatched":[]},"overflow_canadian_offices":{"verdict":"absent","value":null,"n_runs":2,"n_answered":2,"runs":{"human:adjudicated:1":{"value":null,"quote":null},"human:adjudicated:2":{"value":null,"quote":null}}}}}
{"id":"pkt-synth-002","fields":{"office":{"verdict":"absent","n_runs":2,"n_answered":2,"aligned":[],"unmatched":[]},"overflow_canadian_offices":{"verdict":"absent","value":null,"n_runs":2,"n_answered":2,"runs":{"human:adjudicated:1":{"value":null,"quote":null},"human:adjudicated:2":{"value":null,"quote":null}}}}}
{"id":"pkt-synth-003","fields":{"office":{"verdict":"unanimous","n_runs":2,"n_answered":2,"aligned":[{"fields":{"street":{"verdict":"unanimous","value":"250 Avenue Fictive","n_runs":2,"n_answered":2},"unit":{"verdict":"absent","value":null,"n_runs":2,"n_answered":2},"city":{"verdict":"unanimous","value":"Bourg-Test","n_runs":2,"n_answered":2},"province":{"verdict":"unanimous","value":"ON","n_runs":2,"n_answered":2},"postal_code":{"verdict":"unanimous","value":"K1A 0A0","n_runs":2,"n_answered":2},"country":{"verdict":"unanimous","value":"Canada","n_runs":2,"n_answered":2},"office_role":{"verdict":"unanimous","value":"sole_office_ca","n_runs":2,"n_answered":2}}}],"unmatched":[]},"overflow_canadian_offices":{"verdict":"unanimous","value":"true","n_runs":2,"n_answered":2,"runs":{"human:adjudicated:1":{"value":"true","quote":"Five Canadian offices listed in directory"},"human:adjudicated:2":{"value":"true","quote":"Five Canadian offices listed in directory"}}}}}
{"id":"pkt-synth-004","fields":{"office":{"verdict":"insufficient","n_runs":2,"n_answered":0,"aligned":[],"unmatched":[]},"overflow_canadian_offices":{"verdict":"insufficient","value":null,"n_runs":2,"n_answered":0,"runs":{"human:adjudicated:1":{"status":"missing"},"human:adjudicated:2":{"status":"missing"}}}}}
{"type":"summary","mission_digest":"5555555555555555555555555555555555555555555555555555555555555555","runs":["human:adjudicated:1","human:adjudicated:2"],"ids":4,"run_stats":{"human:adjudicated:1":{"answered":3,"failed":0,"missing":1},"human:adjudicated:2":{"answered":3,"failed":0,"missing":1}}}
```

**Line-by-line parser verification:**
- `readConvergeGolden` (`E/src/bench-dossier/ingest-golden.ts:81–118`): single trailing `summary` line, `mission_digest` matches raw `mission.json` SHA-256, `runs` is non-empty (`["human:adjudicated:1", "human:adjudicated:2"]`), `ids === 4 === goldenRows.length`, `run_stats` keys pass `STATS_VAL`.
- `parseGoldenRecordUnit(row, "office", subField)` (`E/src/bench-dossier/metrics-records-score.ts:9–74`) for every `subField ∈ {street, unit, city, province, postal_code, country, office_role}`:
  - `pkt-synth-001` & `pkt-synth-003`: `verdict = "unanimous"`, `recNAns = 2` → `(false) === (2 < 2)` passes `:55`; `kAns = 2 >= 2` passes `:14`; every sub-field has `n_answered = 2` and `unit.kind ∈ {"present", "absent"}` (`!== "insufficient"`) passing `:20–22`; `kAns < 4` skips `subVote.runs` at `:26` and marks the cluster `maj: true` at `:38`!
  - `pkt-synth-002`: `verdict = "absent"`, `recNAns = 2` → passes `:55`; empty `aligned` & `unmatched` passes `:60`; returns `{ kind: "absent" }`.
  - `pkt-synth-004` (terminal-audit, partially adjudicated packet with any `unreviewed` sibling slot, or any slot in `uncertain` / `awaiting-elicitation`): `verdict = "insufficient"`, `recNAns = 0` → `(true) === (0 < 2)` passes `:55`; empty `aligned` & `unmatched` passes `:60`; returns `{ kind: "insufficient" }`.
- `parseGoldenUnit(row, "overflow_canadian_offices", 1)` (`E/src/bench-dossier/metrics-parsers.ts:62–100`):
  - `pkt-synth-001` & `pkt-synth-002`: `verdict = "absent"`, `value = null`, `n_answered = 2` → passes `:72–77, 97`; returns `{ kind: "absent" }`.
  - `pkt-synth-003`: `verdict = "unanimous"`, `value = "true"`, `n_answered = 2` → passes `:72–77, 98`; returns `{ kind: "present", goldSet: Set(["true"]) }`.
  - `pkt-synth-004`: `verdict = "insufficient"`, `value = null`, `n_answered = 0` → passes `:72–80`; returns `{ kind: "insufficient" }`.

---

## 5. CLI Contract (`engram validate …`), Offline Assembly & Security Invariants

### 5.1 Commands, Flags & Exit Codes

Registered as a top-level command group in `E/src/cli.ts`:

```bash
# 1. Build a self-contained offline HTML validator (and/or raw JSON bundle) and optionally resume prior verdicts
engram validate \
  --profile startup-address \
  --capture <capture-dir> \
  --mission <mission.json> \
  [--terminal-audit <terminal-audit.jsonl>] \
  [--results <results.ndjson> | --golden <layer2-golden.ndjson>] \
  [--mode review-proposed|blind-author] \
  [--half-map <half-map.json> --half eval|sealed|all] \
  [--allow-sealed --sealed-score-receipt <metrics.json|sealed-runs-log.json>] \
  [--sealed-slate <sealed-slate.json>] \
  [--scope <scope-ref>] \
  [--model-label <label>] \
  [--run-ref <ref>] \
  [--resume <verdicts.json>] \
  [--author <opaque-reviewer-id>] \
  [--blind-labels] \
  [--sort input|priority] \
  [--max-snapshot-bytes <bytes>] \
  [--theme auto|light|dark] \
  [--ds-shell <path-to-ds-host.html>] \
  [--out-bundle <bundle.json>] \
  [--out <validator.html>]

# 2. Export canonical verdicts per half (eval / sealed / split)
engram validate export \
  --verdicts <verdicts.json> \
  --bundle <bundle.json> \
  --format verdicts|overrides|converge-golden|jsonld|summary \
  [--half-map <half-map.json> --half eval|sealed|split] \
  [--allow-sealed --sealed-score-receipt <metrics.json|sealed-runs-log.json>] \
  [--sealed-slate <sealed-slate.json>] \
  [--mission <mission.json>] \
  [--out <output-file> | --out-dir <output-dir>]

# 3. Verify integrity, ontology conformance, digests, and coverage (aggregates only)
engram validate verify \
  --verdicts <verdicts.json> \
  --bundle <bundle.json> \
  [--allow-sealed --sealed-score-receipt <metrics.json|sealed-runs-log.json>] \
  [--sealed-slate <sealed-slate.json>] \
  [--half-map <half-map.json>] \
  [--bundle-digest <64-hex>]
```

*(At least one of `--out <validator.html>` or `--out-bundle <bundle.json>` is required on `engram validate`. Retain `--out-bundle` for later export and verify.)*

`export` and `verify` require the originating `--bundle <bundle.json>` under the §3.2 sealed-access rules. Validate its `sources`, `entities` and base `streams` (possibly empty), and require the recomputed §2.4 `bundleDigest` to match both manifest and ledger, plus `--bundle-digest` if supplied. Check entry pins against the bundle’s recorded ontology context. Use every in-scope packet and slot, including those with no events, for `effective[]`, packet completeness, summary counts and verify coverage. Replay `events[]` once on the committed base. A streams-only ledger must preserve each corresponding base prefix. If both forms are supplied, echoed streams must match the base or the replay result in scope. Missing inputs, missing required base revisions, invalid references or conflicting histories exit `2`.

- **Exit codes:**
  - `0`: success; stdout emits **aggregates and digests only** (e.g., `half_scope=eval entities=120 html_packets=116 terminal_audit=4 snapshots=264 grounded_citations=412 unverified=9 resumed=47 bundle_sha256=...`).
  - `2`: usage error, unknown profile, missing `--out`/`--out-bundle`, schema failure, snapshot SHA-256 mismatch, `--half-map` without `--half`, sealed-half access/export without valid `--allow-sealed` + `--sealed-score-receipt` (including `--half split` or unsplit exports carrying sealed streams), `--max-snapshot-bytes` in `--mode blind-author`, missing model label in `--results`, or `--resume` digest/entry parse failure (`E/src/scrap/extract.ts:30–32`, `E/src/bench-dossier/ingest-golden.ts:25–33`).
  - `1`: unexpected I/O error.
- **Resume semantics (`--resume <verdicts.json>`):**
  - Input `--resume` is opened read-only and never mutated in place.
  - Accepts either DS's unsealed offline `VerdictLedgerWire` (`events[]`, deterministically sealed onto base streams by `E3b` `sealEntry` per §4.2) or an already-sealed `VerdictLedgerWire` (`streams[]`).
  - Every stream entry is validated with `parseEntry(entry, { live: false })` and replayed via `reduceEntries(..., { stream, subjectVersion, vocabulary: null, fieldSchema: fieldSchemaPin, field: slot.fieldPath })`.
  - When `verdicts.bundleDigest !== computedBundleDigest` (e.g. expanding from the 120-packet `eval` bundle to the post-finalist 241-packet `all` bundle), streams attach by `(entityId, slotKey)`: matching `subjectVersion` stays active (`trusted`/`withheld`), while changed `subjectVersion` marks `currentState.stale = true` (`trust: "withheld"`, `SPEC:121`). Preserve the old entries. E5b receives the AI entry builder as a parameter (E6a1 supplies the `startup-address` implementation). For a fresh proposal, the builder takes `expectedRevision = k` and recomputes the §4.2 AI digests for revision `k+1`, which E5b appends. If an unsealed event’s original base cannot be reconstructed, fail closed and use a ledger sealed with the original bundle. Refuse a resume that would append AI to a blind-authored stream.

### 5.2 Offline Single-File HTML Assembly (Zero Engram UI, Clean Runtime Closure)

- **DS-owned standalone host shell:** Visual layout, phone ergonomics (`390×844`, `>= 44×44 px` touch targets, responsive `Fields | Source` switching, light/dark `--st-*` themes), HTML/PDF highlighting, and strict offline CSP are 100% owned by DS's standalone host shell built around `@sentropic/design-system-svelte`'s `CitationValidator` family.
- **Verbatim two-island injection (`E8a`), published shell snapshot (`E8b`):**
  1. `bundle-html.ts` reads the DS host shell either from a build-time pre-generated static TS module `src/citation-validator/cv-shell.generated.ts` (initialized in `E8a` with `<!-- st-citation-validator-data -->`, then generated by `scripts/gen-cv-shell.mjs` in `E8b` from the released shell, mirroring `E/scripts/gen-st-tokens.mjs:6–24`, keeping the DS package strictly in `devDependencies` so `@sentropic/engram`'s published runtime `dependencies` and `E/scripts/substrate-installed-acceptance.mjs:13–24` `verifyLockedClosure` stay completely free of UI/Svelte/DOM runtime bloat) OR from an explicit `--ds-shell <path>` (used for local dev and unit/E2E tests with a synthetic host shell stub).
     Until the DS shell is published and snapshotted, HTML output requires `--ds-shell`. `--out-bundle` works independently and writes the §2.4 manifest with `sources`, `entities` and `streams` inline at every size.
  2. `E8a` replaces **only** the DS shell's single data placeholder comment (`<!-- st-citation-validator-data -->`) with two non-executable data islands:
     - `<script type="application/json" id="engram-cv-manifest">` carrying `CitationValidatorBundleManifest` (~4–16 KiB UTF-8), and
     - `<script type="application/octet-stream" id="engram-cv-payload" data-encoding="gzip+base64">` carrying gzip-6 (`node:zlib`) compressed `CitationValidatorBulkPayload` (inlined directly into the manifest for tiny fixtures when uncompressed payload <= 256 KiB).
  3. **Zero Engram JavaScript, zero Engram CSS, zero CSP script-hash rewrite.** Non-executable data islands never alter the DS shell's `'sha256-...'` script hash or strict offline CSP (`default-src 'none'; connect-src 'none'; form-action 'none'; frame-src 'none'; base-uri 'none'`).
  4. **Size envelope:** ~0.8–2.2 MiB single-file HTML for 120 `eval` packets (~265 snapshots); ~1.5–4.5 MiB for all 240 groups / 241 packets (532 snapshots, full sanitized prose, zero mid-page truncation), opening directly over `file://` in Airplane Mode on desktop and mobile.

### 5.3 Privacy, Confidentiality & Security Invariants

1. **Local only, zero network egress:**
   - Engram build-time strict tag + attribute allowlist (`E4a`: zero `<script>`, `<style>`, `<img>`, `<video>`, `<audio>`, `<svg>`, `<math>`, `<meta>`, `style`, `src`, `href`, `xlink:href`, `ping`, `formaction`, `on*`), paired with DS's runtime sandboxing/DOMPurify and strict offline CSP (`default-src 'none'; connect-src 'none'`).
   - `E8a` and `E10` fail if any assembled HTML or bundle contains unexpected external `http://` / `https://` active attributes or egress vectors.
2. **Sealed-half unreadability lock (29/11 Addendum + m1):**
   - `--half eval` strips all `sealed` packets and `sealed`-only snapshots before bundle assembly.
   - `--half sealed` and `--half all` require `--allow-sealed` and a verified `--sealed-score-receipt` (with strict 1-element pre-registered `sealedRunsLog` validation under option `(b)`). The same lock applies to `--half split` when the ledger, base bundle or `--half-map` contains a sealed stream or entity. With `--half` omitted, the lock applies when the ledger or base bundle has `partitionScope` of `"sealed"` or `"all"`, or contains a sealed stream or entity. Failure exits `2` before reading or emitting any sealed record.
3. **Zero customer/entity data in logs or error messages:**
   - CLI stdout/stderr emit **aggregates, error codes, field names, and SHA-256 digests only** — never startup names, entity IDs, URLs, addresses, or quotes (`T/tools/lotb/golden/layer2.mjs:32–36`, `score.mjs:54–55`).
4. **Custody & POSIX permissions:**
   - Generated `.html` dossiers, `.json` bundles, `verdicts.json`, `overrides.json`, and adjudicated golden NDJSON files are written with POSIX mode `0600` (`T/tools/lotb/golden-draw.manifest.json:21`; `adjudicate.mjs` enforces `assertCustodyOutPath`, `layer2.mjs:1749–1756`).
   - `--blind-labels` strips entity titles and URLs from all `displayLabel` strings (`"Packet 001 / 120"`).
5. **Synthetic test fixtures only & zero Python:**
   - Every test and fixture across `@sentropic/engram` and `tkm/bench` uses strictly synthetic data (`pkt-synth-001`..`004`, `100 Rue Synthétique, Ville-Exemple, QC H0H 0H0`). Pure TypeScript / Node.js ESM throughout — zero Python.

---

## 6. Test-First Implementation Lots (Engram & TKM Bench Only — Zero DS Lots)

> **Design System Implementation Scope:** Every visual component (`CitationSourceView`, `CitationEntityCard`, `CitationVerdictBar`, `CitationValidator`) and the standalone offline HTML host shell are owned, planned, and implemented independently inside `sent-tech-design-system` against the self-contained **§2 Data Contract**. Zero DS lots appear below.

### 6.1 Workstation Execution Gate & Line-Count Rule (Binding on Every Lot)

Every heavy command (`tsc`, `npm run lint`, `npm run build`, `build:server`, full or multi-file `vitest` runs, mutant batches) MUST run sequentially under the shared workstation lock — never two in parallel.

```bash
nice -n 19 flock /run/user/1000/engram-heavy.lock <command>
```

Keep copies and probes under `/home/antoinefa/.cache-tmp/engram-lanes/<run-name>/` (never `/tmp`), export `TMPDIR` to that directory for gates, and remove the copy on completion. For a gate containing `&&`, pass the whole chain to `sh -ec` under the lock. In a fresh lane build the imported validation module once under the same lock with `npm --prefix engram-memory run build` before checking RED.

Each lot starts with a **RED test** verified failing before production code is written. Count added or modified non-blank, non-comment lines of hand-authored production code, configuration and tests together. Exclude generated lockfiles, generated shell assets, full-file deletions and static JSON fixture data. Fixture paths must still appear in Allowed Files. Accept E1 and E4a under the v0.3.1 count (production code and tests only). E4a also runs the `tsc -p` gate, using the §6.3 probe config if it precedes E3a.

The row budget and the **150-line ceiling per lot** both apply, except that `E4a` executes as 3 cumulative, independently green steps (`A`, `B`, `C`) at most 140 counted lines per step and at most 360 counted lines in total (under §6.1’s v0.3.1 production + test rule, excluding lockfiles and static JSON `html-projection.v1.json`, landed in one merge) and `E11` uses the two additive budgets in §6.3. If the measured diff would exceed an applicable limit, split it into separately budgeted, tested lots before acceptance.

### 6.2 Dependency Graph

```mermaid
flowchart TD
  E1["E1: v0.2.3 additive field Value + parser"] --> E2["E2: Reducer pin eligibility + JSON-LD"]
  E1 --> E3a["E3a: Contract types and bundle/entity validators"]
  E3a --> E3b["E3b: Verdict, ledger, overrides validators and sealEntry"]
  E2 --> E3b
  E4a["E4a: Strict allowlist HTML prep + JSON-LD"] --> E4b["E4b: Snapshot integrity and grounding"]
  E3a --> E4b
  E4b --> E4c["E4c: Post-grounding tail cap and converted provenance"]
  E2 --> E5a["E5a: Iterator, ordering and slot projector"]
  E3b --> E5a
  E5a --> E5b["E5b: Sealed lock and resume"]
  E4b --> E6a1["E6a1: startup-address capture, audit, mission & AI entry"]
  E5b --> E6a1
  E6a1 --> E6a2["E6a2: startup-address results, __presence & blind-author"]
  E6a2 --> E6b["E6b: startup-address Layer-2 golden & half-map"]
  E2 --> E7a["E7a: Per-half verdicts, JSON-LD & summary (+ m1 lock)"]
  E5b --> E7a
  E7a --> E7b["E7b: Overrides (__presence veto) & converge-golden (B3/m4)"]
  E7b -. "overrides.json" .-> T1a["T1a: tkm/bench pure adjudicateGolden + score.mjs tests"]
  T1a --> T1b["T1b: tkm/bench adjudicate.mjs CLI, lock & manifest"]
  E4c --> E8a["E8a: Explicit shell assembler and JSON bundle"]
  E6b --> E8a
  E8a --> E8b["E8b: Snapshot the published DS host shell"]
  DS_SHELL["Published DS offline host shell"] -.-> E8b
  E7b --> E9["E9: CLI wiring (validate / export / verify)"]
  E8a --> E9
  E9 --> E10["E10: E2E privacy, egress, sealed-lock & tarball gate"]
  DS_REL["Published @sentropic/design-system-svelte\nwith CitationSourceView"] -. "after DS ships;\nbefore cited-source-viewer retired" .-> E11["E11: Studio switches off\n@sentropic/cited-source-viewer ^0.2.0\nto DS CitationSourceView"]
```

### 6.3 Engram Lots (`@sentropic/engram` — Data Side, CLI & Studio Cutover)

E3a’s `tsconfig.citation-validator-types.json` extends `./tsconfig.json` with `noEmit: true`, `rootDir: "."`, `allowJs: true` and `"types": ["node"]`. Include `src/citation-validator/**/*` and `tests/citation-validator*.test.ts`, and override `exclude` with `["node_modules", "dist"]` so tests are type-checked. If E4a runs before E3a, use that same config as an untracked probe in the disposable lane copy for its `tsc -p` gate.

Every production file write introduced by this Engram feature uses E8a’s `writeArtifact` helper, including E8b’s generated module and E9’s per-half outputs. E7a/b return export data to the caller. Register the helper’s single filesystem write site in the writer inventory.

| Lot | Depends | RED Tests (written first) | Allowed Files | Deliverable & Budget (Changed Lines) | Gate (under `flock`) |
|---|---|---|---|---|---|
| **E1** | — | Type + parser tests: `{ kind: "field", schema, field, value: "100 Rue Synthétique" }` and `value: null` parse; empty `""`, whitespace-only `rationale`/`classReasonCode`, bad `schema` pin, or extra keys fail; `FIELD_EXTENSION_TERMS` declares `oa:describing` under `PREFIXES.oa`; `export.ts:54` explicitly narrows `v.kind === "note"` so `npm run test:annotation-trust-types` compiles cleanly (`m2`); `lot1`–`lot7` and `PROFILE_VERSION === "0.2.3"` stay untouched & green. | `src/annotation-trust/types.ts`, `src/annotation-trust/parse.ts`, `src/annotation-trust/export.ts`, `src/annotation-trust/field-extension.ts`, `tsconfig.annotation-trust-types.json`, `tests/annotation-trust-field.test.ts` | Additive v0.2.3 `field` Value arm, closed parser, `export.ts` narrowing (`m2`) & extension term · **≤ 135 changed lines** | `npm run test:annotation-trust-types && vitest run tests/annotation-trust*.test.ts` |
| **E2** | E1 | Reducer + JSON-LD tests: `fieldSchema` pin or `field` name mismatch withholds (`trust: "withheld"`); `confirm` → `anchored`, `correct` → `known-error`, ontology `blind` pair from a human `not-shown` assert at rev 1 followed by an AI assert at rev 2; Table B supersede and inquiry transitions (`uncertain` and `needs-elicitation(question)` require an open `aiRev`, deciding post-`uncertain`/post-`awaiting-elicitation` uses `replacesHuman: null`; `confirm → correct/reject(judged: aiRev)`; `veto → assert`; `correct → correct(judged: d)`); `exportStreamJsonLd` emits `oa:describing` + `oa:TextualBody` for non-null and `{ absent: true, schema, field }` (no `oa:TextualBody`) for `null`; `worked-correction.jsonld` unchanged. | `src/annotation-trust/reduce.ts`, `src/annotation-trust/export.ts`, `tsconfig.annotation-trust-types.json`, `tests/annotation-trust-field-reduce.test.ts` | `field` equality, `eligible()` pin check, pairing & W3C-valid JSON-LD 1.1 · **≤ 140 changed lines** | `npm run test:annotation-trust-types && vitest run tests/annotation-trust*.test.ts` |
| **E3a** | E1 | Reuse compatible ontology types. Round-trip `CitationValidatorBundleManifest`, `CitationValidatorBulkPayload` and their entities with deterministic RFC 8785 digests. The CLI bundle validator enforces `sourceId === sha256` (64-hex) on captures and rejects unknown keys, bad digests and non-closed `rejectReasons`. | `src/citation-validator/types.ts`, `src/citation-validator/schemas.ts`, `tsconfig.citation-validator-types.json`, `tests/citation-validator-schemas.test.ts` | §2 data types, `OverridesFile` type, bundle and entity validators · **≤ 150 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-schemas.test.ts` |
| **E3b** | E3a, E2 | Validate `AnnotationVerdictEvent` (`fieldKey`, judged `valueRef`, `null` only on `assert`), `VerdictLedgerWire` (`events[]` or `streams[]`) and `OverridesFile`. `sealEntry` obeys §4.2’s digest, UUID, evidence and blank-text rules and passes `parseEntry`. Reject blank questions and both inquiry actions when a human head exists even if the AI revision is open. | `src/citation-validator/schemas.ts`, `src/citation-validator/seal-entry.ts`, `tests/citation-validator-verdicts.test.ts` | Closed verdict, ledger and overrides validators and deterministic human entry sealer · **≤ 145 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-verdicts.test.ts` |
| **E4a** | — | Split across 3 cumulative steps (`DESIGN-NOTE-e4a-parse5.md` r3): **Step A** — `consumerLockCarriesTheParserClosure` (exact `parse5@7.3.0` + `entities@6.0.1` non-dev closure across root & consumer locks), `sanitizeHtml`/`projectHtmlSnapshot` halves of `captureAndGroundingShareEachScriptSnapshot`, `rawTextAmpersandKeepsTheFollowingParagraph` (explicit-body `xmp`/`noembed`/`noframes` + head-placed `noframes`), `integrationPointBlocksKeepTheirSourceIndices`, `abruptCommentsPreserveBothParagraphsAndMetadata`, `printedScriptsDoNotCreateMetadata` (`plaintext`, `noscript` + nested `noscript`, `template`, `frameset`), `completeJsonLdAtEofRetainsVerbatimBody`, `formWrappedPageKeepsItsProse`, `captureKeepsTitleNoscriptAndControlLabels`, `unwrappedBlocksKeepWordBoundaries`, `utf8BomStripsOnceAndPreservesInteriorUfeff`, `r3` mutant killers (`<address>`, leading empty JSON-LD block), `ALLOWED_HTML_ATTRS` value grammar + dropped page `data-inert-link`, and `html-projection.v1.json` reproduction + locator checks; **Step B** — `packetPrompt` halves across all rows in `tests/scrap-extract.test.ts` + cross-caller parity in `tests/citation-validator-sanitize.test.ts` + restated decoded-prompt hash test (`tests/scrap-import.test.ts:650–661`, `prompt_sha256 === "3ca80b3e5e9253a483484c495ee8451b8256237e58c31e768a93693e9f1d7b9c"`); **Step C** — `parsedProseIsNeverDecodedTwiceInQuoteMatch` (`quoteMatchesPredecoded` wired into `fieldsOf`, preserving raw `quoteMatches`). | `package.json`, `package-lock.json`, `scripts/fixtures/substrate-consumer/package-lock.json`, `scripts/fixtures/substrate-consumer/README.md`, `src/scrap/html-snapshot.ts`, `src/scrap/extract.ts`, `src/scrap/quote-match.ts`, `src/citation-validator/sanitize.ts`, `tests/citation-validator-sanitize.test.ts`, `tests/scrap-extract.test.ts`, `tests/scrap-import.test.ts`, `tests/fixtures/citation-validator/html-projection.v1.json` | Shared `parse5@7.3.0` HTML projector (`engram.html.plainText` v1 & `engram.html.sanitized` v1), capture switch, single-pass claim matcher & v1 vectors · **3 cumulative steps: ≤ 140 counted lines/step, ≤ 360 total** *(excluding lockfiles and `html-projection.v1.json`)* | `npm run build:server && npm run lint && npx --no-install tsc -p tsconfig.citation-validator-types.json && npx --no-install vitest run --configLoader runner --maxWorkers=1 --no-file-parallelism tests/citation-validator-sanitize.test.ts tests/scrap-*.test.ts tests/memory-substrate-tarball.test.ts tests/multi-links-acceptance.test.ts && node scripts/check-no-python.mjs` |
| **E4b** | E4a, E3a | Data-side grounding tests (zero DOM offsets): SHA-256 mismatch throws exit-2 error; direct capture provenance uses `snapshots/<sha256>.html`; exact → `exact` + `textSpan`/`prefix`/`suffix`; `&amp;`/`&nbsp;`/newline → `normalized`; JSON-LD-only → `jsonld` + `jsonLd`; `…`/`[…]` → `elided`; absent → `unverified`; missing file → `missing-snapshot`; `sourceId: null` (`sourceSha256: null`) sets `ontologyCitation: null`. | `src/citation-validator/resolve.ts`, `tests/citation-validator-resolve.test.ts` | SHA-256 verifier + direct capture provenance + text/JSON-LD grounding & EN-L2 dedup · **≤ 145 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-resolve.test.ts` |
| **E4c** | E4b | The optional `--max-snapshot-bytes` tail cap preserves grounded spans and code-point boundaries, sets `truncated` only on truncation and is refused in `blind-author`. A supplied `ConvertedOrigin` maps to bundle-relative provenance without exposing a host path. | `src/citation-validator/resolve.ts`, `tests/citation-validator-resolve.test.ts` | Post-grounding tail cap and converted-source branch (§3.1) · **≤ 120 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-resolve.test.ts` |
| **E5a** | E2, E3b | `input` and `priority` ordering are deterministic. `computeSlotVerdictState` projects `allowedActions` from the reduced stream and slot metadata (`readOnly`, `groupRole`). Table B omits `uncertain` and `needs-elicitation` after a human decision even if the AI revision is still open. | `src/citation-validator/iterator.ts`, `tests/citation-validator-iterator.test.ts`, `tests/fixtures/citation-validator/*.json` | Generic `ValidationIterator`, ordering and `SlotVerdictState` projector · **≤ 145 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-iterator.test.ts` |
| **E5b** | E5a | `--half eval` drops sealed packets and sealed-only snapshots. Sealed/all fail closed without `--allow-sealed` and either verified §3.2 receipt, including the one-element log/slate check. `--resume` seals raw events via E3b, replays validated streams with `fieldSchemaPin` and retains prior revisions on a stale `subjectVersion`. The test passes a stub AI entry builder to the resume function, checks that the builder receives `expectedRevision = k` and verifies that resume appends the returned revision `k+1` (§5.1). | `src/citation-validator/resume.ts`, `tests/citation-validator-resume.test.ts`, `tests/fixtures/citation-validator/*.json` | Sealed-half access guard and read-only `--resume` · **≤ 145 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-resume.test.ts` |
| **E6a1** | E4b, E5b | Capture/audit/mission tests: loads `state.jsonl` + `terminal-audit.jsonl` (accepting `capture_status ?? status`, stripping `stratum_id`) + `mission.json`; appends deterministic synthetic read-only `capture.__terminal_audit` to `fieldSchema` while keeping `mission.digest` over raw `mission.json` bytes; builds the §3.2/§4.2 `AI` envelope with `promptDigest` from `buildPrompt`, `modelVersion` and `runRef`. Different build clocks produce identical `createdAt`, entries and `proposed.valueRef`, including for an undated audit row. | `src/citation-validator/profiles/startup-address-base.ts`, `tests/citation-validator-startup-base.test.ts` | `startup-address` capture/audit/mission loader & `AI` `pipeline` builder · **≤ 140 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-startup-base.test.ts` |
| **E6a2** | E6a1 | Results & slot tests: adapts `results.ndjson` into entity slots using the §3.2 mesh / declared / CLI model precedence and row-declared effort; emits explicit `office[i].__presence` (`value: "present"` with rev-1 `aiEntry`) on every proposed office AND `office[0].__presence` (`value: null`) on empty packets; emits read-only `capture.__terminal_audit` on terminal-audit packets; handles `unverified_quote` (`ontologyCitation: null`), `fields: null`, and `--mode blind-author` (`proposed: null`). | `src/citation-validator/profiles/startup-address-results.ts`, `tests/citation-validator-startup-results.test.ts` | `startup-address` results, `__presence` & `blind-author` slot adapter · **≤ 140 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-startup-results.test.ts` |
| **E6b** | E6a2 | Layer-2 golden + half-map tests: loads synthetic `lotb-golden-layer2-v1` (converged `AI` actor, `ambiguous: true` on `unresolved`/`disputed_correlated`/`retained: false`); auto-materializes `primary.status === "terminal_audit"` when `--terminal-audit` omitted; verifies 120 `eval` / 121 `sealed` / 241 total partitioning & `--blind-labels`. | `src/citation-validator/profiles/startup-address-golden.ts`, `tests/citation-validator-startup-golden.test.ts`, `tests/fixtures/citation-validator/*.json` | Layer-2 golden adapter, half-map partitioning & blind-label guards · **≤ 145 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-startup-golden.test.ts` |
| **E7a** | E2, E5b | Per-half export & `m1` lock tests: deterministically seals unsealed `VerdictLedgerWire.events[]` on matching bundle streams via `E3b` `sealEntry` and counts untouched slots and packets; `--format verdicts`, `jsonld`, and `summary` filter cleanly by `--half eval\|sealed\|split`; requires exit `2` without `--allow-sealed` plus a verified `--sealed-score-receipt` for `--half sealed`, `--half split` with sealed data in the ledger, base bundle or half-map, and omitted `--half` under §4.3 rule 3 (test an eval-only ledger against both `sealed` and `all` base bundle scopes); missing/mismatched base fails closed, outputs byte-identical across runs; `summary` emits value-redacted D2 B `reportEvaluation` aggregates (omitting `confusions[]` raw values) and zero IDs/values/quotes. | `src/citation-validator/export.ts`, `tests/citation-validator-export.test.ts`, `tests/fixtures/citation-validator/*.json` | Per-half `verdicts`, JSON-LD 1.1, redacted `summary` & `m1` sealed lock · **≤ 145 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-export.test.ts` |
| **E7b** | E7a | Overrides & `B3`/`m4` `converge-golden` tests: `--format overrides` records `removedGroups` when `office[i].__presence` reduces to `human.kind === "veto"` (overriding sub-fields), restores `office[i]` after `assert("present")`, and maps both `uncertain` and unclosed `needs-elicitation` (`awaiting-elicitation`) to `label: "unresolved"`; `--format converge-golden` on §4.5's 4-packet synthetic corpus (`unanimous`, `absent`, mixed sub-fields including `correct(null)`, `insufficient` for terminal-audit / `uncertain` / `awaiting-elicitation` / **partially adjudicated packet with unreviewed sibling sub-fields from the base bundle**) passes `readConvergeGolden`, `parseGoldenRecordUnit` (all 7 sub-fields), and `parseGoldenUnit` with zero `N_ANSWERED_MISMATCH`. | `src/citation-validator/export-overrides.ts`, `tests/citation-validator-export-overrides.test.ts`, `tests/fixtures/citation-validator/*.json` | `overrides` (`__presence` precedence) & `B3`/`m4`-clean `converge-golden` exporter · **≤ 145 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-export-overrides.test.ts` |
| **E8a** | E4c, E6b | With `--ds-shell`, inject ONLY `#engram-cv-manifest` and gzip-6 base64 `#engram-cv-payload` at `<!-- st-citation-validator-data -->` per §5.2. Preserve the CSP and add zero Engram JS/CSS. `--out-bundle` alone produces self-contained JSON. The single writer (`write-artifact.js`, `// @ts-check`) creates and replaces custody files with mode `0600`, including an existing `0644` destination. | `src/citation-validator/bundle-html.ts`, `src/citation-validator/cv-shell.generated.ts`, `src/citation-validator/write-artifact.js`, `tests/citation-validator-bundle.test.ts`, `tests/fixtures/multi-links/writer-allowlist.json` | Assembler, placeholder module, explicit shell, raw bundle and registered writer · **≤ 140 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-bundle.test.ts && vitest run tests/multi-links-acceptance.test.ts && npm run build:server && npm run test:substrate-tarball` |
| **E8b** | E8a, published DS offline shell (package and artifact path with `<!-- st-citation-validator-data -->`) | Generate `cv-shell.generated.ts` from the released host artifact via `writeArtifact`. Default HTML uses the published shell, `--ds-shell` still overrides it, and the published runtime closure stays free of DS dependencies. | `scripts/gen-cv-shell.mjs`, `src/citation-validator/cv-shell.generated.ts`, `package.json`, `package-lock.json`, `tests/citation-validator-bundle.test.ts` | Build-time DS shell generator and `devDependency` with locked version · **≤ 100 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-bundle.test.ts && vitest run tests/multi-links-acceptance.test.ts && npm run build:server && npm run test:substrate-tarball` |
| **E9** | E7b, E8a | CLI tests: `engram validate`, `export`, and `verify` with all §5.1 flags (`--scope`, `--terminal-audit`, `--half`, `--allow-sealed`, `--sealed-score-receipt`, `--sealed-slate`, `--ds-shell`, `--out-bundle`, `--bundle`, `--resume`, `--out-dir`); `export` and `verify` require a matching bundle, retain unreviewed coverage and exit `2` on a missing base or digest mismatch. File outputs use `writeArtifact`. Exit `0` aggregates only; bad flags / corrupt snapshot / locked sealed half exit `2` with zero entity leakage. | `src/citation-validator/cli.ts`, `src/cli.ts`, `tests/citation-validator-cli.test.ts` | Top-level `engram validate` / `export` / `verify` CLI wiring · **≤ 145 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && npm run build:server && vitest run tests/citation-validator-cli.test.ts && vitest run tests/multi-links-acceptance.test.ts` |
| **E10** | E9 | E2E conformance tests on a synthetic dual-half mini-corpus (`eval` + `sealed`, multi-office, absent, unverified-quote, elided quote, JSON-LD, terminal-audit) using a synthetic DS host shell stub: byte-identical HTML & JSON bundle under different build clocks, zero egress URLs, zero log leakage, sealed unreadability before receipt + unlock after receipt, `--resume` round-trip across `eval → all` (from unsealed DS `events[]`), per-half export (`overrides`, `converge-golden`, `jsonld`, `summary`), and tarball install closure. | `tests/citation-validator-e2e.test.ts`, `tests/fixtures/citation-validator/synthetic-corpus.json` | Cross-contract privacy, egress, sealed-lock, round-trip & closure gate · **≤ 140 changed lines** *(excluding fixture JSON)* | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator*.test.ts && npm run build:server && npm run test:substrate-tarball` |
| **E11** | Published `@sentropic/design-system-svelte` release shipping `CitationSourceView` *(after DS ships; before `@sentropic/cited-source-viewer` is retired; independent of `E1`–`E10`)* | Studio cutover tests (`B2`): update `studio/src/tests/citedSourceViewer.test.js` and `studio/src/tests/citedSourceResolverSeam.test.js` to mount `CitationSourceView` from `@sentropic/design-system-svelte`, assert zero `@sentropic/cited-source-viewer` references in `studio/package.json`, `studio/vite.config.js`, and `studio/src/**`, and verify markdown, PDF, sandboxed HTML, `sourceHref` (shown when provided, hidden when omitted), `onClose`, provenance-chain hop (`sources/provenance.json` + `resolvedDisplayLabel`), and `Entité \| Sélection` thread sync (`groups` / `scope` / `onScopeChange`). | `studio/package.json`, `studio/package-lock.json`, `studio/vite.config.js`, `studio/README.md`, `studio/src/App.svelte`, `studio/src/lib/citedSources.js`, `studio/src/components/HtmlSourceBody.svelte` *(retired once DS renders `kind: "html"` natively)*, `studio/src/lib/htmlSource.js` *(and `studio/src/tests/htmlSource.test.js`, if retired)*, `studio/src/tests/citedSourceViewer.test.js`, `studio/src/tests/citedSourceResolverSeam.test.js`, plus any other `studio/src/**` file with a demonstrated break caused by the DS upgrade | Upgrade Studio’s DS dependency and replace `@sentropic/cited-source-viewer ^0.2.0` with `CitationSourceView` in the same cutover · **≤ 145 cutover lines plus ≤ 50 lines for DS compatibility repairs in other `studio/src/**` files (≤ 195 combined under the §6.1 exception)** *(excluding `studio/package-lock.json` and full-file deletions)* | `npm --prefix studio test && npm run build:studio && node scripts/assert-studio-app.mjs && vitest run tests/multi-links-acceptance.test.ts` |

### 6.4 TKM Bench Lots (`tkm/bench` — Scorer Adjudication Projector, Split per `M2`)

| Lot | Depends | RED Tests (written first) | Allowed Files (in `tkm/bench`) | Deliverable & Budget (Changed Lines) | Gate (under `flock`) |
|---|---|---|---|---|---|
| **T1a** | E7b | Pure projector & `score.mjs` integration tests on the §4.4 synthetic 3-packet corpus (`pkt-synth-001`..`003`): whole-office rejection removes the office (`offices: []`, `primary.status = "empty"`, candidate hallucination scores `FP` in `executeScore`); human `correct` / `assert` recomputes Canada Post keys (`100 synthetique st`, `H0H0H0`, `t1:QC:H0H0H0`, `t1:ON:K1A0A0`) and D4 `primary`; output sorted by `sha256Hex(id)` with zero summary line; `executeScore` runs untouched. | `tools/lotb/golden/adjudicate-core.mjs`, `tools/lotb/golden/adjudicate-core.test.mjs` | Zero-dep pure `adjudicateGolden` projector importing `layer2.mjs` · **≤ 140 changed lines** | `node --test tools/lotb/golden/adjudicate-core.test.mjs tools/lotb/golden/score.test.mjs` |
| **T1b** | T1a | CLI, custody & manifest tests: `adjudicate.mjs` writes `golden.human-adjudicated.<half>.ndjson` + `layer2.human-adjudicated.<half>.manifest.json` with mode `0600`, enforces `assertCustodyOutPath` (`data/work/lotb/`), passes `verifyLayer2Manifest` (`score.mjs:1326–1354`), and refuses sealed projection (`--half sealed` or sealed overrides) without `--allow-sealed` + verified `--sealed-score-receipt` (both `metrics.json` and 1-element `sealed-runs-log.json` + `--sealed-slate` checks per `m1`). | `tools/lotb/golden/adjudicate.mjs`, `tools/lotb/golden/adjudicate-cli.test.mjs` | Custody-locked CLI & `--layer2-manifest` writer · **≤ 140 changed lines** | `node --test tools/lotb/golden/adjudicate-core.test.mjs tools/lotb/golden/adjudicate-cli.test.mjs tools/lotb/golden/score.test.mjs` |

---

## 7. Open Questions for the Owner (Max 3)

### Q1 — Review Mode & Sequencing Across the 240 Golden Groups (120 `eval` Now, 120 `sealed` Post-Finalist)

Under Owner Decision **D2 B** (`E/spec/SPEC_ONTOLOGY_ANNOTATION_TRUST_AND_FEEDBACK.md:29–34, 142–157`) and the 29/11 Addendum (240 golden groups / 241 member packets: 120 `eval` now, 121 `sealed` member packets unlocked strictly after the single finalist score is recorded), confirming a displayed AI value creates a valid trusted human decision marked `anchored` (kept outside the independent `blind` accuracy rate), while `blind` pairs require a `not-shown` judgment followed by an AI assertion in the same stream. V1 exports the independently authored judgments for separate calibration.

- **Option A (Recommended):** Default to `--mode review-proposed --sort priority` per half — validating the **120 `eval` packets** first (`unresolved`/`disputed`/`majority` surfaced first, one-tap confirmation on `3/3` consensus), then unlocking `--half sealed` (or `--half all` with `--resume`) for the remaining **121 sealed packets** once the finalist sealed score receipt is recorded — while keeping `--mode blind-author` available in the same CLI for an optional 20–30 packet blind calibration pass.
- **Option B:** Run all 241 packets strictly in `--mode blind-author` (no AI values displayed). The reviewer transcribes values across 532 snapshots (heavy on a phone). To measure blind accuracy for each half, TKM must score predictions against the exported judgments.
- **Option C:** Inspect only AI disagreements (`unresolved` / `disputed_correlated` / `majority`, ~35–50 packets per half) and leave `3/3` consensus uninspected. Fastest, but blind to correlated 3-model hallucinations.

**Recommendation:** **Option A** — makes validating all 240 groups genuinely pleasant on desktop and phone while preserving strict D2 B epistemic separation and the 29/11 sealed-half lock.

### Q2 — Ontology Packaging for Extracted Field Values (Additive `v0.2.3` Extension vs. Separate Profile vs. Formal `v0.2.4` Cut)

`engram:annotation-trust-feedback@0.2.3` (`E/src/annotation-trust/profile.ts:10`, `corpus.ts:7–12`, `tests/annotation-trust-lot{1,6,7}.test.ts`) freezes `PROFILE_VERSION = "0.2.3"`, the 36-IRI `standardTerms` table, `worked-correction.jsonld`, and the G0 corpus SHA-256 pins, while `types.ts:14` currently defines `Value` only as `class | note`.

- **Option A (Recommended):** Land the strictly additive `kind: "field"` arm **inside the current `v0.2.3` contract** (`types.ts`, `parse.ts`, `reduce.ts`, `export.ts`, and sibling `field-extension.ts` declaring `oa:describing` under the existing `oa:` prefix). Keeps `profile.ts`, `corpus.ts`, `worked-correction.jsonld`, radar cutover pins, and all `lot1..lot7` tests 100% untouched and green, deferring formal `SPEC_ONTOLOGY_ANNOTATION_TRUST_AND_FEEDBACK.md` §1 promotion to the next scheduled ontology release.
- **Option B:** Create a separate profile `engram:field-validation@0.1.0` with its own parser, reducer, and JSON-LD exporter. Zero edits to `src/annotation-trust/`, but duplicates the §3 state machine and §4 D2 B evaluation engine (diluting D1 A's single-ontology principle).
- **Option C:** Bump `PROFILE_VERSION` to `"0.2.4"` immediately, updating `SPEC_ONTOLOGY_ANNOTATION_TRUST_AND_FEEDBACK.md` §1, `worked-correction.jsonld`, `corpus.ts`, and `lot1`/`lot6`/`lot7` pins in lockstep. Cleanest single-table spec, but churns already-frozen G0 corpus and radar cutover pins.

**Recommendation:** **Option A** — one canonical ontology and reducer shared across immo classifications and engram field extractions with zero breaking churn on frozen v0.2.3 pins.

### Q3 — Boundary for Canada Post Canonicalization & `--layer2-manifest` Generation (`tkm/bench` Lots `T1a`/`T1b` vs. Vendored Tables in Engram)

`T/tools/lotb/golden/score.mjs:498–500, 660–679, 1326–1354` relies on Canada Post canonical `key`s (`canonicalOfficeRecord` + `borough-table.v1.json`) and mandates a `--layer2-manifest` hashing `golden.ndjson`, `T/tools/lotb/golden/layer2.mjs` on disk, `borough-table.v1.json`, and `canonical-tables.v1.json`.

- **Option A (Recommended):** Keep `@sentropic/engram` 100% domain-agnostic (exporting per-half `verdicts.json` and `overrides.json`, plus `converge-golden` for `engram bench-dossier`) and add two small zero-dep lots `T1a`/`T1b` (`T/tools/lotb/golden/adjudicate-core.mjs` + `adjudicate.mjs`, ≤ 140 changed lines each) importing `layer2.mjs` directly to emit `golden.human-adjudicated.<half>.ndjson` + `layer2.human-adjudicated.<half>.manifest.json` accepted verbatim by `score.mjs` with zero scorer edits.
- **Option B:** Vendor `borough-table.v1.json` and the Canada Post canonicalizer into `@sentropic/engram`'s `startup-address` profile and pass `--layer2-manifest` into `engram validate export`. Avoids touching `tkm/bench`, but duplicates ~700 lines of Canadian postal logic inside a generic tool and creates drift risk against `layer2.mjs` (whose file hash `score.mjs:1336` still verifies).
- **Option C:** Modify `score.mjs` to consume `overrides.json` directly at score time. Eliminates the adjudicated NDJSON file, but mutates the frozen scorer whose SHA-256 is audited in `metrics.json` (`score.mjs:1537`).

**Recommendation:** **Option A** — zero Canada Post duplication in engram, zero edits to frozen `score.mjs`, and cryptographically verified before/after scoring on both `eval` and unlocked `sealed` halves.
