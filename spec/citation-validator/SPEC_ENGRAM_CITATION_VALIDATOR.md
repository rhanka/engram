# Engram Citation Validator (Data Engine, Annotation Ontology & DS Contract)

**Version 0.3.5 · LLM-as-judge quorum `effective[]` — two AI judges per citation, cached judge verdicts (§2.4, §4.3 Artifact 1, §5.1) & canonical-ledger re-ingest (Lots `E7c`/`E7d`) · 7 December 2026**

**Specification path:** `design/citation-validator/SPEC_ENGRAM_CITATION_VALIDATOR.md` in the former scratch directory

**Author:** Neon (spec author) · **Status:** Targeted spec fold round 4 after r3 review (`REVIEW-spec-r3-carbon.md`), 28/11 DS-agreement & Studio-switch addendum, and conductor rulings on `m1`–`m4`. Amended in v0.3.2 after Fable 5.2’s Engram lot review (`REASSURANCE-engram-lots-fable.md`, §6), in v0.3.3 for the `parse5` shared HTML projection (`DESIGN-NOTE-e4a-parse5.md` r3), and in v0.3.4 (rounds 1–3 + post-round-3 targeted closure) by Carbon to add Lots `E5c1`/`E5c2` (`validator-contract.v1.json` + `.sha256` shared DS vectors), publication-gate Lots `E5d1`/`E5d2`, pre-`E5c` correction Lot `E5a2`, replay/resume split `E5b1`/`E5b2`, and `E4c` split (`E4c1` + `E4c2a` + `E4c2b`), closing all 10 Round-1 findings (`F1`–`F10`), all 11 Round-2 findings (`REVIEW-spec-v034-r2-chatgpt-pro.md` `R2-01`–`R2-11`), all 8 Round-3 targeted findings (`REVIEW-spec-v034-r3-chatgpt-pro.md` `R3-01`–`R3-08`), both 05/12 DS position blocks (including explicit per-vector `scope: "shared" | "engram-only"` « hors périmètre DS » markers), and `REVIEW-e4b-glm.md` (`Q3`/`Q5`/`Q7`/`Q8`). Amended in v0.3.5 (7 December 2026) after the E7a round-2 review (`REVIEW-e7a-r2-wonder.md`, “Restated 1” `effective[]` scope and “P8” canonical re-ingest) and the owner's 07/12 rulings (see the v0.3.5 changelog in §0.4): `effective[]` is the set of proposed values accepted by a true LLM-as-judge quorum — two independent AI judges evaluating each citation — with judge verdicts cached by digest in a separate digest-bound judge file that `validate`/`export`/`verify`/`--resume` ingest and verify without ever calling a model; the earlier “judges = extraction runs” mapping is withdrawn. The amendment adds the canonical-ledger recompute-compare ingest, re-scopes Lot `E7a`, and adds Lots `E7c`/`E7d` before `E9` (§4.3 Artifact 1, §5.1, §6.2–6.3).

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

#### v0.3.5 changelog — LLM-as-judge quorum `effective[]`, cached judge verdicts & canonical-ledger re-ingest (7 December 2026, owner quick ask + owner rulings on the v0.3.5 design note)

Owner decisions (verbatim, 07/12, quick ask):

- Q « Que doit contenir ce fichier (effective[] du verdicts.json) ? » → « Seules les citations acceptees par un quorum de juges ia ».
- Q « J'ajoute un lot pour que l'outil relise son propre fichier de verdicts ? » → « Oui, lot ajouté (Recommandé) » — option text: new lot before E9; the reader accepts effective, recomputes it and refuses the file if it was altered (recompute-compare).

Owner rulings (verbatim, 07/12) on the three questions left open by the first v0.3.5 draft (threshold, single extraction run, granularity). These rulings **replace** that draft's “one judge = one independent extraction run” mapping in full:

- Q (threshold — what quorum of extraction runs?) → « Il serait plus juste d avoir un vrai llm as juge: 2 ia evaluent chacune des citations et les juge acceptablent ou non. C est assez different et plus tolerant. Je voudrais eviter l avoir un llm as judge a chaque eval mais si c est ce qu il faut c est ce qu on fera »
- Q (slots proposed by a single extraction run?) → « Vrai llm as judge !!!! »
- Q (per-slot or per-citation granularity?) → « Itere avec ma demande »

Owner answers, 07/12 16:20 (decided): the designated pair comes from two different makers; tolerance is set by a per-task judge tuning pass that, after a first evaluation pass, recommends what counts and what fuzz is tolerable for the task's purpose.

- **§2.4, §4.3 Artifact 1, §5.1** — `effective[]` now holds exactly the in-scope proposed values whose citations are accepted by a true LLM-as-judge quorum: **two independent AI judges each evaluate every citation** (proposed value + quote + frozen source context) and return acceptable / not acceptable, tolerantly (a paraphrase or normalised quote that supports the value in its source passage is acceptable). A citation is accepted only when **both** judges accept it; a value-level `EffectiveEntry` carries exactly its accepted citations. Judge verdicts live **outside** the ontology streams in a separate digest-bound judge file (`engram.citation-validator.judge-verdicts/v1`, §4.3 Artifact 1) whose records are cached by a digest of (citation, value, source snapshot, field, judge model + prompt), so each unchanged citation is judged once and reused across evaluations — honouring « Je voudrais eviter l avoir un llm as judge a chaque eval » without weakening the quorum. Engram itself never calls a model inside `validate`/`export`/`verify`/`--resume` (offline, deterministic): a separate judge pass produces the judge file and `validate`/`export`/`verify`/`--resume` ingest, bind and verify it. Extraction-run agreement (`slot.proposed.agreement`, `ambiguous`) no longer gates `effective[]`, so single-run (`--results`) slots are judged exactly like converged ones. Normative judge identities/records, cache-key preimage, quorum, disagreement/missing (fail closed), human-decision (`confirm` keeps, `correct`/`assert`/`reject` remove) and stale rules, `EffectiveEntry`/`CanonicalVerdictsFile` types, and the tamper-evident canonical ingest (accept `effective` + `judgeEvidenceDigest`, recompute both, refuse on mismatch with exit `2`) are defined in §2.4 and §4.3 Artifact 1; §5.1 adds the judge-file input (`--judge-verdicts`). Explicit absence (`value: null`) carries no citation to judge and is therefore never in `effective[]` under v0.3.5.
- **§6.2–6.3** — Lot `E7a` is merged (`origin/main` `c157052`) on its core (per-half sealed `streams[]`, JSON-LD, redacted summary, `m1` lock) with `effective` omitted; two follow-up lots land before `E9`: `E7c` (judge-record ingest + LLM-judge quorum projector, including the `EffectiveEntry`/`CanonicalVerdictsFile` types) and `E7d` (canonical-ledger recompute-compare ingest, closing P8, owner approved). No engram judge-runner lot is added in this spec: the judge pass stays a separate producer step under the §4.3 producer contract, like the `--results`/`--golden` producers. `E9`/`E10` dependencies and gates are updated accordingly. Each lot stays within the §6.1 150-line ceiling. The three questions above are resolved by the owner rulings quoted in this changelog and are retired as open points; this fold also closes the still-applicable findings of the v0.3.5 adversarial review (`REVIEW-v035-ember.md` F1 canonical `events` prohibition, F2 types landing with `E7c`, F4 `E7d → E10` graph edge, F5 non-empty strings, F6 `B_ledger` wording, F7 canonical-completeness sentence; F3 and F8 are obsolete with the withdrawn extraction-run mapping).
- **No `validator-contract.v1.json` impact:** judge records never enter `streams[]` (a judge `Entry` would need a new ontology actor/action arm and new shared `SlotVerdictState` semantics) and `effective[]` stays an Engram canonical-export projection only; `SlotVerdictState`, `sealEntry`, `bundleDigest`, `verdictsDigest`, `intents[]`/`slotStates[]`/`iteration[]` semantics and the DS-emitted wire (`events[]`, no `effective`, no judge data) are unchanged, so no v1 vector byte changes (see §4.3 Artifact 1, “Contract-vector impact”).

#### v0.3.4 changelog — Shared `validator-contract.v1.json` vectors, DS replay scope, R3 targeted closures & E4b/E4c closures

- **§2.2–2.5, §3.1, §3.2, §4.1–4.2, §5.1, §5.3, §6.1–6.3, §8** — Adds Lots `E5c1` + `E5c2` (`Depends: E5a2, E5d2`), protected Git-anchor CI immutability gate Lots `E5d1` + `E5d2`, pre-`E5c` correction Lot `E5a2`, replay/resume split `E5b1` + `E5b2`, and split `E4c1` + `E4c2a` + `E4c2b`, folding `REVIEW-spec-v034-chatgpt-pro.md` (`F1`–`F10`), `REVIEW-spec-v034-r2-chatgpt-pro.md` (`R2-01`–`R2-11`), `REVIEW-spec-v034-r3-chatgpt-pro.md` (`R3-01`–`R3-08`), and both 05/12 DS rulings:
  - **Original-base target classification, digest-preserving `confirm` & unsealed `valueRef` refusal (`F1`, `R2-01`, `R3-01`, DS position):** Both Engram and DS classify targets **exclusively by `targetRef.revision` relative to the original committed `baseEntryCount`** (`<= baseEntryCount` committed vs. `> baseEntryCount` unsealed, never via `targetRef.contentDigest !== undefined`), assert `contentDigest` presence on committed references and `contentDigest === undefined` on DS unsealed references before comparing states, copy validated committed `targetRef` (`contentDigest` included) on `confirm`, and refuse any supplied `contentDigest` on an originally unsealed target — including the exact eventual sealed `Entry.contentDigest`.
  - **Cross-repo conformance scope matrix, pre-parse `scope` filtering & anti-relabelling guards (`R2-02`, `R3-02`, `R3-08`, DS position & request):** Explicit 6-row Engram vs. DS conformance table (`Table 2.5-C`), required per-vector `scope` field (`"engram-only"` = « hors périmètre DS » filtered out by DS **before** parsing Engram-specific payloads), shared `event.intent.judgedRevision === targetRef.revision` guard across all judging intents, explicit `"shared"` vs. `"engram-only"` refusal taxonomy with mandatory scope-locked coverage preventing relabelling shared cases, independently supplied `orderedEntities` on `"shared"` `iteration[]` vectors, and mandatory manual DS verification against Engram's authoritative published digest in `v1` (`R3-08`).
  - **Three-phase replay completeness, non-stale re-confirmation, originating-context historical replay & frozen-ontology guarantees (`F2`, `F3`, `R2-03`–`R2-06`, `R2-11`, `R3-03`, `R3-06`, `R3-07`):** Unconditional Phase-A validation requiring integer `baseEntryCount`, matching `priorEvents.length`, strictly increasing chronological `seq`, and byte-content `canonicalBytes` equality on both `slotStates[]` and `intents[]` `priorEvents` (`R3-06`), plus `E5a2` independent RED tests and `E5c1`/`E5c2` harness self-checks for corrupted states, bad scopes, and flipped outcomes (`R3-07`); non-stale same-revision re-confirmation scoping and `canCorrect` on every Table B `correct` row (`R2-04`); `E5b1`/`E5b2` separation of committed base-prefix verification from newly appended validation, validation of historical sealed entries against their verified **originating** bundle context (`--resume-bundle`, recovering policy, `mode`, `fieldSchemaPin`, and `subjectVersion`) over reconstructable wire invariants only, and fail-closed missing-context refusal (`R3-03`); and `kind: "field"` historical-version stale-veto scoping plus `E5b2` `slot.proposed` `k+1` update (`R2-06`).
  - **Protected Git-anchor `v1` immutability gate (`F5`, `R2-07`, `R3-04`):** Lots `E5d1` + `E5d2` merge before `E5c1`/`E5c2`, wiring protected base-branch workflow `.github/workflows/validator-contract-immutability.yml` + base-blob execution in `typescript-ci.yml` + `scripts/check-validator-contract-immutability.mjs`, computing `maxExistingN` over the **union** of protected anchors, requiring complete `.json`/`.sha256` pairs with actual `sha256Hex` verification on every new version, and failing closed on unresolved anchors or gate-file edits.
  - **`E4c1`/`E4c2a`/`E4c2b` split, `Q8` string-type zero-I/O fix, conservative AST tail cap, raw-source custody & canonical `f.key` (`F6`–`F10`, `R2-08`–`R2-11`, `R3-05`):** `E4c1` adds `typeof sha256 === "string"` + instrumented zero-read snapshot tests (`E4c1 → E6a1`), Pass-4-scoped marker-only rejection, converted provenance, and `M07`/`M17` pins; `E4c2a` + `E4c2b` define deterministic AST boundaries (including zero-text nodes and atomic `<noscript>`), conservative deterministic bisection without assuming monotonicity, private SHA-256-verified raw-snapshot custody into `capFrozenSources` (zero AST rebuild from `sanitizedHtml`, zero raw bytes in bundle), all four evidence-preservation conditions, and best-effort skip (`E8a` source-wide integration); `E6b` requires `f.key: string | null`, pins `null`-vote inclusion in fallback `nExtracting`, and validates all `snapshot_sha256s` candidates up front; §8 records explicit post-`v1` open points.

#### 0.4.0 Review v0.3.4 Closure Table (Rounds 1–3 + R3 Targeted Corrections)

| Finding | Round-3 Status | Post-R3 Targeted Closure | Normative Sections & Merged-Code Verification (`origin/main` `f81a404dd`, `T/` `8850ed5`) |
|---|---|---|---|
| **F1 / R2-01 / R3-01** | PARTIAL (`R3-01`) | **CLOSED** | §2.3 invariant 6 & `m4`, §2.5.3–2.5.6, §4.2, §5.1, §6.3 `E5a2`/`E5b1`/`E5c1`/`E5c2`: targets classified exclusively by `targetRef.revision <= baseEntryCount` (original committed base count) vs. `> baseEntryCount` in both repos; committed digest presence and DS unsealed digest absence asserted before state comparison; negative vector supplying eventual sealed `contentDigest` on `judgedRevision > baseEntryCount` refused (`src/citation-validator/iterator.ts:18`, `seal-entry.ts:16`). |
| **R2-02 / R3-02** | PARTIAL (`R3-02`) | **CLOSED** | §2.3 invariant 6, §2.5.1, §2.5.3–2.5.4, Table 2.5-C, §4.2, §6.3 `E5c1`/`E5c2`: shared guard `event.intent.judgedRevision === targetRef.revision` on all judging intents; explicit `"shared"` vs. `"engram-only"` refusal classification; DS filters `v.scope === "shared"` before parsing Engram payloads; mandatory scope-locked coverage forbids relabelling shared cases (`src/citation-validator/iterator.ts:26–39`). |
| **F2 / R2-03** | CLOSED | **CLOSED** | §2.5.4, §6.3 `E5c1`/`E5c2`: 3-phase replay — Phase A unconditionally validates `context`, `entries` (`parseEntry`), `proposed`, `initialState`/`prevState`, and `priorEvents`; Phase B catches only candidate `parseVerdictEvent`, Step-B2 guards, `sealEntry`, and candidate `reduceEntries` `"annotation-trust: "` errors; Phase C compares `accepted`, `expected.state`, and `expected.replacesHuman` outside `try/catch` (`src/citation-validator/schemas.ts:70–72`, `src/annotation-trust/parse.ts:29`, `reduce.ts:38`). |
| **R2-04** | CLOSED | **CLOSED** | §2.2, §2.3 `m4`, §2.5.4, §4.2 Table B, §6.3 `E5c1`/`E5c2`: re-confirmation refusal restricted to `!prevState.stale && prevState.humanHead?.action === "confirm" && judgedRevision === prevState.humanHead.selectedRevision`; stale `confirm` → fresh AI `confirm` permitted even on equal text; `canCorrect` required on every Table B `correct` row (`src/annotation-trust/reduce.ts:89–95`, `iterator.ts:14–17`). |
| **R2-05 / R3-03** | PARTIAL (`R3-03`) | **CLOSED** | §2.5.6, §4.2, §5.1, §6.3 `E5b1`/`E5b2`/`E7a`/`E9`: separates committed base-prefix verification (`0 .. B_len - 1`) from newly appended validation (`>= B_len` / `events[]`); recovers verified originating slot policy, `mode`, `fieldSchemaPin`, and `subjectVersion` from digest-verified originating bundles (`--resume-bundle`, human `receiptRef` prefix); enforces only reconstructable wire invariants on sealed streams and fails closed on missing context. |
| **F3 / R2-06** | CLOSED | **CLOSED** | §2.2, §2.5 Table 2.5-A, §4.1 item 4, §4.2 Table B, §5.1, §6.3 `E5a2`/`E5b2`: stale-veto `headGone` predicate scoped strictly to `t.value.kind === "field"` and `entries[head.decision - 1].subjectVersion !== e.subjectVersion` (`src/annotation-trust/reduce.ts:115–119`, `tests/annotation-trust-lot4a.test.ts:127–150, 178`, `export.ts:21–23`); old AI-only stream at changed `subjectVersion` without fresh proposal projects `allowedActions: ["assert"]` with `proposed: null`; `E5b2` updates `slot.proposed` to appended `k+1` revision & digest. |
| **F4** | CLOSED | **CLOSED** | §2.2, §2.5 Table 2.5-A, §4.2 Tables A & B (`canCorrect = !slot.readOnly && slot.groupRole !== "presence"`). |
| **F5 / R2-07 / R3-04** | PARTIAL (`R3-04`) | **CLOSED** | §2.5.2, §6.2, §6.3 `E5d1`/`E5d2`/`E5c2`/`E10`: Lots `E5d1` + `E5d2` merge before `E5c1`/`E5c2`, executing `scripts/check-validator-contract-immutability.mjs` from protected base-branch workflow `.github/workflows/validator-contract-immutability.yml` + base-blob runner in `typescript-ci.yml`, computing `maxExistingN` over the union of protected anchors, verifying complete `.json`/`.sha256` pairs + actual `sha256Hex`, and failing closed on unresolved anchors or gate edits (`typescript-ci.yml:20–44`, `no-coauthor-trailer.yml:35–40`). |
| **F8 / R2-08 / R3-05** | PARTIAL (`R3-05`) | **CLOSED** | §3.1 item 4, §6.2, §6.3 `E4c2a`/`E4c2b`/`E8a`: defines `projectionUtf8Bytes`, source-wide retention floor, deterministic `parse5` AST prefix boundaries (including zero-text nodes and atomic `<noscript>`), conservative deterministic bisection without assuming monotonicity, private SHA-256-verified raw-snapshot accessor into `capFrozenSources` (no AST rebuild from `sanitizedHtml`, no raw bytes in bundle), all four evidence-preservation conditions, and best-effort skip (`src/scrap/html-snapshot.ts:39–84`). |
| **F6 / R2-09** | CLOSED | **CLOSED** | §3.1 compatibility matrix, §3.2 item 5, §6.2, §6.3 `E4c1`/`E6a1`/`E6b`: reclassifies `Q8` as an `E4c1` production fix (`typeof sha256 === "string"` before `/^[0-9a-f]{64}$/` in `src/citation-validator/resolve.ts:15, 55` + injectable/instrumented snapshot reader asserting `0` calls), wires `E4c1 → E6a1`, and validates all `snapshot_sha256s` candidates up front in `E6b` (`[validFirst, malformedSecond]` → `0` reads). |
| **F7 / R2-10** | CLOSED | **CLOSED** | §3.2 item 5, §6.3 `E6b`: requires canonical own property `f.key: string \| null` (`T/tools/lotb/golden/layer2.mjs:1508–1510`, `SchemaFailure` exit `2` if missing; zero fallback to `f.value`, zero Canada Post logic in Engram) and pins `null`-vote inclusion in fallback `nExtracting = Object.keys(f.votes ?? {}).length` (`layer2.mjs:1134, 1138`). |
| **F9 / R3-06 / R3-07** | PARTIAL (`R3-06`, `R3-07`) | **CLOSED** | §2.5.4, §6.1–6.3 `E5a2`/`E5d1`–`E5d2`/`E5c1`–`E5c2`/`E4c1`–`E4c2b`/`E5b1`–`E5b2`/`E6b`: integer `baseEntryCount`, matching `priorEvents.length`, chronological `seq`, byte-content `canonicalBytes` equality on `priorEvents` (`R3-06`); explicit pre-fix RED tests in `E5a2`, harness mutation self-checks in `E5c1`/`E5c2`, and split ceilings on all four at-risk lots (`R3-07`), and raises the unsplit `E5a2` ceiling from ≤ 120 to ≤ 135 to hold the independent RED tests `R3-07` mandates (conductor authorization, 06/12, after the targeted GLM check). |
| **F10** | CLOSED | **CLOSED** | §3.1, §6.3 `E4c1` (`M07` `toStrictEqual({})`, `M17` `" alpha "` → `[1, 8]`, enacted `E4c1`/`E4c2a`/`E4c2b` split). |
| **R2-11** | CLOSED | **CLOSED** | §2.3 invariant 4, §2.5.4, §3.1 Pass 4, §4.2 Tables A & B: (1) human-only `review-proposed` `assert` (incl. `veto → assert`) uses `{ proposal: "shown", shown: [] }`; (2) marker-only rejection scoped to Pass 4 while literal `"..."` grounds in Pass 1 (`resolve.ts:37–48`); (3) per-step `expectedState` on `slotStates[]`; (4) `expected.replacesHuman` defined as next-event supersede pointer; (5) `Entry` reproduction defined as RFC 8785 byte-content `canonicalBytes` equality (`src/ontology-guardian/canonical.ts:60`, `R3-06`). |
| **R3-08** | MINOR (`R3-08`) | **CLOSED** | §2.5.2, §8 `OP-4`: manual independent verification of DS's copied `validator-contract.v<N>.json{,.sha256}` and test literal against Engram's authoritative merged `origin/main` digest is mandatory on initial `v1` publication and every subsequent synchronization until automated CI sync lands. |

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
  /**
   * True for slots that prohibit `"correct"` (in-place value replacement, e.g. terminal source audit status).
   * Explicit exception: `readOnly` prohibits `"correct"`, NOT initial `"assert"` when no open AI proposal exists
   * for the active `subjectVersion` (e.g. `blind-author` mode, unproposed slots, or stale slots without a fresh
   * AI proposal) and NOT post-`veto` `"assert"` restoration (§2.5 Table 2.5-A, §4.2 Tables A & B).
   */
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
   * Legal ontology actions currently enabled for this slot (let `canCorrect = !readOnly && groupRole !== "presence"`
   * and `openFreshAi = ai !== null && ai.subjectVersion === subjectVersion && aiValidation ∈ {"unreviewed", "uncertain", "awaiting-elicitation"}`):
   * - Open current-version AI proposal (`humanHead === null && openFreshAi`):
   *   `canCorrect ? ["confirm", "correct", "reject", "uncertain", "needs-elicitation"] : ["confirm", "reject", "uncertain", "needs-elicitation"]`.
   * - Stale prior human decision (`stale === true`) with `openFreshAi` (`proposed !== null` at `subjectVersion`):
   *   `canCorrect ? ["confirm", "correct", "reject"] : ["confirm", "reject"]` (`"confirm"` enabled even after a stale `"confirm"`
   *   or equal textual value per `R2-04`; inquiries omitted because `ReadModel.human !== null`).
   * - Active value decision (`!stale && humanHead?.kind === "value"`):
   *   in `blind-author` (`humanHead.action === "assert"`): `["assert"]`;
   *   in `review-proposed` (`confirm`, `correct`, or `assert`): `canCorrect ? ["correct", "reject"] : ["reject"]` (same-revision re-confirm and inquiries omitted).
   * - Veto (`!stale && humanHead?.kind === "veto"`), unproposed/empty stream (`humanHead === null && !openFreshAi` — including an old
   *   AI-only stream whose `ai.subjectVersion !== subjectVersion` has no fresh AI proposal at `subjectVersion`, `proposed === null` per `R2-06`),
   *   or stale human decision without `openFreshAi` (`stale && !openFreshAi`): `["assert"]` (re-rejecting a terminal rev is illegal; `readOnly` keeps `"assert"`).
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
 * 4. Exposure rule (parse.ts:60, 73; R2-11.1):
 *    - On unjudged `assert`: `exposure` MUST be `{ proposal: "not-shown" }` iff `mode === "blind-author"` (v1 streams carry no AI revisions),
 *      and MUST be `{ proposal: "shown", shown: displayedAiRevisions }` in `mode === "review-proposed"` (including `shown: []` on human-only
 *      `review-proposed` streams — initial unproposed `assert`, human-only `veto → assert`, and stale human-only `assert`).
 *    - On all five per-value commands (`confirm`, `correct`, `reject`, `uncertain`, `needs-elicitation`): `exposure` MUST be
 *      `{ proposal: "shown", shown }`, where `shown` is `[...displayedAiRevisions]` when `intent.judgedRevision ∈ displayedAiRevisions`
 *      and `[...displayedAiRevisions, intent.judgedRevision]` when judging a human value revision `d ∉ displayedAiRevisions`.
 * 5. Citations rule (parse.ts:94): citations[] contains ONLY OntologyCitationWire entries with
 *    non-empty trimmed source_file (never null-sourceId placeholders); [] is always valid.
 * 6. Unified target, digest preservation & supersede rule (R2-01, R3-01, R3-02 & 05/12 DS position):
 *    - Active target resolution: when `humanHead === null || stale`, the active target `(targetRef, targetValue)` is
 *      `(proposed.valueRef, proposed.value)` when `proposed !== null`, else `(null, null)`; when `!stale && humanHead.kind === "value"`,
 *      it is `(humanHead.selectedValueRef, humanHead.value)`; when `!stale && humanHead.kind === "veto"`, it is `(null, null)`.
 *    - Shared judging-intent target & original-base digest rule (`R3-01`, `R3-02`): let `baseEntryCount` denote the **original committed
 *      stream length** at the start of the offline session (before any session events are appended; `baseEntryCount` NEVER advances as
 *      offline session events are replayed). On `assert`, `valueRef` MUST be `null`. On all five judging intents (`confirm`, `correct`,
 *      `reject`, `uncertain`, `needs-elicitation`), `targetRef` MUST be non-null, `valueRef` MUST be non-null, and **both
 *      `intent.judgedRevision === targetRef.revision` and `valueRef.revision === targetRef.revision` MUST hold (`R3-02`)**.
 *      Targets MUST be classified **exclusively by `targetRef.revision` relative to the original committed `baseEntryCount` in both
 *      Engram and DS (`R3-01`)** — NEVER by checking `targetRef.contentDigest !== undefined` (which is true on Engram's sealed prefix even
 *      when `targetRef.revision > baseEntryCount`):
 *      *Committed targets* (`targetRef.revision <= baseEntryCount`): `targetRef.contentDigest` MUST be present (`!== undefined`) in both
 *      Engram and DS; `valueRef.contentDigest` MAY be omitted or equal `targetRef.contentDigest` (supplying a mismatched `contentDigest`
 *      MUST be refused); on an accepted `confirm`, `selectedValueRef` is projected by copying the validated `targetRef` as is
 *      (`contentDigest` included).
 *      *Originally unsealed offline targets* (`targetRef.revision > baseEntryCount`): DS never synthesizes a reference or digest
 *      (`targetRef.contentDigest` MUST be `undefined` on DS), and `valueRef` MUST omit `contentDigest` (`valueRef.contentDigest === undefined`,
 *      i.e. `{ revision: judgedRevision }`); supplying **any** `contentDigest` when `targetRef.revision > baseEntryCount` — **even if it
 *      equals Engram's eventual sealed `Entry.contentDigest` for that revision** — MUST be refused by both DS and Engram (`R3-01`).
 *    - When humanHead === null: if `proposed !== null` (`openFreshAi`), all five per-value commands target `proposed.valueRef`
 *      (`valueRef.revision === proposed.aiRevision`, `replacesHuman: null`); otherwise (`proposed === null`, empty stream or old AI-only
 *      stream at an earlier `subjectVersion`), ONLY `assert` (`valueRef: null`, `replacesHuman: null`) is permitted.
 *    - When stale === true (`humanHead` from an older `subjectVersion`): if a fresh open AI proposal exists for
 *      the active `subjectVersion` (`proposed !== null`), `confirm` / `correct` (if `canCorrect`) / `reject` MUST target
 *      `proposed.valueRef` (`revision = proposed.aiRevision`, `replacesHuman = humanHead.decisionRevision` — `confirm` permitted even after
 *      a stale `confirm` or equal text per `R2-04`); otherwise (`proposed === null`), ONLY `assert` (`valueRef: null`,
 *      `replacesHuman = humanHead.decisionRevision`) is permitted.
 *    - When !stale && humanHead?.kind === "value" (confirm, correct, or assert in review-proposed mode):
 *      follow-up `correct` (if `canCorrect`) or `reject` MUST target `humanHead.selectedValueRef`
 *      (`revision = humanHead.selectedRevision` — which is `aiRevision` after `confirm` because
 *      `reduce.ts:90-95` never inserts `confirm`'s decision revision `d` into `values`, and is
 *      `decisionRevision` after `correct` or `assert`) with `replacesHuman = humanHead.decisionRevision`.
 *      In `blind-author` mode, replacing a prior `assert` emits `assert` with `valueRef: null` and
 *      `replacesHuman = humanHead.decisionRevision`.
 *    - When !stale && humanHead?.kind === "veto": ONLY `assert` (`valueRef: null`, `replacesHuman =
 *      humanHead.decisionRevision`) is permitted.
 *    - `uncertain` and `needs-elicitation` are permitted ONLY when a current-version open `aiRevision` exists AND
 *      `humanHead === null`.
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

