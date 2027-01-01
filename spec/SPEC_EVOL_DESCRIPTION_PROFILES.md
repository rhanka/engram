# SPEC_EVOL_DESCRIPTION_PROFILES: describing an organisation and its processes on ArchiMate and BPMN

| | |
|---|---|
| Status | Draft. The owner took decisions D1 to D12 on 2026-12-30 (§11); no decision remains open. Round 4 answers what a tenant found while it wrote the files of §5: four transverse ontologies instead of one, links carried by a list, page images, and checks that refuse a wrong file. Round 6 records four precisions after the tenant realigned its files. Lots 0 and 1 are built on branch `feat/description-profiles-lot1`; lots 2 to 9 are not built. |
| Date | 2026-12-30 |
| Base | `main` at commit `32c62b6ea`. It contains PR #1103, which the released package `@sentropic/engram` 0.38.0 does not have. The code was read, not run. Lot 0 is the first time engram loads the examples of §5. One branch that is not merged was also read: `docs/unique-graph-ids` at `4f796a6ab`. |
| Owner request, 30/12 | « d'abord les ontologies de description sur nos bases standard ArchiMate et BPMN (des transverses : organisation, applications, données ; et potentiellement une par processus majeur), puis réindexation complète, puis le studio ». Added the same day: correct facts, keep versions, build the truth and hypothetical scenarios, link two repositories of processes, and write four transverse ontologies linked by shared lists. |
| Examples | Invented: a bakery, its ordering process and its delivery process. The fourth transverse ontology, `premises`, is invented too. |

## 1. Answer

A tenant can describe its organisation, its applications, its data and its premises in four ontologies and its processes in a fifth, with files that dataprep already accepts. The five meet on shared lists. Every ontology that names an application loads the same list of applications, so an application has the same node id in every graph. This needs no `extends`.

Extraction has eight defects to fix before the full reindexing (lot 1):

- The prompt shows neither the definition of a type nor the attributes of a type or of a relation.
- An application found in a document can become a second node beside the listed one. The ontologies are then no longer linked.
- A record id that is absent from the list is accepted.
- A PDF loses its page numbers when it is converted to text, so a fact cannot say which page it comes from.
- It also loses its drawings, so a step that is only drawn in a flowchart is missed.
- The digest of an extraction changes when the same results come from the cache or from another folder. Versions and corrections rely on that digest.
- `engram profile validate` accepts a file that names a missing list, and a key that no code reads.
- A link that a list states, such as the data that an application holds, never reaches the graph.

The generic ArchiMate and BPMN profiles (lots 2 and 3) and the version pins between ontologies (lot 4) can come later. They do not change the tenant's files.

Two ontologies in two repositories are linked in the same way, through a shared list (§8). The graph that holds the link keeps a short record of the object at the other end, and the version of the other ontology that the link was checked with. Two descriptions of one object are never merged.

Corrections, kept versions and scenarios live in files beside the graph, because each run makes the graph again (§9). Today a correction goes to a log that no build reads.

Both can be built after the full reindexing without a new extraction, on two conditions. The ontology files hold from the start every type, relation, attribute and tree that will be needed (decisions D7 and D11), and how precise each source must be (decision D10). The extraction and the outputs of that reindexing are kept.

## 2. Terms

| Term | Meaning here |
|---|---|
| Native profile | `archimate@2` or `bpmn@2`: the vocabulary of a drawn diagram. Dataprep cannot load it. |
| Description profile | An ontology file (`node_types`, `relation_types`, `registries`) that `engram profile dataprep` loads to guide extraction from documents. |
| Transverse ontology | An ontology about a subject that all processes share, such as organisation, applications, data or premises. |
| Registry | A list of known records (CSV, JSON or YAML) bound to one node type. Each record becomes a node with a fixed id, `registry_<registry>_<record id>` (`src/registry-node-id.ts:4`). |
| Link table | New term. A file in which each row links two records of the lists. It creates no node. |
| Reference type | New term. A node type that an ontology lists only to point at it. One or more other ontologies describe its records, and own its meaning and its attributes. |
| Metamodel gate | The check that a template passes before registration (`src/metamodel/validate.ts`). Dataprep does not run it. |
| Far end | The object at the other end of a link, when another ontology describes it. |
| Version of an ontology | In §8 and §9, a string that identifies one build of its graph. The three-part number in the ontology file numbers the definitions only. |
| Decision log | The file that keeps each correction made by a person, with its author, date and reason. |
| Scenario | An ordered list of changes on one kept version. It is never mixed with the facts. |
| Studio copy | The file that engram will write for the studio, for one ontology and one group of readers (an audience). Not built. |

## 3. What the code does today

**Gap 1, ArchiMate: confirmed.** No generic description profile exists. TOGAF is a comparison profile, and its `archimate.json` pins `archimate@2` and maps TOGAF blocks to element types. `archimate@2` is itself a draft, like `bpmn@2` (`src/ontology-guardian/diagram-registry.ts:97`, `:121`).

**Gap 2, BPMN: confirmed.** `bpmn@2` is code and a draft record (`src/bpmn-profile/bundle-build.ts:36`). `profiles/` has no BPMN entry. Extraction from documents is a stated non-goal (`spec/SPEC_ENGRAM_BPMN_PROFILE.md:18`).

**Gap 3, several ontologies: confirmed, with a second obstacle.** `extends` is refused (`src/metamodel/composition.ts:12`). External references written `alias:Type` pass the metamodel gate (`src/metamodel/validate-nodes.ts:520`), but dataprep refuses any relation end that the file does not declare itself (`src/ontology-profile.ts:467-476`).

**Gap 4, links carried by a list: confirmed.** A list gives nodes and never a link (`src/profile-registry.ts:172`). The block `hierarchies` reads a parent column, but it writes two files beside the graph and no link in the graph (`src/ontology-output.ts:475-489`).

**Gap 5, drawings: confirmed.** Nothing in engram makes an image of a page. `full_page_screenshot_vision` only stops excluding a folder of images that were made elsewhere (`src/configured-dataprep.ts:83-88`). `image_analysis` has no effect on dataprep, because no command calls its function (`src/image-dataprep.ts:167`). A PDF that has text gives text and no image (`src/pdf-ocr.ts:156-175`), and so does a Word document (`src/detect.ts:448`). One way may exist today. With `pdf_ocr: off`, a PDF is not converted and the assistant opens it (`src/pdf-ocr.ts:307`, `src/skills/skill.md:131`), so it sees the drawings if it can show the pages. This was not tried.

**Correction on third-party registration.** Lots TP-0 to TP-8 are merged (`c7e99aae0` to `faf3aa1a3`). They are not usable yet: no other module imports them and the package does not export them (`src/lineage-registry/third-party/index.ts:3`).

Other facts that shape the design:

