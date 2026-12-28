# Communication profile 0.1.0

**Draft · `engram:communication@0.1.0` · admission family `ENG`.** The profile contains only types, relations, constraints and checks. Each external instance graph holds one storyline. A presentation and any number of films select the same messages, claims, evidence, units and objects by ID. A cut cannot copy them or introduce claims. The owner must judge the first presentation and film together before publication.

## 1. Vocabulary

Use `lineage: engram`, `id: communication`, `version: "0.1.0"` and `metamodel_version: engram.metamodel/v1` for the built-in registry and bundle checks. Omit `data_model` and foreign template dependencies. Alongside `profile.yaml`, store the draft `semantics.json` with `schema`, `status`, a native `profilePin` in bare hex, and `partitions` mapping each name to its rank and types (instance `D.profilePin.contentDigest` keeps the `sha256:` prefix, and `Scenario.target` is required only for films). **Framing** has rank 1, **argument** 2 and **delivery** 4. Reserve 3 for decisions. Every edge must satisfy `rank(source) ≥ rank(target)`.

Declare `citation_policy: { minimum_granularity: "file", require_source_file: false }` so structural nodes and links need no artificial citations. Keep the instance file as `source_file` on every node and edge. Supply node `label`, `node_type`, `file_type` and edge `confidence` (`EXTRACTED` for authored links). Store domain fields in `attributes`. The profile checks the evidence path itself (§4).

Use `prefix:hash` for all 13 types. Take the first 32 lowercase hex digits of SHA-256 over JCS of `["communication@0", namespace, type, key]`. Use the storyline's permanent namespace string `A.namespace` and the full type name. The key is `[ownerId, localKey]` for P and H (owners S and P respectively) and `[localKey]` otherwise. Store a stable string `localKey` unique per type and owner, independent of wording, order, paths and versions.

| Rank | Type (prefix) | Count | `file_type` | Required content unless marked optional |
|---|---|---|---|---|
| 1 | `CommunicationArtifact` (A) | 1 | document | Namespace, story title, purpose, languages, optional request and stakes |
| 1 | `Audience` (B) | 1+ | concept | Audience label, optional positive `readingWpm` and `listeningWpm` (defaults 180 and 145) |
| 1 | `GlossaryTerm` (T) | 0+ | concept | Term and plain-language definition |
| 1 | `DomainSubjectRef` (D) | 0+ | concept | Pinned external subject (§2) |
| 2 | `Message` (M) | 1+ | rationale | Statement, unique story order, priority `core` or `supporting`. At least one core message |
| 2 | `Claim` (C) | 1+ | rationale | Statement, subject key, predicate, scope, period, epistemic status (`reported`, `derived`, `hypothesis`, `illustrative`), boolean `truthValue` or quantity `{value, unit}` |
| 2 | `EvidenceBinding` (E) | 1+ | document | Source URI, precise locator (row, page, section or query), digest of the cited revision |
| 4 | `Scenario` (S) | 1+ | document | Mode, support, language, distribution, `releaseDate`, budget, film target, optional tolerance and question reserve, reviews |
| 4 | `DiscourseUnit` (U) | 1+ | concept | Shared topic title |
| 4 | `DeliveryStep` (P) | 1+ | document | Sequence, duration, advance (`user` or `clock`), on-screen text, optional speech, captions, credit lines and borrowed text keys |
| 4 | `Shot` (H) | 0+ | document | Sequence within step, duration, optional credit lines |
| 4 | `PresentationObject` (O) | 0+ | image for `image`, otherwise document | Versioned artefact (§3) |
| 4 | `RightsRecord` (R) | 0+ | document | Author's declarations (§3) |

Declare the 22 relations with `source_types` and `target_types` arrays. Count `out` per source and `in` per target across each union. `1` means 1..1, `+` means 1..many and `*` means 0..many. Encode both cardinalities as `{min, max}` using `"many"` for infinity. Allow one edge per (source, relation, target).

