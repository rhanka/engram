# Compare two architecture states with Engram

Use the [draft profile](../profiles/togaf/0.1.0/README.md) for
`engram:togaf@0.1.0` to trace a requirement through a design to a chosen
implementation. This guide uses synthetic data from
[tests/fixtures/togaf/blocks.json](../tests/fixtures/togaf/blocks.json).
The YAML declares the native shapes and per-predicate bounds. The sections
below also describe the checks an author or reviewer must make across rows.

## Lookup inventory

Take two complete inventories. Use Plateau B (Initial state) as the baseline
and Plateau T (Planned state) as the target. In this example, every block is
an `ApplicationComponent` in the `application` domain.

| State | ID | Class | Lineage | Label | Contract or implementation reference |
|---|---|---|---|---|---|
| B | a0 | ABB | L1 | Lookup contract | Return the matching record for a supplied key. |
| B | s0 | SBB | L2 | Index module | module-17 |
| T | aF | ABB | L3 | Generic lookup | Find a value by key. |
| T | a1 | ABB | L1 | Lookup contract | Return the matching record for a supplied key. |
| T | s1 | SBB | L4 | Lookup module | module-28 |

The Architecture Continuum groups contracts (ABBs). The Solutions Continuum
groups implementations (SBBs). Both baseline blocks use Common Systems.
For T, group the same inventory by increasing specificity.

| Continuum | Foundation | Common Systems | Industry | Organization-specific |
|---|---|---|---|---|
| Architecture | Generic lookup `aF` | Lookup contract `a1` | — | — |
| Solutions | — | Lookup module `s1` | — | — |

Level describes reuse. It says nothing about maturity. The grid needs no
extra nodes. Each ABB has one `abbAt` edge and each SBB has one `sbbAt`
edge to the Plateau named by its `plateauId`.

## Link reviews

| State | Source | Predicate | Target | Status | Confidence | Score |
|---|---|---|---|---|---|---|
| B | s0 | realizes | a0 | validated | EXTRACTED | 0.97 |
| T | s1 | realizes | a1 | candidate | INFERRED | 0.62 |
| T | a1 | guides | s1 | validated | EXTRACTED | 1 |

The contract influenced the choice of module. That decision alone cannot
show that the module implements the contract. Record each direction separately.
A solution can realize several contracts across levels and domains.
Guidance requires equal levels by default. Set `allowCrossLevelGuidance`
to true on the model to also let a more specific contract guide reuse of
a more general solution. Preserve the setting with the snapshot.

In T, `a1 specializesAbb aF` refines the generic lookup. Both
`specializesAbb` and `specializesSbb` point from child to parent within
a class, kind and layer. Count levels from 0 to 3 in grid order. A child
may have multiple parents of equal or lower rank. Reject cycles, including
self-links. All links between blocks stay within one Plateau.

An ABB can also record which Capability it `supports`, which Requirement it
`satisfies` and which Principle it is `governedBy`. A Constraint points to
the ABB it `constrains`. Describe each need, decision rule or limit in its
own `statement`. Capability describes the enduring ability.

## Replacement decision

The owner approved Gap `g1` to replace `s0` with `s1` so lookup can continue
during index refresh. WorkPackage `w1` (Migrate lookup requests) `addresses`
this gap. A reviewer still needs to confirm closure.
Approving the replacement leaves the new realization provisional.

Set `baselineId` to B and `targetId` to T. Set `beforeSbbId` to `s0` and
`afterSbbId` to `s1`. Leave both ABB fields null. Each populated ID emits
one matching edge. Each null emits none. Check at most one block per side
across both classes, even though the YAML bounds each predicate separately.

| Gap kind | Before | After | Decision |
|---|---|---|---|
| add | absent | present | Introduce a block |
| remove | present | absent | Retire a block |
| change | present | present | Same class and lineage with a material difference |
| replace | present | present | Same class and different lineages with an explicit replacement decision |

The L1 contract also changed its incident links. Compare predicate,
direction and counterpart identity, using class and lineage for blocks.
Ignore membership, gap links, local IDs, labels and layout. Changes to kind,
layer, level, contract or implementation reference also count. Show review
changes separately. An explicit replacement accounts for both endpoints
so there is no separate suggested removal or addition for those blocks.

## Using private records

- Scope immutable, opaque IDs to the authorized tenant, dataset, model and
  ontology entry. Keep IDs unique across classes. Pin each read to a revision
  and snapshot. Keep workbook keys qualified by source binding separately.
- One source element represents at most one block per state across all
  occurrences. A role change in a later state requires an explicit new
  binding. Within each class, keep `(plateauId, lineageId)` unique. Match
  lineages only by durable owner key or explicit decision. Leave uncertain
  matches unresolved, even if labels coincide.
- For every new node and link, supply `source_file`, a file citation and
  resolvable private `evidence_refs`. Map stored `src` and `dst` to graph
  `source` and `target`. Keep review metadata separate from native fields.
  Record status and confidence (EXTRACTED, INFERRED or AMBIGUOUS) on each
  link. Optional scores are finite and range from 0 to 1. Preserve unknowns.
- Count distinct active targets per source and predicate. Candidate (default),
  validated and reference links count. Retain rejected and superseded links
  as history. Warn on an SBB with no active realization in its state
  (`togaf-realization-missing`).
  A candidate clears the warning. Confirm some coverage only with evidence
  and an undisputed validated or reference link. Full coverage needs owner
  review. Report an ABB as uncovered only when the authorized inventory is
  complete and no active solution exists. Treat missing data in partial views
  as unknown.

## Sources and scope

See the [chapter titles and release contract](../profiles/togaf/0.1.0/README.md).
Chapter numbers in TOGAF 9.1 and ArchiMate 3.2 are unverified.
Differences in definitions and chapter correspondence with the TOGAF Standard,
10th Edition are unverified.

TOGAF® and ArchiMate® are registered trademarks of The Open Group. Engram is
independent of The Open Group and has no affiliation, endorsement or certification from it.