| Fact | Where |
|---|---|
| One run loads one profile. A document needed by two ontologies is extracted twice. | `src/configured-dataprep.ts:323` |
| `profile validate` opens no list: it compares their names with those of `engram.yaml`. Dataprep reads the lists after it has converted the PDFs, or before when the file has the block of rule 12. It skips a missing folder without a message. | `src/cli.ts:2846-2850`, `src/ontology-profile.ts:748-754`, `src/configured-dataprep.ts:326`, `:337`, `:352-358` |
| An unknown key passes without a message, in `engram.yaml` and in most blocks of the ontology file. The metamodel gate lets it pass too. | `src/ontology-profile.ts:331-582`, `src/project-config.ts:238-325`, `src/metamodel/validate-nodes.ts:309-369`, `:470-542` |
| The loader drops the attributes and the description of a relation. `profile_hash` still covers them in a file with `metamodel_version`, as in §5, because it is then the digest of the whole file, without its display settings. | `src/ontology-profile.ts:103-111`, `:621-630`, `:731`, `src/ontology-guardian/digests.ts:120-123` |
| The prompt gives type names, relation ends and three sample records per registry. It gives no definition, no type alias and no attribute. | `src/profile-prompts.ts:29`, `:37-54`, `:74-88` |
| The prompt asks for `registry_id` and `registry_record_id`, not for the id of the registry node. `merge-graphs` joins on node id alone. | `src/profile-prompts.ts:85`, `src/merge-graphs.ts:103` |
| When two results give the same node, the merge keeps the first. The runtime adds the citations of the second, and the script of the skill drops it whole. Both lose its attributes. A link keeps every citation, but only the attributes of one result. | `src/skill-runtime.ts:563-569`, `src/skills/skill.md:368`, `src/graph.ts:195-199` |
| `validate-extraction` does not receive the registry records, so an unknown record id passes. | `src/cli.ts:2894`, `src/skill-runtime.ts:765` |
| With `--profile-state`, the semantic cache is stored under `profile_hash`, without a prompt version. A changed profile extracts everything again. A changed prompt reuses the old results. | `src/cache.ts:268` |
| Converted PDFs are kept in each state directory. A PDF listed in two configurations is converted twice. A text that exists is used again, whatever the mode and the release. | `src/configured-dataprep.ts:354`, `src/pdf-ocr.ts:140` |
| When the file has no `citation_policy`, every link needs a page number, and so does every node without a record id. Word and Markdown documents have no pages, so their extraction is refused. The text of a converted PDF has no page numbers either. | `src/ontology-profile.ts:157`, `src/profile-validate.ts:120-128`, `:504`, `:549`, `src/pdf-preflight.ts:74` |
| `graph_hash`, the digest of an extraction, covers the absolute path of each list, the token counts and the order of the nodes. | `src/ontology-output.ts:495`, `src/profile-registry.ts:93`, `src/skills/skill.md:363`, `:374` |

## 4. The minimum

| Ontology | Types it describes (their shared list) | Links | Reference types |
|---|---|---|---|
| `organisation` | `business-actor`, `business-role` (`roles`) | `assignment`: actor to role. `composition`: actor to actor | none |
| `applications` | `application-component` (`applications`), `application-service` | `realization`: component to service. `serving`: both to role. `access`: both to business object and data object | `business-role`, `business-object`, `data-object` |
| `data` | `business-object` (`business-objects`), `data-object` (`data-objects`) | `realization`: data object to business object. `composition`: business object to its parts, from the list | none |
| `premises` | `location` (`sites`) | `composition`: site to its rooms, from the list. `assignment`: site to role | `business-role` |
| `ordering`, for the processes | `Process` (`processes`), `Lane`, `StartEvent`, `EndEvent`, `UserTask`, `ServiceTask`, `ExclusiveGateway`, `CallActivity` | The BPMN links of §5. `uses-application`, `reads-data` and `writes-data`: task to reference type. `access` and `corresponds-to`: process to business object and to process, from the lists | `application-component`, `business-object`, `data-object` |

The first four use `archimate@2` types and the last one `bpmn@2` types. A type may be described by several ontologies—for example `Process` by `ordering` and `delivery`, or by a transverse catalogue ontology and a process ontology—as long as each record is described by one ontology only, named in `described_by` on its shared list (§8; empty only when no ontology describes an external record). When only one ontology describes a type, `described_by` is optional. Each document goes to the folder of its main subject (decision D2). A document listed in two folders is read twice, each time with a different prompt.

How it runs:

1. Write the shared lists. Then run `engram profile dataprep <folder>` for the five folders, in any order or at the same time. No folder reads another one.
2. The assistant extracts each folder's documents with that folder's prompt. `engram profile validate-extraction` checks the result.
3. The usual build writes one `graph.json` per folder. `engram merge-graphs` joins the folders in one command, in any order: the merge result does not depend on the folder order. Today the last file wins on a shared node (`src/merge-graphs.ts:103`), and no folder order puts each ontology after all those that point at it when two ontologies point at each other (such as `applications` and `data`, or `data` and a process ontology). From lot 1 on, dataprep marks each row of a shared list with `described_by` as owned or unowned (`registry_owned`) from `ontology.name`, and `merge-graphs` replays unowned references before the owning description in a fixed order, so the owning ontology's attributes and passages win whatever the folder order (tested by `merges cyclic references independently of folder order` in `tests/description-demo.test.ts`, alongside Lot 0's `keeps shared registry node ids across both run orders`). Lot 5 also unites the passages of the graphs that point at the record, and stops if two ontologies describe one id.

**Why the ids stay identical.** The id of a listed record is built from the registry name and the record id. The document, the order of the runs and the machine play no part in it. The five graphs therefore give it the same id, as long as each ontology uses the same registry name, the same file and the same id column, and as long as an id is never changed or used again. Any other node takes its id from the name of its document (`src/skills/skill.md:313`) and is never shared, so two processes that both "Check the stock" keep two nodes. A type that another ontology points at therefore needs a list. Two ids that differ only by punctuation, such as `APP-01` and `APP.01`, give one node, and the second record is dropped (`src/node-id.ts:26-33`, `src/profile-registry.ts:150`). Lot 1 refuses them.

In the bakery, the task "Take the order" uses `Order Desk`. The applications graph says that `Order Desk` serves the counter clerks and stores the order form. After the merge, `Order Desk` is one node, `registry_applications_APP_01`, and a path leads from the task to the clerks. Until lot 1, this works only if the extraction reuses that node id and repeats the node, because an edge with a missing end is refused (`src/validate.ts:130`). The tenant has to give the assistant this instruction.

**From a task to data, the business object is the pivot.** A task points at the business object when the passage names the information as the business does, such as "the order". It points at the data object only when the passage names what an application stores, such as "the order form in Order Desk". One passage gives one link, never both. The data ontology joins the two objects with `realization`, so a question about the order can also find the tasks that use the order form.

Neither standard defines a relation between a BPMN task and an ArchiMate element, so `uses-application`, `reads-data` and `writes-data` belong to engram. If the task is read as an ArchiMate `business-process`, the first is `serving` read backwards and the two others are `access`, to a business object as well as to a data object. The pinned matrix allows them all. A lane can be linked to a role in the same way, with the reference type `business-role` and the BPMN slot `partitionElementRef` (`src/bpmn-profile/tables/slot-carriers.json:145`). The minimum does not need it, but adding it later extracts every process again.

## 5. What a tenant writes now

```text
organisation/  applications/  data/  premises/  ordering/    each with engram.yaml, ontology.yaml and documents/
references/    roles.csv  applications.csv  business-objects.csv  data-objects.csv  sites.csv  processes.csv
               application-objects.csv  process-objects.csv  (link tables)    document-dates.csv  (source dates, rule 12)
```

```yaml
# applications/ontology.yaml
metamodel_version: engram.metamodel/v1
id: bakery.applications
version: "1.0.0"
citation_policy: {minimum_granularity: file, require_source_file: true}   # rule 9, decision D10
node_types:
  application-service:
    definition: Function that an application offers.
    attributes: &facts   # rule 10, decision D7
      reality: &reality {kind: enum, values: [existing, planned, proposed]}
      period: &period {kind: string, description: The dates as the passage gives them.}
  application-component:
    definition: Application used by people or by other applications.
    registry: applications
    attributes:
      hosting: {kind: enum, values: [on-site, online]}
      reality: *reality
      period: *period
  business-role: {definition: Defined in bakery.organisation., registry: roles}
  business-object: {definition: Defined in bakery.data., registry: business-objects}
  data-object: {definition: Defined in bakery.data., registry: data-objects}
relation_types:
  realization: {source_types: [application-component], target_types: [application-service], attributes: *facts}
  serving: {source_types: [application-component, application-service], target_types: [business-role], attributes: *facts}
  access: {source_types: [application-component, application-service], target_types: [business-object, data-object], attributes: *facts}
registries:
  applications: {source: applications, id_column: id, label_column: name, alias_columns: [alias], node_type: application-component}
  roles: {source: roles, id_column: id, label_column: name, alias_columns: [alias], node_type: business-role}
  business-objects: {source: business-objects, id_column: id, label_column: name, alias_columns: [alias], node_type: business-object}
  data-objects: {source: data-objects, id_column: id, label_column: name, alias_columns: [alias], node_type: data-object}
annotation_authority:   # rule 12, decision D7
  requires: {id: annotation-trust-feedback, version: 0.2.3}
  root: {area: bakery, function: head-office}
  tables: {sources: document-dates}
  claim_kinds:
    hosting: {on: application-component, value: hosting, compare: exact, qualifiers: [reality], area_from: everywhere, period_from: document-date}
outputs:
  ontology: {enabled: true, relation_exports: [realization, serving, access],
    canonical_node_types: [application-component, application-service, business-role, business-object, data-object]}
```