| Relation | Source → target | Out | In | Constraint or edge data |
|---|---|---|---|---|
| `addressesAudience` | A → B | + | 1 | Intended audiences |
| `definesTerm` | A → T | * | 1 | Shared glossary |
| `representsStakeholder` | B → D | * | * | Stakeholder only |
| `belongsToArtifact` | M → A | 1 | + | Story membership |
| `backedByClaim` | M → C | + | + | All required assertions |
| `groundedIn` | C → E | + | + | All required sources |
| `presupposes` | M, C → M, C | * | * | Acyclic prerequisites |
| `qualifies` | M → M, C | * | * | Caveat points to what it limits |
| `usesTerm` | M, C → T | * | * | Required definition |
| `aboutSubject` | M, C → D | * | * | Role `topic` on either type. Only C may carry a motivation role (§2) |
| `forArtifact` | S → A | 1 | + | Common frame |
| `targetsAudience` | S → B | 1 | * | One intended audience |
| `omits` | S → M | * | * | Core message and reason |
| `hasStep` | S → P | + | 1 | Exclusive ownership |
| `usesUnit` | P → U | 1 | + | Unit order follows steps |
| `conveys` | P → M, C, T, E | + | * | Delivery, definition or citation. Optional `shotIds` and `asQuestion` (§4) |
| `hasShot` | P → H | * | 1 | Film only |
| `shows` | P, H → O | * | * | Visual on talk step or film shot, audio on step (§3) |
| `illustrates` | O → M, C | + | * | Meaning |
| `fedBy` | O → E | * | * | Nonempty collection `points` (§3) |
| `targetsSubject` | O → D | * | * | Represented subject, optionally restricted to named parts |
| `coveredBy` | O, P → R | * | + | Required on every O and for borrowed step text. `covers` lists covered components (§3) |

## 2. References and validation

Run `validateTemplateAgainstMetamodel` before `normalizeOntologyProfile`, then `validateProfileExtraction` for base shape, endpoints, citations and cardinalities. Normalization drops relation attribute declarations. The profile validator reads the pinned template via `getAuthoredOntologyProfile` to check node and edge attributes, closed records and local references. It enforces IDs, uniqueness, ranks, type counts and conditional rules for claims, kinds and modes. Reject blank strings and leading or trailing whitespace in keys and language tags.

Write every digest as `sha256:` followed by 64 lowercase hex digits. Hash file bytes directly and structured inputs as UTF-8 RFC 8785 JCS. Only at the native `Pin` boundary convert bare hex with `fromInternalDigest` on input and `toInternalDigest` on output.

Require exactly one of `truthValue` and `quantity`. If present, `quantity` requires both value and unit. Declare decimal values on claims and points as `kind: string` with pattern `^-?[0-9]+$|^-?[0-9]+[.][0-9]+$`. Apply `canonDecimal(value, true)` before `compareDecimal`. Reject invalid inputs.

Use canonical subject, predicate and scope keys throughout the story. Require lowercase ASCII alphanumeric words joined by single hyphens (`tank-a`, never `tank_a`). Dates are valid ISO `YYYY-MM-DD` strings. A period is one date or two dates separated by `/` with the end strictly later. Reject partial dates and noncanonical keys.

Metamodel `kind: ref` requires nonempty `targetTypes` naming local types or `alias:Type` under an exact `composed_lineage_pins` entry. Registry context checks imported types. This resolves no instance. Only `commit:` and `branch:` escape the base endpoint check. Require local endpoints here.

D is a local leaf with profile pin `{id, version, contentDigest}`, document ID, JCS snapshot digest, target kind (`entity`, `document` or `view`), target ID and, for entities, type. Both `archimate@2` and `manufactured@0.1.0` are draft. Later, a read-only adapter per profile must verify the pin and supplied snapshot digest and find exactly one target matching that ID, kind and type in that document. Import no foreign nodes.

