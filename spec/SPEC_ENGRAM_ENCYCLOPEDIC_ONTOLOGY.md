# Engram encyclopedic ontology

Design for review · 2026-12-27

The ontology defines which statements Engram can express and check. The [knowledge pack contract](SPEC_ENGRAM_KNOWLEDGE_PACKS.md) governs the records that satisfy it. Removing every pack must leave a complete, usable model.

## 1. What belongs to the model?

**Remove the proposed value while keeping the type.** A value belongs to the model only if a constraint or another type depends on that particular value. Name the rule that would change before adding a closed enumeration or a versioned controlled vocabulary. If only facts, labels or search results change, the value belongs to knowledge. A small, stable or curated list alone does not qualify.

| Domain | What a rule depends on | Where the values go in this edition |
| --- | --- | --- |
| Genres | The target of `hasGenre` must be a genre. | Genre is a type. The open list of genres and their hierarchy are knowledge. |
| Countries | A publication country must satisfy the country subtype of Place. | Countries, names, borders and codes are knowledge. A code format can be a constraint. |
| Instruments | `usesInstrument` requires an instrument kind. | Kinds and their families are knowledge. An individual physical instrument falls outside this mapping. |
| Occupations | An occupation differs from a role on a particular credit. | The two contexts are modelled separately. Occupation names and assignments are knowledge. |
| Musical keys | `tonality` checks the target type. No rule distinguishes major from minor. | Keys and modes, including major and minor, are Concept records in the knowledge pack. |
| `workFacet` | Only a recording can be the target of `includesTrack`. Only a composition can be the target of `recordingOf`. | The model enumerates `composition`, `recording`, `releaseGroup` and `release`. A work's assignment is knowledge. |
| `externalId` schemes | Each scheme selects its syntax, eligible type or facet, and identity test (§4). | The model fixes the six schemes in §4. Identifier values and verification results are knowledge. |

## 2. Version and core

The proposed profiles `encyclopedic-core@0.1.0` and `encyclopedic-music@0.1.0` use `data_model.format = engram.data-model/0.1.0`. That spelling fixes the top-level `version` to the string `0.1.0`. For the first change to either profile, use `engram.data-model/1`, which admits `2` or `2.x.y` (`src/model-schemas.ts:12–36`). Start at `2.0.0`, then use full triples such as `2.0.1` for documentation and `2.1.0` for additions. A breaking successor gets a new profile ID starting at `2.0.0` and an explicit predecessor and migration. Check compatibility even across the format change.

Pin each profile by namespace, `id@version` and normalized profile digest. Verify with `buildProfileVersionIndex` and compare ordinary `bundleProfile` bundles. Canonical export of a major-2 profile requires a registered alias for that exact ID, version and digest. Refuse that export without a binding (`src/profile-version-index.ts:17–52`, `src/ontology-profile.ts:632–654`, `src/profile-bundle.ts:599–604,845–852,868–900`). Keep [lineage](SPEC_ENGRAM_METAMODEL_AND_LINEAGE_REGISTRY.md) metadata outside the typed profile.

**Composition.** Verify the exact core pin, copy its declarations once, then add the music enums, fields and relations in name order. Preserve core keys and field types. Reject collisions, missing endpoints and conflicting base pins. Emit one closed [profile](SPEC_ONTOLOGY_DATAPREP_PROFILES.md) with the music ID, version and header. Set the registration's `baseRef` to the core pin. Pin the extension input and resulting profile separately. A new core pin requires a new composition and version.

Validate the flattened document with `validateOntologyProfile` (`src/ontology-profile.ts:330–376,449–470`). Use one source and one target type per relation. When one endpoint allows several types, give its Organisation variant the suffix `Group`. A separate pinned validator checks facet restrictions, JSON field contents, evidence and scoped conflicts.

The independent mapping `wikidata-encyclopedic@0.1.0` binds both profile pins and the validator digest. A change to either pin, a class path, property meaning, evidence requirement or precedence rule requires a new mapping version and digest. Q codes below are class tests and P codes designate properties.

| Core type | Purpose | Direct P31 (instance of) signals | Schema.org export |
| --- | --- | --- | --- |
| Person | Individual credits and participation | Q5 human | Person |
| Organisation | Collective credits and membership | Q43229 organization | Organization |
| Place | Shared geographic context | Q17334923 physical location, Q2221906 geographic location, Q486972 human settlement, Q515 city, Q6256 country | Place |
| Work | Authored or recorded material | Q17537576 creative work | CreativeWork |
| Event | Time and place of an occurrence | Q1190554 occurrence, Q1656682 planned event | Event |
| Concept | Reusable terms and categories | Q151885 concept | DefinedTerm where applicable, otherwise Thing |

Each full node has one nonempty namespaced string `id`, one core type, at most one preferred label per language and zero or more aliases per language. Export as `identifier`, `name` and `alternateName`. For display fall back to another enabled language, then to the ID. Source types are multivalued. Use direct signals including the refinements below. A P279 subclass path counts only when explicitly listed in the mapping version. Initially no indirect paths are enabled. Broader signals compatible with a refinement are redundant. Withhold conflicting classifications pending revision-specific review.

Each relation has zero to many neighbours in either direction. Each table declares non-null `src` and `dst` of the same type and bounds as the respective node IDs. Bind them through `endpoints.source` and `endpoints.target` to `[id]` on the corresponding type. Use `[src, dst]` as the key except for occurrences. Preserve all supporting statements and their scopes.

| Relation | Endpoints and mapping |
| --- | --- |
| `location` | Event → Place via P276. |
| `memberOf` | Person → Organisation via P463 or inverse P527. Use `memberOfGroup` for Organisation → Organisation via P463. |
| `hasPart` | Work → Work via P527 or inverse P361. Music narrows this below. |
| `broader` | Concept → Concept via reviewed P279. Allow multiple parents. Withhold cyclic links from the [hierarchy](SPEC_ONTOLOGY_HIERARCHIES.md). |

