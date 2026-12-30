# Authority, contradiction and disambiguation for annotations

**Version 0.2.0 · Draft for owner decision · 28 December 2026.** Nothing here is implemented, and none of the decisions of §8 is taken. This version answers the first review of the design. §11 lists what changed.

**Specification path** `spec/SPEC_EVOL_ANNOTATION_AUTHORITY_AND_CONTRADICTION.md`

**Profile** `engram:annotation-authority@0.1.0`, called *the companion* below. It is optional and requires `engram:annotation-trust-feedback@0.2.3`, called *the base* (`spec/SPEC_ONTOLOGY_ANNOTATION_TRUST_AND_FEEDBACK.md`). It changes nothing in the base.

**Sources.** Paths are engram at `807a6811c`. Section 1 states facts read or executed at that commit. Sections 2 to 10 are proposals. The mechanisms generalise practice observed in large documentation environments. No content, name or vocabulary of those environments appears here, and every example is invented.

## In brief

Large environments produce documents that disagree, that do not carry the same weight, and that use one name for several entities. The owner asked on 28 December 2026 for an annotation enrichment that handles these three cases: who has authority over a fact, what happens when two sources contradict each other, and which entity a name refers to.

Today the second case mostly goes unseen. When two files give two depths for one basin, the depth that stays depends on the command that built the graph: some keep the first value read, others the last. No message reports the other value, and some paths also lose its citation (§1.1).

1. **One mechanism serves the three needs.** Each case ends in a question with a short, closed list of answers. A person answers with an ordinary act of the base, so there is no new act and no second store of decisions.
2. **The right to answer is checked before the answer is written.** An act without a right is refused. If an imported log holds one, it stays visible and gives no value.
3. **Authority is declared, limited and cited.** A source is a reference for one kind of fact, in one area, during one period, and only where a cited text says so.
4. **No contradiction is settled silently.** Engram computes contradictions from declared facts, before any merge. A reference settles one, and otherwise a named function decides. Until then the reader gets both sides and no value.
5. **An ambiguous name keeps all its candidates**, with the reasons for and against each, and the decision that chose one.

A project that declares nothing sees no change. The smallest useful declaration is one area, one function that decides, and the few facts that have one value at a time.

## 1. What exists and what is missing

| Need | State | Evidence |
|---|---|---|
| Who may write, and a human decision above an AI proposal | Covered | Base §2 and §3 |
| A history that only grows, and a refusal that lasts | Covered within one stream | Base §3, `src/annotation-trust/reduce.ts` |
| A citation that can be found again, back to the original file | Covered. Citations have already evolved | `spec/SPEC_CITATIONS.md`, `src/citation-validator/grounding-precedence.ts:1-8`, `src/converted-provenance.ts` (commit `fa40978a2`) |
| The status of a text: normative, advisory, design, in force | Covered as a description | `src/status-confidence/vocabulary.ts:19-32`. The `authority` label (`:28`) has no order and no effect |
| A contradiction about whether something exists or is retired | Partial | `src/status-confidence/reality-rules.ts:106-109` returns `unknown` and asks for an arbitration. It names nobody and records no outcome. Evidence whose period is written differently is ignored (`:89`) |
| A contradiction between two facts | Partial | Recorded between the chunks of one document, and refused inside a session import. On every other path one value is lost, and no message gives it (§1.1). No path knows an authority or a period |
| The weight of a source for a kind of fact, its area, its period, its delegation | **Missing** | `src/citation-validator/grounding-precedence.ts` orders ways of matching a quote. `src/h2a-lineage/precedence-lattice.ts` orders harness rules. Neither ranks a source |
| Who decides a contradiction | **Missing** | `src/metamodel/types.ts:94-111` says how a write is admitted for a node type, not who settles a fact |
| The candidates of an ambiguous name | Partial | Computed (`src/entity-linking.ts:538-562`), kept only inside a warning (`src/entity-linking.ts:778-786`), absent from the stored occurrence (`src/types.ts:679-691`). A label hides the alias of another record (`src/entity-linking.ts:549-559`) |
| A record suggested by a model | Partial | Linked as soon as the record exists in the partition, whatever the text says (`src/entity-linking.ts:545-547`) |
| Two entities with one name in one registry partition | **Missing** | Loading stops with `normalizer_collision` (`src/entity-normalizer.ts:482-491`, `spec/SPEC_TYPED_LINKING_NORMALIZERS.md:32-34`). The check concerns node types that declare `linking` (`src/entity-normalizer.ts:451`). The others load homonyms today, and nothing tells them apart |
| A refused merge that stays refused | Partial | Recorded as `reject_match` (`src/ontology-patch.ts:439-443`), but the queue generator does not read the log (`src/ontology-reconciliation.ts:2252-2257`) and offers the pair again at the next run (executed). `accept_match` checks only that both records exist (`src/ontology-patch.ts:385-390`). The lifecycle amendment, proposed and not implemented, covers the refused pair and not a merge through a third record (`spec/SPEC_ONTOLOGY_LIFECYCLE_PATCH_AMENDMENT.md`, VIEW-5) |
| A contradiction between memory notes | Covered elsewhere | `engram-memory/assertion-family-registry.ts:19-32`. Out of scope (§10) |

A search of the branch names, the commit messages and `spec/` found no earlier design for the missing rows.

### 1.1 When two extractions disagree today

| Where the two values meet | Value kept | Citations of the other copy | Trace |
|---|---|---|---|
| Chunks of one document, in the headless batch (`src/extraction-batch.ts:2741`) | The first in text order, so `10.4` before `9.1` (`src/extract-git.ts:661-663`) | Kept | One `ExtractionMergeConflict` per field (`src/extract-git.ts:387-399`), returned as `mergeConflicts` (`src/extraction-batch.ts:234`) |
| Items of one session (`src/session-extraction-adapter.ts:710-714`) | None, the import is refused | Not applicable | `DIGEST_CONFLICT` |
| Runtime commands of the assistants (`src/skill-runtime.ts:551-607`, `:1207-1257`) and `engram extract --semantic` (`src/cli.ts:542-568`) | The first read | Kept | None |
| Merge scripts written in the instructions of Claude Code and other assistants (`src/skills/skill.md:365-367`, `:394-396`, `src/cli.ts:1178-1184`), and `engram extract --backend` (`src/direct-llm-extract.ts:98-130`) | The first read | Lost | None |
| `engram build` and the library (`src/build.ts:416-434`) | The last read | Kept | None |
| Two identifiers with one label, in `buildMerge` (`src/build.ts:301-359`, called at `:538`) | The one of the preferred node | Lost | The number of joined nodes, without their values |
| Two finished graphs (`src/merge-driver.ts:132-161`, `src/skill-runtime.ts:374-391`, `src/merge-graphs.ts:103`), or a graph and its update in the same instructions (`src/skills/skill.md:964`) | The last read | Kept by the first two, lost by the others | None |

The table leaves out two merges that read no document: code with its git history (`src/extract-git.ts:341-363`), and a rebuild of the code part (`src/watch.ts:324-348`).

The conflict record of the first path is the closest thing to a detection. It lists the values and the files, without saying which file gave which value. It knows no authority and no period, and a value is always returned. The function that builds it is exported (`src/index.ts:469`). Engram calls it on the chunks of one document and on the items of one session, and never across documents.

## 2. Words

| Word | Meaning here | Not to be confused with |
|---|---|---|
| **Claim** | What one source states: a subject, a claim kind, an area, a period, a value and a citation | The annotation that judges it |
| **Claim kind** | A fact with one value at a time for a subject, an area and a date, such as `basin_depth`. The profile declares it | An attribute with several values |
| **Area** | The jurisdiction or scope where something holds: a territory, an organisation unit, a product line. Areas form a tree | The base's `scopeRef`, which says who reads and writes a stream. The status-confidence `scope`, which says how general a text is |
| **Source** | A family of documents that speaks with one weight, such as a survey register and its yearly editions | One file |
| **Rank** | The weight of a source for a claim kind: `reference`, `contributing`, `excluded`, or `unknown` when nobody answered | The status-confidence `authority` label. Extraction confidence |
| **Grant** | The statement that gives a source its rank | The rank itself, which only a person confers |
| **Right** | The statement that lets a function answer questions | The base's writer check, which says who may write in a stream |
| **Covered act** | A human act that passed the three tests of §3.1 on the day it was written. Any other is *uncovered* | An act that the base accepts |
| **Position** | The claims that give the same value for the same area, period and qualifiers | One claim |
| **Question** | A closed choice put to a person | The base's `needs-elicitation`, a free question about one value |
| **Record** | The registry entry that fixes the identity of an entity. Libraries call it an authority record | A source |

"Authority" therefore covers four things: the writer (base), the weight of a source (§4.1), the right to decide (§4.2) and the record that fixes an identity (§6).

## 3. One mechanism: the question