#### Optimistic Client-Side `SlotVerdictState` Projection (`m4`, `R2-01` & 05/12 DS Position)

DS never duplicates `E/src/annotation-trust/reduce.ts`, **never synthesizes a `ValueRefWire` digest, and never computes or recomputes any cryptographic digest**. During an offline `file://` session (before running `engram validate --resume`), DS applies this closed 6-row projection `nextSlotVerdictState(prev, event, mode, slot, proposed)` — where `mode: ValidationMode`, `slot: Pick<EntityFieldSlot, "readOnly" | "groupRole">`, and `proposed: Pick<NonNullable<EntityFieldSlot["proposed"]>, "valueRef" | "value"> | null` — when `onVerdict(event)` resolves (let `d = event.expectedRevision + 1`, `canCorrect = !slot.readOnly && slot.groupRole !== "presence"`, and `(targetRef, targetValue) = prev.humanHead === null || prev.stale ? (proposed!.valueRef, proposed!.value) : (prev.humanHead.selectedValueRef!, prev.humanHead.value)` on judging intents). Across all rows, `subjectVersion`, `aiRevision`, and `displayedAiRevisions` carry forward from `prev`; `stale` becomes `false` on `confirm | correct | reject | assert` and remains `prev.stale` on `uncertain | needs-elicitation`; `humanHead` carries `actorRef: event.actorRef`, `decidedAt: event.recordedAt`, optional `rationale` trimmed and included **iff** non-empty (key omitted otherwise), and optional `rejectReason` included **only** on `reject` (`kind === "veto"` — omitted on `confirm | correct | assert`, even when `event.intent.classReasonCode` is supplied, because `classReasonCode` lives on the sealed `Entry` and is not a key of `HumanDecisionSummary`):

| `event.intent.kind` | `revision` & `aiValidation` | `humanHead` | `effectiveValue` & `trust` | `allowedActions` |
|---|---|---|---|---|
| `confirm` | `d`; `aiValidation = "confirmed"` if `judgedRevision === prev.aiRevision` (else `prev.aiValidation`) | `{ decisionRevision: d, kind: "value", action: "confirm", selectedRevision: judgedRevision, selectedValueRef: targetRef, judgedRevision, value: targetValue, ...(rationale ? { rationale } : {}), actorRef, decidedAt, evaluationRole: "anchored" }` *(copies validated committed `targetRef` — i.e. `proposed.valueRef` — **as is, `contentDigest` included**, even when `event.valueRef.contentDigest` was omitted; `R2-01`)* | `targetValue` / `"trusted"` | `canCorrect ? ["correct", "reject"] : ["reject"]` (same-revision re-confirm omitted; `uncertain`/`needs-elicitation` omitted) |
| `correct` | `d`; `aiValidation = "corrected"` if `judgedRevision === prev.aiRevision` (else `prev.aiValidation`) | `{ decisionRevision: d, kind: "value", action: "correct", selectedRevision: d, selectedValueRef: { revision: d }, judgedRevision, value: event.intent.value, ...(rationale ? { rationale } : {}), actorRef, decidedAt, evaluationRole: "known-error" }` *(new unsealed human value carries no `contentDigest`)* | `event.intent.value` / `"trusted"` | `canCorrect ? ["correct", "reject"] : ["reject"]` |
| `reject` | `d`; `aiValidation = "rejected"` if `judgedRevision === prev.aiRevision` (else `prev.aiValidation`) | `{ decisionRevision: d, kind: "veto", action: "reject", selectedRevision: null, selectedValueRef: null, judgedRevision, value: null, rejectReason: event.intent.reason, ...(rationale ? { rationale } : {}), actorRef, decidedAt, evaluationRole: "known-error" }` | `null` / `"withheld"` | `["assert"]` (re-rejecting terminal rev is illegal) |
| `assert` | `d`; `prev.aiValidation` unchanged | `{ decisionRevision: d, kind: "value", action: "assert", selectedRevision: d, selectedValueRef: { revision: d }, judgedRevision: null, value: event.intent.value, ...(rationale ? { rationale } : {}), actorRef, decidedAt, evaluationRole: null }` *(new unsealed human value carries no `contentDigest`)* | `event.intent.value` / `"trusted"` | `mode === "blind-author" ? ["assert"] : (canCorrect ? ["correct", "reject"] : ["reject"])` |
| `uncertain` | `d`; `aiValidation = "uncertain"` | `null` (`reduce.ts:84–88, 213`) | `null` / `"withheld"` (`reduce.ts:213`) | Unchanged (`prev.allowedActions`) |
| `needs-elicitation` | `d`; `aiValidation = "awaiting-elicitation"` | `null` (`reduce.ts:84–88, 213`) | `null` / `"withheld"` (`reduce.ts:213`) | Unchanged (`prev.allowedActions`) |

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
  readonly index: number;              // 0-based active entity index (initializes at 0 without eager getItem(0); §2.5 Table 2.5-B)
  readonly total: number;              // total entities in session (e.g. 120 or 241)
  readonly reviewedCount: number;      // entities with decidedSlots === totalSlots over active required slots (excluding stale decisions & vetoed-group members; §2.5 Table 2.5-B)
  readonly hasPrev: boolean;
  readonly hasNext: boolean;
  readonly nextUnreviewedIndex: number | null; // wraps (i > index then i < index), strictly excluding i === index (null if index is the sole unreviewed entity)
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
  readonly index: number;              // 0-based position in the ordered queue (orderEntities(entities, sort))
  readonly entityId: string;
  readonly displayLabel: string;
  readonly partition?: string;         // omitted when entity.partition === undefined (§2.5 Table 2.5-B)
  readonly priorityTag?: string;       // omitted when entity.priorityTag === undefined (§2.5 Table 2.5-B)
  readonly decidedSlots: number;       // active required slots with humanHead !== null && !stale (§2.5 Table 2.5-B)
  readonly totalSlots: number;         // active required slots (readOnly included; members of actively vetoed presence groups excluded)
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
 * - `effective` + `judgeEvidenceDigest` (v0.3.5) form an Engram canonical-export projection only:
 *   the DS shell NEVER emits either key. They are present together or not at all. When present they
 *   MUST accompany sealed `streams` and a matching `verdictsDigest`, MUST NOT accompany `events`,
 *   and are verified by recompute-compare on ingest against the originating bundle and the separate
 *   judge file (§4.3 Artifact 1, “Canonical ingest”). Judge verdict records themselves NEVER enter
 *   this ledger or its `streams[]`; they live in the digest-bound judge file of §4.3 Artifact 1.
 *   When absent, ingest behaviour is unchanged (DS raw ledgers and pre-`E7c` canonical files).
 */

/**
 * One LLM-as-judge accepted proposed value in canonical `verdicts.json` (v0.3.5, §4.3 Artifact 1).
 * Closed shape; no human-decider fields — human decisions stay in `streams[]` and `overrides.json`.
 * `citations` holds exactly the slot citations accepted by BOTH AI judges (never every bundle
 * citation): each accepted citation is bound to its two judge verdict records by their cache keys
 * (`JudgeVerdictRecord.judgeKey` in the §4.3 judge file). Carries no judge model name, quote, or
 * rationale (redaction-safe beyond `value`, which already appears in the bundle/`streams[]`).
 * Explicit absence (`proposed.value === null`) has no citation to judge and never appears here.
 */
export interface EffectiveEntry {
  readonly entityId: string;
  readonly slotKey: string;
  /** Resolved corpus partition when known (startup-address: `"eval" | "sealed"`); omitted when unresolved. */
  readonly partition?: string;
  /** Judge-accepted AI value (`slot.proposed.value`); always a trimmed non-empty string in v0.3.5. */
  readonly value: string;
  /** Sealed AI `assert` revision backing `value` (`revision === slot.proposed.aiRevision`). */
  readonly valueRef: { readonly revision: number; readonly contentDigest: Sha256Hex };
  /**
   * Accepted citations only (non-empty), sorted by `citationId` in UTF-16 code-unit order with no
   * duplicates. `judgeKeys` holds exactly two distinct `judgeKey` digests, one per judge of the
   * designated pair, sorted in UTF-16 code-unit order; each MUST select an `acceptable` record
   * for that citation in the judge file bound by the ledger's `judgeEvidenceDigest`.
   */
  readonly citations: readonly {
    readonly citationId: string;
    readonly judgeKeys: readonly [Sha256Hex, Sha256Hex];
  }[];
}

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
  /**
   * Derived LLM-as-judge accepted set (v0.3.5, §4.3 Artifact 1), sorted by `(entityId, slotKey)`
   * in UTF-16 code-unit order with no duplicate pairs. Absent on every DS-emitted ledger;
   * present on Engram canonical `verdicts` export whenever a judge file is supplied (Lot `E7c`
   * onward), where it always accompanies `streams` + `verdictsDigest` + `judgeEvidenceDigest`
   * and never accompanies `events`. Ingest recomputes and compares it whenever present
   * (exit `2` on any mismatch, and exit `2` when the judge file needed to recompute is missing).
   */
  readonly effective?: readonly EffectiveEntry[];
  /**
   * SHA-256 over the RFC 8785 canonical judge evidence used for `effective` — the designated
   * judge pair plus every judge record consulted for the file's in-scope candidate slots,
   * acceptances and rejections alike (`digestOfPreimage({ judges, records })`, §4.3 Artifact 1).
   * Present iff `effective` is present; binds the separate judge file's consulted subset to this
   * ledger so neither file can be altered alone. Covers no `streams[]` bytes (`verdictsDigest`
   * keeps that role, unchanged).
   */
  readonly judgeEvidenceDigest?: Sha256Hex;
}

/** Engram canonical verdicts file: sealed streams + digests + judge-accepted `effective[]`, never `events`. */
export type CanonicalVerdictsFile = Omit<VerdictLedgerWire, "events"> &
  Readonly<{ streams: readonly SerializedOntologyStreamWire[]; verdictsDigest: Sha256Hex; effective: readonly EffectiveEntry[]; judgeEvidenceDigest: Sha256Hex; events?: undefined }>;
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
            "citationId": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\u0000\u0000s:142:161",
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

#### Shared Cross-Repo Validator Contract Vectors (`validator-contract.v1.json` & `.sha256`, Lots `E5d1`, `E5d2`, `E5c1` & `E5c2`)

Lots `E5c1` and `E5c2` (`E5a2, E5d2 → E5c1 → E5c2`) ship the test-only 3-phase conformance harness (`E5c1`) followed by the deterministic, domain-neutral shared vector file (`E5c2`) at `tests/fixtures/citation-validator/validator-contract.v1.json` alongside its sibling digest sidecar `tests/fixtures/citation-validator/validator-contract.v1.json.sha256`, consumed by both `@sentropic/engram` and `@sentropic/design-system-svelte` (DS lots 12 and 12b):

1. **Header, per-vector `scope` (« hors périmètre DS »), `generatedFrom`, & synthetic-data exemption (`F5`, `R2-02`, `R3-02` & 05/12 DS request):**
   ```json
   {
     "schema": "sentropic.validator-contract/1",
     "spec": "citation-validator v0.3.4",
     "generatedFrom": "<40-hex merged engram main commit sha>",
     "context": {
       "bundleDigest": "<64-hex>",
       "ontology": { /* AnnotationOntologyContext (§2.1) */ }
     },
     "slotStates": [ /* SlotStateVector[] (non-empty; every item carries scope: "shared" | "engram-only") */ ],
     "intents": [ /* IntentVector[] (non-empty; every item carries scope: "shared" | "engram-only") */ ],
     "iteration": [ /* IterationVector[] (non-empty; every item carries scope: "shared" | "engram-only") */ ]
   }
   ```
   - **Mandatory per-vector `scope` marker & DS pre-parse filter (`VectorScope = "shared" | "engram-only"`, `R2-02`, `R3-02` & 05/12 DS request):** Every vector object in `slotStates[]`, `intents[]`, and `iteration[]` MUST carry the required property `"scope": "shared" | "engram-only"`. `"engram-only"` is the explicit machine-readable marker **« hors périmètre DS »**: Engram replays both `"shared"` and `"engram-only"` vectors in full, whereas the **DS conformance runner MUST inspect `v.scope` on each raw vector element and filter `v.scope === "shared"` BEFORE parsing or validating Engram-specific vector payloads** (deterministically counting and skipping `v.scope === "engram-only"` prior to payload parsing, and ignoring `input.entries` on `"shared"` vectors, so DS never parses `Entry[]` or Engram-only vector payloads).
   - `generatedFrom` records the real 40-character lowercase hexadecimal Git SHA (`/^[0-9a-f]{40}$/`) of the **already-merged `origin/main` Engram base commit** (post-`E5a2`, `E5d2`, and `E5c1`) used to author the fixture, so rebasing or squash-merging the `E5c2` branch never invalidates it. **Ancestry verification belongs exclusively to Engram:** `tests/citation-validator-contract.test.ts` checks `/^[0-9a-f]{40}$/` unconditionally and runs `git merge-base --is-ancestor <generatedFrom> HEAD` (`GIT_NO_LAZY_FETCH=1`) whenever `.git` is present with non-shallow history (guaranteed in Engram CI via `fetch-depth: 0` at `.github/workflows/typescript-ci.yml:23`, and skipped cleanly in `.git`-less tarball installs); the separate DS repository checks `/^[0-9a-f]{40}$/` only.
   - **Synthetic subject data vs. genuine metadata/digests (§5.3 item 5):** All subject data (entity IDs, display labels, field values, quotes, actor refs, timestamps, `bundleDigest`, `subjectVersion`, `sourceId`/`docSha`, and `fieldSchemaPin.contentDigest`) MUST be strictly synthetic. Actual repository metadata (`generatedFrom`), canonical frozen ontology pins (`TEMPLATE_REF`, `PROFILE_PIN`, `UNVERIFIED_RULE_SHEET_PIN` from `src/annotation-trust/profile.ts`), and deterministically computed cryptographic digests (`pinsDigest`, `resultDigest`, `commandDigest`, `contentDigest`, `citationId`, and the `.sha256` fixture digest) are explicitly exempt from synthetic placeholders and MUST hold their genuine computed values.

