# Communication profile 0.1.0

**Draft · `engram:communication@0.1.0` · admission family `ENG`.** The profile contains only types, relations, constraints and checks. Each external instance graph holds one storyline. A presentation and any number of films select the same messages, claims, evidence, units and objects by ID. A cut cannot copy them or introduce claims. The owner must judge the first presentation and film together before publication.

This specification amends the unpublished draft in place. There is no migration. §8 lists the changes, the corresponding example data and the acceptance cases for implementation.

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
| 4 | `DeliveryStep` (P) | 1+ | document | Sequence, duration, advance (`user` or `clock`), on-screen text, optional speech, captions, direction, quantity states, credit lines and borrowed text keys (§4) |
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
| `groundedIn` | C → E | * | + | At least one source except for an illustrative quantity (§2) |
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
| `shows` | P, H → O | * | * | Visual on talk step or film shot, audio on step. Pin and framing per use (§3) |
| `illustrates` | O → M, C | + | * | Meaning. Bind physical parts to a quantity C with `parts` (§3) |
| `fedBy` | O → E | * | * | Nonempty collection `points` (§3) |
| `targetsSubject` | O → D | * | * | Represented subject, optionally restricted to named parts |
| `coveredBy` | O, P → R | * | + | Required on every O and for borrowed step text. `covers` lists covered components (§3) |

## 2. References and validation

Run `validateTemplateAgainstMetamodel` before `normalizeOntologyProfile`, then `validateProfileExtraction` for base shape, endpoints, citations and cardinalities. Normalization drops relation attribute declarations. The profile validator reads the pinned template via `getAuthoredOntologyProfile` to check node and edge attributes, closed records and local references. It enforces IDs, uniqueness, ranks, type counts and conditional rules for claims, kinds and modes. Reject blank strings. Apply `*key` to keys, language tags, `quantity.unit` and `fedBy.points[].unit`. Diagnose the field path and leading or trailing whitespace separately from a wrong type. Never trim to make a match.

Write every digest as `sha256:` followed by 64 lowercase hex digits. Hash file bytes directly and structured inputs as UTF-8 RFC 8785 JCS. Only at the native `Pin` boundary convert bare hex with `fromInternalDigest` on input and `toInternalDigest` on output.

Require exactly one of `truthValue` and `quantity`. If present, `quantity` requires both value and unit. Declare decimal values on claims and points as `kind: string` with pattern `^-?[0-9]+$|^-?[0-9]+[.][0-9]+$`. Apply `canonDecimal(value, true)` before `compareDecimal`. Reject invalid inputs.

**Quantity provenance.** Put every quantity the explanation depends on in a shared C, including a physical limit or a height with its reference level stated in `statement`. Use the existing `epistemicStatus`. Only a quantity marked `illustrative` may lack `groundedIn`. An author may document an invention in E. The citation never upgrades its status. Keep at least one grounded backing C per M, and always ground motivation claims and chart or table points. A drawn dimension, a unit conversion by a renderer or a frame of animation supplies no evidence.

Use canonical subject, predicate and scope keys throughout the story. Require lowercase ASCII alphanumeric words joined by single hyphens (`tank-a`, never `tank_a`). Dates are valid ISO `YYYY-MM-DD` strings. A period is one date or two dates separated by `/` with the end strictly later. Reject partial dates and noncanonical keys.

Metamodel `kind: ref` requires nonempty `targetTypes` naming local types or `alias:Type` under an exact `composed_lineage_pins` entry. Registry context checks imported types. This resolves no instance. Only `commit:` and `branch:` escape the base endpoint check. Require local endpoints here.

D is a local leaf with profile pin `{id, version, contentDigest}`, document ID, JCS snapshot digest, target kind (`entity`, `document` or `view`), target ID and, for entities, type. Both `archimate@2` and `manufactured@0.1.0` are draft. Later, a read-only adapter per profile must verify the pin and supplied snapshot digest and find exactly one target matching that ID, kind and type in that document. Import no foreign nodes.

Check declared D fields locally for stakeholder and motivation links. Require `getArchimateAuthority().registryPin` (`archimate`, `2.0.0`, exact content digest) and an entity. B references only `stakeholder`. A message expresses motivation through a backing C whose `aboutSubject` role matches `answers-driver` → `driver`, `serves-goal` → `goal`, `shows-outcome` → `outcome`, `offers-value` → `value` or `respects-constraint` → `constraint`.

## 3. Artefacts and uses

Keep one current version per O per snapshot. Each (ID, version) is immutable. Older versions remain in historical snapshots. Require a source file, language, text alternative, meaning and rights links. Give parts and regions stable keys unique within O. The nine kinds are closed per edition. Restrict `form` to charts, `role` to audio, `layers` to 2D objects, `scale` and `orientation` to 2D and 3D objects, and `action` and `staticResult` to interactive objects.