Weighing a source, settling a contradiction and identifying a name end in the same way: a person picks one answer from a short list, with the evidence in view. The base already records such choices with their author, evidence and history. The companion adds no act and no store of decisions. It computes the questions, checks the right to answer before an act is written, and checks it again when the answers are read.

```ts
type QuestionKind = "source-rank" | "conflict" | "mention" | "identity";
type Question = {
  kind: QuestionKind;
  stream: StreamRef;             // base type. subjectRef is a digest of the key alone
  about: string;                 // the claim kind or the node type
  area: string;                  // decides who can answer
  answers: readonly string[];    // closed list, computed from the inputs
  subjectVersion: string;        // digest of the inputs and the answers
};
type Cause = "unknown-answer" | "without-right" | "narrower-right";
type Answer =
  | { state: "decided"; code: string; decision: number; right: string }
  | { state: "reopened"; previous: string; decision: number;        // the earlier decision
      because: "inputs-changed" | Cause; act: number | null;        // the act that withholds the value
      proposal: string | null; deciders: string[] }
  | { state: "awaiting-decision"; because: "refused" | Cause | null; act: number | null;
      proposal: string | null; deciders: string[] };
```

| Kind · slot | Key, which never changes | Inputs, whose change reopens the question | Area | Answers |
|---|---|---|---|---|
| `source-rank` · `rank` | The grant | The fields of the grant and its basis | That of the grant | `reference`, `contributing`, `excluded` |
| `conflict` · `outcome` | The two positions | The reference grants behind each position, whether each still has a live claim, the declaration of the claim kind | The smaller of the two | `prevails/<position>` for each side, `both-hold/<reason>`, `none-holds` |
| `mention` · `referent` | The document digest, the offsets, the node type | The candidate records | That of the document | `record/<id>` for each candidate, `none-of-these` |
| `identity` · `identity` | The two records | Their node types | The smallest that contains both records | `same`, `distinct` |

A question whose area is not known belongs to the root area.

1. **Key and inputs are separate.** The key names the stream, so a question keeps its history. A changed input gives a new `subjectVersion`, which withholds the earlier decision and asks again. The base already behaves this way.
2. **An answer is an ordinary act.** An AI may assert one, flag it as ambiguous or ask something. Only a human confirms, corrects or rejects. A human may also answer without any AI proposal.
3. **Questions are computed, not stored.** A question that received an act stays listed even if a later run no longer raises it. With each human act, the host keeps a copy of the question as shown, with its claims, candidates and reasons. The act names this copy by reference and digest in `evidence.sourceRows`, an existing field, so the trail shows what the person saw.
4. **An earlier decision is offered, never transferred.** When a new edition repeats the same passage or the same two values, the read lists the earlier decision beside the new question.
5. **The answer vocabulary has its own pin.** Its digest covers the grammar: the format name, the four kinds, the code templates such as `prevails/<position>`, and the reasons. The codes of one question are covered by its `subjectVersion`. A position is named by the digest of its value, area, period and qualifiers. A new version of the companion that leaves the grammar unchanged keeps every decision valid.

### 3.1 The check before the write

The base keeps one human decision per stream, the *human head*: the last human act that selected a value or vetoed one (base §3). Its parser accepts any code and any `policyRef`. An act without a right could therefore replace a valid decision, or block the next one: after such a `confirm`, the person who holds the right can no longer confirm the same proposal (executed).

The right is therefore checked before the act is written. Engram provides a pure function. The host calls it inside the write transaction of the base, after its own authorization and the lookup of an exact retry, and before the append. An exact retry returns its committed act and is not checked again. The base already asks for actor authority on every live write (`spec/SPEC_ONTOLOGY_ANNOTATION_TRUST_AND_FEEDBACK.md:103`, `:393`) and leaves a rule of this kind to host policy under `policyRef` (`:186`).

| Refusal | When |
|---|---|
| `unknown-answer` | The code is not in the closed list. This also applies to an AI proposal |
| `without-right` | No right held by the writer covers the question that day |
| `narrower-right` | A right covers it, and is narrower than the right of the last covered act (§4.2) |

A refused act writes nothing. The question stays as it was, and an AI proposal stays open for the person who holds the right. Someone without the right can still leave a note on the question.

- **Acts that need a right:** `assert`, `confirm`, `correct` and `reject` by a human, because they can move the human head.
- **Acts that need none:** flagging a doubt and asking a question, which never move it (`src/annotation-trust/reduce.ts:84-88`), and leaving a note, which has a stream of its own (base §2, Identity).
- **What the act names.** `policyRef` holds the right and the digest of a *rights snapshot*, written `<right>@<digest>`. The snapshot is the rights and the area tree in force that day. When several rights fit, the act names the narrowest. The host keeps each snapshot, and each question as shown, under its digest.

### 3.2 The check at the read

A log can be imported, replayed, or written by a host that skipped the check. The read therefore applies the same three tests to each act that moved the human head. It uses the rights snapshot and the question that the act names, not today's, so a later reorganisation undoes nothing. An act whose snapshot or question cannot be found is uncovered. The read cannot prove that a person held the function that day. That rests on the receipt of the host.

| Human head | The read returns |
|---|---|
| A covered decision, inputs unchanged | `decided` |
| A covered decision, inputs changed | `reopened`, because `inputs-changed` |
| A covered refusal of the proposal | `awaiting-decision`, because `refused`. As in the base, it stands until a person replaces it |
| An uncovered act, after a covered decision | `reopened`, with the earlier decision, that act and the cause |
| An uncovered act, after a covered refusal | `awaiting-decision`, because `refused`. The refusal stands, and that act is shown |
| An uncovered act, and no covered act before it | `awaiting-decision`, with that act and the cause |

Only the first line returns an answer. On the others the earlier decision, when there is one, is shown and not applied, because the base itself no longer returns it (`src/annotation-trust/reduce.ts:211-215`). One covered `assert` repairs the stream: it names the uncovered act in `replacesHuman`, and its own right is measured against the last covered act. An act that did not move the human head changes nothing. A log that breaks the rules of the base is refused by the base first.

The companion may withhold what the base trusts, never the reverse.

## 4. Authority

### 4.1 The weight of a source: rank, area, period, delegation

A grant says what a source is worth for one claim kind, in one area, during one period.

```ts
type Period = { from: string | null; to: string | null };  // ISO days, both included. null: no bound stated
type Basis = { citation: OntologyCitation; reading: "stated" | "interpreted" };
type Grant = {
  id: string; source: string; claimKind: string; area: string; period: Period;
  via: string | null;            // the grant it is delegated from
  replaces: string | null;       // the grant it ends
  basis: Basis | null;
};
```

Grants are rows of a table that belongs to the companion and never enters the graph (§5.1). A row never holds the rank, because the rank is a person's answer to the `source-rank` question. An AI can prepare rows and cannot make a source a reference. An unanswered row has no effect.

| Rank | Meaning | Effect on a contradiction |
|---|---|---|
| `reference` | This source settles this kind of fact in this area and period | Prevails over a position that no reference backs |
| `contributing` | A useful witness with no mandate to settle. The question is closed and does not come back | None |
| `excluded` | Not to be used for this kind of fact | Its claims are listed apart and open no contradiction |
| `unknown` | No grant counts | None |

The rank of a source for a claim kind, an area and a date is computed at each read:

1. A grant counts when its question is `decided`, its area contains the area asked and its period contains the date.
2. A delegated grant also needs its parent to count as `reference` on that date and to contain its area and its period.
3. A grant stops counting on the first day of a grant that replaces it, once the question of the new grant is `decided`. The new grant has the same claim kind and covers at least the same area.
4. Among the grants that count, the narrowest area wins. Two different answers on that area give `unknown`.
5. When no grant counts, the rank is `unknown`.

**Stated or interpreted.** The answer `reference` is offered only when the basis is `stated`: the cited text itself covers this claim kind, this area and this period. A reader who extends a text to a case it does not name records an `interpreted` basis, which never supports `reference`. A delegation follows the same rule: its basis is the text that delegates.

**A date never ranks.** A later claim does not beat an earlier one, because a late document can repeat an old value. A claim ends on its own stated end, on the day an explicit replacement of its document takes effect, or by a decision.

**Example.** Three grants for `basin_depth` in the harbour of Larkmouth:

| Grant | Source | Area | Period | Basis | Answer |
|---|---|---|---|---|---|
| g1 | Survey register | Whole harbour | From 2024-01-01 | Harbour Rules, article 4, stated | `reference` |
| g2, delegated from g1 | Pilot log | Outer anchorage | 2026 | Survey letter of 15 December 2025, stated | `reference` |
| g3 | Wall poster | Whole harbour | No bound | None | `excluded` |

In June 2026 the pilot log is a reference in the outer anchorage, and its rank in the north basin is `unknown`. In February 2027 the delegation has lapsed and its rank is `unknown` again. If g1 stops counting, g2 stops with it.

