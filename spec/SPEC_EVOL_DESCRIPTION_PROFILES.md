# SPEC_EVOL_DESCRIPTION_PROFILES: describing an organisation and its processes on ArchiMate and BPMN

| | |
|---|---|
| Status | Draft for owner review. Nothing is built. |
| Date | 2026-12-30 |
| Base | `@sentropic/engram` 0.38.0, commit `415aa191c`. The code was read, not run. Lot 0 is the first time engram loads the examples of §5. |
| Owner request, 30/12 | « d'abord les ontologies de description sur nos bases standard ArchiMate et BPMN (des transverses : organisation, applications, données ; et potentiellement une par processus majeur), puis réindexation complète, puis le studio » |
| Examples | Invented: a bakery and its ordering process. |

## 1. Answer

A tenant can describe its organisation, applications and data in one ontology and its processes in another, with files that dataprep already accepts. The two meet on shared lists. Both ontologies load the same list of applications and the same list of data objects, so an application has the same node id in both graphs. This needs no `extends`.

Extraction has three defects to fix before the full reindexing (lot 1):

- The prompt shows neither the definition of a type nor its own attributes.
- An application found in a document can become a second node beside the listed one. The two ontologies are then no longer linked.
- A record id that is absent from the list is accepted.

The generic ArchiMate and BPMN profiles (lots 2 and 3) and the version pin between two ontologies (lot 4) can come later. They do not change the tenant's files.

## 2. Terms

| Term | Meaning here |
|---|---|
| Native profile | `archimate@2` or `bpmn@2`: the vocabulary of a drawn diagram. Dataprep cannot load it. |
| Description profile | An ontology file (`node_types`, `relation_types`, `registries`) that `engram profile dataprep` loads to guide extraction from documents. |
| Registry | A list of known records (CSV, JSON or YAML) bound to one node type. Each record becomes a node with a fixed id, `registry_<registry>_<record id>` (`src/profile-registry.ts:160`). |
| Reference type | New term. A node type that a process ontology lists only to point at it. The transverse ontology owns its meaning and its attributes. |
| Metamodel gate | The check that a template passes before registration (`src/metamodel/validate.ts`). Dataprep does not run it. |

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
3. The usual build writes one `graph.json` per folder, and `engram merge-graphs ordering/.engram/graph.json transverse/.engram/graph.json` joins them. The transverse graph comes last because the last graph wins on a shared attribute.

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
```

```yaml
# ordering/ontology.yaml
metamodel_version: engram.metamodel/v1
id: bakery.ordering
version: "1.0.0"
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
```

```yaml
# engram.yaml, the same in both folders
version: 1
profile: {path: ontology.yaml}
inputs:
  corpus: [documents]
  registries: [../references/applications.csv, ../references/data-objects.csv]