Check declared D fields locally for stakeholder and motivation links. Require `getArchimateAuthority().registryPin` (`archimate`, `2.0.0`, exact content digest) and an entity. B references only `stakeholder`. A message expresses motivation through a backing C whose `aboutSubject` role matches `answers-driver` → `driver`, `serves-goal` → `goal`, `shows-outcome` → `outcome`, `offers-value` → `value` or `respects-constraint` → `constraint`.

## 3. Artefacts and uses

Keep one current version per O per snapshot. Each (ID, version) is immutable. Older versions remain in historical snapshots. Require a source file, language, text alternative, meaning and rights links. Give parts and regions stable keys unique within O. The nine kinds are closed per edition.

For every file, including a fallback, require URI, media type, byte digest, origin reference and origin kind (`own-data`, `own-model`, `recorded`, `supplied`, `licensed`, `generated`). File and evidence locations accept HTTP and HTTPS URIs and relative references. Record capture details for recordings and service, terms reference and prompt for any generation.

| Kind | Additional rules |
|---|---|
| `chart`, `table` | Require a dataset or frozen query via `fedBy`. Bind each numeric point or cell once in `fedBy.points` with part, claim ID, measure, scope, period, unit and independently supplied display value. Chart form is `plot` (one or more points) or `callout` (exactly one overall). |
| `diagram` | Reference exactly one existing Engram view or model document via `targetsSubject`. Never embed its graph. |
| `object-2d`, `object-3d` | Name parts, link the represented entity via `targetsSubject` and give scale and orientation when meaningful. A 2D map requires a nonempty `layers` list of `{component, source, date, credit}`. Use a valid ISO date and identify each layer by a nonreserved key in O's `components`. |
| `image`, `video-clip` | Name regions or clip segments as needed. |
| `audio` | Role `voice`, `music` or `effect`. Voice uses the step transcript. Audio and clips may name segments as parts. Playback sets their timing. |
| `interactive` | Describe the action and static result. Use a fixed rendition in films. |

Declare `sourceAnimated` on visuals. Provide a static fallback file for reading, printing and reduced motion for `object-2d`, `object-3d`, clips, interactive elements and any visual animated at source or in a use. Only a static `object-2d` used exclusively as a still may reuse its own source. Declare the fallback as AVIF, BMP, JPEG, PNG, SVG, TIFF, ICO or WebP and supply a still rendition in that format. The validator checks the declared media type.

Each R declares holder, status, allowed distributions and boolean `creditRequired`, with optional expiry and proof reference. Status is `owned`, `licensed`, `consent-given`, `freely-reusable`, `consent-needed`, `refused` or `unknown`. For `freely-reusable` require `licenceId` identifying the open licence or public-domain designation (e.g. `CC-BY-4.0` or `PDM-1.0`). When credit is mandatory require a nonblank `creditLine`. These are author declarations only. The check gives no legal opinion.

Reserve `source` and `fallback` in `PresentationObject.components`. Always include `source`, including for a voice recording, and include `fallback` whenever the object provides a fallback file. At least one `RightsRecord` must cover each required key. Choose the other component keys freely for data, models, textures, layers and other material. On P, store captions as inline text and list quoted text and translated captions by key in `borrowed`. Use distinct keys within each `components`, `borrowed` and `coveredBy.covers` list. For each O or P the union of its nonempty `coveredBy.covers` lists must equal its component or borrowed keys. Each H inherits P's audio and text. Take the union of origins and intersection of permissions for everything shown or played, including inherited uses.

Each `shows` edge pins the O version and the digest of `{version, attributes, outgoingBindings}`. Put all O attributes except version in `attributes`, including the source digest. Include **every** outgoing O edge as `{relation, targetId, attributes}`, sorted lexically by (relation, targetId). Include all edge attributes, using `{}` when absent. Preserve list order inside attributes.

On each use, `selection` and `highlight` are optional nonempty lists of distinct part keys. Default to all parts selected and none highlighted. Highlight only selected parts. A crop, named view or static or animated intent changes no data, rights or meaning. These edge fields suffice for variants, so omit `ObjectVariant`.