```yaml
# ordering/ontology.yaml
metamodel_version: engram.metamodel/v1
id: bakery.ordering
version: "1.0.0"
citation_policy: {minimum_granularity: file, require_source_file: true}
node_types:
  Process:
    definition: The process as a whole, from its trigger to its result.
    registry: processes
    attributes: &facts
      reality: {kind: enum, values: [existing, planned, proposed]}
      period: {kind: string, description: The dates as the passage gives them.}
  Lane: {definition: Role or team that carries out a group of steps., attributes: *facts}
  StartEvent: {definition: What triggers the process., attributes: *facts}
  EndEvent: {definition: How the process ends., attributes: *facts}
  UserTask: {definition: Step that a person does with an application., attributes: *facts}
  ServiceTask: {definition: Step that an application does alone., attributes: *facts}
  ExclusiveGateway: {definition: Choice after which one path is followed., attributes: *facts}
  CallActivity: {definition: Step that runs another process., attributes: *facts}
  application-component: {definition: Defined in bakery.applications., registry: applications}
  business-object: {definition: Defined in bakery.data., registry: business-objects}
  data-object: {definition: Defined in bakery.data., registry: data-objects}
relation_types:
  flowElements: {source_types: [Process], target_types: [StartEvent, EndEvent, UserTask, ServiceTask, ExclusiveGateway, CallActivity], attributes: *facts}
  flowNodeRef: {source_types: [Lane], target_types: [StartEvent, EndEvent, UserTask, ServiceTask, ExclusiveGateway, CallActivity], attributes: *facts}
  SequenceFlow: {source_types: [StartEvent, UserTask, ServiceTask, ExclusiveGateway, CallActivity], target_types: [EndEvent, UserTask, ServiceTask, ExclusiveGateway, CallActivity], attributes: *facts}
  calledElement: {source_types: [CallActivity], target_types: [Process], attributes: *facts}
  uses-application: {source_types: [UserTask, ServiceTask], target_types: [application-component], attributes: *facts}
  reads-data: {source_types: [UserTask, ServiceTask], target_types: [business-object, data-object], attributes: *facts}
  writes-data: {source_types: [UserTask, ServiceTask], target_types: [business-object, data-object], attributes: *facts}
  access: {source_types: [Process], target_types: [business-object], attributes: *facts}      # stated by a link table
  corresponds-to: {source_types: [Process], target_types: [Process], attributes: *facts}      # stated by the list of processes (§8)
  same-as: {source_types: [Process], target_types: [Process], attributes: *facts}             # stated by a passage (§8)
registries:   # the last three are the same as in applications/ontology.yaml
  processes: {source: processes, id_column: id, label_column: name, alias_columns: [alias], partition_column: catalogue, node_type: Process}
  applications: {source: applications, id_column: id, label_column: name, alias_columns: [alias], node_type: application-component}
  business-objects: {source: business-objects, id_column: id, label_column: name, alias_columns: [alias], node_type: business-object}
  data-objects: {source: data-objects, id_column: id, label_column: name, alias_columns: [alias], node_type: data-object}
outputs:
  ontology: {enabled: true,
    relation_exports: [flowElements, flowNodeRef, SequenceFlow, calledElement, uses-application, reads-data, writes-data, access, corresponds-to, same-as],
    canonical_node_types: [Process, Lane, StartEvent, EndEvent, UserTask, ServiceTask, ExclusiveGateway, CallActivity, application-component, business-object, data-object]}
```

The three other files follow the same model with the content of §4. Two of them also declare a tree, `data` for the parts of an object and `premises` for the rooms of a site:

```yaml
# data/ontology.yaml, the lines about the tree. The column parent_id holds the id of the parent.
hierarchies:
  object-parts: {registry: business-objects, parent_column: parent_id, child_column: id, relation_type: composition, parent_node_type: business-object, child_node_type: business-object}
--- # ordering/engram.yaml. Each folder names its ontology and only the lists and tables that it uses.
version: 1
ontology: {name: ordering, label: Ordering}
profile: {path: ontology.yaml}
inputs:
  corpus: [documents]
  registries: [../references/processes.csv, ../references/applications.csv, ../references/business-objects.csv, ../references/data-objects.csv, ../references/process-objects.csv]
  links:   # rule 11, decision D11: one row gives one link when this ontology owns the from record
    - {source: process-objects, relation: access, from: {registry: processes, column: process_id}, to: {registry: business-objects, column: object_id}}
    - {source: processes, relation: corresponds-to, from: {registry: processes, column: id}, to: {registry: processes, column: trade_id}}
dataprep: {pdf_ocr: dry-run, full_page_screenshot_vision: true}   # rule 13, decision D12
```

`applications.csv` has the columns `id,name,alias,described_by` and rows such as `APP-01,Order Desk,order screen,applications`. One column holds one alias. `business-objects.csv` also has `parent_id`. `processes.csv` also has `catalogue` and `trade_id` (§8). Each list has its own prefix, because the tree view of the studio finds an object by its record id alone (`src/scene-hierarchies.ts:10-13`).

A link table has two columns of ids. `application-objects.csv` says which application holds which object, and `applications/engram.yaml` reads it for `access`. The link goes from the application or the process to the object, as `access` does in the standard, whatever the order of the columns. When several process folders share `processes.csv` and `process-objects.csv` (decision D1), each folder declares the same `inputs.links` and emits only the rows whose `from` record it owns (`described_by` equals `ontology.name`); the ontology of the local `shop` process owns its cross-catalogue `corresponds-to` links (§7, §8).

The files follow thirteen rules:

1. **A type key is the standard id.** `application-component` is the `archimate@2` id. `UserTask` stands for `bpmn:UserTask`, because a local key cannot contain `:` (`src/metamodel/validate-nodes.ts:402`).
2. **A relation key is the standard id**, such as `serving` or `SequenceFlow`, or the name of a BPMN slot: `flowElements` for `Process.flowElements`, `flowNodeRef` for `Lane.flowNodeRef`.
3. **A relation allows every source with every target it lists.** List only the pairs that the standard allows together. For another pair, add a key `<standard id>--<word>`. A file that held the two `realization` links or the three `composition` links of §4 would split them with keys such as `realization--data` and `composition--site`.
4. **Own attributes use the v1 form**: `kind`, `required`, `description`, `values`. A local variant (team, shop, supplier) is an enum attribute, not a new type.
5. **A reference type has a one-line definition and its registry, nothing else.**
6. **No `extends` and no `data_model` block.** The second excludes `metamodel_version` (`src/ontology-profile.ts:345`).
7. **The version has exactly three parts.** A draft not yet used by any indexing run may change at `0.1.0`; the first version used by an indexing run is frozen, and any later change bumps it.
8. **The `outputs` block names every type and every relation.** Versions and corrections need the files it produces (§8, §9). They are off by default, and empty without the two lists (`src/ontology-profile.ts:292-300`, `src/ontology-output.ts:208`, `:398`). Adding the block after the reindexing would change `profile_hash`.
9. **The `citation_policy` block says how precise each source must be** (decision D10). Like `outputs`, it is there from the start because it is part of `profile_hash`. Without it, engram asks for a page number and refuses documents that have no pages (§3). The key `dataprep.citation_minimum` of `engram.yaml` cannot replace it, because no check reads that key (`src/project-config.ts:381`).
10. **`reality` and `period` are on every relation, and on every type except the reference types** (decision D7). §9 says what they hold. A YAML alias such as `*facts` avoids writing them each time.
11. **When a list states a link, the ontology file names the relation and `engram.yaml` names the table** (decision D11, §7). Only rows whose `from` record belongs to this ontology become links, so shared tables emit no edge with two foreign ends. A tree goes in `hierarchies` instead. Today engram ignores `inputs.links`. Lot 1 reads it.
12. **The `annotation_authority` block keeps both values when two documents disagree** (decision D7). It comes from PR #1103, and the released package 0.38.0 ignores it. It suits a fact that has one value at a time, about an object of a list. A step takes its id from its document, so two documents never speak of the same step. Each field that the block names is a declared attribute. The table `document-dates.csv`, named in `inputs.registries` like the lists, gives the date of each document in the columns `id,source,file,dated`. Without a date, the values are listed but not compared (`src/annotation-authority/claims.ts:119-124`). Filling the table later costs no extraction, but changing the block does.
13. **The `dataprep` block says how a PDF is read** (decision D12). `full_page_screenshot_vision` makes page images from lot 1 on. `pdf_ocr` is `auto` by default: a PDF with little or no text is sent to Mistral when `MISTRAL_API_KEY` is set (`src/pdf-ocr.ts:187-206`). With `dry-run`, engram converts the PDFs that have text and sends none to Mistral. With `off`, it converts none (`src/pdf-preflight.ts:149-161`, `:193`). The assistant opens each PDF that was not converted. This block is not part of `profile_hash`.