For every file, including a fallback, require URI, media type, byte digest, origin reference and origin kind (`own-data`, `own-model`, `recorded`, `supplied`, `licensed`, `generated`). For file URIs and `E.sourceUri` accept HTTP(S) with a host or a relative reference without authority. Require a path with at least one nonempty segment other than `.` or `..`. Reject network paths (`//host/file`), bare roots, query-only and fragment-only references. Reject whitespace, control characters and backslashes in locations, including paths that normalize to an empty path or root. Reject outer whitespace on media types. Record capture details for recordings and service, terms reference and prompt for any generation.

| Kind | Additional rules |
|---|---|
| `chart`, `table` | Require a dataset or frozen query via `fedBy`. Bind each numeric point or cell once in `fedBy.points` with part, claim ID, measure, scope, period, unit and independently supplied display value. Chart form is `plot` (one or more points) or `callout` (exactly one overall). |
| `diagram` | Reference exactly one existing Engram view or model document via `targetsSubject`. Never embed its graph. |
| `object-2d`, `object-3d` | Name parts, link the represented entity via `targetsSubject` and give source scale and orientation when meaningful. Optional 2D `layers` list `{component, source, date, credit}`. Use a valid ISO date and a distinct nonreserved key in O's `components` for each layer. |
| `image`, `video-clip` | Name regions or clip segments as needed. |
| `audio` | Role `voice`, `music` or `effect`. Voice uses the step transcript. Audio and clips may name segments as parts. Playback sets their timing. |
| `interactive` | Describe the action and static result. Use a fixed rendition in films. |

Declare `sourceAnimated` on visuals only. Provide a static fallback file for reading, printing and reduced motion for `object-2d`, `object-3d`, clips, interactive elements and any visual animated at source or in a use. Only a static `object-2d` used exclusively as a still with no `shows.projection` may reuse its own source. Declare the fallback as AVIF, BMP, JPEG, PNG, SVG, TIFF, ICO or WebP and supply a still rendition in that format. The validator checks the declared media type. Inspect the output for embedded animation, including in SVG, WebP and AVIF.

Each R declares holder, status, allowed distributions and boolean `creditRequired`, with optional expiry and proof reference. Status is `owned`, `licensed`, `consent-given`, `freely-reusable`, `consent-needed`, `refused` or `unknown`. For `freely-reusable` require `licenceId` identifying the open licence or public-domain designation (e.g. `CC-BY-4.0` or `PDM-1.0`). When credit is mandatory require a nonblank `creditLine`. These are author declarations only. The check gives no legal opinion.

Reserve `source` and `fallback` in `PresentationObject.components`. Always include `source`, including for a voice recording, and include `fallback` whenever the object provides a fallback file. At least one `RightsRecord` must cover each required key. Choose the other component keys freely for data, models, textures, layers and other material. On P, store captions as inline text and list quoted text and translated captions by key in `borrowed`. Use distinct keys within each `components`, `borrowed` and `coveredBy.covers` list. For each O or P the union of its nonempty `coveredBy.covers` lists must equal its component or borrowed keys. Each H inherits P's audio and text. Take the union of origins and intersection of permissions for everything shown or played, including inherited uses.

Each `shows` edge pins the O version and the digest of `{version, attributes, outgoingBindings}`. Put all O attributes except version in `attributes`, including the source digest. Include **every** outgoing O edge as `{relation, targetId, attributes}`, sorted lexically by (relation, targetId). Include all edge attributes, using `{}` when absent. Preserve list order inside attributes.

### Part binding

Resolve every part as **(O.id, O.version, part key)**. On an outgoing O edge the source supplies the first two terms. On `shows` use the target ID and pinned version. Resolve only against that version's `parts`. A translated label, array index or key on a different object cannot identify a part.

Bind each quantity depicted by a 2D or 3D part to its C via `illustrates`. Require `parts`, a nonempty list of distinct local keys, on every such O → quantity edge and forbid it elsewhere. Find the corresponding chart or table points by exact equality of **C.id** with `fedBy.points[].claimId`. Each point already names its own part on its versioned O. This join can associate several physical parts with one point and one part with several quantities, even across cuts. A physical quantity need not have a chart point.

### Framing

On a visual `shows`, `visibleParts` lists exactly the identifiable parts (default all). On a chart or table, do not draw omitted parts. On a physical object, hide them or leave them out of frame and confirm this in output review. `selection` identifies the target within it (default all visible) and `highlight` adds emphasis (default none). Require an explicit target when `visibleParts` omits any named part. Each supplied list is nonempty and duplicate-free. Check `highlight ⊆ selection ⊆ visibleParts ⊆ O.parts`. An unselected visible part supplies context. Retain optional visual `intent` (`static` or `animated`). Audio keeps segment selection only. Remove the free-form `crop` and `view` fields.

