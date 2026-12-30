# SPEC_EVOL_DESCRIPTION_PROFILES: describing an organisation and its processes on ArchiMate and BPMN

| | |
|---|---|
| Status | Draft for owner review. Round 2 added §8 (links between ontologies) and §9 (truth, versions and scenarios). Round 3 corrects the text after a review against the code, and adds decision D10. Nothing is built. |
| Date | 2026-12-30 |
| Base | `@sentropic/engram` 0.38.0, commit `415aa191c`. The code was read, not run. Lot 0 is the first time engram loads the examples of §5. Two branches that are not merged were also read: `feat/annotation-authority` at `69bce793b` (PR #1103) and `docs/unique-graph-ids` at `4f796a6ab`. |
| Owner request, 30/12 | « d'abord les ontologies de description sur nos bases standard ArchiMate et BPMN (des transverses : organisation, applications, données ; et potentiellement une par processus majeur), puis réindexation complète, puis le studio ». Added the same day: correct facts, keep versions, build the truth and hypothetical scenarios, and link two repositories of processes. |
| Examples | Invented: a bakery, its ordering process and its delivery process. |

## 1. Answer

A tenant can describe its organisation, applications and data in one ontology and its processes in another, with files that dataprep already accepts. The two meet on shared lists. Both ontologies load the same list of applications and the same list of data objects, so an application has the same node id in both graphs. This needs no `extends`.

Extraction has five defects to fix before the full reindexing (lot 1):

- The prompt shows neither the definition of a type nor its own attributes.
- An application found in a document can become a second node beside the listed one. The two ontologies are then no longer linked.
- A record id that is absent from the list is accepted.
- A PDF loses its page numbers when it is converted to text, so a fact cannot say which page it comes from.
- The digest of an extraction changes when the same results come from the cache or from another folder. Versions and corrections rely on that digest.

The generic ArchiMate and BPMN profiles (lots 2 and 3) and the version pin between two ontologies (lot 4) can come later. They do not change the tenant's files.

Two ontologies in two repositories are linked in the same way, through a shared list (§8). The graph that holds the link keeps a short record of the object at the other end, and the version of the other ontology that the link was checked with. Two descriptions of one object are never merged.

Corrections, kept versions and scenarios live in files beside the graph, because each run makes the graph again (§9). Today a correction goes to a log that no build reads.

Both can be built after the full reindexing without a new extraction, on two conditions. The ontology files hold from the start what only an extraction can fill (decision D7) and how precise each source must be (decision D10). The extraction and the outputs of that reindexing are kept.

## 2. Terms

| Term | Meaning here |
|---|---|
| Native profile | `archimate@2` or `bpmn@2`: the vocabulary of a drawn diagram. Dataprep cannot load it. |
| Description profile | An ontology file (`node_types`, `relation_types`, `registries`) that `engram profile dataprep` loads to guide extraction from documents. |
| Registry | A list of known records (CSV, JSON or YAML) bound to one node type. Each record becomes a node with a fixed id, `registry_<registry>_<record id>` (`src/profile-registry.ts:160`). |
| Reference type | New term. A node type that a process ontology lists only to point at it. The transverse ontology owns its meaning and its attributes. |
| Metamodel gate | The check that a template passes before registration (`src/metamodel/validate.ts`). Dataprep does not run it. |
| Far end | The object at the other end of a link, when another ontology describes it. |
| Version of an ontology | In §8 and §9, a string that identifies one build of its graph. The three-part number in the ontology file numbers the definitions only. |
| Decision log | The file that keeps each correction made by a person, with its author, date and reason. |
| Scenario | An ordered list of changes on one kept version. It is never mixed with the facts. |
| Studio copy | The file that engram will write for the studio, for one ontology and one group of readers (an audience). Not built. |

## 3. What the code does today

**Gap 1, ArchiMate: confirmed.** No generic description profile exists. TOGAF is a comparison profile, and its `archimate.json` pins `archimate@2` and maps TOGAF blocks to element types. `archimate@2` is itself a draft, like `bpmn@2` (`src/ontology-guardian/diagram-registry.ts:97`, `:121`).

**Gap 2, BPMN: confirmed.** `bpmn@2` is code and a draft record (`src/bpmn-profile/bundle-build.ts:36`). `profiles/` has no BPMN entry. Extraction from documents is a stated non-goal (`spec/SPEC_ENGRAM_BPMN_PROFILE.md:18`).

**Gap 3, several ontologies: confirmed, with a second obstacle.** `extends` is refused (`src/metamodel/composition.ts:12`). External references written `alias:Type` pass the metamodel gate (`src/metamodel/validate-nodes.ts:520`), but dataprep refuses any relation end that the file does not declare itself (`src/ontology-profile.ts:461-470`).

**Correction on third-party registration.** Lots TP-0 to TP-8 are merged (`39a6d659d` to `cc48c3e17`). They are not usable yet: no other module imports them and the package does not export them (`src/lineage-registry/third-party/index.ts:3`).

Other facts that shape the design:

| Fact | Where |
|---|---|
| One run loads one profile. A document needed by two ontologies is extracted twice. | `src/configured-dataprep.ts:323` |
| The prompt gives type names, relation ends and three sample records per registry. It gives no definition, no type alias and no attribute. | `src/profile-prompts.ts:28`, `:36-53`, `:73-87` |
| The prompt asks for `registry_id` and `registry_record_id`, not for the id of the registry node. `merge-graphs` joins on node id alone. | `src/profile-prompts.ts:84`, `src/merge-graphs.ts:103` |
| When two nodes have the same id, the merge keeps the first and adds only the citations of the second. The attributes of the second are lost. | `src/skill-runtime.ts:560-566` |
| `validate-extraction` does not receive the registry records, so an unknown record id passes. | `src/cli.ts:2884`, `src/skill-runtime.ts:762` |
| With `--profile-state`, the semantic cache is stored under `profile_hash`, without a prompt version. A changed profile extracts everything again. A changed prompt reuses the old results. | `src/cache.ts:268` |
| Converted PDFs are cached in each state directory. A PDF listed in two configurations is converted twice. | `src/configured-dataprep.ts:350`, `src/pdf-ocr.ts:140` |
| When the file has no `citation_policy`, every link needs a page number, and so does every node without a record id. Word and Markdown documents have no pages, so their extraction is refused. The text of a converted PDF has no page numbers either. | `src/ontology-profile.ts:156`, `src/profile-validate.ts:120-128`, `:504`, `:549`, `src/pdf-preflight.ts:74` |
| `graph_hash`, the digest of an extraction, covers the absolute path of each list, the token counts and the order of the nodes. | `src/ontology-output.ts:487`, `src/profile-registry.ts:93`, `src/skills/skill.md:362`, `:373` |

## 4. The minimum

| Piece | Content |
|---|---|
| Transverse ontology | Six `archimate@2` types: `business-actor` and `business-role` (organisation), `application-component` and `application-service` (applications), `business-object` and `data-object` (data) |
| Process ontology | Seven `bpmn@2` types: `Process`, `Lane`, `StartEvent`, `EndEvent`, `UserTask`, `ServiceTask`, `ExclusiveGateway`. Two reference types: `application-component` and `data-object` |
| Link | `uses-application`, `reads-data` and `writes-data`, from a task to a reference type |
| Shared lists | `applications` and `data-objects`: same file, same registry name and same id column in both ontologies |

How it runs:

1. `engram profile dataprep transverse`, then `engram profile dataprep ordering`.
2. The assistant extracts each folder's documents with that folder's prompt. `engram profile validate-extraction` checks the result.
3. The usual build writes one `graph.json` per folder, and `engram merge-graphs ordering/.engram/graph.json transverse/.engram/graph.json` joins them. The transverse graph comes last because the last graph wins on a shared attribute. Until lot 5, the passages of the last graph also replace those of the first on a shared node (`src/merge-graphs.ts:103`).

On the bakery, the task "Take the order" uses `Order Desk`. The transverse graph says that `Order Desk` serves the counter clerks and stores the order form. After the merge, `Order Desk` is one node, `registry_applications_APP_01`, and a path leads from the task to the clerks.

Until lot 1, this works only if the extraction reuses that node id and repeats the node, because an edge with a missing end is refused (`src/validate.ts:130`). The tenant has to give the assistant this instruction. Other nodes keep the usual id built from the file name (`src/skills/skill.md:313`), so two processes that both "Check the stock" keep two nodes.

Neither standard defines a relation between a BPMN task and an ArchiMate element, so the three links belong to engram. If the task is read as an ArchiMate `business-process`, `uses-application` is `serving` read backwards and the two data links are `access`. The pinned matrix allows both. A lane can be linked to a role in the same way, with a list of roles and one more reference type, but the minimum does not need it.

## 5. What a tenant writes now

```text
transverse/   engram.yaml   ontology.yaml   documents/
ordering/     engram.yaml   ontology.yaml   documents/
references/   applications.csv   data-objects.csv
```

```yaml
# transverse/ontology.yaml
metamodel_version: engram.metamodel/v1
id: bakery.transverse
version: "1.0.0"
citation_policy: {minimum_granularity: file, require_source_file: true}   # rule 9, decision D10
node_types:
  business-actor:
    definition: Person, team or shop of the bakery.
    attributes:
      unit: {kind: enum, values: [team, shop, supplier]}
  business-role: {definition: Responsibility that a team or a person holds.}
  application-component:
    definition: Application used by people or by other applications.
    registry: applications
    attributes:
      hosting: {kind: enum, values: [on-site, online]}
  application-service: {definition: Function that an application offers.}
  business-object: {definition: "Information the business talks about, whatever its form."}
  data-object: {definition: Information as an application stores it., registry: data-objects}
relation_types:
  assignment: {source_types: [business-actor], target_types: [business-role]}
  composition: {source_types: [business-actor], target_types: [business-actor]}
  realization: {source_types: [application-component], target_types: [application-service]}
  realization--data: {source_types: [data-object], target_types: [business-object]}
  serving: {source_types: [application-component, application-service], target_types: [business-role]}
  access: {source_types: [application-component, application-service], target_types: [data-object]}
registries:
  applications: {source: applications, id_column: id, label_column: name, alias_columns: [alias], node_type: application-component}
  data-objects: {source: data-objects, id_column: id, label_column: name, alias_columns: [alias], node_type: data-object}
outputs:
  ontology: {enabled: true, relation_exports: [assignment, composition, realization, realization--data, serving, access],
    canonical_node_types: [business-actor, business-role, application-component, application-service, business-object, data-object]}
```

```yaml
# ordering/ontology.yaml
metamodel_version: engram.metamodel/v1
id: bakery.ordering
version: "1.0.0"
citation_policy: {minimum_granularity: file, require_source_file: true}   # rule 9, decision D10
node_types:
  Process: {definition: "The process as a whole, from its trigger to its result."}
  Lane: {definition: Role or team that carries out a group of steps.}
  StartEvent: {definition: What triggers the process.}
  EndEvent: {definition: How the process ends.}
  UserTask:
    definition: Step that a person does with an application.
    attributes:
      frequency: {kind: enum, values: [on-demand, daily, weekly]}
  ServiceTask: {definition: Step that an application does alone.}
  ExclusiveGateway: {definition: Choice after which one path is followed.}
  application-component: {definition: Defined in bakery.transverse., registry: applications}
  data-object: {definition: Defined in bakery.transverse., registry: data-objects}
relation_types:
  flowElements: {source_types: [Process], target_types: [StartEvent, EndEvent, UserTask, ServiceTask, ExclusiveGateway]}
  flowNodeRef: {source_types: [Lane], target_types: [StartEvent, EndEvent, UserTask, ServiceTask, ExclusiveGateway]}
  SequenceFlow: {source_types: [StartEvent, UserTask, ServiceTask, ExclusiveGateway], target_types: [EndEvent, UserTask, ServiceTask, ExclusiveGateway]}
  uses-application: {source_types: [UserTask, ServiceTask], target_types: [application-component]}
  reads-data: {source_types: [UserTask, ServiceTask], target_types: [data-object]}
  writes-data: {source_types: [UserTask, ServiceTask], target_types: [data-object]}
registries:   # the same two entries as in the transverse file
  applications: {source: applications, id_column: id, label_column: name, alias_columns: [alias], node_type: application-component}
  data-objects: {source: data-objects, id_column: id, label_column: name, alias_columns: [alias], node_type: data-object}
outputs:
  ontology: {enabled: true, relation_exports: [flowElements, flowNodeRef, SequenceFlow, uses-application, reads-data, writes-data],
    canonical_node_types: [Process, Lane, StartEvent, EndEvent, UserTask, ServiceTask, ExclusiveGateway, application-component, data-object]}
```

```yaml
# engram.yaml, the same in both folders
version: 1
profile: {path: ontology.yaml}
inputs:
  corpus: [documents]
  registries: [../references/applications.csv, ../references/data-objects.csv]
```

`applications.csv` has the columns `id,name,alias` and rows such as `APP-01,Order Desk,order screen`. One column holds one alias. The files follow nine rules:

1. **A type key is the standard id.** `application-component` is the `archimate@2` id. `UserTask` stands for `bpmn:UserTask`, because a local key cannot contain `:` (`src/metamodel/validate-nodes.ts:402`).
2. **A relation key is the standard id**, such as `serving` or `SequenceFlow`, or the name of a BPMN slot: `flowElements` for `Process.flowElements`, `flowNodeRef` for `Lane.flowNodeRef`.
3. **A relation allows every source with every target it lists.** List only the pairs that the standard allows together. For another pair, add a key `<standard id>--<word>`, such as `realization--data`.
4. **Own attributes use the v1 form**: `kind`, `required`, `description`, `values`. A local variant (team, shop, supplier) is an enum attribute, not a new type.
5. **A reference type has a one-line definition and its registry, nothing else.**
6. **No `extends` and no `data_model` block.** The second excludes `metamodel_version` (`src/ontology-profile.ts:339`).
7. **The version has exactly three parts** and goes up at each change.
8. **The `outputs` block names every type and every relation.** Versions and corrections need the files it produces (§8, §9). They are off by default, and empty without the two lists (`src/ontology-profile.ts:291-299`, `src/ontology-output.ts:205`, `:393`). Adding the block after the reindexing would change `profile_hash`.
9. **The `citation_policy` block says how precise each source must be** (decision D10). Like `outputs`, it is there from the start because it is part of `profile_hash`. Without it, engram asks for a page number and refuses documents that have no pages (§3). The key `dataprep.citation_minimum` of `engram.yaml` cannot replace it, because no check reads that key (`src/project-config.ts:381`).

## 6. How the file becomes a profile later

The ontology file keeps its bytes. Files are added beside it:

| File | Content | Existing model |
|---|---|---|
| `standard.json` | Pin of the native profile, with its digest. For a process ontology, also the path of the transverse file, its pin (`bakery.transverse@1.0.0` and its `profile_hash`) and the list of reference types | `profiles/togaf/0.1.0/archimate.json`; `ref` and `digest` as in `src/profile-version-index.ts:3` |
| `manifest.json` | SHA-256 of each file | `profiles/togaf/0.1.0/manifest.json` |
| `README.md` | How to read and use the profile | `profiles/togaf/0.1.0/README.md` |

`profile_hash` does not change, so the extraction cache stays valid. This is why the pin of the transverse ontology sits in `standard.json`: if it were in the ontology file, each new transverse version would force every process to be extracted again.

Registration in the lineage registry is a separate, later step. It adds `lineage` and `composed_lineage_pins` at the root of the file. Types, relations and registries stay as written, but `profile_hash` changes and every document is extracted again (decision D6).

## 7. Smallest design for each gap

**Gap 1: `profiles/archimate-description/0.1.0/`.** The transverse file of §5 without the bakery's attributes and wording, in the v1 format, with `lineage: engram`, as `profiles/communication/0.1.0` does. A tenant copies the file and adds its attributes. The existing version index can record where the copy comes from (`baseRef`, `src/profile-version-index.ts:4`). Nothing is inherited. Can wait: the technology, strategy and motivation layers. Adding a type later is a minor version.

**Gap 2: `profiles/bpmn-description/0.1.0/`.** The process file of §5, on the same model. It describes facts quoted from documents. It is not a BPMN model: it has no XML, no layout and no tree check. The non-goal of the native spec stands and `bpmn@2` is not touched. Can wait: pools, message flows, other events and gateways, and export to a BPMN model.

**Gap 3: shared lists now, a checked pin later.** `extends` stays refused. A process ontology points at the transverse one, never the reverse. Lot 4 checks the pin with the existing `verifyOntologyProfilePin` (`src/ontology-profile.ts:632`), which compares the id, the version and the digest with those of the local transverse file. It needs no `lineage`, and nothing is registered. A pinned ontology cannot hold a pin to another ontology. This one rule makes a cycle impossible, so no search for cycles is needed. `validateThirdPartyComposition` serves registered ontologies only: it reads the pins inside the ontology file, refuses a target without a valid `lineage`, and misses a file that pins itself when that file has no `lineage` (`src/lineage-registry/third-party/composition.ts:87-94`, `:113`, `:141`). Can wait: pins over several levels, and `alias:Type` in dataprep. The second would change the loader, the prompt, the registry nodes and the validator, and the same application would carry two type names in the merged graph.

**Catalogue status.** Both generic profiles enter as drafts, like TOGAF in `registry/entries.v1.json`. An ontology without a corpus is not admitted (`spec/SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md:209`), so the example of lot 0 becomes their corpus. Draft status does not block a tenant, because dataprep loads a file by its path and does not read the catalogue.

## 8. Links across repositories and ontologies

Below, an object is a node of the graph and a link is an edge. What the code does today:

| Fact | Where |
|---|---|
| A link with a missing end is refused, unless that end is a commit or a branch. The build and the loader drop it without a message. | `src/validate.ts:25-28`, `:127-132`, `src/relation-replay.ts:42`, `src/graph.ts:337` |
| Each graph holds an object for every record of its lists. Nothing says that another ontology describes it. | `src/profile-registry.ts:158-179` |
| `merge-graphs` unites two objects with the same id: the attributes and the passages of the last graph replace the others. When headers differ, it keeps the value of the first graph. `engram build` also unites two objects of one document that have the same name, whatever their types. | `src/merge-graphs.ts:97-104`, `src/build.ts:301-345`, `:538` |
| A graph has no version. `built_from_commit` is the commit when the file is written, not when the documents are read. The digests of the profile and of the extraction are in another file. | `src/export.ts:244-251`, `src/ontology-output.ts:487-488` |
| No export knows an audience. The rule exists only for entries of the profile catalogue. | `src/retrieval/linked/closure.ts:55` |

**A far end is a listed record.** The graph that holds the link already has an object for each record of a shared list. Both ends of the link are therefore in the file, and no program that reads graphs has to change. This object gets a far-end record: repository, id, name, types and state. The repository is the same for every far end of one ontology, so it is written once, in the header. The id of a listed record does not move, while other ids come from the name of the document (`src/skills/skill.md:313`). An object that is on no list gets a row first.

Each shared list gets a column `described_by`: the short name of the ontology that describes the record. An empty cell means the graph that loads the list. The tenant chooses the name once and never changes it. The repository cannot serve as the name, because two ontologies can share one (§5). `engram.yaml` gives the name of its own ontology and the path of the other graphs. After each build and its ontology output, the link step opens each of these graphs once, then writes the far ends and the header in `graph.json`. It uses no model, changes no other file and can run again at any time. Neither the column nor `engram.yaml` is part of `profile_hash`. The column is part of `graph_hash`, because the graph keeps each row of a list whole (`src/profile-registry.ts:177`). Filling it gives one new version, without a new extraction.

```yaml
# ordering/engram.yaml: two entries that the tenant adds
ontology: {name: ordering, label: Ordering}
linked_graphs: [../transverse/.engram/graph.json, ../../bakery-delivery/delivery/.engram/graph.json]
--- # ordering graph, object registry_processes_P_02: written by engram
far_end: {ontology: delivery, id: registry_processes_P_02, name: Delivery round, types: [Process], state: written}   # state: one of the five states of the studio contract
--- # ordering graph, header: written by engram
ontology: {name: ordering, label: Ordering, repository: "repo:github.com/example/bakery-shop", version: p1-7c…, made: 2027-01-12, commit: 4e1…, profile_hash: …, graph_hash: …}
linked:
  delivery: {label: Delivery, repository: "repo:github.com/example/bakery-delivery", version: p1-b0…, made: 2027-01-08}
```

**The state of a far end** is one of the five states that the studio contract gives to any object (section 5 of a draft kept outside this repository): `written`, `deduced`, `unknown`, `contested` or `replaced`. The link step works it out from the other graph, by the rules of that contract. It never copies the engram status: every listed record is `validated` automatically (`src/profile-registry.ts:173`), and the contract treats `validated` as a decision, not as a state. A record that no passage of the other graph mentions is `unknown`.

**The pair of versions that proves a link** is `ontology.version` and the `version` in `linked`, written by the same run. It is never the two latest versions. One version of ordering can be paired with several versions of delivery, one after the other, so both halves are needed. One run reads one version of each other ontology. When the other graph no longer has the record, the link is marked out of date. When the other graph cannot be opened, there is no version. The link then stays in the graph, marked as not checked, and the studio copy leaves it out.

A version is opaque: two versions are equal or different, and nobody reads anything else in them. The data port contract already defines such a string, `pin_token` (`spec/SPEC_ONTOLOGY_STUDIO_DATA_PORT_CONTRACT.md`, §5.3, not built). It covers the name of the model (`model_id`, here the name of the ontology) and the digests of the profile, of its presentation, of the extraction (`graph_hash`) and of the decision log. The profile digest and the indexed commit are not enough alone, because a model that reads one commit twice can give two different graphs. The commit is stored beside the version, to find the documents again.

The version covers neither the far ends nor the versions in `linked`, and `graph_hash` stays the digest of this ontology's own extraction. Otherwise each new version of delivery would give ordering a new version too, and the corrections in progress on ordering would be refused (`src/ontology-patch.ts:523`). Two ontologies that point at each other would never settle.

**Two descriptions are never merged.** The ordering graph only points at `Order Desk`, and the transverse ontology describes it. That is one description, so `merge-graphs` may unite the two nodes (§4). From lot 5, it keeps the description whatever the order of the files, and keeps the passages of both. The merged graph has neither `ontology` nor `linked`, because it is not the graph of one ontology. When two graphs each describe an object, the two objects stay apart, even with the same name. A link `same-as` joins them, with its passage and its state, like any other link. If A is the same as B, and B the same as C, nothing is deduced about A and C. If two graphs describe one id, `merge-graphs` stops and names both.

**When a far end is hidden from an audience.** Each ontology first lists its own objects that the audience may see. Engram has no rule for this choice today. The list does not depend on links, so two ontologies can point at each other. To write the studio copy of ordering, engram reads the list of delivery for the version named in `linked`. A far end that is not on it is removed with its name and its links, and the counts go down. Without that list, every link to delivery is removed. A listed record that no link reaches is left out, and an ontology that no link reaches is not named. The copy says nothing about what was removed. The person who publishes gets the number. Two limits remain. A passage kept for another fact can still name the hidden object, so the publication lists those passages. An object hidden later stays in the copies already given.

**What the studio receives.** Section 17 of the studio contract has optional fields `ontology` and `linked`. Engram can fill them. A far end is not counted among the objects of the copy.

| Studio field | Written from |
|---|---|
| `ontology` of the answer that opens the studio | `ontology.name` |
| `linked`: label, version and date of each other ontology, with the objects that links reach there | `linked` and `far_end`, after the audience cut |
| `ontology` on an object or on a group of links | `far_end.ontology`. Absent when this graph describes the object. Links of one kind that end in two ontologies make two groups |
| `state` on an object at the other end of a link | `far_end.state` |

**Two process catalogues** use the same mechanism. In BPMN, a step that runs another process is a call activity, and `calledElement` names that process (`src/bpmn-profile/tables/slot-carriers.json:1288`). Both repositories load the same list, `processes.csv`, with the columns `id,name,alias,described_by` and rows such as `P-02,Delivery round,delivery,delivery`. One repository owns the list and the other keeps a copy. An id is never used again. Links can go both ways, while the pin of lot 4 concerns definitions and stays one-way.

```yaml
# ordering/ontology.yaml, added lines. CallActivity also joins the steps in flowElements, flowNodeRef and SequenceFlow,
# and the outputs block names the new type and the two new relations.
node_types:
  Process: {definition: "The process as a whole, from its trigger to its result.", registry: processes}
  CallActivity: {definition: Step that runs another process.}
relation_types:
  calledElement: {source_types: [CallActivity], target_types: [Process]}
  same-as: {source_types: [Process], target_types: [Process]}
registries:
  processes: {source: processes, id_column: id, label_column: name, alias_columns: [alias], node_type: Process}
```

**What can wait.** Everything in this section except the lines just above, which change `profile_hash` (decision D7). No other part needs a new extraction, and rows can be added to a list at any time. Later: an object that is on no list, links seen from the side that does not hold them, and questions that cross two ontologies.

## 9. Truth, versions and scenarios

The truth is the facts quoted from the documents, plus the decisions that people made about them. Each run makes the facts again, so decisions, kept versions and scenarios live in files beside the graph.

| Need | What the format allows today | What is missing |
|---|---|---|
| Version of a fact | A period, `t` and `t_end`, on an object or a link (`src/temporal-interval.ts:24`), read by the time slice (`src/graph-time-slice.ts:174`). The status `superseded`, and the correction `supersede_entity` that replaces one object by another (`src/ontology-patch.ts:20`) | The prompt does not ask for the period |
| Validated fact | The status `validated`, set by the correction `set_status` with an author, a date and a reason (`src/ontology-patch.ts:16`, `:33-35`) | A listed record is `validated` because it is on the list (`src/profile-registry.ts:173`), not because someone checked it |
| Hypothetical fact | `INFERRED`, `candidate` and `assertion_basis` mark what the extraction guessed (`src/types.ts:14`, `:113`, `:521`) | A hypothesis made on purpose (point 6) |
| Contested fact | Nothing. When two documents give two values, one is lost without a message (§3) | PR #1103, not merged. It keeps each value with its period and its passage, until a rule or a person decides |
| Scenario kept apart from the truth | Nothing | Point 4 |

**1. Keep several versions and read an old one.**
- *Exists:* a store holds one state, and a push replaces it (`src/cli.ts:3477`, `src/storage/sqlite.ts:800-803`). A graph that cost model calls gets a dated local copy, one per day, without the ontology output (`src/export.ts:41-49`, `:97-100`). Git keeps what the tenant commits.
- *Minimum:* one folder for each kept version, outside `.engram/`. It holds the graph, the extraction, the ontology output, the decision log and a manifest with the version, the versions in `linked`, the commit, the date and the digest of each file. The existing commands read an old version by its path.
- *Can wait:* the command, yes. The content, no. A model does not read the same documents twice in the same way, so the merged extraction and the outputs of the first reindexing must be kept the day they are made, with their commit. The skill deletes the merged extraction in its last step (`src/skills/skill.md:828`), so copy it before that. The version can be computed from these files later.

**2. Compare two versions.**
- *Exists:* `graphDiff` lists the objects and links added and removed (`src/analyze.ts:466`), and an update runs it (`src/skill-runtime.ts:1405`). `discovery-diff` compares proposed types, not graphs (`src/cli.ts:3028`).
- *Minimum:* the same function also lists what changed on an object or a link: name, type, status, attributes, passages. It ignores the layout. A command takes two kept versions. An object with a new id is shown as moved, by the rule of `spec/SPEC_ID_DIFF_REPUBLISH_GUARD.md` (same name, same source file) with one more condition, the same type.
- *Can wait:* yes, once both versions are kept.

**3. Mark a version as the reference.**
- *Exists:* nothing for a version. An object can have the status `reference` (`src/types.ts:523`), without an author, but the files of §5 do not accept it (`src/ontology-profile.ts:43`).
- *Minimum:* a file with one line for each act: version, marked or withdrawn, who, when and why. The reference in force is the last mark that was not withdrawn. The mark stays out of the graph, because it would change the version. Only a kept version can be marked. The right to mark is the right to commit in the tenant's repository.
- *Can wait:* yes.

**4. Build a scenario.**
- *Exists:* a correction (`OntologyPatch`, `src/ontology-patch.ts:24-37`) names the profile and the extraction it was written for, and is refused on any other (`:522-523`). It is checked alone against the graph, it must cite a known source (`:362-371`), and applying it writes to the decision log. None of the nine verbs changes the value of an attribute (`:11-20`).
- *Minimum:* one file for each scenario: name, author, date and base version, then the ordered changes, each with a reason. A source is not required. The function of point 5 applies the changes to the base in order, so a step can use what an earlier step created. The base is not copied. The result is a separate output where each changed object names the scenario. No build reads a scenario. A change becomes true only when a person writes it as a correction.
- *Can wait:* yes, if the base version is kept.

**5. Keep a human correction when reindexing.**
- *Exists:* only for a shared list, which each run reads again (`src/configured-dataprep.ts:354`). Any other correction goes to the decision log (`src/ontology-patch.ts:646`), which is read only to be displayed (`src/ontology-reconciliation-api.ts:104`). No build applies it. Writing to that log is refused until `engram.yaml` sets `decisions_path` (`src/ontology-patch.ts:620`). The ontology output drops the attributes, and it drops the record id when the list has no `partition_column` (`src/ontology-output.ts:221-235`, `:396-404`). The code that reads this output to check a correction has no field for attributes either (`src/ontology-patch-context.ts:110-133`).
- *Minimum:* build the function that `spec/SPEC_ONTOLOGY_LIFECYCLE_PATCH_AMENDMENT.md` specifies (rules PRJ-1 to PRJ-7 and RBS-1 to RBS-6). At each run it applies the log to the new graph and writes the result apart. A correction whose object changed or disappeared is reported, never applied in silence. Add a verb that changes the value of an attribute. Keep the attributes and the record ids in the ontology output and in the code that reads it. Without them, no attribute can be corrected, and the corrections of an application stop applying when its name changes in the list.
- *Can wait:* yes, with the `outputs` block of §5 in place and the extraction kept. The output is made again from that extraction, without a model. Set `decisions_path` before the first correction.

**6. State a hypothesis on purpose.**
- *Exists:* only in the communication profile, with the attribute `epistemicStatus` and its value `hypothesis` (`profiles/communication/0.1.0/profile.yaml:40`). Engram also has a vocabulary for what is existing, planned or proposed (`src/status-confidence/vocabulary.ts:19`), which dataprep does not use.
- *Minimum:* what a person supposes is a step of a scenario, never a fact. What a document plans or proposes is a fact quoted from that document. Its type or relation has the attribute `reality: {kind: enum, values: [existing, planned, proposed]}`, set only when the passage says it. A second attribute, `period: {kind: string}`, keeps the dates as the passage gives them. Code can turn them into `t` and `t_end` later. Both are declared on every relation and on every type except the reference types, because an attribute that the type does not declare is refused (`src/communication/attributes.ts:41-43`).
- *Can wait:* the first case, yes. The two attributes, no: they change `profile_hash` (decision D7).

## 10. Lots

**Lot 0. The example, with no change in `src/`.** `tests/fixtures/description-demo/` holds the folders of §5, two short documents and one hand-written extraction per folder. Tests:
- Both files load, and a copy with `lineage: engram` passes the metamodel gate.
- Both dataprep runs give the same node ids for the shared lists.
- Both extractions validate, although the documents are in Markdown and have no pages. Without the `citation_policy` block, the same extractions are refused. An edge `uses-application` from a task to a data object is refused.
- After the merge, `Order Desk` is one node and the path from the task to the role exists.
- The ontology output of each folder holds every object and every link of its extraction.

**Lot 1. Extraction that keeps links, attributes and pages, with a stable digest.** Required before the full reindexing.
- Prompt: definitions, aliases, attributes with their allowed values, and the node id of each registry record. It lists all records up to a limit, then only those whose name or alias occurs in the text being read. Attributes of a relation are included: the metamodel accepts them (`src/metamodel/validate-nodes.ts:535`), but the loader drops them (`src/ontology-profile.ts:102-110`). The answer format gets a field `attributes` on nodes and links, which it lacks today (`src/profile-prompts.ts:145-155`).
- Sources: the prompt asks for the page of a passage when the text shows it, and for the section otherwise. The text of a converted PDF gets a mark at the start of each page. Today its pages are joined (`src/pdf-preflight.ts:74`).
- Join: before the build, a pure function moves an extracted node onto its registry node when it carries that record id, or when its name equals the label or an alias of exactly one record of the list bound to its type. Edges, citations and attributes follow. The registry keeps its label and status.
- Validation: both `validate-extraction` commands receive the registry records and check the field `attributes` with the existing `checkAttributes` (`src/communication/attributes.ts:34`). That function gains the kind `timestamp`: it refuses every value of this kind today, although the metamodel allows it (`src/metamodel/validate-attributes.ts:18`). A fact from a PDF without a page gives a warning. The rule that says which formats have pages already exists (`src/cited-source-refs.ts:128`).
- Digest: the ontology output first makes every path relative to the folder of `engram.yaml`, those of the citations included, with the function that the build uses (`src/portable-artifacts.ts:94`). `graph_hash` then leaves out the token counts and does not depend on the order of the nodes and links. The digest of the first reindexing is therefore final. For existing users it changes once, and their corrections in progress have to be written again. The release note must say so. A list keeps the path `../references/applications.csv`, as in `graph.json` today. `portable-check` refuses such a path (`src/portable-artifacts.ts:248`) and will accept it when it stays inside the Git repository.
- Tests: an extracted "order screen" ends on `registry_applications_APP_01` with its edges, citations and attributes. Two records never merge. An ambiguous name stays apart. An unknown record id, an enum value outside the list and an undeclared attribute are refused. The same extraction gives the same `graph_hash` in another folder and from the cache. `portable-check` accepts the folders of §5 and refuses a path that leaves the repository.

**Lot 2. ArchiMate description profile, draft.** Tests: the metamodel gate accepts it. Every type is in `ARCHIMATE_CATALOGUE`, and every source, relation and target it allows is in `expandArchimateTuples()`. That function gives only the standard relation keys (`src/ontology-guardian/diagram-profiles.ts:187`), so the test first removes `--<word>` from a key such as `realization--data`. The pin equals the one in `NATIVE_DIAGRAM_PROFILE_PINS` (`src/sheet-ontology/metamodel-pins.ts:71`). Manifest and packed files match, as in `tests/togaf/`.

**Lot 3. BPMN description profile, draft.** Tests: the same checks for the gate, the pin, the manifest and the packed files. Every type of its own is in the core tier (`src/bpmn-profile/tables/tiers.json`). Every relation is `SequenceFlow`, a slot of `slot-carriers.json` or one of the three links. The links agree with the ArchiMate matrix when a task is read as a `business-process`.

**Lot 4. Pin between two ontologies.** `standard.json` for a tenant, checked by `engram profile validate` with `verifyOntologyProfilePin` (§7). The command also checks that the pinned file holds each reference type, that both files bind it to a list with the same name and id column, and that the pinned ontology has no pin to another ontology. Tests: files without `lineage` pass. A wrong digest, a missing reference type, a list bound to another id column, an ontology that pins itself and two ontologies that pin each other are refused. Adding `standard.json` leaves `profile_hash` unchanged.

**Lot 5. Far ends and versions (§8).** Three parts: the link step, which fills `far_end`, `ontology` and `linked`; the function that gives the state of an object; and the merge rules. `toJson` writes a closed list of header fields (`src/export.ts:358-364`), so the new ones are added to it. The link step runs after the ontology output, because `ontology.version` needs `graph_hash`, and `graph_hash` does not cover what the step writes. The commit is read before the first document, with a mark when a document is not committed. `merge-graphs` applies its new rules only when every graph has an `ontology` header, and otherwise merges as today. `engram build` will unite two objects with the same name only when they have the same type, which `deduplicateByLabel` ignores today (`src/build.ts:301`). If the header of the unique-ids draft lands first, its repository, commit and profile digest are reused.
- Tests on links: a call activity of ordering reaches a process of the other repository, and the far end and the pair of versions survive a write and a reload. A record gone from the other graph is marked out of date. A graph that cannot be opened gives no version.
- Tests on versions: a second run without a change gives the same version, also in another folder. A new version of delivery changes the far ends and `linked` of ordering, but not its `graph_hash` or its version, and a correction in progress on ordering stays valid. Two ontologies that point at each other keep their versions, whichever is built first.
- Tests on merging: `merge-graphs` unites a reference with its description, gives the same result in both orders of the files, and keeps the passages of both. It stops on two descriptions of one id. A lane and a process with the same name stay apart after `engram build`.

**Lot 6. Studio fields and audience cut (§8).** Tests: each group of links ends in one ontology, and a far end is not counted as an object. The state of an object, here or at the far end, comes from the function of lot 5 and is never `validated`. When a far end is hidden, the copy holds neither its id nor its name, and the count of links goes down. The one exception is a passage kept for another fact, which the publication lists. Without the list of delivery, no link to delivery is left. A link that was not checked is left out.

**Lot 7. Versions kept, compared and marked (§9, points 1 to 3).** Tests: an old version opens after a new run. A comparison lists an object added, removed, moved and changed, and ignores the layout. A lane that is gone and a new process with the same name are not one object moved. A mark on a version that is not kept is refused. A withdrawn mark stays in the file.

**Lot 8. Corrections applied at each run (§9, point 5).** Lots L1 to L8 of the lifecycle amendment, which still waits for the owner's acceptance, and the verb that changes the value of an attribute. The ontology output and the code that reads it also keep the attributes and, for every listed object, the ids of its list and record. This changes `nodes.json` for a list without a `partition_column`, which a test holds fixed today (`tests/ontology-output.test.ts:430`). Tests: those of the amendment. A corrected value survives a full reindexing. An application renamed in its list keeps its corrections. A correction whose object is gone is reported. The graph made from the documents holds no correction.

**Lot 9. Scenarios (§9, point 4).** Needs lots 7 and 8. Tests: a step uses an object created by an earlier step. The base, the decision log and the next build stay the same, byte for byte. A scenario on a version that is not kept is refused. Each changed object names the scenario.

**Order for a tenant:** write the files with the choices made in D7 and D10, wait for lot 1, try one process, reindex everything, keep the merged extraction, the outputs and the extraction cache, then the studio. Lots 2 to 4 leave the ontology files unchanged and can land before or after the reindexing. Lots 5 and 6 come before a studio that shows several ontologies. Lots 7 to 9 follow. None of the lots 5 to 9 needs a new extraction. Later: `alias:Type` in dataprep, registration of tenant ontologies, local subtypes, several profiles in one run, export to a BPMN model.

## 11. Owner decisions

**D1. How many process ontologies at the start?**
- A. One for all processes, with one folder per process. One file to maintain, but a change of type extracts every process again.
- B. One per major process. A change touches one process, but a common change is copied into every file.
- C. Start with A. A process gets its own file when it needs a type or an attribute that the others do not have.
- Recommendation: C. The keys stay standard, so a process that leaves the shared file still joins the others.

**D2. Which documents feed the transverse ontology?**
- A. The lists and the documents about organisation, applications and data. Each process document is read once.
- B. All documents, with both ontologies. Nothing is missed, but process documents are extracted twice and their PDFs converted twice.
- C. One ontology for everything. One reading, but any change extracts the whole corpus again.
- Recommendation: A. D3 covers an application known only from a process document.

**D3. What happens when a task names an application that is not on the list?**
- A. Keep it as a separate node, reported as missing. Once someone adds it to the list, the next build joins it without a new extraction (lot 1).
- B. Refuse the extraction. The graph is clean, but one missing name blocks a document.
- C. Add it to the list automatically. No manual work, but misspellings and duplicates enter the list.
- Recommendation: A. The validator already gives a warning in this case (`src/profile-validate.ts:511`).

**D4. What does the process ontology deliver first?**
- A. Facts quoted from the documents: steps, roles, order and links. They can be searched and linked at once, but not drawn as BPMN.
- B. A BPMN model per process, ready to draw. The reindexing then waits for native extraction, which `bpmn@2` excludes today.
- Recommendation: A. The types keep their BPMN names, so a later export can start from these facts.

**D5. Where do the two generic profiles live?**
- A. Two drafts in `profiles/`. Each has its own version and tests.
- B. One combined profile. One file to publish, but a tenant that only wants processes takes everything.
- C. Inside the TOGAF profile. No new folder, but TOGAF compares two states of an architecture, which is another purpose.
- Recommendation: A.

**D6. Is a tenant's private ontology registered?**
- A. No. It stays in the tenant's repository, pinned by version and digest.
- B. Yes, as `ext.<publisher>.<domain>`. This needs the TP lots to become usable (§3). Any licence other than MIT, Apache-2.0 or CC0 is refused while question U10 is open (`src/lineage-registry/third-party/admit-input.ts:96`). `lineage` should then be written before the full reindexing.
- C. Only a neutral extract is published. Others can reuse it, but someone must keep private content out of it.
- Recommendation: A for now. Moving to B later costs one full extraction.

**D7. What do the ontology files hold before the first reindexing, besides §5?** Each entry added later makes the next run extract every document again.
- A. Nothing more. This is the fastest start, but links between process catalogues and the difference between existing and planned each cost a full extraction later.
- B. The process list, `CallActivity`, `calledElement` and `same-as` (§8), and the attributes `reality` and `period` on every relation and on every type except the reference types (§9, point 6). A few more lines, and the needs known today cost no other extraction.
- C. B, and the block of PR #1103 once it is merged. Contested values are found at the first reading, but the reindexing waits for a merge whose date is unknown.
- Recommendation: B. If PR #1103 is merged before the reindexing starts, add its block.

**D8. Which side holds a link between two ontologies?**
- A. The side that has the passage. The link and its evidence stay together, but the other side does not show it in the first version.
- B. Both sides. Each one shows it, but the two can disagree and the link is counted twice.
- C. A separate file of links. There is one place to look, but it belongs to no ontology, and its audience has to be managed apart.
- Recommendation: A.

**D9. Where are the kept versions stored?** They are the first reindexing, each reference version and each base of a scenario.
- A. In the tenant's repository. History and access rights come with it, but it grows with each version.
- B. In the tenant's object store. The repository stays small, but there is one more access and one more backup to manage.
- Recommendation: A. Move to B if the graph files become too large for Git.

**D10. How precise must the source of each fact be?** The answer is part of `profile_hash`, so changing it later makes the next run extract every document again.
- A. The document. Every format is accepted. The page or the section is still asked for, and a PDF fact without a page is kept with a warning (lot 1).
- B. The page, which engram requires when the file says nothing. Every passage is quick to find, but Word and Markdown documents are refused because they have no pages.
- C. The section. It suits documents without pages, but no check reads it today, so a missing section goes unnoticed.
- Recommendation: A, already written in §5.