Two optional blocks are left out of these files. `visual_encoding` gives a type its shape in the studio. It can be added at any time, because it is not part of `profile_hash`. `linking` is part of it. With this block on a type, `engram link` lists, without a model, every place where a document names an object of the list (`src/cli.ts:4658`). A tenant that wants these lists adds the block before the reindexing.

## 6. How the file becomes a profile later

The ontology file keeps its bytes. Files are added beside it:

| File | Content | Existing model |
|---|---|---|
| `standard.json` | Pin of the native profile, with its digest. For each ontology that the file points at, also its path, its pin (such as `bakery.data@1.0.0` and its `profile_hash`) and the list of reference types | `profiles/togaf/0.1.0/archimate.json`; `ref` and `digest` as in `src/profile-version-index.ts:3` |
| `manifest.json` | SHA-256 of each file | `profiles/togaf/0.1.0/manifest.json` |
| `README.md` | How to read and use the profile | `profiles/togaf/0.1.0/README.md` |

`profile_hash` does not change, so the extraction cache stays valid. This is why the pins sit in `standard.json`: if they were in the ontology file, each new version of `data` would force `applications` and every process to be extracted again.

Registration in the lineage registry is a separate, later step. It adds `lineage` and `composed_lineage_pins` at the root of the file. Types, relations and registries stay as written, but `profile_hash` changes and every document is extracted again (decision D6).

## 7. Smallest design for each gap

**Gap 1: `profiles/archimate-description/0.1.0/`.** The types and relations of the four transverse ontologies of §4 in one file, without the bakery's attributes and wording, in the v1 format, with `lineage: engram`, as `profiles/communication/0.1.0` does. A tenant copies into each of its ontologies the types that it describes, and adds its attributes. The existing version index can record where the copy comes from (`baseRef`, `src/profile-version-index.ts:4`). Nothing is inherited. Can wait: the technology, strategy and motivation layers. Adding a type later is a minor version.

**Gap 2: `profiles/bpmn-description/0.1.0/`.** The process file of §5, on the same model. It describes facts quoted from documents. It is not a BPMN model: it has no XML, no layout and no tree check. The non-goal of the native spec stands and `bpmn@2` is not touched. Can wait: pools, message flows, other events and gateways, and export to a BPMN model.

**Gap 3: shared lists now, checked pins later.** `extends` stays refused. Lot 4 checks each pin with the existing `verifyOntologyProfilePin` (`src/ontology-profile.ts:638`), which compares the id, the version and the digest with those of the local file. It needs no `lineage`, and nothing is registered. One rule replaces a search for cycles: a reference type pins an ontology that describes that type, never one that only points at it. Each check therefore goes one step. Two ontologies can pin each other, because `standard.json` is not part of `profile_hash`. `validateThirdPartyComposition` serves registered ontologies only: it reads the pins inside the ontology file, refuses a target without a valid `lineage`, and misses a file that pins itself when that file has no `lineage` (`src/lineage-registry/third-party/composition.ts:87-94`, `:113`, `:141`). Can wait: `alias:Type` in dataprep. It would change the loader, the prompt, the registry nodes and the validator, and the same application would carry two type names in the merged graph.

**Gap 4: the row of a list is the evidence of a link.** `inputs.links` names the file, the relation, and for each end the registry and the column that holds the record id. Dataprep turns each row whose `from` record belongs to this ontology into one link between two listed nodes, without a model. Ownership comes from `described_by` matching `ontology.name` in `engram.yaml`, or from describing the `from` type when its list has no `described_by` column. Under D1 = C, several process folders share `processes.csv` and `process-objects.csv`; each folder emits only the links of its own processes, the ontology of the local `shop` process owns its cross-catalogue `corresponds-to` links, and no edge ever has two foreign ends. The link cites the file and the row, and `derivation_method: registry` tells it from a passage. It therefore passes `validate-extraction`, which asks every link for a source (`src/profile-validate.ts:109-118`). When one record has several links, they go in a link table, which creates no node because no registry names it. A tree stays in `hierarchies`, which the studio shows as a tree (`src/scene-hierarchies-emitter.ts:131`), and lot 1 also writes its links in the graph. This applies decision D8 to a link that has a row instead of a passage. Can wait: the tables, because a new one gives a new version of the graph and reads no document. Columns for the `reality` and the `period` of a link can wait too. Cannot wait: the relations and `hierarchies`, because they are part of `profile_hash`.

**Gap 5: page images.** `full_page_screenshot_vision` will do what its name says: dataprep makes an image of each page that holds a picture or a drawing, beside the text, and of every page of a PDF that was not converted—such as a scanned PDF when OCR did not run, because a PDF without extracted text has nothing else to read (decision D12, §11)—with `pdftoppm`. This program comes with `pdftotext` and `pdfinfo`, which engram already calls (`src/pdf-preflight.ts:87`, `:100`). It is in lot 1 because `SequenceFlow` and the `calledElement` of D7 need it: the order of the steps, or the call to another process, may be drawn and never written. Turning it on later reads the images and no document again, but until then the graph lacks those links. Can wait: the drawings of a Word document. A PDF copy of the document gives them.

**Catalogue status.** Both generic profiles enter as drafts, like TOGAF in `registry/entries.v1.json`. An ontology without a corpus is not admitted (`spec/SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md:209`), so the example of lot 0 becomes their corpus. Draft status does not block a tenant, because dataprep loads a file by its path and does not read the catalogue.

## 8. Links across repositories and ontologies

Below, an object is a node of the graph and a link is an edge. What the code does today:

| Fact | Where |
|---|---|
| A link with a missing end is refused, unless that end is a commit or a branch. The build and the loader drop it without a message. | `src/validate.ts:25-28`, `:127-132`, `src/relation-replay.ts:42`, `src/graph.ts:337` |
| Each graph holds an object for every record of its lists. Nothing says that another ontology describes it. | `src/profile-registry.ts:147-169` |
| `merge-graphs` unites two objects with the same id: the attributes and the passages of the last graph replace the others. When headers differ, it keeps the value of the first graph. `engram build` also unites two objects of one document that have the same name, whatever their types. | `src/merge-graphs.ts:97-104`, `src/build.ts:303-349`, `:547` |
| A graph has no version. `built_from_commit` is the commit when the file is written, not when the documents are read. The digests of the profile and of the extraction are in another file. | `src/export.ts:244-251`, `src/ontology-output.ts:495-496` |
| No export knows an audience. The rule exists only for entries of the profile catalogue. | `src/retrieval/linked/closure.ts:55` |

**A far end is a listed record.** The graph that holds the link already has an object for each record of a shared list. Both ends of the link are therefore in the file, and no program that reads graphs has to change. This object gets a far-end record: repository, id, name, types and state. The repository is the same for every far end of one ontology, so it is written once, in the header. An object that is on no list gets a row first.