The source author declares `O.orientation`. The cut author decides which view the audience must see. Omission of `shows.projection` preserves the source orientation. Allow this key only on a 2D or 3D object with declared orientation. Every supplied projection requests a change, independent of the source orientation text. Use one of `plan`, `front-section`, `side-section`, `front`, `side` or `perspective` on each affected use, including continuing shots. Never overwrite the source to describe a use. Check the actual projection and visible parts in output review, including stills. A different set of source bytes needs its own origin, digest and rights.

### Rendering boundary

Engram fixes identity, meaning, evidence, rights, duration and the states and parts the audience must understand. The renderer chooses geometry, camera, section plane, layout, theme, controls, playback, easing and motion effects within those requirements. These choices can vary by device without changing the assertion. It may neither invent a quantity nor silently substitute a view.

Stable part lookup in a scene and label-independent chart selection are **to be confirmed by the design system**. Current scene groups lack addressable part keys and chart selection uses labels. The graph remains valid without a renderer. At rendering time require an unambiguous mapping for each required triple or report the rendition unsupported. Store no renderer identifier and assume no proposed API.

## 4. Cut rules

Use `live-talk` (`live-screen` or `browser`) or `recorded-video` (`video-file` or `browser`). Distribution is `meeting`, `private-link` or `public`. Use positive integer milliseconds for budgets and durations. Number steps per cut and shots per step consecutively from 1. Derive starts by summing preceding durations. Talks have no shots. Film steps advance by clock and have at least one shot each.

Positions are talk steps or film shots in playback order. Each step conveys at least one message. Every shot shows a visual. A film `conveys` applies at every shot of its step unless `shotIds` specifies a nonempty, duplicate-free subset of that step's shots. Forbid `shotIds` in talks. Use the earliest applicable position for first appearance.

### Language and channels

Require `S.language` in `A.languages`. Use nonempty collections of closed `{lang, text}` records for shared text (including `A.title`, `O.alternative`) and each of the four channels below. Require nonblank text and distinct tags drawn from `A.languages` within each collection. For each use select the exact cut tag. Fail if it is missing from any required or supplied channel or shared text in use. Never fill a gap from another language, another channel or an automatic translation. Omit an optional channel entirely when unused.

| Field on P | Scope for the entire step, across all its shots |
|---|---|
| `text` (required) | Literal words for the screen. Count for reading. |
| `speech` | Words to speak. Count for listening. |
| `captions` | Literal subtitle text, even when identical to speech. Count for reading. |
| `direction` | Instructions to the presenter or renderer. Never display, speak, subtitle or count them. |

Link every assertion to a shared claim. Direction cannot supply content, override structured fields or stand in for a visible credit. Keep exact credit lines separate. Apply borrowing rules to all language versions used.

### State sequence

Use one optional ordered collection `P.states` of closed records `{atMs, claimIds, transition?}`. Collect the quantity claims conveyed by P that have a §3 part binding on a 2D or 3D object shown during P. Require a nonempty sequence exactly when this set is nonempty. Each snapshot chooses from this set exactly one current C per (subject key, predicate). Quantities without a conveyed binding have no defined visual state. The script may also announce a later total for that measure. Only the chosen C describes the current state. Without states there is no quantitative state to animate. Chart points keep their independent figure check.

1. Use integer offsets in milliseconds. Start at `atMs = 0`, then increase strictly up to and including `P.duration`. Use **story time in the step**, independent of trial dates, recording time or how long a speaker waits. A shot includes its start and excludes its end, except that the final endpoint belongs to the last shot. Never restart at a shot change. The next step supplies its own start, with no implicit carry or interpolation.
2. Give each snapshot a nonempty list of distinct local C references in `claimIds`. Take value, unit and status from C alone. Keep the unit of each measure constant throughout the sequence. Scope and period identify the observation, including distinct stages on one day. A time offset cannot excuse contradictory claims. Each chosen C and all its E must be conveyed throughout P and each position must show an object binding that C. A frame may hide part of the system while its state continues.
3. Forbid `transition` on the first snapshot. Require it on **each destination**. With `cut`, hold the preceding values until that instant. With `interpolate`, intermediate values of changing quantities are **illustrative**, even between two sourced observations. Compare endpoint values using `canonDecimal(value, true)` and `compareDecimal`. A changing quantity keeps the same set of bound parts on each object. Require `intent: animated` on each use with a visible part bound to a changing quantity during any part of the open interval. Interpolate all quantities together by the same fraction between endpoints, preserving constant values and balances. The renderer chooses the easing with a monotone fraction in [0, 1]. Never infer intermediate measurements or rates. Hold the last values to the end. Reduced motion may use stills of the declared states.