Engram keeps object ID, version, digest, part keys and intent. The design system owns geometry, rendering, camera, animation, playback timing and theme. `@sentropic/design-system-svelte` 0.75.1 accepts label/value pairs in `BarChart` and x/y pairs in `LineChart`. `@sentropic/scene` 0.1.0 exposes frame callbacks and geometric picking. Store no design-system identifier. The profile is valid without either convention below.

- Stable designation of a chart or scene — **to be confirmed by the design system**.
- Designation of an object part in `@sentropic/scene` 0.1.0 — **to be confirmed by the design system**.

## 4. Cut rules

Use `live-talk` (`live-screen` or `browser`) or `recorded-video` (`video-file` or `browser`). Distribution is `meeting`, `private-link` or `public`. Use positive integer milliseconds for budgets and durations. Number steps per cut and shots per step consecutively from 1. Derive starts by summing preceding durations. Talks have no shots. Film steps advance by clock and have at least one shot each.

Positions are talk steps or film shots in playback order. Each step conveys at least one message. Every shot shows a visual. A film `conveys` applies at every shot of its step unless `shotIds` specifies a nonempty, duplicate-free subset of that step's shots. Forbid `shotIds` in talks. Use the earliest applicable position for first appearance.

Require `S.language` in `A.languages`. Shared text uses collections of closed `{lang, text}` records, unique by language, covering each cut that uses it. Tag step text, speech and captions with the cut language. Link every assertion to a shared claim.

Block publication on violations of §§1–4. Report IDs and positions from declared data, even when a cardinality also fails.

| Failure | Publication rule |
|---|---|
| Unsupported message | Every M needs a `backedByClaim` → `groundedIn` path. Every backing C needs a located, pinned E. Neither graph citations nor `evidence_refs` count. |
| Invalid motivation | Reject motivation roles on M, a wrong declared target or missing evidence on the role-bearing C itself. Reject any `hypothesis` conveyed in a film. Require `conveys.asQuestion` true for a live hypothesis. No external lookup is needed. |
| Unused evidence | Every E must be reachable from M via `backedByClaim` and `groundedIn`. Warn separately when E is linked but never cited in any cut. |
| `comm-message-unconveyed` | Reject a core message absent without a reasoned `omits` edge. |
| Invalid selection | Require at least one conveyed core message. Reject blank reasons, omissions of supporting or conveyed messages and cycles in `presupposes`. |
| Broken cut | Close conveyed messages recursively over backing claims, prerequisites, incoming caveats, terms and sources. Require equality with the cut's `conveys` set even for a declared omission. Prerequisites must first appear strictly earlier, terms and caveats no later than first use. |
| Contradictory cuts | Group delivered claims across and within cuts by canonical (subject key, predicate, scope, period), ignoring claim IDs. Reject different truth values, decimal values, value kinds or units. Unit symbols must match exactly, including case. Never convert units. |
| Time | Total step time plus question reserve must fit the budget. In films, shots must sum to their step duration, reserve must be zero and total duration must be within a required positive target ± tolerance. Reserve and tolerance are nonnegative integer milliseconds defaulting to zero. |
| Voice | Require voice and captions on every spoken film step. Each voice requires a step transcript and `O.language = S.language`. |
| Pace | Count whitespace-separated words. Per step require spoken words × 60,000 ≤ duration × listening rate and displayed words (including captions and credits) × 60,000 ≤ duration × reading rate. Also check each H's credits against its own duration. |
| Missing source or rights | Require §3 metadata, origin and coverage for every O and fallback. Check all applicable R, including those on P. Each must be `owned`, `licensed`, `consent-given` or `freely-reusable`, permit S's distribution and remain valid through `releaseDate`. Enforce licence and credit requirements below. |
| Missing meaning | Require each O to illustrate at least one M or C, with at least one conveyed at each position of use. Music, effects and generated media may illustrate only M. Reject their file digests as E. |
| Wrong rendition | A diagram's sole `targetsSubject` edge must name a view or document. Each 2D or 3D object must target an entity. Films must show the static result of an interactive element. |
| Figure mismatch | Each point must reference an illustrated quantity C grounded in the same E. Match measure (predicate), scope, period, unit and decimal value. At each selected point's position require C and E in `conveys`. The declared display includes value, unit, period and source together. |
| Missing fallback or part | Reject a missing still or a matching source digest outside the static 2D exception. Reject unknown selected, highlighted or bound parts, including point and subject bindings. |
| Stale variant | Reject a `shows` version or digest differing from the current O, even if only an outgoing edge attribute changed. |

