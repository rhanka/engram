# Communication profile 0.1.0

**Draft · `engram:communication@0.1.0` · admission family `ENG`.** One graph holds one storyline. A presentation and any number of films reference the same messages, claims, evidence, units and objects by ID. A cut can neither copy these nodes nor introduce claims. The owner must validate the first presentation and film together before publication.

## 1. Vocabulary

Use `lineage: engram`, `id: communication`, `version: "0.1.0"` and `metamodel_version: engram.metamodel/v1` for compatibility with the built-in registry and bundle checks. Omit `data_model` and foreign template dependencies. Pin the partition map alongside the template. **Framing** has rank 1, **argument** 2 and **delivery** 4. Reserve 3 for decisions. Every relation must satisfy `rank(source) ≥ rank(target)`.

For each of the 13 types use `prefix:hash` with the first 32 hex digits of SHA-256 over JCS of `["communication@0", namespace, type, key]`. Choose stable keys independent of wording, order, paths and versions. Scope step keys to the cut and shot keys to the step. Shared text uses a collection of closed `{lang, text}` records, one per language. Reject blank strings.

| Rank | Type (prefix) | Count | Required content unless marked optional |
|---|---|---|---|
| 1 | `CommunicationArtifact` (A) | 1 | Story title, purpose, languages, optional request and stakes |
| 1 | `Audience` (B) | 1+ | Audience label, positive reading and listening words per minute (defaults 180 and 145) |
| 1 | `GlossaryTerm` (T) | 0+ | Term and plain-language definition |
| 1 | `DomainSubjectRef` (D) | 0+ | Pinned external subject (§2) |
| 2 | `Message` (M) | 1+ | Statement, story order, priority `core` or `supporting`. At least one core message |
| 2 | `Claim` (C) | 1+ | Statement, subject key, predicate, scope, period, epistemic status (`reported`, `derived`, `hypothesis`, `illustrative`), one truth value or one quantity with unit |
| 2 | `EvidenceBinding` (E) | 1+ | Source URI, precise locator (row, page, section or query), SHA-256 of the cited revision |
| 4 | `Scenario` (S) | 1+ | Mode, support, supported language, distribution, release date, budget, optional question reserve, film target and tolerance, reviews |
| 4 | `DiscourseUnit` (U) | 1+ | Shared topic title |
| 4 | `DeliveryStep` (P) | 1+ | Sequence, planned duration, advance (`user` or `clock`), on-screen text, optional spoken text and captions in the cut language |
| 4 | `Shot` (H) | 0+ | Sequence within step and planned duration |
| 4 | `PresentationObject` (O) | 0+ | Versioned artefact (§3) |
| 4 | `RightsRecord` (R) | 0+ | Author's declarations (§3) |

The 22 relations use `out` per source and `in` per target, counted across each union. `1` means 1..1, `+` means 1..many and `*` means 0..many. Encode both bounds as `{min, max}` using `"many"` for infinity. Allow one edge per (source, relation, target).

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
| `aboutSubject` | M, C → D | * | * | Topic or motivation role (§2) |
| `forArtifact` | S → A | 1 | + | Common frame |
| `targetsAudience` | S → B | 1 | * | One intended audience |
| `omits` | S → M | * | * | Core message and reason |
| `hasStep` | S → P | + | 1 | Exclusive ownership |
| `usesUnit` | P → U | 1 | + | Unit order follows steps |
| `conveys` | P → M, C, T, E | + | * | Explicit delivery, definition or citation. Optional nonempty shot ID list restricts it to those shots of P |
| `hasShot` | P → H | * | 1 | Film only |
| `shows` | P, H → O | * | * | Talk step or film shot, including sound. One use (§3) |
| `illustrates` | O → M, C | + | * | Meaning |
| `fedBy` | O → E | * | * | Data with point bindings (§3) |
| `targetsSubject` | O → D | * | * | Represented subject, optionally restricted to named parts |
| `coveredBy` | O → R | + | + | All applicable declarations |

## 2. References and validation