### Publication checks

Block publication on violations of §§1–4. Report IDs and positions from declared data, even when a cardinality also fails.

| Failure | Publication rule |
|---|---|
| Unsupported message | Every M needs a `backedByClaim` → `groundedIn` path to a located, pinned E. Neither graph citations nor `evidence_refs` count. |
| Quantity provenance | Apply §2 to every C. Reject any unsourced C except an illustrative quantity. Preserve the status through bindings, states and figures. Require visible disclosure of inventions and interpolation as described below. |
| Invalid motivation | Reject motivation roles on M, a wrong declared target or missing evidence on the role-bearing C itself. Reject any `hypothesis` conveyed in a film. Require `conveys.asQuestion` true for a live hypothesis. No external lookup is needed. |
| Unused evidence | Every E must be reachable from M via `backedByClaim` and `groundedIn`. Warn separately when E is linked but never cited in any cut. |
| `comm-message-unconveyed` | Reject a core message absent without a reasoned `omits` edge. |
| Invalid selection | Require at least one conveyed core message. Reject blank reasons, omissions of supporting or conveyed messages and cycles in `presupposes`. |
| Broken cut | Close conveyed messages recursively over backing claims, prerequisites, incoming caveats, terms and sources. Require equality with the cut's `conveys` set even for a declared omission. Prerequisites must first appear strictly earlier, terms and caveats no later than first use. |
| Contradictory cuts | Group delivered claims across and within cuts by canonical (subject key, predicate, scope, period), ignoring claim IDs. Reject different truth values, decimal values, value kinds or units. Unit symbols must match exactly, including case. Equal values may have distinct epistemic statuses, which each claim retains. Never convert units. |
| Time | Total step time plus question reserve must fit the budget. In films, shots must sum to their step duration, reserve must be zero and total duration must be within a required positive target ± tolerance. Reserve and tolerance are nonnegative integer milliseconds defaulting to zero. |
| Language and channels | Apply exact tag selection independently to the four channels and shared text. Reject missing, blank, duplicate or undeclared entries. |
| Voice | Require voice and captions on every spoken film step. Each voice requires a step transcript and `O.language = S.language`. |
| Pace | Count whitespace-separated words in the selected language only. Per step require spoken words × 60,000 ≤ duration × listening rate and displayed words (including disclosures, captions and credits) × 60,000 ≤ duration × reading rate. Also check each H's credits against its own duration. |
| State sequence | Enforce the snapshot set, step clock, initial state, quantity and unit continuity, position coverage, transition and intent rules above. |
| Missing source or rights | Require §3 metadata, origin and coverage for every O and fallback. Check all applicable R, including those on P. Each must be `owned`, `licensed`, `consent-given` or `freely-reusable`, permit S's distribution and remain valid through `releaseDate`. Enforce licence and credit requirements below. |
| Missing meaning | Require each O to illustrate at least one M or C, with at least one conveyed at each position of use. Music, effects and generated media may illustrate only M. Reject their file digests as E. |
| Wrong rendition | Enforce §3 kind restrictions and distinct layer components. A diagram's sole `targetsSubject` edge must name a view or document. Each 2D or 3D object must target an entity. Films must show the static result of an interactive element. |
| Part binding | Apply §3 to both ends of the join. Require declared keys on the pinned objects and the same C for a correspondence. Never join on measure name, value or label. |
| Framing | Check the target, visible set, emphasis and projection against the pinned O and its kind (§3). |
| Figure mismatch | Each point must reference an illustrated quantity C grounded in the same E. Match measure (predicate), scope, period, unit and decimal value. At each visible point's position require C and E in `conveys`, including context outside the selection. The declared display includes value, unit, period and source together, with visible disclosure for illustrative figures. |
| Missing fallback or part | Reject a missing still or a matching source digest outside the static 2D exception. Reject unknown selected, highlighted or bound parts, including point and subject bindings. |
| Stale variant | Reject a `shows` version or digest differing from the current O, even if only an outgoing edge attribute changed. |

Under **Missing source or rights**, reject a `freely-reusable` declaration without `licenceId`. For each applicable R with `creditRequired` true, require its exact `creditLine` in the visible `creditLines` list of at least one P or H **in that cut**. A credit in another cut cannot satisfy it.

Count shot credits also in the parent step’s reading total, counting each exact line only once in that total, and apply the generated-media meaning and evidence restrictions to generated fallback files as well, allowing illustration of an M even when it is factual.