## 3. Music refinements

| Type or facet | Direct class signals and additional conditions | Schema.org export |
| --- | --- | --- |
| Organisation with musical group subtype | Q215380 musical group | MusicGroup |
| Work · `composition` | Q2188189 musical work, Q105543609 musical work/composition, Q207628 composed musical work, Q9734 symphony | MusicComposition |
| Work · `recording` | Q7302866 audio track or Q55850593 music track with vocals, plus capture identity | MusicRecording |
| Work · `releaseGroup` | Q482994 album, Q169930 extended play or Q134556 single, plus group identity | MusicAlbum where applicable |
| Work · `release` | Q108352648 album release, Q108352496 single release or Q108346556 extended play release, plus specific edition identity | MusicRelease |
| Concept · `genre` | Q188451 music genre | DefinedTerm or localized term |
| Concept · `instrumentKind` | Q110295396 type of musical instrument, or Q34379 musical instrument with independent evidence of a kind | DefinedTerm |
| Concept · `occupation` | Q12737077 occupation | DefinedTerm |
| Concept · `tonality` | Q192822 tonal system or Q731978 mode | DefinedTerm |

Music adds a required `Work.workFacet` field referencing the four-value enum in §1. A composition can have many captures. A recording identifies a particular take and mix. A release group collects editions. A release identifies one edition. A track is an occurrence on a list. Performance events (Q35140), venues and premieres are outside music v1. A live capture can independently satisfy the recording rule.

**Identity test for captures, release groups and editions.** Require the matching class plus either a single eligible identifier from §4 (P4404, P436 or P5813 respectively) or a reviewed catalogue citation identifying that facet. A compatible, syntactically valid and uncontested identifier observed in Wikidata suffices even with retrieval-date-only provenance. Mark it source-less and unaudited in that case. An incompatible identifier stays evidence only. An audio-track ancestor of a single, P2550 alone, a title or a duration cannot establish capture identity. Quarantine competing direct facets until a revision-pinned adjudication or a source split resolves them.

Reuse a recording across positions and reissues when the canonical capture is unchanged. Different takes or mixes require separate recordings. Across distinct source IDs, require reviewed evidence of the same take and mix before linking identities. A shared external ID alone triggers collision review.

| Relation or field | Mapping and constraints |
| --- | --- |
| `composedBy` | P86 composition → Person or musical group. Use `composedByGroup` for the Organisation table. Export as `composer`. |
| `performedBy` | P175 recording, release group or release → Person or musical group. Preserve the credited facet. Composition-level assertions stay evidence only. Use `performedByGroup` for the Organisation table. Export as `byArtist` where supported. |
| `recordingOf` | P2550 recording → composition. |
| `hasPart` | P527 or inverse P361 between compositions only. Neither property projects tracks or parts of recordings, release groups or editions. |
| `includesTrack` | P658 release group or release → recording. Key `[src, statementGuid]`. Keep the raw P1545 position string, including leading zeroes, and optional P2047 duration with unit and bounds. Each is nullable and single per occurrence. Conflicts yield null and a flag, with the alternatives retained as evidence. |
| `hasGenre` | P136 music Work or musical group → genre. |
| `usesInstrument` | P1303 Person or musical group → instrument kind. |
| `occupation` | P106 Person → occupation. P3831 and P2868 qualify the object and subject of a particular statement. Neither occupation nor role creates a credit. |
| `tonality` | P826 composition → Concept of the tonality subtype. Store the key or mode as the target alone. Omit separate tonic, alteration and mode attributes. Never infer them from a title. |
| `publishedOn` | P577 on a release group or release. Preserve precision, calendar and uncertainty. Single only within an identified edition, market and publication event. Music uses Place only for P291 publication place or P17 country on this field. |

## 4. Mapping constraints

`externalId` is a JSON list on Person, Organisation and Work. Require unique (subject, scheme, normalized value) entries with evidence and verification status. Map MusicBrainz artist P434 to Person or musical group, work P435 to composition, recording P4404 to recording, release group P436 to release group, release P5813 to edition. Check UUID syntax and normalize to lowercase. Treat the current artist UUID version constraint as a diagnostic for legacy IDs. For ISNI P213 on Person or Organisation strip spaces and check the 16 positions and check digit. Current leading-zero allocations impose no permanent prefix. Withhold contested links both when one scheme/value names several canonical subjects and when one subject has several competing values in a scheme. Recheck any facet that relied on them.

The closed qualifier set is P580/P582/P585/P4241 for time, P518 for part, P291/P17 for publication scope, P3831/P2868 for roles, P1545/P2047 for track detail, P2241/P7452 for rank rationale and P1310/P1480 for dispute or sourcing circumstances. Reference fields are P248 stated in, P854 URL, P813 retrieval time and P143 Wikimedia import. Preserve material scope or withhold projection. Compare values only within equal scope. Except where constrained above, distinct values may coexist. A positive and an explicit no-value in the same scope conflict. Flag disputes before preferring eligible preferred ranks, then normal ranks. Deprecated statements supply evidence only.

The [class and property lookup](https://www.wikidata.org/w/api.php?action=help&modules=wbgetentities), [tonality constraints](https://www.wikidata.org/wiki/Property:P826) and [Wikibase statement model](https://www.mediawiki.org/wiki/Wikibase/DataModel/JSON) inform this mapping. Class labels and property datatypes checked 2026-12-27. [Source constraints](https://www.wikidata.org/wiki/Help:Property_constraints_portal) can change independently of this edition.