```

`applications.csv` has the columns `id,name,alias` and rows such as `APP-01,Order Desk,order screen`. One column holds one alias. The files follow seven rules:

1. **A type key is the standard id.** `application-component` is the `archimate@2` id. `UserTask` stands for `bpmn:UserTask`, because a local key cannot contain `:` (`src/metamodel/validate-nodes.ts:402`).
2. **A relation key is the standard id**, such as `serving` or `SequenceFlow`, or the name of a BPMN slot: `flowElements` for `Process.flowElements`, `flowNodeRef` for `Lane.flowNodeRef`.
3. **A relation allows every source with every target it lists.** List only the pairs that the standard allows together. For another pair, add a key `<standard id>--<word>`, such as `realization--data`.
4. **Own attributes use the v1 form**: `kind`, `required`, `description`, `values`. A local variant (team, shop, supplier) is an enum attribute, not a new type.
5. **A reference type has a one-line definition and its registry, nothing else.**
6. **No `extends` and no `data_model` block.** The second excludes `metamodel_version` (`src/ontology-profile.ts:339`).
7. **The version has exactly three parts** and goes up at each change.

## 6. How the file becomes a profile later

The ontology file keeps its bytes. Files are added beside it:

| File | Content | Existing model |
|---|---|---|
| `standard.json` | Pin of the native profile, with its digest. For a process ontology, also the pin of the transverse ontology and the list of reference types | `profiles/togaf/0.1.0/archimate.json`; pin keys in `src/metamodel/validate-composition.ts:19` |
| `manifest.json` | SHA-256 of each file | `profiles/togaf/0.1.0/manifest.json` |
| `README.md` | How to read and use the profile | `profiles/togaf/0.1.0/README.md` |

`profile_hash` does not change, so the extraction cache stays valid. This is why the pin of the transverse ontology sits in `standard.json`: if it were in the ontology file, each new transverse version would force every process to be extracted again.

Registration in the lineage registry is a separate, later step. It adds `lineage` and `composed_lineage_pins` at the root of the file. Types, relations and registries stay as written, but `profile_hash` changes and every document is extracted again (decision D6).

## 7. Smallest design for each gap

**Gap 1: `profiles/archimate-description/0.1.0/`.** The transverse file of §5 without the bakery's attributes and wording, in the v1 format, with `lineage: engram`, as `profiles/communication/0.1.0` does. A tenant copies the file and adds its attributes. The existing version index can record where the copy comes from (`baseRef`, `src/profile-version-index.ts:4`). Nothing is inherited. Can wait: the technology, strategy and motivation layers. Adding a type later is a minor version.

**Gap 2: `profiles/bpmn-description/0.1.0/`.** The process file of §5, on the same model. It describes facts quoted from documents. It is not a BPMN model: it has no XML, no layout and no tree check. The non-goal of the native spec stands and `bpmn@2` is not touched. Can wait: pools, message flows, other events and gateways, and export to a BPMN model.

**Gap 3: shared lists now, a checked pin later.** `extends` stays refused. A process ontology points at the transverse one, never the reverse. Lot 4 checks the pin with `validateThirdPartyComposition`, which only needs the record of the target (`src/lineage-registry/third-party/composition.ts:73`). That record is computed from the local transverse file, so nothing is registered or stored. Can wait: `alias:Type` in dataprep. It would change the loader, the prompt, the registry nodes and the validator, and the same application would carry two type names in the merged graph.

**Catalogue status.** Both generic profiles enter as drafts, like TOGAF in `registry/entries.v1.json`. An ontology without a corpus is not admitted (`spec/SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md:209`), so the example of lot 0 becomes their corpus. Draft status does not block a tenant, because dataprep loads a file by its path and does not read the catalogue.

## 8. Lots

**Lot 0. The example, with no change in `src/`.** `tests/fixtures/description-demo/` holds the folders of §5, two short documents and one hand-written extraction per folder. Tests:
- Both files load, and a copy with `lineage: engram` passes the metamodel gate.
- Both dataprep runs give the same node ids for the shared lists.
- Both extractions validate. An edge `uses-application` from a task to a data object is refused.
- After the merge, `Order Desk` is one node and the path from the task to the role exists.

**Lot 1. Extraction that keeps links and attributes.** Required before the full reindexing.
- Prompt: definitions, aliases, attributes with their allowed values, and the node id of each registry record. It lists all records up to a limit, then only those whose name or alias occurs in the text being read.
- Join: before the build, a pure function moves an extracted node onto its registry node when it carries that record id, or when its name equals the label or an alias of exactly one record of the list bound to its type. Edges, citations and attributes follow. The registry keeps its label and status.
- Validation: both `validate-extraction` commands receive the registry records and check attribute values with the existing `checkAttributes` (`src/communication/attributes.ts:34`).
- Tests: an extracted "order screen" ends on `registry_applications_APP_01` with its edges, citations and attributes. Two records never merge. An ambiguous name stays apart. An unknown record id and an enum value outside the list are refused.

**Lot 2. ArchiMate description profile, draft.** Tests: the metamodel gate accepts it. Every type is in `ARCHIMATE_CATALOGUE`, and every source, relation and target it allows is in `expandArchimateTuples()`. The pin equals the one in `NATIVE_DIAGRAM_PROFILE_PINS` (`src/sheet-ontology/metamodel-pins.ts:71`). Manifest and packed files match, as in `tests/togaf/`.

**Lot 3. BPMN description profile, draft.** Tests: the same checks for the gate, the pin, the manifest and the packed files. Every type of its own is in the core tier (`src/bpmn-profile/tables/tiers.json`). Every relation is `SequenceFlow`, a slot of `slot-carriers.json` or one of the three links. The links agree with the ArchiMate matrix when a task is read as a `business-process`.

**Lot 4. Pin between two ontologies.** `standard.json` for a tenant, checked by `engram profile validate`. Tests: a wrong digest, a missing reference type, a list bound to another id column and a cycle are refused. Adding `standard.json` leaves `profile_hash` unchanged.

**Order for a tenant:** write the files, wait for lot 1, try one process, reindex everything, then the studio. Lots 2 to 4 leave the ontology files unchanged and can land before or after the reindexing. Later: `alias:Type` in dataprep, registration of tenant ontologies, local subtypes, several profiles in one run, export to a BPMN model.

## 9. Owner decisions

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