### 4.2 The right to decide

```ts
type Right = {
  id: string; function: string;                        // a function, never a person
  questions: readonly QuestionKind[] | "all";
  about: readonly string[] | "all";                    // claim kinds or node types
  area: string; period: Period; via: string | null; basis: Basis | null;
};
```

- **Always someone.** The profile names one root function. Its right, whose identifier is `root`, covers every question in the whole area tree, at any date. An open question lists the functions that can answer it, narrowest area first. These are exactly the functions that the check of §3.1 would accept that day.
- **Declared.** The other rights are rows of a table (§5.1). Being the author of a document, its recipient or a senior manager gives no right.
- **Held by a function.** The host says which functions the writer held on the day of the act, as it already checks live permissions (base §2, Authority). No personal name enters the profile or the tables.
- **Judged on the day of the act.** The day is the UTC date of `recordedAt`. A right that ends later does not undo the decision.
- **Wide enough to replace.** A right can replace or refuse an earlier covered act only if it covers at least the same kinds of question, the same facts and the same area as the right of that act. The period does not count. This also holds while the decision is reopened. The root right is wider than any other, so a decision can always be replaced, even after its area has left the tree.
- **Delegated downwards only.** A delegated right cites the text that delegates it, stays within the questions, area and period of its parent, and lapses with it.

Two people who hold the same function can replace each other's decision. The act then names the decision it replaces, so the change is visible. A second person can be required later (§10, point 4).

## 5. Contradiction

### 5.1 What a project declares

```yaml
metamodel_version: engram.metamodel/v1      # required, see §7
annotation_authority:
  requires: { id: annotation-trust-feedback, version: 0.2.3 }
  root: { area: larkmouth, function: harbour-editor }   # the root right
  tables:                                   # optional files, separate from the registries of the profile
    areas: harbour_areas
    sources: harbour_sources
    grants: source_grants
    rights: decision_rights
  records:                                  # columns of the registries that the profile already has
    basins: { area: sector }
    people: { title: role, area: base, from: start, to: end }
  claim_kinds:
    basin_depth:
      on: Basin                             # a node type, or a relation type
      value: depth                          # a field of the node. For a relation, the value is its target
      compare: decimal                      # exact, decimal, date, record or none
      unit: m
      fields: { area: depth_area, from: depth_from, to: depth_to, unit: depth_unit }
      qualifiers: [tide_reference]          # two different stated values set two claims apart
      area_from: subject                    # text, subject or everywhere
      period_from: document-date            # text, document-date or timeless
      between_references: none              # narrowest, widest, delegator or none
```

`root` and `claim_kinds` are enough to start. Without tables there is one area, one deciding function, and each file is its own source.

| Table | Columns |
|---|---|
| `areas` | `id`, `parent`, `name` |
| `sources` | One row per edition of a document: `id`, `source`, `file`, `doc_sha`, `dated`, `area`, `replaces`, `effective` |
| `grants` | The fields of `Grant`, with `from`, `to`, `basis_file`, `basis_page`, `basis_quote` and `reading` |
| `rights` | The fields of `Right`, written in the same way. In a CSV cell, `\|` separates several values. The identifier `root` is reserved for the root right |

Rows of `grants` have no effect until a person answers. Rows of the three other tables apply as written, so they are reviewed like the profile.

**These tables are not registries of the profile.** A profile registry needs a label column and a node type (`src/ontology-profile.ts:532-547`). Each of its rows becomes a `validated` node (`src/profile-registry.ts:152-188`), and its first rows enter the extraction prompt (`src/profile-prompts.ts:76-83`). A grant or an area is neither an entity nor a hint for extraction. The companion therefore reads its tables with its own loader, in the same three formats: CSV, JSON and YAML. The files are listed under `inputs.registries` of the project configuration, which already names each file after its base name (`src/project-config.ts:169-181`). A file that no profile registry names gives no record and no node (executed).

**The block is read from the authored profile.** The runtime profile keeps only the blocks it knows (`src/ontology-profile.ts:669-718`), and the authored document keeps this one (`src/ontology-profile.ts:626-629`).

**What a change costs.** In a run with a profile, extractions are cached under the profile digest (`src/cache.ts:266-270`, `src/extraction-cache.ts:826`). Adding or changing the block therefore extracts the corpus again, once. A new claim kind needs that anyway, to read its fields. Editing a table changes no digest and extracts nothing again (executed). This is why areas, sources, grants and rights are tables.

| When the passage is silent | The claim |
|---|---|
| `area_from: subject` | Takes the area of the record of its subject |
| `area_from: everywhere` | Holds in the whole area tree |
| `period_from: document-date` | Holds from the date of its document, and is marked as assumed |
| `period_from: timeless` | Holds without a bound, for a fact that does not change, such as the year a quay was built |
| `text`, for either | Stays incomplete |

`compare: record` compares identified entities, for a fact such as who runs a basin. Declare a claim kind only for a fact with one value at a time. The languages a crew speaks are several values, so they are not a claim kind.

### 5.2 How a claim is read

Claims are read from what was extracted from each document, before any merge of §1.1. Each copy of a node or a relation gives one claim per claim kind, with its own citations. A document that says two things therefore gives two claims.

| Part of the claim | Read from | When absent |
|---|---|---|
| Subject | The registry record of the node when it has one, otherwise the node. For a relation, its source | |
| Value | The field named by `value`, or the target of the relation | No claim |
| Unit | `fields.unit` | Incomplete, when the claim kind declares a unit |
| Area | `fields.area` as the passage writes it, looked up by id or name in `areas` | `area_from` |
| Period | `fields.from` and `fields.to`, as ISO days | `period_from` |
| Qualifiers | The fields they name | Not stated |
| Source, edition, date | The row of `sources` for the document: by `doc_sha`, then by `file`, then by the original of a converted file (`src/converted-provenance.ts:228`) | The file is its own source, without a date |

Each field is read on the node or the relation, then in its `attributes`, where session imports write (`src/session-extraction-adapter.ts:692`). A unit that differs, an unknown area or a date that is not a day makes the claim incomplete. An incomplete claim cannot be compared. It raises no contradiction, and the read lists it with what is missing. Nothing is guessed.

**Editions.** A row of `sources` with `replaces` and `effective` ends the claims of the edition it names, on the day before `effective`. It is filled only when a text says so. The claims it ends stay listed, with that row.

**Where the claims are kept.** In a derived file beside the graph, as citations already are (`src/citations.ts:29`). It holds the items as extracted. Areas, dates and sources are looked up at each read. A document extracted again replaces its own items, an unchanged document keeps them, and a document that leaves the corpus loses them. A document of the graph without an entry is listed as not compared, for example when an assistant followed instructions installed earlier. The finished graph is never a source of claims, because values are already lost there. Merging two finished graphs therefore adds no claim: the documents without an entry stay listed until the next build. The graph itself does not change.

**The prompt.** The extraction prompt asks for no such field today (`src/profile-prompts.ts:145-155`). With the block, it gains one section that names the fields of each claim kind.

### 5.3 Detection

Detection makes no model call.

1. **Group.** Claims about the same subject and claim kind are compared. Two claims are set apart only when both state a qualifier and the two values differ. A qualifier stated on one side only does not hide the contradiction. A claim whose subject or value is still an open mention waits for §6.
2. **Keep the live claims.** For an area and a date, keep the claims whose area contains the area asked and whose period contains the date. A claim for a smaller area does not answer for the whole. Leave out a claim whose source is `excluded`, whose edition was replaced, or that a person rejected in the base. What is left out is listed with its cause.
3. **Form positions.** Claims with the same value, area, period and qualifiers form one position. `8.20` and `8.2` are the same decimal (`src/decimal.ts:3`). Units are never converted.
4. **Compare.** Two positions with different values contradict each other.

Periods are compared as ISO days with both ends included, which is the closed convention of engram (`src/temporal-interval.ts:2`). The existing helper needs a number as its start (`src/temporal-interval.ts:24-34`), so the companion has its own comparison.

The number of sources on a side is shown, copies counted once, and settles nothing. The base already states that citation counts trigger nothing (base §2, Evidence).

**Prose.** Two passages can contradict each other without any declared fact. With `compare: none`, engram computes nothing. An AI raises the pair with a proposed answer. A person raises it with an answer or, without the right to answer, with a note. Each side has its citation. The pair is then decided and recorded in the same way. The read marks both passages as contested and computes no value.

### 5.4 Types

| Type | Known by | Meaning |
|---|---|---|
| `value` | Computed | Same area and period, different values |
| `area` | Computed | One position holds in an area that contains the area of the other |
| `period` | Computed | The periods overlap without being equal. The earlier statement may simply have ended |
| `authority` | Computed | A reference backs each position |
| `definition` | Proposed | One word covers two notions |
| `stage` | Proposed | One side is a plan, the other an observed state |
| `use` | Proposed | Each value is right for a different use |
| `identity` | Proposed | The claims concern two different subjects |

