# Engram encyclopedic ontology

**Status:** Design for owner approval, 2026-12-27. This document proposes a six-class common core and a first music module. Implementation, import, and publication require a separate decision.

## 1. Source choice

Wikipedia supplies articles, page histories, and editorial context. Wikidata is the Wikimedia structured knowledge graph: items and properties have stable identifiers, and statements carry rank, qualifiers, and references. Wikidata sitelinks associate an item with a page in a particular Wikipedia edition. The article and the item have independent revision histories. Take structured claims from Wikidata and cite Wikipedia by revision when readers need context. [Wikidata data access](https://www.wikidata.org/wiki/Wikidata:Data_access) · [Wikibase JSON data model](https://www.mediawiki.org/wiki/Wikibase/DataModel/JSON)

| Source | Licence, scale and shape, checked 2026-12-27 | Decision |
| --- | --- | --- |
| Wikidata | Structured data in the main, Property, Lexeme and EntitySchema namespaces is CC0. Project data-access documentation reports over 120 million items and over 1.3 million lexemes. Site statistics returned 124,948,028 content articles and 130,817,654 total pages, which are MediaWiki counters. The official dump index showed 158,067,258,517 bytes (147.2 GiB) for the 2026-12-23 full JSON gzip, observed from metadata only. Items use instance/subclass relations in a community-maintained graph, property constraints are advisory, and the native JSON includes statement metadata. [Licensing](https://www.wikidata.org/wiki/Wikidata:Licensing) · [Data access](https://www.wikidata.org/wiki/Wikidata:Data_access) · [Site statistics](https://www.wikidata.org/w/api.php?action=query&meta=siteinfo&siprop=statistics&format=json) · [Dump index](https://dumps.wikimedia.org/wikidatawiki/entities/) | Use it for source identity, statements, and sitelinks. |
| DBpedia | The project describes extracted Wikipedia data under CC BY-SA 3.0 and GFDL. Its mapping-based ontology uses classes and RDF properties over infoboxes and extraction datasets. The project reports 21 billion triples per month across 140 editions for Marvin and describes the FlexiFusion beta as 220 million entities and 1.45 billion triples across multiple sources. Neither measures Latest Core. The project quotes approximately 900 million type triples for January 2021. A current bounded total for Latest Core and per-file licence closure remain unverified. [About](https://www.dbpedia.org/about/) · [Knowledge graphs](https://www.dbpedia.org/resources/knowledge-graphs/) · [Latest Core](https://www.dbpedia.org/resources/latest-core/) · [Ontology](https://www.dbpedia.org/resources/ontology/) | Infobox mappings, edition differences and dataset-specific terms add work. The projection does not supply the native Wikidata statement history required here. |
| YAGO 4.5 | Publisher reports 49 million entities and 109 million facts. The release page links its data licence to CC BY-SA 3.0. Upper classes and properties come from schema.org, lower classes from Wikidata, with SHACL constraints and a curated taxonomy. [4.5 release](https://yago-knowledge.org/downloads/yago-4-5) | Useful for comparing taxonomies. The cleaned projection drops or transforms source material needed for source-level audit. |
| YAGO 4.6 | Publisher reports 39 million entities and 167 million facts. Released July 2026. The release page links its data licence to CC BY 4.0. The release uses a schema.org-based graph with a Wikidata-derived taxonomy and SHACL. [4.6 release](https://yago-knowledge.org/downloads/yago-4-6) · [Project news](https://yago-knowledge.org/) | The cleaned graph would still require native Wikidata retrieval for ranks, qualifiers, redirects and revisions. Avoid introducing a second authority. |

### Data access and existing tools

Use WDQS only to discover bounded seed sets and estimate availability. Fetch authoritative revisions from the Wikibase Action API and retain the revision returned with each record. WDQS is an asynchronously updated index. Public WDQS documents a 60-second deadline per query, 60 seconds of processing per 60 seconds per client (IP plus user agent), 30 failed queries per minute and five concurrent queries per IP. These limits can change. In the trial use one request at a time, grouped entity reads, a capped retry budget, and backoff honoring Retry-After. Use maxlag for unattended Action API reads. Wikidata Action API metadata reports 50 IDs or titles per ordinary wbgetentities request (500 with higher limits) and up to 500 RecentChanges records per normal response (5,000 with higher limits). Those are response limits. Respect service load and throttling on each route. Sources checked 2026-12-27. [WDQS manual](https://www.mediawiki.org/wiki/Wikidata_Query_Service/User_Manual) · [API etiquette](https://www.mediawiki.org/wiki/API:Etiquette) · [API help for wbgetentities](https://www.wikidata.org/w/api.php?action=help&modules=wbgetentities)

For vocabulary, Music Ontology separates MusicalWork, Performance, Signal, Track and Release in RDF/OWL. Schema.org supplies a smaller public interchange vocabulary, including MusicComposition, MusicRecording, MusicAlbum, MusicRelease and MusicGroup. Use schema.org for export mappings and keep the native statement shape internally. MusicBrainz identifiers have distinct namespaces for artist, work, recording, release group and release. An identifier link does not import a MusicBrainz record. Sources checked 2026-12-27. [Music Ontology project](https://github.com/motools/musicontology) · [Schema.org MusicRecording](https://schema.org/MusicRecording) · [MusicBrainz identifiers](https://musicbrainz.org/doc/MusicBrainz_Identifier) · [MusicBrainz schema](https://musicbrainz.org/doc/MusicBrainz_Database/Schema)

## 2. Core and reuse of Engram contracts

| Class | Reason for a shared identity | Initial direct Wikidata class signals | Schema.org export |
| --- | --- | --- | --- |
| Person | Credits and participation recur across domains. | Q5 human | Person |
| Organisation | Teams and institutions recur as credited or responsible parties. | Q43229 organization, plus module-approved narrower classes | Organization |
| Place | Location references must resolve consistently across corpora. | Q17334923 physical location, plus reviewed concrete classes | Place |
| Work | Authored material needs an identity independent of its creator or edition. | Q17537576 creative work, plus approved work classes | CreativeWork |
| Event | An occurrence needs a separate identity to attach place and time. | Q1190554 occurrence and Q1656682 planned event, scoped to evidenced occurrences | Event |
| Concept | Controlled categories used by multiple entities need shared labels and identity. | Q151885 concept, plus reviewed categories | DefinedTerm for local vocabulary entries, otherwise Thing |

These signals are an allowlist, applied to **direct** instance-of values, plus explicitly enumerated class paths or a reviewed item override. A root alone sets no discovery policy. The module below may refine a core class without creating a new item node. Each full item has exactly one canonical identifier and one selected core type, with source type assertions retained separately. Quarantine incompatible candidates. Every enabled language has at most one preferred label per item and zero or more aliases. A missing label falls back within the approved languages, then to the QID. The item URI maps to schema.org identifier via PropertyValue, labels to name, aliases to alternateName. Keep upstream statements independent of export language.

| Core property | Endpoints or value | Local cardinality per subject after projection | Source and schema.org export |
| --- | --- | --- | --- |
| Source types | Wikidata class IDs | 0..* retained, one accepted local type for a full item | P31 instance of. Export the chosen schema.org type. |
| Broader class | Approved category to category | 0..* | P279 subclass of. Keep for classifier or reviewed hierarchy, with no general schema.org subclass mapping. |
| Location | Event → Place | 0..* | P276 location → location |
| Membership | Person or Organisation → Organisation | 0..* | P463 member of → memberOf |
| Part | Work → Work | 0..* | P527 has part(s), or inverse of P361 part of after type checks → hasPart |
| Public external identifier | Scheme plus value | 0..*, distinct by scheme and value | Allowlisted properties only → identifier as PropertyValue, with public URI exposed as a link after validation. |

All inverse degrees here are 0..*. Collection limits are separate from semantic multiplicity. Do not impose required music fields on source items, including works with no credited composer. A duplicate graph pair can have several underlying statement records. For the typed reference tables, split any relation with several eligible endpoint types into one table per allowed endpoint pair. The graph API may present them under one semantic verb. Schema.org interchange omits information it cannot represent directly. The statement data retains the semantics.

Reuse the YAML profile and project config, typed `data_model` node keys and endpoint declarations, reference rows keyed by node and relation type, evidence and validation reports, and immutable manifest/content pins. Use the reference-standard convention for source-backed classifications and, where a reviewed registry has parent-child arcs, its declarative hierarchy output. Rebuild hierarchies from accepted edges and preserve the source IDs. Multiple parents are permitted for a curated DAG. Reject cycles from the derived hierarchy and preserve the source assertions for review. Avoid importing Wikidata's entire class hierarchy.

Use the installed Engram profile validator for the resulting composed profile and local table projection. Validate external references and closure separately. Required additions are the bounded source selector, pinned mapping tables and scoped composition, QID resolver, statement and citation ingestion with revision-aware losses and removals, snapshot membership and atomic refresh, and local QA for boundary references, rights and suppression. Profile validation alone cannot verify source truth or licence, and ordinary local graph endpoints require local nodes. Compose a self-contained profile with core types and the module relation definitions before validating. Preserve separately the exact core pin used to generate it. A future registry submission would need publisher authority, separate source/code and content pins, and licence closure under that policy. Keep article text outside the CC0 fact package and outside the third-party proposal's MIT/Apache-2.0/CC0 closure.

Repository baseline: [Dataprep profiles](SPEC_ONTOLOGY_DATAPREP_PROFILES.md) · [Shared metamodel and lineage registry](SPEC_ENGRAM_METAMODEL_AND_LINEAGE_REGISTRY.md) · [Third-party lineage registration](SPEC_ENGRAM_THIRD_PARTY_LINEAGE_REGISTRATION.md) · [Hierarchy artifacts](SPEC_ONTOLOGY_HIERARCHIES.md) · [Reference standard](../profiles/reference-standard/v1/profile.yaml) · [Packaged edition](../engram-ontologies/profiles/client-sourcing-fr/0.1.0/profile.yaml) · [Validation record](../engram-ontologies/VALIDATION.md)

## 3. Identity and lifecycle

- Address each item as `wd:Q…`, with one canonical row per terminal QID across modules. Preserve the originally seen subject or value QID on statements. Resolve only explicit Wikidata redirects, save alias, target and observation revision/time, and rekey projected joins without rewriting historical statements. Detect redirect loops and cap chains at eight hops. Hold unresolved cases for review.
- On a confirmed merge, route both old and new lookups to the surviving item. Re-fetch the survivor's statements and apply each module's admission rules. Keep any duplicate projected pair once, with all supporting statement IDs. A confirmed deletion or suppression removes current visible claims and marks joins unavailable. A tombstone retains only the permitted identifier and status when safe. Failed requests, stale search results, timeouts, missing access, and incomplete scans cannot trigger deletion.
- Module membership and evidence contributions are distinct from canonical identity. If music and a future history module both reference the same city, they share its QID. On music removal, drop its memberships and evidence contributions, then keep anything rooted by history. A reclaim pass can drop unowned rows only after checking incoming live memberships or references and the retention rules. No module depends on another module's storage for its own boundary identifiers.
- Link MusicBrainz artists (P434), works (P435), recordings (P4404), release groups (P436) and releases (P5813) as typed identifiers. ISNI (P213) is an optional party identifier. Preserve value and provenance, validate the published syntax and allowed source type, and flag collisions or contradictory links. External IDs and identical labels do not establish QID equivalence. A release-group identifier alone never proves a particular pressing or digital edition.

## 4. Module contract

Each immutable module definition pins the core's exact version and content digest and declares an exact module version, a statement encoding version, seed rules, direct-class and reviewed-path allowlists, relation and qualifier allowlists, languages, quotas, overrides with evidence, and licence policy. Pin the module definition and actual data snapshot separately. Schema changes use the repository compatibility checks and explicit migration for breaking changes. Refreshing facts with the same rules produces a new data snapshot. A stricter policy or identity/class change requires a new contract version and revalidation.

Music admits core types only as specified in §5. Allow P31 and scoped P279 for typing, core P276, P463, P527 and P361 where endpoints apply, and the predicates and external identifiers in §§3 and 5. Keep labels, aliases and citation links for English and French. If the accepted subject points outside the module, preserve the QID and source statement as a boundary reference with a reason (outside selector, quota, type uncertain, unavailable or suppressed as policy permits). Do not create an invented local type or a graph edge with a missing endpoint. The relation can materialize when both endpoints are admitted and compatible. A missing target and a source assertion of no value have distinct states.

For the proposed trial, cap full entities at 3,600 and distinct boundary references at 7,200 per active snapshot. Cap retained statements at 60,000, including up to 100 per entity, and cap staged plus active on-disk data below 50 MB. Reject an overflowing candidate as a unit, record why, and mark coverage as incomplete. Never retain a partial set of conflicting statements for one accepted subject and property. Keep one active and one staging snapshot only, with a rollback pointer during the switch and a tested recovery path. If staging cannot fit alongside active storage, reduce selection and rerun the bounded plan before publishing.

Mount an added, updated or removed module by validating the complete prospective view, updating membership and provenance ownership, then swapping one generation pointer atomically. Writers detect a changed generation and retry against the new base. Replaying a published snapshot is idempotent. Any failed check leaves the currently readable view intact. The current view selects one accepted canonical observation per QID from active compatible observations, with revision recorded and disagreements visible. Module-pinned views can still answer as of their own accepted build. A removed module cannot take ownership of the common core or invalidate another module's pins.

## 5. First module: music

| Music category | Core class and accepted Wikidata signals | Schema.org export |
| --- | --- | --- |
| Composer, performer | Person via Q5 when retained from a curated historic cohort. P86 or P175 assigns the contextual credit. Occupation P106 (for example Q36834 composer or Q177220 singer) can annotate the role without inventing a credit. | Person, with composer or byArtist as appropriate |
| Group | Organisation via Q215380 musical group. Review direct narrower classes before inclusion. | MusicGroup |
| Musical work | Work with direct Q2188189 musical work, Q105543609 musical work/composition, Q207628 composed musical work, or Q9734 symphony when asserted as an instance type. | MusicComposition |
| Recording | Work with recording facet. Direct Q7302866 audio track or Q55850593 music track with vocals requires recording evidence such as P2550 and a distinct recording identity, with no incompatible type. | MusicRecording |
| Album | Work with album or release-group facet via Q482994 album. Add Q169930 extended play and Q134556 single only when release-group evidence and type agree. | MusicAlbum for albums and aggregate releases |
| Specific release | Work with release facet. Accept direct Q108352648 album release, Q108352496 single release and Q108346556 extended play release once enabled, with a separately identified edition. Allow reviewed overrides with P5813 and edition evidence. Keep these classes at the trial boundary by default. | MusicRelease |
| Genre | Concept via Q188451 music genre or approved direct subclasses used as category items. | genre via localized text or a term URI where supported |
| Role | Concept using a reviewed list of role items, initially Q36834 composer, Q177220 singer and Q486748 pianist when used as role values. Project from P106 or P3831, with the statement scope retained. | Role wrapper where supported |
| Instrument | Concept via Q34379 musical instrument, Q110295396 type of musical instrument or approved direct narrower classes. This models instrument kinds. | DefinedTerm, with local instrument relation |

| Accepted music relation or attribute | Source and endpoint rule | Outgoing multiplicity |
| --- | --- | --- |
| composedBy | P86 composer, work → Person. | 0..* |
| performedBy | P175 performer, work/recording/album → Person or Organisation. An album credit stays on the album. | 0..* |
| recordingOf | P2550 recording or performance of, accepted recording → musical work only. Keep a performance claim in source data unless an explicit performance mapping is enabled. | 0..* |
| includesTrack | P658 tracklist, album/release → accepted recording. Keep ambiguous tracks in boundary facts. Use an explicit ordinal qualifier if allowed, without treating retrieval order as sequencing. | 0..* |
| hasGenre | P136 genre, Work or Organisation → Concept with genre facet. | 0..* |
| usesInstrument | P1303 instrument, Person or Organisation → Concept with instrument-kind facet. | 0..* |
| occupation | P106 occupation, Person → reviewed role Concept only. | 0..* |
| publishedOn | P577 publication date on albums and specific releases, preserving date precision and qualifiers. | 0..* |

All inverse degrees are 0..*. Source constraints may allow wider or different uses. The module applies these narrower endpoints and records withheld projections.

A composition persists across recordings, arrangements and reissues. A recording denotes an identifiable captured rendition or mix. A release is a particular publication with edition-specific metadata. An album may represent a family of releases. Position on a tracklist is scoped to that album or edition. Neither a shared title nor a tracklist entry licenses an inferred work-to-recording identity. Do not automatically follow P279 transitively. Wikidata places Q7302866 under musical work as well as other classes, and Q134556 under audio track as well as its publication grouping. P31/QID allowlists with purpose-specific evidence outrank those generic superclass paths. Preserve the source types, reject proposed edges that rely on ambiguous typing, and label unresolved records in trial metrics.

## 6. Statements and evidence

Keep one revision-scoped observation per Wikibase statement GUID and source entity revision. Store the original subject, predicate, mainsnak type, datatype and value, Wikibase rank, allowed qualifier snaks, reference entries and reference hashes, approved canonicalization decisions, upstream entity revision and timestamp, actual fetch time in UTC, and the mapping contract pin. Preserve precision for times, calendar and before/after fields where present, language on monolingual strings, and amount/unit/bounds on quantities. Retain the ordering metadata supplied for qualifiers and references if available. An evidence row identifies the exact Wikidata entity revision and GUID, even for unreferenced statements. Upstream references add their own evidence (for example P248 stated in, P854 reference URL, and P813 retrieved). The reference's supplied retrieval date differs from the date Engram fetched the statement.

Allow P580 and P582 for dates, P3831 for roles, and P1545 for track order, subject to Wikidata constraint and module checks. Preserve all permitted ranks, including deprecated, with their references and qualifiers. Retain permitted reference values and record policy exclusions and their counts. If filtering would remove material needed to interpret a statement, retain a permissible summary or withhold the statement from projections. An unreferenced upstream claim stays visibly unreferenced. Use the existing evidence link model for the Wikidata revision observation and for upstream locator records. Keep structured snaks losslessly for admitted fields in a pinned payload attached to the evidence/statement layer. The tabular projection may use typed scalar fields and a serialized JSON string with separate payload validation. The native profile validates rows and endpoint closure. It does not validate Wikibase snaks, revision ordering or ownership.

Default display uses eligible preferred claims when available, otherwise eligible normal claims. Deprecated claims remain auditable under retention policy. Keep overlapping and contradictory claims as separate GUIDs, including two same-rank alternatives. Flag disagreements when values and qualifiers describe the same scope, and allow the reader to see the reason and sources. Rank expresses a source preference. A suppression or correction must be visible in refresh metadata with only permitted content.

| Source observation | Meaning in Engram |
| --- | --- |
| `value` | Structured value. A QID with an unavailable target remains a value with unresolved resolution. |
| `somevalue` | A value is asserted to exist but is unknown. |
| `novalue` | The source explicitly asserts no value within the statement's scope. |
| No claim after complete retrieval | No assertion in that observation. |
| Omitted by policy, failed retrieval or unavailable source | Coverage exception with an explicit reason. |

Source checked 2026-12-27. [Wikibase JSON data model](https://www.mediawiki.org/wiki/Wikibase/DataModel/JSON)

## 7. Wikipedia evidence and rights

Store `{wiki, language, pageId, revisionId, titleAtRevision, permalink, revisionTimestamp, retrievedAt, licence, attributionUrl}` separately from facts. Verify page and revision identity via the language edition's Action API before citing them. Use `Special:PermanentLink/<revision>` and the article history for attribution, and log any section locator. A redirect or a title change triggers a new observation after verifying the destination. Keep the originally verified citation unless its revision is suppressed or inaccessible. A Wikidata sitelink alone does not pin a citation.

The trial should publish links and attribution metadata only. Wikidata structured data can be redistributed under CC0 subject to source and privacy policy. If the owner later authorizes excerpts, record the applicable terms per revision and edition. For Wikipedia text available under CC BY-SA 4.0, provide attribution to contributors (for example the article URL/history), link the licence, mark changes, and distribute adaptations under compatible share-alike terms. Imported text can require extra attribution, and files, lyrics, quotations and non-free material can have separate rights. Exclude them unless separately cleared. Keep any later excerpt store and export under its own rights manifest and never mix its text into the CC0 package. Sources checked 2026-12-27. [Wikimedia Terms of Use, section 7](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) · [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) · [MediaWiki Revisions API](https://www.mediawiki.org/wiki/API:Revisions)

## 8. Refresh and removal

1. Record each admitted QID's fetched revision and last complete module snapshot with retrieval window and discovery inputs. Poll RecentChanges with an overlap and a persisted continuation cursor when using that feed. Deduplicate events and include relevant log events as hints. On each explicit refresh, sweep the known IDs and resolve redirects and availability in batches. A single global revision number cannot prove that all updates for a subset were seen.
2. Fetch changes for known QIDs by comparing the current entity revision and observing a full revision when changed. Diff admitted statement GUIDs and values including qualifiers, references and rank. Also refresh observed redirects, approved class rules and their dependent projections, plus sitelinks and any cited page's availability. Re-evaluate selection periodically for new and newly eligible items. Resume after RecentChanges retention gaps by sweeping the pinned cohort and rerunning bounded discovery.
3. Stage tombstones for confirmed source removals and membership changes for confirmed departures. A discovery timeout, a truncated selector or a changed ordering of capped results cannot prove a departure. A newly ineligible item loses that module's contribution after a complete check against the pinned selector. Purge suppressed material from visible data, caches and rollback generations according to retention policy. Otherwise retain minimal permitted audit evidence.
4. Validate and publish a complete generation with its cursor and coverage together. Run a replay, merge, removal and rollback drill. A module uninstall follows the same generation switch and ownership accounting.

Sources checked 2026-12-27. [RecentChanges API](https://www.mediawiki.org/wiki/API:RecentChanges) · [Revisions API](https://www.mediawiki.org/wiki/API:Revisions)

## 9. Proposed trial

Use four seed strata: albums (direct Q482994), compositions (direct Q105543609), tracks with vocals (direct Q55850593 and a P2550 target), and musical groups (direct Q215380). Query WDQS one stratum at a time. Save the first distinct bounded candidate set, timestamp and queries as immutable selection inputs. From each saved set, deduplicate and traverse in ascending numeric QID order with a 750-seed quota. WDQS's unordered bounded result is not a cross-run ordering guarantee or a representative random sample. Add up to 600 typed context entities from one approved link hop, using the same stored cohort and a stable priority order (recording-to-work, album track, credited group, permitted historical person, genre and instrument). No further crawl. Only explicitly approved historical people can enter the trial. Membership of living or uncertain persons is out of scope. Restrict the trial to structured facts and cited English and French articles. Show language gaps.

For sizing, on 2026-12-27 the public WDQS returned **1,201** for each of the four strata using the capped distinct counts below. Direct Q7302866 audio track also hit that cap. These are lower bounds for discovery on that index. Overlap and the number meeting revision-level, rights and typing rules are unmeasured. The target is **2,500–3,600 full entities** after filtering. Report actual counts by stratum and record shortfalls. Add the worked example as a separately pinned QA fixture. [WDQS endpoint](https://query.wikidata.org/)

```sparql
# Rerun separately with Q105543609 or Q215380 for the other direct strata.
SELECT (COUNT(*) AS ?n) WHERE {
  { SELECT DISTINCT ?item WHERE { ?item wdt:P31 wd:Q482994 . } LIMIT 1201 }
}

# Track-with-vocals stratum, with a source relation to the underlying work.
SELECT (COUNT(*) AS ?n) WHERE {
  { SELECT DISTINCT ?item WHERE {
      ?item wdt:P31 wd:Q55850593 ; wdt:P2550 ?work .
    } LIMIT 1201
  }
}
```

Budget about 15–20 MB per generation assuming 3,000 entities, 42,000 retained statements averaging 320 bytes after projection, plus entity rows, boundary IDs, provenance and indexes. Budget under 50 MB peak for active and staging generations, with a 20 MB cap per generation and 8 MB for buffers and reports. Measure actual serialized size from the first 100 candidates and lower the quota before writing an over-budget generation. Stream source responses through bounded buffers and discard unneeded payloads. A 3,600-item accepted cohort takes at least 72 entity calls at 50 per batch. Refusals, discovery, and boundary checks add calls. Budget up to 180 requests for one trial run, including verification and retries, with a 5–20 minute machine-time estimate based on 1–4 seconds per sequential call and allowance for validation and backoff. Suspend and report partial coverage if service throttling persists. Budget one to two person-days to review sampled types, evidence, and the lifecycle drill, separate from implementation. These are planning estimates.

### Acceptance and example questions

- A complete run admits at least 2,500 full entities within the requested limits. For each stratum report candidate, accepted, conflicted, refused and boundary counts, English/French label coverage, source reference coverage, and usable relation coverage. Target at least 95% of admitted entities with a usable label in one trial language and at least 80% of admitted recording seeds with a validated local work or explicitly unresolved work link.
- Review 100 admitted entities drawn across the four strata and context types, and 40 rejected or boundary cases. Allow at most two wrong core types per 100 reviewed and zero work/recording/release conflations in the review. Require zero duplicate canonical QIDs, dangling projected endpoints or missing provenance on projected facts. Track unresolved MusicBrainz collisions without merging.
- Check all ten questions below against hand-labeled cases. Require correct answers for every applicable fixture case and an explicit missing, conflicted or out-of-scope result for each negative control. On the broader trial, require at least eight of the ten question types to return a sourced positive example. Test add, refresh, redirect, deletion, suppression, rollback, and removal with a second module sharing a QID. The second module must still resolve the entity and its own evidence after music is removed.

1. Who is credited as composer of Beethoven's Symphony No. 9?
2. Which group is credited as performer on Abbey Road?
3. Which item is the composition behind the Abbey Road recording of Come Together?
4. Which local recording is in position one on Abbey Road, and where is that position stated?
5. Which genres are attached to The Beatles, and which genre targets are outside this module?
6. Can a band's record survive when a second module still references it after the music module is removed?
7. What MusicBrainz links distinguish the recording, its composition, and the album's release group?
8. Is a specific edition of Abbey Road established by the release-group identifier?
9. Which English Wikipedia revision can be cited for Abbey Road, and how would readers reach its attribution?
10. What ranks, qualifiers and references support a disputed credit, and how does a removed claim differ from an assertion of no value?

## 10. Risks and owner decisions

- **Vandalism and recency.** Ranks and citations can be changed by source editors. Compare revisions, review unexpected type or identifier changes, and quarantine large contraction or suspicious edits. Keep a working previous generation subject to suppression rules.
- **Coverage and bias.** English and French labels, Wikidata's music editor coverage, and available identifier links skew the trial. Publish the observed denominators and audit cases across the strata. Avoid making absence or country/language coverage claims from the trial.
- **Living people and takedowns.** Use a reviewed historical-person allowlist. Exclude identifying or sensitive details and biography text from the trial, and filter reference URLs and descriptions for personal data. Omit unapproved person targets from public payloads when even an ID would disclose excluded information. Keep a route to delete cached and retired data as needed. [Wikipedia biographies of living persons policy, checked 2026-12-27](https://en.wikipedia.org/wiki/Wikipedia:Biographies_of_living_persons)
- **Owner approval.** Confirm the trial cohort and disk ceiling, English/French priority, links-only article policy, historical-person rule, and who owns type and takedown reviews. Decide whether to include specific release editions in the first trial or keep their links at the boundary. Recommended first pass is links only, a historical allowlist, and release-group coverage with specific releases held at the boundary until separately sampled. Set expected refresh cadence after measuring the run and before approving publication. Build only after validation of this design.

## Worked example

This excerpt uses the packaged reference edition's `profile.yaml` and `reference.json` conventions. It has ten real QIDs. Jazz, piano, and the composer role are vocabulary entries, independent of any music claim in this excerpt. The YAML is the subset needed to illustrate the fixture. The statements and citation following the rows are evidence excerpts. Other statements from those revisions are outside the fixture and omission implies no assertion about them. The YAML and graph projection of the rows were checked with Engram’s native validators. Production ingestion and evidence serialization remain design work.

```yaml
id: encyclopedic-music-example
version: "0.1.0"
default_language: en
citation_policy: {minimum_granularity: file, require_source_file: true}
data_model:
  format: engram.data-model/0.1.0
  enums:
    workFacet: {kind: enum, values: [composition, recording, album]}
    conceptFacet: {kind: enum, values: [genre, instrument, role]}
node_types:
  Person:
    key: &idKey [id]
    attributes: &entityFields
      - {name: id, type: {kind: string, minLength: 1}, nullable: false}
      - {name: label, type: {kind: string, minLength: 1}, nullable: false}
  Organisation: {key: *idKey, attributes: *entityFields}
  Work:
    key: *idKey
    attributes:
      - {name: id, type: {kind: string, minLength: 1}, nullable: false}
      - {name: label, type: {kind: string, minLength: 1}, nullable: false}
      - {name: facet, type: {enumRef: workFacet}, nullable: false}
  Concept:
    key: *idKey
    attributes:
      - {name: id, type: {kind: string, minLength: 1}, nullable: false}
      - {name: label, type: {kind: string, minLength: 1}, nullable: false}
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
  includesTrack: {source: Work, target: Work, cardinality: *any, key: *pair, attributes: *pairFields, endpoints: *ends}
  groupGenre: {source: Organisation, target: Concept, cardinality: *any, key: *pair, attributes: *pairFields, endpoints: *ends}
```

```json
{
  "profile": "encyclopedic-music-example@0.1.0",
  "nodes": {
    "Person": [
      {"id": "wd:Q255", "label": "Ludwig van Beethoven"}
    ],
    "Organisation": [
      {"id": "wd:Q1299", "label": "The Beatles"}
    ],
    "Work": [
      {"id": "wd:Q11989", "label": "Symphony No. 9", "facet": "composition"},
      {"id": "wd:Q210482", "label": "Come Together", "facet": "composition"},
      {"id": "wd:Q60711674", "label": "Come Together", "facet": "recording"},
      {"id": "wd:Q173643", "label": "Abbey Road", "facet": "album"}
    ],
    "Concept": [
      {"id": "wd:Q11399", "label": "rock music", "facet": "genre"},
      {"id": "wd:Q8341", "label": "jazz", "facet": "genre"},
      {"id": "wd:Q5994", "label": "piano", "facet": "instrument"},
      {"id": "wd:Q36834", "label": "composer", "facet": "role"}
    ]
  },
  "relations": {
    "composedBy": [{"src": "wd:Q11989", "dst": "wd:Q255"}],
    "performedByGroup": [
      {"src": "wd:Q173643", "dst": "wd:Q1299"},
      {"src": "wd:Q60711674", "dst": "wd:Q1299"}
    ],
    "recordingOf": [{"src": "wd:Q60711674", "dst": "wd:Q210482"}],
    "includesTrack": [{"src": "wd:Q173643", "dst": "wd:Q60711674"}],
    "groupGenre": [{"src": "wd:Q1299", "dst": "wd:Q11399"}]
  }
}
```

The following claims were read on 2026-12-27. All have value snaks. The evidence excerpts display selected fields and reference hashes. In production the permitted structured fields and exact retrieval timestamps travel with the snapshot.

| Subject revision | Predicate, value and rank | Source GUID and reference/qualifier excerpt |
| --- | --- | --- |
| Q11989, [2583023300](https://www.wikidata.org/wiki/Special:PermanentLink/2583023300) | P86 → Q255, normal | `q11989$A1ECF797-66A9-4D6D-BF7C-B2B301B259B0`. Reference `b1b93d4c954a56b923dedf78203cfcdb58870671` names Archivio Storico Ricordi with retrieval date 2021-10-20. |
| Q173643, [2588780447](https://www.wikidata.org/wiki/Special:PermanentLink/2588780447) | P175 → Q1299, normal | `q173643$E63BD54E-8B02-4472-8565-3AB99BD448C4`. No upstream reference on this statement. |
| Same album revision | P658 → Q60711674, normal | `Q173643$3272666d-4d9e-2471-d5b3-87f13c5f63e1`. P1545 string `01`. Reference `9406c2d20a4c7469ffc5242d1a3d96f88e0a6a5c` contains P813 2019-01-20. A duration qualifier is present upstream and is outside the trial allowlist. |
| Q60711674, [2296335285](https://www.wikidata.org/wiki/Special:PermanentLink/2296335285) | P2550 → Q210482, normal | `Q60711674$2648b6ab-43f9-6134-bb9e-8a9a41c6de5b`. Same retrieval-date reference. |
| Same recording revision | P175 → Q1299, normal | `Q60711674$d2492211-4e12-d748-45cb-c15844ee775e`. Same retrieval-date reference. |
| Q1299, [2588364806](https://www.wikidata.org/wiki/Special:PermanentLink/2588364806) | P136 → Q11399, normal | `q1299$01125537-7CAD-4F88-B0AC-09A85291C9CA`. No upstream reference on this statement. Other genre statements remain outside the fixture. |

Typed external identifier examples read from the source revisions: [Abbey Road release group](https://musicbrainz.org/release-group/9162580e-5df4-32de-80cc-f45a8d8a9b1d) (P436), [Come Together composition](https://musicbrainz.org/work/bcd490e5-dac7-3b8a-b423-ae17e1209f3d) (P435, Wikidata [revision 2567844682](https://www.wikidata.org/wiki/Special:PermanentLink/2567844682)), and [Come Together recording](https://musicbrainz.org/recording/485bbe7f-d0f7-4ffe-8adb-0f1093dd2dbf) (P4404). These links reflect observed Wikidata statements. The target pages' cataloguing has not been independently audited.

The article citation for the album is English Wikipedia, page 926304, title *Abbey Road*, revision 1393156407 dated 2026-12-24T17:28:22Z, checked 2026-12-27. Cite Wikipedia contributors under CC BY-SA 4.0 for eligible text, with the revision link and its history. This fixture contains no article text. [Permanent link](https://en.wikipedia.org/wiki/Special:PermanentLink/1393156407) · [Contributors and history](https://en.wikipedia.org/w/index.php?title=Abbey_Road&action=history) · [Revision metadata](https://en.wikipedia.org/w/api.php?action=query&titles=Abbey%20Road&prop=revisions&rvprop=ids%7Ctimestamp&rvlimit=1&format=json)

## Verification notes

### Wikidata identifiers and constraints

Checked English labels, entity kinds, available instance/subclass claims and property constraint statements on 2026-12-27 using Wikidata's Action API. Class entities are items. Their P31/P279 statements describe classification and do not impose application cardinality. The allowlists above are Engram decisions. For properties the checks below list the constraints most relevant to the design, omitting incidental exceptions and display guidance. Property constraints may include restriction scopes, severities and exceptions. Their latest values must be captured again with source revisions when a real profile is pinned. [Wikidata property constraints](https://www.wikidata.org/wiki/Help:Property_constraints_portal) · [Class and property lookup API](https://www.wikidata.org/w/api.php?action=help&modules=wbgetentities)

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

The published tool comparison documents all four approaches on dump-scale input. This trial uses the bounded query and entity APIs, avoiding a full-dump dependency. DBpedia's December 2026 catalogue release lists 50 catalogued knowledge graphs and explicitly describes catalogue metadata. It supplies no new size estimate for the DBpedia extraction itself. [Wikidata subsetting comparison](https://doi.org/10.3233/SW-233491) · [DBpedia December 2026 catalogue release](https://www.dbpedia.org/blog/knowledge-graph-catalog-december-2026-release/)
