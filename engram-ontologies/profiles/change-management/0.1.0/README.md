# Engram change-management profile 0.1.0

`sentropic.engram.change-management` (`engram:change-management@0.1.0`, native
id `change-management`) is a **draft** definition profile for organisational
change management expressed in `engram.data-model/0.1.0`. It mirrors the
structure of the manufactured profile: inline enums, `node_types` with `key`
and typed attributes, and `relation_types` with explicit `cardinality`
`{out, in}` bounds. The edition manifest pins the profile, this README,
the Engram project config and all 14 public method mappings under `mappings/`.

## Scope

The core models four concerns: the target structure (`ArchitectureState`,
`ArchitectureDimension`, `ArchitectureStateDimension`, `DimensionAlignment`,
`TargetBehavior`, `Objective`), delivery and governance (`ChangeInitiative`,
`Phase`, `Milestone`, `Intervention`, `Artefact`, `Role`, `RoleAssignment`,
`Actor`, `MethodProfile`), human and cohort dynamics (`StakeholderGroup`,
`GroupInitiativeImpact`, `GroupStateInterval`, `Barrier`, `DrivingForce`,
`IndividualStateMeasure`), and the value and evidence
layer (`ReadinessMetric`, `Risk`, `Benefit`, `Evidence`).

Per-cohort change state lives on the reified `GroupInitiativeImpact` link and
its `GroupStateInterval` history rows, never as a bare current value on
`StakeholderGroup`, so one cohort can be institutionalised for one initiative
and disrupted by another at the same time. Architecture identity is split the
same way: `ArchitectureDimension` is the reusable definition and
`ArchitectureStateDimension` scores it inside one state, giving baseline and
target a real join key for gap analysis.

**Neutrality, as redefined for this profile:** no trademarks and no
single-method-only terms in the core. Genuinely shared vocabulary uses
generic paraphrase and is documented here with provenance; single-method
values (named coalition roles, named canvas artefacts, named win milestones)
live in the private extensions and in the public mappings, never in
`profile.yaml`. Method stage sequences, rubrics, weights, thresholds,
templates and questionnaires are never shipped as core data. The profile
models what can be represented; usage policies belong to applications (see
Representation boundaries).

Provenance of shared core vocabularies (derived paraphrases, not copied
scales):

| Vocabulary | Provenance | Ordering note |
|---|---|---|
| `dimensionKind` | Architecture concerns recurring across several published frameworks, rewritten in generic words | List order carries no sequence |
| `cohortLifecycleState` | Shared cohort-state spine paraphrased from several transition models | No global sequence enforced; intervals record the states that occurred |
| `changeScope` | Generic scope labels for a dimension definition; optional (`nullable`) | Absence records no classification |
| `stance` | Generic engagement levels from unaware to advocating | Levels describe a recorded stance, not a required progression |
| `individualStateDimension` | Derived shared vocabulary spanning several individual-change models; widened beyond any single five-element spine by separating `automaticHabit` (automaticity before and during performance) from `reinforcementSustainment` (reinforcement after adoption) | Values listed alphabetically; the schema enforces no order and no progression |
| `interventionFunction` | The nine function labels of the open Behaviour Change Wheel taxonomy (CC BY; see Licences) | Labels name functions, not a sequence |
| `phaseKind` | Generic delivery-phase labels; `mobiliseCoalition` names coalition-forming work in neutral words | No episodic order is enforced by the schema |

## Conventions

- Enum values are `lowerCamelCase`; unit values carry their range
  (`ratio01`, `likert15`, `percentage100`, `netScoreM100P100`).
- Ratios and 1–5 scores use `decimal(6,4)`; percentages `decimal(7,4)`;
  money and effort `decimal(18,4)`; raw values `decimal(38,10)`.
  Instants use `timestamptz`; calendar days use `date`.
- Range limits (0–1 ratios, 1–5 ordinals, 0–100 percentages) are **not**
  expressible in attribute types. The per-attribute range table below states
  them; they are loader and semantics obligations, not claims made by
  `profile.yaml` types.