A contradiction carries every computed type that applies. A proposed type is the answer `both-hold/<reason>`, which an AI or a person puts forward and a covered decision accepts. The reasons are `area`, `period`, `definition`, `stage`, `use` and `identity`. This answer names the detail that was missing. Once the claims carry it, as a qualifier, an area, a period or another subject, the next run no longer compares them. This is how two facts that look alike are told apart.

### 5.5 What settles a contradiction, and who decides

For each pair of positions, the first line that applies wins:

1. A person's decision, covered by a right.
2. A position backed by a reference prevails over one that is not.
3. Between two references, the rule of the claim kind applies: the narrowest area, the widest area, or the source that delegated its authority to the other, directly or through a chain.
4. A person decides. The function comes from §4.2.

Lines 2 and 3 are computed at each read, labelled as computed and never stored. They do not apply to a pair whose proposal was refused by a person who holds the right. An uncovered act does not stop them by itself.

**More than two positions.** A decision for A over B sets B aside and says nothing about A and C. In an open pair, each position sets the other aside. `both-hold` sets neither aside, and `none-holds` sets both. A position stands once everything that would set it aside has itself fallen, so a circle of decisions leaves no value. This is the grounded extension of an argumentation framework. It is unique, and the order of the inputs does not matter.[^dung]

**When the inputs of a decision change.** The next rules are not part of that framework. The companion adds them so that a person's decision is never reversed without a person.

- A decision is reopened when a reference appears or disappears behind one of its positions, when a position loses its last live claim, or when the declaration of the claim kind changes. An uncovered act reopens it too (§3.2).
- A position that a person set aside does not come back because the other side disappeared. The state is `reopened`, without a value. If the position that was set aside disappears, the other one is `uncontested`.
- While a decision is reopened, lines 2 and 3 apply only if they agree with it. The state is then `settled-by-rule`, and the earlier decision is shown beside the value.
- A win computed by line 2 or 3 is not a decision and is not protected. If the reference is withdrawn, the other side is `uncontested` again, with its rank shown.
- One more ordinary source reopens nothing. The read shows the claims that the act did not cite.

### 5.6 States

| State | When | What the reader gets |
|---|---|---|
| `none` | No claim holds there on that date | Nothing |
| `uncontested` | No two live claims contradict each other | The value, or one value per stated qualifier, and the rank of its sources. Not contradicted does not mean confirmed |
| `settled-by-rule` | Lines 2 and 3 leave a single value | The value, marked as computed, with the grant, and the earlier decision when there is one |
| `decided` | A decision was needed and nothing remains open | The value, the decision and its right. For `both-hold`, each value with the reason. For `none-holds`, no value |
| `awaiting-decision` | Several values can still be right | No value. Every position with its citations, the AI proposal, and the functions that can decide |
| `reopened` | A decision exists, and its inputs changed or an uncovered act followed it | The same, with the earlier decision and the cause |

A read names the subject, the claim kind, the area, the date and, when they matter, the qualifiers. The work list contains a pair as soon as both of its positions are undecided on one day of their common period.

### 5.7 Examples

The survey register gives 8.2 m for the north basin from 1 January 2026. The pilot notes give 7.6 m from 1 March 2026. A reader asks for the depth on 1 April 2026.

| Situation | State | Value |
|---|---|---|
| No source has a rank | `awaiting-decision` | None. The later date does not win |
| The register is the reference (g1) | `settled-by-rule` | 8.2 m |
| g1 rests only on an interpretation | `awaiting-decision` | None |
| The basin lead decides for the register, under a right that ends on 30 June | `decided` | 8.2 m. The decision outlives the right |
| A person without a right confirms an AI proposal for the notes | `awaiting-decision` | None. The act is refused before it is written, and the proposal stays open for the basin lead |
| An imported log holds an act without a right, in favour of the notes, after the lead's decision | `reopened` | None. The read shows the lead's decision, that act and the cause `without-right` |
| After the lead's decision, a dredging report gives 7.9 m | `awaiting-decision` | None. The decision stands, and the third position has not been compared |
| The decision was for the notes, then the register becomes the reference | `reopened` | None until a person confirms or changes it |
| The decision was for the register, then the register becomes the reference | `settled-by-rule` | 8.2 m, with the earlier decision |
| The decision was for the register, then its claim is withdrawn | `reopened` | None. The notes do not win by default |
| Nobody decided, the register was the reference, then its claim is withdrawn | `uncontested` | 7.6 m, with the rank `unknown` |
| A person answers `both-hold/definition`: one depth is at low tide, the other at mean tide | `decided` | Two values. Once each claim states its `tide_reference`, they are set apart and no longer contradict each other |

**Nested areas.** The harbour rules set 6 knots for vessels under 20 m in the whole harbour, the basin rules set 4 knots in the north basin, and both are references. With `between_references: narrowest`, the limit is 4 knots in the north basin and 6 elsewhere. With `none`, a person decides for the north basin.

**One area, two texts.** A port act and a by-law that it authorises both set a limit for the whole harbour. The grant of the by-law is delegated from the grant of the act. With `between_references: delegator`, the act prevails.

### 5.8 Decision scope across areas and periods

Three reviews of the implementation found the same class of defect. When a narrower area or period appeared, engram opened an empty question beside a person's decision, then let a rule settle it or showed the only text left. On 29 December 2026 the owner asked for a written rule before the next fix. This section is that rule. Where an earlier section says otherwise, this one prevails. It ends with the list of what it replaces.

**The rule.** A decision applies to its area and its period, and to everything inside them. Any change to what it rests on asks the question again. Inside that scope, the reader gets what the decision gave or no value, until a person answers again.

It concerns `conflict` questions. A *decision* is a covered act (§2) that gives an answer. In this section, *covers* speaks of its scope, not of the right behind it. A conflict *awaits an answer* when it is `reopened`, or `awaiting-decision` while neither of its values is set aside.

**1. One question per conflict.** A conflict is two different values, compared as in §5.3, for one subject and one claim kind. The stream key holds these and nothing else.

```ts
type DecisionScope = { area: string; period: Period; qualifiers: Record<string, JsonValue> };
// stream key of a conflict: [subject, claim kind, the two values]
// scope: a field of the question as shown, covered by its subjectVersion. Its area is the area of the question (§3).
// An act names one question, so it has one scope.
```

- The area and the date being read stay out of the key. So do the area, the period and the qualifiers of the claims. A new edition or a local text with the same two values therefore finds the earlier decision.
- A decision is found through the question kept with it. Its two values are compared under the declaration in force, so a change of `compare` does not detach it.
- An answer names a value, as in `prevails/<value>`, and means the same thing in every scope.
- With `compare: none`, the two passages take the place of the two values. The scope is the area given when the pair was raised.

At `be7d615db`, the area being read can enter the key (`src/annotation-authority/settlement.ts:48`). The rest of the key is made of positions, which hold an area and a period (`src/annotation-authority/positions.ts:37-39`). An answer given for the wider area counts only if nothing has changed since (`src/annotation-authority/facts.ts:112-114`).

**2. Inheritance.** A decision covers every area inside its area and every day of its period. It covers no wider or neighbouring area, and no other day. Qualifiers bound it in the same way: an answer for small vessels covers small vessels only, and an answer without a qualifier covers them all.

- **The narrowest decision applies.** The narrowest area comes first, as for ranks (§4.1, rule 4), then the period inside the other, then the scope with more qualifiers. If these do not separate two decisions, the later one replaces the earlier one on their common days, as in the base.
- **A narrower decision keeps its place**, even while it is reopened. The wider one does not come back there, and a later answer for the wider area leaves it in place.
- **The scope offered** is the widest area where the conflict awaits an answer, then the longest run of days. Its qualifiers are those of the decision to confirm or, without one, those that either side states. The question shows what the reader already gets inside it, such as a value given by a rule or by a narrower decision. The answer takes the place of all this except the narrower decisions, so a narrower decision that is reopened is offered apart. A person may choose another scope inside the conflict. Engram then builds the question of that scope, and the act keeps it.
- **The right.** An answer that takes the place of a decision or of a refusal, even in a part of its scope, needs a right at least as wide as the one used for it (§4.2), also while it is reopened. The functions listed are those that pass this test.
- **The tree.** An area added later is compared with the nearest area above it that the kept tree knows. If the area of a decision leaves the tree, the conflict is `reopened` in the nearest area that contained it, until a person answers there under the new tree.

**3. Reopening.** The question kept with the act holds the inputs of its whole scope, with their areas and days. A read takes those that applied at its area and date, and compares them with those that apply there now. If they are the same, the decision holds. If not, it is `reopened` at that area and date, and only there. The inputs are:

- every live claim about the fact, whatever its value, by source, edition, value and qualifiers. Claims that a qualifier sets apart are about another fact;
- the grants that make these sources a reference there (§4.1), by every field except the period;
- the declaration of the claim kind.

A new text, a new edition, a withdrawn, excluded or rejected claim, and a new or ended grant are all changes, even when they agree with the decision. These are not: the answer to another conflict, a `contributing` rank for a source that had none, an incomplete claim (§5.2), a document extracted again with the same claims, and anything that the question already showed, such as the stated end of a grant. A change that is undone restores the decision.

While a decision is reopened:

- The fact has no value there, and it is `reopened` even if another of its conflicts is `awaiting-decision`. The reader gets the earlier decision with its scope, what changed, both texts, any other live claim, and the functions that can decide. A text that is gone is shown as the person saw it, and marked as gone.
- Lines 2 and 3 of §5.5 cannot end it, even when they agree with the decision.
- It ends when a person answers for that scope. With more than two values, it also ends when another decision holds there, and each of its two values is set aside by such a decision or no longer claimed.

Where a decision holds, lines 2 and 3 never set aside a value that it keeps, so a third value backed by a reference still awaits an answer. If no live claim states that value there, no other value takes its place. If nothing is claimed at all, the state is `none`.

A refusal has a scope too, and lines 2 and 3 cannot end it either. As in the base, the refusal of a proposal counts only if no decision held there when it was written. Refusing a proposal that contradicts a decision therefore leaves the decision in place.

**Several decisions on one stream.** The base keeps one human head per stream (§3.1), and an answer for another scope moves it. The base does not change. The companion reads each act against the stream as it stood when the act was written, with the version that the act names. It already does so for refusals (`src/annotation-authority/decisions.ts:68`).

- `replacesHuman` names the last human act of the stream, as the base requires. What an act replaces comes from its scope.
- The base accepts `confirm`, `correct` and `reject` on a person's answer only while it is the head (`src/annotation-trust/reduce.ts:53-54`). An earlier answer is therefore replaced with an `assert`.
- The base makes the refusal of a proposal the head only if that proposal is the last one on the stream (`src/annotation-trust/reduce.ts:119`). The companion counts it in its scope, whatever was proposed later for another scope.
- The table of §3.2 applies to each scope. An act without a right reopens its own scope only, or the whole conflict if its question cannot be found.

**The work list.** `sync` lists every scope where a conflict awaits an answer, past and future days included. Nothing changes between two bounds of a claim, an edition, a grant or a decision, or below the areas they name, so these areas and days are the only ones to read. An answer closes its scope. For the rest, each run replaces the open scopes of the previous run. They depend neither on the day of the run nor on the order of the areas, and a run that finds nothing new writes nothing.

**Limit.** A subject that takes another identifier is another fact here, and its decisions do not follow it.

**4. Cases.** Unless a row says otherwise, the guide says that a berth permit lasts 30 days and the notice says 45, both for the whole harbour from 1 January 2026, without an end. The harbour contains the north and south basins. No source has a rank, and `between_references` is `none`. *D* is the harbour editor's answer for the guide on that whole scope, and *elsewhere* is the rest of it. A state without a place holds in the whole harbour. Rows 1 to 8 show inheritance, 9 to 28 reopening, 29 to 35 conflicts that no decision covers at first, and 36 to 38 rights and journals.

| # | Situation | What the reader gets | The test also checks |
|---|---|---|---|
| 1 | Nothing has changed since D | `decided`, 30, in every area and on every day of the scope | The read names D and its scope |
| 2 | The editor also answers for the notice in the north basin, before or after D | North: `decided`, 45. Elsewhere: `decided`, 30 | Both answers are on one stream |
| 3 | The editor has answered for the north basin only, for the notice | North: `decided`, 45. Harbour and south: `awaiting-decision` | The list offers the harbour and shows the answer for the north basin |
| 4 | The guide states that it ends on 31 December 2026 | In 2026: `decided`, 30. From 2027: `uncontested`, 45 | The scope of D ends on that day |
| 5 | The editor answers for the guide from January to June 2026, then for the notice from April to December 2026 | January to March: `decided`, 30. April to December: `decided`, 45 | In the other order, 30 holds until June |
| 6 | When the editor gives D, the notice is already a reference in the north basin, or the guide is already excluded there | North: `decided`, 30 in the first case, without a value in the second | The question showed that the north basin had 45 |
| 7 | Each text gives its value once for small vessels and once for large ones. The editor answers for small vessels | `awaiting-decision`, for large vessels | The list keeps that scope only |
| 8 | An area is added inside the north basin after D | In that area: `decided`, 30 | |
| 9 | After D, the notice becomes a reference in the north basin from 1 July 2026 | North from 1 July: `reopened`. North before, and elsewhere: `decided`, 30 | The rule would give 45, and gives nothing. The list has that scope |
| 10 | After D, the guide is excluded in the north basin | North: `reopened`. Elsewhere: `decided`, 30 | The text of the guide is still shown |
| 11 | After D, the guide becomes the reference in the harbour | `reopened` | The rule agrees with D, and gives nothing |
| 12 | Both texts are references when the editor gives D. A grant answered `contributing` then replaces that of the guide from 1 July 2026 | From 1 July: `reopened`. Before: `decided`, 30 | |
| 13 | After D, either text is withdrawn, or its claim is rejected in the base | `reopened` | The value that is left is not returned |
| 14 | The guide is withdrawn after D, then the editor answers `none-holds`, or the guide again | `decided`, without a value | |
| 15 | The guide is withdrawn after D, then the editor refuses an AI proposal for the notice | `awaiting-decision`, `refused` | The same when a later proposal concerns another scope |
| 16 | After D, the editor refuses an AI proposal for the notice in the north basin | `decided`, 30 | |
| 17 | After D, another text speaks for the harbour. It gives 30 days, or 60 with or without a reference | `reopened` | Once D is given again, 60 still awaits an answer |
| 18 | After row 2, another text gives 60 days for the harbour | `reopened`, in the north basin and elsewhere | The list has both scopes. An answer for the harbour leaves the north basin `reopened` |
| 19 | After D, another text gives 45 days for the north basin, with or without a reference | North: `reopened`. Elsewhere: `decided`, 30 | The question is on the stream of D |
| 20 | After D, a new edition of the notice, dated and effective on 1 July 2026, gives 45 days again, or 50 | From 1 July: `reopened`. Before: `decided`, 30 | |
| 21 | After D, new editions of both texts, effective on 1 July 2026, give 60 days | From 1 July: `reopened`. Before: `decided`, 30 | Once the editor answers `none-holds`, the reader gets 60 from 1 July |
| 22 | After D, both texts are withdrawn and nothing else is claimed | `none` | |
| 23 | The editor answers `both-hold/definition`, then each text states the vessels it concerns | `reopened` | The same answer given again returns both values |
| 24 | After D, `compare` or `between_references` changes | `reopened` | D is still shown |
| 25 | After D, a text without a usable date arrives, or a source without a rank is answered `contributing` | `decided`, 30 | The claim is listed as incomplete |
| 26 | The guide is withdrawn after D, then comes back unchanged | `decided`, 30 | |
| 27 | After row 9, the editor answers for the notice in the north basin, then that grant ends on 31 August 2026 | North in July and August: `decided`, 45. North from September: `reopened`. Elsewhere: `decided`, 30 | D does not come back in the north basin |
| 28 | After row 2, the north basin leaves the area tree | `reopened` | A new answer for the harbour ends it |
| 29 | The guide is the reference in the harbour, and the notice in the north and south basins, by two grants | Harbour: `settled-by-rule`, 30. North and south: `awaiting-decision` | The list has both scopes |
| 30 | After row 29, the editor answers for the notice in the north basin, and `sync` runs again | North: `decided`, 45. South: `awaiting-decision`. Harbour: `settled-by-rule`, 30 | The run writes nothing, whatever its day and the order of the area identifiers |
| 31 | The guide is the reference in the harbour. In the north basin each text has its own grant, and the rule is `narrowest` | Harbour and south: `settled-by-rule`, 30. North: `awaiting-decision` | |
| 32 | The guide is the reference until 30 June 2026 | Until then: `settled-by-rule`, 30. From 1 July: `awaiting-decision` | A run in January lists that scope. Once it is answered, another run writes nothing, whatever its day |
| 33 | The texts have no start. They end on 30 June and 31 December 2025, and `sync` runs in 2026 | Until 30 June 2025: `awaiting-decision`. In 2026: `none` | The list has that scope |
| 34 | The guide speaks in February 2025 only, and the notice all that year. The editor answers, then the guide is withdrawn | In February: `reopened`. The rest of 2025: `uncontested`, 45 | A run in 2026 lists February |
| 35 | A log also gives 30 days for the harbour. The guide is the reference there, and is excluded in the north basin | Harbour and south: `settled-by-rule`, 30. North: `awaiting-decision` | The list has the north basin |
| 36 | After D, the north lead answers for the north basin, the only area of their right | The act is refused, `narrower-right`. The state does not change | The same after row 9. The lead is not among the functions listed |
| 37 | After D, an imported log adds an act without a right for the north basin | North: `reopened`, `without-right`. Elsewhere: `decided`, 30 | |
| 38 | The journal holds a conflict question without a scope | The journal is refused, with the number of its line | |

