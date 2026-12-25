# Client sourcing 0.1.0

[profile.yaml](profile.yaml) declares the model. [model.json](model.json) is
the same declaration with YAML anchors expanded. Use the exact coordinate
`client-sourcing@0.1.0` in the inventory's profile field. Group rows under
nodes by type and explicit pairs under relations by predicate. IDs are
global. A populated reference produces one edge. Never repeat it as a pair.
Omit nullable values or use null when unknown.

## Identity and time

- Assign each party an immutable `org:<key>` from the shared catalogue.
  Use lowercase ASCII words or digits joined by single hyphens. Check
  registration and scope before reusing a key. Keep a subsidiary separate
  from its parent. Use one sameAs pair for verified aliases of one party.
  Traverse both ways. Similar labels alone do not establish identity.
- Give registered bodies their own LegalEntity. BusinessUnit.description
  describes an operating scope. A DecisionFunction records responsibility
  without personal contact data. Scope a Product to its provider when known.
- Keep business dates at published precision (YYYY, YYYY-MM or YYYY-MM-DD).
  Use full days for review, reading, replacement and membership dates.
  For IndexMembership use (listingId, indexId, confirmedFrom) as the unique
  key. Confirmed intervals must be disjoint. Admission may be unknown.
  Check startDate ≤ confirmedFrom ≤ confirmedThrough < endDate for known
  bounds. Query from startDate or, when missing, confirmedFrom. The first
  excluded day is endDate. Stop at confirmedThrough even for open periods.
  Never use a first observation as a substitute for admission in tenure.
- Fact.state describes the activity. The graph's review status records
  validation. Fact.claimStatus independently starts at current. To correct
  or withdraw an assertion, retain its evidence and mark it corrected or
  withdrawn. Link a new sourced Fact to the older one with replaces, day
  and reason. A retraction notice itself can be the new fact. Use a day
  between the two reviews. Chains must be acyclic. Use current claims for
  present findings. Record an ordinary change of activity as another fact.
- For a dispute about comparable scope, measure and time, retain both
  claims. Use one contradicts pair in increasing ID order with the point
  of disagreement. Unknown distinguishes a refusal, a failed search and an
  unpublished number. Only a refusal may link to a Source via sourceId.
  An unread source can have zero extracts and cannot by itself support a fact.

## Claims and relationships

- GroupLink runs owner to holding. Set state to announced, signed, done or
  ended and attach one or more facts through ownershipFact. BusinessRelation
  runs provider to recipient, reseller to principal or funder to recipient.
  Distinguish namesCompetitor (an attribution) from competesWith (evidence
  of competition). Keep the relevant facts on relationEvidence.
- A Contract has one buyer and one or more supplier pairs. Each pair has an
  optional decimal sharePercent. Known shares must total at most 100. Never
  infer equal shares or allocate an unknown balance. Store decimal quantities
  as plain strings with explicit units on Measurement.
- usesProduct describes usage. marketsProduct describes a marketed product
  with optional since, perimeter and note. A Rule can lack a URL. Use
  boundBy for the specific perimeter and preserve exclusions. Planned
  compliance implies no grant. A grant requires an opened official decision.
- A TriggerEvent cites its basis via eventFact. Set derived to true and
  include the rule in words for an inference. For an explicit milestone use
  false and leave rule empty. A forecast can be stated directly. NeedSignal
  records an observable signal and PublicStatement attributes a statement.
  Neither establishes purchase intent.

## Evidence policy

Follow Fact → supportedBy → Extract → takenFrom → Source. Source identity
uses (url, publishedOn). Keep one undated row per URL and put successive
readings on extracts. Use the publisher's proofKind as the default. Override
it on the extract for the actual speaker. Keep a locator and, when available,
SHA-256 of the exact original UTF-8 passage alongside the English rendering.

Compute the effective strength and freshness at asOf with [proof.mjs](proof.mjs).
Use publication date or, only for live pages and registers, reading day if
undated. Subtract 24 calendar months from asOf, clamping leap days. Partial
dates span their whole period.

1. For strength ignore searches, undated documents, job postings, conference
   and aggregator passages. No eligible support gives weak.
2. An eligible company or authority passage strictly newer than the cutoff
   gives strong. Two eligible pages from independent origins agreeing on this
   specific fact also give strong. Mark independentOrigin on the supportedBy
   pairs only after verifying agreement. Copies share a key. Two passages
   from one URL count once. Leave the key absent when uncertain.
3. Otherwise give medium. A reviewer may supply loweredTo and loweredBecause
   together. The new level must be strictly below the calculation. Store the
   final level in strength. The check recomputes the ceiling and the result.
4. Freshness is independent. A dated opened item wholly after the cutoff gives
   fresh. If every item is opened and dated wholly on or before the cutoff,
   give stale. Otherwise give uncertain. Check the business date separately.

A downstream project can add Offer, FitHypothesis, Stance and Assessment.
A Stance records a role before a proposal. An Assessment targets exactly
one hypothesis or organisation. Each judgement requires dated public facts
through its own basis pairs. Keep priorities and outreach in the project.

## Vocabulary crosswalk

These links describe compatible meanings without importing external schemas.
A mapping can be broader than the local constraint.

| Local concept | Public term | Scope |
|---|---|---|
| Organisation | [ORG Organization](https://www.w3.org/ns/org#Organization) | Collective actor |
| LegalEntity | [ORG FormalOrganization](https://www.w3.org/ns/org#FormalOrganization) | Registered body |
| BusinessUnit and unitOf | [ORG OrganizationalUnit](https://www.w3.org/ns/org#OrganizationalUnit), [unitOf](https://www.w3.org/ns/org#unitOf) | Operating unit and parent |
| DecisionFunction | [ORG Role](https://www.w3.org/ns/org#Role) | Responsibility |
| Facility | [ORG Site](https://www.w3.org/ns/org#Site) | Physical location |
| Product and Offer | [Product](https://schema.org/Product), [Offer](https://schema.org/Offer) | An offer can concern a service |
| Sector | [DefinedTerm](https://schema.org/DefinedTerm) | Code within a scheme |
| Measurement | [QuantitativeValue](https://schema.org/QuantitativeValue) | Value and unit |
| Source, Extract and Fact | [PROV Entity](https://www.w3.org/ns/prov#Entity) | Document, passage and assertion |
| takenFrom and supportedBy | [PROV wasDerivedFrom](https://www.w3.org/ns/prov#wasDerivedFrom) | Derivation toward evidence |