- The core defines no threshold rule and no sample-size floor. `sampleSize`
  on `IndividualStateMeasure`, `ReadinessMetric` and `Evidence` simply
  represents the count behind a value, and `groupGranularity` simply records
  granularity (`individual`, `team`, `organisationUnit`, `jobRoleCohort`,
  `externalPartner`). Whether any application aggregates, floors or compares
  such values is that application's policy, recorded outside the core.
  Normalizing an ordinal raw score to 0–1 is arithmetic only and does not
  make it interval-scale; comparisons stay within one instrument.
- `unique` pairs: `ArchitectureStateDimension` by `(stateId, dimensionId)`,
  `GroupInitiativeImpact` by `(initiativeId, groupId)`,
  `RoleAssignment` by `(initiativeId, actorId, roleId, activeFrom)`, and
  `Phase` by `(initiativeId, sequenceOrder)` where a sequence is present
  (rows with a null `sequenceOrder` are treated as distinct).
- Consistency rules for rows that carry redundant links: when
  `IndividualStateMeasure.groupImpactId` is present, its `groupId` equals
  that impact's `groupId`; when `Intervention.phaseId` is present, the
  phase's `initiativeId` equals the intervention's `initiativeId`.
  A metric's linked intervention belongs to the same initiative as the metric.
  A dimension alignment and its linked state share the same initiative
  when both record one. For `congruenceAlignment`, `effectDirection` can
  be omitted.
- `currencyCode` values are ISO 4217 three-letter codes by convention.
- `Role` rows are catalogue definitions (a catalogue may hold several rows
  of one `roleKind` with different `authorityScope`, so `Role` declares no
  `unique` pair); `RoleAssignment` rows are the per-initiative records.
  `Actor.label` is a display label as supplied by the owning application;
  the profile sets no naming rule for labels or identifiers.
- `citation_policy` is copied from the manufactured profile
  (`minimum_granularity: file`, `require_source_file: true`) as inherited
  metadata; it does not require a `sourceRef` on every type. Only
  `IndividualStateMeasure`, `ReadinessMetric` and `Evidence` carry the
  nullable `sourceRef` string, for rows that carry a file-level citation.
  There is no profile-global evidence requirement in this draft: evidence
  linkage is required by semantics for measures, metrics, barriers,
  benefits, milestones, alignments and state intervals only. `hardening`
  statuses describe record trust and must not be conflated with lifecycle
  states.

## Lifecycle states

Allowed transitions (semantics obligations; attribute types cannot express
them). Entry guards (baseline captured, sponsor assigned, groups linked)
belong on transitions, not on creation, so a triggered or purely diagnostic
initiative is representable with null targets.

Initiative (`initiativeLifecycleState`):

| From | May move to |
|---|---|
| `triggered` | `diagnosing`, `planningMobilising`, `cancelled` |
| `diagnosing` | `triggered` (scoping rejects the mandate), `strategizing`, `paused`, `cancelled`, `failedOrRolledBack` |
| `strategizing` | `diagnosing`, `planningMobilising`, `paused`, `cancelled`, `failedOrRolledBack` |
| `planningMobilising` | `strategizing`, `executingTransitioning`, `paused`, `cancelled`, `failedOrRolledBack` |
| `executingTransitioning` | `reinforcingAnchoring`, `paused`, `cancelled`, `failedOrRolledBack` |
| `reinforcingAnchoring` | `sustainedTransferred`, `paused`, `cancelled`, `failedOrRolledBack` |
| `paused` | the state recorded in `pausedFromState` only; `pausedFromState` is required while paused and cleared on resume |
| `sustainedTransferred`, `cancelled`, `failedOrRolledBack` | terminal (`sustainedTransferred` is terminal for an episodic initiative; continuous improvement starts a new initiative rather than looping the same row) |

Adaptation is not a state but a re-planning transition inside
`executingTransitioning`; `failedOrRolledBack` is distinct from executive
`cancelled`. The core defines no rollup from sub-initiatives: a parent
initiative (`subInitiativeOf` points from child to parent, and the hierarchy
is acyclic) records its own lifecycle state independently.

Cohort (`cohortLifecycleState`, per group-impact interval):