**5. Tests.** The fix adds one test per row, named by its number, in `tests/annotation-authority-scope.test.ts`, and writes it first. Each test answers through the journal, makes the change, then reads the fact in each area and on each day that its row names. Rows 9 to 13, 17, 19 to 21 and 24 run after D and again after `none-holds`, where no value takes the place of 30. Two more tests check the rule itself:

- **Only a person gives another value.** After D, `none-holds` and `both-hold`, apply each change of rows 8 to 28 that is not an answer, alone and in pairs. In each area and at each bound of the scope, the values are those given right after the answer, or none.
- **The list is complete.** In every row, answer the listed scopes one after the other, always for the lowest value, with a `sync` after each. Every scope listed awaits an answer in its own area on each of its days. Once the list is empty, no read awaits one.

**What this replaces.** The tests of §9 that repeat these points change with them.

- §3: the `conflict` line of the table, for its key, inputs, area and codes. Rule 4 no longer concerns a conflict between two values, which keeps its question. In rule 5, a side is named by the digest of its value, which changes the answer grammar and its pin.
- §3.1: `narrower-right` compares with the decision or the refusal whose place the answer takes, not with the last covered act of the stream.
- §3.2 and §7, guarantee 3: the companion never returns a decision that the base withheld when it was written.
- §5.4: once the claims carry the detail that `both-hold/<reason>` names, a person confirms the answer.
- §5.5, "When the inputs of a decision change": the first three points and the last one. The fourth stays, so a win by rule is not protected.
- §5.6: `settled-by-rule` no longer comes with an earlier decision, and the work list is the one described here.
- §5.7: three examples become `reopened`. They are the dredging report after the lead's decision, the register that becomes the reference after a decision in its favour, and the two depths that state their tide after `both-hold/definition`. The results expected at `tests/annotation-authority-facts.test.ts:148` and `:163-164` change with them.
- The reading of answers without a scope (`src/annotation-authority/facts.ts:111-114`, `src/annotation-authority/repository.ts:104-109`) and its test (`tests/annotation-authority-cli.test.ts:113`, `legacy`). No release has written such an answer.

## 6. Which entity a name refers to

### 6.1 Candidates and evidence

```ts
type Candidate = {
  record: string; registry: string; partition: string | null;
  supports: readonly Reason[]; against: readonly Reason[];
  setAside: "starts-after-document" | null;
};
type Reason = {
  code: "id" | "label" | "alias" | "title" | "neighbour" | "area" | "period" | "model";
  citation?: OntologyCitation;   // where the document shows it
  ref?: string;                  // or the graph element that shows it
};
```

| Reason | Supports the record when | Weighs against it when | Read from |
|---|---|---|---|
| `id` | The passage quotes its identifier | The passage quotes the identifier of another record | The passage |
| `label`, `alias` | The passage uses its name or a declared alias | | The passage and the registry |
| `title` | The role written beside the name is the one in the record | The role is another one | The values of the `title` column, searched in the passage |
| `neighbour` | An entity already identified in the passage is linked to it in the graph | | The graph |
| `area`, `period` | The document falls in the area or period of the record | The document falls outside | The row of the document in `sources`, and the `area`, `from` and `to` columns of the record |
| `model` | A model suggested it | | The extraction |

The passage is the paragraph that holds the name. The search uses the normalizer of the node type and makes no model call. The columns are declared in `records` (§5.1). Engram already keeps every column of a registry row (`src/profile-registry.ts:94`), so the registry record does not change. A registry without declared columns gives no `title`, `area` or `period` reason, and neither does a document without a row for the last two.

Reasons are listed, not added up. No score chooses a record. A record that starts after the date of the document is set aside: it stays visible and cannot be chosen. A record that ended before that date remains a candidate, because documents speak about the past.

### 6.2 When a name links by itself

These rules apply only in a profile with the companion's block. Without it, linking does not change.

A name links without a question only when the passage quotes the identifier of one record, or when exactly one record carries the name, as its label or as a declared alias. Three things change:

- **Several records share the name.** All of them are kept on the occurrence with their reasons, and a question opens. Labels and aliases count together. Today the list survives only in a warning, and a label hides the alias of another record.
- **Only a model suggested the record.** The suggestion becomes a proposal. Today it links at once.
- **The passage quotes an identifier.** It links. Today an identifier is recognised only when it is also declared as an alias.

### 6.3 Two entities with the same name

Two records may share a name in one registry partition once a person has answered `distinct` for the pair. Without it, loading stops as today, because the collision usually reveals a duplicate. A shared name never links by itself.

**The first answer.** Loading stops at the first collision, so a loaded project cannot ask the question. A separate inspection call reads the registry rows without that check (`src/profile-registry.ts:98-123`), lists every collision and gives one `identity` question per pair. It reads no document. Once the pairs are answered, the registry loads.

**The cost.** Each pair of a group needs its answer: three for a group of three, ten for five, forty-five for ten. A person can declare a whole group distinct in one gesture, which writes one act per pair in one transaction. The base already groups two acts in this way (`spec/SPEC_ONTOLOGY_ANNOTATION_TRUST_AND_FEEDBACK.md:186`).

**Shared aliases.** Today an alias shared by two records raises `ALIAS_AMBIGUOUS` and puts both in `needs_review` (`src/ontology-output.ts:253-270`). With the block, a group whose pairs are all `distinct` no longer does. A shared label raises nothing there.

### 6.4 Refusals that last

- `distinct` holds across runs, and a corrected label does not reopen it.
- `distinct` holds through merged records, whichever record was kept. P-014 and P-131 are distinct, and P-014 was merged into P-300. P-300 and P-131 are both still in use, and nothing in the log links them. Merging one into the other is refused in both directions, and the queue does not offer the pair. The answer is the same when P-300 was merged into P-014. Both cases occur, because the queue keeps the record with the better status, then the first identifier (`src/ontology-reconciliation.ts:1532-1542`).
- Rejecting a proposed `same` refuses that proposal only. It can mean that the evidence is too thin, so it does not state that the records are distinct.
- The graph still changes only through the ontology decision log. `same` leads to an ordinary `accept_match` patch and `distinct` to a `reject_match`. The patch names the question in its `reason`, because `evidence_refs` accepts only references that the ontology already knows (`src/ontology-patch.ts:362-371`).

**Two journals, one rule.** Merges are read in the ontology decision log only, and `distinct` in the answers of the companion only. Both name a record by its ontology node identifier, which is fixed for a registry record (`src/profile-registry.ts:160`).

| Situation | Effect |
|---|---|
| A covered `distinct` answer, with or without a `reject_match` | The pair is refused, and so is every pair joined to it by a merge |
| A `reject_match` without an answer | It blocks only the pair or the item that it names |
| A withdrawn `reject_match` | The pair opens again, unless a `distinct` answer holds |
| A withdrawn merge | The third record is free again |
| A `distinct` answer after the merge | The merge stays. The read names the patch to withdraw |

Withdrawal needs the `revert_decision` of the lifecycle amendment. When the two journals differ, the refusal wins and the read lists the difference. The check at `accept_match` is the one that counts. The filter on the queue only saves work, and the queue states how many pairs it removed, as it does for its other filters (`src/ontology-reconciliation.ts:2239-2247`). Without the block, neither the queue nor `accept_match` changes.

### 6.5 Decision trail

The trail of a mention holds the passage, the candidates with their reasons as the person saw them, the AI proposal and its model, the answer, its author, its date and its right, and every earlier answer. All of it comes from base acts and from the copies of the question as shown (§3, rule 3).

**Example.** A notice of 10 February 2026 reads "signed by Ada Brenn, survey clerk". Three records carry that name:

| Record | For | Against | Status |
|---|---|---|---|
| P-014, pilot, 2019 to 2023 | `label` | `title`, `period` | Candidate |
| P-131, survey clerk, since March 2022 | `label`, `title`, `period` | | Candidate |
| P-207, apprentice, from June 2026 | `label` | `title` | Set aside: starts after the document |

The AI proposes `record/P-131`. The name stays unlinked until a person who holds the right confirms it. Adding P-207 to the registry in June does not reopen that decision, because the candidates have not changed.

## 7. How it plugs into the base