Run `validateTemplateAgainstMetamodel` before loading and `validateProfileExtraction` for base shape, endpoints and counts. Check unique IDs, ranks and typed node and edge values against the pinned originals. Normalization omits relation attribute declarations. Graph citations and `evidence_refs` cannot replace `groundedIn`.

Metamodel `kind: ref` requires nonempty `targetTypes` naming local types or `alias:Type` under an exact `composed_lineage_pins` entry. Registry context checks imported types. This resolves no instance. Only `commit:` and `branch:` escape the extraction endpoint existence check.

Add a local leaf D and a read-only resolver. D carries a native pin `{id, version, contentDigest}`, document ID, snapshot digest, target kind (`entity`, `document` or `view`), target ID and, for entities, type. At binding, verify the exact pin, SHA-256 of the supplied JCS snapshot and unique typed lookup. Refuse missing, stale or ambiguous targets. Import no foreign nodes.

For motivation links require `getArchimateAuthority().registryPin` for `archimate@2` (`archimate`, `2.0.0`, native content digest). B may reference only `stakeholder`. On M or C check the role against the entity type. Allow `answers-driver` → `driver`, `serves-goal` → `goal`, `shows-outcome` → `outcome` and `offers-value` → `value`. Use `topic` for ordinary subjects. Assertions about audience motivation require evidence.

## 3. Artefacts and uses

Keep one current version per O. Each (ID, version) is immutable. Require a source file (URI, media type, SHA-256 of bytes), origin (source reference and one of `own-data`, `own-model`, `recorded`, `supplied`, `licensed`, `generated`), language, text alternative, meaning and rights links. Name parts and regions with stable local keys unique within O. Kinds are closed per edition.

| Kind | Additional rules |
|---|---|
| `chart`, `table` | Require a dataset or frozen query via `fedBy`. Each numeric point or cell on that edge names its part, claim ID, measure, scope, period, unit and independently supplied displayed value. Chart form is `plot` (one or more points) or `callout` (exactly one). |
| `diagram` | Reference exactly one existing Engram view or model document via `targetsSubject`. Never embed its graph. |
| `object-2d`, `object-3d` | Name parts, link the represented entity via `targetsSubject` and give scale and orientation when meaningful. For a 2D map record dated layers and credits. |
| `image`, `video-clip` | Name regions or clip segments as needed. Record capture or generation provenance. |
| `audio` | Role `voice`, `music` or `effect`. Voice uses the step transcript. Music and effects illustrate mood at message level. |
| `interactive` | Describe the action and static result. Use a fixed rendition in films. |

Provide a static fallback file with provenance for 2D and 3D objects, clips, interactive elements and animated visuals. It must work for reading, printing and reduced motion. A static 2D source may serve itself.

Each R declares holder, status (`owned`, `licensed`, `consent-given`, `consent-needed`, `refused`, `unknown`), allowed distributions and optional expiry, credit and proof reference. Include data, voices, fallback and component rights. A shot inherits every origin and the intersection of permissions across everything shown or played. Comparing author declarations gives no legal opinion.

Each `shows` edge pins the O version and SHA-256 over JCS of its attributes (including source digest) and outgoing bindings sorted by relation and target ID. The use may select or highlight a part, request a crop or named view and specify static or animated intent. Variants inherit data, rights and meaning, so omit `ObjectVariant`. Revalidate every use after a change.

Engram keeps object ID, version, digest, optional part name and intent. The design system owns geometry, rendering, camera, animation, playback timing and theme. `@sentropic/design-system-svelte` 0.75.1 accepts label/value pairs in `BarChart` and x/y pairs in `LineChart`. `@sentropic/scene` 0.1.0 exposes frame callbacks and geometric picking. Store no design-system identifier. The profile is valid without either convention below.

- Stable designation of a chart or scene — **to be confirmed by the design system**.
- Designation of an object part in `@sentropic/scene` 0.1.0 — **to be confirmed by the design system**.

## 4. Cut rules