Each shared list gets a column `described_by`: the short name of the ontology that describes the record (`ontology.name` in `engram.yaml`). Several ontologies may describe the same type, while each record is described by one ontology only through `described_by`. When only one ontology describes the type and the list has no such column, that ontology owns every row. An empty cell in a shared list means that no ontology describes the record, as for an external catalogue (`trade` below), so its state stays `unknown`. The tenant chooses each ontology name once and never changes it. The repository cannot serve as the name, because several ontologies can share one (§5). `engram.yaml` also gives the path of the other graphs.

The link step has two parts. The first writes the header of a graph, just after its ontology output. The second runs once every graph has its header: it opens each of the other graphs once, then writes the far ends and `linked`. The five ontologies of §5 can take it in any order, in one pass, because a far end changes no version. The step uses no model, changes no other file than `graph.json` and can run again at any time. Neither the column nor `engram.yaml` is part of `profile_hash`. The column is part of `graph_hash`, because the graph keeps each row of a list whole (`src/profile-registry.ts:166`). Filling it gives one new version, without a new extraction.

```yaml
# ordering/engram.yaml: ontology is already in §5; the tenant adds linked_graphs for the link step
ontology: {name: ordering, label: Ordering}
linked_graphs: [../applications/.engram/graph.json, ../data/.engram/graph.json, ../../bakery-delivery/delivery/.engram/graph.json]
--- # ordering graph, object registry_processes_P_02: written by engram
far_end: {ontology: delivery, id: registry_processes_P_02, name: Delivery round, types: [Process], state: written}   # state: one of the five states of the studio contract
--- # ordering graph, header: written by engram
ontology: {name: ordering, label: Ordering, repository: "repo:github.com/example/bakery-shop", version: p1-7c…, made: 2027-01-12, commit: 4e1…, profile_hash: …, graph_hash: …}
linked:
  delivery: {label: Delivery, repository: "repo:github.com/example/bakery-delivery", version: p1-b0…, made: 2027-01-08}
```

**The state of a far end** is one of the five states that the studio contract gives to any object (section 5 of a draft kept outside this repository): `written`, `deduced`, `unknown`, `contested` or `replaced`. The link step works it out from the other graph, by the rules of that contract. It never copies the engram status: every listed record is `validated` automatically (`src/profile-registry.ts:162`), and the contract treats `validated` as a decision, not as a state. A record that no passage of the other graph mentions is `unknown`.

**The pair of versions that proves a link** is `ontology.version` and the `version` in `linked`, written by the same run. It is never the two latest versions. One version of ordering can be paired with several versions of delivery, one after the other, so both halves are needed. One run reads one version of each other ontology. When the other graph no longer has the record, the link is marked out of date. When the other graph cannot be opened, there is no version. The link then stays in the graph, marked as not checked, and the studio copy leaves it out.

A version is opaque: two versions are equal or different, and nobody reads anything else in them. The data port contract already defines such a string, `pin_token` (`spec/SPEC_ONTOLOGY_STUDIO_DATA_PORT_CONTRACT.md`, §5.3, not built). It covers the name of the model (`model_id`, here the name of the ontology) and the digests of the profile, of its presentation, of the extraction (`graph_hash`) and of the decision log. The profile digest and the indexed commit are not enough alone, because a model that reads one commit twice can give two different graphs. The commit is stored beside the version, to find the documents again.

The version covers neither the far ends nor the versions in `linked`, and `graph_hash` stays the digest of this ontology's own extraction. Otherwise each new version of delivery would give ordering a new version too, and the corrections in progress on ordering would be refused (`src/ontology-patch.ts:531`). Two ontologies that point at each other would never settle.

**Two descriptions are never merged.** The ordering graph only points at `Order Desk`, and the applications ontology describes it. That is one description, so `merge-graphs` may unite the two nodes, keeping the owning description whatever the order of the folders from lot 1 on (§4) and keeping the passages of both from lot 5 on. The merged graph has neither `ontology` nor `linked`, because it is not the graph of one ontology. When two graphs each describe an object, the two objects stay apart, even with the same name. A link `same-as` joins them, with its passage and its state, like any other link. If A is the same as B, and B the same as C, nothing is deduced about A and C. If two graphs describe one id, `merge-graphs` stops and names both.

**When a far end is hidden from an audience.** Each ontology first lists its own objects that the audience may see. Engram has no rule for this choice today. The list does not depend on links, so two ontologies can point at each other. To write the studio copy of ordering, engram reads the list of delivery for the version named in `linked`. A far end that is not on it is removed with its name and its links, and the counts go down. Without that list, every link to delivery is removed. A listed record that no link reaches is left out, and an ontology that no link reaches is not named. The copy says nothing about what was removed. The person who publishes gets the number. Two limits remain. A passage kept for another fact can still name the hidden object, so the publication lists those passages. An object hidden later stays in the copies already given.

**What the studio receives.** Section 17 of the studio contract has optional fields `ontology` and `linked`. Engram can fill them. A far end is not counted among the objects of the copy.

| Studio field | Written from |
|---|---|
| `ontology` of the answer that opens the studio | `ontology.name` |
| `linked`: label, version and date of each other ontology, with the objects that links reach there | `linked` and `far_end`, after the audience cut |
| `ontology` on an object or on a group of links | `far_end.ontology`. Absent when this graph describes the object. Links of one kind that end in two ontologies make two groups |
| `state` on an object at the other end of a link | `far_end.state` |

**Two repositories of processes** use the same mechanism. In BPMN, a step that runs another process is a call activity, and `calledElement` names that process (`src/bpmn-profile/tables/slot-carriers.json:1288`). Both repositories load the same `processes.csv`, with the columns `id,name,alias,described_by,catalogue,trade_id`. A row such as `P-02,Delivery round,delivery,delivery,shop,` says that the delivery ontology describes the process. One repository owns the list and the other keeps a copy. Links can go both ways.

**Two catalogues of processes stay one type and one list.** Suppose that the bakery has its own catalogue, `shop`, and also follows the catalogue of its trade association, `trade`. A second type for the same notion would break rule 1. A second list for the same type would load, but a type names one list only (`src/ontology-profile.ts:405-415`), and the search for duplicates knows no other. So `processes.csv` holds both catalogues, and its column `catalogue` tells them apart, in rows such as `P-01,Ordering,,ordering,shop,T-07` and `T-07,Sale on order,,,trade,`. It is declared as `partition_column` from the start, because this declaration is part of `profile_hash`. Every row then needs a value, every node carries it (`src/profile-registry.ts:78-83`, `:160`), and two processes of two catalogues are never proposed as duplicates (`src/ontology-reconciliation.ts:487-501`). An id is used once in the whole list (`src/profile-registry.ts:115-121`). A name that both catalogues use is ambiguous, so lot 1 leaves the extracted process apart unless it carries a record id.

**`corresponds-to` is not `same-as`.** `corresponds-to` says that the list matches a process of one catalogue with a process of the other, here `P-01` with `T-07`. It is loaded from the list, without a passage, and owned by the ontology that describes the local `shop` process (`ordering` for `P-01`, `delivery` for `P-02`), whether `trade_id` sits on `processes.csv` or in a link table. It does not say that they are one process: nothing is merged, and nothing is deduced from two such links in a row. `same-as` says that two descriptions are about one object. It needs a passage, and no list creates it.

**What can wait.** Everything in this section except what §5 holds because it changes `profile_hash` (decision D7): the list of processes with its column `catalogue`, `CallActivity`, `calledElement`, `same-as` and `corresponds-to`. No other part needs a new extraction, and rows can be added to a list at any time. Later: an object that is on no list, links seen from the side that does not hold them, and questions that cross two ontologies.

## 9. Truth, versions and scenarios

The truth is the facts quoted from the documents, plus the decisions that people made about them. Each run makes the facts again, so decisions, kept versions and scenarios live in files beside the graph.