| Base element | Use | What the companion adds |
|---|---|---|
| `Entry` and its parser | Every answer is an ordinary entry | Nothing. The parser refuses an extra key |
| Stream | `subjectRef` is the digest of the question key | Four slots: `rank`, `outcome`, `referent`, `identity` |
| `class` value | The code is the answer, under the pin of the answer vocabulary | The check of the closed list |
| `subjectVersion` | Digest of the inputs and answers | What the inputs are |
| `evidence` | The citations behind the answer | A copy of the question as shown, named in `sourceRows` |
| `policyRef`, `authorityReceiptRef` | The right with the digest of the rights snapshot, and the host's receipt. Both fields exist and are required today (`src/annotation-trust/parse.ts:40`) | The check of the right, before the write and at the read |
| Write transaction | Unchanged | One call before the append |
| Human head, veto, trust values | Unchanged | It can only withhold more |
| `contradicted` rejection | Unchanged. The rejected claim is no longer live | The conflict question holds the other side, which the code alone does not name |
| Exposure and evaluation pairs | Unchanged. A confirmation given with the proposal displayed never scores the model | One report per slot |

**What a host adds.** It says which functions the writer held that day and records this in its receipt. It calls the check inside the write transaction. It keeps the rights snapshots and the questions as shown under their digests.

**Guarantees.** Each one is a test in §9.

1. The template, digest, parser and reducer of the base do not change. Consumers pin version 0.2.3 literally (`src/citation-validator/schemas.ts:69`, `src/citation-validator/schemas.ts:107`).
2. A profile without the `annotation_authority` block gives byte-identical outputs: graph, prompts, links, alias reports and candidate queue.
3. The companion never returns a decision that the base withholds.
4. An act without a right is not written. In an imported log, it gives no value.
5. No AI act confers a rank, settles a contradiction or links an ambiguous name.
6. The block is refused in a profile without `metamodel_version: engram.metamodel/v1`. The `profile_hash` of an untagged profile ignores an added block, so a change of the root function or of the compared facts would go unseen (executed). A `data_model` profile refuses that tag (`src/ontology-profile.ts:339`), so it cannot carry the block.

**Neighbours.** The status-confidence `authority` label can support a `source-rank` proposal and never confers a rank. The companion never writes that label. When the reality axis asks for an arbitration, the companion opens a conflict question with the two pieces of evidence as its sides, and the status-confidence resolver stays unchanged. Harness rules and memory notes keep their own contracts.

**Export.** The tables of prefixes and standard terms of the base are pinned and have no `owl:` (`src/annotation-trust/profile.ts:11`), so the companion carries its own. It declares `dcterms:` as `http://purl.org/dc/terms/`, `prov:` as `http://www.w3.org/ns/prov#` and `owl:` as `http://www.w3.org/2002/07/owl#`. The terms below exist in the published vocabularies, read on 28 December 2026.

| Companion term | Standard term |
|---|---|
| Area | `dcterms:Jurisdiction`, through `dcterms:coverage` |
| Period of a grant or a right | `dcterms:valid` |
| Function of the person who decides | `prov:Role`, through `prov:hadRole` |
| Delegated right | `prov:Delegation`, through `prov:qualifiedDelegation` |
| Replacement of a grant or a source | `dcterms:replaces` |
| `same`, `distinct` | `owl:sameAs`, `owl:differentFrom` |
| Question, position, rank, outcome | None. Engram terms without a public IRI, as in base §8, point 1 |

**Executed checks.** Throwaway scripts ran on 28 December 2026 against the unchanged modules at `807a6811c`. For version 0.1.0: 17 checks on shipped behaviour and 46 on a prototype. For this version: 92 on shipped behaviour, two of which model the lifecycle amendment, and 93 on prototypes of lot 0, of the input contract and of the rules of §§3 to 6. All passed. They are not kept, and §9 rebuilds them as tests. The repository test suites were not run, since no code changed. The checks that shaped this design:

- With depths 8.2 and 7.6 for one basin, the command `finalize-build` writes 8.2, and `buildMerge`, which serves `engram build`, keeps 7.6. Both keep two citations, and neither prints the other value.
- The merge scripts in the instructions of Claude Code, OpenCode, Droid, Windows and Aider keep 8.2 and lose the other citation. In the first four, the update script keeps 7.6 and loses the other citation too.
- The merge of the headless batch keeps 10.4 rather than 9.1 and records the conflict.
- The base reads a human act as `trusted` whatever `policyRef` names, and accepts any code. An act without a right can take the place of a valid decision, and a `confirm` without a right prevents the next one. One covered `assert` repairs both.
- Among 162 logs that the base accepts, with and without rights, none gives a decision that the base withholds, or a decision without a right.
- Areas and grants declared as profile registries are refused. Given a label and a node type, each area becomes a `validated` node. As separate tables, they load and give no node.
- In the base, a refusal survives a new input and a new AI proposal, and a decision goes stale when its input changes.
- In the reconciliation queue, a refused pair and a pair joined to it by a merge come back unchanged at the next run. `accept_match` accepts both pairs, in either direction.
- Twelve orders of the same claims and decisions give the same result.

### Storage

The repository file journal is the first-class, complete store for decisions,
pending questions and the functions that may decide them. Engram reads and
writes these records through its own CLI and API in every setting, including
repositories with no application. The journal keeps the question and rights
snapshots needed to verify and replay decisions. An application store is an
optional adapter over these same records.

Engram uses `annotation-authority.jsonl` at the repository root.
`engram annotation-authority sync` records the computed work list and
`engram annotation-authority list` reads it with the current journal revision.
`engram annotation-authority decide` takes the question version, the journal
revision and the deciding person's declared functions. Use
`engram annotation-authority inspect-identities` before loading a registry
with name collisions. The API follows the same workflow through
`openRepositoryAnnotationAuthority`.

## 8. Decisions

| # | Decision | Options | Recommendation |
|---|---|---|---|
| D1 | Where the enrichment lives | A. An optional companion of the base. B. Version 0.3 of the base. C. More axes in status-confidence | **A.** Existing pins stay valid, and a profile that does not need it sees no change. B makes every consumer pin again. C mixes describing a text with settling a fact |
| D2 | What carries authority | A. A source, for one claim kind, one area and one period. B. A whole document. C. An organisation | **A.** A register can be the reference for depths and be worth nothing for fees |
| D3 | Form of the rank | A. Three answers, and `unknown` when nobody answered. B. A numeric score. C. An ordered scale that each profile declares | **A.** Each rank has an effect that a reader can state. B needs thresholds and hides its reasons. C orders texts once for every kind of fact and cites nothing. Its best use, one text above another on the same area, is met by a cited delegation and the rule `delegator` (§5.7) |
| D4 | Weight of dates | A. None. Only a stated end or an explicit replacement ends a claim. B. The latest wins | **A.** A late document can repeat an old value |
| D5 | Delegation | A. Explicit, cited and narrower than its parent. B. Deduced from the organisation chart. C. None | **A.** B grants authority that no text states. C sends every local case to the root function |
| D6 | Detection | A. Computed on declared facts before any merge. AI may only propose. B. An AI reads everything. C. By hand | **A.** It is repeatable and costs no model call. B finds more, and differently at each run |
| D7 | What is settled without a person | A. A reference against a position without one, and a declared rule between two references. B. Nothing. C. As A, and a `contributing` source also beats an `unknown` one | **A.** Only a cited mandate or a declared rule replaces a person. B sends people every case that a mandate already settles. With C, a source that nobody has reviewed yet loses by default to a source that has no mandate either |
| D8 | Reading before it is settled | A. No value, both sides, and who can decide. B. The likeliest value with a warning | **A.** The warning is lost as soon as someone copies the value |
| D9 | Who decides | A. A function declared by kind of fact and area, with one root function. B. Any authorised reviewer. C. One function for everything | **A.** With B, a reviewer of one area can overturn a decision about another. C is A with the root function alone: a small project starts there, and in a large one every question waits for the same people |
| D10 | One name for several records | A. Accepted once each pair is declared distinct. B. Refused at load, as today. C. Linked to the likeliest | **A.** It costs one answer per pair (§6.3). B forces people to alter a name or split the registry. C creates errors that nobody sees |
| D11 | A refused merge | A. `distinct` holds across runs and through merged records, whichever was kept. B. It holds for the pair only | **A.** With B, two distinct records end up merged through a third |
| D12 | Where answers are stored | A. The host's journal, plus a small file journal for repositories without a host. B. The host only. C. The ontology decision log | **A.** The base leaves storage to a host, so a plain repository could not use the companion. C mixes a judgment with a change to the graph |
| D13 | The status-confidence `authority` label | A. It can support a proposal, never confer a rank. B. Merge both notions | **A.** A normative text can still be the wrong source for a given fact |

## 9. Test-first lots

Each lot starts with its failing test. Budgets cover code, tests and fixtures, with a ceiling of 150 changed lines. They are estimates, and a lot that would pass the ceiling is split before it starts. All lots belong to engram and live in `src/annotation-authority/` unless stated.