| From | May move to |
|---|---|
| `stableBaseline` | `disrupted`, `inTransition`, `committed`, `exited` |
| `disrupted` | `inTransition`, `committed`, `exited` |
| `inTransition` | `committed`, `practising`, `regressed`, `exited` |
| `committed` | `practising`, `regressed`, `exited` |
| `practising` | `proficientAdopted`, `regressed`, `exited` |
| `proficientAdopted` | `practising` (skill decay without full regression), `institutionalised`, `regressed`, `exited` |
| `institutionalised` | `regressed`, `exited` |
| `regressed` | `disrupted`, `inTransition`, `committed`, `exited` |
| `exited` | terminal for the interval (a later interval may open) |

Interval rules: `validFrom <= validTo` where both are present; intervals of
one group-impact do not overlap; at most one open interval (`validTo` null)
per group-impact in a consistent dataset. No global sequence beyond these
transitions is enforced by the core.

Status enums:

| Enum | Allowed moves |
|---|---|
| `executionStatus` | `draft` → `planned`, `cancelled`; `planned` → `active`, `blocked`, `cancelled`; `active` → `blocked`, `completed`, `cancelled`; `blocked` → `active`, `cancelled`; `completed`, `cancelled` terminal |
| `milestoneStatus` | `scheduled` → `atRisk`, `achieved`, `missed`, `deferred`; `atRisk` → `achieved`, `missed`, `deferred`; `deferred` → `scheduled`, `atRisk`, `achieved`, `missed`; `achieved`, `missed` terminal |
| `approvalStatus` | `draft` → `inReview`; `inReview` → `approved`, `draft`; `approved` → `superseded`, `archived`; `superseded` → `archived`; `archived` terminal |
| `barrierStatus` | `identified` → `diagnosed`, `escalated`; `diagnosed` → `mitigationActive`, `acceptedResidual`, `escalated`; `mitigationActive` → `resolved`, `acceptedResidual`, `escalated`; `escalated` → `mitigationActive`, `acceptedResidual`; `resolved`, `acceptedResidual` terminal for the row |
| `riskStatus` | `identified` → `mitigating`, `realised`, `closed`; `mitigating` → `realised`, `closed`; `realised` → `closed`; `closed` terminal |
| `verificationStatus` | `projected` → `partiallyObserved`, `verified`, `shortfallConfirmed`; `partiallyObserved` → `verified`, `shortfallConfirmed`; `verified`, `shortfallConfirmed` terminal |

Structural rules: `hasSubGroup` and `subInitiativeOf` hierarchies are
acyclic. Where `Phase.executionSemantics` is `sequential`, `sequenceOrder`
is present on the initiative's phases; other orderings are carried by
`precedesPhase` edges. `ArchitectureState.plateauOrder` records the order
within the state row's initiative. Initiatives with different orders for a
plateau use separate state rows. `pivotedFrom` records a pivot between
interventions in the same initiative and is acyclic.

## Attribute ranges

Per-attribute ranges and scales (loader and semantics obligations):

| Attribute | Range / scale |
|---|---|
| `ArchitectureStateDimension.maturityScore` | ratio 0..1 |
| `DimensionAlignment.score` | ordinal 1..5; instrument defined by the owning extension |
| `Barrier.severityScore`, `Barrier.controllabilityScore` | ratio 0..1 |
| `DrivingForce.weightScore` | ratio weight 0..1 |
| `TargetBehavior.criticalityWeight` | ratio weight 0..1; instrument defined by the owning extension |
| `RoleAssignment.effectivenessScore` | ordinal 1..5; instrument defined by the owning extension |
| `Risk.probability` | ratio 0..1 |
| `Risk.impactScore` | ordinal 1..5 |
| `Risk.exposureScore` | nominal ranking 0..5 (probability × impact); no cardinal meaning |
| `IndividualStateMeasure.normalizedScore` | ratio 0..1; `rawScore` lies inside `rawScaleMin`..`rawScaleMax` where present |
| `Role.expectedTimeCommitmentPct`, `ReadinessMetric.sampleCoveragePct`, `Benefit.peopleDependencyPct` | percentage 0..100 |
| `Evidence.significanceLevel` | ratio 0..1 |
| Counts and orders (`headcount`, `sampleSize`, `sequenceOrder`, `plateauOrder`) | integer ≥ 0 |
| Money and effort (`budgetAmount`, `directCost`, `effortHours`) | decimal ≥ 0 |

## Metric units