Under **Missing source or rights**, reject a `freely-reusable` declaration without `licenceId`. For each applicable R with `creditRequired` true, require its exact `creditLine` in the visible `creditLines` list of at least one P or H **in that cut**. A credit in another cut cannot satisfy it.

Count shot credits also in the parent step’s reading total, counting each exact line only once in that total, and apply the generated-media meaning and evidence restrictions to generated fallback files as well, allowing illustration of an M even when it is factual.

Record three human reviews on S covering script fidelity, comprehension with sound off, and generated media (no real places, brands or people depicted and no names or figures in prompts). Require `pass` or reasoned `not-applicable` for each. A missing review or `fail` blocks release. Forbid `not-applicable` for sound off in every film and for generated media when any used O or its fallback is generated.

Require an **external owner receipt** per cut with owner, decision `approved`, cut ID and digest of `{profilePin, semanticsDigest, cutId, nodes, edges, outputDigest}`. Bind the exact template pin, `semantics.json` file digest and output file digest.

Include S with reviews and every node and edge reached recursively by following all outgoing edges from S, including framing, argument, units, steps, shots, objects and rights. Sort full records lexically by node ID and by (source, relation, target). Keep the receipt outside the graph. Any covered change invalidates approval.

## 5. Worked example — Where does the water go?

The example file belongs in `tests/fixtures/communication/water.json`, outside the profile directory. This invented exhibit uses namespace `water-exhibit`, English (`en`) and one audience of visitors at the default rates. Both cuts declare `public` distribution and release on 2026-05-01. Their review lists start empty pending human review.

Three D nodes refer to two pinned snapshots. B represents the `archimate@2` stakeholder “Exhibit audience”. In the path `M2 → backedByClaim → C7 → groundedIn → E3`, C7 carries `aboutSubject(role=serves-goal)` to the goal “Trace a fill”. The plan and model target one `manufactured@0.1.0` Item, the demonstration tank.

| Message | Claims and evidence |
|---|---|
| M1 core · Follow the outlet | C1, the tank has an inlet and a separate overflow pipe to a cup, from E1 (design sheet, section 1). M1 uses T, which defines overflow as water above tank capacity. |
| M2 core · The fill splits in two | C2 input 20 L, C3 retained 12 L, C4 overflow 8 L from E2 (trial CSV, row 2). C7, visitors asked to trace the fill, from E3 (visitor survey, question 1 results). M2 presupposes M1. |
| M3 supporting · Limit the result | C5, the design assumes zero losses, from E1. M3 qualifies M2. |
| M4 core · Empty the cup separately | C6, the cup detaches, from E1. |

C2–C4 are `illustrative` quantities for `tank-a`, scope `trial-a`, on 2026-04-01, with predicates `input`, `retained`, `overflow` and decimal strings `"20"`, `"12"`, `"8"` in `L`. The other claims are `reported` and true for that date and scope. C1, C5 and C6 use `tank-a` with `has-overflow-pipe`, `assumes-no-losses` and `has-detachable-cup`. C7 uses `visitors` and `requested-fill-trace`.