Lot 0 needs no decision. Its count is a minimum, because today's prompt asks for no typed field. Lots 1a to 3 list the contradictions between declared facts. Lots 4 to 5b check, record and read answers. Lots 6 to 7b settle contradictions. Lots 8a to 10 handle names and need lot 5b.

| Lot | First failing test | Deliverable · max lines |
|---|---|---|
| 0 Measure | Two documents give one basin two depths. The report has one record with both values, both files and the value that the graph kept, whether `finalize-build` or `engram build` made the graph. Two identifiers joined by label give a record too. The graph file does not change | Read-only comparison of the fragments, as extracted, with the finished graph. Records have the form of `ExtractionMergeConflict`, without the provenance fields · 120 |
| 1a Declaration | The block loads in a tagged profile. It is refused in an untagged one, in a `data_model` profile, without a root, with another base pin and with an unknown key or node type. The base digests do not change | Block parser, answer grammar and its pin · 140 |
| 1b Tables | The four files load and give no node, no registry record and no line in the prompt. An unknown parent area, an area cycle and a delegated right wider than its parent are refused. Editing a table keeps `profile_hash` | Table loader, area tree, rights snapshot and its digest. `src/profile-registry.ts` exports its row reader · 150 |
| 2a Claims | Two documents give two claims, each with its citations, source and date. A field is also found in `attributes`. An unknown area, a missing unit and a date that is not a day give incomplete claims. The digest finds the row of a renamed file | Pure collector and lookup in the tables · 150 |
| 2b Collection | `finalize-build`, `engram build`, a batch and the script of `skill.md` give the same claims, although they keep different values. An unchanged document keeps its items. The prompt gains one section with the block and none without it | Derived file of items, one call before each merge of extractions listed in §1.1, scripts of the instructions included, prompt section · 150 |
| 3 Positions | `8.20` and `8.2` form one position. `ft` instead of `m` gives an incomplete claim. A qualifier stated on one side only does not hide a contradiction. Periods that share one day overlap. The two depths give a contradiction of type `period` | Comparators, positions, computed types · 150 |
| 4 Rights | The listed deciders are exactly the functions that the check accepts, narrowest area first. The last day of a right counts and the next day does not. The root covers a question whose area has left the tree | Coverage, width, deciders · 120 |
| 5a Before the write | A `confirm` without a right is refused, the stream keeps its bytes, and the person who holds the right can still confirm the AI proposal. An unknown code and a narrower right are refused. An exact retry returns its act | Question builder, copy of the question as shown, check · 150 |
| 5b At the read | The table of §3.2 passes line by line, on logs written without the check. One covered `assert` repairs each case. No log that the base accepts gives a decision that the base withholds | Companion read and its causes · 150 |
| 6 Rank | An unanswered row changes no rank. A delegated grant lapses after its last day and falls with its parent. `reference` is not offered without a stated basis. A replaced grant ends on the first day of the new one | Grants, rank computation, `source-rank` question · 150 |
| 7a Settlement | The two speed limits of §5.7 give 4, 6 or no value according to the declared rule. A circle of decisions gives no value. A refused proposal keeps the pair open against a reference. Any order of the inputs gives the same bytes | Lines 1 to 4, positions that stand · 140 |
| 7b Facts | The table of §5.7 passes line by line. A position set aside by a person does not come back when the other side disappears, and one set aside by a rule does | States, reopening, fact read and work list · 150 |
| 8a Candidates | The table of §6.5 passes. A name that is the label of one record and an alias of another gives both candidates. A registry without declared columns gives no `title` reason | Candidates and reasons, optional field on the occurrence · 150 |
| 8b Linking | With the block, a model suggestion that matches no name gives a proposal and no link, and a quoted identifier links. Without the block, both give the bytes of today | The three rules of §6.2 in `src/entity-linking.ts` · 130 |
| 9 Same names | The inspection call lists each pair of the group that stops the loading. Once every pair is distinct, the registry loads and a shared alias asks for no review. With one pair missing, loading stops with the message of today | Optional input of the audit in `src/entity-normalizer.ts`, inspection call, alias report in `src/ontology-output.ts` · 150 |
| 10 Lasting refusals | P-014 and P-131 are distinct. After P-014 is merged into P-300, merging P-300 with P-131 is refused in both directions and the queue does not offer the pair. The same holds after P-300 is merged into P-014. A `reject_match` without an answer blocks only its own pair | One function that reads both journals, called by `src/ontology-patch.ts` and `src/ontology-reconciliation.ts` · 150 |
| 11 Export | The first example of §5.7 exports with the terms of §7 only, and each prefix has its IRI. Nothing reads an export back | JSON-LD view and golden file · 140 |
| 12 Cross-contract | A profile without the block gives byte-identical graph, prompts, occurrences, alias reports and candidate queue. A status-confidence label changes no rank. Evaluation pairs of other slots do not change | Fixtures · 130 |
| 13a File journal, if D12 is A | Two writers that expect the same revision cannot both commit. An exact retry returns its entry. An act refused by the check leaves the file unchanged | Append, lock and expected revision, for repositories without a host · 150 |
| 13b Integrity, if D12 is A | A changed, removed or moved line is detected, and the read names the first bad line | Verification and replay · 110 |

## 10. Open points and limits

Each open point carries the default that applies until someone decides otherwise.

1. **Volume.** The number of contradictions in a real corpus is unknown. Default: lot 0 gives a minimum before lot 1a starts, and lot 3 counts the declared facts before lot 4 starts. A low count in lot 0 does not prove that the rest is useless.
2. **Tolerance.** Decimals are compared exactly. Default: a profile states its values at the agreed precision.
3. **Grants without an end.** They run until replaced, with no periodic confirmation. Default: none.
4. **Second person.** A decision could need two people, for example when someone replaces the decision of a colleague who holds the same function. Default: one, as in the base (base §8, point 3).
5. **Several area trees.** A profile may need a territory and an organisation. Default: one tree, and the second dimension is a qualifier.
6. **General rule and particular case.** A limit for all class B bridges and a limit for Bridge 14 have different subjects. Default: not compared.
7. **New edition of a document.** The offsets of a mention move. Default: the earlier decision is offered when the quote and the text around it are identical.
8. **Lifecycle amendment.** Lot 10 needs only the shipped `accept_match` and `reject_match`. If the amendment ships first, the check joins its rules for `accept_match` and VIEW-5, and reads `revert_decision`.
9. **File journal.** It authenticates nobody. Default: the writer declares a function, the receipt says that it is self-declared, and the protection is the review of the repository.

**Not covered.** Contradictions in prose that nobody raises. The reliability of a conclusion drawn from several facts. Unit conversion. Proof that a person held a function. Memory notes, whose arbiter is a parked owner decision (`spec/SPEC_AGENT_MEMORY_SUBSTRATE.md:339`). A user interface for the questions.

**Not read.** `annotations_needs_and_contradiction.md` is cited by digest in `spec/SPEC_L3A_GENERIC_MODULE_STORAGE_PORT.md:28` and is absent from this repository. Its content is `unverified`. Default: compare it with this draft before lot 1a.

**Prior art.** Wikidata keeps contradictory statements side by side and ranks them `preferred`, `normal` or `deprecated` instead of deleting them ([Help:Ranking](https://www.wikidata.org/wiki/Help:Ranking)). The companion keeps that idea and adds who may rank, for what, where and until when.

## 11. Changes since version 0.1.0

1. **The right is checked before the write** (§3.1), and again at the read for imported logs (§3.2). Version 0.1.0 checked it only at the read, so an act without a right could replace or block a valid decision.
2. **The conflict record that exists is taken into account** (§1.1). Detection is now stated as partial, each merge path is listed, including the scripts written in the assistant instructions, and lot 0 reuses the form of that record.
3. **The inputs have a contract** (§5.1, §5.2, §6.1). Areas, sources, grants and rights are tables of the companion and no longer registries of the profile. The fields of a claim and the columns of a record are declared.
4. **Refused merges** (§6.4). The example now shows the direction that the lifecycle amendment does not cover. Both directions are tested, and the role of each journal is stated.
5. **Lots** (§9). Rights and answers come before ranks: lots 4, 5 and 6 are now 6, 4 and 5a with 5b. Lots 1, 2, 7, 8 and 13 are also split in two.
6. **Names** (§6.2, §6.3). The linking rules depend on the block, the first `identity` question has an entry point, and its cost is stated.
7. **Decisions** D3, D7 and D9 have comparable options (§8), and a rule between two references can follow a delegation (§5.5).
8. **Clarifications.** The pin of the answers (§3, rule 5), the comparison of periods (§5.3), the reopening rules (§5.5) and the export prefixes (§7).

[^dung]: P. M. Dung, "On the acceptability of arguments and its fundamental role in nonmonotonic reasoning, logic programming and n-person games", *Artificial Intelligence* 77 (1995), pages 321 to 357.