Flag each step conveying an illustrative C or interpolating between states for **script fidelity** review. Its selected `text` must identify the illustration and distinguish invented values from any sourced observations. Neither words nor graphics may present inventions or intermediate values as measured. Reviewers check the wording, separation of instructions, actual view and fidelity of the output to the declared parts and states. The graph can identify the steps and check declarations. It cannot interpret prose or inspect pixels.

Record three human reviews on S covering script fidelity, comprehension with sound off, and generated media (no real places, brands or people depicted and no names or figures in prompts). Require `pass` or reasoned `not-applicable` for each. A missing review or `fail` blocks release. Forbid `not-applicable` for script fidelity when disclosure is required or any projection is supplied, for sound off in every film and for generated media when any used O or its fallback is generated.

Require an **external owner receipt** per cut with owner, decision `approved`, cut ID and digest of `{profilePin, semanticsDigest, cutId, nodes, edges, outputDigest}`. Bind the exact template pin, `semantics.json` file digest and output file digest.

Include S with reviews and every node and edge reached recursively by following all outgoing edges from S, including framing, argument, units, steps, shots, objects and rights. Sort full records lexically by node ID and by (source, relation, target). Keep the receipt outside the graph. Any covered change invalidates approval.

## 5. Shared storyline — Where does the water go?

The example belongs in `tests/fixtures/communication/water.json`, outside the profile directory. §8 specifies the corrections to that fixture. This invented exhibit uses namespace `water-exhibit`, one audience of visitors at the default rates and `A.languages = ["en","fr"]`. The titles are “Where does the water go?” and “Où va l’eau ?”. Both cuts select `en`, declare `public` distribution and release on 2026-05-01. Their review lists start empty pending human review.

Three D nodes refer to two pinned snapshots. B represents the `archimate@2` stakeholder “Exhibit audience”. In the path `M2 → backedByClaim → C7 → groundedIn → E3`, C7 carries `aboutSubject(role=serves-goal)` to the goal “Trace a fill”. The plan and model target one `manufactured@0.1.0` Item, the demonstration tank.

| Message | Claims and evidence |
|---|---|
| M1 core · Follow the outlet | C1, the tank has an inlet and a separate overflow pipe to a cup, from E1 (design sheet, section 1). M1 uses T, which defines overflow as water above tank capacity. |
| M2 core · The fill splits in two | C2 input 20 L, C3 retained 12 L, C4 overflow 8 L from E2 (trial CSV, row 2). C7, visitors asked to trace the fill, from E3 (visitor survey, question 1 results). C8–C15 supply the invented limits and stages (§8). M2 presupposes M1. |
| M3 supporting · Limit the result | C5, the design assumes zero losses, from E1. M3 qualifies M2. |
| M4 core · Empty the cup separately | C6, the cup detaches, from E1. C16–C17 describe its invented contents before and after emptying (§8). |

C2–C4 are `illustrative` quantities for `tank-a`, scope `trial-a`, on 2026-04-01, with predicates `input`, `retained`, `overflow` and decimal strings `"20"`, `"12"`, `"8"` in `L`. E2 documents only those invented totals. C1, C5, C6 and C7 are `reported` and true for that date and scope. C1, C5 and C6 use `tank-a` with `has-overflow-pipe`, `assumes-no-losses` and `has-detachable-cup`. C7 uses `visitors` and `requested-fill-trace`.

Both cuts reuse the 2D plan (SVG, distinct SVG still, M1–M2), 3D model (GLB, PNG still, M2–M4) and bar chart (JSON, C2–C4). Plan and model name `inlet`, `tank`, `outlet` and `cup`. One `fedBy` edge to E2 binds chart parts `input`, `retained` and `overflow` to C2, C3 and C4 respectively.

The film adds a recorded voice (WAV, M1–M3) with a segment selected on each step. The plan, model and stills use `own-model`, the chart uses `own-data` and the voice uses `recorded`. All four objects have distinct source digests and English alternatives.

R1 declares ownership of the original models, stills, recording and caption translation, with no credit required. R2 covers chart and data as `freely-reusable` under `CC-BY-4.0` with `creditRequired: true`. Both allow public use. Show “Trial A data (CC BY 4.0)” on the talk's ninth step and the film's last shot.

The `live-talk` on `live-screen` uses ten user-advanced steps of 15 s, budget 150 s, no reserve. The `recorded-video` on `video-file` uses nine clock steps of 10 s, target and budget 90 s, tolerance zero. It declares `omits` for M4 because emptying follows the trial.

The film adds **24 cut-specific nodes** (1 cut, 9 steps, 14 shots). With the complete storyline and media it needs **69** (6 framing, 24 argument including all 17 claims, 9 units, 4 objects, 2 rights records, 24 cut-specific). The talk adds U10, 1 cut and 10 steps for **81 total**. Uses, parts and snapshots add no nodes. With 12 units and 25 objects including four scenes, the same film using three scenes still adds 24. A 28-step talk adds 29 and a 4-step, 6-shot short adds 11.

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