Both cuts reuse the static 2D plan (SVG, own fallback, M1–M2), 3D model (GLB, PNG still, M2–M4) and bar chart (JSON, C2–C4). Plan and model name `inlet`, `tank`, `outlet` and `cup`. One `fedBy` edge to E2 binds chart parts `input`, `retained` and `overflow` to C2, C3 and C4 respectively.

The film adds a recorded voice (WAV, M1–M3) with a segment selected on each step. The plan, model and still use `own-model`, the chart uses `own-data` and the voice uses `recorded`. All four objects have version 1.0.0, distinct source digests and English alternatives.

R1 declares ownership of the original models, stills and recording, with no credit required. R2 covers chart and data as `freely-reusable` under `CC-BY-4.0` with `creditRequired: true`. Both allow public use. Show “Trial A data (CC BY 4.0)” on the talk's ninth step and the film's last shot.

The `live-talk` on `live-screen` uses ten user-advanced steps of 15 s, budget 150 s, no reserve. The `recorded-video` on `video-file` uses nine clock steps of 10 s, target and budget 90 s, tolerance zero. It declares `omits` for M4 because emptying follows the trial.

Each row gives the visual and screen text throughout the step. Bracketed sources are visible citations and additional `conveys` targets. Use the narration verbatim for film captions. The chart text in U8 and U9 reads “Input 20 L, retained 12 L, overflow 8 L (2026-04-01) [E2]”.

| Unit | Conveys | Visual | Screen text | Film narration and shots (seconds) |
|---|---|---|---|---|
| U1 | M1, T | Plan | Overflow is water above tank capacity. [E1] | “Overflow is water above tank capacity.” 4 + 6 |
| U2 | M1, C1 | Plan inlet | Tank inlet [E1] | “Water enters here.” 10 |
| U3 | M1, C1 | Plan outlet | Outlet to cup [E1] | “The outlet leads to a separate cup.” 5 + 5 |
| U4 | M3, C5 | Model | No losses assumed [E1] | “This trial assumes no losses.” 10 |
| U5 | M2, C2, C7 | Plan inlet | Visitors asked to trace the fill. [E3] Input 20 L (2026-04-01) [E2] | “Visitors asked where the water goes. Twenty litres enter.” 4 + 6 |
| U6 | M2, C3 | Model tank | Retained 12 L (2026-04-01) [E2] | “Twelve litres stay in the tank.” 10 |
| U7 | M2, C4 | Model outlet | Overflow 8 L (2026-04-01) [E2] | “Eight litres reach the cup.” 6 + 4 |
| U8 | M2, C2–C4 | Chart | Chart text | “Twelve plus eight gives twenty litres.” 5 + 5 |
| U9 | M2, C2–C4 | Chart | Chart text | “The two amounts account for the whole fill.” 10 |
| U10 | M4, C6 | Model cup | Cup detaches. Empty separately. [E1] | Talk only |

The film crops the plan in U3, requests an outlet view in U7 and highlights `["retained"]` in U8. U9 has the most reading, with 11 chart words, 8 caption words and 6 credit words against a limit of 30.

Changing the retained point to 13 L fails the figure check and invalidates its old uses. Removing only the film credit fails rights for the film. For a cross-cut failure, give two supporting messages conflicting grounded quantities for the same second trial and select one per cut.

The 90-second film needs **24 cut-specific nodes** (1 cut, 9 steps, 14 shots). With the complete story and media it needs **59** (6 framing, 14 argument, 9 units, 4 objects, 2 rights records, 24 cut-specific). The talk adds U10, 1 cut and 10 steps for **71 total**. With 12 units and 25 objects including four scenes, the same film using three scenes still adds 24. A 28-step talk adds 29 and a 4-step, 6-shot short adds 11. Uses, parts and variants add no nodes.

## 6. Exclusions and evolution