Use `live-talk` (live screen or browser) or `recorded-video` (video file or browser). Distribution is `meeting`, `private-link` or `public`. Number steps per cut and shots per step consecutively from 1. Derive starts by summing preceding durations in positive integer milliseconds. Talks have no shots. Film steps advance by clock and have at least one shot each.

Positions are ordered talk steps or film shots. Each step conveys a message, by default throughout its shots. Each shot shows a visual. Store text cards, speech and subtitles on the step. Spoken film steps require voice uses and matching-language captions. Wording may vary. Authors link all assertions to shared claims.

Block publication on these failures. Report IDs and positions using declared data only, even when a cardinality also fails.

| Failure | Reject when |
|---|---|
| Unsupported message | A message has no path through a claim to evidence, or any backing claim lacks a located source. |
| Unused evidence | No message reaches E via `backedByClaim` and `groundedIn`. Warn separately when E is linked but never cited in any cut. |
| `comm-message-unconveyed` | A core message is absent from the cut and has no reasoned omission. Separately reject blank, non-core or simultaneously conveyed omissions. |
| Broken cut | Close conveyed messages recursively over backing claims, prerequisites, incoming caveats, terms and sources. Reject any difference from the actual `conveys` set, even for a declared omission. Prerequisites must first appear strictly earlier, terms and caveats no later than first use. |
| Contradictory cuts | Two delivered claims, even with different IDs, disagree for the same (subject key, predicate, scope, period). Compare across and within cuts. Each key allows one truth value or one exact decimal in one canonical unit. Reject conflicting kinds or units. |
| Time | Film shot durations do not sum to their step duration, or total step time plus question reserve exceeds budget. Film duration must be within target ± tolerance. Reserve and tolerance are nonnegative and default to zero. |
| Pace | In a step, whitespace-separated spoken words × 60,000 exceed duration × listening rate, or the same bound fails for displayed words including captions at the reading rate. |
| Missing source or rights | Any O (including an image or voice) lacks file metadata, origin or coverage, or any applicable R lacks an affirmative status (owned, licensed or consent given), excludes the distribution or expires before the release date. |
| Missing meaning | An O illustrates nothing, or none of its illustrated messages or claims is conveyed where used. |
| Figure mismatch | A point's claim is absent from `illustrates`, lacks `groundedIn` to the same E, or differs in measure (predicate), scope, period, unit or value. Require claim, unit, period and source at the same position as each figure. |
| Missing fallback or part | A required still is missing, a 3D fallback is the model itself, or a selected, highlighted or bound part is absent from the original. |
| Stale variant | Either pinned version or attribute digest differs from the current original. |

Record human reviews (pass, fail or justified inapplicability) of script fidelity, comprehension with sound off and absence of real places, brands or people in generated media. Require passing applicable reviews and owner approval of the exact outputs. A change invalidates approval.

## 5. Worked example — Where does the water go?

Invented public exhibit, English, one audience of visitors. The audience references the `archimate@2` stakeholder “Exhibit audience”. M2 serves the goal “Trace a fill”. The plan and model reference one `manufactured@0.1.0` Item, the demonstration tank. These are three D nodes in two pinned snapshots.

| Message | Claims and evidence |
|---|---|
| M1 core · Follow the outlet | C1, a separate pipe carries overflow to a cup, from E1 (design sheet, section 1). T defines overflow as water above tank capacity. |
| M2 core · The fill splits in two | C2 input 20 L, C3 retained 12 L, C4 overflow 8 L. All three are illustrative measurements of the tank in trial A on 2026-04-01, from E2 (trial CSV, row 2). M2 presupposes M1. |
| M3 supporting · Limit the result | C5, the design assumes zero losses, from E1. M3 qualifies M2. |
| M4 core · Empty the cup separately | C6, the cup detaches, from E1. |

Both cuts reuse the same 2D plan (SVG, self fallback, M1–M2), 3D model (GLB, PNG still, M2–M4) and chart (JSON, C2–C4). Plan and model name inlet, tank, outlet and cup. The chart binds each bar to E2. Its labels and values are input 20 L, retained 12 L and overflow 8 L. The film adds a recorded voice (WAV, M1–M3). All four have version 1.0.0, distinct source digests, English alternatives and one shared declaration of ownership allowing public use. The visuals use original models and data.