| Need | What the format allows today | What is missing |
|---|---|---|
| Version of a fact | A period, `t` and `t_end`, on an object or a link (`src/temporal-interval.ts:24`), read by the time slice (`src/graph-time-slice.ts:174`). The status `superseded`, and the correction `supersede_entity` that replaces one object by another (`src/ontology-patch.ts:22`) | The prompt does not ask for the period |
| Validated fact | The status `validated`, set by the correction `set_status` with an author, a date and a reason (`src/ontology-patch.ts:18`, `:35-37`) | A listed record is `validated` because it is on the list (`src/profile-registry.ts:162`), not because someone checked it |
| Hypothetical fact | `INFERRED`, `candidate` and `assertion_basis` mark what the extraction guessed (`src/types.ts:14`, `:113`, `:521`) | A hypothesis made on purpose (point 6) |
| Contested fact | With the block of rule 12, each value is kept with its passage and its period (`src/annotation-authority/collection.ts:13`). `engram annotation-authority` shows the values and records the choice of a person (`src/annotation-authority/commands.ts:87`, `:97`) | Without the block, one of two values is lost without a message (§3). A step or a lane is not covered, because its id comes from its document |
| Scenario kept apart from the truth | Nothing | Point 4 |

**1. Keep several versions and read an old one.**
- *Exists:* a store holds one state, and a push replaces it (`src/cli.ts:3493`, `src/storage/sqlite.ts:800-803`). A graph that cost model calls gets a dated local copy, one per day, without the ontology output (`src/export.ts:41-49`, `:97-100`). Git keeps what the tenant commits.
- *Minimum:* one folder for each kept version, outside `.engram/`. It holds the graph, the extraction, the ontology output, `annotation-claims.json` and the `annotation-authority` journal (`annotation-authority.jsonl`, `src/annotation-authority/journal.ts:13`) of rule 12, the decision log and a manifest with the version, the versions in `linked`, the commit, the date and the digest of each file. The existing commands read an old version by its path.
- *Can wait:* the command, yes. The content, no. A model does not read the same documents twice in the same way, so the merged extraction, `annotation-claims.json`, `annotation-authority.jsonl` when choices exist, and the outputs of the first reindexing must be kept the day they are made, with their commit. The skill deletes the merged extraction in its last step (`src/skills/skill.md:829`), so copy it before that. The version can be computed from these files later.

**2. Compare two versions.**
- *Exists:* `graphDiff` lists the objects and links added and removed (`src/analyze.ts:466`), and an update runs it (`src/skill-runtime.ts:1423`). `discovery-diff` compares proposed types, not graphs (`src/cli.ts:3038`).
- *Minimum:* the same function also lists what changed on an object or a link: name, type, status, attributes, passages. It ignores the layout. A command takes two kept versions. An object with a new id is shown as moved, by the rule of `spec/SPEC_ID_DIFF_REPUBLISH_GUARD.md` (same name, same source file) with one more condition, the same type.
- *Can wait:* yes, once both versions are kept.

**3. Mark a version as the reference.**
- *Exists:* nothing for a version. An object can have the status `reference` (`src/types.ts:523`), without an author, but the files of §5 do not accept it (`src/ontology-profile.ts:44`).
- *Minimum:* a file with one line for each act: version, marked or withdrawn, who, when and why. The reference in force is the last mark that was not withdrawn. The mark stays out of the graph, because it would change the version. Only a kept version can be marked. The right to mark is the right to commit in the tenant's repository.
- *Can wait:* yes.

**4. Build a scenario.**
- *Exists:* a correction (`OntologyPatch`, `src/ontology-patch.ts:26-39`) names the profile and the extraction it was written for, and is refused on any other (`:530-531`). It is checked alone against the graph, it must cite a known source (`:364-373`), and applying it writes to the decision log. None of the nine verbs changes the value of an attribute (`:13-22`).
- *Minimum:* one file for each scenario: name, author, date and base version, then the ordered changes, each with a reason. A source is not required. The function of point 5 applies the changes to the base in order, so a step can use what an earlier step created. The base is not copied. The result is a separate output where each changed object names the scenario. No build reads a scenario. A change becomes true only when a person writes it as a correction.
- *Can wait:* yes, if the base version is kept.

**5. Keep a human correction when reindexing.**
- *Exists:* only for a shared list, which each run reads again (`src/configured-dataprep.ts:358`), and for the choice between contested values, which has its own journal (`src/annotation-authority/journal.ts:13`). Any other correction goes to the decision log (`src/ontology-patch.ts:666`), which is read only to be displayed (`src/ontology-reconciliation-api.ts:104`). No build applies it. Writing to that log is refused until `engram.yaml` sets `decisions_path` (`src/ontology-patch.ts:640`). The ontology output drops the attributes, and it drops the record id when the list has no `partition_column` (`src/ontology-output.ts:224-238`, `:401-409`). The code that reads this output to check a correction has no field for attributes either (`src/ontology-patch-context.ts:111-134`).
- *Minimum:* build the function that `spec/SPEC_ONTOLOGY_LIFECYCLE_PATCH_AMENDMENT.md` specifies (rules PRJ-1 to PRJ-7 and RBS-1 to RBS-6). At each run it applies the log to the new graph and writes the result apart. A correction whose object changed or disappeared is reported, never applied in silence. Add a verb that changes the value of an attribute. Keep the attributes and the record ids in the ontology output and in the code that reads it. Without them, no attribute can be corrected, and the corrections of an application stop applying when its name changes in the list.
- *Can wait:* yes, with the `outputs` block of §5 in place and the extraction kept. The output is made again from that extraction, without a model. Set `decisions_path` before the first correction.

**6. State a hypothesis on purpose.**
- *Exists:* only in the communication profile, with the attribute `epistemicStatus` and its value `hypothesis` (`profiles/communication/0.1.0/profile.yaml:40`). Engram also has a vocabulary for what is existing, planned or proposed (`src/status-confidence/vocabulary.ts:19`), which dataprep does not use.
- *Minimum:* what a person supposes is a step of a scenario, never a fact. What a document plans or proposes is a fact quoted from that document. The attribute `reality` of its type or relation is set only when the passage says it. The attribute `period` keeps the dates as the passage gives them, and code can turn them into `t` and `t_end` later. The reference types do not have them, because the ontology that describes the object states its reality.
- *Can wait:* the first case, yes. The two attributes, no: they change `profile_hash`, so §5 already holds them (decision D7).

## 10. Lots

**Paths are for a local run only.** Engram opens the files named in `engram.yaml` only when it runs on the machine that holds them. A remote caller never supplies a file path.

Lots 0 and 1 are already built on branch `feat/description-profiles-lot1`, including the 1a and 1d tests for every wrong configuration that 0.38.0 accepted (missing list, wrong `partition_column`, wrong `hierarchies` column, wrong `inputs.links`, wrong `dataprep` key) and for links emitted from `inputs.links` and `hierarchies`.

**Lot 0. The example, with no change in `src/`.** `tests/fixtures/description-demo/` holds the five folders and the lists of §5, one short document and one hand-written extraction per folder. Tests:
- The five files load, and a copy with `lineage: engram` passes the metamodel gate.
- The five dataprep runs give the same node ids for the shared lists, whatever the order of the folders.
- The extractions validate, although the documents are in Markdown and have no pages. Without the `citation_policy` block, they are refused. An edge `uses-application` from a task to a data object is refused.
- After the merge of the five graphs, `Order Desk` is one node and the path from the task to the role exists.
- The ontology output of each folder holds every object and every link of its extraction.

