# Engram TOGAF profile 0.1.0

Use `engram.togaf/0.1.0` to compare what an architecture requires with the
solutions selected for two states. Start with a native inventory. A diagram
is optional. This draft supplies the [declaration](profile.yaml). The
[authoring guide](../../../docs/togaf-profile.md) walks through a synthetic
replacement and separates the declared bounds from the review rules.

## Reading the inventory

An Architecture Building Block (ABB) describes required behavior in a
`contract`. A Solution Building Block (SBB) identifies the chosen design,
configuration or procedure with `implementationRef`. A choice can be planned.
One source element can play only one of these roles on a given Plateau.
Keep separate identities for a contract and the solution that implements it.

A Plateau identifies a state. Choose which state is the baseline and which
is the target for each comparison. Give every block its own ID in each
state. Reuse its lineage only when the owner confirms continuity.

| Question | Follow this link |
|---|---|
| Which contracts does a solution implement? | SBB → `realizes` → ABB |
| Which choice did a contract influence? | ABB → `guides` → SBB |
| Which need does a contract meet? | ABB → `satisfies` → Requirement |
| Which work addresses a difference? | WorkPackage → `addresses` → Gap |

Only active `guides` links receive guidance level checks. Prefer guidance
between blocks at the same level. Under the default
`policy.guidancePolicy` of `"prefer-same-level"` in [semantics.json](semantics.json),
a more specific ABB can guide a more general SBB. The link receives a
`togaf-guidance-cross-level` warning and validation can succeed. An active
link from a more general ABB to a more specific SBB fails with
`togaf-level-inversion`.
A release using `"same-level-only"` refuses either difference with that code.
The release bundle digest pins the policy.

Both blocks can stand alone. A solution lacking an active realization
calls for a review. A candidate link clears that warning but leaves coverage
unconfirmed. Record a file citation and private evidence for every fact.
Keep instances, source material, bindings, reviews and results private.

Version 0.1.0 never exports ABB/SBB labels. The 0.2.0 exchange and lift
work will add opt-in label export.

## Release contract

The native ID is `togaf`, the schema profile is `togaf/0.1.0` and the
registry coordinate is `engram:togaf@0.1.0`. The native document uses
`engram.data-model/0.1.0` and English labels. Views are separate assets.

Parse, validate and normalize `profile.yaml`. Register the exact
`togaf@0.1.0` reference in namespace `engram` with its `profile_hash`
and no base reference. Rebuild `engram.profile-bundle/0.1.0` on load
with `bundleProfileCanonical` and check `verifyProfileBundle`, the native
pin and bundle digest. The pack omits `bundle.json`.

The release loader must also verify the manifest digest and each member's
raw hash. Bind private models to both native and manifest digests.
Use exact `0.MINOR.PATCH` versions with safe integers without leading zeroes.
Exclude ranges, tags and suffixes. This format currently admits only `0.1.0`.
Preserve released bytes. Even a patch needs explicit version admission,
an exact predecessor, a compatibility decision and a migration plan.

## Interpretation and attribution

In *TOGAF Version 9.1*, “Content Metamodel” and “Building Blocks” inform
the two roles. “Enterprise Continuum” informs reuse levels. “Gap Analysis”
and “Architecture Principles” inform comparison and design guidance.

The *ArchiMate 3.2 Specification* supplies the context vocabulary.
“Strategy Elements” informs Capability. “Motivation Elements” informs
Requirement, Principle and Constraint. “Implementation and Migration
Elements” informs Plateau, Gap and WorkPackage. Engram uses these as
context classes without assuming they belong to the TOGAF 9.1 core.
“Relationships and Relationship Connectors”, “Language Customization
Mechanisms” and “Example Viewpoints” inform optional diagram mappings.

Chapter numbers in TOGAF 9.1 and ArchiMate 3.2 are unverified.
Differences in definitions and chapter correspondence with the TOGAF Standard,
10th Edition are unverified.

TOGAF® and ArchiMate® are registered trademarks of The Open Group. Engram is
independent of The Open Group and has no affiliation, endorsement or certification from it.