The presentation has one user-advanced step per slide plus a second step in U9 highlighting the model’s cup for M4, C6 and E1. Ten steps at 15 s fit 150 s. The film declares `omits` for M4 because emptying follows the trial. It has one 10 s step per unit. Cite each claim’s source alongside it. Use the voice throughout with matching captions.

| Unit | Both cuts convey | Talk action | Film narration and shots (seconds) |
|---|---|---|---|
| U1 | M1, T, C1 | Show the plan | “Overflow is water above tank capacity.” 4 + 6 |
| U2 | M1, C1 | Point to the plan’s inlet | “Water enters here.” 10 |
| U3 | M1, C1 | Trace the plan’s outlet | “The outlet leads to a separate cup.” 5 + 5 |
| U4 | M3, C5 | Show the model | “This trial assumes no losses.” 10 |
| U5 | M2, C2 | Mark the inlet on the plan | “Twenty litres enter.” 4 + 6 |
| U6 | M2, C3 | Point to the model’s tank | “Twelve litres stay in the tank.” 10 |
| U7 | M2, C4 | Highlight the model’s outlet | “Eight litres reach the cup.” 6 + 4 |
| U8 | M2, C2–C4 | Compare the chart bars | “Twelve plus eight accounts for all twenty litres.” 5 + 5 |
| U9 | M2, C2–C4 | Return to the chart | “The two amounts account for the whole fill.” 10 |

The film uses the same visuals, cropping the plan in U3, requesting an outlet view in U7 and highlighting the retained bar in U8. Its 14 shots meet the 90 s target and budget. Showing 13 L for C3 fails the chart check. Selecting rival claims of 12 L and 13 L retained for the same trial in different cuts fails the contradiction check.

The film needs **24 cut-specific nodes** (1 cut, 9 steps, 14 shots). Including the shared story and media gives 56 (6 framing, 12 argument, 9 units, 4 objects, 1 rights record, 24 cut-specific). The talk adds 11 for 67 total. With a library of 12 units and 25 objects including four scenes, the same film using three scenes still adds 24. A 28-step talk adds 29 and a 4-step, 6-shot short adds 11. Uses, parts and variants add no nodes.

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

## 7. Implementation lots

Each row is one future lot, capped at 150 non-test lines including declarations and assets. Split before exceeding the cap. Use the public fixture in §5 and change one fact per negative test.

| Lot | Estimated lines | Deliverable and tests |
|---|---:|---|
| 1 | 115 | Frame and argument declarations. Accept localized terms, refuse open records. |
| 2 | 125 | Delivery and media declarations. Cover all nine kinds and reject an unknown one. |
| 3 | 115 | Relations and ranks. Check both bounds, wrong endpoints and an upward edge. |
| 4 | 130 | Load and pin the draft. Preserve authored edge declarations and reject digest drift. |
| 5 | 120 | Check instance attributes and IDs. Reject missing values, duplicate keys and dangling refs. |
| 6 | 130 | Resolve subjects. Exercise all five motivation targets, swapped types, stale model and missing part entity. |
| 7 | 120 | Check grounding and agreement. Remove evidence, orphan a source, select rival claims for the same trial in different cuts. |
| 8 | 125 | Walk cuts. Accept a reasoned omission, drop each dependency in turn and insert a foreign claim. |
| 9 | 110 | Check clocks and voice. Accept 90 s, reject 91 s, bad shot sum, manual advance and missing captions. |
| 10 | 130 | Check files and rights. Remove image origin, refuse voice consent and restrict one use to a meeting. |
| 11 | 120 | Check points and variants. Substitute 13 L, remove meaning or still, misspell a part, change the source. |
| 12 | 105 | Integrate both cuts, reviews and version checks. Refuse stale approval and a breaking minor. |

No lot needs a renderer. The design system must separately verify rendered figures, highlighted parts, stills, measured duration and voice synchronization in the two outputs.