**Lot 1. Extraction that keeps links, attributes and pages, and refuses a wrong file.** Required before the full reindexing. It has five parts, which can be merged one by one:
- **1a. Checks before the run.** `engram profile validate` and dataprep open every list, table and folder that `engram.yaml` names before any PDF is converted. They stop on a missing file, on a missing column and on two record ids that give one node id. Today a wrong name in `alias_columns` or `parent_column` gives no alias and no tree, without a message (`src/profile-registry.ts:88-90`, `src/ontology-hierarchies.ts:52-58`). They also refuse a key that engram does not know, in both files (`inputs.links` and `ontology` are already allowed in `engram.yaml`, and lot 5 adds `linked_graphs`), and name its path, as engram already does for one key that it stopped reading (`src/project-config.ts:298`). A known key without effect, such as `dataprep.citation_minimum`, gives a warning. Most lists of known keys exist in the version check of the metamodel gate (`src/metamodel/semver-gate.ts:82-95`, `:128-132`, `:524-543`), completed with `data_model` and `annotation_authority`. When the ontology file has no `metamodel_version`, an unknown key in either file gives a warning only, so that existing files still load. Tests: both commands stop, and no PDF is converted, on a deleted list, a deleted `documents` folder, a wrong alias column, a wrong `partition_column` or `hierarchies` column, a broken `inputs.links` entry, `APP-01` beside `APP.01`, a key `atributes` on a type, a key `corpora` under `inputs` and an unknown `dataprep` key. `dataprep.citation_minimum` gives a warning. The files of §5 and those of `profiles/` pass.
- **1b. Relations, prompt and validation.** The loader keeps the attributes and the description of a relation. The prompt gives definitions, aliases, the attributes of types and relations with their allowed values, and for each registry record its node id and its catalogue. It lists all records up to a limit, then only those whose name or alias occurs in the text being read. The answer format gets a field `attributes` on nodes and links, which it lacks today (`src/profile-prompts.ts:146-156`). Both `validate-extraction` commands receive the registry records, accept their node ids as link ends even when a chunk does not repeat the node (`src/validate.ts:127-132`), and check `attributes` with the existing `checkAttributes` (`src/communication/attributes.ts:34`). That function gains the kind `timestamp`: it refuses every value of this kind today, although the metamodel allows it (`src/metamodel/validate-attributes.ts:18`). As the third step of Step B3 and `mergeSemanticArtifacts` (after rule-12 capture in 1d), when two results give the same node or link, the merge keeps the registry label and status when the node is on a list, unites the citations, and keeps the attributes of both; if one attribute has two values, it keeps the first on the merged item and reports the other. A file without `metamodel_version` whose relations already have attributes gets a new `profile_hash` once. Tests: `reality` on a relation reaches the normalised profile, the prompt and the graph. Adding an attribute to a relation changes `profile_hash`, with and without `metamodel_version`. An unknown record id, an enum value outside the list and an undeclared attribute are refused. Two chunks that each give one attribute of `Order Desk` make one node with both.
- **1c. Pages and drawings.** The text of a converted PDF gets a mark at the start of each page, with each of the three converters (`src/pdf-preflight.ts:74`, `:86-114`, `src/pdf-ocr.ts:203-240`). A text converted by an earlier release is used again without marks (`src/pdf-ocr.ts:140`), so dataprep names it in a warning. The prompt asks for the page of a passage when the text shows it, and for the section otherwise. A fact from a PDF without a page gives a warning. The check first finds the PDF behind the converted text (`src/converted-provenance.ts:228`), then applies the rule that says which formats have pages (`src/cited-source-refs.ts:128`). Under decision D12 (option A), dataprep builds an image of each page that holds a picture or a vector drawing (checking vector drawing operators as well as embedded raster images, `src/pdf-preflight.ts:40`), outside the cached-text early return (`src/pdf-ocr.ts:140`), and of every page of an unconverted PDF (`:296-309`), which the assistant no longer opens. Nodes read from converted text and from page images both take their ids from the name of the original PDF (`src/pdf-preflight.ts:197`, `src/converted-provenance.ts:228`), and each image carries its PDF and its page. Dataprep stops when `pdftoppm` is missing, and its report lists the pages left without an image. Which model reads the page images is a routing choice to evaluate: Muse Ember 1.1 first (allowed by the owner for this tenant on 2026-12-30, by subscription seat only, no API key), compared with Gemini by the tenant, and provisional until the owner checks some disagreements. Tests: a fact of page 2 cites page 2 with each converter. A text converted earlier gives the warning. A PDF whose page 2 is a flowchart gives one image, for page 2. A step found in the text and in the drawing is one node with two citations. Turning the option on after a first run adds the images and reads no document again.
- **1d. Lists.** Step B3 (`src/skills/skill.md:316`, `:359-376`) and `mergeSemanticArtifacts` (`src/skill-runtime.ts:554-580`, `:1212-1225`, `:1306-1322`, `:1401-1409`) run three steps in order, so that no contested value is lost before rule 12: (1) on the un-collapsed per-source node list, a pure function rewrites only the id of an extracted node and its link ends onto `registry_<registry>_<id>` when it carries that record id, or when its name equals the label or an alias of one record of the list bound to its type (`normalizeForMatch`, `src/source-grounding.ts:35`), without merging nodes or dropping attributes; (2) rule-12 value capture runs per source on those remapped lists (`captureAnnotationDocuments`, `src/skills/skill.md:361`, `src/annotation-authority/collection.ts:154`); (3) the merge of 1b collapses same-id nodes and links, keeping the registry label and status. When a shared list has `described_by` and `engram.yaml` names `ontology.name`, dataprep marks each listed node with `registry_owned`, and `merge-graphs` replays unowned references before the owning description so the merged graph does not depend on folder order (§4). Dataprep also writes one link for each row of a table named in `inputs.links` whose `from` record belongs to this ontology (`described_by` matching `ontology.name` in `engram.yaml`, required when `described_by` is present, or describing the `from` type when its list has no `described_by` column; the ontology of the local `shop` process owns cross-catalogue `corresponds-to` links, and no edge has two foreign ends), and one from parent to child for each parent in `hierarchies` (§7, gap 4). Those graph links carry `confidence: "EXTRACTED"` and omit the `"reference"` status of `hierarchies.json` (`src/ontology-hierarchies.ts:78`), so `validate-extraction` accepts them (`src/profile-validate.ts:548`). An empty cell gives no link. An unknown record id, or a type that the relation does not allow, stops the run and names the row. When a passage states the same link, the build already keeps both sources on one link (`src/graph.ts:176-234`). Tests: an extracted "order screen" ends on `registry_applications_APP_01` with its edges, citations and attributes. Two documents that give conflicting `hosting` values—one by name, one as "order screen"—both reach `annotation-claims.json` under `registry_applications_APP_01`. Two records never merge. An ambiguous name stays apart, also across two catalogues. `P-01` corresponds to `T-07` without any document, and the link cites `processes.csv`. When `ordering` and `delivery` share `processes.csv` and `process-objects.csv`, each folder emits only the `access` and `corresponds-to` links of its own processes, and neither emits an edge with two foreign ends. Cyclic references between `applications`, `data` and `ordering` give the same merged graph in every folder order (`merges cyclic references independently of folder order`, `tests/description-demo.test.ts`). A link table creates no node. A row of `business-objects.csv` with a parent gives one `composition` link, from the parent. A new row changes `graph_hash` but not `profile_hash`.
- **1e. Digest.** The ontology output first makes every path relative to the folder of `engram.yaml`, those of the links and of the citations included, with the function that the build uses (`src/portable-artifacts.ts:94`). `graph_hash` then leaves out the token counts and does not depend on the order of the nodes and links. The digest of the first reindexing is therefore final. For existing users it changes once, and their corrections in progress have to be written again. The release note must say so. A list keeps the path `../references/applications.csv`, as in `graph.json` today. `portable-check` refuses such a path (`src/portable-artifacts.ts:248`) and will accept it when it stays inside the Git repository. Tests: the same extraction gives the same `graph_hash` in another folder and from the cache. `portable-check` accepts the folders of §5 and refuses a path that leaves the repository.

**Lot 2. ArchiMate description profile, draft.** Tests: the metamodel gate accepts it. Every type is in `ARCHIMATE_CATALOGUE`, and every source, relation and target it allows is in `expandArchimateTuples()`. That function gives only the standard relation keys (`src/ontology-guardian/diagram-profiles.ts:187`), so the test first removes `--<word>` from split keys such as `realization--data` and `composition--site`. The pin equals the one in `NATIVE_DIAGRAM_PROFILE_PINS` (`src/sheet-ontology/metamodel-pins.ts:71`). Manifest and packed files match, as in `tests/togaf/`.