2. **Authoritative SHA-256 pinning, mandatory cross-repo custody check, protected Git-anchor merge gate (`E5d1`/`E5d2`) & monotonic `v2`/`v3` successors (`F5`, `R2-02`, `R2-07`, `R3-04`, `R3-08` & 05/12 DS position):**
   - **Sibling `.sha256` sidecar format:** `tests/fixtures/citation-validator/validator-contract.v1.json.sha256` is an exact **65-byte ASCII file** containing `sha256Hex(rawFixtureBytes)` followed by a single LF (`<64-lowercase-hex>\n`, matching `/^[0-9a-f]{64}\n$/` with no filename suffix — matching `sent-tech-design-system`'s `html-projection.v1.json.sha256` sidecar convention; note `html-projection.v1.json` has no sidecar on engram `origin/main`).
   - **File-custody SHA-256 check vs. runtime zero-digest rule (`R2-02`):** One-shot Node test-runner verification of `sha256Hex(rawFixtureBytes)` against the pinned test literal and `.sha256` sidecar (executed in both Engram and DS Node conformance suites) is a static fixture-custody integrity check and is **explicitly distinct** from the binding prohibition on DS runtime or per-vector cryptographic digest computation.
   - **Engram & DS local pins & mandatory cross-repository publication verification (`R3-08` & 05/12 DS position):** Engram's `tests/citation-validator-contract.test.ts` and DS's conformance suite (against DS's byte-for-byte copy of `validator-contract.v1.json`) each pin the authoritative 64-hex `v1` SHA-256 both as a test-code literal and in `validator-contract.v1.json.sha256`, verifying `sha256Hex(rawBytes)` against both. **Until automated cross-repository digest synchronization lands (`§8 OP-4` Option B), manual independent verification of DS's copied `validator-contract.v<N>.json`, `.v<N>.json.sha256`, and DS test-code SHA-256 literal against Engram's authoritative merged `origin/main` commit and published `.sha256` digest is MANDATORY during initial `v1` publication and on every subsequent `v<M>` fixture synchronization** (recording the verified Engram `origin/main` commit SHA and 64-hex digest in the synchronizing DS PR/lot verification notes).
   - **Protected base-branch Git-anchor CI merge gate (`Lots E5d1 & E5d2`, merged before `E5c1`/`E5c2` — `R2-07`, `R3-04`):** Because a candidate PR can otherwise modify not only `.json` + `.sha256` + the test literal, but also the verification script or workflow itself, **Lots `E5d1` and `E5d2` both merge to `main` before `E5c1` and `E5c2`** (`E5d1 → E5d2 → E5c1 → E5c2 → E10`), enforcing immutability through a **protected base-branch workflow and trusted base-branch script implementation (`R3-04`)**:
     1. *Protected workflow & trusted base-branch execution:* `E5d2` adds dedicated required status-check workflow `.github/workflows/validator-contract-immutability.yml` (`permissions: contents: read`, zero secrets, zero untrusted PR checkout or `npm` execution): on `pull_request_target`, GitHub executes the workflow YAML and `scripts/check-validator-contract-immutability.mjs` **directly from the protected base branch (`main`)**, fetching `PR_HEAD_SHA` (`github.event.pull_request.head.sha`), `origin/${GITHUB_BASE_REF:-main}`, and `refs/tags/v*` strictly as Git objects and inspecting `--candidate "$PR_HEAD_SHA"` via `git ls-tree` / `git cat-file blob` without ever checking out or running candidate PR code; on `push` (and inside `.github/workflows/typescript-ci.yml`'s `test` job), whenever `scripts/check-validator-contract-immutability.mjs` already exists on the base anchor (`PUSH_BEFORE` on non-zero `push`, `origin/${GITHUB_BASE_REF:-main}` on `pull_request`), CI materializes and executes that **trusted base-anchor blob** against `--candidate HEAD`. Furthermore, whenever `scripts/check-validator-contract-immutability.mjs` or `.github/workflows/validator-contract-immutability.yml` already exists on the current branch base anchor (`PR_BASE_SHA`, `origin/${GITHUB_BASE_REF:-main}`, or non-zero `PUSH_BEFORE`), the verifier **fails closed** if the candidate modifies or deletes either gate file.
     2. *Fail-closed mandatory anchor resolution:* Mandatory anchors `A` are `PR_BASE_SHA` + `origin/${GITHUB_BASE_REF:-main}` on PR events, non-zero `PUSH_BEFORE` (or `origin/main` on tag pushes) on `push` events, and `origin/main` locally (unless explicit `--anchor <ref>` flags are passed in isolated unit tests), plus **every reachable `refs/tags/v*` release tag**. If any mandatory CI anchor variable is unset/empty or any mandatory anchor or tag ref cannot be resolved to a commit via `git rev-parse --verify "<ref>^{commit}"`, the gate **fails closed immediately (non-zero exit)**.
     3. *Complete JSON/sidecar pairs, union `maxExistingN`, & actual SHA-256 verification:* Across every anchor `a ∈ A` and on `--candidate`, every `validator-contract.*` file in `tests/fixtures/citation-validator/` MUST belong to a **complete pair** `validator-contract.v<k>.json` + `validator-contract.v<k>.json.sha256` (`k >= 1`; any orphaned `.json`, orphaned `.sha256`, or other `validator-contract.*` filename fails closed). For every version `N` present on **any** anchor `a ∈ A`, `--candidate` MUST retain both `.v<N>.json` and `.v<N>.json.sha256` **byte-for-byte identical** to `git cat-file blob <aRef>:<path>` across every anchor `a ∈ A` carrying `v<N>` (an older tag carrying only `v1` checks `v1` byte identity without rejecting `v2` or `v3`). Let `existingVersions = ⋃_{a ∈ A} versionsOn(a)` and compute **`maxExistingN = existingVersions.size === 0 ? 0 : Math.max(...existingVersions)` across the union of all protected anchors `A` (never separately per anchor)**. The set of newly added candidate versions `newVersions = candidateVersions \ existingVersions` MUST be empty or `{ M }` with **`M === maxExistingN + 1`**, and for every newly published `M` (as well as all candidate pairs) the verifier MUST parse `rawJsonBytes`, require `"schema" === "sentropic.validator-contract/" + M`, require `.v<M>.json.sha256` to be 65 ASCII bytes matching `/^[0-9a-f]{64}\n$/`, **compute actual `sha256Hex(rawJsonBytes)` over raw `.v<M>.json` bytes, and assert `sidecarText === sha256Hex(rawJsonBytes) + "\n"`**. Any later contract evolution MUST publish `validator-contract.v2.json` + `.v2.json.sha256` (then `v3`, etc.), leaving all prior `v1..v(N-1)` pairs permanently untouched.

3. **Cross-repository conformance scope & dual replay semantics (`F1`, `R2-01`, `R2-02`, `R3-01`, `R3-02` & 05/12 DS position):**
   - **05/12 DS position (binding):** Engram owns `Entry` parsing, deterministic sealing, ontology reduction, and `sha256Hex(entityId)` priority ordering; DS owns offline `m4` verdict projection, queue navigation, and active-slot completion over already-ordered input, filters `v.scope === "shared"` before parsing Engram-specific vector payloads, never synthesizes a `ValueRefWire` (`valueRef`s for new unsealed values carry no `contentDigest`, and accepted `confirm` copies the validated committed target reference as is, `contentDigest` included), and checks observable wire/UI invariants only for intent refusals.

   #### Table 2.5-C — Cross-Repository Conformance Scope Matrix (`R2-02`, `R3-02`, `R3-08`)

   | Conformance Operation | `@sentropic/engram` | `@sentropic/design-system-svelte` (DS) |
   |---|---|---|
   | **Fixture-byte SHA-256 verification** (`validator-contract.v1.json` + `.sha256`) | **Node test** (raw bytes vs. test literal, `.sha256` sidecar, & `E5d1`/`E5d2` protected Git-anchor CI gate) | **Node test** (raw bytes vs. independently pinned test literal & `.sha256` sidecar + mandatory manual verification against Engram `origin/main` per `R3-08`) |
   | **`Entry` parsing, sealing & reduction** (`parseEntry`, `sealEntry`, `reduceEntries`) | **Required** (all `"shared"` and `"engram-only"` vectors) | **Prohibited** (pre-parse `scope === "shared"` filter; zero `Entry[]`, zero JCS, zero per-vector SHA-256) |
   | **Verdict projection** (`computeSlotVerdictState` vs. §2.3 `m4` `nextSlotVerdictState`) | **Required** (every intermediate & final state + byte-content RFC 8785 `Entry` equality) | **Required** on `scope === "shared"` vectors (every intermediate & final state under `R3-01`) |
   | **Priority SHA-256 ordering** (`orderEntities` with `sha256Hex(entityId)` tie-break) | **Required** (`entities` + `sort` → `expected.orderedEntityIds` & `"priority"` `SchemaFailure`) | **Consumes Engram-ordered input** (`v.orderedEntities` on `"shared"` vectors; skips `"engram-only"` pre-parse) |
   | **Queue navigation & completion** (`getCursor`, `getItem`, `listSummaries`, active-slot completion) | **Required** (`createValidationIterator(v.entities, v.sort)` + `v.orderedEntities` parity) | **Required for its offline queue** on `scope === "shared"` vectors over `v.orderedEntities` |
   | **Intent rejection** (`intents[]` with `expected.accepted === false`) | **Full replay** (Phase B: `parseVerdictEvent` + Step-B2 guards + `sealEntry` + `reduceEntries`) | **Observable wire/UI invariants** (Steps B1 + B2) on `scope === "shared"` vectors (skips `"engram-only"` pre-parse) |

   - **Engram vs. DS state-comparison & original-base reference rule (`F1`, `R2-01`, `R3-01`):**
     - Both repositories classify every value reference (`targetRef.revision` and `humanHead.selectedRevision`) **exclusively relative to the original committed `baseEntryCount`** (`<= baseEntryCount` committed vs. `> baseEntryCount` originally unsealed — never by inspecting `contentDigest !== undefined`).
     - Before comparing each intermediate `step.expectedState` and final `expected.state`:
       1. When `humanHead?.selectedValueRef != null` and `humanHead.selectedRevision <= baseEntryCount` (committed target, including `confirm` copying `proposed.valueRef` even when `event.valueRef.contentDigest` was omitted): **both Engram and DS MUST explicitly assert `actualState.humanHead.selectedValueRef.contentDigest !== undefined` and `expectedState.humanHead.selectedValueRef.contentDigest !== undefined`**, and require exact deep equality including `contentDigest`.
       2. When `humanHead?.selectedValueRef != null` and `humanHead.selectedRevision > baseEntryCount` (originally unsealed offline value revision from `correct` or `assert`): **Engram MUST assert `expectedState.humanHead.selectedValueRef.contentDigest !== undefined` and exact deep equality including `contentDigest`**, whereas **DS MUST first explicitly assert `actualState.humanHead.selectedValueRef.contentDigest === undefined`** (confirming DS never synthesized or carried a digest on an unsealed revision) and then assert exact equality on every remaining field against `expectedState`.
     - Any candidate event targeting an originally unsealed revision (`targetRef.revision > baseEntryCount`) MUST omit `event.valueRef.contentDigest` (`=== undefined`); supplying **any** `contentDigest` — **including the exact eventual sealed `Entry.contentDigest`** — when `targetRef.revision > baseEntryCount` MUST be refused (`accepted: false`) by both Engram and DS without DS digest computation (`R3-01`).

4. **Vector families, explicit replay inputs, & 3-phase exception boundary (`F2`, `F9`, `R2-01`–`R2-04`, `R2-11`, `R3-01`, `R3-02`, `R3-06`):**
   - **Non-empty families, pre-parse scope filter & anti-relabelling coverage (`F9`, `R3-02`):** `slotStates[]`, `intents[]`, and `iteration[]` MUST each be non-empty and every item MUST carry `scope: "shared" | "engram-only"`. DS filters `v.scope === "shared"` **before** parsing Engram-specific vector payloads. Engram's conformance harness (`E5c1`/`E5c2`) MUST assert non-emptiness, explicit presence of every mandatory `"shared"` and `"engram-only"` category below **at its required scope**, and an **anti-relabelling guard rejecting any vector labeled `"engram-only"` whose failure occurs in observable wire parsing (`Step B1`) or shared slot-context guards (`Step B2`)** so `"shared"` cases can never be relabelled `"engram-only"` to avoid DS failures. Conformance replay adapters in `E5c1` remain **strictly test-only** (while production ledger replay in `E5b1`/`E5b2` enforces the corresponding invariants per `R2-05` & `R3-03`).
   - **`slotStates[]`:** Each item `{ id, scope: "shared" | "engram-only", input: { mode, entity: { entityId, subjectVersion, priorityTag? }, slot: { slotKey, fieldPath, readOnly?, groupRole? }, proposed, baseEntryCount: number, initialState: SlotVerdictState, entries: readonly Entry[], events: readonly { seq: number; event: AnnotationVerdictEvent; expectedState: SlotVerdictState }[] }, expected: { state: SlotVerdictState, replacesHuman: number | null } }` specifies **integer `baseEntryCount`** (`Number.isInteger(baseEntryCount) && 0 <= baseEntryCount && baseEntryCount <= entries.length`, the original committed base prefix `entries.slice(0, baseEntryCount)`, `R3-06`) and `events` (`events.length === entries.length - baseEntryCount`, each carrying **integer `seq >= 1` in strictly increasing chronological order `events[idx].seq > events[idx - 1].seq`** per `R3-06` and **intermediate `expectedState: SlotVerdictState` per `R2-11.3`**; 0-event pure `Entry[] → initialState` vectors use `scope: "engram-only"`, and `>= 1`-event transition vectors MUST use `scope: "shared"`).
     - *Unconditional chain discipline (`R2-03`, `R2-11.3–5`, `R3-01`, `R3-06`):* Outside any suppression boundary, Engram first validates `context`, `input.slot`, integer `baseEntryCount`, chronological `events[].seq`, committed prefix `entries.slice(0, baseEntryCount)` via `parseEntry(e, { live: false })`, `input.proposed` consistency against that prefix and `mode` (asserting `proposed.valueRef.contentDigest !== undefined` whenever `proposed !== null && proposed.aiRevision <= baseEntryCount`), and `computeSlotVerdictState(prefix, input.slot, ctx) === input.initialState` (both Engram and DS also assert committed digest presence / DS unsealed digest absence on `input.initialState` relative to `baseEntryCount` per `R3-01`). For each step `idx` (`0 .. events.length - 1`), Engram validates `step.event` (`parseVerdictEvent` + Step-B2 guards below using the **original** `baseEntryCount`), seals `sealed = sealEntry(step.event, { bundleDigest, ontology, entries: curPrefix }, step.seq)`, asserts **RFC 8785 canonical byte-content equality** between `canonicalBytes(sealed)` and `canonicalBytes(entries[baseEntryCount + idx])` (`src/ontology-guardian/canonical.ts:60` — compared by **byte/string content, e.g. `Buffer.compare(a, b) === 0` if a helper returns `Uint8Array`, NEVER JavaScript object identity `===` on byte arrays**, `R3-06`), reduces `[...curPrefix, sealed]`, and asserts state equality against `step.expectedState` under `R3-01` (DS folds `nextSlotVerdictState` from `input.initialState` on `"shared"` vectors, asserting unsealed digest absence before comparing every `step.expectedState` under `R3-01`). Finally assert `expected.state` (which equals the last `step.expectedState` when `events.length > 0`) and `expected.replacesHuman`.
     - *`expected.replacesHuman` semantics (`R2-11.4`):* In both `slotStates[]` and accepted `intents[]`, `expected.replacesHuman` (`expected.state.humanHead?.decisionRevision ?? null`) is explicitly the **supersede pointer that the NEXT human event on the resulting state must supply in `replacesHuman`** — **not** the `event.replacesHuman` pointer carried by the event just replayed.
     - *Mandatory `slotStates[]` coverage:* open AI proposals (`string` and `null`, `ambiguous: false` and `true` with `effectiveValue: null`, editable vs `readOnly: true` vs `groupRole: "presence"`), empty/unproposed and `blind-author` streams including **`readOnly: true` without an open AI revision keeping `allowedActions: ["assert"]`**, all 6 rows of §2.3 `m4` (`confirm` — both with supplied committed `contentDigest` and with **omitted `event.valueRef.contentDigest` still preserving `proposed.valueRef.contentDigest` on `selectedValueRef` per `R2-01`**, `correct` including `correct(null)`, `reject`, `assert`, `uncertain`, `needs-elicitation`, with optional `rationale` and `classReasonCode`), §4.2 Table B supersedes (`confirm → correct/reject` preserving committed target digest, offline unsealed `correct → correct/reject` omitting `valueRef.contentDigest`, `veto → assert` including human-only `review-proposed` `{ proposal: "shown", shown: [] }` per `R2-11.1`, `blind-author assert → assert`, human-only `review-proposed assert → correct/reject` gated by `canCorrect`), `stale: true` on `subjectVersion` change (stale value & stale `veto` heads both without and with a fresh `k+1` AI proposal, including **stale `confirm` followed by fresh AI `confirm` with identical textual value per `R2-04`**), old AI-only stream at changed `subjectVersion` without a fresh proposal (`proposed: null`, `allowedActions: ["assert"]`, `R2-06`), and `priorityTag` invariance.
   - **`intents[]` *(option (b): restricted to §2.3 & §4.2 invariants; zero invented refusal codes)*:** Each item `{ id, scope: "shared" | "engram-only", input: { mode, entity: { entityId, subjectVersion }, slot: { slotKey, fieldPath, readOnly?, groupRole? }, proposed, baseEntryCount?: number, initialState?: SlotVerdictState, priorEvents?: readonly { seq: number; event: AnnotationVerdictEvent; expectedState: SlotVerdictState }[], entries: readonly Entry[], prevState: SlotVerdictState, seq: number, event: unknown }, expected: { accepted: true, state: SlotVerdictState, replacesHuman: number | null } | { accepted: false } }` (`baseEntryCount` defaults to `entries.length`; when `baseEntryCount < entries.length` for unsealed-target vectors, `initialState` and `priorEvents` build the offline session prefix from `entries.slice(0, baseEntryCount)` to `prevState`) is evaluated by the following **strict 3-phase replay procedure (`F2`, `R2-03`, `R3-01`, `R3-02`, `R3-06`)**:
     - **Phase A — Unconditional Fixture & Base Validation (OUTSIDE the candidate rejection `try/catch`; ANY failure here fails the test unconditionally, even when `expected.accepted === false`):**
       1. Validate `context`, `input.mode`, `input.entity`, `input.slot`, **integer `input.seq >= 1`**, and **integer `base = input.baseEntryCount ?? input.entries.length`** (`Number.isInteger(base) && 0 <= base && base <= input.entries.length`, `R3-06`). When `base === input.entries.length`, require `(input.priorEvents?.length ?? 0) === 0` (and `input.initialState === undefined` or deep-equal to `input.prevState`). When `base < input.entries.length`, require `input.initialState !== undefined`, `Array.isArray(input.priorEvents)`, **`input.priorEvents.length === input.entries.length - base`**, **strictly increasing integer `priorEvents[idx].seq >= 1`** (`priorEvents[idx].seq > priorEvents[idx - 1].seq` for `idx >= 1`), and **`input.seq > input.priorEvents[input.priorEvents.length - 1].seq`** (`R3-06`).
       2. On Engram, run `parseEntry(e, { live: false })` on every element of `input.entries`, verify every `e.stream` matches `(context.ontology.scopeRef, input.entity.entityId, input.slot.slotKey)`, verify `input.proposed` matches the latest `input.entity.subjectVersion` AI entry in `input.entries` (`null` in `blind-author` or when none exists, asserting `proposed.valueRef.contentDigest !== undefined` whenever `proposed !== null && proposed.aiRevision <= base`), and when `base < input.entries.length` assert `computeSlotVerdictState(input.entries.slice(0, base), input.slot, ctx) === input.initialState`, then replay each `priorEvents[idx]` (`0 .. priorEvents.length - 1`) through `parseVerdictEvent` + Step-B2 (with original `base`) + `sealEntry(..., priorEvents[idx].seq)`, **asserting RFC 8785 canonical byte-content equality between the sealed prior entry and `input.entries[base + idx]` (`R3-06`)** and exact deep equality with `priorEvents[idx].expectedState`, before recomputing `computeSlotVerdictState(input.entries, input.slot, ctx)` and **asserting exact deep equality with `input.prevState`**. On DS (`scope === "shared"`), assert committed digest presence (`<= base`) on `input.proposed` / `initialState` / `prevState`, fold `priorEvents` via `nextSlotVerdictState` from `initialState` when `base < input.entries.length` asserting unsealed digest absence (`> base`) and state equality at every step under `R3-01` (yielding `dsPrevState` matching `input.prevState` under `R3-01`).
     - **Phase B — Candidate Event Evaluation Boundary (ONLY Steps B1–B3 may map expected domain failures to `actualAccepted = false`):**
       - *Step B1 (Candidate wire parse):* Validate `input.event` via `parseVerdictEvent` (`src/citation-validator/schemas.ts:70–72`; equivalent closed wire shape + blank-string/reason/citation rules in DS).
       - *Step B2 (Observable candidate slot, revision, supersede, `allowedActions`, target `judgedRevision` + `valueRef`, inequality & `exposure` guards — shared 1-to-1 by Engram and DS, `R3-01`, `R3-02`):*
         1. `event.stream` matches `(context.ontology.scopeRef, input.entity.entityId, input.slot.slotKey)`, `event.fieldKey === input.slot.slotKey`, `event.fieldPath === input.slot.fieldPath`, and `event.subjectVersion === input.entity.subjectVersion`;
         2. `event.expectedRevision === prevState.revision`, `event.replacesHuman === (prevState.humanHead?.decisionRevision ?? null)`, and `prevState.allowedActions.includes(event.intent.kind)`;
         3. Resolve `(targetRef, targetValue)` per §2.3 invariant 6 (`dsPrevState` on DS): on `assert`, require `event.valueRef === null`; on all 5 judging intents (`confirm`, `correct`, `reject`, `uncertain`, `needs-elicitation`), require **`targetRef !== null && event.valueRef !== null && event.intent.judgedRevision === targetRef.revision && event.valueRef.revision === targetRef.revision` (`R3-02`)**; classify `targetRef` **exclusively by `targetRef.revision` relative to the original committed `base` in both repositories (`R3-01`)**: if `targetRef.revision <= base` (committed target), assert `targetRef.contentDigest !== undefined` and require `event.valueRef.contentDigest === undefined || event.valueRef.contentDigest === targetRef.contentDigest`; **if `targetRef.revision > base` (originally unsealed target), assert `targetRef.contentDigest === undefined` on DS and require `event.valueRef.contentDigest === undefined` in both Engram and DS (`R3-01`)**;
         4. On `correct`, `event.intent.value !== targetValue` (and `canCorrect` already holds via `allowedActions`);
         5. `event.exposure` obeys §2.3 invariant 4 (`{ proposal: "not-shown" }` iff `mode === "blind-author"` on `assert`; `{ proposal: "shown", shown }` matching `displayedAiRevisions` on `review-proposed` `assert` and `displayedAiRevisions ∪ {judgedRevision}` on judging intents, `R2-11.1`).
       - *Step B3 (Candidate sealing & transition):* On Engram, `entry = sealEntry(event, { bundleDigest: context.bundleDigest, ontology: context.ontology, entries: input.entries }, input.seq)`, `reduceEntries([...input.entries, entry], reduceCtx)`, and `nextState = computeSlotVerdictState([...input.entries, entry], input.slot, projCtx)`; on DS (`scope === "shared"`), `nextState = nextSlotVerdictState(dsPrevState, event, input.mode, input.slot, input.proposed)`.
       - *Exception discipline (`R2-03`):* **ONLY** a `SchemaFailure` from candidate `parseVerdictEvent`/`sealEntry`, a Step-B2 guard failure, or an ontology transition `Error` prefixed `"annotation-trust: "` from candidate `reduceEntries` in Steps B1–B3 produces `actualAccepted = false`; **any other exception (`TypeError`, `RangeError`, `AssertionError`) rethrows and fails the test unconditionally**.
     - **Phase C — Outcome & Expected-State Comparison (OUTSIDE the `try/catch`; ANY mismatch fails the test unconditionally):**
       - Assert `actualAccepted === expected.accepted`. When `expected.accepted === true` (`prevState.revision + 1`), assert committed digest presence / DS unsealed digest absence and compare `nextState` against `expected.state` under `R3-01` (with reference classification relative to the original `base`), and assert `(nextState.humanHead?.decisionRevision ?? null) === expected.replacesHuman`.
     - **Re-confirmation scoping (`R2-04`), explicit `"shared"` vs. `"engram-only"` refusal taxonomy (`R3-02`), & mandatory `intents[]` coverage (`R3-01`, `R3-02`):** `accepted: true` (`scope: "shared"`) appends **exactly one new valid revision** (`prevState.revision + 1`). Re-confirmation refusal (`{ "accepted": false }`, without requiring DS to surface a user-facing error) applies **strictly to a non-stale human confirmation targeting the same selected revision** (`!prevState.stale && prevState.humanHead?.action === "confirm" && event.intent.judgedRevision === prevState.humanHead.selectedRevision`); **confirming a fresh AI proposal (`proposed.aiRevision`) on a `stale === true` slot is `accepted: true` even when `prevState.humanHead.action === "confirm"` and even when `proposed.value === prevState.humanHead.value`**. Accepted vectors (`scope: "shared"`) MUST cover all 6 `m4` intents (including `confirm` with omitted and supplied committed `contentDigest`) and all Table B supersedes (including unsealed `correct → correct` omitting `contentDigest` and stale `confirm → confirm` on equal text). Mandatory refusal categories (`{ "accepted": false }`) are classified normatively as follows (`R3-02`):
       - **`scope: "shared"` *(independently observable wire & slot-context violations — MUST carry `scope: "shared"` and MUST NOT be relabelled `"engram-only"`)*:**
         1. *Wire-shape & field-level validation failures (Step B1):* missing/extra keys, malformed revisions/timestamps/digests, blank or whitespace-only `intent.value` / `intent.question` / `rationale` / `classReasonCode`, unknown `intent.kind` or `reason`/`classReasonCode`, malformed `citations[]` (e.g. blank `source_file`), `valueRef !== null` on `assert` or `valueRef === null` on judging intents, and `event.valueRef.revision !== event.intent.judgedRevision`;
         2. *Stream, slot & `subjectVersion` mismatches (Step B2.1):* mismatched `event.stream`, `event.fieldKey`, `event.fieldPath`, or `event.subjectVersion`;
         3. *Concurrency, supersede & `allowedActions` refusals (Step B2.2):* wrong `expectedRevision` or `replacesHuman`, `correct` when `!canCorrect` (`readOnly: true` or `groupRole: "presence"` across open AI, post-inquiry, post-`confirm`, stale + fresh AI, and human-only `review-proposed` post-`assert`), `assert` on open `review-proposed`, `uncertain`/`needs-elicitation` when `humanHead !== null`, stale AI, or empty/old-AI-only stream, non-stale same-revision re-`confirm` (`R2-04`), and re-`reject` on `veto`;
         4. *Target revision & digest presence/absence violations (Step B2.3, `R3-01`, `R3-02`):* `event.intent.judgedRevision !== targetRef.revision` (including when `event.valueRef.revision === event.intent.judgedRevision`), mismatched `contentDigest` on a committed target (`targetRef.revision <= base`), and **any supplied `event.valueRef.contentDigest` on an originally unsealed target (`targetRef.revision > base`) — explicitly including a mandatory `"shared"` negative vector supplying the exact eventual sealed `input.entries[judgedRevision - 1].contentDigest` (`R3-01`)**;
         5. *Equal-value correction (Step B2.4):* `correct` with `event.intent.value === targetValue`;
         6. *Exposure violations (Step B2.5):* wrong `proposal` for `mode` or mismatched `shown` revision list.
       - **`scope: "engram-only"` *(failures requiring `Entry` sealing, ontology reduction, or JCS/cryptographic validation not executed by DS)*:** Step-B3 failures reachable only after passing Steps B1 and B2 (specifically including lone-surrogate Unicode rejection inside RFC 8785 JCS canonicalization during `sealEntry`, `src/ontology-guardian/canonical.ts:11–22`).
   - **`iteration[]` (`R2-02`, `R3-02`):** Each item has `scope: "shared" | "engram-only"` and `{ id, scope, sort: "input" | "priority", entities: readonly ValidationEntityItem[], orderedEntities?: readonly ValidationEntityItem[], pullIndices?: readonly number[], expected: { ok: true, orderedEntityIds: readonly string[], initialCursor: ValidationQueueCursor, summaries: readonly ValidationItemSummary[], pulls?: readonly { index: number; entityId: string; cursor: ValidationQueueCursor }[] } | { ok: false, error: "SchemaFailure" } }`:
     - Vectors testing `sort: "priority"` `sha256Hex(entityId)` tie-break ordering from unordered `entities[]` or `"priority"` `SchemaFailure` on missing/unknown `priorityTag` carry **`scope: "engram-only"`** (skipped pre-parse by DS; replayed by Engram via `orderEntities` + `createValidationIterator`).
     - Queue navigation and completion vectors MUST carry **`scope: "shared"`** (enforced by anti-relabelling coverage checks) and **MUST supply `orderedEntities: readonly ValidationEntityItem[]` independently in the vector input**: Engram verifies `orderEntities(v.entities, v.sort)` deep-equals `v.orderedEntities` and runs `createValidationIterator(v.entities, v.sort)`; **DS consumes `v.orderedEntities` directly** (never constructing input from `expected.orderedEntityIds` and never computing `sha256Hex(entityId)`), verifying `initialCursor`, `listSummaries()`, `pulls[]` (`nextUnreviewedIndex` wrap-around / sole-unreviewed `null`), and active-slot completion across `uncertain`/`awaiting-elicitation`, `stale: true`, `readOnly: true`, and vetoed `presence` groups.

5. **Normative projection, sealing & iterator tables verified against merged `E2`/`E3b`/`E5a` (`F3`, `F4`, `R2-01`, `R2-06`, `R3-01`):**

   #### Table 2.5-A — Normative `SlotVerdictState` & Sealing Rules

   | Case | Normative Rule | Merged Code Verification (`origin/main` `f81a404dd`) |
   |---|---|---|
   | **Empty / unproposed stream & old AI-only stream at changed `subjectVersion`** (`R2-06`) | Empty stream (`entries = []`, `proposed = null`) projects `{ revision: 0, subjectVersion, aiRevision: null, aiValidation: null, displayedAiRevisions: [], humanHead: null, effectiveValue: null, trust: "withheld", stale: false, allowedActions: ["assert"] }` in both modes regardless of `readOnly`/`groupRole`. An old AI-only stream (`humanHead === null`, `rm.ai.subjectVersion !== ctx.subjectVersion`) without a fresh AI proposal at `ctx.subjectVersion` sets `slot.proposed = null` and projects `{ revision: k, subjectVersion: ctx.subjectVersion, aiRevision: rm.ai.revision, aiValidation: rm.ai.validation, displayedAiRevisions, humanHead: null, effectiveValue: null, trust: "withheld", stale: false, allowedActions: ["assert"] }` (`openFreshAi` requires `rm.ai.subjectVersion === ctx.subjectVersion`). | Empty stream verified at `src/citation-validator/iterator.ts:12–22`, `reduce.ts:207–213`. **Old AI-only changed-`subjectVersion` branch differs on `origin/main`:** `iterator.ts:17` omits `rm.ai.subjectVersion === ctx.subjectVersion` (emitting `confirm`/`correct`/`reject` that throw at `reduce.ts:58`). **Corrected in Lot `E5a2`.** |
   | **Initial ambiguous AI proposal** (`entries = [ai]`, `action.ambiguous === true`, `humanHead === null`) | `{ revision: 1, subjectVersion, aiRevision: 1, aiValidation: "uncertain", displayedAiRevisions: [1], humanHead: null, effectiveValue: null, trust: "withheld", stale: false, allowedActions }` (`effectiveValue` is `null`, **not** `proposed.value`), with exact ordered `allowedActions`: `["confirm", "correct", "reject", "uncertain", "needs-elicitation"]` if `canCorrect`, else `["confirm", "reject", "uncertain", "needs-elicitation"]`. | Verified: `src/annotation-trust/reduce.ts:71–75, 211–213`, `src/citation-validator/iterator.ts:9, 14–21` (matches). |
   | **`readOnly: true` (and `groupRole: "presence"`) action arrays (`F4`, `R2-04`)** | `readOnly` prohibits `"correct"` only (`canCorrect = !readOnly && groupRole !== "presence"`): in `review-proposed`, open current-version AI (incl. post-inquiry) → `["confirm", "reject", "uncertain", "needs-elicitation"]`; stale + fresh open AI → `["confirm", "reject"]`; active `confirm`/`assert` → `["reject"]`; `veto`, unproposed, old AI-only without fresh AI, or stale without fresh AI → `["assert"]`. In `blind-author`, initial empty and post-`assert` → `["assert"]`. | Verified: `src/citation-validator/iterator.ts:14–17` (matches; `openFreshAi` & `stale` branches updated in Lot **`E5a2`**). |
   | **Stale human `subjectVersion` & `field`-scoped stale-veto replacement** (`d.subjectVersion !== ctx.subjectVersion`, `R2-04`, `R2-06`) | Retains `humanHead`, `aiRevision`, `aiValidation`, and `displayedAiRevisions`, while setting `stale: true`, `effectiveValue: null`, and `trust: "withheld"`. When `openFreshAi` holds at `ctx.subjectVersion` (`--resume` `k+1`, §5.1, with `slot.proposed` updated to `{ aiRevision: k + 1, valueRef: { revision: k + 1, contentDigest } }`), `allowedActions` is `canCorrect ? ["confirm", "correct", "reject"] : ["confirm", "reject"]` (`confirm` allowed even after stale `confirm` or equal text; `replacesHuman = humanHead.decisionRevision`); otherwise `allowedActions` is `["assert"]` (`valueRef: null`, `replacesHuman = humanHead.decisionRevision`). In `reduceEntries`, stale-veto `headGone` (`t.value.kind === "field" && head.selected === null && entries[head.decision - 1].subjectVersion !== e.subjectVersion`) depends solely on historical entry `subjectVersion`s (never `at.subjectVersion`) and leaves `class`/`note` untouched. | **Differs on `origin/main`:** `src/citation-validator/iterator.ts:16–17` ignores `stale`, and `src/annotation-trust/reduce.ts:115–116` checks `sel !== undefined` only (`tests/annotation-trust-lot4a.test.ts:127–150, 178` pins `class` veto persistence). **Corrected in Lot `E5a2` (`slot.proposed` `k+1` update in `E5b2`).** |
   | **Human-only supersedes in `review-proposed` mode** (`aiRevision === null`, `displayedAiRevisions = []`, `assert` → `correct \| reject \| veto → assert`) | `humanHead.evaluationRole` uses `ROLE = { assert: null, confirm: "anchored", correct: "known-error", reject: "known-error" }`, while `ReadModel.pairs` remains `[]` because no AI `ValueAt` exists. `assert` on human-only `review-proposed` (initial, post-`veto`, or stale) uses `{ proposal: "shown", shown: [] }` (`R2-11.1`). | Verified: `src/citation-validator/iterator.ts:9, 19`, `src/annotation-trust/parse.ts:60, 73`, `reduce.ts:154–206` (matches). |
   | **`HumanDecisionSummary` optional fields** (`rationale`, `classReasonCode`, `rejectReason`) | `rationale` is trimmed (`seal-entry.ts:14, 23`) and included as an own property on `Entry` and `humanHead` **iff** non-empty (omitted when absent/blank). `rejectReason` is included on `humanHead` **only** when `kind === "veto"` (`action === "reject"`). Optional `intent.classReasonCode` on `correct`/`assert` is trimmed and persisted on `Entry.classReasonCode` (`seal-entry.ts:23, 26`) and **never** projected onto `HumanDecisionSummary` (`schemas.ts:24`). | Verified: `src/citation-validator/schemas.ts:24`, `src/citation-validator/seal-entry.ts:14, 23, 26`, `src/citation-validator/iterator.ts:18–19` (matches). |
   | **Sealed human `receiptRef` & `seq` scope** | `receiptRef = "local-ui:" + bundleDigest.slice(0, 16) + ":" + sha256(jcs(event)).slice(0, 12) + ":" + seq` (`seal-entry.ts:22`). When replaying `VerdictLedgerWire.events[]` (`--resume`, `export`, `verify`), `seq` is the **1-based array position `idx + 1`** (`1 .. events.length`); in `validator-contract.v1.json`, every vector event carries its explicit strictly increasing integer `seq >= 1` alongside integer `baseEntryCount` (`R3-06`). | Verified: `src/citation-validator/seal-entry.ts:15, 22` (matches; ledger `idx + 1` & per-vector chronological `seq` pinned normatively). |
   | **Target `judgedRevision` + `valueRef` original-base classification & digest rule (`R2-01`, `R3-01`, `R3-02`)** | Non-`assert` events require `targetRef !== null`, `valueRef !== null`, `intent.judgedRevision === targetRef.revision`, and `valueRef.revision === targetRef.revision`. Classifying exclusively against the **original committed `baseEntryCount`**: on committed targets (`targetRef.revision <= baseEntryCount`), `targetRef.contentDigest` MUST be defined, `valueRef.contentDigest` MAY be omitted or equal `ctx.entries[revision - 1].contentDigest` (`SchemaFailure` on mismatch), and `confirm` projects `selectedValueRef` from `targetRef` (`contentDigest` preserved); on originally unsealed offline targets (`targetRef.revision > baseEntryCount`), `valueRef.contentDigest` MUST be `undefined` (`SchemaFailure` if supplied, even when equal to the eventual sealed digest). | **Differs on `origin/main`:** `src/citation-validator/schemas.ts:66` and `seal-entry.ts:16–18` check `valueRef.revision` only. **Committed digest check added in `E5a2`; original-`baseEntryCount` target classification & unsealed-digest prohibition enforced in `E5b1` & `E5c1`/`E5c2`.** |

   #### Table 2.5-B — Normative `ValidationIterator` & Summary Rules

   | Case | Normative Rule | Merged Code Verification (`origin/main` `f81a404dd`) |
   |---|---|---|
   | **Initial iterator cursor** (`getCursor()` before any `getItem()`) | Cursor initializes at `index: 0` without eagerly calling `getItem(0)`. For `total === 0`: `{ index: 0, total: 0, reviewedCount: 0, hasPrev: false, hasNext: false, nextUnreviewedIndex: null }`. For `total > 0`: `hasPrev: false`, `hasNext: total > 1`, and `nextUnreviewedIndex` searches unreviewed indices strictly `> 0` (`index: 0` is already the active item, never self-targeted). | Verified: `src/citation-validator/iterator.ts:33–38`, `tests/citation-validator-iterator.test.ts:24–31` (matches). |
   | **Wrap-around navigation & failed `getItem` calls** | `nextUnreviewedIndex` evaluates `[...open.filter(i => i > index), ...open.filter(i => i < index)][0] ?? null`, strictly excluding `i === index`: when `index` is the **only** unreviewed entity (or all entities are reviewed), `nextUnreviewedIndex` is `null`. Out-of-range / non-integer `getItem` (`RangeError`) or aborted `signal` (`AbortError`) leaves `index` unchanged. | Verified: `src/citation-validator/iterator.ts:36–38`, `tests/citation-validator-iterator.test.ts:26–28` (matches). |
   | **Queue completion** (`stale` decisions, `readOnly` slots, and members of vetoed groups) | Active required slots of entity `e` are all `s ∈ e.slots` **except** `s.groupRole === "member"` slots whose non-null `s.groupKey` has a sibling `p.groupRole === "presence"` slot with `!p.currentState.stale && p.currentState.humanHead?.kind === "veto"`. `readOnly: true` slots remain active required slots (so `terminal-audit` entities stay reviewable). An active slot is **decided** iff `s.currentState.humanHead !== null && !s.currentState.stale` (`uncertain`, `awaiting-elicitation`, and `stale: true` remain open). Entity `e` is reviewed iff `decidedSlots === totalSlots`. | **Differs on `origin/main`:** `src/citation-validator/iterator.ts:34, 39` checks `s.currentState.humanHead !== null` across all `e.slots`, counting `stale: true` slots as decided and keeping entities with vetoed `presence` groups permanently unreviewed (breaking §2.3 Reject Entity & group veto). **Corrected in Lot `E5a2` before `E5c1`/`E5c2`.** |
   | **Item summaries** (`listSummaries()`) | Emits one `ValidationItemSummary` per ordered entity (`0 .. total - 1` matching `orderEntities(entities, sort)`) with required keys `{ index, entityId, displayLabel, decidedSlots, totalSlots }` computed under the active-slot rule above; optional `partition` and `priorityTag` are included as own properties **iff** `!== undefined` on the entity and omitted completely otherwise. | Verified: `src/citation-validator/iterator.ts:39`, `tests/citation-validator-iterator.test.ts:29–30` (omission matches; active-slot counts updated in Lot **`E5a2`**). |

6. **Acceptance, production ledger parity (`R2-05`, `R3-03`), & cross-reference to §8 Open Points:**
   - **Engram conformance gate (`E5c1` & `E5c2`, `R3-07`):** `E5c1` ships the test-only conformance harness and self-check tests proving detection of corrupted states, incorrect/relabelled scopes, and invalid acceptance outcomes; `E5c2`'s `tests/citation-validator-contract.test.ts` MUST verify the pinned `v1` SHA-256 + 65-byte `.sha256` sidecar, `generatedFrom` format + Git ancestry, required `scope ∈ {"shared", "engram-only"}` + anti-relabelling coverage, and replay every `"shared"` and `"engram-only"` vector in `slotStates[]`, `intents[]`, and `iteration[]` under the 3-phase `R2-03`/`R3-01`/`R3-02`/`R3-06` discipline with zero differences.
   - **Production ledger replay parity & originating-context historical validation (`R2-05`, `R3-03`):** Engram's production replay validator (`src/citation-validator/replay.ts` in Lot `E5b1`, consumed by `resume.ts` in `E5b2`, `export.ts` in `E7a`, and `cli.ts` `verify` in `E9`) MUST: (i) **separate committed base-prefix verification (`0 .. B_len - 1`) from validation of newly appended entries/events (`>= B_len`)**; (ii) before sealing raw `VerdictLedgerWire.events[]`, enforce all §2.5.4 Step-B2 guards against the verified originating bundle context, classifying target references exclusively relative to the original committed `B_len` (`R3-01`, `R3-02`); and (iii) when validating sealed `VerdictLedgerWire.streams[]` (on newly appended entries `>= B_len` in `export`/`verify`, and across all historical human entries in `--resume`), **validate each human entry against its verified originating context** — recovering originating slot policy (`readOnly`, `groupRole`, `fieldPath`), `mode`, `fieldSchemaPin`, and `subjectVersion` from digest-verified originating bundles matched via `verdicts.bundleDigest` and human `e.actor.receiptRef`'s `"local-ui:<16-hex>:..."` prefix (**never** against the final target bundle's slot metadata), enforcing **only reconstructable sealed-entry invariants** (excluding pre-sealing wire-only properties such as whether optional `event.valueRef.contentDigest` was supplied before sealing), and **failing closed (`SchemaFailure`, exit `2`)** whenever required originating context cannot be established.
   - **Post-`v1` / cross-boundary open points:** Anything outside normative `v1` scope (such as a machine-readable refusal-code enum for `v2`, DS disabled-action/error UX, or future `class` stale-veto policy) is listed explicitly with options and decision owners (`owner`, `DS`, `engram`) in **§8**.

---

## 3. Engram Data Pipeline & First Profile (`startup-address`)

### 3.1 Frozen-Source Preparation, Provenance & Data-Side Grounding (`E4a`, `E4b`, `E4c1`, `E4c2a`, `E4c2b`)

Engram prepares every frozen source and verifies data-side grounding deterministically at bundle build time — with **zero DOM offset calculation (`domAnchors` removed; DS `CitationSourceView` owns all visual DOM/PDF highlighting)**, **zero mid-page truncation**, and **zero inline `style` attributes**:

1. **Snapshot integrity check (`E4b` + `E4c1` `R2-09` guard):** For each non-null referenced `sha256`, **first validate `typeof sha256 === "string" && /^[0-9a-f]{64}$/.test(sha256)` before any cache lookup, path construction, or filesystem access** — failing closed with exit `2` (`SnapshotIntegrityError`, without echoing the malformed reference per §5.3 item 3) when non-string or malformed so neither `ToString` coercion nor path traversal is possible — then read `snapshots/<sha256>.html`, compute `sha256Hex(rawBytes)` on untouched bytes before BOM handling, and exit `2` if actual digest ≠ referenced `sha256` (fail closed on corrupt captures). If a valid 64-lowercase-hex `sha256` file is missing on disk (`ENOENT`), emit `groundingStatus: "missing-snapshot"`, `sourceId: null`, `sourceSha256: null`, `ontologyCitation: null`, and empty `locators: {}`, preserving the raw `quote` for inspection (`sha256: null` input performs no disk access and resolves to `groundingStatus: "unverified"`).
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
   - **Step 2e (Zero mid-page truncation & deterministic vectors):** `E4a` returns `{ sanitizedHtml, plainText, jsonLdBlocks, truncated: false }` (`E4c2a`/`E4c2b` own any optional post-grounding best-effort tail cap, invoked source-wide by `E8a`) and pins deterministic cross-repo vectors in `tests/fixtures/citation-validator/html-projection.v1.json`.
3. **Data-side grounding, direct capture provenance & locator hints (`resolve.ts`, Lot `E4b` — zero viewer code):**
   - For direct frozen HTML captures, populate `provenance = { sourceFile: "snapshots/<sha256>.html", docSha: sha256 }`.
   - **Data-side grounding verification (text/JSON-LD only — zero DOM traversal):**
     - **Pass 1 (Exact):** literal substring match of the **raw untrimmed `quote`** (when `quote.trim()` is non-empty; `null` or whitespace-only quotes skip Passes 1–4 to `unverified`) in `plainText` → `groundingStatus: "exact"`, recording `locators.textSpan` (`[start, end)` in `plainText`) plus ~24-char `locators.prefix` / `locators.suffix` context strings (omitting empty `prefix`/`suffix` at string bounds; enabling DS's `CitationSourceView` to disambiguate short 1–2 word values).
     - **Pass 2 (Whitespace & single-pass claim entity normalization):** match against pre-decoded `plainText` without running `decodeHtmlEntitiesOnce` a second time on `plainText`, via `quoteMatchesPredecoded` (`E/src/scrap/quote-match.ts`: fold `U+00A0` and `/\s+/g` to `" "` on `plainText`, test whitespace-folded `quote` first, then fall back once to `decodeHtmlEntitiesOnce(quote)`) and a reverse offset map back to `plainText` (matching DS §2.4’s HTML span normalization rather than accent/case folding) → `groundingStatus: "normalized"`, recording `textSpan` and `prefix`/`suffix`.
     - **Pass 3 (JSON-LD):** if absent from `plainText`, search `jsonLdBlocks[]` (exact then whitespace-normalized, without entity decoding) → `groundingStatus: "jsonld"`, recording only `locators.jsonLd = { blockIndex, start, end }` (no `locators.textSpan` and no `ontologyCitation.quoteSpan`).
     - **Pass 4 (Elided quotes — reached only after Passes 1–3 fail, `R2-11.2`):** if `quote` was not matched literally or whitespace/entity-normalized in Passes 1–3 (so a literal `"..."` or `"…"` actually present in `plainText` continues to ground as `"exact"` in Pass 1) and contains any of the four ellipsis markers (`…`, `[…]`, `[...]`, `...`, such as quotes produced by `E/src/source-grounding.ts:309–310`), split `quote` on those markers and `.trim()` each piece; **non-trivial segments** are pieces that are **non-empty after `.trim()`** (at least one non-trivial segment is required, rejecting marker-only quotes in Pass 4). Verify **every** non-trivial segment independently against `plainText` via **Pass 1 then Pass 2** (never `verifyVerbatim`'s accent/case folding and never `jsonLdBlocks[]`, so every matched segment maps to a `plainText` `[start, end)` span; **inter-segment document order is not enforced** on the data side). When all non-trivial segments match, emit `groundingStatus: "elided"`, recording the **first** non-trivial segment's `textSpan` + `prefix`/`suffix` in `locators` (omitting `ontologyCitation.quoteSpan`) while leaving full multi-segment visual highlighting to DS's `CitationSourceView`; if zero non-trivial segments remain or any segment fails Pass 1–2, fall through to Pass 5.
     - **Pass 5 (Unverified):** if still unmatched (including `sha256: null`, `quote: null`, whitespace-only `quote`, or `reason: "unverified_quote"` in `E/src/scrap/extract.ts:214`), record `groundingStatus: "unverified"` with **empty `locators: {}`** and `sourceId = sourceSha256 = ontologyCitation = null` so DS renders an explicit ungrounded indicator without dropping the claim.
   - **EN-L2 deduplication, `ontologyCitation.quoteSpan` placement & `proposed.agreement` ownership:** On grounded frozen HTML captures (`exact`, `normalized`, `jsonld`, `elided`), `E4b` sets `sourceId = sourceSha256 = sha256` and emits `ontologyCitation` (`source_file: "snapshots/<sha256>.html"`, `docSha: sha256`, `modality: "html"`, plus present `quote`, `quoteSpan`, `confidence`) with **`quoteSpan` (`locators.textSpan`) populated ONLY for `exact` and `normalized` — omitted for `jsonld` (whose `{ blockIndex, start, end }` is block-relative rather than a `plainText` span) and for `elided` (whose `locators.textSpan` covers only the first segment rather than the full quote)**; whenever `sourceId === null` (`unverified` or `missing-snapshot`), `sourceSha256` and `ontologyCitation` MUST be `null` (never emitted with a blank `source_file`). `E4b` computes `citationId = extractionCitationKey({ source_file: "", docSha: sha256 ?? undefined, quote: quote ?? undefined, quoteSpan })` (using that same `exact`/`normalized`-only `quoteSpan`, so span-grounded citations collapse by `[start, end)` while `jsonld`, `elided`, `unverified`, and `missing-snapshot` collapse on trimmed NFC `quote`), and `dedupeCitations(records)` collapses duplicate `citationId`s on a slot by **keeping the first `CitationRecord`** — `E4b` operates strictly on `CitationRecord[]` and never computes `proposed.agreement`. Slot-level `proposed.agreement` is owned by **Lot `E6b`** (`src/citation-validator/profiles/startup-address-golden.ts`; omitted on single-run `--results` slots in Lot `E6a2` and in `--mode blind-author`), which derives `{ label, nExtracting, totalRuns, crossFamily, conflictingValues? }` from the pre-deduplication per-run Layer-2 fields (§3.2) **before** passing resolved `member_quotes` through `dedupeCitations` for `slot.citations`, keeping per-run counts intact across citation collapse.
   - **Compatibility matrix against merged `E4b` (`#635`, `origin/main` `f81a404dd` — `F6`, `F10`, `R2-09`, `R2-11.2`):**

     | Newly Specified / Clarified Behaviour | Merged `E4b` Code & Test Citations | Classification & Required Action |
     |---|---|---|
     | **`Q8` / `R2-09` — Pre-I/O `typeof sha256 === "string" && /^[0-9a-f]{64}$/` guard & instrumented zero-I/O check** (exit `2` `SnapshotIntegrityError` without echoing reference, zero cache/path/reader calls; applies across all `E6b` candidates up front) | `src/citation-validator/resolve.ts:14–16, 55` *(omits `typeof sha256 === "string"`, allowing `["a".repeat(64)]` / `{ toString }` coercion to reach `readFileSync` and `Symbol()` to throw `TypeError`)*; `tests/citation-validator-resolve.test.ts:17` | **Production correction in `E4c1` (`E4c1 → E6a1`)** — add `typeof sha256 === "string"` guard before regex + injectable/instrumented snapshot reader in `resolve.ts` asserting **zero reader calls** across non-string, uppercase, wrong-length, and traversal refs + **mandatory `E6b` test** on `[validFirst, malformedSecond]` `snapshot_sha256s` fallback search asserting zero reader calls. |
     | **Untouched-bytes pre-BOM digest check** (`sha256Hex(rawBytes) !== sha256` throws `SnapshotIntegrityError` exit `2` before `projectHtmlSnapshot`) | `src/citation-validator/resolve.ts:17–19, 55`; `tests/citation-validator-resolve.test.ts:17–18` | **Already implemented & tested in `E4b`** — spec clarification only. |
     | **`ENOENT` `missing-snapshot` vs. `sha256: null` zero-I/O `unverified` + empty `locators: {}` (`M07`)** | `src/citation-validator/resolve.ts:17, 22, 55–61`; `tests/citation-validator-resolve.test.ts:46–49` (`toMatchObject` vacuous on `{}`) | **Already implemented in `E4b`** — spec clarification + **regression test pin `M07` (`expect(r.locators).toStrictEqual({})`) in `E4c1`**. |
     | **Blank / whitespace-only / `null` quotes** skip Passes 1–4 to `unverified` with `locators: {}` | `src/citation-validator/resolve.ts:32, 37, 42, 45, 57`; `src/scrap/quote-match.ts:167–168`; `tests/citation-validator-resolve.test.ts:49` (`null` only) | **Already implemented in `E4b`** — spec clarification + **regression test in `E4c1`** (`""` and `"   "` → `unverified`, `locators` `toStrictEqual({})`). |
     | **Pass 1 raw untrimmed substring match (`M17`) & boundary `prefix`/`suffix` omission** | `src/citation-validator/resolve.ts:23–25, 37–38`; `tests/citation-validator-resolve.test.ts:22–24, 38` (start-of-text omission only; `M17` unpinned) | **Already implemented in `E4b`** — spec clarification + **regression test pin `M17` (`plainText = "x alpha y"`, `quote = " alpha "` → `exact`, `textSpan: [1, 8]`) and end-of-text `suffix` omission in `E4c1`**. |
     | **Pass 3 JSON-LD exact then whitespace-only normalization (no entity decode)** | `src/citation-validator/resolve.ts:41–44`; `tests/citation-validator-resolve.test.ts:30–36` | **Already implemented in `E4b`** — spec clarification + **regression test in `E4c1`** pinning that entity-encoded JSON-LD claims (e.g. `&amp;`) are not decoded in Pass 3. |
     | **`Q5` / `R2-11.2` — Pass 4 elided segments** (all 4 markers `…`/`[…]`/`[...]`/`...`, non-empty trimmed segments, independent Pass 1–2 matching, reversed document order allowed, Pass-4-scoped marker-only rejection preserving Pass-1 literal `"..."`, accent/case-only rejected) | `src/citation-validator/resolve.ts:22, 37–38, 45–48`; `src/scrap/quote-match.ts:166–173`; `tests/citation-validator-resolve.test.ts:37–44` | **Already implemented in `E4b`** — spec clarification + **regression test in `E4c1`** pinning `...` marker, Pass-4 marker-only quotes (`"…"`, `"[...] ..."` when absent from `plainText`) vs. literal `"..."` grounding as `exact` in Pass 1, reversed document order (`elided` with first-segment `textSpan`), and rejection of accent/case-only matches. |
     | **`Q3` — `ontologyCitation.quoteSpan` omitted on `jsonld` & `elided`, `citationId`, & first-record `dedupeCitations`** | `src/citation-validator/resolve.ts:58–61, 65–68`; `src/citations.ts:134–170`; `tests/citation-validator-resolve.test.ts:34, 41, 51–55` | **Already implemented in `E4b`** — spec clarification + **regression test in `E4c1`** pinning `citationId` (`extractionCitationKey` without `quoteSpan`) and first-record `dedupeCitations` collapse on `jsonld` and `elided` records. |
     | **`Q7` — `proposed.agreement` owned by `E6b` over pre-dedup per-run fields** (`resolve.ts` computes zero agreement) | `src/citation-validator/resolve.ts:51–68` (`CitationRecord`-only) | **Already satisfied in `E4b`; owned by `E6b`** — **mandatory `E6b` acceptance tests** proving `dedupeCitations` never reduces `nExtracting` or `totalRuns`. |

4. **Post-grounding options (`E4c1` converted provenance & `E4c2a`/`E4c2b` conservative source-wide tail cap — `F8`, `R2-08`, `R3-05`):**
   - **Converted-source provenance (`E4c1`):** For hosts supplying converted provenance (e.g. PDF → markdown), map `ConvertedOrigin` (`E/src/converted-provenance.ts:50–57`) to `FrozenSourceRef.provenance`. Emit `originalRef` only when the original has a bundle-relative locator (never a host filesystem path). The `startup-address` CLI reads direct HTML captures.
   - **Optional best-effort safety tail-cap (`--max-snapshot-bytes <bytes>`, implemented in `E4c2a`/`E4c2b` and invoked source-wide by `E8a` — `F8`, `R2-08`, `R3-05`):** Omitted by default (`truncated: false`). **The cap is strictly best-effort, NEVER a guaranteed maximum** (whenever evidence preservation or valid AST prefix bounds cannot be demonstrated within `<bytes>`, the full untouched projection is retained with `truncated: false`). Refused with exit `2` in `--mode blind-author` or when `< 131072`. When explicitly supplied in `review-proposed` mode (`>= 131072` bytes), truncation is **never** applied per-citation or per-entity during resolution; instead, **`E8a` (`src/citation-validator/bundle-html.ts`)** invokes `E4c2b`'s `capFrozenSources(sources, entities, maxSnapshotBytes, readVerifiedRawSnapshot)` **once across the complete scoped `(sources, entities)` set after all in-scope citations have been resolved and before setting `entity.sources[].truncated` and computing `bundleDigest`**:
     1. **Private SHA-256-verified raw-source custody (`R3-05`):** `capFrozenSources` receives a **private, build-internal raw-snapshot accessor** `readVerifiedRawSnapshot: (sha256: Sha256Hex) => Uint8Array | null` (backed by `readFrozenSnapshot(captureDir, sha256)` or the resolver's private verified-bytes map, asserting `typeof sha256 === "string" && /^[0-9a-f]{64}$/.test(sha256)` and `sha256Hex(rawBytes) === sha256` on untouched bytes before returning `rawBytes`, throwing `SnapshotIntegrityError` exit `2` on mismatch, and returning `null` if absent). **`capFrozenSources` MUST NEVER reconstruct or re-parse the original AST from `sanitizedHtml`**, and **MUST NEVER attach or expose raw snapshot bytes (`rawBytes` / raw HTML) anywhere in `FrozenSourcePayload`, `FrozenSourceRef`, `ValidationEntityItem`, `CitationValidatorBundleManifest`, `CitationValidatorBulkPayload`, or the output HTML**.
     2. **UTF-8 byte-counting metric (`projectionUtf8Bytes`):** Measure the combined UTF-8 byte length (`utf8Bytes(s) = new TextEncoder().encode(s).byteLength`) of the retained HTML projection's three body fields:
        `projectionUtf8Bytes(p) = utf8Bytes(p.sanitizedHtml) + utf8Bytes(p.plainText) + p.jsonLdBlocks.reduce((n, b) => n + utf8Bytes(b), 0)`.
        If `projectionUtf8Bytes(full) <= maxSnapshotBytes` (or `readVerifiedRawSnapshot(sha256)` returns `null`), keep `full` untouched (`truncated: false`).
     3. **Verbatim JSON-LD preservation & oversized JSON-LD skip:** Preserve `jsonLdBlocks[]` and every `{ blockIndex, start, end }` offset completely untouched. Because `jsonLdBytes = full.jsonLdBlocks.reduce((n, b) => n + utf8Bytes(b), 0)` is irreducible, whenever `jsonLdBytes >= maxSnapshotBytes` (oversized JSON-LD), skip truncation (`truncated: false`, full projection retained).
     4. **Source-wide all-segment retention floor:** For each `sourceId` (`sha256`), compute `minPlainTextEnd` as the maximum `plainText` UTF-16 offset required across **every** grounded citation (`exact`, `normalized`, `elided`) referencing `sourceId` across **all** in-scope entities — taking the maximum of `locators.textSpan[1] + (locators.suffix?.length ?? 0)` and **every verified segment's `end` offset `spans[0..m-1]` on `elided` citations** (`0` when referenced only by `jsonld` citations or entity `sources[]` without `plainText` spans), while `CitationRecord.locators.textSpan` continues to expose only `spans[0]`.
     5. **Deterministic `parse5` AST prefix boundaries incl. zero-text nodes & conservative search (`src/scrap/html-snapshot.ts`, Lot `E4c2a` — `R3-05`):** Keep `projectHtmlSnapshot(rawBytes)` 100% byte-identical on all `E4a` outputs. Over the `parse5` AST parsed from verified `rawBytes`, keep everything outside `<body>` (`<head>` `<title>` / `<noframes>` / `<noscript>`) untouched (`U = 0` when no `<body>` exists) and enumerate the `U` ordered retainable leaf units inside `<body>` in pre-order DFS:
        - Each non-empty `#text` node outside `<noscript>` contributes its Unicode scalar values (`Array.from(node.value)`, never splitting UTF-16 surrogate pairs or multibyte UTF-8 sequences);
        - Each outer `<noscript>` element inside `<body>` contributes **one atomic leaf unit** (either omitted completely or retained with its entire raw `#text` intact — never sliced mid-`<noscript>`, avoiding partial fragment re-parse shifts);
        - **Zero-text nodes rule:** Empty `#text` nodes, comments/doctypes, void elements (`<br>`, `<hr>`, `<img>`, `<input>`, `<wbr>`, `<meta>`, `<link>`, etc.), stripped/embedded subtrees (`<script>`, `<style>`, `<template>`, `<svg>`, `<math>`, `<iframe>`, etc.), and empty element containers (`<div></div>`, `<span></span>`, etc.) contribute **zero** leaf units. At `k === 0`, `prefixAt(0)` sets `body.childNodes = []` (retaining zero `<body>` nodes and omitting all zero-text `<body>` children). At `1 <= k <= U`, `prefixAt(k)` retains **strictly the minimal AST prefix ending immediately at leaf unit `k`**: all ancestor elements of unit `k` (closed immediately after unit `k`), all preceding sibling subtrees strictly before unit `k`'s ancestor chain (retaining inter-span `<br>`/`<hr>`/block separators that precede unit `k`), the prefix of unit `k` itself, and **zero** descendants or later siblings after unit `k` (deterministically omitting all trailing zero-text and structural nodes after unit `k`), serialized with the exact `E4a` `walkPlain` and `walkHtml` walkers alongside untouched `full.jsonLdBlocks`.
        - **Conservative deterministic search (zero monotonicity assumption):** Let `f(k) = projectionUtf8Bytes(prefixAt(k))`. If `f(0) > maxSnapshotBytes` (e.g. `<head>` prose + `jsonLdBlocks[]` already exceed budget), skip truncation (`truncated: false`). Otherwise (`f(0) <= maxSnapshotBytes < f(U)`), bisect `lo = 0, hi = U` while `hi - lo > 1` (`mid = Math.floor((lo + hi) / 2)`; set `lo = mid` if `f(mid) <= maxSnapshotBytes`, else `hi = mid`). Without assuming global monotonicity of `f`, the discrete bracket invariant `f(lo) <= maxSnapshotBytes < f(hi)` deterministically yields a conservative candidate `cand = prefixAt(lo)` satisfying `f(lo) <= maxSnapshotBytes < f(lo + 1)` in `ceil(log2(U))` evaluations.
     6. **Fail-safe four-condition evidence-preservation proof & explicit permitted skip (`E4c2b` — `R3-05`):** Accept `cand` (`truncated: true`, updating `entity.sources[].truncated = true` on referencing entities) **if and only if all four conditions hold**: (i) `projectionUtf8Bytes(cand) <= maxSnapshotBytes`, (ii) `cand.plainText.length >= minPlainTextEnd`, (iii) `full.plainText.startsWith(cand.plainText)`, **and** (iv) re-running `groundQuote(cand, c.quote!)` on every grounded citation (`exact`, `normalized`, `elided`, `jsonld`) referencing `sourceId` across all in-scope entities reproduces `c.groundingStatus` and `c.locators` identically. **Whenever `f(0) > maxSnapshotBytes` or `cand` fails any of the four conditions (so evidence preservation within `<bytes>` cannot be demonstrated), deterministically skip truncation for that snapshot (`truncated: false`, full projection retained untouched).**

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
     - `--results <results.ndjson>`: single-run `engram scrap extract` / `scrap import` output (`E/src/scrap/extract.ts:194–244, 399–406`; Lot `E6a2`, `proposed.agreement` omitted).
     - `--golden <layer2-golden.ndjson>`: Layer-2 converged golden output (`T/tools/lotb/golden/layer2.mjs:1115–1209, 1460–1521, 1585–1644`; Lot `E6b`), projecting each office's `fields[sub]` (`value`, `key`, `label`, `cross_family`, `n_extracting`, `votes`, `member_quotes`) + `overflow` + `primary` + `snapshot_sha256s`. Lot `E6b` owns computing `proposed.agreement` **from the pre-deduplication per-run Layer-2 fields before** resolving `member_quotes` and collapsing `slot.citations` via `E4b` `dedupeCitations` (any future multi-run profile likewise computes `proposed.agreement` over pre-dedup per-run assertions prior to `dedupeCitations`):
       - **Normalization & `conflictingValues` rules (`F7`, `R2-10`):** Let `totalRuns = record.n_runs`, and define `dissentOf(votes, selectedVote)` over `Object.values(votes ?? {})` as the **unique, non-null, non-empty string vote tokens `v` (`typeof v === "string" && v.length > 0`) satisfying `v !== selectedVote`, deduplicated and sorted lexicographically via UTF-16 code-unit order (`cmpLex`)** — **`conflictingValues` MUST exclude the selected vote and `null` votes, and MUST be omitted completely when empty**:
         1. *Sub-fields (`office[i].<subField>`):* Both `f.votes` (`Readonly<Record<string, string | null>> | undefined`) and `f.key` (`string | null`) live in `layer2.mjs`’s **canonical key domain** (`T/tools/lotb/golden/layer2.mjs:1115, 1134, 1508–1514`). **Require own property `f.key` (`Object.hasOwn(f, "key") && (f.key === null || typeof f.key === "string")`, failing closed with `SchemaFailure` exit `2` if missing or malformed) and set `selectedKey = f.key` — NEVER falling back to raw `f.value` (which would falsely conflict e.g. raw `"Suite 200"` against unanimous canonical vote `"200"`) and introducing zero Canada Post normalization into Engram (`R2-10`).** Set `nExtracting = f.n_extracting ?? Object.keys(f.votes ?? {}).length`: when `f.n_extracting` is omitted, fallback `Object.keys(f.votes ?? {}).length` **explicitly includes `null`-valued vote entries (`votes[run] === null`)**, matching `layer2.mjs:1134, 1138` where `votes` already holds only `"ok"` member runs (an `"ok"` sub-field abstention counts toward `nExtracting` while remaining excluded from `conflictingValues`). Emit `{ label: f.label, nExtracting, totalRuns, crossFamily: f.cross_family, ...(dissent.length > 0 ? { conflictingValues: dissent } : {}) }` with `dissent = dissentOf(f.votes, selectedKey)`.
         2. *Proposed `office[i].__presence`:* emit `{ label: office.presence_label, nExtracting: office.extracting_runs.length, totalRuns, crossFamily: (office.extracting_families?.length ?? 0) >= 2 }`, always omitting `conflictingValues`.
         3. *Scalar `overflow_canadian_offices`:* `ovf.votes` (`Readonly<Record<string, "true" | "false">> | undefined`, `layer2.mjs:1592–1593`) uses `"true"` / `"false"` vote tokens while `ovf.value` is `"true" | null` (`null` for both accepted `"false"` absence and undecided splits): map `selectedVote = ovf.value === "true" ? "true" : (ovf.label === "unresolved" || ovf.label === "disputed_correlated" ? null : "false")` so unanimous/accepted `"false"` never creates a false conflict against `"false"`, `nExtracting = Object.keys(ovf.votes ?? {}).length`, and emit `{ label: ovf.label, nExtracting, totalRuns, crossFamily: ovf.cross_family, ...(dissent.length > 0 ? { conflictingValues: dissent } : {}) }` with `dissent = dissentOf(ovf.votes, selectedVote)`.
         4. *Omission cases:* `proposed.agreement` is omitted completely on empty-packet `office[0].__presence` (`offices: []`), `capture.__terminal_audit`, single-run `--results` (`E6a2`), and `--mode blind-author`.
       - **Up-front pre-I/O SHA-256 validation across all candidates (`Q8`, `R2-09`):** Before opening or reading **any** snapshot for a packet, validate `typeof sha === "string" && /^[0-9a-f]{64}$/.test(sha)` across **every** element of `record.snapshot_sha256s` **and** every non-null `attribution.snapshot_sha256` across all `member_quotes` — failing closed with `SnapshotIntegrityError` (exit `2`, **zero calls** to the snapshot reader) even when `record.snapshot_sha256s` contains a valid matching first candidate followed by a malformed later candidate that fallback search would otherwise never reach.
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
   - `EvaluationPair` derivation (`:154–204`): admits `kind === "class" || kind === "field"`, keeping `note` excluded per `SPEC:144, 155`.
   - **Field-scoped historical stale-veto predicate & frozen-ontology non-regression (`reduce.ts:115–119`, Lot `E5a2` — `R2-06`):** On `reject`, `headGone` extends strictly inside the `kind === "field"` arm by comparing the **historical human decision's own `subjectVersion`** (`entries[head.decision - 1]!.subjectVersion`) against the **incoming transition's `e.subjectVersion`** — never against the final read-model context `at.subjectVersion`:
     ```ts
     const headSv = head !== null ? entries[head.decision - 1]!.subjectVersion : undefined;
     const headGone = head === null
       || (sel !== undefined && sel.subjectVersion !== e.subjectVersion)
       || (t.value.kind === "field" && head.selected === null && headSv !== e.subjectVersion);
     ```
     This guarantees: (i) historical transition validity is invariant to `at.subjectVersion`, (ii) same-version `veto` protection (`headSv === e.subjectVersion`) and `exportStreamJsonLd` single-invalidation (`export.ts:21–23`) hold unchanged, and (iii) `class` and `note` reducer behaviour (including persistent `class` vetoes pinned by `tests/annotation-trust-lot4a.test.ts:127–150, 178`) remains 100% untouched.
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
| **Correct / Missing value** on shown AI value to `newVal` (`newVal !== aiVal`; canonical **"missing value"** maps exclusively to `correct(value: null)` on non-null `aiVal` per §2.3 — no `reject` alternative; omitted on `readOnly: true` & `groupRole === "presence"` per `F4`) | `aiRev` exists, is `open`, `!slot.readOnly && slot.groupRole !== "presence"`, and **`newVal !== aiVal`** (NEVER `null → null`) | `slot.slotKey` / `proposed.valueRef` (`revision: aiRev`) | `{ kind: "correct", judged: aiRev, value: { kind: "field", schema, field, value: newVal } }` | `"ui-select"` | `{ proposal: "shown", shown: [aiRev] }` | Optional trimmed `classReasonCode` & `rationale` (omitted if blank; `classReasonCode` persisted on `Entry`, never on `humanHead`); optional citation (`require_source_file: false`) | `aiRev` → `corrected` (terminal); new rev `human-asserted` / `trusted`; `known-error` | `SPEC:95, 112, 116, 149`; `reduce.ts:96–111`; `profile.ts:54` |
| **Add present value** when AI asserted `null` (AI FN, or `ambiguous: true` `unresolved`; omitted on `readOnly: true` & `groupRole === "presence"`) | `aiRev` exists with `aiVal === null`, `newVal !== null`, and `!slot.readOnly && slot.groupRole !== "presence"` | `slot.slotKey` / `proposed.valueRef` (`revision: aiRev`) | `{ kind: "correct", judged: aiRev, value: { kind: "field", schema, field, value: newVal } }` | `"ui-select"` | `{ proposal: "shown", shown: [aiRev] }` | `classReasonCode: "insufficient-evidence"` (or `"contradicted"`); optional trimmed `rationale` & citation | `aiRev` → `corrected`; new rev `human-asserted` / `trusted`; `known-error` (AI FN) | `SPEC:112, 149`; `reduce.ts:96–111` |
| **Add unproposed record/slot** OR **author blind value / blind absence (`null`)** *(permitted on `readOnly: true` when no current-version open `aiRev` exists, `F4`)* | No current-version open `aiRev` (`ai === null` or `ai.subjectVersion !== subjectVersion` with `proposed === null`, `R2-06`) | `slot.slotKey` / `null` | `{ kind: "assert", value: { kind: "field", schema, field, value: newValOrNull } }` | `"ui-select"` | `{ proposal: "not-shown" }` iff `mode === "blind-author"`; else `{ proposal: "shown", shown: displayedAiRevisions }` (`shown: []` when no AI existed, `R2-11.1`) | Optional trimmed `classReasonCode` & `rationale` (`classReasonCode` on `Entry` only) & citation (`require_source_file: false`) | `human-asserted` / `trusted`, `evaluationRole: null` (no evaluation pair unless `displayedAiRevisions` holds a same-version AI rev) | `SPEC:91, 108, 151–152, 155`; `reduce.ts:77–83, 175–185` |
| **Uncertain / Defer** | **`aiRev` exists at `subjectVersion`, is `open`, AND `ReadModel.human === null`** (disabled in `blind-author`, disabled on unproposed or old-version AI-only slots, disabled after any human decision) | `slot.slotKey` / `proposed.valueRef` (`revision: aiRev`) | `{ kind: "uncertain", judged: aiRev }` | `"ui-select"` | `{ proposal: "shown", shown: displayedAiRevisions }` | Optional trimmed non-empty `rationale` (omitted if blank); optional citation | `aiRev` → `uncertain` / `withheld`; `ReadModel.human` remains `null`; no pair | `SPEC:110, 124, 155`; `profile.ts:13, 21`; `reduce.ts:19, 82–86, 204` |
| **Needs-elicitation** (`question`) | **`aiRev` exists at `subjectVersion`, is `open`, AND `ReadModel.human === null`** (exact same state guard as `uncertain`) | `slot.slotKey` / `proposed.valueRef` (`revision: aiRev`) | `{ kind: "needs-elicitation", judged: aiRev, question }` | `"ui-select"` | `{ proposal: "shown", shown: displayedAiRevisions }` | Mandatory trimmed non-empty `question` (`parse.ts:84`; fail closed on whitespace-only); optional trimmed `rationale` & citation | `aiRev` → `awaiting-elicitation` / `withheld`; `ReadModel.human` remains `null`; no `EvaluationPair` (JSON-LD `oa:questioning`) | `SPEC:110, 124, 155`; `profile.ts:13, 20`; `parse.ts:84`; `reduce.ts:21, 64–67, 82–86, 204`; `export.ts:78–79` |

#### Table B — Exact Supersede & Post-Inquiry State Machine (`R2-04`, `R2-06`, `R2-11.1`)

Because `corrected` and `rejected` are **terminal** (`SPEC:116`, `profile.ts:17`), a revision cannot be invalidated twice (`export.ts:21–23`), a non-stale confirmed revision cannot be confirmed again (`SPEC:116`, `profile.ts:22`), `uncertain` and `needs-elicitation` require a current-version `open` target (`reduce.ts:19, 21, 53, 84–88`), **every `correct` transition requires `canCorrect` (`!slot.readOnly && slot.groupRole !== "presence"`, `R2-04`)**, and `confirm`/`correct`/`reject` MUST list `action.judged` in `exposure.shown` (`parse.ts:73`), every follow-up transition MUST obey this closed table (every event carries required `fieldKey === slot.slotKey` and `valueRef` matching the target below):

| Current Slot State (`ReadModel`) | Reviewer's New Choice | Required Event `valueRef` | Exact Valid Entry | `replacesHuman` | `exposure` | Enforced By |
|---|---|---|---|---|---|---|
| `human === null`, `ai.subjectVersion === subjectVersion`, `ai.validation ∈ {"uncertain", "awaiting-elicitation"}` (open inquiry state) | `confirm` / `correct` (`v2 !== aiVal`, **iff `canCorrect`**) / `reject` / `uncertain` / `needs-elicitation` | `proposed.valueRef` (`revision: aiRev`) | **Follows Table A** (`judged: aiRev`; `correct` disallowed when `!canCorrect`) | `null` | `{ proposal: "shown", shown: displayedAiRevs }` | `profile.ts:13, 20–22`, `reduce.ts:64–67, 84–88`, `iterator.ts:14–17` (`E5b1` / `E5c1` enforce `canCorrect`) |
| `human === null`, no current-version `aiRev` (`blind-author`, unproposed, or old AI-only `ai.subjectVersion !== subjectVersion` with `proposed === null`, `R2-06`) | `assert` (`v2` or `null`); `uncertain` & `needs-elicitation` **disallowed** | `null` | `{ kind: "assert", value: v2 }` (`allowedActions: ["assert"]`) | `null` | `{ proposal: "not-shown" }` iff `mode === "blind-author"`; else `{ proposal: "shown", shown: displayedAiRevs }` | `parse.ts:82`, `reduce.ts:53, 58, 77–83`, `iterator.ts` (Lot `E5a2`) |
| Any `human !== null` (`confirm` / `correct` / `assert` / `veto`, active or `stale`) | `uncertain` or `needs-elicitation` | — | **Disallowed** (`allowedActions` omits both) | — | — | `allowedActions`, `sealEntry` (`seal-entry.ts:17–18`), and `E5b1` replay guard |
| `!stale && human.action === "confirm"` (`decision: d`, `selected: aiRev`) | Same revision re-confirm (`judged: aiRev`, `R2-04`) | — | **No-op** in UI (append nothing, no user error required; `{ accepted: false }` in `validator-contract.v1.json` `intents[]` per §2.5 `F2` / `R2-04`) | — | — | `SPEC:116`, `profile.ts:22`, `iterator.ts:16` |
| `!stale && human.action === "confirm"` (`decision: d`, `selected: aiRev`) | Replacement `v2 !== aiVal` (or `null` for missing value if `aiVal !== null`), **iff `canCorrect`** (`R2-04`) | `humanHead.selectedValueRef` (`revision: aiRev`, NEVER `d`) | `{ kind: "correct", judged: aiRev, value: v2 }` (disallowed when `!canCorrect`) | `d` | `{ proposal: "shown", shown: displayedAiRevs }` | `SPEC:112, 116`, `reduce.ts:23, 89–111`, `iterator.ts:15–16`, `E5b1` |
| `!stale && human.action === "confirm"` (`decision: d`, `selected: aiRev`) | Veto (reject) | `humanHead.selectedValueRef` (`revision: aiRev`, NEVER `d`) | `{ kind: "reject", judged: aiRev, reason }` | `d` | `{ proposal: "shown", shown: displayedAiRevs }` | `SPEC:113, 130`, `reduce.ts:24, 89–95, 113–123` |
| `!stale && human.action === "correct"` (`decision: d`, `selected: d`, `aiRev` terminal `"corrected"`) | New value `v3 !== v2` (including `null` or restoring `aiVal`), **iff `canCorrect`** (`R2-04`) | `humanHead.selectedValueRef` (`revision: d`; omits `contentDigest` while `d > baseEntryCount` per `R3-01`) | `{ kind: "correct", judged: d, value: v3 }` | `d` | `{ proposal: "shown", shown: [...displayedAiRevs, d] }` | **MUST judge `d`**, never terminal `aiRev`; row-3 pairing preserved via `displayedAiRevs` (`SPEC:150, 155`, `parse.ts:73`, `reduce.ts:190`, `export.ts:22`) |
| `!stale && human.action === "correct"` (`decision: d`, `selected: d`) | Veto (reject) | `humanHead.selectedValueRef` (`revision: d`; omits `contentDigest` while `d > baseEntryCount` per `R3-01`) | `{ kind: "reject", judged: d, reason }` | `d` | `{ proposal: "shown", shown: [...displayedAiRevs, d] }` | **MUST judge `d`** (`SPEC:113`, `reduce.ts:113–123`) |
| `!stale && human.action === "assert"` (`decision: d`, `selected: d`) in **blind-author** mode | New value `v2` (including `null`) | `null` | `{ kind: "assert", value: v2 }` | `d` | `{ proposal: "not-shown" }` | `SPEC:155` (preserves `not-shown` exposure, no `blind` pairing in v1) |
| `!stale && human.action === "assert"` (`decision: d`, `selected: d`) in **review-proposed** mode | New value `v2 !== v1` (**iff `canCorrect`**, `R2-04`) or veto (`reject`; always permitted) | `humanHead.selectedValueRef` (`revision: d`; omits `contentDigest` while `d > baseEntryCount` per `R3-01`) | `{ kind: "correct", judged: d, value: v2 }` (iff `canCorrect`) or `{ kind: "reject", judged: d, reason }` | `d` | `{ proposal: "shown", shown: [...displayedAiRevs, d] }` | `SPEC:112–113`, `parse.ts:73`, `reduce.ts:23–24`, `iterator.ts:15–16`, `E5b1` (`!canCorrect` omits `"correct"`) |
| `!stale && human.kind === "veto"` (`decision: d`, `selected: null`, `judged` terminal `"rejected"`) | Supply value `v2` (or restore `aiVal` / restore `office[i].__presence` with `"present"` / assert `null`; permitted on `readOnly: true` per `F4`) | `null` | **`{ kind: "assert", value: v2 }`** | `d` | `{ proposal: "not-shown" }` iff `mode === "blind-author"`; else **`{ proposal: "shown", shown: displayedAiRevs }`** (`shown: []` on human-only `review-proposed` per `R2-11.1`) | **MUST emit `assert`** (`confirm`/`correct`/`reject` on terminal rev or non-value rev `d` all throw in `reduce.ts:56–61`; `SPEC:108, 116, 130`; row-3 pairing in `reduce.ts:177–178`) |
| `!stale && human.kind === "veto"` (`decision: d`, `judged` terminal `"rejected"`) | Re-reject same terminal rev | — | **Disallowed** (`allowedActions` omits `"reject"`) | — | — | `SPEC:116`, `export.ts:22` |
| `human !== null` with `stale === true` (`decision: d` at `sv_old !== subjectVersion`, `R2-04`, `R2-06`) | Fresh open `aiRev` at `subjectVersion`: `confirm` *(permitted even after stale `confirm` or equal text)* / `correct` (**iff `canCorrect`**, `v2 !== aiVal`) / `reject`; no fresh `aiRev` at `subjectVersion`: `assert` | `proposed.valueRef` (`revision: aiRev`) if fresh `aiRev`, else `null` | `{ kind: "confirm" \| "correct" \| "reject", judged: aiRev, ... }` or `{ kind: "assert", value: v2 }` | `d` | `{ proposal: "not-shown" }` iff `mode === "blind-author"`; else `{ proposal: "shown", shown: displayedAiRevs }` | `reduce.ts:58, 66–69, 115–123`, `iterator.ts` (Lot `E5a2`, §2.5 Table 2.5-A) |

#### Author, Timestamp, Provenance & Deterministic Entry Sealing (`E3b` / `E5a2` `sealEntry` & `E5b1`/`E5b2` Replay Parity — `B1`, `R2-01`, `R2-05`, `R3-01`–`R3-03`)

DS's standalone offline shell stays 100% free of browser-side JCS/SHA-256/`Entry`-envelope code and exports chronological `VerdictLedgerWire.events[]` (§2.4). Engram's `sealEntry(event, ctx, seq)` (`E3b` + `E5a2`) deterministically seals every `AnnotationVerdictEvent` into a 24-key `Entry` passing `parseEntry(entry, { live: false })` (`E/src/annotation-trust/parse.ts:29, 100–102`), while `E5b1` (`src/citation-validator/replay.ts`, reused by `E5b2` `resume.ts`, `E7a` `export`, and `E9` `verify`) enforces full originating-context parity (`R2-05`, `R3-01`–`R3-03`):

- **Pre-sealing, original-base wire guards & originating-context sealed-stream invariants (`E3b` / `E5a2` / `E5b1`):** `sealEntry` asserts `event.fieldKey === event.stream.slot` (trimmed non-empty), `event.valueRef !== null && event.valueRef.revision === event.intent.judgedRevision` on `confirm | correct | reject | uncertain | needs-elicitation` and `event.valueRef === null` on `assert`, **when `event.valueRef !== null && event.valueRef.contentDigest !== undefined`, asserts `ctx.entries[event.valueRef.revision - 1]?.contentDigest === event.valueRef.contentDigest` (`SchemaFailure` on mismatch, Lot `E5a2`)**, asserts `event.intent.question` trimmed non-empty on `needs-elicitation` (`parse.ts:84`), and for `uncertain` / `needs-elicitation` reduces `ctx.entries` to require an open `ai` revision at `event.subjectVersion` and `ReadModel.human === null`. In production ledger replay (`E5b1`), **committed base-prefix verification (`0 .. B_len - 1`, where `B_len = baseEntries.length` on the originating bundle) is strictly separated from newly appended validation (`>= B_len` / `events[]`)**:
  - *Raw `VerdictLedgerWire.events[]`:* before calling `sealEntry` (`seq = idx + 1`), `E5b1` enforces all §2.5.4 Step-B2 guards against the verified originating bundle context, including `event.intent.judgedRevision === targetRef.revision && event.valueRef.revision === targetRef.revision` (`R3-02`) and classifying targets **exclusively against the original committed `B_len`** (`targetRef.revision <= B_len` committed vs. `targetRef.revision > B_len` originally unsealed, refusing **any** supplied `contentDigest` — even the eventual sealed digest — when `targetRef.revision > B_len`, `R3-01`).
  - *Sealed `VerdictLedgerWire.streams[]` (`R3-03`):* for newly appended entries (`>= B_len` in `export`/`verify`) and across all historical human entries in `--resume`, `E5b1` recovers each human entry's **verified originating context** `(B_orig, origEntity, origSlot)` from digest-verified originating bundles (`parseBundleManifest` + `bundleDigestOf`) matched via `verdicts.bundleDigest` / `e.actor.receiptRef`'s `"local-ui:<16-hex>:..."` prefix (**never** evaluating historical entries against a later bundle's final slot metadata, and **failing closed with `SchemaFailure` exit `2` whenever required originating context cannot be established**). Against prefix `entries.slice(0, idx)` and `(B_orig, origEntity, origSlot)`, `E5b1` enforces **only reconstructable wire/ontology invariants**: (1) `parseEntry(e, { live: false })`, human UI `channel`, `recorderRef`/`policyRef`, `receiptRef === authorityReceiptRef` with `<16-hex>` matching `B_orig.bundleDigest.slice(0, 16)`, `template`/`profile`, and `e.pinsDigest` committing to `B_orig.ontology.fieldSchemaPin`; (2) `e.stream`, `e.subjectVersion === origEntity.subjectVersion`, `e.expectedRevision === prevState.revision`, and `e.replacesHuman === (prevState.humanHead?.decisionRevision ?? null)` where `prevState` is projected under `(origSlot, B_orig.mode, B_orig.ontology.fieldSchemaPin, origEntity.subjectVersion)`; (3) `prevState.allowedActions.includes(e.action.kind)` (using originating `canCorrect = !origSlot.readOnly && origSlot.groupRole !== "presence"`), `e.action.judged === targetRef.revision` on judging actions, `e.action.value.{kind, schema, field}` matching `("field", B_orig.ontology.fieldSchemaPin, origSlot.fieldPath)` on `assert`/`correct`, `e.action.value.value !== targetValue` on `correct`, and `classReasonCode` restricted to `assert`/`correct`; (4) `e.exposure` matching §2.3 invariant 4 under `B_orig.mode`; and (5) `reduceEntries([...prefix, e], ...)` succeeding — while **never** asserting non-reconstructable pre-sealing wire properties (such as whether optional `event.valueRef.contentDigest` was supplied before sealing).
- **Deterministic `eventHash` & `requestId`:** Let `h = sha256(jcs(event))` (64 lowercase hex via RFC 8785 `E/src/ontology-guardian/canonical.ts:59–99`). Derive a deterministic canonical lowercase UUIDv4-formatted `requestId` passing `parse.ts:40`:
  ```ts
  `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, "0")}${h.slice(18, 20)}-${h.slice(20, 32)}`
  ```
- **`actor`, `seq` convention & recorder refs:** `receiptRef = "local-ui:" + ledger.bundleDigest.slice(0, 16) + ":" + h.slice(0, 12) + ":" + seq`, where `seq` is the **1-based position `idx + 1` (`1 .. ledger.events.length`)** when sealing `VerdictLedgerWire.events[]` (and the vector's explicit integer `seq >= 1` in `validator-contract.v1.json`); `actor = { kind: "human", actorRef: event.actorRef, channel: event.channel, receiptRef }` (where `actorRef` is an explicit opaque reviewer ID — never inferred from OS/browser telemetry); `recorderRef = "engram:citation-validator/1.0.0"`; `policyRef = "engram:citation-validator-policy/1.0.0"`; `authorityReceiptRef = receiptRef`.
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

Schema `engram.citation-validator.verdicts/v1` (extending §2.4 `VerdictLedgerWire` with sealed `streams[]`, derived `effective[]`, required `verdictsDigest`, and — whenever `effective[]` is emitted — required `judgeEvidenceDigest`), RFC 8785 sorted keys, trailing `\n` (for `startup-address`, `partition` / `partitionScope` carries `"eval" | "sealed" | "all" | "unsplit"`). Any raw DS offline ledger carrying unsealed `events[]` is deterministically sealed via `E3b` `sealEntry` on the matching `--bundle` base before export/verify. Since v0.3.5, `effective[]` is the **LLM-as-judge accepted set** defined normatively below (§2.4 `EffectiveEntry`): it holds exactly the in-scope proposed values that pass the structural/human/stale gates and carry at least one citation accepted by **both** AI judges of the designated pair, sorted by `(entityId, slotKey)` — never the decided-only, all-slot, or extraction-run-vote projections considered before the 07/12 owner rulings. A `verdicts` export **without** a judge file (§5.1 `--judge-verdicts`) remains pre-canonical in exactly the Lot `E7a` sense: sealed `streams[]` + `verdictsDigest`, with `effective` and `judgeEvidenceDigest` omitted entirely — omitting means “not judged”, never “nothing accepted”. The pre-v0.3.5 human-decision entry shape (`decidedAt`/`decidedBy`/`evaluationRole`/`judgedAiValue`/`rationale`/`rejectReason`/`trust`/`validation`) is withdrawn; human decisions remain fully represented by `streams[]` and by Artifact 2 `overrides.json`:

```json
{
  "authorRef": "reviewer:owner",
  "bundleDigest": "<64-hex>",
  "effective": [
    {
      "citations": [
        { "citationId": "<citation-key>", "judgeKeys": ["<64-hex judgeKey, judge A>", "<64-hex judgeKey, judge B>"] }
      ],
      "entityId": "pkt-synth-001",
      "partition": "eval",
      "slotKey": "office[0].street",
      "value": "100 Rue Synthétique",
      "valueRef": { "contentDigest": "<64-hex>", "revision": 1 }
    }
  ],
  "judgeEvidenceDigest": "<64-hex over canonical {judges, consulted records}>",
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

**AI judges, judge verdict records, and where they live (v0.3.5).** One *AI judge* is one large-language-model evaluator from a **designated pair** of two judges with distinct `model` identifiers. Each judge independently evaluates **each citation** — never a whole packet at once — from exactly four inputs: the proposed `value`, the canonical slot `fieldPath` (`label` is its display alias, not an independent verdict input), the citation `quote` verbatim, and a source-context excerpt taken by the producer from the frozen snapshot identified by `sourceSha256` (bundle `sources` payload: `plainText`/`jsonLdBlocks` for HTML and text modalities, producer-side page text for PDF). Judges are never shown human verdicts, extraction-run `agreement`, `groundingStatus`, or the other judge's verdict, so no anchoring flows into the records. A judge returns only `acceptable: boolean` plus an optional closed `reasonCode` (free-text rationales are never stored). **Tolerance (normative for judge prompts):** a citation is acceptable when a careful reader would take quote + context as supporting the value — including a paraphrase expressing the same fact in other words, a normalised form (case, accents, punctuation, spacing, number formats, expanded abbreviations, reordered components), an elided quote (`…` / `[…]`) whose visible parts plus context support the value, and a value assembled from parts present in quote + context. It is not acceptable when the quote is unrelated or missing, supports a different value, contradicts the value, comes from another entity/record in the source, adds a fact present in neither quote nor context, or the context needed to decide is absent. Judge verdicts live **outside** the ontology streams, in a separate digest-bound **judge file** (`judge-verdicts.json`, RFC 8785 sorted keys, trailing `\n`, custody mode `0600` per §5.3):

```ts
export type JudgeReasonCode =
  | "verbatim-support" | "paraphrase-support" | "normalized-support"       // acceptable === true
  | "no-support" | "contradicted" | "wrong-source" | "insufficient-context"; // acceptable === false

/** One judge of the designated pair (mirrors the §3.2 AI `pipeline` provenance fields). */
export interface JudgeIdentity {
  /** Trimmed non-empty opaque model identifier (e.g. a provider/model alias); pair members differ here. */
  readonly model: string;
  /** Own property, `null` when the producer cannot name a version (as on the converged AI actor). */
  readonly modelVersion: string | null;
  /** SHA-256 over the exact judge-prompt bytes (including tolerance rules & output format). */
  readonly promptDigest: Sha256Hex;
  /** Optional human-readable prompt label; never part of the cache-key preimage (identity digests cover it verbatim). */
  readonly promptId?: string;
}

/** One judge's frozen verdict on one (value, citation); immutable once written for its `judgeKey`. */
export interface JudgeVerdictRecord {
  /** Cache key over (citation, value, source snapshot, field, judge model + prompt) — preimage below. */
  readonly judgeKey: Sha256Hex;
  /** Provenance of where this citation was first judged; selection on ingest is by `judgeKey` only. */
  readonly entityId: string;
  readonly slotKey: string;
  readonly citationId: string;
  /** Judged proposed value (trimmed non-empty; explicit absence is never judged in v0.3.5). */
  readonly value: string;
  /** Frozen snapshot the judge read: resolved snapshot digest `citation.sourceSha256 ?? citation.sourceId` (64-hex; equal whenever both are present, §2.2). */
  readonly sourceSha256: Sha256Hex;
  /** Agrees with exactly one member of the file's `judges` pair on (`model`, `modelVersion`, `promptDigest`). */
  readonly judge: JudgeIdentity;
  /** Opaque trimmed non-empty producer run reference for the pass that created this record. */
  readonly runRef: string;
  readonly acceptable: boolean;
  readonly reasonCode?: JudgeReasonCode;
}

export interface JudgeVerdictsFile {
  readonly schema: "engram.citation-validator.judge-verdicts/v1";
  /** Designated pair: exactly two identities with distinct `model`s, sorted ascending by `(model, promptDigest, modelVersion ?? "", promptId ?? "")` in UTF-16 code-unit order. */
  readonly judges: readonly [JudgeIdentity, JudgeIdentity];
  /** Sorted by `judgeKey` (UTF-16), `judgeKey`-unique; MAY hold superset cache records for other bundles/evaluations. */
  readonly records: readonly JudgeVerdictRecord[];
  /** `digestOfPreimage({ judges, records })` (RFC 8785 JCS SHA-256, `src/ontology-guardian/canonical.ts`). */
  readonly judgeDigest: Sha256Hex;
}
```

Placement is forced by the frozen surfaces, not a preference. Judge records **cannot** live as `Entry` records inside `streams[]`: the annotation ontology admits `actor.kind === "ai"` only for value `assert` and inquiries, while every deciding action (`confirm`/`correct`/`reject`) requires a human actor (`E/src/annotation-trust/types.ts:65–68`), so a judge acceptance would need a new ontology actor/action arm, new `reduceEntries`/`SlotVerdictState` semantics shared with DS, and would pollute D2 B evaluation pairing — a `validator-contract.v2.json` event (§2.5.2), never a v1 fold. They **cannot** live in the bundle either: judging happens after bundle assembly and `bundleDigest` (§2.4) seeds every sealed `receiptRef` prefix, so embedding later judge output would re-digest the bundle under its own verdict history. The separate judge file changes neither: engram verifies its closed shape, pair, sorting, `judgeDigest`, and per-record binding to bundle citations (below), and binds the consulted subset into canonical `verdicts.json` via `judgeEvidenceDigest` + per-citation `judgeKeys`. Records carry no timestamp and no quote text (the bundle already custodies both the quote and the frozen instant), which keeps judge files deterministic and quote-free. Trust model: records are *declared producer evidence* ingested exactly like `--results`/`--golden` extraction outputs — engram proves structure, binding and consistency; that a named model truly ran rests on producer custody, never on a `validate`/`export`/`verify`/`--resume`-side model call.

**Judge cache key, reuse across evaluations, and the judge pass (v0.3.5).** Every record is keyed by everything that could change its verdict and nothing else:

```ts
judgeKey = digestOfPreimage({
  kind: "citation-validator-judge/v1",
  citationId: citation.citationId,
  quote: citation.quote,                 // verbatim bundle quote (non-null for judgeable citations)
  sourceSha256: citation.sourceSha256 ?? citation.sourceId, // resolved frozen snapshot digest (never a live URL)
  value: slot.proposed.value,            // trimmed non-empty proposed value
  fieldPath: slot.fieldPath,             // same quote can support one field and not another
  judge: { model: judge.model, modelVersion: judge.modelVersion, promptDigest: judge.promptDigest },
})
```

`promptId`, `runRef`, `acceptable` and `reasonCode` are never in the preimage; `entityId`/`slotKey` are excluded on purpose (record provenance only), so a verdict survives record renumbering (`office[0]` → `office[1]` at unchanged `fieldPath`) and bundle rebuilds. A citation is therefore **re-judged only on change**: edited quote, changed proposed value (fresh extraction or resumed `k+1` proposal), new snapshot bytes (`sourceSha256` change, which also changes `subjectVersion`/`citationId`), renamed schema field, or a different judge model, model version, or prompt bytes (a prompt edit changes `promptDigest` by construction, so relabelling `promptId` alone can never silently reuse a verdict). Human decisions, half filtering and verdict-ledger history never change a key: human gates are re-applied at projection time from current `streams[]`, so a later human `correct` removes a value from `effective[]` with zero re-judging, and a reverted stream restores it from the same records. **Judge pass (producer contract; no lot in this spec owns it):** the producer reads a verified bundle (its `entities`/`sources` only — never verdict ledgers, so judges stay human-blind), enumerates every judgeable citation (next paragraph) of every slot with `proposed !== null && proposed.value !== null`, computes both judges' keys, reuses records already present in its judge file verbatim, calls each judge **once per missing key**, and writes the merged file (records re-sorted, `judgeDigest` recomputed, RFC 8785 + `\n`, mode `0600`). Merging into a file whose `judges` pair differs in any keyed component (`model`/`modelVersion`/`promptDigest`) is forbidden — a new pair starts a new file — and a record for an existing `judgeKey` is never rewritten (disagreeing re-runs of the same judge on unchanged input cannot silently overwrite frozen evidence; invalidating a verdict is the operator deleting its record from the cache). Judging is inherently non-deterministic at production time; the determinism boundary is the record: **identical (bundle, ledger streams, judge file, half options) bytes always project identical canonical bytes**, with zero model calls, zero network egress and zero wall-clock reads inside `engram validate`/`export`/`verify`/`--resume`. The producer's own model egress sits outside the `validate`/`export`/`verify`/`--resume` offline boundary and inherits bundle-building discipline: sealed snapshots reach a judge only after the §3.2/§4.3 receipt lock has already authorised building that bundle (§5.3 item 6). The excerpt selection (modality mapping + window/overlap, including `plainText` vs `jsonLdBlocks` vs page-text choice) is part of the hashed prompt bytes; the producer MUST NOT change excerpt policy without a new `promptDigest`.

**Quorum rule (normative).** Let `filtered` be the in-scope replayed slot streams after the sealed-half lock and half filter (§5.1, partition resolved as `entity.partition ?? halfMap[entityId]`), let `state` be the replayed `SlotVerdictState` and `entries` the replayed stream entries. Extraction convergence no longer participates: the projector **MUST NOT read** `slot.proposed.agreement` or `slot.proposed.ambiguous` (flipping either must never change the output), so converged Layer-2 slots, contested/`ambiguous` slots and single-run `--results` slots (no `agreement` at all) are judged under one identical rule. A slot is a *candidate* only if all of the following hold: (a) `slot.readOnly !== true` (the synthetic `capture.__terminal_audit` slot is never effective); (b) the slot is not suppressed by whole-group precedence (no non-stale `veto` head on its group's `groupRole === "presence"` slot, mirroring Artifact 2 `removedGroups`); (c) `slot.proposed !== null`, `slot.proposed.value !== null` (explicit absence has no citation to judge and is **never** effective in v0.3.5, however it was proposed — sub-field `selectedKey === null`, overflow accepted `"false"`, and empty-packet `office[0].__presence` included; absence adjudication still ships via human decisions in `streams[]`/`overrides.json`/`converge-golden`); (d) `state.aiRevision === slot.proposed.aiRevision`, `state.subjectVersion === slot`'s current `subjectVersion`, and the sealed entry at `aiRevision` in `entries` is an AI `assert` of `slot.proposed.value` with `contentDigest === slot.proposed.valueRef.contentDigest` (fresh `k+1` proposals included; note the projector deliberately never tests `state.effectiveValue` or `state.aiValidation` for inclusion, because an `ambiguous` proposal projects `effectiveValue: null` / `aiValidation: "uncertain"` / `trust: "withheld"` by design, §2.5 vectors `slot-init-open-ai-ambiguous`); and (e) the slot survives the human/stale gates below. A citation of a candidate is *judgeable* iff `quote !== null && quote.trim() !== ""` and its resolved snapshot digest (`sourceSha256 ?? sourceId`) is a 64-hex string (in `engram validate` bundles `sourceId === sha256` whenever grounded, §2.2, so this is `sourceId !== null` with the digest resolved); `groundingStatus` is ignored (data-side verbatim grounding and tolerant judging answer different questions, so an `unverified` paraphrase quote can still be doubly accepted, while `missing-snapshot`/`quote: null` citations can never be judged and never accepted). For judgeable citation `c`, let `key(J)` be its recomputed `judgeKey` for each judge `J` of the file's designated pair. A supplied record is *consulted* iff its `judgeKey` equals a recomputed `key(J)` — records for other citations, bundles or judge pairs are ignored outright (superset caches stay legal) — and a consulted record MUST additionally satisfy `record.citationId === c.citationId && record.value === slot.proposed.value && record.sourceSha256 === (c.sourceSha256 ?? c.sourceId)` and `record.judge` agrees with `J` on (`model`, `modelVersion`, `promptDigest`), otherwise the judge file is refused (`SchemaFailure`, exit `2`): a key collision claim cannot be resolved by picking a winner. **Citation `c` is accepted iff both judges have a consulted record with `acceptable === true`; any consulted `acceptable === false` rejects it, and a missing record for either judge leaves it unaccepted (fail closed) — disagreement and missingness are never counted, averaged, or repaired exporter-side.** A candidate is effective iff at least one of its judgeable citations is accepted; its `EffectiveEntry` then carries exactly the accepted citations (a doubly accepted citation on an otherwise weak slot suffices; rejected/unjudged citations of the same slot neither veto it nor appear in the entry). Judging a slot with zero judgeable citations (including typical `office[i].__presence` slots whose citations live on sub-fields) can therefore never make it effective.

**Human decisions and stale slots (normative, D2 B trust order).** `effective[]` stays an AI-only set: a human decision never *creates* an entry — both judges must still accept a citation for any entry to exist — and the trusted human head always wins over provisional AI. Evaluated on the replayed `state` and `entries`: `stale === true` → **excluded** unconditionally (`trust: "withheld"`, `effectiveValue: null`; a fresh `k+1` AI proposal at the new `subjectVersion` becomes eligible only once the stale head is superseded by a current-version decision, exactly as stale packets stay `insufficient` in Artifact 4; its unchanged citations then re-use cached records, its changed ones need fresh records). Otherwise, by non-stale human head: a `confirm` head judging exactly the current proposal (`humanHead.action === "confirm" && humanHead.judgedRevision === state.aiRevision`) → **keeps** the slot eligible with the AI `value` unchanged (`anchored` under D2 B — the value's source stays the judged AI proposal, the human fact stays recoverable from `streams[]`; judges remain mandatory, so a doubly-rejected citation still yields no entry despite the confirmation); every other human head — `correct` (including `correct(null)`), `assert` (human-authored, even when its text coincides with the AI value), and `reject`/`veto`, plus any `confirm` of a revision other than the current proposal — **removes** the slot, and the human value is never substituted into `effective[]` or sent to the judges for blessing (adjudicated truth ships via `streams[]`, `overrides.json`, and `converge-golden`). With `humanHead === null`, the slot is eligible unless a human inquiry is still open on the current proposal: any entry in `entries` with `actor.kind === "human"`, `action.kind ∈ {"uncertain", "needs-elicitation"}`, `action.judged === state.aiRevision` at the current `subjectVersion` → **excluded** while that inquiry stands (entries-based on purpose: an `ambiguous` proposal projects the same `aiValidation: "uncertain"` with no human behind it and stays eligible, while a human deferral on that ambiguous proposal still withholds it; once any human decision lands, `humanHead` governs and this rule no longer applies). Whole-group suppression in (b) above uses the same replayed heads, so a member whose citations both judges accept is still withheld while its group's presence slot carries a non-stale human veto. Judge records consulted for slots removed by these gates are simply not consulted at all: they remain in the cache, enter neither `effective[]` nor `judgeEvidenceDigest`, and applying or lifting a human decision never requires re-judging.

**Entry construction and evidence binding (deterministic, redaction-safe).** For each effective slot emit exactly the closed §2.4 `EffectiveEntry`: `entityId`, `slotKey`, optional `partition` (the resolved partition, included iff defined — the same stamp carried by the emitted `streams[]` object), `value = slot.proposed.value`, `valueRef = { revision: slot.proposed.aiRevision, contentDigest }` with `contentDigest` taken from the sealed stream entry (and required to equal `slot.proposed.valueRef.contentDigest`), and `citations` = the accepted citations only, sorted by `citationId` in UTF-16 code-unit order, each carrying its two consulted records' `judgeKey`s sorted in UTF-16 code-unit order (key digests only — never judge model identity, prompt text, quotes, or judge free text, none of which this file carries). Sort `effective[]` by `(entityId, slotKey)` in UTF-16 code-unit order, refuse duplicate pairs, and serialize with the file's RFC 8785 key order + trailing `\n`, so identical `(bundle, ledger, judge file, half options)` reproduce byte-identical output including an empty `effective: []`. Alongside it, emit `judgeEvidenceDigest = digestOfPreimage({ judges, records: consultedRecords })` where `judges` is the judge file's pair verbatim and `consultedRecords` is every record consulted for the file's in-scope candidates (acceptances *and* rejections, so flipping a rejecting record later breaks the digest even though it appears in no entry), as full record objects sorted by `judgeKey`; when no candidate was evaluated this is the digest of `{ judges, records: [] }`, still binding the pair. `verdictsDigest` continues to cover `streams[]` only and `bundleDigest` is untouched: `effective[]` + `judgeEvidenceDigest` are bound to the ledger by this digest plus recompute-compare, and the judge file's own `judgeDigest` separately covers its whole cache superset. Per-half exports each bind only the subset consulted for that half's in-scope streams, so one shared judge cache file serves `eval`, `sealed` and `split` exports without any record moving between custody files. Halves held by different custodians must use per-half judge files; a shared cache is within one custodian only.

**Canonical ingest — recompute-compare (P8, v0.3.5).** Fail-closed with `SchemaFailure`, exit `2`, aggregates-only messages (never entity IDs, values, quotes, or judge rationales) at every layer. *Judge-file layer* (`parseJudgeVerdicts`, Lot `E7c` in `schemas.ts`, whenever a judge file is supplied on any command): the file MUST be a closed `JudgeVerdictsFile` — exactly two sorted judges with distinct trimmed non-empty `model`s, own `modelVersion` (trimmed non-empty or `null`), 64-hex `promptDigest` (trimmed non-empty `promptId` when present); records closed with 64-hex `judgeKey`/`sourceSha256`, trimmed non-empty `entityId`/`slotKey`/`citationId`/`value`/`runRef`, boolean `acceptable`, closed `reasonCode` when present (an accept-side code iff `acceptable === true`, a reject-side code iff `acceptable === false`), and `judge` agrees with one pair member on (`model`, `modelVersion`, `promptDigest`); `records` already sorted by `judgeKey` with no duplicate keys; and `judgeDigest === digestOfPreimage({ judges, records })`. *Ledger shape layer* (`parseVerdictLedger`, Lot `E7d` in `schemas.ts`): `effective` and `judgeEvidenceDigest` are allowed optional keys present **together or not at all** (exactly one present is refused); when present, `effective` MUST be an array of closed `EffectiveEntry` objects (`entityId`/`slotKey` trimmed non-empty strings; `partition` trimmed non-empty when present; `value` trimmed non-empty string, never `null`; `valueRef.revision >= 1` with required 64-hex `valueRef.contentDigest`; `citations` non-empty, sorted by trimmed non-empty `citationId` with no duplicates, each `judgeKeys` an array of exactly two distinct sorted 64-hex digests), the array MUST already be sorted by `(entityId, slotKey)` with no duplicate pairs, `judgeEvidenceDigest` MUST be 64-hex, and the ledger MUST carry `streams` plus a `verdictsDigest` matching those streams and MUST NOT carry `events` (a raw DS ledger smuggling an unverifiable judge claim is refused). When both keys are absent, shape behaviour is exactly as before. *Semantic layer* (bundle-aware replay, Lot `E7d` in `replay.ts`, reached by `export`, `verify`, and `--resume`): whenever an ingested ledger carries `effective`, a judge file MUST have been supplied (`--judge-verdicts`, §5.1) — missing judge evidence refuses the file, never downgrades it to unverified acceptance — and after the existing committed-prefix/newly-appended validation the verifier recomputes the expected `effective[]` **and** `judgeEvidenceDigest` with the pure projector (Lot `E7c`) over exactly the slot streams present in the ingested file, matched by `(entityId, slotKey)` to `B_ledger` (the resolved originating bundle of §5.1, reached through the repeatable `--resume-bundle` chain on multi-hop histories) using bundle `proposed`/`citations`/`fieldPath`, replayed states and entries, and the supplied judge file, then compares RFC 8785 canonical bytes and the digest; any difference (added, removed, reordered, or altered entry or citation, a flipped/removed/inserted consulted judge record, a swapped judge pair, or any pre-v0.3.5 decided-only or extraction-vote array) refuses the file. Ignore-and-proceed and silent stripping are forbidden. A caller requiring canonical completeness MUST demand `CanonicalVerdictsFile` (presence of `effective` + `judgeEvidenceDigest`); ingest success alone does not prove it, because a ledger with both keys wholly removed still ingests as a pre-canonical file by design (DS-emitted ledgers and pre-`E7c` exports carry neither, and wholesale deletion is indistinguishable from them — custody of canonical files detects it by demanding the type). Consequences: Engram canonical output re-ingests and re-exports byte-identically (same bundle + judge file + half options); `verify` validates canonical files directly; `--resume` verifies supplied `effective`/`judgeEvidenceDigest` against `B_ledger` and the supplied judge file, then discards both (the new bundle recomputes state from streams and never copies them forward; judge records for unchanged citations stay reusable because their keys survive, while changed values simply project as unjudged until the next judge pass); DS-emitted ledgers are unaffected. Replay never re-runs a judge: verification is always recomputation over frozen records, so a cached verdict reproduces identically forever until its key-bearing inputs change.

**Contract-vector impact.** None for `validator-contract.v1.json` — this placement was chosen precisely because every alternative fails that test. Sealed judge `Entry` records in `streams[]` would require a new ontology actor/action arm and shared `SlotVerdictState` semantics (vector category `slotStates[]`); counting extraction runs needed no new surface but is the mapping the owner replaced; any DS-visible judge state would need shared vectors. As specified instead, the amendment changes only the Engram canonical export projection, one Engram-only sidecar input file, and their ingest: `SlotVerdictState` (including `effectiveValue`/`trust` — a different concept from `effective[]`, untouched), `sealEntry`, `bundleDigest` and its preimage, `verdictsDigest`, every Step-B guard, and the DS-emitted `events[]` wire are unchanged; `EffectiveEntry`, `judgeEvidenceDigest` and every judge type appear in no `slotStates[]`/`intents[]`/`iteration[]` vector, whole-ledger payloads are not vectorised in v1, and DS never emits or parses judge data. The frozen `"spec": "citation-validator v0.3.4"` string inside the immutable v1 fixture stays as-is. Therefore no v1 vector byte changes and the `E5d1`/`E5d2` immutability gate is unaffected; there is **no blocker**. Only a future amendment moving judging into `SlotVerdictState`, into `streams[]`, or requiring DS to emit/echo `effective` or judge state (for instance to display judge outcomes in the validator UI) would be a `validator-contract.v2.json` event under §2.5.2, never a v1 byte edit.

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
  [--resume <verdicts.json> [--resume-bundle <orig-bundle.json> ...]] \
  [--judge-verdicts <judge-verdicts.json>] \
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
  [--judge-verdicts <judge-verdicts.json>] \
  [--half-map <half-map.json> --half eval|sealed|split] \
  [--allow-sealed --sealed-score-receipt <metrics.json|sealed-runs-log.json>] \
  [--sealed-slate <sealed-slate.json>] \
  [--mission <mission.json>] \
  [--out <output-file> | --out-dir <output-dir>]

# 3. Verify integrity, ontology conformance, digests, and coverage (aggregates only)
engram validate verify \
  --verdicts <verdicts.json> \
  --bundle <bundle.json> \
  [--judge-verdicts <judge-verdicts.json>] \
  [--allow-sealed --sealed-score-receipt <metrics.json|sealed-runs-log.json>] \
  [--sealed-slate <sealed-slate.json>] \
  [--half-map <half-map.json>] \
  [--resume-bundle <orig-bundle.json> ...] \
  [--bundle-digest <64-hex>]
```

*(At least one of `--out <validator.html>` or `--out-bundle <bundle.json>` is required on `engram validate`. Retain `--out-bundle` for later `--resume`, `export`, and `verify`.)*

`export` and `verify` require the originating `--bundle <bundle.json>` (`B_ledger`) under the §3.2 sealed-access rules. Validate `B_ledger`'s `sources`, `entities`, and committed base `streams` (possibly empty) via `parseBundleManifest`, requiring recomputed §2.4 `bundleDigest` to match both manifest and ledger, plus `--bundle-digest` if supplied. Use every in-scope packet and slot, including those with no events, for packet completeness, summary counts, and `verify` coverage. The judge file (`--judge-verdicts <judge-verdicts.json>`, opened read-only, parsed via `parseJudgeVerdicts` whenever supplied on any command) is the only judge input `validate`/`export`/`verify`/`--resume` ever read — none of those commands calls a model, resolves a provider, or opens a network connection to produce or check a verdict. `--format verdicts` with a judge file computes `effective[]` + `judgeEvidenceDigest` from that same in-scope set as the both-judges-accept subset of §4.3 Artifact 1 (possibly `effective: []` — untouched or unjudged slots feed coverage, never `effective[]` by themselves) and emits a `CanonicalVerdictsFile`; without one it emits the pre-canonical sealed-streams file with both keys omitted (Lot `E7a` behaviour). Supplied on `--format overrides|converge-golden|jsonld|summary`, `--judge-verdicts` is a usage error (`SchemaFailure`, exit `2`), never silently ignored. Whenever an ingested canonical ledger carries `effective`, `--judge-verdicts` is REQUIRED and the bundle-aware replay MUST recompute `effective[]` + `judgeEvidenceDigest` and refuse the file on any mismatch or on the flag's absence (`SchemaFailure`, exit `2`, §4.3 Artifact 1 “Canonical ingest”); `parseVerdictLedger` alone performs only the closed-shape checks, and when the ledger carries neither key a supplied judge file is shape-validated and otherwise unused on `verify`/`--resume`. **`E5b1`'s replay validator (`src/citation-validator/replay.ts`) strictly separates committed base-prefix verification from validation of newly appended decisions (`R3-03`):**
1. **Committed base-prefix verification (`0 .. B_len - 1`, where `baseEntries = baseStream?.entries ?? []`, `B_len = baseEntries.length`):** Validate `parseEntry(e, { live: false })` on every `e ∈ baseEntries`, `reduceEntries(baseEntries, ...)`, and `computeSlotVerdictState(baseEntries, ledgerSlot, ledgerCtx) === ledgerSlot.currentState` (bound inside `B_ledger.bundleDigest`). On a `streams[]` ledger, require `entries.length >= B_len` and RFC 8785 byte-content `canonicalBytes` equality for every `i ∈ [0 .. B_len - 1]` — **never** re-evaluating committed historical entries `0 .. B_len - 1` against `B_ledger`'s final slot policy, `mode`, `fieldSchemaPin`, or `subjectVersion` (if optional `--resume-bundle`s are also supplied on `verify`, additionally re-verify historical human entries in `0 .. B_len - 1` against their verified originating bundles).
2. **Newly appended validation (`>= B_len` or `events[]`):** Replay raw `events[]` once on `baseEntries` using 1-based `seq = idx + 1` (`1 .. events.length`, §4.2) through `E5b1`'s Step-B2 validator against `B_ledger`'s verified originating context, requiring `event.intent.judgedRevision === targetRef.revision && event.valueRef.revision === targetRef.revision` (`R3-02`) and classifying targets **exclusively against the original `B_len`** (`targetRef.revision <= B_len` committed vs. `targetRef.revision > B_len` originally unsealed, refusing any supplied `contentDigest` on `targetRef.revision > B_len` per `R3-01`). On a `streams[]` ledger, validate newly appended entries `entries.slice(B_len)` step-by-step against `B_ledger`'s verified originating context (`e.actor.receiptRef` `<16-hex>` prefix `=== B_ledger.bundleDigest.slice(0, 16)`), enforcing **only the §4.2 reconstructable sealed-entry invariants** (`R3-03`). If both `events` and `streams` are supplied, echoed streams must match the base or the replay result in scope. Missing inputs, missing required base revisions or originating context, disallowed slot actions, invalid references, or conflicting histories exit `2`.

- **Exit codes:**
  - `0`: success; stdout emits **aggregates and digests only** (e.g., `half_scope=eval entities=120 html_packets=116 terminal_audit=4 snapshots=264 grounded_citations=412 unverified=9 resumed=47 bundle_sha256=...`).
  - `2`: usage error, unknown profile, missing `--out`/`--out-bundle`, schema failure, malformed (non-64-lowercase-hex) or mismatched snapshot SHA-256, `--half-map` without `--half`, sealed-half access/export without valid `--allow-sealed` + `--sealed-score-receipt` (including `--half split` or unsplit exports carrying sealed streams), `--max-snapshot-bytes` in `--mode blind-author`, missing model label in `--results`, malformed or digest-mismatched `--judge-verdicts` file (including a non-designated judge pair, duplicate `judgeKey`, or a consulted record inconsistent with its bundle citation), `--judge-verdicts` supplied on a non-`verdicts` export format, a canonical ledger carrying `effective` ingested without `--judge-verdicts` or failing recompute-compare, or `--resume` / originating-context / digest / entry validation failure (`E/src/scrap/extract.ts:30–32`, `E/src/bench-dossier/ingest-golden.ts:25–33`).
  - `1`: unexpected I/O error.
- **Resume semantics & verified originating-context recovery (`--resume <verdicts.json> [--resume-bundle <orig-bundle.json> ...]`, `R2-05`, `R2-06`, `R3-01`, `R3-03`):**
  - Inputs `--resume`, `--resume-bundle` and `--judge-verdicts` are opened read-only and never mutated in place. Supplied without a canonical resumed ledger, `--judge-verdicts` is shape-validated and otherwise unused. When the resumed ledger is canonical (`effective` + `judgeEvidenceDigest` present), `--judge-verdicts` is required: resume first recompute-verifies both keys against `B_ledger` and the judge file (§4.3 Artifact 1), then discards them — the new bundle carries neither key, judge records are never copied into bundles, and cached records whose `judgeKey`s survive the resume (unchanged citation/value/snapshot/field) project again on the next judged export while changed proposals project as unjudged (not effective) until a later judge pass supplies records.
  - **Originating-context recovery & fail-closed rule (`R3-03`):** Every supplied `--resume-bundle <orig-bundle.json>` (repeatable across multi-hop resumes) — plus the newly constructed bundle itself when and only when `verdicts.bundleDigest === computedBundleDigest` — is validated via `parseBundleManifest` (`bundleDigestOf(b) === b.bundleDigest`, plus `parseEntry`/`reduceEntries`/`computeSlotVerdictState === slot.currentState` on `b.streams[]`) and indexed by full `b.bundleDigest` and unique 16-hex prefix `b.bundleDigest.slice(0, 16)` (failing closed with exit `2` on invalid bundle or prefix collision). First resolve `B_ledger` with `B_ledger.bundleDigest === verdicts.bundleDigest` (**failing closed with exit `2` if `verdicts.bundleDigest !== computedBundleDigest` and no matching `--resume-bundle` is supplied**):
    - *Raw DS offline `events[]`:* sealed onto `B_ledger`'s committed base `baseEntries` (`B_len = baseEntries.length`) via `E5b1` + `sealEntry` (`seq = idx + 1`) against `B_ledger`'s verified originating context, classifying targets exclusively relative to original `B_len` (`R3-01`, `R3-02`).
    - *Sealed `streams[]`:* after verifying `B_ledger`'s committed base prefix `0 .. B_len - 1` (`canonicalBytes` byte-content match against `B_ledger`), **every** historical human entry `e` across `1 .. k` is validated against **its own verified originating context** `(B_orig, origEntity, origSlot)` — NEVER against the final target bundle's slot context — by extracting `<prefix16>` from `e.actor.receiptRef` (`/^local-ui:([0-9a-f]{16}):[0-9a-f]{12}:[1-9][0-9]*$/` matching `e.authorityReceiptRef`, additionally requiring `<prefix16> === B_ledger.bundleDigest.slice(0, 16)` for `idx >= B_len`) and resolving unique `(B_orig, origEntity, origSlot)` to recover: (i) **originating slot policy** (`origSlot.readOnly === true`, `origSlot.groupRole`, `origSlot.fieldPath`), (ii) **originating `mode`** (`B_orig.mode`), (iii) **originating `fieldSchemaPin`** (`B_orig.ontology.fieldSchemaPin`, cross-checked against `e.pinsDigest` and `e.action.value.schema`), and (iv) **originating `subjectVersion`** (`origEntity.subjectVersion === e.subjectVersion`). Against `entries.slice(0, idx)` and that verified originating context, `E5b1` enforces **only the 5 §4.2 reconstructable sealed-entry invariants** (so a legitimate historical `correct` on an originally editable slot remains valid when the target slot later becomes `readOnly: true`, while a forbidden historical `correct` on an originally `readOnly: true` slot remains refused even when the target slot becomes editable). **Whenever `B_orig`, `origEntity`, or `origSlot` cannot be uniquely established, fail closed (`exit 2`).**
  - **Attaching validated history to the new bundle (`E5b2`, `R2-06`):** Validated streams `1..k` attach to the target bundle by `(entityId, slotKey)` (and pass `reduceEntries(..., { stream, subjectVersion, vocabulary: null, fieldSchema: fieldSchemaPin, field: slot.fieldPath })` for the target slot): matching `subjectVersion` stays active (`trusted`/`withheld`), while changed `subjectVersion` preserves the historical entries `1..k` (`currentState.stale = true` when a prior human decision exists; `stale = false` with `allowedActions: ["assert"]` and `slot.proposed = null` on an old AI-only stream when no fresh AI proposal exists for the new `subjectVersion`, `R2-06`). `E5b2` receives the AI entry builder as a parameter (`E6a1` supplies the `startup-address` implementation). Whenever the new build carries a fresh proposal (`slot.proposed !== null`) on a changed-`subjectVersion` stream, the builder takes `expectedRevision = k` and recomputes the §4.2 AI digests for revision `k+1`, **`E5b2` appends that `k+1` AI entry, updates `slot.proposed` to `{ ...slot.proposed, aiRevision: k + 1, valueRef: { revision: k + 1, contentDigest: appendedAiEntry.contentDigest } }` (`R2-06`), recomputes `slot.currentState = computeSlotVerdictState(mergedEntries, slot, ctx)` under the target bundle's current slot policy, and recomputes `bundleDigest`**. Refuse (`exit 2`) a resume that would append AI to a blind-authored stream.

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
   - Every test and fixture across `@sentropic/engram` and `tkm/bench` uses strictly synthetic subject data (`pkt-synth-001`..`004`, `100 Rue Synthétique, Ville-Exemple, QC H0H 0H0`). Actual repository commit metadata (`generatedFrom` in `validator-contract.v1.json`), canonical frozen ontology pins (`TEMPLATE_REF`, `PROFILE_PIN`, `UNVERIFIED_RULE_SHEET_PIN`), and deterministically computed cryptographic digests (`pinsDigest`, `resultDigest`, `commandDigest`, `contentDigest`, `citationId`, `judgeKey`, `judgeDigest`, `judgeEvidenceDigest`, and `.sha256` fixture sidecars) carry their genuine values (§2.5 item 1). Pure TypeScript / Node.js ESM throughout — zero Python.
6. **Judge-file custody & model-egress boundary (v0.3.5):**
   - The judge file (`judge-verdicts.json`) is a custody file written `0600` next to bundles/verdicts (item 4): it contains entity IDs, slot keys, proposed values, model identifiers, prompt digests and boolean verdicts, but **zero quotes, zero source text and zero free-text rationales**; judge prompts and credentials are never stored in it or in any engram artifact.
   - `engram validate`/`export`/`verify`/`--resume` stay local-only and offline (item 1): they read judge files and recompute digests, and MUST NOT call a model, contact a model provider, or otherwise egress. The judge producer will be an engram judge command specified by the engram eval method (forthcoming); `engram validate`/`export`/`verify`/`--resume` themselves stay offline and deterministic. The judge pass that produces records is the only model-speaking step in the pipeline: it reads an already-authorised bundle (so sealed packets/snapshots reach any model only after the item 2 receipt lock authorised building that bundle), sees value + quote + source context per citation, and its provider choices, credential custody and logs (aggregates-only, item 3) are operator responsibilities outside the `validate`/`export`/`verify`/`--resume` offline boundary.

---

## 6. Test-First Implementation Lots (Engram & TKM Bench Only — Zero DS Lots)

> **Design System Implementation Scope:** Every visual component (`CitationSourceView`, `CitationEntityCard`, `CitationVerdictBar`, `CitationValidator`) and the standalone offline HTML host shell are owned, planned, and implemented independently inside `sent-tech-design-system` against the self-contained **§2 Data Contract**. Zero DS lots appear below.

### 6.1 Workstation Execution Gate & Line-Count Rule (Binding on Every Lot)

Every heavy command (`tsc`, `npm run lint`, `npm run build`, `build:server`, full or multi-file `vitest` runs, mutant batches) MUST run sequentially under the shared workstation lock — never two in parallel.

```bash
nice -n 19 flock /run/user/1000/engram-heavy.lock <command>
```

Keep copies and probes under `/home/antoinefa/.cache-tmp/engram-lanes/<run-name>/` (never `/tmp`), export `TMPDIR` to that directory for gates, and remove the copy on completion. For a gate containing `&&`, pass the whole chain to `sh -ec` under the lock. In a fresh lane build the imported validation module once under the same lock with `npm --prefix engram-memory run build` before checking RED.

Each lot starts with a **RED test** verified failing before production code is written. Count added or modified non-blank, non-comment lines of hand-authored production code, configuration and tests together. Exclude generated lockfiles, generated shell assets, full-file deletions, static JSON fixture data and static `.sha256` fixture digest sidecar files. Fixture and `.sha256` sidecar paths must still appear in Allowed Files. Accept E1 and E4a under the v0.3.1 count (production code and tests only). E4a also runs the `tsc -p` gate, using the §6.3 probe config if it precedes E3a.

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
  E4b --> E4c1["E4c1: Q8 string guard, zero-I/O & E4b pins + converted provenance"]
  E4c1 --> E4c2a["E4c2a: Deterministic AST prefix boundaries & conservative search"]
  E4c2a --> E4c2b["E4c2b: Source-wide capFrozenSources & verified raw-source custody"]
  E2 --> E5a["E5a: Iterator, ordering and slot projector"]
  E3b --> E5a
  E5a --> E5a2["E5a2: Stale-slot actions, field stale-veto, active-slot completion & valueRef digest check"]
  E5a2 --> E5b1["E5b1: Sealed lock & originating-context ledger replay validator"]
  E5b1 --> E5b2["E5b2: Cross-bundle --resume orchestrator & k+1 proposal update"]
  E5d1["E5d1: Union Git-anchor immutability & successor-pair verifier"] --> E5d2["E5d2: Protected base-branch CI workflow & base-blob runner"]
  E5d2 --> E5c1["E5c1: Test-only 3-phase conformance harness & mutation self-checks"]
  E5a2 --> E5c1
  E5c1 --> E5c2["E5c2: Shared validator-contract.v1.json + .sha256 vectors"]
  E4c1 --> E6a1["E6a1: startup-address capture, audit, mission & AI entry"]
  E5b2 --> E6a1
  E6a1 --> E6a2["E6a2: startup-address results, __presence & blind-author"]
  E6a2 --> E6b["E6b: startup-address Layer-2 golden & half-map"]
  E2 --> E7a["E7a: Per-half verdicts, JSON-LD & summary (+ m1 lock)"]
  E5b2 --> E7a
  E7a --> E7b["E7b: Overrides (__presence veto) & converge-golden (B3/m4)"]
  E7a --> E7c["E7c: Judge-record ingest & LLM-judge quorum effective[] (v0.3.5)"]
  JUDGE_PASS["AI judge pass (forthcoming engram judge command\nper §5.3 item 6; no lot in this spec)"] -. "judge-verdicts.json" .-> E7c
  E7c --> E7d["E7d: Canonical-ledger recompute-compare ingest (P8)"]
  E7b -. "overrides.json" .-> T1a["T1a: tkm/bench pure adjudicateGolden + score.mjs tests"]
  T1a --> T1b["T1b: tkm/bench adjudicate.mjs CLI, lock & manifest"]
  E4c2b --> E8a["E8a: Source-wide cap integration, explicit shell assembler & JSON bundle"]
  E6b --> E8a
  E8a --> E8b["E8b: Snapshot the published DS host shell"]
  DS_SHELL["Published DS offline host shell"] -.-> E8b
  E7b --> E9["E9: CLI wiring (validate / export / verify)"]
  E7d --> E9
  E8a --> E9
  E9 --> E10["E10: E2E privacy, egress, sealed-lock, v1 immutability & tarball gate"]
  E5c2 --> E10
  E5d2 --> E10
  E7d --> E10
  DS_REL["Published @sentropic/design-system-svelte\nwith CitationSourceView"] -. "after DS ships;\nbefore cited-source-viewer retired" .-> E11["E11: Studio switches off\n@sentropic/cited-source-viewer ^0.2.0\nto DS CitationSourceView"]
```

### 6.3 Engram Lots (`@sentropic/engram` — Data Side, CLI & Studio Cutover)

E3a’s `tsconfig.citation-validator-types.json` extends `./tsconfig.json` with `noEmit: true`, `rootDir: "."`, `allowJs: true` and `"types": ["node"]`. Include `src/citation-validator/**/*` and `tests/citation-validator*.test.ts`, and override `exclude` with `["node_modules", "dist"]` so tests are type-checked. If E4a runs before E3a, use that same config as an untracked probe in the disposable lane copy for its `tsc -p` gate.

Every production file write introduced by this Engram feature uses E8a’s `writeArtifact` helper, including E8b’s generated module and E9’s per-half outputs. E7a/E7b/E7c return export data to the caller; E7d adds no writer, and no lot in this spec writes judge files (the judge pass owns that file; `validate`/`export`/`verify`/`--resume` only read it). Register the helper’s single filesystem write site in the writer inventory.

| Lot | Depends | RED Tests (written first) | Allowed Files | Deliverable & Budget (Changed Lines) | Gate (under `flock`) |
|---|---|---|---|---|---|
| **E1** | — | Type + parser tests: `{ kind: "field", schema, field, value: "100 Rue Synthétique" }` and `value: null` parse; empty `""`, whitespace-only `rationale`/`classReasonCode`, bad `schema` pin, or extra keys fail; `FIELD_EXTENSION_TERMS` declares `oa:describing` under `PREFIXES.oa`; `export.ts:54` explicitly narrows `v.kind === "note"` so `npm run test:annotation-trust-types` compiles cleanly (`m2`); `lot1`–`lot7` and `PROFILE_VERSION === "0.2.3"` stay untouched & green. | `src/annotation-trust/types.ts`, `src/annotation-trust/parse.ts`, `src/annotation-trust/export.ts`, `src/annotation-trust/field-extension.ts`, `tsconfig.annotation-trust-types.json`, `tests/annotation-trust-field.test.ts` | Additive v0.2.3 `field` Value arm, closed parser, `export.ts` narrowing (`m2`) & extension term · **≤ 135 changed lines** | `npm run test:annotation-trust-types && vitest run tests/annotation-trust*.test.ts` |
| **E2** | E1 | Reducer + JSON-LD tests: `fieldSchema` pin or `field` name mismatch withholds (`trust: "withheld"`); `confirm` → `anchored`, `correct` → `known-error`, ontology `blind` pair from a human `not-shown` assert at rev 1 followed by an AI assert at rev 2; Table B supersede and inquiry transitions (`uncertain` and `needs-elicitation(question)` require an open `aiRev`, deciding post-`uncertain`/post-`awaiting-elicitation` uses `replacesHuman: null`; `confirm → correct/reject(judged: aiRev)`; `veto → assert`; `correct → correct(judged: d)`); `exportStreamJsonLd` emits `oa:describing` + `oa:TextualBody` for non-null and `{ absent: true, schema, field }` (no `oa:TextualBody`) for `null`; `worked-correction.jsonld` unchanged. | `src/annotation-trust/reduce.ts`, `src/annotation-trust/export.ts`, `tsconfig.annotation-trust-types.json`, `tests/annotation-trust-field-reduce.test.ts` | `field` equality, `eligible()` pin check, pairing & W3C-valid JSON-LD 1.1 · **≤ 140 changed lines** | `npm run test:annotation-trust-types && vitest run tests/annotation-trust*.test.ts` |
| **E3a** | E1 | Reuse compatible ontology types. Round-trip `CitationValidatorBundleManifest`, `CitationValidatorBulkPayload` and their entities with deterministic RFC 8785 digests. The CLI bundle validator enforces `sourceId === sha256` (64-hex) on captures and rejects unknown keys, bad digests and non-closed `rejectReasons`. | `src/citation-validator/types.ts`, `src/citation-validator/schemas.ts`, `tsconfig.citation-validator-types.json`, `tests/citation-validator-schemas.test.ts` | §2 data types, `OverridesFile` type, bundle and entity validators · **≤ 150 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-schemas.test.ts` |
| **E3b** | E3a, E2 | Validate `AnnotationVerdictEvent` (`fieldKey`, judged `valueRef`, `null` only on `assert`), `VerdictLedgerWire` (`events[]` or `streams[]`) and `OverridesFile`. `sealEntry` obeys §4.2’s digest, UUID, evidence and blank-text rules and passes `parseEntry`. Reject blank questions and both inquiry actions when a human head exists even if the AI revision is open. | `src/citation-validator/schemas.ts`, `src/citation-validator/seal-entry.ts`, `tests/citation-validator-verdicts.test.ts` | Closed verdict, ledger and overrides validators and deterministic human entry sealer · **≤ 145 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-verdicts.test.ts` |
| **E4a** | — | Split across 3 cumulative steps (`DESIGN-NOTE-e4a-parse5.md` r3): **Step A** — `consumerLockCarriesTheParserClosure` (exact `parse5@7.3.0` + `entities@6.0.1` non-dev closure across root & consumer locks), `sanitizeHtml`/`projectHtmlSnapshot` halves of `captureAndGroundingShareEachScriptSnapshot`, `rawTextAmpersandKeepsTheFollowingParagraph` (explicit-body `xmp`/`noembed`/`noframes` + head-placed `noframes`), `integrationPointBlocksKeepTheirSourceIndices`, `abruptCommentsPreserveBothParagraphsAndMetadata`, `printedScriptsDoNotCreateMetadata` (`plaintext`, `noscript` + nested `noscript`, `template`, `frameset`), `completeJsonLdAtEofRetainsVerbatimBody`, `formWrappedPageKeepsItsProse`, `captureKeepsTitleNoscriptAndControlLabels`, `unwrappedBlocksKeepWordBoundaries`, `utf8BomStripsOnceAndPreservesInteriorUfeff`, `r3` mutant killers (`<address>`, leading empty JSON-LD block), `ALLOWED_HTML_ATTRS` value grammar + dropped page `data-inert-link`, and `html-projection.v1.json` reproduction + locator checks; **Step B** — `packetPrompt` halves across all rows in `tests/scrap-extract.test.ts` + cross-caller parity in `tests/citation-validator-sanitize.test.ts` + restated decoded-prompt hash test (`tests/scrap-import.test.ts:650–661`, `prompt_sha256 === "3ca80b3e5e9253a483484c495ee8451b8256237e58c31e768a93693e9f1d7b9c"`); **Step C** — `parsedProseIsNeverDecodedTwiceInQuoteMatch` (`quoteMatchesPredecoded` wired into `fieldsOf`, preserving raw `quoteMatches`). | `package.json`, `package-lock.json`, `scripts/fixtures/substrate-consumer/package-lock.json`, `scripts/fixtures/substrate-consumer/README.md`, `src/scrap/html-snapshot.ts`, `src/scrap/extract.ts`, `src/scrap/quote-match.ts`, `src/citation-validator/sanitize.ts`, `tests/citation-validator-sanitize.test.ts`, `tests/scrap-extract.test.ts`, `tests/scrap-import.test.ts`, `tests/fixtures/citation-validator/html-projection.v1.json` | Shared `parse5@7.3.0` HTML projector (`engram.html.plainText` v1 & `engram.html.sanitized` v1), capture switch, single-pass claim matcher & v1 vectors · **3 cumulative steps: ≤ 140 counted lines/step, ≤ 360 total** *(excluding lockfiles and `html-projection.v1.json`)* | `npm run build:server && npm run lint && npx --no-install tsc -p tsconfig.citation-validator-types.json && npx --no-install vitest run --configLoader runner --maxWorkers=1 --no-file-parallelism tests/citation-validator-sanitize.test.ts tests/scrap-*.test.ts tests/memory-substrate-tarball.test.ts tests/multi-links-acceptance.test.ts && node scripts/check-no-python.mjs` |
| **E4b** | E4a, E3a | Data-side grounding tests (zero DOM offsets): SHA-256 mismatch throws exit-2 error; direct capture provenance uses `snapshots/<sha256>.html`; exact → `exact` + `textSpan`/`prefix`/`suffix`; `&amp;`/`&nbsp;`/newline → `normalized`; JSON-LD-only → `jsonld` + `jsonLd`; `…`/`[…]` → `elided`; absent → `unverified`; missing file → `missing-snapshot`; `sourceId: null` (`sourceSha256: null`) sets `ontologyCitation: null`. | `src/citation-validator/resolve.ts`, `tests/citation-validator-resolve.test.ts` | SHA-256 verifier + direct capture provenance + text/JSON-LD grounding & EN-L2 dedup · **≤ 145 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-resolve.test.ts` |
| **E4c1** *(split from `E4c` per `R2-08`/`F10`)* | E4b | `Q8`/`R2-09` production fix + converted provenance + `E4b` regression pins (`F6`, `F10`, `R2-11.2`): (1) `readFrozenSnapshot` and `createCitationResolver(captureDir, { readSnapshot? })` check `typeof sha256 === "string" && /^[0-9a-f]{64}$/.test(sha256)` before any cache lookup, path construction, or reader call, throwing exit-2 `SnapshotIntegrityError` — tests inject an instrumented reader and assert **zero calls** across non-string (`["a".repeat(64)]`, `{ toString }`, `Symbol()`), uppercase, wrong-length, and traversal refs (`R2-09`); (2) `ConvertedOrigin` maps to bundle-relative `FrozenSourceRef.provenance` (omitting non-bundle-relative host paths); (3) pin `M07` (`expect(r.locators).toStrictEqual({})` on `unverified`, `missing-snapshot`, and `""`/`"   "` quotes), `M17` (`plainText = "x alpha y"`, `quote = " alpha "` → `exact` & `textSpan: [1, 8]` + end-of-text `suffix` omission), `Q3` (`jsonld` & `elided` omit `ontologyCitation.quoteSpan`, `citationId` & first-record `dedupeCitations`), Pass 3 JSON-LD entity non-decoding, and `Q5`/`R2-11.2` (`...` marker, Pass-4-scoped marker-only rejection when absent from `plainText` while preserving Pass-1 `exact` match when `"..."` is literally present in `plainText`, reversed segment order, accent/case-only rejection). | `src/citation-validator/resolve.ts`, `tests/citation-validator-resolve.test.ts` | `R2-09` string-type zero-I/O guard, converted-source provenance & `E4b` `F6`/`M07`/`M17`/`R2-11.2` pins (§3.1; gates `E6a1` & `E4c2a`) · **≤ 120 changed lines** *(~32 prod + ~66 test = ~98 counted lines)* | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-resolve.test.ts` |
| **E4c2a** *(split from `E4c2` per `R3-05`/`R3-07`)* | E4c1 | Deterministic `parse5` AST prefix pruner & conservative search (`§3.1` item 4.2, 4.3, 4.5 — `F8`, `R2-08`, `R3-05`): keeps `projectHtmlSnapshot(rawBytes)` 100% byte-identical on all `E4a` vectors; implements `projectionUtf8Bytes(p)` (`utf8Bytes(sanitizedHtml) + utf8Bytes(plainText) + sum(utf8Bytes(jsonLdBlocks))`), deterministic `<body>` leaf-unit prefix boundaries (`prefixAt(k)` with `k === 0` setting `body.childNodes = []`, atomic outer `<noscript>` leaf units never split mid-tag/entity, preceding zero-text siblings before unit `k`'s ancestor chain retained, and all zero-text/structural nodes after unit `k` omitted), and conservative deterministic bisection `searchHtmlSnapshotPrefix(rawBytes, maxSnapshotBytes)` bracketing `f(0) <= maxSnapshotBytes < f(U)` without assuming global monotonicity (returning `null` when `jsonLdBytes >= maxSnapshotBytes` or `f(0) > maxSnapshotBytes`, preserving `<head>` and verbatim `jsonLdBlocks[]`). Mandatory RED tests cover: (i) `E4a` vector byte-identity, (ii) zero-text node determinism (`k === 0` empty `<body>`, preceding `<br>`/`<hr>` kept vs. trailing `<br>`/`<div></div>`/`<hr>` dropped after unit `k`), (iii) atomic `<noscript>` entity/tag non-splitting (`<noscript>1 &amp; 2</noscript>`), (iv) non-displayed `<title>`/`<noscript>`/control prose, (v) astral surrogate pairs / multibyte UTF-8 at the byte boundary, and (vi) oversized `jsonLdBlocks[]` / `f(0) > maxSnapshotBytes` returning `null`. | `src/scrap/html-snapshot.ts`, `tests/citation-validator-sanitize.test.ts` | Deterministic `parse5` AST prefix boundaries (incl. zero-text nodes) & conservative bisection helper (§3.1 item 4) · **≤ 115 changed lines** *(~46 prod + ~50 test = ~96 counted lines)* | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-sanitize.test.ts tests/scrap-*.test.ts` |
| **E4c2b** *(split from `E4c2` per `R3-05`/`R3-07`)* | E4c2a | Source-wide best-effort `capFrozenSources`, private SHA-256-verified raw-snapshot custody & four-condition evidence proof (`§3.1` item 4.1, 4.4, 4.6 — `F8`, `R2-08`, `R3-05`): refuses `--max-snapshot-bytes` in `blind-author` or `< 131072` (exit `2`); implements `capFrozenSources(sources, entities, maxSnapshotBytes, readVerifiedRawSnapshot)` accepting a **private, SHA-256-verified raw-snapshot accessor** (checking `typeof sha256 === "string" && /^[0-9a-f]{64}$/.test(sha256)` and `sha256Hex(rawBytes) === sha256` on untouched bytes, throwing `SnapshotIntegrityError` exit `2` on mismatch, **never** reconstructing AST from `sanitizedHtml`, and **never** exposing `rawBytes` in bundle payloads); computes source-wide `minPlainTextEnd` across all referencing entities (including `locators.textSpan[1] + suffix` and **every** verified `elided` segment `spans[0..m-1]`); verifies all **four evidence-preservation conditions** (`projectionUtf8Bytes(cand) <= maxSnapshotBytes`, `cand.plainText.length >= minPlainTextEnd`, `full.plainText.startsWith(cand.plainText)`, and identical `groundQuote(cand, c.quote!)` `groundingStatus` + `locators` across all grounded citations referencing `sourceId`); and deterministically skips truncation (`truncated: false`, full projection retained; best-effort cap) whenever any condition fails. Mandatory RED tests cover: (i) shared snapshot cited by two entities (early + late spans), (ii) late & reversed-order `elided` segments, (iii) verified raw-accessor custody (corrupt raw bytes exit `2`; zero `rawBytes` keys in returned payloads), and (iv) explicit permitted skip (`truncated: false`) when evidence preservation cannot be demonstrated within `<bytes>`. | `src/citation-validator/resolve.ts`, `tests/citation-validator-resolve.test.ts` | Source-wide best-effort `capFrozenSources`, verified raw-snapshot custody & 4-condition evidence proof (§3.1 item 4; invoked by `E8a`) · **≤ 120 changed lines** *(~44 prod + ~54 test = ~98 counted lines)* | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-sanitize.test.ts tests/citation-validator-resolve.test.ts tests/scrap-*.test.ts` |
| **E5a** | E2, E3b | `input` and `priority` ordering are deterministic. `computeSlotVerdictState` projects `allowedActions` from the reduced stream and slot metadata (`readOnly`, `groupRole`). Table B omits `uncertain` and `needs-elicitation` after a human decision even if the AI revision is still open. | `src/citation-validator/iterator.ts`, `tests/citation-validator-iterator.test.ts`, `tests/fixtures/citation-validator/*.json` | Generic `ValidationIterator`, ordering and `SlotVerdictState` projector · **≤ 145 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-iterator.test.ts` |
| **E5a2** | E5a | Pre-`E5c` contract alignment & frozen-ontology non-regression fixes (`F3`, `F9`, `R2-01`, `R2-04`, `R2-06`, `R3-07`) — **every RED test below MUST be written and recorded failing against `origin/main` BEFORE any `E5a2` production edit (`R3-07`, never deferred to `E5c1`/`E5c2`)**: (1) **independent RED test in `tests/citation-validator-verdicts.test.ts`** proving `sealEntry` refuses non-`assert` events whose supplied `valueRef.contentDigest` mismatches `ctx.entries[valueRef.revision - 1]?.contentDigest` (`SchemaFailure`), while permitting omitted or matching `contentDigest`; (2) RED tests in `tests/citation-validator-iterator.test.ts` proving `computeSlotVerdictState` defines `openFreshAi = rm.ai !== null && rm.ai.subjectVersion === ctx.subjectVersion && OPEN.includes(rm.ai.validation)` so `stale: true` slots project `canCorrect ? ["confirm", "correct", "reject"] : ["confirm", "reject"]` when `openFreshAi` holds (including stale `confirm` → fresh `confirm` on equal text, `R2-04`) and `["assert"]` otherwise, and an old AI-only stream (`humanHead === null`, `rm.ai.subjectVersion !== ctx.subjectVersion`) without fresh AI projects `allowedActions: ["assert"]` (`R2-06`); (3) RED + non-regression tests in `tests/annotation-trust-field-reduce.test.ts` proving `headGone` (`reduce.ts:115–119`) adds `t.value.kind === "field" && head.selected === null && entries[head.decision - 1]!.subjectVersion !== e.subjectVersion` (strictly `field`-scoped, invariant across `at.subjectVersion`, preserving same-version terminal `veto`, and keeping `class`/`note` persistent-veto & `exportStreamJsonLd` single-invalidation untouched, `R2-06`); (4) **independent RED tests in `tests/citation-validator-iterator.test.ts`** proving `createValidationIterator` computes `reviewedCount`, `nextUnreviewedIndex`, `decidedSlots`, and `totalSlots` over active required slots (excluding `groupRole === "member"` under non-stale vetoed `groupRole === "presence"`, keeping `readOnly: true` active, and treating `stale: true` as undecided). | `src/annotation-trust/reduce.ts`, `src/citation-validator/seal-entry.ts`, `src/citation-validator/iterator.ts`, `tests/annotation-trust-field-reduce.test.ts`, `tests/citation-validator-verdicts.test.ts`, `tests/citation-validator-iterator.test.ts` | `field`-scoped stale-veto & `openFreshAi` actions, active-slot completion, `valueRef.contentDigest` check & independent RED + non-regression suite (§2.5 Tables 2.5-A/B, §4.1–4.2) · **≤ 135 changed lines** *(~14 prod + ~92 test = ~106 counted lines)* | `npm run test:annotation-trust-types && npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/annotation-trust*.test.ts tests/citation-validator-verdicts.test.ts tests/citation-validator-iterator.test.ts` |
| **E5b1** *(split from `E5b` per `R3-03`/`R3-07`)* | E5a2 | Sealed-half custody lock & originating-context production ledger replay validator (`R2-01`, `R2-05`, `R3-01`–`R3-03`): `--half eval` drops sealed packets and sealed-only snapshots; `sealed`/`all`/`split` fail closed without `--allow-sealed` and verified §3.2 receipt (both `metrics.json` and 1-element `sealedRunsLog` + `--sealed-slate`). Production replay validator (`src/citation-validator/replay.ts`, reused by `E5b2` `resume`, `E7a` `export`, and `E9` `verify`) **strictly separates committed base-prefix verification (`0 .. B_len - 1`: `parseBundleManifest` + `bundleDigest`, `parseEntry`, `reduceEntries`, `computeSlotVerdictState === slot.currentState`, and byte-content `canonicalBytes` match) from newly appended validation (`>= B_len` / `events[]`)**: on raw `events[]` (`seq = idx + 1`), enforces all Step-B2 guards (`event.intent.judgedRevision === targetRef.revision && event.valueRef.revision === targetRef.revision` per `R3-02`; target commitment classified exclusively by original `B_len`, refusing any supplied `contentDigest` — including eventual sealed digest — when `targetRef.revision > B_len` per `R3-01`); on sealed `streams[]`, recovers verified **originating** context (`origSlot` policy `readOnly`/`groupRole`/`fieldPath`, `B_orig.mode`, `B_orig.ontology.fieldSchemaPin`, `origEntity.subjectVersion`) from digest-verified originating bundles via `verdicts.bundleDigest` / human `e.actor.receiptRef` `"local-ui:<16-hex>:..."` prefix, enforces **only the 5 §4.2 reconstructable sealed-entry invariants**, and **fails closed (`SchemaFailure`, exit `2`) when originating context cannot be established (`R3-03`)**. Mandatory RED/regression tests cover: sealed-half lock, eventual-sealed-digest refusal on `revision > B_len` (`R3-01`), **policy change editable → `readOnly: true` (historical `correct` valid; new `correct` refused), policy change `readOnly: true` → editable (historical `correct` refused), reconstructable-only sealed check (omitted optional pre-sealing `contentDigest` accepted once sealed), and missing originating context failing closed (`R3-03`)**. | `src/citation-validator/replay.ts`, `tests/citation-validator-replay.test.ts`, `tests/fixtures/citation-validator/*.json` | Sealed-half lock & originating-context ledger replay validator (committed-base vs. newly appended separation; §2.5.6, §4.2, §5.1) · **≤ 135 changed lines** *(~64 prod + ~54 test = ~118 counted lines, static JSON excluded)* | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-replay.test.ts` |
| **E5b2** *(split from `E5b` per `R3-03`/`R3-07`)* | E5b1 | Read-only `--resume` orchestrator across historical `--resume-bundle`s & `k+1` AI proposal update (`R2-06`, `R3-03`): consumes `E5b1` to validate resumed `VerdictLedgerWire` (`events[]` or `streams[]`) read-only against verified originating bundle(s) (current bundle iff `verdicts.bundleDigest === computedBundleDigest`, else required `--resume-bundle <orig-bundle.json>`s; failing closed with exit `2` on missing/mismatched originating bundle), attaches validated `1..k` streams by `(entityId, slotKey)` across `eval → all` and `subjectVersion` changes, sets `slot.proposed = null` on old AI-only changed-`subjectVersion` streams without fresh AI (`R2-06`), or passes `expectedRevision = k` to the injected AI entry builder, appends revision `k+1`, **updates `slot.proposed` to `{ ...slot.proposed, aiRevision: k + 1, valueRef: { revision: k + 1, contentDigest: appendedAiEntry.contentDigest } }` (`R2-06`)**, recomputes `slot.currentState` (under the target bundle's current slot policy) and `bundleDigest`, and refuses AI appends onto `blind-author` streams. Mandatory RED/regression tests cover: same-bundle and cross-bundle (`eval → all`) `--resume`, **historical `subjectVersion` change (`sv_1 → sv_2`) with `--resume-bundle` + `k+1` AI proposal + subsequent committed-base `export`/`verify` compatibility (`R3-03`)**, bidirectional policy changes (`editable ↔ readOnly`) across `--resume-bundle`, old AI-only changed-`subjectVersion` without fresh AI, missing `--resume-bundle` failing closed, and `blind-author` AI-append refusal. | `src/citation-validator/resume.ts`, `tests/citation-validator-resume.test.ts`, `tests/fixtures/citation-validator/*.json` | Read-only cross-bundle `--resume` orchestrator & `k+1` `proposed.valueRef` update (§5.1; gates `E6a1` & `E7a`) · **≤ 125 changed lines** *(~52 prod + ~54 test = ~106 counted lines, static JSON excluded)* | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-replay.test.ts tests/citation-validator-resume.test.ts` |
| **E5d1** *(split from `E5d` per `R3-04`/`R3-07`; merges before `E5c1`)* | — | Union Git-anchor immutability & complete-pair SHA-256 verifier (`F5`, `R2-07`, `R3-04`): `scripts/check-validator-contract-immutability.mjs` resolves mandatory protected Git anchors (`PR_BASE_SHA` + `origin/${GITHUB_BASE_REF:-main}` on PRs, non-zero `PUSH_BEFORE` / `origin/main` on `push`, `origin/main` locally unless explicit test `--anchor`, plus all reachable `refs/tags/v*`), **failing closed immediately when any mandatory anchor or tag ref cannot be resolved**; requires complete `.v<k>.json` + `.v<k>.json.sha256` pairs on every anchor and `--candidate` (failing closed on orphaned `.json` or orphaned `.sha256`); verifies byte-for-byte identity of every `v<N>` across every anchor carrying `v<N>`; computes **`maxExistingN` across the union of all protected anchors** (never per-anchor); enforces `newVersions ⊆ { maxExistingN + 1 }`, `"schema": "sentropic.validator-contract/" + M`, 65-byte `<64-hex>\n` sidecar format, and **actual `sha256Hex(rawJsonBytes)` equality** on every new version; and fails closed if `--candidate` modifies or deletes `scripts/check-validator-contract-immutability.mjs` or `.github/workflows/validator-contract-immutability.yml` relative to the current branch base anchor. Mandatory RED tests on disposable Git repos verify: initial `v1`, `v2` alongside `v1`, **`v3` publication when `origin/main` has `v1`+`v2` and an older `refs/tags/v0.29.0` tag has only `v1` (`R3-04`)**, coordinated `v1` `.json`+`.sha256`+literal tamper, deletion, **orphaned `.sha256` and orphaned `.json` (`R3-04`)**, **incorrect successor SHA-256 digest (`R3-04`)**, non-monotonic `v3` over union `{1}`, **unresolved mandatory CI anchor (`R3-04`)**, and **candidate gate-file modification (`R3-04`)**. | `scripts/check-validator-contract-immutability.mjs`, `tests/citation-validator-immutability.test.ts` | Union Git-anchor immutability, complete-pair SHA-256 & gate-tamper verifier (§2.5.2) · **≤ 120 changed lines** *(~52 script + ~56 test = ~108 counted lines)* | `npm run lint && vitest run tests/citation-validator-immutability.test.ts && node scripts/check-validator-contract-immutability.mjs && node scripts/check-no-python.mjs` |
| **E5d2** *(split from `E5d` per `R3-04`/`R3-07`; merges before `E5c1`)* | E5d1 | Protected base-branch CI workflow & trusted base-blob runner (`R3-04`), landed **before `E5c1`/`E5c2`** so `v1` is protected from the exact commit `E5c2` merges: adds required status-check workflow `.github/workflows/validator-contract-immutability.yml` (`permissions: contents: read`, zero secrets, zero untrusted PR checkout or `npm` execution — running base-branch YAML + base-branch `scripts/check-validator-contract-immutability.mjs --candidate "$PR_HEAD_SHA"` on `pull_request_target` over fetched Git objects, and executing pre-push trusted blob from `PUSH_BEFORE` on `push`) plus trusted base-blob execution in `.github/workflows/typescript-ci.yml` `test` job. Mandatory RED/integration tests verify: executing the materialized base-anchor verifier blob (`git show <baseAnchor>:scripts/check-validator-contract-immutability.mjs`) against `--candidate HEAD` still rejects fixture tampering AND rejects candidate PR replacement of the script/workflow with `process.exit(0)` (`R3-04`), plus workflow YAML permissions, triggers, and fail-closed env wiring. | `.github/workflows/validator-contract-immutability.yml`, `.github/workflows/typescript-ci.yml`, `tests/citation-validator-immutability.test.ts` | Protected base-branch CI workflow & trusted base-blob execution gate (§2.5.2; gates `E5c1` & `E10`) · **≤ 95 changed lines** *(~38 workflow + ~38 test = ~76 counted lines)* | `npm run lint && vitest run tests/citation-validator-immutability.test.ts && node scripts/check-validator-contract-immutability.mjs && node scripts/check-no-python.mjs` |
| **E5c1** *(split from `E5c` per `R3-01`/`R3-02`/`R3-06`/`R3-07`)* | E5a2, E5d2 | Test-only 3-phase conformance replay harness & negative self-check suite (`F1`, `F2`, `R2-01`–`R2-04`, `R2-11`, `R3-01`, `R3-02`, `R3-06`, `R3-07`; **zero `validator-contract.v1.json` published yet**): implements `tests/citation-validator-contract-harness.ts` enforcing integer `baseEntryCount`, matching `priorEvents.length`, strictly increasing chronological `seq`, and byte-content `canonicalBytes` equality on both `slotStates[]` and `intents[]` `priorEvents` (`R3-06`); exclusive original-`baseEntryCount` target/reference classification, committed `contentDigest` presence assertions, and DS unsealed `contentDigest === undefined` assertions prior to state comparison (`R3-01`); shared `event.intent.judgedRevision === targetRef.revision` guard, pre-parse `scope === "shared"` filtering rule, and mandatory scope-locked category + anti-relabelling checks (`R3-02`); and the 3-phase `R2-03` exception boundary. **Mandatory RED/self-check tests (`R3-07`)** on synthetic in-memory vectors prove the harness passes valid vectors AND **detects and fails** on: (i) **corrupted states** (`step.expectedState`, `expected.state`, `expected.replacesHuman`, or sealed `Entry` bytes), (ii) **incorrect or relabelled scopes** (invalid `scope` or a Step B1/B2 observable wire/slot-context refusal relabelled `"engram-only"`), (iii) **invalid acceptance outcomes** (flipped `expected.accepted`, corrupted Phase-A `prevState`/`priorEvents`, or unexpected `TypeError` inside Phase B), and (iv) supplying the exact eventual sealed `contentDigest` on `judgedRevision > baseEntryCount` (`R3-01`). | `tests/citation-validator-contract-harness.ts`, `tests/citation-validator-contract-harness.test.ts` | Test-only 3-phase conformance harness, anti-relabelling checker & `R3-07` negative self-check suite (§2.5.3–2.5.4) · **≤ 125 changed lines** *(~72 harness + ~38 test = ~110 counted lines)* | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-contract-harness.test.ts` |
| **E5c2** *(split from `E5c` per `R3-01`/`R3-02`/`R3-07`/`R3-08`)* | E5c1 | Author `tests/citation-validator-contract.test.ts` first (verified failing RED), then publish immutable `validator-contract.v1.json` (`schema: "sentropic.validator-contract/1"`, `spec: "citation-validator v0.3.4"`, 40-hex merged `origin/main` SHA `generatedFrom`) + 65-byte `validator-contract.v1.json.sha256` (`<64-lowercase-hex>\n`). Pins authoritative 64-hex `v1` SHA-256 literal against raw JSON bytes and `.sha256` sidecar (paired with mandatory manual DS verification against Engram `origin/main` per `R3-08`), checks `/^[0-9a-f]{40}$/` + Engram `git merge-base --is-ancestor` on `generatedFrom`, runs `check-validator-contract-immutability.mjs`, invokes `E5c1`'s `verifyValidatorContractCorpus` across all `"shared"` and `"engram-only"` vectors — covering all §2.5.4 `slotStates[]` (`confirm` with omitted/supplied committed digest preserving `proposed.valueRef.contentDigest`, unsealed `correct → correct/reject` omitting `contentDigest`, stale `confirm → confirm` on equal text, old AI-only changed-`subjectVersion`, human-only `review-proposed` `veto → assert` `shown: []`), `intents[]` (all `"shared"` Step B1 & B2.1–B2.5 refusals including `judgedRevision !== targetRef.revision`, `!canCorrect` across all Table B rows, non-stale re-`confirm`, **the mandatory `"shared"` negative vector supplying the exact eventual sealed `contentDigest` on originally unsealed `judgedRevision > baseEntryCount` per `R3-01`**, and `"engram-only"` Step-B3 JCS lone-surrogate refusal per `R3-02`), and `iteration[]` (`"engram-only"` `priority` tie-breaks/`SchemaFailure` & `"shared"` navigation/active-slot completion over independent `orderedEntities`) — **plus `R3-07` negative mutation probes over cloned `v1` vectors proving failure on corrupted state, relabelled `"shared" → "engram-only"` scope, and flipped `accepted`**. | `tests/fixtures/citation-validator/validator-contract.v1.json`, `tests/fixtures/citation-validator/validator-contract.v1.json.sha256`, `tests/citation-validator-contract.test.ts` | Immutable `validator-contract.v1.json` + `.sha256` cross-repo vectors & pinned corpus + mutation-probe gate (§2.5; gates `E10`) · **≤ 95 changed lines** *(~58 test lines; static fixture JSON and `.sha256` sidecar excluded per §6.1)* | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-contract-harness.test.ts tests/citation-validator-contract.test.ts && node scripts/check-validator-contract-immutability.mjs` |
| **E6a1** | E4c1, E5b2 | Capture/audit/mission tests: loads `state.jsonl` + `terminal-audit.jsonl` (accepting `capture_status ?? status`, stripping `stratum_id`) + `mission.json`; appends deterministic synthetic read-only `capture.__terminal_audit` to `fieldSchema` while keeping `mission.digest` over raw `mission.json` bytes; builds the §3.2/§4.2 `AI` envelope with `promptDigest` from `buildPrompt`, `modelVersion` and `runRef`. Different build clocks produce identical `createdAt`, entries and `proposed.valueRef`, including for an undated audit row. | `src/citation-validator/profiles/startup-address-base.ts`, `tests/citation-validator-startup-base.test.ts` | `startup-address` capture/audit/mission loader & `AI` `pipeline` builder · **≤ 140 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-startup-base.test.ts` |
| **E6a2** | E6a1 | Results & slot tests: adapts `results.ndjson` into entity slots using the §3.2 mesh / declared / CLI model precedence and row-declared effort; emits explicit `office[i].__presence` (`value: "present"` with rev-1 `aiEntry`) on every proposed office AND `office[0].__presence` (`value: null`) on empty packets; emits read-only `capture.__terminal_audit` on terminal-audit packets; handles `unverified_quote` (`ontologyCitation: null`), `fields: null`, and `--mode blind-author` (`proposed: null`). | `src/citation-validator/profiles/startup-address-results.ts`, `tests/citation-validator-startup-results.test.ts` | `startup-address` results, `__presence` & `blind-author` slot adapter · **≤ 140 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-startup-results.test.ts` |
| **E6b** | E6a2 | Layer-2 golden + half-map + agreement tests (`Q7`, `Q8`, `F7`, `R2-09`, `R2-10`): loads synthetic `lotb-golden-layer2-v1` (converged `AI` actor, `ambiguous: true` on `unresolved`/`disputed_correlated`/`retained: false`); auto-materializes `primary.status === "terminal_audit"` when `--terminal-audit` omitted; verifies 120 `eval` / 121 `sealed` / 241 total partitioning & `--blind-labels`; proves duplicate citations across runs collapse via `dedupeCitations` without reducing `proposed.agreement.nExtracting` or `totalRuns` (`Q7`); **requires own property `f.key: string \| null` on every `fields[sub]` (`SchemaFailure` exit `2` if missing; zero fallback to raw `f.value` such as `"Suite 200"` vs `"200"` and zero Canada Post logic in Engram) and pins that `null`-valued vote entries in `f.votes` count toward fallback `nExtracting = Object.keys(f.votes ?? {}).length` while remaining excluded from `conflictingValues` (`R2-10`)**; pins `"true"`/`"false"` vote domain on `overflow_canadian_offices` (consensus `"false"` with `ovf.value === null` omits `conflictingValues`), missing optional fields (`extracting_families`, `n_extracting`, `votes`), and `agreement` omission on empty `office[0].__presence` & `capture.__terminal_audit` (`F7`); and **up-front validates `typeof sha === "string" && /^[0-9a-f]{64}$/.test(sha)` across all `snapshot_sha256s` and `attribution.snapshot_sha256` entries before opening any snapshot, asserting `SnapshotIntegrityError` exit `2` and zero calls to an instrumented snapshot reader even on `[validMatchingFirst, malformedSecond]` (`R2-09`)**. | `src/citation-validator/profiles/startup-address-golden.ts`, `tests/citation-validator-startup-golden.test.ts`, `tests/fixtures/citation-validator/*.json` | Layer-2 golden adapter, required-`f.key` canonical `proposed.agreement` projector, pre-loop SHA-256 guard & half-map partitioning · **≤ 145 changed lines** *(rechecked after `R2-09`/`R2-10`: ~75 prod + ~62 test = ~137 counted lines, static JSON fixtures excluded per §6.1)* | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-startup-golden.test.ts` |
| **E7a** *(re-scoped in v0.3.5, merged (`origin/main` `c157052`): decided-only `effective[]` withdrawn, `effective` omitted; LLM-judge projector split to `E7c`, P8 ingest to `E7d`)* | E2, E5b2 | Per-half export & `m1` lock tests (round-3 merge gate from `REVIEW-e7a-r2-wonder.md` still applies: P3b half-map partition resolution + fail-closed on unresolved half, F1 `"split"`-never-emitted guard): deterministically replays & seals unsealed `VerdictLedgerWire.events[]` (and validates sealed `streams[]` with committed base-prefix vs. newly appended separation) on matching bundle streams via **`E5b1`'s originating-context replay validator (`R2-05`, `R3-03`)** and `E3b`/`E5a2` `sealEntry`, counting untouched slots and packets; `--format verdicts`, `jsonld`, and `summary` filter cleanly by `--half eval\|sealed\|split`; requires exit `2` without `--allow-sealed` plus a verified `--sealed-score-receipt` for `--half sealed`, `--half split` with sealed data in the ledger, base bundle or half-map, and omitted `--half` under §4.3 rule 3 (test an eval-only ledger against both `sealed` and `all` base bundle scopes); missing/mismatched base or disallowed newly appended slot action (e.g. `correct` on `readOnly` / `presence`) fails closed with exit `2`, while legitimate historical entries in the committed base prefix stay valid (`R3-03`), outputs byte-identical across runs; `summary` emits value-redacted D2 B `reportEvaluation` aggregates (omitting `confusions[]` raw values) and zero IDs/values/quotes; **`verdicts` output carries sealed `streams[]` + `verdictsDigest` and omits `effective` and `judgeEvidenceDigest` entirely** (assert absence of both, never a decided-only or empty-claim array) until `E7c` adds the LLM-judge projector — `E7a` output is therefore pre-canonical and no consumer may freeze it as `CanonicalVerdictsFile`. | `src/citation-validator/export.ts`, `tests/citation-validator-export.test.ts`, `tests/fixtures/citation-validator/*.json` | Per-half `verdicts` (no `effective` until `E7c`), JSON-LD 1.1, redacted `summary` & `m1` sealed lock · **≤ 145 changed lines** *(v0.3.5 re-scope removes the decided-only `effOf`/`effective` construction and its tests inside this ceiling; the round-2 counted 133/145 baseline shrinks, it does not grow)* | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-export.test.ts` |
| **E7b** | E7a | Overrides & `B3`/`m4` `converge-golden` tests: `--format overrides` records `removedGroups` when `office[i].__presence` reduces to `human.kind === "veto"` (overriding sub-fields), restores `office[i]` after `assert("present")`, and maps both `uncertain` and unclosed `needs-elicitation` (`awaiting-elicitation`) to `label: "unresolved"`; `--format converge-golden` on §4.5's 4-packet synthetic corpus (`unanimous`, `absent`, mixed sub-fields including `correct(null)`, `insufficient` for terminal-audit / `uncertain` / `awaiting-elicitation` / **partially adjudicated packet with unreviewed sibling sub-fields from the base bundle**) passes `readConvergeGolden`, `parseGoldenRecordUnit` (all 7 sub-fields), and `parseGoldenUnit` with zero `N_ANSWERED_MISMATCH`. | `src/citation-validator/export-overrides.ts`, `tests/citation-validator-export-overrides.test.ts`, `tests/fixtures/citation-validator/*.json` | `overrides` (`__presence` precedence) & `B3`/`m4`-clean `converge-golden` exporter · **≤ 145 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-export-overrides.test.ts` |
| **E7c** *(v0.3.5, split from `E7a` per `REVIEW-e7a-r2-wonder.md` Restated 1; types land here, never in `E7d`)* | E7a | Judge-record ingest + LLM-judge quorum projector tests (RED first, §2.4 + §4.3 Artifact 1): `types.ts` adds `JudgeReasonCode`/`JudgeIdentity`/`JudgeVerdictRecord`/`JudgeVerdictsFile`/`EffectiveEntry`, `effective?` + `judgeEvidenceDigest?` on `VerdictLedgerWire`, and `CanonicalVerdictsFile` as `Omit<VerdictLedgerWire, "events">` with `events?: undefined` (type test: a ledger with `streams` + `events` is NOT assignable to `CanonicalVerdictsFile`); `schemas.ts` adds closed `parseJudgeVerdicts` (exactly two sorted judges with distinct `model`s, own `modelVersion`, 64-hex `promptDigest`; records sorted `judgeKey`-unique with closed side-consistent `reasonCode`, `judge` agrees with a pair member on (`model`, `modelVersion`, `promptDigest`); `judgeDigest` recomputed — refusal on extra keys, unsorted pair/records, duplicate `judgeKey`, third-judge record, wrong-side `reasonCode`, or digest mismatch); new pure `judgeKeyOf(slot, citation, judge)` + `projectEffective(replayedStreams, bundle, judgeFile)` (returns `{ effective, judgeEvidenceDigest }`) in `effective.ts` (zero runtime import of `export.ts`/`replay.ts` — type-only imports allowed — reused verbatim by `E7d`), wired into `exportLedger --format verdicts` via an optional judge-file input so a judged export is a `CanonicalVerdictsFile` and an unjudged one still omits both keys (judge file supplied on other formats → exit `2`). Mandatory cases: cache key stable across a rebuilt identical bundle and changed by each of quote/value/`sourceSha256`/`fieldPath`/`model`/`modelVersion`/`promptDigest` edits (and unchanged by `promptId`/`runRef`/human history); excerpt-policy change simulated via new `promptDigest` yields new keys; both-accept → citation carried with its two keys, either-reject → dropped, either-missing → dropped; slot with accepted + rejected citations carries exactly the accepted subset; `quote: null`/blank, `sourceSha256: null` (`missing-snapshot`) never accepted while `groundingStatus: "unverified"` with both accepts IS accepted; `value: null` (sub-field absence, overflow `"false"`, empty `__presence`), zero-citation/`__presence`, `readOnly`/`capture.__terminal_audit`, and no-proposal/`blind-author` slots never effective; flipping `proposed.agreement`/`ambiguous` changes nothing, `ambiguous` and single-run no-`agreement` slots includable on both-accept; human matrix (unreviewed include, open human `uncertain`/`needs-elicitation` *entries* on current `aiRevision` exclude while `ambiguous`-only `aiValidation: "uncertain"` keeps, `confirm` on current revision keeps but doubly-rejected stays out, `correct`/`assert`/`reject` remove with no human-value substitution, non-current `confirm` removes), any `stale` exclude, whole-group `__presence` veto suppressing members, consulted-record field inconsistency (`citationId`/`value`/`sourceSha256`/`judge`) → exit `2`, superset-cache extra records ignored, sealed-`k+1` digest binding, sorted entries/citations/`judgeKeys` + duplicate refusal, `judgeEvidenceDigest` over consulted accept+reject records (flipping a consulted rejection changes it), empty `effective: []` with pair-binding digest, byte-identical re-export; pair `promptId` relabeled, old records with the old `promptId` still project (key unchanged, agreement passes, digests recomputed). Zero model calls (judge file is data; tests use synthetic records only); zero `validator-contract.v1.json` change. | `src/citation-validator/types.ts`, `src/citation-validator/schemas.ts`, `src/citation-validator/effective.ts`, `src/citation-validator/export.ts`, `tests/citation-validator-effective.test.ts`, `tests/citation-validator-export.test.ts`, `tests/fixtures/citation-validator/*.json` | Judge-file parser + cache key + pure both-judges quorum projector and canonical `verdicts` completion (§2.4, §4.3 Artifact 1) · **≤ 145 changed lines** *(~66 prod incl. wiring + ~65 test = ~131 counted lines in the codebase dense-line style, static JSON excluded)* Estimate assumes table-driven RED in dense-line style; if the diff would exceed the ceiling, split per section 6.1 before acceptance rather than dropping mandatory cases. Require counted-diff evidence at lot review. | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run --maxWorkers=2 tests/citation-validator-effective.test.ts tests/citation-validator-export.test.ts` |
| **E7d** *(v0.3.5 P8, owner-approved lot before `E9`)* | E7c | Canonical-ledger recompute-compare ingest tests (RED first, §4.3 Artifact 1 “Canonical ingest”; ingest behaviour only — all types already landed in `E7c`): `schemas.ts` `parseVerdictLedger` accepts `effective`/`judgeEvidenceDigest` only together, as sorted unique closed entries (trimmed non-empty `entityId`/`slotKey`/`value`/`citationId`, `value` never `null`, non-empty `citations`, each `judgeKeys` exactly two distinct sorted digests) with `streams` + matching `verdictsDigest` and no `events` (shape refusal on extra keys, exactly-one-key present, unsorted/duplicated pairs or citations, empty-string fields, bad digests, or either key with `events`; both absent unchanged); `replay.ts` (options extended with the parsed judge file) requires judge evidence whenever `effective` is present, recomputes `effective` + `judgeEvidenceDigest` via `E7c` `projectEffective` over exactly the ingested file's streams against `B_ledger` (repeatable `--resume-bundle` chain included), and refuses on any canonical-bytes/digest mismatch with aggregates-only errors; `resume.ts` passes the judge file through and drops both keys after verification. Mandatory cases: canonical `E7c` output parses, replays, re-exports byte-identically and verifies; both-keys-stripped twin still ingests while exactly-one-stripped is refused; tamper matrix → exit `2` (entry added/removed/reordered, `value`/`judgeKeys` altered, consulted judge record flipped to accept or deleted, rejection record inserted, judge pair swapped, `judgeEvidenceDigest` forged, pre-v0.3.5 decided-only and extraction-vote-shaped arrays); canonical ledger without `--judge-verdicts` on `export`/`verify`/`--resume` → exit `2`; multi-hop `eval → all` resume (incl. `k+1` proposal) verifying `effective` against `B_ledger`, then dropping both keys while unchanged citations keep their cached records for the next judged export; DS `events[]` ledger without judge keys unchanged and with either key refused. Zero new writer; zero model calls; zero `validator-contract.v1.json` change. | `src/citation-validator/schemas.ts`, `src/citation-validator/replay.ts`, `src/citation-validator/resume.ts`, `tests/citation-validator-verdicts.test.ts`, `tests/citation-validator-replay.test.ts`, `tests/citation-validator-resume.test.ts`, `tests/fixtures/citation-validator/*.json` | Tamper-evident canonical ingest: accept `effective` + `judgeEvidenceDigest`, recompute both from bundle + judge file, refuse on mismatch, exit `2` (§2.4, §4.3 Artifact 1, §5.1; gates `E9`/`E10`) · **≤ 115 changed lines** *(~28 prod + ~62 test = ~90 counted lines, static JSON excluded)* Estimate assumes table-driven RED in dense-line style; if the diff would exceed the ceiling, split per section 6.1 before acceptance rather than dropping mandatory cases. Require counted-diff evidence at lot review. | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run --maxWorkers=2 tests/citation-validator-verdicts.test.ts tests/citation-validator-replay.test.ts tests/citation-validator-resume.test.ts tests/citation-validator-export.test.ts` |
| **E8a** | E4c2b, E6b | Invokes `E4c2b`'s `capFrozenSources` **once source-wide across all scoped `(sources, entities)` passing a private SHA-256-verified raw-snapshot accessor** when `--max-snapshot-bytes` is supplied (never reconstructing AST from `sanitizedHtml`, never exposing raw snapshot bytes in the bundle, and updating `entity.sources[].truncated` before computing `bundleDigest`; `R2-08`, `R3-05`). With `--ds-shell`, inject ONLY `#engram-cv-manifest` and gzip-6 base64 `#engram-cv-payload` at `<!-- st-citation-validator-data -->` per §5.2. Preserve the CSP and add zero Engram JS/CSS. `--out-bundle` alone produces self-contained JSON. The single writer (`write-artifact.js`, `// @ts-check`) creates and replaces custody files with mode `0600`, including an existing `0644` destination. | `src/citation-validator/bundle-html.ts`, `src/citation-validator/cv-shell.generated.ts`, `src/citation-validator/write-artifact.js`, `tests/citation-validator-bundle.test.ts`, `tests/fixtures/multi-links/writer-allowlist.json` | Source-wide tail-cap integration, assembler, placeholder module, explicit shell, raw bundle and registered writer · **≤ 145 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-bundle.test.ts && vitest run tests/multi-links-acceptance.test.ts && npm run build:server && npm run test:substrate-tarball` |
| **E8b** | E8a, published DS offline shell (package and artifact path with `<!-- st-citation-validator-data -->`) | Generate `cv-shell.generated.ts` from the released host artifact via `writeArtifact`. Default HTML uses the published shell, `--ds-shell` still overrides it, and the published runtime closure stays free of DS dependencies. | `scripts/gen-cv-shell.mjs`, `src/citation-validator/cv-shell.generated.ts`, `package.json`, `package-lock.json`, `tests/citation-validator-bundle.test.ts` | Build-time DS shell generator and `devDependency` with locked version · **≤ 100 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator-bundle.test.ts && vitest run tests/multi-links-acceptance.test.ts && npm run build:server && npm run test:substrate-tarball` |
| **E9** | E7b, E7d, E8a | CLI tests: `engram validate`, `export`, and `verify` with all §5.1 flags (`--scope`, `--terminal-audit`, `--half`, `--allow-sealed`, `--sealed-score-receipt`, `--sealed-slate`, `--ds-shell`, `--out-bundle`, `--bundle`, `--resume`, repeatable `--resume-bundle`, `--judge-verdicts`, `--out-dir`); `--judge-verdicts` on `export --format verdicts` emits canonical judge output, on other formats exits `2`, and is required (exit `2` when missing) for `export`/`verify`/`--resume` of any canonical ledger; `export` and `verify` require a matching bundle, retain unreviewed coverage and exit `2` on a missing base, missing originating context, or digest mismatch; canonical judged `export` → `verify` / re-`export` / `--resume` round-trips the `E7c`/`E7d` `effective[]` + `judgeEvidenceDigest` byte-identically and exits `2` on any tampered entry or flipped judge record with zero value/judge leakage (judge work is flag plumbing + read-only parse only — zero model calls asserted). File outputs use `writeArtifact`. Exit `0` aggregates only; bad flags / corrupt snapshot / locked sealed half exit `2` with zero entity leakage. | `src/citation-validator/cli.ts`, `src/cli.ts`, `tests/citation-validator-cli.test.ts` | Top-level `engram validate` / `export` / `verify` CLI wiring · **≤ 145 changed lines** | `npm run lint && tsc -p tsconfig.citation-validator-types.json && npm run build:server && vitest run tests/citation-validator-cli.test.ts && vitest run tests/multi-links-acceptance.test.ts` |
| **E10** | E9, E5c2, E5d2, E7d | E2E conformance tests on a synthetic dual-half mini-corpus (`eval` + `sealed`, multi-office, absent, unverified-quote, elided quote, JSON-LD, terminal-audit) using a synthetic DS host shell stub: byte-identical HTML & JSON bundle under different build clocks, zero egress URLs, zero log leakage, sealed unreadability before receipt + unlock after receipt, `--resume` + `--resume-bundle` round-trip across `eval → all` (from unsealed DS `events[]`, sealed `streams[]`, and canonical `streams[]` + LLM-judge `effective[]` + `judgeEvidenceDigest` with a synthetic judge file, including tampered-entry and flipped-judge-record refusal probes and a reused-cache probe where unchanged citations project from the same records after resume), per-half export (`overrides`, `converge-golden`, `jsonld`, `summary`), post-publication immutability check invoking `E5d1`/`E5d2`'s protected Git-anchor gate (`check-validator-contract-immutability.mjs`) + pinned `v1` digest check (`F5`, `R2-07`, `R3-04`), and tarball install closure. | `tests/citation-validator-e2e.test.ts`, `tests/fixtures/citation-validator/synthetic-corpus.json` | Cross-contract privacy, egress, sealed-lock, `v1` immutability, round-trip & closure gate · **≤ 140 changed lines** *(excluding fixture JSON)* | `npm run lint && tsc -p tsconfig.citation-validator-types.json && vitest run tests/citation-validator*.test.ts && node scripts/check-validator-contract-immutability.mjs && npm run build:server && npm run test:substrate-tarball` |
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

---

## 8. Open Points (Post-Round-3 Cap — Explicit Options & Decision Owners)

All 10 Round-1 findings (`F1`–`F10`), all 11 Round-2 findings (`R2-01`–`R2-11`), and all 8 Round-3 targeted findings (`R3-01`–`R3-08`) are **normatively closed** for `v1` (`validator-contract.v1.json`). Under the 3-round review cap, every remaining post-`v1` or cross-boundary question that is intentionally outside unilateral `v0.3.4` closure is recorded explicitly below with options and its single decision authority (`owner`, `DS`, or `engram`) — nothing is left implicit:

| ID | Topic | Options | Decision Authority | Status for `v1` |
|---|---|---|---|---|
| **OP-1** | **Machine-readable refusal-code taxonomy for `onVerdict` / `intents[]`** (§2.4, §2.5.4) | **Option A (`v1` baseline):** Keep `{ "accepted": false }` without a `code` union in `validator-contract.v1.json`; DS prevents invalid submissions via `allowedActions` UI gating and preserves drafts on rejected `onVerdict` Promises.<br>**Option B (`validator-contract.v2.json`):** Jointly ratify a closed `VerdictRefusalCode` union (`"stale-revision" \| "bad-supersede" \| "disallowed-action" \| "bad-value-ref" \| "equal-correction" \| "invalid-exposure" \| "malformed-event"`) in `v2`, leaving `v1` untouched. | **DS + engram** *(jointly for `v2`)* | **Option A active in `v1`**; Option B deferred to `v2`. |
| **OP-2** | **Offline UI presentation of disabled actions, repeated `confirm`, and rejected `onVerdict` calls** (§2.3, §2.4) | **Option A:** Hide/disable controls absent from `slot.currentState.allowedActions` (rendering non-stale re-`confirm` inert with zero error banner) and show an inline non-destructive retry banner preserving draft text/quote if `onVerdict` rejects.<br>**Option B:** Keep disabled buttons visible with explanatory tooltips and toast feedback on rejection. | **DS** *(`@sentropic/design-system-svelte` owns 100% of UI)* | Out of Engram scope; **DS decides** inside `sent-tech-design-system`. |
| **OP-3** | **Stale-veto persistence in non-`field` ontology arms (`kind: "class" \| "note"`)** (§4.1 item 4, `R2-06`) | **Option A (`v0.3.4` normative rule):** Scope stale-veto `headGone` (`headSv !== e.subjectVersion`) strictly to `t.value.kind === "field"`, keeping `class`/`note` reducer behaviour and `SPEC_ONTOLOGY_ANNOTATION_TRUST_AND_FEEDBACK.md:126` 100% unchanged.<br>**Option B (future `0.2.4+` ontology cut):** Extend stale-veto replacement to `class` streams if multi-version classification workflows ever require `reject` (instead of `assert`) over an earlier-version veto. | **engram** *(with **owner** sign-off before any `SPEC_ONTOLOGY` bump)* | **Option A active in `v0.3.4`**; Option B deferred to a future ontology release. |
| **OP-4** | **Automated cross-repository CI check between DS's copied `validator-contract.v1.json` and Engram's published digest** (§2.5.2, `E8b`, `R3-08`) | **Option A (`v1` mandatory custody baseline):** Dual SHA-256 pinning in each repo (`.sha256` sidecar + test literal) plus Engram's `E5d1`/`E5d2` protected Git-anchor CI merge gate **AND mandatory manual independent verification of DS's copied `.v<N>.json`, `.sha256` sidecar, and DS test literal against Engram's authoritative merged `origin/main` commit and published digest during initial `v1` publication and every subsequent fixture synchronization**.<br>**Option B (`E8b` automation follow-up):** Add automated cross-repository digest comparison in `E8b` / DS CI so synchronization drift is also enforced automatically. | **DS** *(DS CI & sync PRs)* & **engram** *(`E8b` script)* | **Option A mandatory in `v1`** (manual authoritative verification cannot be deferred); Option B automated sync deferred to `E8b`. |
| **OP-5** | **Workflow mode sequencing (`Q1`), formal `0.2.4` ontology promotion (`Q2`), & `tkm/bench` Canada Post boundary (`Q3`)** (§7) | Options A / B / C detailed in **§7 (`Q1`–`Q3`)**, with Option A recommended on all three (`review-proposed` + `priority` per half; additive `v0.2.3` `field` arm now; `T1a`/`T1b` in `tkm/bench`). | **owner** | Specified to support all `Q1` modes; awaiting final **owner** confirmation before Lot B production run. |