| Omitted vocabulary | Reason |
|---|---|
| `RequestAnchor`, `Stakes`, `anchoredInRequest`, `declaresStakes` | Optional framing text suffices. |
| `ArgumentLine`, `includesMessage`, `supports`, `contrastsWith`, `synthesizes`, `supersedesClaim` | One ordered storyline. Backing and prerequisites suffice. Corrections create new snapshots. |
| `includesUnit`, `precedesUnit`, `usedInCut`, `derivesFrom` | Step order and ownership determine the walk. Cuts are peers. |
| `VisualTarget`, `RevealAct`, `hasReveal`, `declaresTarget`, `partOfTarget`, `actsOnTarget`, `targetsDomainSubject` | Named parts and use intent replace slide locations and reveal nodes. Keep `targetsSubject` on O. |
| `NarrationCue`, `spokenAs`, `synchronizedWith` | Step text and voice uses suffice. Synchronization belongs to playback. |
| `DecisionQuestion`, `OptionSet`, `DecisionOption`, `Recommendation`, `DecisionOutcome`, `ReviewPerspective` | A later decision partition needs option checks and a typed Track settlement reference. Track retains decision authority. |
| `motivatedBy`, `weighedAgainstStakes`, `answersQuestion`, `hasOption`, `optionBackedBy`, `optionContrastsWith`, `forQuestion`, `recommendsOption`, `resolvesQuestion`, `questionPresupposes`, `decisionUsesTerm`, `optionGroundedIn`, `decisionAboutSubject`, `reviewsTarget`, `reviewGroundedIn` | Require those decision types. |
| `styledByUiTheme`, `projectsThroughUiComponent`, `framedByUiLayout`, `accentedByUiToken`, `exposedAsUiResource`, `realizedBy`, `bindsVisualTarget`, `stagedInScene` | Separate UI and motion bridges would require registered foreign targets and co-review. A built-in domain cannot pin `ext.*`. |

Defer manual projection from manufactured plans until operation order, warnings and verification can be checked.

Pin each edition by exact version and semantic digest. Keep old snapshots readable under their pins. Use patch for documentation or presentation, minor for compatible extensions (including new kinds), major for removals, changed meaning or stronger requirements, even at 0.x. Reject unknown kinds under old pins. Require a pinned migration mapping for renames.

## 7. Implementation lots and first owner review

Cap each lot at 150 non-test lines, including declarations. The §5 instance is external test data. Run both cuts in each lot and change one fact per negative test.

| Lot | Estimated non-test lines | Deliverable and tests |
|---|---:|---|
| A | 145 | One loadable `profile.yaml` (13 types, 22 relations, citation policy), pinned `semantics.json` and external talk and 90-second film. Validate and normalize the template. Pass both cuts through `validateProfileExtraction` with unresolved D and no synthetic citations. Reject bad bounds, endpoints and digest drift. |
| B | 145 | Check IDs, attributes, ranks, evidence, local motivation, cut closure, order and agreement. Reject duplicate edges, invalid XOR or keys, missing proof, a filmed hypothesis, undeclared omissions, missing caveats, foreign claims, wrong shots and conflicting quantities. |
| C1 | 70 | Check clocks, budgets, pace, voice and captions. Accept 90 s. Reject 91 s, bad sums, manual film advance, excess text and missing or wrong-language voice or captions. |
| C2 | 150 | Check media, usage pins, rights and figures. Accept declared public domain without required credit. Drop an origin, meaning, still, licence ID or mandatory credit. Restrict voice consent, select an unknown part, change a binding alone and substitute 13 L. |

**The owner judges the presentation and 90-second film together after C2.** No lot needs a renderer. The design system separately verifies rendered figures, credits, highlights, stills, measured duration and synchronization.

### Follow-up work

- Before publication, resolve D through read-only adapters and enforce human reviews and external receipts.
- Defer requiring a path from every core message's motivation to the audience's stakeholder until the external model supplies traversable relationships.
- Before a successor, use `evaluateSemVerGate` with the full pinned parent document to compare nested records, collection items, enums, ranges, patterns and edge attributes. Check changes to profile rules separately.