From first publication, pin each edition by exact version and semantic digest. Keep old snapshots readable under their pins. Use patch for documentation or presentation, minor for compatible extensions (including new kinds), major for removals, changed meaning or stronger requirements, even at 0.x. Reject unknown kinds under old pins. Require a pinned migration mapping for renames.

## 7. Implementation lots and first owner review

Cap each lot at 150 non-test lines, including declarations. The instance in §§5 and 8 is external test data. Run both cuts in each lot and change one fact per negative test.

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

## 8. Amendment to draft 0.1.0

### Exact changes

Keep **13 types and 22 relations**. The table lists changes to four types and four relations. IDs, ranks and endpoint types stay the same. Refresh the template and semantics pins when implementing the draft.

| Declaration | Change | Check using it |
|---|---|---|
| `Claim` | Apply `*key` to `quantity.unit`. Reuse `epistemicStatus` for invented quantities. | Quantity provenance, State sequence, Contradictory cuts |
| `EvidenceBinding` | Tighten `sourceUri`. | Location (§3) |
| `DeliveryStep` | Add optional localized `direction` and optional `states[]` with integer `atMs`, `claimIds[]` (refs to Claim) and conditional `transition` (`cut` or `interpolate`). Keep `text`, `speech` and `captions`. | Language and channels, Pace, State sequence |
| `PresentationObject` | Tighten file `uri` and `mediaType`, kind restrictions and layer key uniqueness. Reserve `orientation` for the source. | Location, Wrong rendition, Missing fallback or part, Framing |
| `groundedIn` | Out 0..many with the §2 exception only. In stays 1..many. | Quantity provenance, Unsupported message |
| `illustrates` | Add conditional `parts[]` of keys. | Part binding, State sequence, Stale variant |
| `shows` | Remove `crop` and `view`. Add optional `visibleParts[]` of keys and `projection` (closed view family). Use `selection` as target. | Framing, State sequence, Missing fallback or part |
| `fedBy` | Apply `*key` to `points[].unit`. Keep the existing point and claim references. | Figure mismatch, Part binding |

Add **Quantity provenance**, **Part binding**, **State sequence**, **Language and channels** and **Framing**. Revise key and location validation, **Unsupported message** (exception per C only), **Wrong rendition**, **Missing fallback or part**, **Figure mismatch** (all visible points), **Pace** and the **script fidelity** requirement on `Scenario.reviews`. The shape of `Scenario` stays unchanged. Reuse `conveys` for state coverage and keep existing checks for contradictions across IDs, voice, credits, rights and pins.

### Corrected water example

Use §5 with the following data. Short names stand for the actual IDs. The quantities, narrative offsets and view choices are invented for this example. No trial time series was measured.

**Shared quantities.** Add these `backedByClaim` targets with `subjectKey = tank-a`, `period = 2026-04-01`, `epistemicStatus = illustrative` and **no** `groundedIn` edge. Each listed value belongs to its own C in the order shown. E1 and E2 supply no dimensions or intermediate readings.

| Message | Claims | Scope | Predicates and decimal values |
|---|---|---|---|
| M2 | C8, C9 | `trial-a` | `capacity` = `"12"` L up to overflow, `outlet-height` = `"0.30"` m from the inside bottom of the tank to the lower lip of the outlet |
| M2 | C10–C12 | `trial-a-empty` | `input`, `retained`, `overflow` = `"0"`, `"0"`, `"0"` L |
| M2 | C13–C15 | `trial-a-threshold` | `input`, `retained`, `overflow` = `"12"`, `"12"`, `"0"` L |
| M4 | C16 | `before-emptying` | `cup-contents` = `"8"` L |
| M4 | C17 | `after-emptying` | `cup-contents` = `"0"` L. C4 still records 8 L of cumulative overflow. |

**Part bindings.** Give plan and model version `1.1.0` for their changed outgoing bindings. Keep chart and voice at `1.0.0`. On **each** of plan and model add one `illustrates` edge per listed C with the indicated `parts`. Only the model also binds C16 and C17 to `["cup"]`.

| Physical `parts` | Claim targets | Matching point on chart via E2 |
|---|---|---|
| `["inlet"]` | C2, C10, C13 | `input` via C2 |
| `["tank"]` | C3, C8, C11, C14 | `retained` via C3 |
| `["outlet"]` | C9 | None |
| `["outlet","cup"]` | C4, C12, C15 | `overflow` via C4 |