Each `metricKind` has exactly one allowed `(unitCode, polarity)` pair;
off-table combinations are forbidden by semantics. Benefit values may only be
summed within one currency and one unit. `throughputVariance` values use the
square of the throughput base unit named on the owning `ArchitectureState`.
The nullable `ReadinessMetric.thresholdMinValue` and `thresholdMaxValue`
fields record the bounds of a supplied `targetBand`.
`metricOfIntervention` links a measurement to its intervention.
`aimsAtMetric` links an intervention to a metric it intends to affect.

| metricKind | unitCode | polarity | scale |
|---|---|---|---|
| `organisationalReadiness` | `ratio01` | `higherIsBetter` | ratio |
| `sponsorshipEffectiveness` | `likert15` | `higherIsBetter` | ordinal |
| `communicationReach` | `percentage100` | `higherIsBetter` | ratio |
| `trainingCompletion` | `percentage100` | `higherIsBetter` | ratio |
| `proficiency` | `likert15` | `higherIsBetter` | ordinal |
| `adoption` | `percentage100` | `higherIsBetter` | ratio |
| `timeToAdoption` | `durationDays` | `lowerIsBetter` | ratio |
| `behaviouralCompliance` | `percentage100` | `higherIsBetter` | ratio |
| `workaroundRate` | `percentage100` | `lowerIsBetter` | ratio |
| `operationalThroughput` | `ratePerDay` | `higherIsBetter` | ratio |
| `throughputVariance` | `varianceSquared` | `targetBand` | ratio |
| `sentimentNetScore` | `netScoreM100P100` | `higherIsBetter` | interval |
| `saturationLoad` | `ratio01` | `lowerIsBetter` | ratio |
| `volunteerParticipation` | `percentage100` | `higherIsBetter` | ratio |

`Risk.exposureScore` is a ranking score only; multiplying a probability by an
ordinal impact carries no cardinal meaning. Scores without a defined
instrument (`effectivenessScore`, alignment `score`, `criticalityWeight`)
store values whose instrument is defined by the owning method extension.

## Competency questions

Verdicts are for the core alone, with the data discipline stated in the
reason. Values inside questions (14 days, 90%, 60% and similar) are
illustrative application parameters: the core represents the dated, typed
measures such rules would compare and defines no threshold rule of its own.
`Yes` means the core represents everything the question needs; `Partial`
means a named sub-clause still lacks schema or unit support; `No` means the
core alone cannot answer it.

| ID | Question (shortened) | Answerable by core |
|---|---|---|
| CQ01 | Cohorts below readiness threshold shortly before go-live, with planned interventions | Yes — fresh dated measures with a consistent `groupImpactId`; any comparison rule sits with the using application |
| CQ02 | Earliest failing dimension and downstream-targeted interventions | No — needs a method-extension order and threshold rule |
| CQ03 | High-impact cohorts missing expected senders for personal interventions | Yes — `Intervention.initiativeId` scopes unphased interventions; deliverer and audience links plus impact severity |
| CQ04 | Portfolio saturation collisions above a load threshold | No — counts and the `saturationLoad` metric are representable; the derivation and load threshold are application policy |
| CQ05 | High-severity diagnosed barriers with no addressing intervention | Yes — anti-join over `addressesBarrier` |
| CQ06 | Transformational gaps addressed only by transactional interventions | Partial — dimension pairing plus `targetsDimension` works where `ArchitectureDimension.changeScope` is recorded; null-scope dimensions cannot be classified |
| CQ07 | Changed dimensions with unassessed linked dimensions | Yes — `gapStatus` per state-dimension separates not-assessed from no-gap; alignment rows may carry `stateId`/`initiativeId` scope |
| CQ08 | Benefits at risk from adoption shortfall | Partial — percentage adoption/compliance metrics and `Benefit` measure/behaviour links support the percentage branch; `proficiency` is ordinal `likert15`, so a percentage shortfall is not computable on it |
| CQ09 | Expected transition dip versus regression after go-live | Yes — state-at-time from intervals plus throughput series in a matching `throughputUnit` |
| CQ10 | Divisions without a healthy sponsor assignment | No — health is per assignment, not per group |
| CQ11 | Friction barriers treated only with training or broadcast | Yes — barrier to intervention traversal |
| CQ12 | Experiment efficacy and pivot rate across sprints | Partial — pivot rate is countable from `pivotedFromInterventionId`; experiment efficacy attribution needs experiment semantics beyond core association |
| CQ13 | Training completion without workplace proficiency | Partial — `Barrier.observedAt` dates barriers and `ReadinessMetric.interventionId` scopes metrics; `proficiency` is ordinal `likert15`, making a `< 60%` comparison unit-incompatible |
| CQ14 | Volunteer density per impacted group | Yes — distinct `Actor` rows filtered to `actorKind = person` over dated `headcount` |
| CQ15 | Gates achieved on weak or missing evidence | Yes — `gateAssessesMetric` and `gateAssessesStateMeasure` define the set |
| CQ16 | Loss-carrying cohorts stuck without support interventions | Partial — interval duration, identity-loss barriers and initiative-scoped support interventions are representable; closing-ritual interventions are approximated by `interventionKind`, with dedicated kinds extension-scoped |
| CQ17 | Long efforts without early wins and decaying sentiment | No — win tagging is extension-scoped, not a core milestone kind |
| CQ18 | Imminent handovers lacking approved plan, owner or reinforcement | Yes — direct artefact link, owner assignment and measures; `plannedCloseDate` serves as handover proxy |
| CQ19 | Risks escalated from unresolved structural barriers | Yes — traversal works; exposure stays a ranking score |
| CQ20 | Cross-method lift per effort hour | No — confounded by cohort, baseline and instrument differences; `effortHours` may be absent |

