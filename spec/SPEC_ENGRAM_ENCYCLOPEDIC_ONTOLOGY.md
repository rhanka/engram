# Engram encyclopedic ontology

**Status:** Design for owner approval, 2026-12-27. This document proposes a six-class common core and a first music module. Implementation, import, and publication require a separate decision.

## 1. Source choice

Take structured claims and source identity from Wikidata. Cite Wikipedia articles by their independent page revisions. A Wikidata sitelink locates the page. [Wikidata data access](https://www.wikidata.org/wiki/Wikidata:Data_access) · [Wikibase JSON data model](https://www.mediawiki.org/wiki/Wikibase/DataModel/JSON)

| Source | Licence, scale and shape, checked 2026-12-27 | Decision |
| --- | --- | --- |
| Wikidata | CC0 for structured data. Over 120M items and 1.3M lexemes in project docs. Site statistics showed 124.9M content pages and 130.8M total pages. The 2026-12-23 JSON gzip listing was 147.2 GiB. Native statements carry ranks, qualifiers and references. [Licence](https://www.wikidata.org/wiki/Wikidata:Licensing) · [API counts](https://www.wikidata.org/w/api.php?action=query&meta=siteinfo&siprop=statistics&format=json) · [Dump index](https://dumps.wikimedia.org/wikidatawiki/entities/) | Use native revisions and statements. |
| DBpedia | Project advertises CC BY-SA 3.0 and GFDL. Mapping-based RDF ontology over infoboxes. Publisher figures cover Marvin (21B triples/month across 140 editions), FlexiFusion beta (220M entities and 1.45B triples) and January 2021 types (~900M triples). Current Latest Core total and per-file licence closure unverified. [About](https://www.dbpedia.org/about/) · [Graphs](https://www.dbpedia.org/resources/knowledge-graphs/) · [Latest Core](https://www.dbpedia.org/resources/latest-core/) · [Ontology](https://www.dbpedia.org/resources/ontology/) | Infobox and edition differences add mapping work. Native statement history is missing. |
| YAGO 4.5 / 4.6 | Publisher reports 49M entities and 109M facts under CC BY-SA 3.0 for 4.5, and 39M entities and 167M facts under CC BY 4.0 for 4.6 (July 2026). Uses schema.org, Wikidata taxonomy and SHACL. [4.5](https://yago-knowledge.org/downloads/yago-4-5) · [4.6](https://yago-knowledge.org/downloads/yago-4-6) | Compare taxonomies. Native ranks, qualifiers and revision history still require Wikidata. |

Use asynchronously updated WDQS for bounded discovery. Its documented limits include 60 s per query, 60 s processing/minute/client, 30 failed queries/minute/client and five concurrent queries/IP. The Action API returns authoritative revisions, up to 50 IDs/titles per ordinary entity request (500 with higher limits), and up to 500 ordinary RecentChanges records per response (5,000 with higher limits). Use sequential requests, maxlag on unattended Action API reads and Retry-After backoff. Checked 2026-12-27. [WDQS manual](https://www.mediawiki.org/wiki/Wikidata_Query_Service/User_Manual) · [API etiquette](https://www.mediawiki.org/wiki/API:Etiquette) · [Entity API](https://www.wikidata.org/w/api.php?action=help&modules=wbgetentities)

Music Ontology separates work, performance, signal, track and release. Use the schema.org types in §§2 and 5 for export, and the distinct MusicBrainz namespaces in §3 for links. Checked 2026-12-27. [Music Ontology](https://github.com/motools/musicontology) · [Schema.org](https://schema.org/MusicRecording) · [MusicBrainz identifiers](https://musicbrainz.org/doc/MusicBrainz_Identifier) · [MusicBrainz schema](https://musicbrainz.org/doc/MusicBrainz_Database/Schema)

## 2. Core and reuse of Engram contracts

| Class | Reason for a shared identity | Initial direct Wikidata class signals | Schema.org export |
| --- | --- | --- | --- |
| Person | Credits and participation recur across domains. | Q5 human | Person |
| Organisation | Teams and institutions recur as credited or responsible parties. | Q43229 organization, plus module-approved narrower classes | Organization |
| Place | Location references must resolve consistently across corpora. | Q17334923 physical location, Q2221906 geographic location, Q486972 human settlement, Q515 city, Q6256 country | Place |
| Work | Authored material needs an identity independent of its creator or edition. | Q17537576 creative work, plus approved work classes | CreativeWork |
| Event | An occurrence needs a separate identity to attach place and time. | Q1190554 occurrence and Q1656682 planned event, scoped to evidenced occurrences | Event |
| Concept | Controlled categories used by multiple entities need shared labels and identity. | Q151885 concept, plus reviewed categories | DefinedTerm for local vocabulary entries, otherwise Thing |

Admit direct types, listed class paths or reviewed item overrides. Each local item has one canonical ID and one chosen core type, with source types in evidence. Export item URIs as schema.org identifier (PropertyValue), one preferred label per enabled language as name and aliases as alternateName. Fall back to another enabled language, then to the QID.

| Core property | Endpoints or value | Local cardinality per subject after projection | Source and schema.org export |
| --- | --- | --- | --- |
| Source types | Wikidata class IDs | 0..* retained, one accepted local type for a full item | P31 instance of. Export the chosen schema.org type. |
| Broader class | Approved category to category | 0..* | P279 subclass of. Keep for classifier or reviewed hierarchy, with no general schema.org subclass mapping. |
| Location | Event → Place | 0..* | P276 location → location |
| Membership | Person or Organisation → Organisation | 0..* | P463 member of or inverse P527 has part(s) on Organisation → Person → memberOf. Deduplicate the edge and keep both sources. |
| Part | Work → Work | 0..* | P527 or inverse P361 part of → hasPart, scoped by §5. |
| Public external identifier | Scheme plus value | 0..*, distinct by scheme and value | Allowlisted properties only → identifier as PropertyValue, with public URI exposed as a link after validation. |

All inverse degrees are 0..*. Use one typed relation table per endpoint pair. Keep supporting statements when graph pairs are deduplicated. Reuse the YAML profile/config, typed reference rows, evidence links, validation reports and manifest pins. Follow reference-standard for source-backed classifications and declarative hierarchies. Build curated DAGs from accepted edges, allow multiple parents and withhold cycles from projection.

Engram validates the composed profile and local tables. Build bounded discovery, revision-aware ingestion, QID resolution, evidence serialization and validation, rights checks, membership and atomic refresh. A future registry submission requires publisher authority, separate code and content pins and MIT/Apache-2.0/CC0 licence closure. Article text stays outside that package.

Repository baseline: [Dataprep profiles](SPEC_ONTOLOGY_DATAPREP_PROFILES.md) · [Shared metamodel and lineage registry](SPEC_ENGRAM_METAMODEL_AND_LINEAGE_REGISTRY.md) · [Third-party lineage registration](SPEC_ENGRAM_THIRD_PARTY_LINEAGE_REGISTRATION.md) · [Hierarchy artifacts](SPEC_ONTOLOGY_HIERARCHIES.md) · [Reference standard](../profiles/reference-standard/v1/profile.yaml) · [Packaged edition](../engram-ontologies/profiles/client-sourcing-fr/0.1.0/profile.yaml) · [Validation record](../engram-ontologies/VALIDATION.md)

## 3. Identity and lifecycle

- Address items as `wd:Q…`. Resolve explicit Wikidata redirects against the generation's shared resolver. Keep the observed QID on admissible evidence and pin the redirect observations. An eight-hop limit, loops, unresolved targets and ambiguous canonical types block affected projections. A confirmed merge rechecks the survivor in each module before rekeying. A confirmed deletion withdraws current claims and joins. Incomplete retrieval cannot trigger deletion.
- A split leaves the old QID in place for its revised scope and admits the new QID separately. Compare before/after revisions and recheck incoming claims against their new scope. Rekey a claim only when Wikidata updates its target or a pinned, reviewed mapping explicitly establishes which successor it describes. Suspend ambiguous joins. Never create a blanket redirect for a split.
- Multiple modules can admit the same city under one QID. Compose only modules with the same exact core version and digest. A mismatch rejects composition until one side is migrated and revalidated. Use one shared redirect map and one reviewed core-type override table per generation. A type or facet conflict unresolved by that table quarantines the affected node and joins in the new view. For compatible observations select the highest admissible Wikidata revision on the canonical item for the shared node display. If the shared redirect map changes since a module’s observation, revalidate that module against the new canonical target or withhold its joins pending revalidation. Equal revision must agree on common fields or block publication. Preserve each module's own fact revisions and evidence, and show revision differences. Never splice claims from several revisions into a single source observation.
- Link MusicBrainz artist (P434), work (P435), recording (P4404), release group (P436) and release (P5813) identifiers and optionally ISNI (P213). Check namespace, facet, syntax and provenance. Treat Wikidata constraints as diagnostics, including the current UUID-v4 artist constraint. Validate UUID shape without excluding legacy versions solely on that constraint, and normalize ISNI spacing before checking canonical syntax and check digit. Quarantine collisions without merging QIDs.

## 4. Module contract

Pin the core, module definition, statement encoding and actual data generation separately. The definition declares seed rules, allowed types and reviewed paths, predicates, qualifiers, references, languages, limits and overrides. Compose a self-contained profile for Engram validation. Use explicit migration for breaking changes. Music uses the closed lists in §§2–6, English and French labels, aliases and citation links, and the trial caps in §9. Admit Place only as publication context under the core allowlist. Event stays outside the music trial.

Every projected edge has both endpoints admitted by that module in that generation. Otherwise record admissible source claims as boundary references with a reason such as outside scope, quota, uncertain type or unavailable. A node admitted by another module cannot satisfy this check. Apply the privacy gate before writing any boundary, statement, evidence or log. For people of living or uncertain status keep only an aggregate count of omitted credits, with no node, identifier, alias, GUID, link, per-person hash or identifying payload. Withhold any enclosing record whose surviving fields would disclose the person.

For status checks inspect P569 (birth) and P570 (death) in memory. Require a reviewed, non-deprecated, historically plausible death date with a credible source, compatible with birth evidence when present. Compare precision intervals and investigate incompatible dates or other credible contrary evidence. Birth alone can check plausibility. Missing, disputed or inconclusive death evidence means living for admission. Persist admissible evidence for deceased people under the same rules as other accepted claims. Discard unapproved personal data before pinning, including HTTP payloads and diagnostic output.

Mount, refresh and remove modules via a validated atomic generation switch with compare-and-swap for concurrent writers. Replay is idempotent. Remove only the module's memberships and evidence ownership and reclaim rows when no live membership or retained generation owns them. Pinned views read their own revisions for their retention interval. Declare the interval and storage allocation per module before mounting it. The trial's 50 MB envelope covers one active and one staging or rollback generation, with no permanent historical archive. If a shared storage budget cannot satisfy declared retention and staging, block the update before swapping. Expired pins return an explicit unavailable status and never resolve to newer content. Erasure overrides retention under §8.

## 5. First module: music

| Music category | Core class and accepted Wikidata signals | Schema.org export |
| --- | --- | --- |
| Composer, performer | Person via Q5 when the deceased-person gate in §4 passes. P86 or P175 assigns the contextual credit. Occupation P106 (for example Q36834 composer or Q177220 singer) can annotate the role without inventing a credit. | Person, with composer or byArtist as appropriate |
| Group | Organisation via Q215380 musical group. Review direct narrower classes before inclusion. | MusicGroup |
| Musical work | Work with direct Q2188189 musical work, Q105543609 musical work/composition, Q207628 composed musical work, or Q9734 symphony when asserted as an instance type. | MusicComposition |
| Recording | Work with recording facet. Direct Q7302866 audio track or Q55850593 music track with vocals requires recording evidence below. | MusicRecording |
| Album | Work with release-group facet (`album` in the projection) via Q482994 album, Q169930 extended play or Q134556 single, with a P436 link consistent with that grouping or a reviewed catalogue citation. | MusicAlbum for albums and aggregate releases |
| Specific release | Work with release facet. Accept direct Q108352648 album release, Q108352496 single release and Q108346556 extended play release once enabled, with a separately identified edition. Allow reviewed overrides with P5813 and edition evidence. Keep these classes at the trial boundary by default. | MusicRelease |
| Genre | Concept via Q188451 music genre or approved direct subclasses used as category items. | genre via localized text or a term URI where supported |
| Role | Concept using a reviewed list of role items, initially Q36834 composer, Q177220 singer and Q486748 pianist when used as role values. Project from P106 or P3831, with the statement scope retained. | Role wrapper where supported |
| Instrument | Concept via Q34379 musical instrument, Q110295396 type of musical instrument or approved direct narrower classes. This models instrument kinds. | DefinedTerm, with local instrument relation |

| Accepted music relation or attribute | Source and endpoint rule | Outgoing multiplicity |
| --- | --- | --- |
| composedBy | P86 composer, composition → Person. | 0..* |
| performedBy | P175 performer, recording, release group or release → Person or Organisation. Keep the credit on its evidenced facet. A composition-level assertion is evidence only, subject to the privacy gate. | 0..* |
| recordingOf | P2550 recording or performance of, accepted recording → musical work only. P2550 alone cannot qualify its subject as a recording. | 0..* |
| includesTrack | P658 tracklist, album/release → accepted recording. One occurrence per P658 GUID with raw P1545 ordinal and optional duration. Keep unresolved occurrences as boundary facts. | 0..* |
| hasGenre | P136 genre, Work or Organisation → Concept with genre facet. | 0..* |
| usesInstrument | P1303 instrument, Person or Organisation → Concept with instrument-kind facet. | 0..* |
| occupation | P106 occupation, Person → reviewed role Concept only. | 0..* |
| publishedOn | P577 publication date on release groups and specific releases, preserving date precision and qualifiers. | 0..* |

All inverse degrees are 0..*. Source constraints may allow wider or different uses. The module applies these narrower endpoints and records withheld projections.

A composition, captured rendition, release group and specific release are mutually exclusive facets of one item (every off-diagonal pair is incompatible). Apply direct P31 and independent facet evidence together. If exactly one facet is supported and the other signal is only a generic superclass or broad class, select the supported facet. If two facets are supported, or a competing direct type remains ambiguous, quarantine until a reviewed, revision-pinned override resolves the interpretation or Wikidata splits the item. Q134556 (single) has an audio-track parent, which alone supplies no recording identity. An external identifier on an incompatible item remains unprojected evidence and cannot select a second facet by itself. Version 1 excludes performances (including direct Q35140) as events in the music module. A live capture can qualify as a recording with separate identity evidence. Queries about the event, its venue or the premiere return out of scope.

Use the same admitted recording for appearances linked to the same canonical recording QID. For distinct QIDs, compare a matching P4404 or reviewed catalogue evidence of the same captured take and mix. Conflicting version evidence or a shared identifier across QIDs goes to collision review, with no automatic merge. A different take, live capture or mix is a different recording. Title, work link, duration and reissue alone cannot establish identity. Require a compatible P4404 or a reviewed catalogue citation identifying the capture to admit a recording. Key each track occurrence by release/group and normalized P658 GUID. Retain the raw position for repeated recordings. Leave missing positions unknown. Limit Work-to-Work hasPart to composition-to-composition structural parts. Album and release track inclusion projects only through P658.

## 6. Statements and evidence

Store one observation per source revision and normalized statement GUID (uppercase QID, lowercase UUID). Keep subject, predicate, mainsnak kind/datatype/value, rank, permitted qualifier and reference snaks in source order, reference hashes, source revision and its UTC timestamp, actual fetch time in UTC, and contract pin. Preserve Wikibase value details such as time precision, calendar and uncertainty, and quantity unit and bounds. Do not fabricate a source claim for a missing value. Use the existing evidence links and a pinned structured payload with a separate validator for snaks, keys, source revision, rights, omissions and ownership. Engram's native validator covers the typed local rows and endpoint closure.

Closed qualifier list: P580/P582/P585/P4241 (time and date refinement), P518 (part), P291/P17 (publication scope), P3831/P2868 (credit roles), P1545/P2047 (position and duration), P2241/P7452/P1310 (rank rationale and dispute), P1480 (sourcing circumstances). Closed reference list: P248 (stated in), P854 (source URL), P813 (retrieved), P143 (Wikimedia import). A permissible P248 or P854 locator identifies a source. Treat Wikimedia-only locators or P143 imports without a separate external locator as Wikimedia provenance. P813 alone is source-less, even with a reference hash. Review locator credibility separately. Record excluded fields by count and withhold a projection if filtering would remove material scope.

For the same scope, P569 and P570 are single-valued dates, comparing precision intervals, and P577 is single-valued only for a particular edition, market/place and publication event. P1545 is single-valued per track occurrence, preserving the raw string and flagging ambiguous positions. The remaining main predicates, including credits, genres, identifier sets and tracklists, are multi-valued. Compare scopes before reporting disagreements. Different values on a multi-valued predicate can coexist. Flag a positive versus a no-value assertion in the same scope or an explicit dispute. Track identifier collisions separately under §3. Default to eligible preferred claims, else normal. Keep deprecated and competing observations available for audit under retention policy.

| Observation | Interpretation |
| --- | --- |
| `value` | Structured value, possibly an unresolved QID. |
| `somevalue` | A value exists but is unknown. |
| `novalue` | The source asserts no value in scope. |
| Absent after complete retrieval | No assertion in that observation. |
| Exception | Policy omission or incomplete retrieval. Apply §4 before recording detail. |

[Wikibase JSON data model, checked 2026-12-27](https://www.mediawiki.org/wiki/Wikibase/DataModel/JSON)

## 7. Wikipedia evidence and rights

Store `{wiki, language, pageId, revisionId, titleAtRevision, permalink, revisionTimestamp, retrievedAt, licence, attributionUrl}` separately from facts. Verify page and revision identity via the language edition's Action API before citing them. Use `Special:PermanentLink/<revision>` and the article history for attribution, and log any section locator. A redirect or a title change triggers a new observation after verifying the destination. Keep the originally verified citation unless its revision is suppressed or inaccessible. A Wikidata sitelink alone does not pin a citation.

The trial should publish links and attribution metadata only. Wikidata structured data can be redistributed under CC0 subject to source and privacy policy. If the owner later authorizes excerpts, record the applicable terms per revision and edition. For Wikipedia text available under CC BY-SA 4.0, provide attribution to contributors (for example the article URL/history), link the licence, mark changes, and distribute adaptations under compatible share-alike terms. Imported text can require extra attribution, and files, lyrics, quotations and non-free material can have separate rights. Exclude them unless separately cleared. Keep any later excerpt store and export under its own rights manifest and never mix its text into the CC0 package. Sources checked 2026-12-27. [Wikimedia Terms of Use, section 7](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) · [MediaWiki Revisions API](https://www.mediawiki.org/wiki/API:Revisions)

## 8. Refresh and removal

1. Track item revisions, the retrieval window and discovery inputs. Poll RecentChanges with overlap and a persisted cursor. Treat events as hints. On refresh, sweep known IDs and inspect redirects, new revisions and citation availability. Recheck selectors and mappings. If feed history expires, sweep again and rerun bounded discovery.
2. Diff permitted statements by GUID, value, scope, reference and rank. Confirm removal or departure before withdrawing membership. Timeouts and capped discovery are insufficient. Validate and atomically publish data, cursor and coverage.
3. For erasure, revoke affected generations and publish a new validated digest with the data removed across modules. Destroy old generations and recoverable copies under Engram’s control, including caches, exports, indexes, rollback and backups. Verify destruction and block restores. The tombstone holds a non-identifying generation reference and erasure status. If even that reference would identify someone, revoke it without storing the reference. The owner must handle previously distributed copies separately.

[RecentChanges API](https://www.mediawiki.org/wiki/API:RecentChanges) · [Revisions API](https://www.mediawiki.org/wiki/API:Revisions)

## 9. Proposed trial

Draw up to 350 seeds per stratum: direct Q482994 albums, Q105543609 compositions, Q55850593 vocal tracks with P2550, and Q215380 groups. Query WDQS one stratum at a time. In the first review the distinct count capped at 1,201 reached the cap in each stratum (direct P31, with the P2550 existence condition for tracks). That measures indexed candidates, before any admission check. For the trial save a distinct frame capped at 1,201 per stratum, with the query and retrieval time. Record a random seed before selection and rank each stratum's candidates by SHA-256 of a canonical encoding of seed, stratum and QID. In fixed stratum order take up to 350 unique candidates each, skipping duplicates from earlier strata. Keep the seed and ordered frame for replay. The draw represents these bounded frames only. Withheld personal identifiers never enter a pinned frame. Failed admission counts against coverage and receives no replacement.

From admitted seed claims, allow up to 1,400 unique new candidate reads one hop away: 450 work targets (cover every recording seed's first eligible work before extra targets), 300 track targets, 350 credited agents (including composers and groups) and 300 vocabulary/place targets. Within each pool allocate one per relevant seed in sampled order before second targets, deduplicate globally, and keep overflow unresolved. No further crawl. Explicit redirects can be followed for the same identity from a separate allowance. Boundary targets beyond that allowance remain unverified. Verify up to 400 article citations per language in batches of 50, allocating candidates in sampled order and reporting missing sitelinks.

| Budget | Arithmetic and stop rule |
| --- | --- |
| Requests | 8 WDQS reads + 28 seed batches + 28 context batches (50 IDs each) + 12 redirect batches + 16 Wikipedia batches (8 per language) + 8 audit reads + 20 retries = **120** sequential requests. Deduct every HTTP request, including continuation and retries, from its category. Suspend when its quota or the total is exhausted. |
| Snapshot | At most 2,800 full entities, 4,000 boundary IDs and 28,000 statement records, at most 100 per entity. Budget 2,800 × 400 B + 4,000 × 120 B + 28,000 × 480 B + 3.5 MB for indexes, citation and ownership overhead = **18.54 MB**. A statement estimate includes retained snaks and references. Cap each generation at 20 MB. Check actual serializations after 100 candidate reads and as data is staged. Reject overflowing subjects whole and report the shortfall. |
| Peak and time | 2 × 20 MB + 8 MB for streaming buffers, selection and reports = **48 MB** (decimal). Stream and discard raw responses. Allow roughly 10–30 minutes including up to 8 minutes for 120 ordinary calls at 1–4 seconds each, plus validation and slower queries/backoff. Stop after 30 minutes and report incomplete coverage. Allow one to two person-days for review, separate from implementation. |

### Acceptance

- Admit at least 2,200 full entities including at least 250 seeds in each stratum, within the limits above. At least 95% of all admitted nodes must have a nonempty English or French source label other than a QID. At least 80% of admitted recording seeds must have an admitted local composition via a projected P2550. Unresolved links count only in the denominator. Report label, evidence and admission counts by stratum and boundary reason.
- At least 70% of in-scope person credit assertions in the sampled seed data must project to local deceased people, across at least 100 such assertions. Count retained, omitted and unresolved credits by stratum. A small advance check on 2026-12-27 found earlier death dates for one of two human composer credits on *Come Together* and one of one on Beethoven's Ninth using WDQS. Date presence is a preliminary signal. It does not measure the full deceased-person gate. If contemporary credit coverage fails, propose resampling pre-1900 classical compositions with verified deceased composers, linked recordings and their releases. Measure performer coverage separately, since many recordings of historic works credit contemporary artists.
- Independently audit 100 admitted and 40 refused or boundary cases sampled across eligible strata and context. Allow at most two wrong core types, zero facet conflations in the audit and zero suppressed-person identifiers, dangling projections, duplicate canonical QIDs or missing revision evidence in the generation. Allow zero identifier collisions in projected MusicBrainz links and at most 1% of observed namespace/value pairs quarantined for collisions (require at least one observed pair).
- At least eight of the ten questions below must return a correct positive example from the sampled graph, checked against a hand-reviewed revision and the actual permitted evidence. Choose the first eligible case in recorded sample order for each question. If the sample contains none, score that question as failed. Record upstream source quality independently of the existence of revision evidence. The ten questions do not use the worked example as a fallback.

1. Who composed a sampled composition?
2. Which group is credited on a sampled release group?
3. Which local work does a sampled recording capture?
4. Which recording appears at an explicitly stated position in a sampled tracklist?
5. Which local genres describe a sampled group?
6. Which composition appears in more than one admitted recording?
7. Which MusicBrainz recording and work links belong to the two endpoints of a sampled recording-of relation?
8. Which sampled release group has a publication date, and what precision and scope does it have?
9. Which French or English Wikipedia revision can be cited for a sampled item?
10. Which source locator and rank support a sampled composer credit with an upstream source?

Separate pass/fail exercises: inject cases for unknown, explicit no value, absent, withheld and unavailable results and check each returns its distinct status. Add a second module with its own membership in a shared item. Refresh through a merge and a split, remove the music module, and verify the other module can still resolve its node and evidence. Replay a legitimate rollback, then erase an affected generation and verify its old pin cannot be read or restored.

## 10. Risks and owner decisions

Wikidata is collaboratively edited. Coverage, languages and sources vary. Review suspicious changes and make missing credits and source-less claims visible as counts or qualified evidence as applicable. Use revision comparison and publish sampled denominators.

Before any collection beyond this design, have the owner check applicable French and EU requirements, including controller responsibilities, purpose and lawful basis for processing during screening, minimization, retention and backup destruction, notice and handling of rights requests, and rules for deceased persons, third-party disclosures and previously distributed copies. Confirm who handles correction and erasure requests and whether wider publication is appropriate. These are points for legal review. [GDPR, recital 27 and articles 5, 6, 14 and 17](https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng)

Approve the cohort, French and English links-only scope, retention interval and review responsibility before implementation. Keep specific releases at the trial boundary and measure credit coverage before deciding whether to expand.

## Worked example

This ten-item excerpt shows the packaged profile and reference-row format, with a design-only evidence companion. Jazz, piano and composer are explicitly admitted vocabulary. Unlisted claims are outside the excerpt. The separate composer probe in §9 illustrates the omitted-credit count without exposing the omitted person. The links-only citation policy uses the reference-standard profile’s `require_source_file: false` and verified web revision records.

```yaml
id: encyclopedic-music-example
version: "0.1.0"
default_language: en
citation_policy: {minimum_granularity: file, require_source_file: false}
data_model:
  format: engram.data-model/0.1.0
  enums:
    workFacet: {kind: enum, values: [composition, recording, album, release]}
    conceptFacet: {kind: enum, values: [genre, instrument, role]}
node_types:
  Person:
    key: &idKey [id]
    attributes: &entityFields
      - {name: id, type: {kind: string, minLength: 1}, nullable: false}
      - {name: label, type: {kind: string, minLength: 1}, nullable: false}
      - {name: labelFr, type: {kind: string, minLength: 1}, nullable: true}
  Organisation: {key: *idKey, attributes: *entityFields}
  Work:
    key: *idKey
    attributes:
      - {name: id, type: {kind: string, minLength: 1}, nullable: false}
      - {name: label, type: {kind: string, minLength: 1}, nullable: false}
      - {name: labelFr, type: {kind: string, minLength: 1}, nullable: true}
      - {name: facet, type: {enumRef: workFacet}, nullable: false}
  Concept:
    key: *idKey
    attributes:
      - {name: id, type: {kind: string, minLength: 1}, nullable: false}
      - {name: label, type: {kind: string, minLength: 1}, nullable: false}
      - {name: labelFr, type: {kind: string, minLength: 1}, nullable: true}
      - {name: facet, type: {enumRef: conceptFacet}, nullable: false}
relation_types:
  composedBy:
    source: Work
    target: Person
    cardinality: &any {out: {min: 0, max: many}, in: {min: 0, max: many}}
    key: &pair [src, dst]
    attributes: &pairFields
      - {name: src, type: {kind: string, minLength: 1}, nullable: false}
      - {name: dst, type: {kind: string, minLength: 1}, nullable: false}
    endpoints: &ends
      source: {fields: [src], targetFields: [id]}
      target: {fields: [dst], targetFields: [id]}
  performedByGroup:
    source: Work
    target: Organisation
    cardinality: *any
    key: *pair
    attributes: *pairFields
    endpoints: *ends
  recordingOf: {source: Work, target: Work, cardinality: *any, key: *pair, attributes: *pairFields, endpoints: *ends}
  includesTrack:
    source: Work
    target: Work
    cardinality: *any
    key: [src, statementGuid]
    attributes:
      - {name: src, type: {kind: string, minLength: 1}, nullable: false}
      - {name: dst, type: {kind: string, minLength: 1}, nullable: false}
      - {name: statementGuid, type: {kind: string, minLength: 1}, nullable: false}
      - {name: position, type: {kind: string, minLength: 1}, nullable: true}
    endpoints: *ends
  groupGenre: {source: Organisation, target: Concept, cardinality: *any, key: *pair, attributes: *pairFields, endpoints: *ends}
```

```json
{
  "profile": "encyclopedic-music-example@0.1.0",
  "nodes": {
    "Person": [
      {"id": "wd:Q255", "label": "Ludwig van Beethoven", "labelFr": "Ludwig van Beethoven"}
    ],
    "Organisation": [
      {"id": "wd:Q1299", "label": "The Beatles", "labelFr": "The Beatles"}
    ],
    "Work": [
      {"id": "wd:Q11989", "label": "Symphony No. 9", "labelFr": "Symphonie nº 9 de Beethoven", "facet": "composition"},
      {"id": "wd:Q210482", "label": "Come Together", "labelFr": "Come Together", "facet": "composition"},
      {"id": "wd:Q60711674", "label": "Come Together", "labelFr": "Come Together", "facet": "recording"},
      {"id": "wd:Q173643", "label": "Abbey Road", "labelFr": "Abbey Road", "facet": "album"}
    ],
    "Concept": [
      {"id": "wd:Q11399", "label": "rock music", "labelFr": "rock", "facet": "genre"},
      {"id": "wd:Q8341", "label": "jazz", "labelFr": "jazz", "facet": "genre"},
      {"id": "wd:Q5994", "label": "piano", "labelFr": "piano", "facet": "instrument"},
      {"id": "wd:Q36834", "label": "composer", "labelFr": "compositeur ou compositrice", "facet": "role"}
    ]
  },
  "relations": {
    "composedBy": [{"src": "wd:Q11989", "dst": "wd:Q255"}],
    "performedByGroup": [
      {"src": "wd:Q173643", "dst": "wd:Q1299"},
      {"src": "wd:Q60711674", "dst": "wd:Q1299"}
    ],
    "recordingOf": [{"src": "wd:Q60711674", "dst": "wd:Q210482"}],
    "includesTrack": [{"src": "wd:Q173643", "dst": "wd:Q60711674", "statementGuid": "Q173643$3272666d-4d9e-2471-d5b3-87f13c5f63e1", "position": "01"}],
    "groupGenre": [{"src": "wd:Q1299", "dst": "wd:Q11399"}]
  }
}
```

The evidence companion below uses normalized GUIDs (the QID in the first column plus `$` plus the UUID). All displayed statements have normal rank and value snaks. Revision rows use the observed UTC retrieval time 2026-12-27T21:24:01Z. Pin the module definition with this companion. The table abbreviates repeated source snaks, and `—` indicates an empty reference or qualifier field where shown.

| Subject / revision / revision timestamp UTC | Predicate and value | GUID suffix | Qualifiers and references |
| --- | --- | --- | --- |
| Q255 / 2588326335 / 2026-12-26T09:28:47Z | P31 Q5 | 7fe9251f-dd43-4914-bda0-bc9723d9c2a1 | A |
| same | P570 1827-03-26 (day, proleptic Gregorian) | b7d2893f-4b6e-09b9-4349-ee4cc896f4e6 | P4241 Q55811932; B (documented death in BLKÖ) |
| Q1299 / 2588364806 / 2026-12-26T10:24:22Z | P31 Q215380 | 73e7e9b6-4b2e-2c6f-dba1-87fc7dc92775 | — |
| same | P136 Q11399 | 01125537-7cad-4f88-b0ac-09a85291c9ca | — |
| Q11989 / 2583023300 / 2026-12-15T13:49:51Z | P31 Q105543609 | b12ca321-4f9c-acb2-0bac-e9bc92c926bf | — |
| same | P86 Q255 | a1ecf797-66a9-4d6d-bf7c-b2b301b259b0 | C |
| Q210482 / 2567844682 / 2026-11-11T06:00:23Z | P31 Q105543609 | 37584634-f98e-4a7b-805f-be1df6d513e4 | — |
| same | P435 bcd490e5-dac7-3b8a-b423-ae17e1209f3d | 5da401d5-1af2-4567-bf5d-3fd3a89d333d | D |
| same | P436 35b30301-472c-4bc5-8d7a-4a707e33337d (withheld: composition facet) | a700d75b-c8c9-456d-bd6b-1e3e27c27de0 | E |
| Q60711674 / 2296335285 / 2025-01-09T00:24:24Z | P31 Q55850593 | 3f726c55-48ab-b1cf-bb87-748b7284e7c2 | D |
| same | P2550 Q210482 | 2648b6ab-43f9-6134-bb9e-8a9a41c6de5b | D |
| same | P175 Q1299 | d2492211-4e12-d748-45cb-c15844ee775e | D |
| same | P4404 485bbe7f-d0f7-4ffe-8adb-0f1093dd2dbf | 6e619050-4a10-ca97-7a5d-09f51abb86ec | D |
| Q173643 / 2588780447 / 2026-12-26T20:52:33Z | P31 Q482994 | 0fa18783-0f4d-4457-806b-6fc5aa47c2d5 | — |
| same | P175 Q1299 | e63bd54e-8b02-4472-8565-3ab99bd448c4 | — |
| same | P658 Q60711674 | 3272666d-4d9e-2471-d5b3-87f13c5f63e1 | P1545 string `01`, P2047 +259 seconds (Q11574); D |
| same | P436 9162580e-5df4-32de-80cc-f45a8d8a9b1d | 8b9cffbf-46f8-ac7a-656e-3caf9425ac48 | F |
| Q11399 / 2570019139 / 2026-11-15T22:13:38Z | P31 Q188451 | 0f4ba9e7-7cb9-40bb-9a2b-526a0c6b8b6e | G |
| Q8341 / 2581721010 / 2026-12-12T20:13:08Z | P31 Q188451 | 58186141-4d6e-61d0-92e7-6562cff3cc83 | H, I, J |
| same | P31 Q627436 | adfb309b-46c6-09d4-9ce0-99f5d992d451 | — |
| Q5994 / 2589139587 / 2026-12-27T07:04:03Z | P31 Q110295396 | 2c9c004b-468a-49e9-00a1-c12de8dc1e69 | — |
| Q36834 / 2589483791 / 2026-12-27T16:10:02Z | P31 Q66715801 | 447c5c8c-4bab-53e6-aadb-96de6dccf0c6 | — (explicit role allowlist) |
| same | P31 Q12737077 | ea9c8ded-45c5-2726-e511-6d2be3f4a355 | — |

| Reference | Upstream hash | Retained fields |
| --- | --- | --- |
| A | 1a46dcebc198f8a150971bb76339cb082b4b40d0 | P248 Q30538077, P813 2019-02-17 |
| B | ad46ab2b312f621ded1b88c80a5e8153fea40ffc | P248 Q88592110 |
| C | b1b93d4c954a56b923dedf78203cfcdb58870671 | P248 Q3621644, P813 2021-10-20 |
| D | 9406c2d20a4c7469ffc5242d1a3d96f88e0a6a5c | P813 2019-01-20 only (source-less) |
| E | 8594fc3f25c28330f3d7c097adafdb076f1efef6 | P248 Q14005, P813 2023-07-05 |
| F | 76b6e2d9a046a58f83cf07e5cf0d4c0707434506 | P248 Q14005, P813 2023-11-17 |
| G | c4c7443db8da55d8422dd9104e38a06472141d24 | P248 Q1145963, P854 https://rateyourmusic.com/genre/Rock/ |
| H | 2cbc2cdf5915a6cf45b64cdd1fbd97495ae2496c | P248 Q1145963 |
| I | d00ad3854827b4d170c7a66f286fdc19748e4e53 | P854 https://musicbrainz.org/genres#content |
| J | ea4cdd91512968f029177c7f99650ecb54723871 | P248 Q7635093 |

The recording and release-group identifier links are observations from Wikidata. Their catalogue entries have not been independently audited. Article citations for Q173643 use this companion format:

```yaml
- wiki: enwiki
  language: en
  pageId: 926304
  revisionId: 1393156407
  titleAtRevision: Abbey Road
  permalink: https://en.wikipedia.org/wiki/Special:PermanentLink/1393156407
  revisionTimestamp: "2026-12-24T17:28:22Z"
  retrievedAt: "2026-12-27T21:24:13Z"
  licence: CC BY-SA 4.0
  attributionUrl: https://en.wikipedia.org/w/index.php?title=Abbey_Road&action=history
- wiki: frwiki
  language: fr
  pageId: 466773
  revisionId: 242741065
  titleAtRevision: Abbey Road (album)
  permalink: https://fr.wikipedia.org/wiki/Special:PermanentLink/242741065
  revisionTimestamp: "2026-12-27T17:06:23Z"
  retrievedAt: "2026-12-27T21:24:13Z"
  licence: CC BY-SA 4.0
  attributionUrl: https://fr.wikipedia.org/w/index.php?title=Abbey_Road_(album)&action=history
```

## Verification notes

### Wikidata identifiers and constraints

Checked English labels, entity kinds, available instance/subclass claims and property constraint statements on 2026-12-27 using Wikidata's Action API. Class entities are items. Their P31/P279 statements describe classification and do not impose application cardinality. The allowlists above are Engram decisions. For properties the checks below list the constraints most relevant to the design, omitting incidental exceptions and display guidance. Property constraints may include restriction scopes, severities and exceptions. Property constraints describe source usage. Recheck them when pinning the build. The second review confirmed the concrete place classes, planned event Q1656682, performance Q35140, instrument kind Q110295396 and the three specific release classes in §§2 and 5. [Wikidata property constraints](https://www.wikidata.org/wiki/Help:Property_constraints_portal) · [Class and property lookup API](https://www.wikidata.org/w/api.php?action=help&modules=wbgetentities)

| Wikidata property | Datatype and constraints observed relevant to the design |
| --- | --- |
| [P31 instance of](https://www.wikidata.org/wiki/Property:P31), [P279 subclass of](https://www.wikidata.org/wiki/Property:P279) | Item values. Allowed entity type, use scope and value-requires-statement constraints. P31 also lists none-of restrictions. |
| [P276 location](https://www.wikidata.org/wiki/Property:P276) | Item value. Value-type constraint includes physical location and other venue/area types. Allowed qualifiers constrain its use. |
| [P463 member of](https://www.wikidata.org/wiki/Property:P463) | Item value. Subject types include human and organization. Allowed target types include organization. Allowed qualifiers and contemporary constraints apply. |
| [P527 has part(s)](https://www.wikidata.org/wiki/Property:P527), [P361 part of](https://www.wikidata.org/wiki/Property:P361) | Item values. Entity type and property scope constraints, plus conflict constraints. |
| [P86 composer](https://www.wikidata.org/wiki/Property:P86) | Item value. Subject types include musical work. Value types include human and musical group. Engram's trial projection accepts historical people as composer targets. |
| [P175 performer](https://www.wikidata.org/wiki/Property:P175) | Item value. Subject and value type constraints, with human, musical ensemble and musical group among accepted target types. Allowed qualifiers also apply. |
| [P136 genre](https://www.wikidata.org/wiki/Property:P136) | Item value. Subject and value type constraints, with music genre among the accepted values. |
| [P2550 recording or performance of](https://www.wikidata.org/wiki/Property:P2550) | Item value. Value-type constraint includes musical work/composition and other performed material. Engram projects only vetted musical recordings to admitted musical works. |
| [P658 tracklist](https://www.wikidata.org/wiki/Property:P658) | Item value. Subject-type constraint includes release group. Value type is audio track. Inverse and required-statement constraints also apply. |
| [P1303 instrument](https://www.wikidata.org/wiki/Property:P1303) | Item value. Value types include musical instrument and type of musical instrument. Subject types include human and several performing-entity classes. |
| [P106 occupation](https://www.wikidata.org/wiki/Property:P106) | Item value. Subject and value type constraints and allowed qualifiers. A role on a credit remains scoped separately. |
| [P577 publication date](https://www.wikidata.org/wiki/Property:P577) | Time. Subject type, allowed qualifiers, range and scope constraints. |
| P569 date of birth, P570 date of death | Time. Subject type, item-requires-statement, time range and scope constraints. Use only for deceased-status checks and admissible evidence. |
| P585, P4241, P2047 | Point in time, refine date and duration. Time, item and quantity respectively. P585 has single-value and scope constraints, P4241 is a date refinement, and P2047 constrains units. |
| P518, P291, P17, P2868, P2241, P7452, P1310, P1480, P143 | Item values. Scope constraints apply, with value-type constraints on publication place/country, rank rationale and Wikimedia project where declared. |
| [P580 start time](https://www.wikidata.org/wiki/Property:P580), [P582 end time](https://www.wikidata.org/wiki/Property:P582) | Time. Scope and single-best-value constraints, with range and related time constraints on end time. Preserve alternate scoped dates. |
| [P3831 object of statement has role](https://www.wikidata.org/wiki/Property:P3831), [P1545 series ordinal](https://www.wikidata.org/wiki/Property:P1545) | Item and string respectively. Role is scoped to qualifiers and references. Ordinal is scoped to qualifiers, with a regular single-value constraint. |
| [P248 stated in](https://www.wikidata.org/wiki/Property:P248), [P854 reference URL](https://www.wikidata.org/wiki/Property:P854), [P813 retrieved](https://www.wikidata.org/wiki/Property:P813) | Item, URL and time. P248 has value-type and reference scope constraints. P854 has URL format and reference scope constraints. P813 has range and reference/qualifier scope constraints. |
| [P434 MusicBrainz artist ID](https://www.wikidata.org/wiki/Property:P434), [P435 MusicBrainz work ID](https://www.wikidata.org/wiki/Property:P435), [P4404 MusicBrainz recording ID](https://www.wikidata.org/wiki/Property:P4404), [P436 MusicBrainz release group ID](https://www.wikidata.org/wiki/Property:P436), [P5813 MusicBrainz release ID](https://www.wikidata.org/wiki/Property:P5813) | External IDs. Each has subject-type and format constraints. The published artist format specifies UUID v4 with variant nibble, and the other four use a lowercase hexadecimal UUID shape. Distinct-value constraints apply. P436's subject constraint includes release group, while P5813 names specific release and edition types. |
| [P213 ISNI](https://www.wikidata.org/wiki/Property:P213) | External ID. Format constraint has 16 positions, including seven initial zeroes and a final digit or X. Subject type and distinct-value constraints apply. |

### Subsetting tools and current upstream signals

Sources and repository metadata checked 2026-12-27. A repository push is an activity signal. It does not guarantee a supported release or compatibility with the current dump format.

| Tool | Input and output | Maintenance observation and trial fit |
| --- | --- | --- |
| WDumper | Filters Wikidata JSON dumps with a JSON specification and writes RDF. | Upstream repository was unarchived and last push shown was 2022-04-09. Current maintenance and hosted throughput unverified. RDF conversion adds work to preserve the native revision and snak semantics. [Upstream](https://github.com/bennofs/wdumper) |
| WDSub | Uses a Shape Expression to describe a subset from a dump. | Unarchived and last push shown was 2023-02-26. Current maintenance unverified. A candidate for a later dump-scale shape comparison. [Upstream](https://github.com/weso/wdsub) |
| KGTK | Graph toolkit with import and filtering over tabular edge files. | Unarchived, pushed 2026-07-17, and documented filter support was available. No current execution test was performed. Dump conversion and edge/qualifier joining are beyond the trial budget. [Upstream](https://github.com/usc-isi-i2/kgtk) · [Filter documentation](https://kgtk.readthedocs.io/en/latest/transform/filter/) |
| WDF (Wikibase Dump Filter, formerly wikidata-filter) | Filters a Wikibase entity JSON stream and produces newline-delimited JSON. | Upstream archived, last push shown 2026-05-09. Useful as a reference for an offline filtering design. No maintained successor or present dump compatibility verified here. [Upstream](https://github.com/maxlath/wikibase-dump-filter) |

The bounded trial uses APIs. DBpedia’s December 2026 catalogue reports 50 catalogue entries. Latest Core size is still unverified. [Wikidata subsetting comparison](https://doi.org/10.3233/SW-233491) · [DBpedia December 2026 catalogue release](https://www.dbpedia.org/blog/knowledge-graph-catalog-december-2026-release/)