For example, `(model, 1.1.0, cup)` and `(chart, 1.0.0, overflow)` share C4. The 12 L capacity has no chart point even though the retained total is also 12 L.

**Uses.** Keep `plan.orientation = "Top view"`. Set `projection = "front-section"` on every plan use to show the outlet and its relation to the tank. Supply a separate front-section still with its own file digest and R1 coverage. Keep the model upright. Recompute the affected `shows` pins. In both film shots of U3 and both of U7, set `selection = ["outlet"]` and `visibleParts = ["tank","outlet","cup"]`. Both U8 shots highlight `["retained"]` with all three points visible. Elsewhere show all named parts and select the part named in the script table when specified.

**States in the two cuts.** Each entry below expands to one `{atMs, claimIds}` snapshot. Add `transition: "interpolate"` to each second entry. Include C8 and C9 in **every** snapshot of U4–U7. On P, `conveys` includes the union of these C, their E and the targets in the script table throughout the step. U numbers identify the corresponding step in each cut.

| Step | At 0 ms | Next snapshot | Result |
|---|---|---|---|
| U1–U3 | C2–C4 | — | Preview the overflow before restarting empty. Capacity and outlet height are undefined here. |
| U4 | C10–C12 | — | Start the trial empty. |
| U5 | C10–C12 | 9000 ms · C13–C15 | Input reaches 12 L. The announced 20 L is the eventual total. |
| U6 | C13–C15 | — | Hold the water at the outlet lip. |
| U7 | C13–C15 | 6000 ms · C2–C4 | Retain 12 L while input reaches 20 L and overflow reaches 8 L. |
| U8–U9 | — | — | Show the three static chart points. Omit `states`. |
| U10 (talk) | C16 | 6000 ms · C17 | Empty the detached cup. Other quantities are undefined here. Use `selection = visibleParts = ["cup"]`. |

Use `intent: animated` on the talk visuals in U5, U7 and U10, both film shots of U5 and the first of U7. The film fills from 40 to 49 s across the cut at 44 s, holds through 60 s and overflows from 60 to 66 s. At 66 s the next shot opens on the result. The talk can wait on each final state. Neither cut asserts a flow rate.

**Script.** Each row supplies the English `text` of both steps and the film's `speech`. Store the same words separately in film `captions`. Brackets add visible E citations and `conveys` targets. The talk omits speech and captions. In U8 and U9 use the literal line “Illustration. Input 20 L, retained 12 L, overflow 8 L (2026-04-01) [E2]”.

| Unit | Additional targets | Visual and target | Screen text | Film speech and shot lengths (s) |
|---|---|---|---|---|
| U1 | M1, T | Plan | Overflow is water above tank capacity. [E1] Illustration of the result. [E2] | “Overflow is water above tank capacity.” 4 + 6 |
| U2 | M1, C1 | Plan inlet | Tank inlet [E1]. Illustration [E2]. | “Water enters here.” 10 |
| U3 | M1, C1 | Plan outlet | Outlet to cup [E1]. Illustration [E2]. | “The outlet leads to a separate cup.” 5 + 5 |
| U4 | M3, C5 | Model | No losses assumed [E1]. Illustration. The tank starts empty. Capacity 12 L. Outlet lip 0.30 m above the tank floor. | “This trial assumes no losses.” 10 |
| U5 | M2, C2, C7 | Plan inlet | Visitors asked to trace the fill. [E3] Total input 20 L (2026-04-01) [E2]. Illustration with interpolated filling. | “Visitors asked where the water goes. Final input totals twenty litres.” 4 + 6 |
| U6 | M2, C3 | Model tank | Illustration. Retained 12 L (2026-04-01) [E2] | “Twelve litres stay in the tank.” 10 |
| U7 | M2 | Model outlet | Illustration with interpolated overflow. Overflow 8 L (2026-04-01) [E2] | “Eight litres reach the cup.” 6 + 4 |
| U8 | M2, C2–C4 | Chart | Chart line above | “Twelve plus eight gives twenty litres.” 5 + 5 |
| U9 | M2, C2–C4 | Chart | Chart line above | “The two amounts account for the whole fill.” 10 |
| U10 | M4, C6 | Model cup | The cup detaches for separate emptying [E1]. Illustration. Its contents fall from 8 L to 0 L. | Talk only |

Film U5 has two `{lang, text}` records per channel. Direction applies to both shots. List `captions-fr` in this P's `borrowed` and cover it with `coveredBy` to R1. Keep the §5 credit in `creditLines` alone. Film U9 counts 12 screen words, 8 caption words and 6 credit words, within the 30-word limit.