## Representation boundaries (no usage policy)

This profile models what can be represented and sets no usage policy: no
minimum sample size or cohort floor, no threshold or boundary rule, and no
rule restricting which roles or actors may be recorded. The core vocabulary
represents granularity (`groupGranularity` includes `individual` alongside
team, unit, cohort and partner values), the count behind a value
(`sampleSize` on measures, metrics and evidence), and people and roles
(`Actor`, `roleKind`, `RoleAssignment`) without prescribing their use.
Privacy handling, aggregation floors, access rules and threshold rules,
where an organisation requires them, belong to the application using this
profile and are recorded outside the core.

## Licences and trademarks

Open material keeps its own terms and must be attributed per artefact,
with licence and version named wherever derived material is redistributed:

- Michie S. et al., "The behaviour change wheel: A new method for characterising
  and designing behaviour change interventions", *Implementation Science*
  6:42 (2011). [Article](https://doi.org/10.1186/1748-5908-6-42)
  [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/)
- Behaviour Change Intervention Ontology (BCIO), Michie S. et al. —
  CC BY 4.0, https://creativecommons.org/licenses/by/4.0/
- Technique-taxonomy terms are separate from both and must not be described
  as CC BY wholesale.
- Behavioural Insights Team EAST reports are freely published under their
  per-report terms (no 2024 revision is asserted here).
- The Lean Change canvas found in review is CC BY-SA 4.0,
  https://creativecommons.org/licenses/by-sa/4.0/ : derived canvas templates
  inherit ShareAlike and must not be silently relicensed.

Verified trademark symbols only: ADKAR®, Prosci®, ACMP®, CCMP®, ITIL®
(PeopleCert), PMI® and PMBOK®. Symbols for the PCT model, the CMI body of
knowledge and Bridges offerings were not verified and are therefore omitted
everywhere in this draft, as is any Kotter mark. Method names appear in the
public mappings for nominative identification only.

## Method extensions

Each mapping in `mappings/` carries concept names, a one-sentence description
in our own words, the core target and a match kind
(`exact`, `narrower`, `broader`, `approximate`, `none`) — nothing more.
Proprietary methods name a private extension by lineage id
`sentropic.engram.change-management-ext-<method>` at version `0.1.0`
(`engram:change-management-ext-<method>@0.1.0`), in the same referencing
style as other engram editions (`sentropic.engram.<slug>` lineage id,
`<id>@<version>` canonical reference and digest pins). The catalogue's
`optionalPacks` list identifies 11 private skeletons by repository and path
and pins each to this public edition. The mappings for the behavioural
frameworks, Kübler-Ross corporate curve and Lewin are self-contained.
Factual corrections from review are applied in the
mappings (four-aspect governance model, Lewin attribution caveat,
Kubler-Ross entries restricted to the seven-state corporate curve, ACMP second edition of 26 August 2025, ITIL guides from
2020, eight current performance domains, unsourced names removed).