**Lot 3. BPMN description profile, draft.** Tests: the same checks for the gate, the pin, the manifest and the packed files. Every type of its own is in the core tier (`src/bpmn-profile/tables/tiers.json`). Every relation is `SequenceFlow`, a slot of `slot-carriers.json` or a link that §4 or §8 defines. The links to ArchiMate types agree with the ArchiMate matrix when a task or a process is read as a `business-process`.

**Lot 4. Pins between ontologies.** `standard.json` for a tenant, checked by `engram profile validate` with `verifyOntologyProfilePin` (§7). For each reference type, the command also checks that the pinned file describes it and does not only point at it, and that both files bind it to a list with the same registry name and id column. Tests: the five files of §5 pass without `lineage`. Two ontologies that pin each other pass. A wrong digest, a missing type, a type that the pinned file only points at, a list bound to another id column and an ontology that pins itself are refused. Adding `standard.json` leaves `profile_hash` unchanged.

**Lot 5. Far ends and versions (§8).** Three parts: the link step, which fills `far_end`, `ontology` and `linked`; the function that gives the state of an object; and the merge rules. `toJson` writes a closed list of header fields (`src/export.ts:358-364`), so the new ones are added to it. The link step runs after the ontology output, because `ontology.version` needs `graph_hash`, and `graph_hash` does not cover what the step writes. The commit is read before the first document, with a mark when a document is not committed. `merge-graphs` applies its new rules only when every graph has an `ontology` header, and otherwise merges as today. `engram build` will unite two objects with the same name only when they have the same type, which it ignores today (`src/build.ts:303`). If the header of the unique-ids draft lands first, its repository, commit and profile digest are reused.
- Tests on links: a call activity of ordering reaches a process of the other repository, and the far end and the pair of versions survive a write and a reload. The five ontologies of §5 give the same far ends in any order. A record gone from the other graph is marked out of date. A graph that cannot be opened gives no version.
- Tests on versions: a second run without a change gives the same version, also in another folder. A new version of delivery changes the far ends and `linked` of ordering, but not its `graph_hash` or its version, and a correction in progress on ordering stays valid. Two ontologies that point at each other keep their versions, whichever is built first.
- Tests on merging: `merge-graphs` unites a reference with its description, gives the same result in every order of the files, and keeps the passages of all. It stops on two descriptions of one id. A lane and a process with the same name stay apart after `engram build`.

**Lot 6. Studio fields and audience cut (§8).** Tests: each group of links ends in one ontology, and a far end is not counted as an object. The state of an object, here or at the far end, comes from the function of lot 5 and is never `validated`. When a far end is hidden, the copy holds neither its id nor its name, and the count of links goes down. The one exception is a passage kept for another fact, which the publication lists. Without the list of delivery, no link to delivery is left. A link that was not checked is left out.

**Lot 7. Versions kept, compared and marked (§9, points 1 to 3).** Tests: an old version opens after a new run. A comparison lists an object added, removed, moved and changed, and ignores the layout. A lane that is gone and a new process with the same name are not one object moved. A mark on a version that is not kept is refused. A withdrawn mark stays in the file.

**Lot 8. Corrections applied at each run (§9, point 5).** Lots L1 to L8 of the lifecycle amendment, which still waits for the owner's acceptance, and the verb that changes the value of an attribute. The ontology output and the code that reads it also keep the attributes and, for every listed object, the ids of its list and record. This changes `nodes.json` for a list without a `partition_column`, which a test holds fixed today (`tests/ontology-output.test.ts:430`). Tests: those of the amendment. A corrected value survives a full reindexing. An application renamed in its list keeps its corrections. A correction whose object is gone is reported. The graph made from the documents holds no correction.

**Lot 9. Scenarios (§9, point 4).** Needs lots 7 and 8. Tests: a step uses an object created by an earlier step. The base, the decision log and the next build stay the same, byte for byte. A scenario on a version that is not kept is refused. Each changed object names the scenario.

**Order for a tenant:** finish the files, wait for lot 1, evaluate the reader for page images on one process (Muse Ember 1.1 first, by subscription seat only, no API key, compared with Gemini by the tenant; provisional until the owner checks some disagreements), reindex everything, keep the files named in §9 (point 1) and the extraction cache, then the studio. Before the reindexing, delete `cache/` and `converted/pdf/` in each `.engram/` that was used before lot 1. The cache knows the ontology file but not the prompt (§3), so old results would be used again, and so would texts without page marks. Lots 2 to 4 leave the ontology files unchanged and can land before or after the reindexing. Lots 5 and 6 come before a studio that shows several ontologies. Lots 7 to 9 follow. None of the lots 5 to 9 needs a new extraction. Later: `alias:Type` in dataprep, registration of tenant ontologies, local subtypes, several profiles in one run, export to a BPMN model.

## 11. Owner decisions

The owner took D1 to D12 on 2026-12-30. The options that were not chosen are in this file at commits `29c6bbc95` (D1 to D10) and `6a7c0002e` (D11 and D12).

| | Question | Decision | What it means |
|---|---|---|---|
| D1 | How many process ontologies at the start? | C. One file for all processes, one folder per process. A process gets its own file when it needs a type or an attribute that the others do not have | The keys stay standard, so a process that leaves the shared file still joins the others |
| D2 | Which documents feed the transverse ontologies? | A. The lists, and the documents about organisation, applications and data | Each process document is read once, by the process ontology. With four transverse ontologies, each other document goes to the folder of its main subject |
| D3 | What if a task names an application that is not on the list? | A. It stays a separate node, reported as missing (`src/profile-validate.ts:511`) | Once someone adds it to the list, the next build joins it without a new extraction (lot 1) |
| D4 | What does the process ontology deliver first? | A. Facts quoted from the documents | They can be searched and linked at once, but not drawn as BPMN |
| D5 | Where do the two generic profiles live? | A. Two drafts in `profiles/` | Each has its own version and tests |
| D6 | Is a tenant's private ontology registered? | A. No. It stays in the tenant's repository, pinned by version and digest | Registering it later costs one full extraction |
| D7 | What do the ontology files hold before the first reindexing? | B. The list of processes, `CallActivity`, `calledElement`, `same-as`, `reality` and `period`. Also the block of PR #1103 if it was merged in time, which is the case | §5 holds all of it. It also holds what the tenant asked for in round 4: the column `catalogue`, `corresponds-to`, `access` from a process, and the trees. An entry added later makes the next run extract every document again |
| D8 | Which side holds a link between two ontologies? | A. The side that has the passage | The other side does not show it in the first version. A link stated by a table is held by the ontology that owns its `from` record (§7, gap 4) |
| D9 | Where are the kept versions stored? | A. In the tenant's repository | It grows with each version. An object store remains possible if the files become too large for Git |
| D10 | How precise must the source of each fact be? | A. The document | Every format is accepted. A PDF fact without a page is kept with a warning (lot 1) |
| D11 | Where is a link declared when a list states it? | B. Trees in `hierarchies` (`src/scene-hierarchies.ts:16-19`), the other links in `inputs.links` of `engram.yaml` | An object can have several links, and a new table extracts nothing again. The relation stays in the ontology file from the start |
| D12 | How are the drawings in the PDFs read at the first reindexing? | A. An image of each page that holds a picture or a drawing, beside the text; every page for an unconverted PDF | Each image is one more model call (`src/skills/skill.md:245`), and dataprep lists the pages left without an image. Note for the owner: the scanned-PDF (unconverted-PDF) case was not in the question shown to the owner; it was in option A of the spec because a PDF without extracted text has nothing else to read, and is kept unless the owner excludes it. Which model reads the page images is a routing choice to evaluate: Muse Ember 1.1 first (allowed by the owner for this tenant on 2026-12-30, by subscription seat only, no API key), compared with Gemini by the tenant, and provisional until the owner checks some disagreements |