| Channel | English (`en`) | French (`fr`) |
|---|---|---|
| `text` | U5 screen line above | Les visiteurs demandent de suivre le remplissage. [E3] Entrée totale de 20 L (2026-04-01) [E2]. Illustration avec remplissage interpolé. |
| `speech` | U5 speech above | Les visiteurs demandent où va l’eau. Total final : vingt litres. |
| `captions` | U5 speech above | Les visiteurs demandent où va l’eau. Total final : vingt litres. |
| `direction` | Keep the inlet visible across the cut. | Garder l’entrée visible au changement de plan. |

E2 describes fictional trial totals. The illustration disclosure applies to those totals as well as to the intervening states. P rights coverage applies to the whole step, including borrowed material in all its language entries.

### Acceptance cases

Expect both corrected cuts to pass the declaration checks at 150 s and 90 s. Publication still awaits the reviews and receipts. Translate the chart labels and reorder its points with refreshed pins. Both cup bindings still resolve to C4. A long direction or unused translation leaves the pace unchanged. Two valid rights records may cover the same key. An optional still on the voice passes with its own metadata, component and coverage.

Make each change independently, refreshing dependent pins unless testing staleness. Report the affected ID, field and position where applicable.

| Change | Expected refusal |
|---|---|
| Replace `cup` with the label `Gobelet` in the model's C4 binding, omit `parts` or repeat a key | Part binding. The physical keys must resolve once each. |
| Keep a version 1.0.0 plan use, or change only an outgoing binding and keep the previous digest | Stale variant. Repin each affected use. |
| Mark C9 `reported` without evidence, or remove C5's only source | Quantity provenance. C5 also leaves M3 unsupported. |
| Drop C4's link to E2 while retaining its point, or change the retained point to 13 L | Figure mismatch. An illustrative chart point still requires its matching source. |
| Set either unit field to `" L "`, or change only a point's `L` to `l` | Reject outer whitespace at the offending path, or Figure mismatch for the case change. |
| Assign C13 the scope `trial-a` | Contradictory cuts. C13 and C2 have different IDs but the same subject, predicate, scope and period with 12 and 20 L. |
| Omit U5 states, start at 1 ms, repeat 0 or end at 10001 ms in the film | State sequence. Missing initial state, unordered offsets or step overrun. |
| Drop C15 from U5's second snapshot, use a boolean C, change C13 to mL, remove the model's C4 edge or restrict a required U5 state claim to one shot | State sequence. Incomplete, nonnumeric, incompatible, unbound or uncovered state. |
| Omit the destination transition, even in a variant with two grounded observations, or make the second U5 shot static during interpolation | State sequence. No inferred interpolation and no restart at 44 s. |
| Delete the English entry of any supplied U5 channel, duplicate a tag or supply only `fr` captions | Language and channels. No fallback. Removing all captions on this spoken film step also fails Voice. |
| Add five English screen words to film U9 or drop only the film credit | Pace (31 > 30) or Missing source or rights in that film. |
| Hide the selected outlet, highlight an unselected cup, omit the target of a restricted frame or use the former `crop` field | Framing or closed-record failure. |
| Declare a projection on the voice, drop the plan's source orientation or reuse its source as its still | Framing or Missing fallback or part. |
| Mark script fidelity `not-applicable` in either cut | Publication review. Both cuts use a projection and require disclosure. |
| Use `//host/file`, `#row` or `/` as a file or evidence location, or prefix the fallback media type with a space | Location or media type validation. |
| Reuse a layer component, put layers on a model or give a table a chart form | Wrong rendition. |
| Add a voice fallback without its reserved key, or cover a key twice with one refusing record | Missing source or rights. All applicable permissions must hold. |

| Omit a visible point's C or E outside the selection | Figure mismatch. Visible context has the same evidence requirements. |
| Bind parts on a nonphysical object or to a boolean claim | Part binding. |
| Leave a boolean illustrative C, a derived or hypothesis C, or every C backing an M without evidence | Quantity provenance or Unsupported message. |
| Add a first transition, duplicate a measure, decrease or fractionalize an offset, add states to U8/U9 or move a changing binding to another part | State sequence. |
| Supply an undeclared tag, blank text or shared text missing the cut language | Language and channels. |
| Supply visible parts, highlight, intent or source animation on audio, projection on chart, diagram or image, former view, or empty or duplicate framing lists | Framing or closed-record failure. |
| Use `.`, `..`, `a/..`, `?query`, `ftp://host/file`, `https://example.invalid`, whitespace, controls or backslashes in a location, or outer whitespace in a source media type | Location or media type validation. |
| Supply role, scale, orientation, action or staticResult on a kind that disallows it | Wrong rendition. |

In **output review**, refuse a front section under the default top view, a hidden required cup, an animated fallback, direction printed as copy, a reset at 44 s, or interpolated litres presented as readings. These failures require inspection even when the graph passes.
