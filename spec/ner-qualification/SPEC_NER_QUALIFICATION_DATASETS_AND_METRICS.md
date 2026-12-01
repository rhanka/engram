# Engram NER qualification datasets, metrics and acceptance thresholds

**v0.2 · 29 November 2026 · GPT-6.2 Astra (Codex), specification author · Draft for owner decision**

Engram qualifies an extraction by asking whether a reader can recover **who did what to whom, and where the source says it**. The unit of comparison is a cited occurrence or directed assertion in the caller’s ontology. Run the same originals through a selected `NerPortV2` engine and through engram’s independent extractor. A production claim names the ontology, engine or independent strategy, language, workflow, destination and measured limits. No blind score, production engine approval or external-data grant is evidenced by this specification.

## Changelog from v0.1.4

| Subject | v0.2 decision |
|---|---|
| Qualification target | Replace the label-list V1 request and span-only result with the r6b wire-major-2 contract. Qualify a pinned engine, a pre-dispatch routing policy and engram without NER as distinct runs. |
| Gold and scores | Preserve the original E/M/L mention, event-link and registry gold. Add versioned gold for ordered endpoints, predicate, assertion citations, typed attributes, event triggers and roles. Score declarations of partial coverage alongside quality on the whole request. |
| Caller inputs | Exercise JSON Schema, JSON-LD, YAML-LD and engram representations of the same BPMN and ArchiMate projections, with and without an extraction instruction. Bind format, meaning and instruction to the evidence. |
| Workloads | Retain code/docs, session annotation and registry linking. Add paired process, architecture, municipal and startup-office cases. Exercise engram’s scrap, profile and session paths with the NER binding disabled. |
| Release decision | Preserve independent family splits, sealed custody, strict one-to-one scoring, paired uncertainty, window controls and the direct-sweep deadline. Extend the pre-blind signed freeze to relation evidence, capability declarations, the route, the four representations and the independent comparator. |

The baseline is the v0.1.4 blob on engram `origin/main`, SHA-256 `1a8ca87794fb27f180200d9843c86fbf9fd6e72ae31d6993d11e09056c33bc93`. Engram source references below use commit `811a24a37ea9c1496087727cc8a68cc400189fba`. Read a repository citation offline with `git show 811a24a37ea9c1496087727cc8a68cc400189fba:<path>`. The binding design is Sentropic r6b, SHA-256 `bd60abb7f56494d22876144203220b96bfda35b25cde01d9aa853e1110c7e498`. Carbon’s **r6b re-review** returned SOLID, with all eleven earlier findings closed and two non-blocking presentation notes. The owner’s 29 November direction covers relations, caller ontologies, multiple engines and cited extraction through either path. [v0.1.4][base] · [r6b][r6] · [Carbon re-review][carbon] · [Owner direction][owner]

## 1. Qualification boundary

Engram owns the caller’s projection, corpus, gold, scorer, threshold freeze, citation persistence and graph promotion. The portable `@sentropic/llm-mesh/ner` leaf owns the shared contract and validator. The allowlisted multi-engine host belongs to `@sentropic/cluster-mesh/ner/host`. Engram’s CLI accepts a structural port. The Sentropic runner composes the selected host or remote client and injects it. The plain CLI invokes engram’s own extractor. The graph keeps its source and promotion rules on every route. [r6b §§1–2][r6]

| Surface under test | Required witness |
|---|---|
| Request | `NerPortV2.extract(request, {signal?})`, `sentropic.llm-mesh.ner/v2`. The closed request carries `schemaVersion: 2`, untouched `text`, `ontology`, optional `extractionPrompt`, language, `mode`, `coverageMode`, relative `budgetMs` and optional correlation ID. Supply exactly one of `routeProfileRef` and `descriptorRef` on the wire. The host derives `profileRef`. An explicit pin admits only that binding. |
| Selection and placement | Run the same validator in-process and through `POST /api/v1/llm-mesh/v2/ner/extract` and `POST /llm-mesh/v2/ner/extract`. Authenticated readiness exposes authorized `bindings[]` and route profiles. `If-Match` pins the strong `ETag` over generation, inventory and route policy. A stale snapshot gives 412 before reservation. Reject V1 registrations and payloads. |
| Success | `ok:true`, `kind:"extraction"` or qualification-only `"experimental-extraction"`, both `entities[]` and `relations[]` (possibly empty), coverage and the authoritative durable receipt. Result-local IDs resolve to typed occurrences. The experimental arm may carry a bounded trace. |
| Failure | Errors omit both arrays. A known admitted terminal error carries the serving receipt. Pre-admission refusal, proven non-delivery and uncertain delivery use `receipt:null` with `refused-pre-admission`, `not-sent` or `unknown` as applicable. Terminal write failure gives `RECEIPT_UNAVAILABLE` and uncertain liability. Withhold facts until there is authoritative evidence. |
| External execution | A delegated registration binds the operator, management repository, trust domain, full base URL, inventory/policy, generation and deployment. Check scoped authority at the caller and a separate provider grant at the host. One admitted executor, at most one model attempt and one mesh hop. Verify the actual serving receipt even on a neutral route. H2a advertises selected engram methods from registry metadata and invokes the engram handler under session authority. Discovery sends zero source text. |

A scorecard records the requested selector, actual descriptor, served engine/revision or independent strategy, binding/host class, route and inventory digests, adapter and alignment revisions, semantic ontology digest, representation and mapping pins, prompt, language, workflow, medium and disclosure class. Record `mode` (`standard` or `deterministic`) independently of qualification/production execution profile. Keep unsigned measurements experimental. Decision `choice` remains outside extraction. [r6b §§1–3, 5][r6]

### Candidate matrix

These are capabilities to test in the dated r6b inventory. Every enabled engine is judged by the same scorer. A model card can justify a synthetic experiment. Serving identity, rights and per-ontology measured evidence govern a production declaration. [r6b §3][r6]

| Candidate or route | What to ask of it | Evidence required for the cell |
|---|---|---|
| Knowledgator GLiNER X Small INT8, local ONNX | Label-driven entity spans, including a possible concept or trigger mention. Test partial responses on rich requests. | Original word-grid to character projection on FR/EN, repeated spans and seams. Predicates, role edges, rich attributes and free instructions are outside this span adapter. FP32 is a separately pinned control. |
| Dilys GLiNER X Base INT8 | Separate local entity-span comparator. | Separate bundle, rights, CPU recipe and FR/EN scores. A trigger word alone supplies no event frame. |
| Fastino GLiNER 2.5 Multi | Separate entity and relation-capable API modes. Exercise typed head/tail pairs, supported attributes and the documented joint decoder only in its own binding. | Verify offset units, argument identity, domain/range and **assertion evidence**. Endpoint quotes alone cannot ground a predicate. Qualify instruction support and FR separately. Hosted trials require a synthetic grant. |
| Structured-output LLM through llm-mesh | Candidate for caller-defined concepts, directed edges, event arguments, attributes and instructions in one attempt. | Closed schema compilation, exact quote and context alignment, abstention cascade, provider/model/template pins and actual usage. Score each language and host. |
| GLiREL large v0 | Predicate classification over supplied mentions. | An oracle-endpoint research cell measures the classifier. A predicted-mention pipeline requires separate admission and end-to-end evidence. The checkpoint has non-commercial terms. |
| NuExtract 1.5 | FR/EN template-based fields and records. | Test whether directed argument identity survives the template and exact alignment. Treat instructions and edge coverage as unverified until witnessed. |
| GoLLIE-7B | Guideline-driven entities, relations, triggers and arguments. | Inert schema/guidelines, grounded generated quotes, EN measurement and independent FR evidence. |
| mREBEL-large | FR/EN triples in a learned predicate inventory. | Freeze the overlap mapping, find both occurrences and cite the assertion. Unmapped caller predicates, free instructions and frames stay uncovered. Research use is subject to terms. |
| Engram with NER disabled | Profile extraction, scrap or session strategy, with the ordinary authorized text client or a deterministic reader where available. | An engram extraction receipt and persisted citations. Measure the actual parser/model, destination, cost and time, with zero NER loads and calls. See §6. |

Pin the comparison schedule per ontology. Run each authorized pinned engine on the common inputs, then measure the intended neutral route on the same task distribution. A policy ranks eligible descriptors **before** inference, preferring full coverage, then its pinned order for allowed subsets. Report the policy’s complete population and its served-engine breakdown. A comparison of different routed populations cannot establish which engine extracts better on the same documents.

## 2. Caller ontologies and input fixtures

The caller supplies `ontology.{format,dialectVersion,document}`, with bounded inline `mapping` and local `resources` when needed. A JSON document is an object. A YAML document travels as a string in the UTF-8 JSON request envelope. Normalize entities, events, directed predicates, endpoint type sets, cardinalities, self-link policy, roles, attributes/keys, datatypes, multiplicities and requiredness. A caller-declared lossless mapping preserves grouping for n-ary events. Record the source representation digest, resource and mapping digests, normalizer version and the digest of the canonical semantic inventory. Freeze ordering of unordered sets and preserve meaningful list order. Source pointers and private vocabularies stay in caller custody. [r6b §2][r6]

| Input | Positive control | Invalid or lossy control |
|---|---|---|
| JSON Schema Draft 2020-12 | Bind bundled `$defs` and local `$ref` explicitly to occurrences, typed attributes and predicate endpoint pointers. | A nested object with no extraction-role mapping, a dangling reference, or a reference needing a network fetch. |
| JSON-LD 1.1 | Expand pinned inline/local contexts under the bounded supported-keyword profile. Map classes, predicates, domain, range, direction and literal datatypes. | A context containing only aliases without extraction roles, an unresolved remote context, or a construct outside the pinned keyword table. |
| YAML-LD Basic | Pin the 24 October 2026 working-draft Basic profile. Read one JSON-compatible document, then apply the same JSON-LD rules. | Duplicate keys, aliases, tags, multiple documents or over-budget expansion. |
| Engram format | Read the pinned effective `node_types`, `relation_types.source/target`, typed attributes/keys and explicit event mapping. Compile diagram or tenant projections inside the authorized boundary. | A dangling endpoint, impossible cardinality or projection discarding a port, connector, required role or identity. |

Every invalid ontology yields `422 UNSUPPORTED_ONTOLOGY` with a bounded pointer before inference, including under `allow-partial`. Exercise wire/size failures under their own error codes. No caller URL is dereferenced. R6b’s initial caps are 256 KiB per request/response, 32 KiB text, 64 KiB rendered ontology, 4 KiB prompt, 256 entity types, 256 predicates, 1,024 attribute declarations, 128 windows, 2,048 occurrences and 2,048 edges, with at most eight evidence spans per claim. Byte caps use UTF-8. Enforce lower descriptor limits, including 32 labels for the r5 span adapter. [r6b §2][r6]

### Source vocabularies

**BPMN.** Pin `BPMN_V2` / `BPMN_V2_PIN` and the descriptor, tables and projection revision. The generated `bpmn@2` profile has 131 entity types (29 abstract), two ports and 96 relations. Those relations comprise four K-3 connectors, 85 containment relations and seven reference relations. Commission `bpmn:StartEvent`, `bpmn:UserTask`, `bpmn:ServiceTask` and `bpmn:ExclusiveGateway` with directed `bpmn:SequenceFlow`. Add `bpmn:MessageFlow` only with its own allowed endpoint types. Test a condition and the explicitly cited structure that carries it. When a connector is itself an endpoint, reify its occurrence on the shortest unambiguous verbal trigger or clause, preserving identity and its ownership or role links. A `bpmn:DataInput` or `bpmn:DataOutput` port needs a distinct surface occurrence or a cited structured ID. An implicit port and its dependent edges abstain. A lossy *schema* is refused before dispatch. For profiles exceeding an engine cap, freeze dependency-closed projections and an engram union ledger against the full requested inventory. Leave cross-projection work pending until both endpoints and the assertion are grounded. [BPMN generator][bpmn] · [Generated counts and roles][bpmn-test] · [Bundle][bpmn-bundle]

**ArchiMate.** Pin `ARCHI_V1_PIN`, `ARCHI_ARCHIMATE_ELEMENT_TABLE` and `ARCHI_ARCHIMATE_RELATIONSHIP_TABLE` exported by `src/archi.ts`. Commission a set with `BusinessActor` (`business-actor`), `ApplicationComponent` (`application-component`), `DataObject` (`data-object`), `Serving` (`serving`) and `Access` (`access`). In the selected native tuple, `uses(actor, service)` maps to `Serving(ApplicationComponent, BusinessActor)` with swapped endpoints. `accesses(service, store)` maps forward to `Access(ApplicationComponent, DataObject)`. Include a sourced read/write mode. Preserve `archi-kind`, `archi-form`, `archi-relation-type` and `archi-mode` when the requested inverse needs them (native append and write both map to ArchiMate write). A lossy inverse cannot supply a qualified native claim. Scope the set to these tuples and their explicit constraints. [Public ArchiMate exports][archi] · [Element, relationship and property tables][archi-tables] · [Access mode projection][archi-mode] · [Native tuple constraints][archi-tuples]

### Four equivalent inputs for each vocabulary

The following four `ontology.document` fixtures encode the narrow BPMN request *start event → sequence flow → user task*. The fixture namespace `urn:engram:qual:bpmn:` expands the printed `bpmn:` IDs. It identifies this test projection. The pinned mapping assigns an event trigger to `StartEvent`, an entity to `UserTask`, one ordered source and one ordered target per `SequenceFlow`, disallows self-links and declares no attributes. Record this **independently specified expected inventory** with the fixtures.

**JSON Schema document.** Bind `/$defs/StartEvent` and `/$defs/UserTask` to their scoped types. Bind `/$defs/SequenceFlow` to the predicate and its `properties/source` and `properties/target` pointers to the two roles.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$defs": {
    "StartEvent": {"type": "string"},
    "UserTask": {"type": "string"},
    "SequenceFlow": {
      "type": "object",
      "properties": {"source": {"$ref": "#/$defs/StartEvent"}, "target": {"$ref": "#/$defs/UserTask"}},
      "required": ["source", "target"],
      "additionalProperties": false
    }
  }
}
```

**JSON-LD document.** Map the two class IRIs and predicate IRI to those same roles. Domain supplies the source and range the target.

```json
{
  "@context": {
    "q": {"@id": "urn:engram:qual:bpmn:", "@prefix": true},
    "rdf": "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
    "rdfs": "http://www.w3.org/2000/01/rdf-schema#"
  },
  "@graph": [
    {"@id": "q:StartEvent", "@type": "rdfs:Class"},
    {"@id": "q:UserTask", "@type": "rdfs:Class"},
    {"@id": "q:SequenceFlow", "@type": "rdf:Property",
     "rdfs:domain": {"@id": "q:StartEvent"}, "rdfs:range": {"@id": "q:UserTask"}}
  ]
}
```

**YAML-LD document string.** The input to the YAML reader is the content of this block.

```yaml
"@context":
  "q": {"@id": "urn:engram:qual:bpmn:", "@prefix": true}
  "rdf": "http://www.w3.org/1999/02/22-rdf-syntax-ns#"
  "rdfs": "http://www.w3.org/2000/01/rdf-schema#"
"@graph":
  - {"@id": "q:StartEvent", "@type": "rdfs:Class"}
  - {"@id": "q:UserTask", "@type": "rdfs:Class"}
  - {"@id": "q:SequenceFlow", "@type": "rdf:Property", "rdfs:domain": {"@id": "q:StartEvent"}, "rdfs:range": {"@id": "q:UserTask"}}
```

**Engram profile document.** Map native IDs to the fixture namespace and mark `/node_types/StartEvent` as an event.

```json
{
  "id": "qual-bpmn-flow",
  "version": 1,
  "node_types": {"StartEvent": {}, "UserTask": {}},
  "relation_types": {"SequenceFlow": {"source": "StartEvent", "target": "UserTask"}}
}
```

Materialize the corresponding four ArchiMate inputs from these four documents by replacing `StartEvent`, `UserTask` and `SequenceFlow` everywhere, including keys, IDs and local references, with `application-component`, `business-actor` and `serving` respectively. Use `urn:engram:qual:archimate:` (printed `am:`) and profile ID `qual-archimate-serving`. In this mapping **both** endpoint types are entities. The expected ordered triple is `(am:application-component, am:serving, am:business-actor)`. Before collection, record the document and mapping pins for each of the eight inputs. Add a richer round-trip fixture for roles, required/optional attributes, input ports and connector reification. The small projections qualify only the vocabulary they request.

**Fixture mappings.** The block below is the BPMN JSON Schema `ontology.mapping`. The keys of `types` and `predicates` select declarations in the document. Each type in `eventTypes` requires a trigger anchor. The remaining types are entities. Each endpoint selector obtains its type from the document through a local `$ref`, the predicate’s expanded domain or range, or an engram endpoint name.

```json
{
  "types": {
    "/$defs/StartEvent": "urn:engram:qual:bpmn:StartEvent",
    "/$defs/UserTask": "urn:engram:qual:bpmn:UserTask"
  },
  "eventTypes": ["/$defs/StartEvent"],
  "predicates": {
    "/$defs/SequenceFlow": {
      "id": "urn:engram:qual:bpmn:SequenceFlow",
      "source": {"selector": "/$defs/SequenceFlow/properties/source", "min": 1, "max": 1},
      "target": {"selector": "/$defs/SequenceFlow/properties/target", "min": 1, "max": 1},
      "allowSelfLinks": false
    }
  },
  "attributes": []
}
```

For each other BPMN format, replace each complete quoted selector from the first column with its counterpart, preserving quotes and whitespace. JSON-LD and YAML-LD use the same expanded IRIs. For each ArchiMate mapping, apply the vocabulary and namespace substitutions above, then replace the entire `eventTypes` array with `[]`.

| JSON Schema selector | JSON-LD and YAML-LD selector | Engram selector |
|---|---|---|
| `/$defs/StartEvent` | `urn:engram:qual:bpmn:StartEvent` | `/node_types/StartEvent` |
| `/$defs/UserTask` | `urn:engram:qual:bpmn:UserTask` | `/node_types/UserTask` |
| `/$defs/SequenceFlow` | `urn:engram:qual:bpmn:SequenceFlow` | `/relation_types/SequenceFlow` |
| `/$defs/SequenceFlow/properties/source` | `http://www.w3.org/2000/01/rdf-schema#domain` | `/relation_types/SequenceFlow/source` |
| `/$defs/SequenceFlow/properties/target` | `http://www.w3.org/2000/01/rdf-schema#range` | `/relation_types/SequenceFlow/target` |

The open fixture pins below hash the UTF-8 document and mapping blocks, fences excluded, including the final LF. The run manifest also binds the wire representation, mapping and normalized semantic digest.

| Input | BPMN document SHA-256 | ArchiMate document SHA-256 |
|---|---|---|
| JSON Schema | `bd7578a50f0331549d18c9a3b426d35a13cd44186c191d717cfdce4969c92f9f` | `501a8abb5fdb4e80099b6290494bf4f0d2796d73cf8b566c9670f6742db34714` |
| JSON-LD | `b9f213bb74151d5c58647bde7245c6b557b2fbed83a1025faa589c7742033076` | `faffc5a350ddaa2793dccdc9d75eeee89f93802fac2b1300c47d72cf5ce4489c` |
| YAML-LD | `fa3e49deba001f4e7efbb49207933e90505fcbcaafeccc0ff6ef2aa7453c484a` | `6a5a2a37d88d5c12da4f906d37b42aad8a8445d4fe9b4c42efb81275814b147e` |
| Engram | `1423d8c98ce4298c76cd1430b5ff2a1bc819eef96e133846238b4fe8273a9100` | `ae6bf2e476293d65af12f62e1de8e6cbf409fb245f75cce15397fb22d8d20ab2` |

| Input | BPMN mapping SHA-256 | ArchiMate mapping SHA-256 |
|---|---|---|
| JSON Schema | `c2b8919cd29c8b6cdaf544fd553832f7f1b945ca2e1eb10c30d545fc79743bfa` | `c18b6e1ecb0f906b41244d3418ec393c48bb40e7d79e091a87836a31b791a0e2` |
| JSON-LD | `9f6809eafd6b020013d084f7da49a9da2ffa6c58527bbe1726ed5d668cd510bb` | `68b67a03876cf137b3930f69a4759b06f8bb2bb72087f241bd91450f6a378b32` |
| YAML-LD | `9f6809eafd6b020013d084f7da49a9da2ffa6c58527bbe1726ed5d668cd510bb` | `68b67a03876cf137b3930f69a4759b06f8bb2bb72087f241bd91450f6a378b32` |
| Engram | `a26fa25a3a31b296ef540564c71b0e21aeaf4feb9029d4f538a47bd7124b025c` | `42614c1f682efc469433f6881b6a0ac256f2340706ed43af74b77928ff37de3d` |

For each ontology require four matches against its independent expected inventory and one common semantic digest. Swapping source and target or dropping a required role must change the digest or refuse at the offending pointer. Test an absent instruction, a supported restrictive instruction with its own adjudicated gold (e.g. adopted motions only), and an unsupported instruction. Pin the exact FR/EN instruction bytes. A supplied instruction constrains the whole request. It cannot alter disclosure, types or evidence rules. Compare format-paired predictions under identical normalized inputs and recipe. Require equality for an attested deterministic recipe and report paired quality/coverage differences for stochastic recipes. Each format has its own results and support.

## 3. Datasets, gold and custody

FR and EN refer to the language of the source, including comments and narration. Commission independent source families. A primary is an original file, page, journal step or passage. Windows, chunks, translated renderings of an ontology, repeated engine runs and API on/off observations do not create additional primary documents. [v0.1.4, datasets and custody][base-data]

| Corpus | FR / EN primaries | Development / calibration / sealed primaries | Gold retained or commissioned |
|---|---:|---:|---|
| Open Seed v0.1.0 | 6 / 6 | 12 / 0 / 0 | Original bytes and 16 labeled occurrences, including two empty documents. Development regression only. |
| E · Code and docs | 400 / 400 | 80 / 320 / 400 | One snippet and companion document per language/family. Preserve `CodeSymbol`, `File`, `ApiEndpoint`, `Spec`, `Requirement`, `DataEntity` and `DataField`. Report code and docs separately. Add explicit App predicates such as `specifies(Spec, Requirement)`. |
| M · Session annotation | 400 / 400 | 80 / 320 / 400 | Two invented steps per language/family, paired in their ordered dreaming batch. Preserve `TrackWorkpackage`, `TrackItem`, `TrackDecision`, `File`, `CodeSymbol`, `Branch` and `Commit`, event, actor-model, space and disclosure. Add sourced relations such as `decides(TrackDecision, TrackItem)` only where stated. |
| L · Registry linking | 200 / 200 | 40 / 160 / 200 | One passage per language/family, `Component` and `Tool`, registry pin and partition. Retain linked, ambiguous and NIL outcomes. For a relation overlay, explicitly request and annotate its additional endpoint types, e.g. `requires_tool(MaintenanceProcess, Tool)`. |
| Open Unicode/window probes | 128 / 128 | 256 / 0 / 0 per policy | 16 bilingual families × 2 languages × 2 Unicode forms × 4 placements. A separate generator and manifest role identify controls. |
| New synthetic immo, tkm, BPMN and ArchiMate cards, **each** | 200 / 200 proposed | 40 / 160 / 200 proposed | Commission one source in each language per family, 20/80/100 independent families per card. Keep the four domain denominators separate from E/M/L. Size up before sealing if support or precision is inadequate. A private d2d card requires its own tenant-authorized manifest. |

Each E/M/L card retains its 200 independent families and 20/80/100 family split. Across the three cards the 2,000 primaries retain weights 200/800/1,000 by split. Add a versioned relation/attribute/frame annotation layer keyed to the original `docId`, source digest, ontology and instruction. Preserve the old mention file and scores. An original labeled only for entities has **unknown relation gold** until two annotators have examined it. Only adjudicated absence is an empty relation set. Missing annotation on a required cell blocks its assessment. [App vocabulary][app] · [Demo profile][demo] · [r6b §5][r6]

**Open seed.** Each row is `[id, language, use, text, mentions]`. A mention is `[label,start,end]` in decoded UTF-16. The optional fourth field in L is a unique registry ID or null for NIL. SHA-256 of the literal UTF-8 JSONL is `7f296825ac51c26f809242ebdb326bb74cc038affc98088df6d0760c5a648c85`, including one LF after every row and excluding the fences. It has no adjudicated edge labels. [v0.1.4 seed][base-data]

```jsonl
["e1","en","E","Call parseFrame in src/frame.ts.",[["CodeSymbol",5,15],["File",19,31]]]
["e2","fr","E","🔧 Appeler Écluse.",[["CodeSymbol",11,17]]]
["e3","fr","E","🔧 Appeler E\u0301cluse.",[["CodeSymbol",11,18]]]
["e4","en","E","Try again after the queue clears.",[]]
["m1","en","M","Decision DEC-07 cites TASK-12.",[["TrackDecision",9,15],["TrackItem",22,29]]]
["m2","fr","M","La tâche TASK-12 cite src/tri.ts.",[["TrackItem",9,16],["File",22,32]]]
["m3","en","M","Reopen TASK-12, then close TASK-12.",[["TrackItem",7,14],["TrackItem",27,34]]]
["m4","fr","M","La vérification est terminée.",[]]
["l1","en","L","Replace DFC-001 with DPS-002.",[["Component",8,15,"CMP-001"],["Component",21,28,"CMP-002"]]]
["l2","fr","L","Utiliser DTF-001 sur DFC-001.",[["Tool",9,16,"TOOL-001"],["Component",21,28,"CMP-001"]]]
["l3","en","L","Use the Demo Inspection Light.",[["Tool",8,29,"TOOL-002"]]]
["l4","fr","L","Le composant DFC-999 manque.",[["Component",13,20,null]]]
```

**Annotation record.** Store `docId, familyId, role, use, language, sourceRef, sourceDigest, textSha256, locator, profilePin, semanticDigest, instructionRef`. Pin a source-text view and its mapping to original file bytes, page/OCR, HTML snapshot or event where conversion occurred. Preserve binding to the raw original even when the request is an authorized excerpt. Give every occurrence an ID, scoped type, original nonempty `[start,end)` and verbatim text. Mark the smallest complete explicit referent, each repeated occurrence, and an event’s trigger. Preserve qualified names, internal punctuation, path extensions and permitted nesting. Freeze the v0.1.4 default-deny `(outerType,innerType)` nesting matrix per profile. L stores `{resolution, recordId, candidateIds}` with one ID for linked, a null ID and at least two sorted IDs for ambiguous, and null plus `[]` for unlinked. M retains the same-space event and authorized reader view.

Each gold relation has an assertion ID, scoped predicate, **ordered source and target occurrence IDs**, grounded qualifiers, and one or more alternative sufficient evidence sets. Every member of a set specifies source digest, locator, exact UTF-16 interval and original quote, with byte intervals where required. Members of one set are jointly required. Separate alternatives can independently prove the same assertion. Use separate assertions for different events or qualifiers. An attribute has its entity or assertion owner, scoped attribute ID, typed value, declared coercion and accepted literal evidence sets. Bind role edges and qualifiers to a specific trigger occurrence and frame/group ID. Record asserted, negated, quoted, hypothetical and conditional readings under a versioned instruction. Only the requested semantics become positive gold. Background hypotheses can be labeled explicitly for error analysis.

**Adjudication and leakage.** Two bilingual annotators independently mark the frozen source and mapping, blind to engines and to each other. Measure exact typed-mention, ordered-edge, trigger/role and evidence-set agreement, boundary disputes and registry/event disagreements per language and predicate. A third engram data modeler adjudicates, records reasons and signs the gold digest. Keep unresolved items in a challenge ledger. Resolve a required scope before sealing. Treat polarity, aligned endpoint roles, condition, pronoun antecedent and page/source identity as annotation decisions. Two names on one page establish no relation by themselves.

Group upstream source, template skeleton, near-duplicates, translations, NFC/NFD variants, repeated names, session siblings, registry holdouts, derived pages/diagrams, prompt variants, equivalent encodings and seam twins before allocation, across cards. Seed relatives stay in development. Allocate whole groups in seeded hash order within frozen type/language/negative/length strata. Record target and actual independent supports by predicate, type, role, positive/negative, NIL/ambiguity, long input and source medium. Include absent relations with both endpoints present, reversed roles, quoted negation, planned versus adopted action, ambiguous pronouns, repeated mentions, conditional and cross-window/chunk assertions. Include positives with the same entities but different predicates. Families and source rights are reviewed before splitting.

Hash original bytes and every annotation layer, guide, nesting/alias/entailment table, evidence alternative, conversion map, ontology/resource, split, generator/seed, rights, review and fixture role. Use sorted unique manifest paths, lengths and SHA-256. `datasetDigest = SHA256(UTF8(JCS(manifest)))` excludes the digest itself. Bind each view and split digest in the suite. Record origin, SPDX/notice and rights to modify, redistribute and transmit text **and** schema, prompt, quote and gold to each destination. Apply D6 reader-view, D7 private-name/alias screening and D8 excerpt limits. Synthetic and de-identified are separate origins.

Git carries the literal seed, compact open/dev material, generators and opaque `CorpusRef`/digest references. Full calibration and sealed text, mappings, gold and rights stay in access-controlled content-addressed custody. The custodian verifies pins, issues only the authorized view, joins sealed outputs to gold and releases aggregates with support. Tuners never receive sealed documents, quotes, document-level errors or oracle responses. Log access and the freeze that authorized it. Preserve any previously opened split as historical evidence and commission fresh blind families for a new tuned claim. The existing tkm sealed half remains reserved for **one finalist** under its own protocol. The multi-engine and fallback comparisons here use newly authored synthetic tkm families. [v0.1.4 custody][base-data] · [r6b §§4–5][r6]

## 4. Exact scoring on the original source

The primary quality population `Q` contains **all scheduled, disclosure-eligible primaries** in a frozen cell. Eligibility follows the source, task and workload limits before observing the selected engine. On a scheduled primary, an engine’s coverage refusal, operational failure or abstention leaves missed gold in the denominator. A failed required chunk fails its document for that run and contributes all its positive gold as FN. Apply this to every step depending on a failed batch. Predeclared disclosure-denial, oversize and conformance-only refusal controls have separate counts and dispatch witnesses. Report scheduled, excluded by reason, submitted, successful (including partial), failed, positive, negative and false-empty counts. A false empty is a successful response with zero extracted items of the scored kind on a positive primary.

### Coordinates and evidence

An `EvidenceSpan` carries integer `charStart, charEnd, text` on the untouched request text. Require `0 ≤ charStart < charEnd ≤ text.length` in zero-based half-open UTF-16 code units, `span.text === request.text.slice(charStart,charEnd)`, and endpoints on extended grapheme boundaries under pinned Node/ICU `Intl.Segmenter('und', {granularity:'grapheme'})`. When required, derive `byteStart,byteEnd` as UTF-8 lengths of the original prefixes. Reject invalid wire UTF-8 or an unpaired surrogate before inference. Test NFC/NFD, ligatures, elisions, NBSP, combining marks, astral and ZWJ characters, truncation and repeated strings. Track invalid attempted coordinates even when the validation layer catches them.

Preserve the request→chunk→document/page/event mapping and both UTF-16 and byte bases. For OCR/PDF, pin the original PDF and the frozen page-text representation with its page map. For HTML, pin the snapshot and map decoded text to its original source interval(s). Inspect the recovered raw slices and their digest on read-back. A file path, page number, bounding box, normalized quote or model-supplied offset alone cannot identify a repeated occurrence. Generative adapters align verbatim quotes and disambiguating context within the issued window. Zero matches yield `unverified_quote`, several surviving matches yield `ambiguous_quote`. Withhold the affected claim, and any dependent edge with `missing_endpoint`. Keep independently verified siblings. A malformed model envelope or a deterministic codec invariant failure yields `502 INVALID_RESULT`. [r6b §2][r6]

### Matching rules

Compare within a primary, ontology/instruction and source view. Replace result-local entity IDs with `(sourceDigest, locator, typeId, charStart, charEnd)` from the actual returned entities. Preserve multiplicity. Freeze aliases and typed coercions before scoring. An admissible match on citation requires the predicted set of `(sourceDigest, locator, charStart, charEnd, verbatim)` members to equal **one entire adjudicated alternative**, ignoring member order. Validate required byte offsets and all members’ source projections. Annotate acceptable longer or discontinuous citations as explicit alternatives. An incomplete, wrong-occurrence or padded set earns no strict citation match. Endpoints and the assertion each have their own evidence.

| Measure | One-to-one match key or test |
|---|---|
| Strict entity P/R/F1 | Typed occurrence, exact start **and** end. Publish raw recognition and persisted-citation recall. Secondary span overlap uses the same type and interval IoU ≥ 1/2. |
| **Strict cited relation P/R/F1** | Same document/view, exact scoped predicate, exact typed source occurrence, exact typed target occurrence **in that order**, and an exact sufficient assertion evidence set. Required grounded qualifiers must agree where they distinguish the asserted fact (e.g. condition, modality or access mode). Use evidence read back from the consumer for the primary API-on/off comparison. Also score the validated port output to locate persistence loss. |
| Relation components | Compute one-to-one P/R/F1 separately after projecting each side to (a) source type/start/end, (b) target type/start/end, (c) predicate, (d) the ordered typed endpoint pair, (e) ordered pair plus predicate, and (f) that triple plus exact assertion citation. All keys include the document and source scope. For each endpoint also project to its start alone and end alone with type. Report correct citation sets / matched exact triples, with N/A on zero triples. These diagnostics locate direction, type and character-boundary errors. |
| Oracle-endpoint relations | In a separate custodian-controlled diagnostic, supply gold endpoint occurrences to an adapter seam that accepts them. Recompute directed, typed, cited relation F1. Label endpoints `oracle` and record gold supply as a dependency. Keep this out of route rankings. Where an adapter has no such seam, report unavailable. The public V2 request has no gold-mention field. |
| Attribute and event metrics | Match owner occurrence or ordered assertion identity, attribute ID, typed value and literal evidence. Trigger F1 requires exact event type/span. Role F1 requires exact trigger, role predicate, argument occurrence and evidence. Whole-frame exact P/R/F1 requires one matching trigger, the adjudicated participant grouping, required roles and grounded qualifiers, with no invented arguments. Report missing/extra roles and incorrect values separately. |
| Evidence and negatives | Report valid raw-coordinate attempts / all attempts, strict assertion-citation matches / emitted edges and / gold edges, and negative documents with ≥1 FP relation / all negative documents. Track unsupported assertions, wrong predicate/direction, wrong occurrence, dangling endpoints, ambiguous quotes, invalid byte ranges, and evidence lost in projection. |

For each metric form a bipartite graph of admissible gold/prediction pairs. Maximize cardinality. For partial spans next maximize summed exact-rational IoU. Break remaining ties by the lexicographically smallest sorted list of `(goldOrdinal,predOrdinal)` pairs from frozen gold and validated output order. For the conditional citation diagnostic, first maximize exact triple matches, then maximize admissible citation matches among tied pairs, then use that ordinal rule. One prediction can earn at most one TP, even if several evidence alternatives would match. Deduplicate only the same original fact observed in provenance-linked overlapping windows, chunks or jobs under the frozen reassembly policy. Report pre- and post-merge duplicates. A duplicate in one output or an excess copy surviving reassembly is an FP. A wrong predicate, reversal, shifted valid endpoint or incorrect assertion quote yields an FP and an FN for a single unmatched gold edge. A missing endpoint leaves the gold edge an FN. An abstained proposal is outside the emitted FP list. Acceptance of a dangling endpoint is a structural failure.

`TP = matches`, `FP = emitted − TP`, `FN = gold − TP`. Report `P = TP/(TP+FP)`, `R = TP/(TP+FN)` and `F1 = 2TP/(2TP+FP+FN)`. Pool counts for micro. Macro averages each metric over declared types/predicates with positive gold support, equally weighted. Publish support, all FP-only types and per-type counts. On a populated cell display zero for a zero divisor and flag it undefined. Both sides empty gives N/A. Insufficient independent support for a required type precludes qualification. Partial overlap and component matches never repair an exact edge’s score.

### Two scored source occurrences

The text values below are the entirety of two synthetic development documents, UTF-8 without a terminal newline. Each has locator `body`. Intervals are printed as `UTF-16 / UTF-8`. These examples are regression gold for the two narrow caller projections in §2.

| Document | Exact source and gold |
|---|---|
| `process-fr` · SHA-256 `dd2c83df14464f90e2c935ba759e9b749205a784e278bc49a2c9a40eaf0f7dad` | `📄 Tâche utilisateur Relire. L’événement de début Dépôt lance la tâche utilisateur Relire.` User task `Relire` occurs at `[21,27) / [24,30)` and `[83,89) / [94,100)`. Start event `Dépôt` is `[50,55) / [58,65)`. One `bpmn:SequenceFlow` leads from `Dépôt` to the **second** `Relire`. Its two accepted singleton assertion sets are `L’événement de début Dépôt lance la tâche utilisateur Relire.` at `[29,90) / [32,101)` and `Dépôt lance la tâche utilisateur Relire` at `[50,89) / [58,100)`. A reification variant anchors the connector itself on `lance` at `[56,61) / [66,71)`. |
| `architecture-en` · SHA-256 `f5293d58d98f2495771b7d448eb3ed65231364e9ac716edff87684772071bd52` | `The Cedar team uses the Atlas service.` The actor `Cedar` is `[4,9)` and the application component `Atlas` is `[24,29)` in both units. Gold is `am:serving(Atlas, Cedar)` with one assertion set containing the sentence at `[0,38)`. The word `uses` alone has valid coordinates `[15,19)` and insufficient assertion evidence. |

Either approved quote for the correct French edge scores `TP/FP/FN = 1/0/0`. Choosing the first task scores `0/1/1` despite a valid slice. Returning the same correct edge twice scores `1/1/0`. On the English source, preserving native `uses` direction in the ArchiMate output scores `0/1/1`. Add a negated and a hypothetical twin with the same named endpoints and zero asserted edges under the affirmative instruction. A fabricated edge on either negative gives one FP.

## 5. Scoring coverage declarations

The custodian freezes a capability reference per descriptor, ontology projection, language, prompt, purpose, mode and evidence revision. It is independent of model predictions and text-level gold. For every requested entity type, predicate, attribute, event role and supplied instruction, record `supported`, `unsupported` or `unverified`, its reason and evidence. Experimental fixtures may establish a capability under test. Production support needs current qualified evidence for the exact scope. Derive the expected executable set by closing dependencies. Each predicate needs both endpoint types. An unsupported mandatory attribute or role withholds its owner shape and dependent relations. An optional omitted attribute can leave its owner executable. [r6b §2, coverage and abstentions][r6]

| Request or result | Expected decision and measurable outcome |
|---|---|
| `require-all` (default) | Any unsupported or unverified requested item gives `422 COVERAGE_UNAVAILABLE`, the authorized affected IDs/reasons, zero reservation/attempts and zero inference egress. A supplied prompt the engine cannot honor refuses in both coverage modes. |
| Explicit `allow-partial` | Require a nonempty dependency-closed executable subset. On success `executed[]` and `omitted[]` are disjoint, unique and exhaustive over the requested inventory. Omissions carry reasons and evidence/dependency references as applicable. An empty executable set refuses before dispatch. |
| Capability versus claim | `coverage.state` is `complete` iff every requested capability ran, otherwise `partial` on success. `claimState` is `grounded` or `with-abstentions`. Even a complete capability run can abstain on an occurrence. Keep executed-with-zero-matches, omitted, and failed as three distinct observations. Retain `unverified_quote`, `ambiguous_quote` and `missing_endpoint` counts and dependency links. |
| Attestation | Validate `requestedSelector`, `routePolicyDigest`, `inventoryDigest`, resolved `descriptorRef`, `profileRef`, `servedEngineRef` and all execution/omission/abstention counts against the readiness snapshot, serving receipt and dispatch witness. Record a refused/not-sent/unknown outcome separately from every success partition. |

Compute these measures per engine **and** per caller ontology/format, before pooling any route totals.

1. **Declaration accuracy.** Publish the three-by-three reference/reported status counts by item kind, missing/extra/duplicate entries, reason and evidence-reference discrepancies. On success `executed` declares effective support. An omitted item declares its effective omission status after dependency closure. Exact item accuracy is correct effective status, reason/dependency and matching evidence reference where required, divided by requested items on the conformance fixtures. The resolver witness supplies the full classifications on refusal. Validate the externally visible affected list separately against just its authorized entries. A missing required witness is insufficient evidence. Report exact partition/refusal decisions divided by all scheduled control decisions, counting a missing outcome as incorrect.
2. **Execution and overclaim.** For a scheduled successful fixture let `X*` be the independently expected executable IDs and `X` the declared executed IDs. Compute P/R/F1 on `X` versus `X*` across `(case,itemId)`. Count overclaims `|X \ X*|`, underclaims `|X* \ X|`, unsupported and unverified omissions, and executed/requested by kind. Cross-check `X` against independently captured dispatch/adapter input and the receipt. A declaration contradicted by execution fails, and an unobservable execution claim stays unverified. Overstating `complete`, silently ignoring an instruction, dispatching on a required refusal, or executing outside the allowed subset fails conformance. Required controls must achieve every exact partition, reason and outcome with zero forbidden dispatches. Include a falsified `complete` and a fabricated omission as negative controls.
3. **Recognition under partial coverage.** The primary recall denominator is **all** requested gold on `Q`. Publish strict precision, recall and F1 both on this population and on the supported subset derived from the *frozen reference*, using the same schedules and retaining failures in each applicable denominator. Show excluded/unsupported-item predictions and false claims separately. Do not use an engine’s self-declared omissions to select its easier gold. For neutral routing, publish overall results including unserved/unknown rows, then by resolved engine with item and family supports.
4. **Completeness of the delivered document.** Divide the number of scheduled primaries with a durable, fully executed, grounded result, zero abstentions and an exact persisted set of all requested claims by `|Q|`. A true negative qualifies only after the requested searches executed. Also publish successful terminal documents / scheduled documents, capability-complete / scheduled and with-abstentions / successful. Keep each denominator visible.

On `process-fr`, suppose a pinned span engine supports the two requested types, explicitly lacks the predicate and receives no prompt. Under `allow-partial` it executes both types, omits `bpmn:SequenceFlow` and returns all three mentions with exact citations. Its declaration is `3/3` correct, its executed fraction is `2/3`, and relation counts on the whole request are `0 TP, 0 FP, 1 FN`. Supported-only relation quality is N/A. Document completeness is zero. Under `require-all` the correct outcome is the pre-admission refusal. If scheduled as a primary, that outcome misses three mentions and one edge. On an otherwise supported call with twenty independent proposals and one ambiguous quote, expect 19 grounded siblings, one abstention and HTTP 200. A dependent relation would be withheld and accounted for separately.

## 6. Paired extraction with and without the NER API

For every authorized card, run API-on and API-off with identical primary IDs, source bytes, caller semantics, instruction, language, workflow, authorized view and gold. Also pair the baseline E/M/L consumer defined in v0.1.4. Record which baseline and implementation actually ran. For NER-off, open the installed plain engram entry or ordinary extraction entry with no NER port. Instrument imports/loads, NER readiness, dispatch, provider calls *from NER* and service receipts. All five counts must be zero. The independent extractor still has to return a source-verifiable result, its own extraction receipt and explicit pending items. Verify any ordinary generation calls against their own grant and settlement. A successful zero-call suppression test alone supplies no quality evidence. [r6b §4][r6]

| Workload and independent path | Paired output inspected by the scorer |
|---|---|
| E and profile documents, including immo | Run the installed ontology-profile document extraction with its adapted text client, validated nodes and directed edges. EN-L2 merges extraction citations with conflicts. Check `docSha`, original file/page, `quoteSpan` and exact quoted slices after `mergeExtractionsWithCitations`. The extraction citation identity prefers digest + page + span, with an excerpt fallback. Strict occurrence credit requires the span and source map. Read back both named endpoint occurrences and the edge’s own assertion citation, including evidence beyond the inline top-K where applicable. Test a bibliography mention of a bylaw versus adoption of a zoning change, a proposed motion, cited zone/lot, date and modification target. Pin PDF hash, page/OCR map and any box. An AST declaration may supply a located code occurrence. Generic document nodes lacking original spans score zero strict recall on otherwise positive gold if none can be located. [Profile prompts][prompts] · [Document batch][batch] · [EN-L2 merge][merge] · [Citation identity][cites] |
| tkm / `engram scrap extract` | Run the frozen startup snapshot and mission. Scrap verifies each field value’s quote and snapshot hash. HTML-entity decoding and whitespace normalization can make multiple occurrences match. Require a unique map to raw intervals. The current scraper returns fields of one startup record. An inter-record `Startup → hasOffice → Office` is an illustrative caller predicate requiring its own assignment assertion and cited field values. A generic footer address gives no positive edge. Run the independent profile strategy when the frozen comparison calls for a relationship, and show the field-only baseline’s misses. Report unanswered and failed submissions alongside scrap convergence. [Scrap prompt and field extraction][scrap] · [Quote matcher][quote-match] · [r6b §4][r6] |
| M / session extraction | Run `SessionExtractionStrategyPort.extractSlice` on admitted events with bounded text, source `CitationV1`, event ID and pinned active template. Inspect the proposed typed edges and attributes after template validation and merge. Match the exact trigger, roles and assertion inside the correct event in the correct tenant/workspace. An event-level citation alone earns no strict within-event offsets. Exercise `direct` and ordered `dreaming` independently. Keep inference proposals distinct from journal facts and SJ-9 replay/promotion authority. [Session strategy and event inputs][session-port] · [Session merge and citation checks][session-merge] |
| L / registry linking | Use the same partitioned resolver and registry pin on the independent lexicon/pattern and API proposals. For unique links, match `(doc,type,start,end,partition,recordId)` across **all** emitted unique links versus all uniquely linkable gold. A unique decision on NIL, ambiguity or background produces an FP. A wrong unique ID on linked gold is FP+FN. Report oracle-span resolver accuracy and false-unique rate on ambiguous/NIL gold. Exercise the second identical mention. [v0.1.4 linking][base-metrics] |
| BPMN, ArchiMate and d2d | On prose, use the ordinary profile-driven extractor and exact assertion alignment. On structured inputs, bind IDs/roles/references to original serialized ranges using a verified reader when available. A BPMN generator/validator and tree-to-XML lowering exist. They supply vocabulary and test oracles. R6b identifies source-to-BPMN and d2d extractors as gaps. An ArchiMate mapping table likewise supplies vocabulary and orientation. Measure actual cited extraction on both routes. Keep tenant d2d profiles inside their boundary. A public synthetic surrogate qualifies only that projection. [BPMN lowering][bpmn-lower] · [ArchiMate tables][archi-tables] · [r6b §4][r6] |

An engram receipt binds the independent strategy/parser or actual model and revision, route, source/view digest, ontology/mapping/prompt, validation outcome, timings, usage and cost provenance. The scorer projects independent output into the same occurrence/edge/citation representation. The independent strategy manifest and actual attempt trace supply requested, executed, omitted and abstained items for the same coverage ledger. V2 readiness, HTTP refusal arms and service receipt parity apply to API placements. Keep the NER receipt slot empty on the independent path. Compare blind paired differences, signed thresholds, document completeness and cost per accepted edge on the common authorized population. Report unavailable strategies and present-day field-only limitations as such. A verified extractor emitting zero edges on positive gold has a measured zero recall. An unrun extractor has no measurement.

An optional later job may finish documented omissions or preflight-ineligible work. Submit only the outstanding scope and necessary cited context under a fresh authorization, request ID, receipt and cost budget. Reconcile uncertain dispatch/liability first. Deduplicate verified cross-job occurrences and edges by original identity and accepted evidence. Retain both receipts and conflicts. Report `API only`, `engram only` and `API + later job` separately, with total wall time, spend and one final score per document for the combined policy. The asynchronous direct sweep allows one attempt. Deferred work runs under its own job/dreaming policy. References-only preserves the fingerprint and pending status on both paths. [r6b §§4–5][r6]

## 7. Operational gates and the sealed decision

### Windows, time, receipts and cost

- Keep v0.1.4’s frozen local planner, grapheme-aligned caller chunker, global UTF-16/UTF-8 bases and exact cross-chunk reassembly. For the span adapter, `C = min(qualified model cap,512)` includes framing. Verify 511/512 fit and a 513 case straddles the first cut with nonempty subtokens from different planner words on both sides. Use `C−1/C/C+1` at a lower cap. Exercise an oversize grapheme, a dropped zero-subtoken word and tail truncation. Measure separate cross-window endpoint/assertion and cross-chunk/coreference controls. Independent chunk or projection runs cannot create a new uncited cross-boundary relation.
- Keep the paired interior versus seam-straddling control. The same target spans at least two planner words, crosses no interior cut, strictly straddles the seam cut and fits an overlap window. Per E/M/L use and language require at least 20 calibration and 25 blind independent pairs, separately in each E medium. The additional E, M and L twins across both languages are respectively 80/100, 40/50 and 40/50 calibration/blind. They contribute only to paired controls. `W = (interior-only correct − seam-only correct) / all eligible pairs`, including both-correct, both-missed and eligible failures. Report discordances, clipped/overshooting spans, fragmentation and tail recovery. Validate the observed trace for deterministic windowed execution. Mark opaque internal windows unverified. [v0.1.4 windows][base-metrics]
- In the initial `direct` profile, allow at most one call, 2 KiB UTF-8 of text and two actual model windows after framing. An opaque executor needs equivalent admitted limit evidence. Include 2,047/2,048/2,049-byte and third-window controls. Measure at least 20 independent cold starts and 100 scheduled eligible warm sweeps per binding, backend and host class, under idle and expected contention. Measure monotonically from before selection through normalization, routing, authorization, queue, transport, model, alignment, settlement/persistence and consumer citation/resolution. A scheduled eligible 429 or timeout stays in quality, cost and completion. Intentional refusals get a separate remaining-deadline check.
- Compute nearest-rank p50/p95 on observed caller wall time. Report cold/warm, all-terminal and success-only, and the separate v0.1.4 failure-penalized series. **Both** warm all-terminal and warm success-only p95 must exist and be `≤ min(2,500 ms, signed workload ceiling)`. Reject late success. Require the frozen completion floor. Carry local CPU/threads, image, Node/ICU/runtime, queue, event-loop lag, peak RSS and headroom evidence. The initial local NER sizing ceiling is 1 GiB incremental peak RSS and at least 25% headroom under load. Qualify dreaming separately on batch wall time, throughput, completion and cost. [v0.1.4 direct gate][base-freeze] · [r6b §5][r6]
- Fix `N_scheduled` from distinct eligible primaries before execution. `N_completed` counts primaries in that cohort with a validated, durably delivered terminal result, including empty and explicitly partial successes. Track the fully cited document rate separately. Reconcile spend once per scheduled cohort and allocate a batch charge once. Report `1,000 × total cost / scheduled primaries`, `1,000 × total cost / completed primaries` and `total cost / accepted strictly cited relation TPs` in the stated currency, with N/A on a zero denominator. Include failed dispatch charges, late jobs and unknown-identity liability in the appropriate cohort. A local run has zero provider charge and a separately metered host allocation. Separate seats, tokens, host cost and settlement sources. An unreconciled liability makes the spend metric unverified. Unknown usage, serving revision or timing stays unknown. Never infer zero from a null receipt.
- For each receipt distinguish serving identity from a requested backend, wire major from the ONNX artifact-manifest version, and service timings from caller wall time. Bind normalization, coverage, mapping, prompt reference, execution/decoder/alignment, mode, inventory, policy, generation, actual deployment/bundle, purpose, dispatch/attempt count, terminal outcome, usage and settlement. Keep source bodies, prompts, labels, quotes and credentials out of receipts and logs. Keep controlled traces, predictions, citations and source mappings under the same custody as their view.
- Exercise ≥3 uncached repeats per document for a deterministic claim. Canonicalize grounded mentions, ordered edges through occurrence keys, evidence sets, attributes/roles and coverage/abstention content, retaining duplicate multiplicity. Hash UTF-8 JCS output with per-call IDs, times, transport and cost excluded. Compare each replay to its own first run. Report documents with any failure/mismatch / `N` and mismatched or failed comparisons / `N(R−1)`. Report numeric-confidence drift only over paired exact matches with two numeric scores. Compare canonical output and bounded trace indices on identical attested deterministic builds, in-process and delegated. A request for an unsupported deterministic recipe must refuse before dispatch. For standard engines freeze observed drift limits on synthetic repeats. [v0.1.4 operations and replay][base-metrics]

### Freeze and verdict

1. **Development.** Fit cutoffs, caller descriptions, optional prompts, projections and resolver/alignment/window policies on development. Preregister scheduled populations, format-pair weighting, candidates/routes, independent comparators, metrics, acceptable false-discovery burden, decision-relevant effect size, minimum independent positive and negative families per required type/predicate and interval-width rule. A steward can commission more families before sealing. The legacy E comparator is AST/declaration and current document extraction, M uses the heuristic when available, and L uses lexicon/pattern plus the frozen resolver. The independent strategies in §6 are additional paired comparisons.
2. **Calibration.** Execute fixed candidates and comparators on the same originals and grants. Engram derives numerical floors/ceilings per scope. Use one-sided `L95`/`U95` (5th/95th nearest-rank percentiles of 2,000 seeded bootstrap replicates) resampling independent families, retaining translations, steps, twins and all paired engine/format observations. Use identical draws for candidate–comparator differences. For timing/cost also resample independent load blocks. Report exact one-sided binomial bounds on independent families with any rare event. A missing comparator or undefined required bound gives insufficient evidence.
3. **Quality rules.** Apply the v0.1.4 precision guard to entities, strict cited relations and claimed roles/attributes. With a supported positive-precision reference and observed FP, freeze `P_floor = L95_cal(P_ref)`. With zero reference FP or no emitted reference predictions, freeze `1 − alpha_FP` from acceptable review burden, require positive prediction support and paired `L95_blind(F1_candidate − F1_ref) ≥ 0`. For positive recall/F1/utility references, freeze their calibration lower bounds and require paired non-inferiority for recall/F1 (or superiority when preregistered). For a defined zero reference or collapsed zero quality floor require both `L95_blind(candidate − reference) > 0` and a positive, useful `q_min`, in addition to the applicable guard. Freeze a fallback acceptance baseline before blind access too. The comparison schedule must not appoint each path as the other’s mandatory superior. Designate the reference and direction of each release gate in advance. Apply point estimates to their signed floors/ceilings and paired bounds to the stated differences. Use `U95_cal` ceilings for W, errors, latency, allocated cost and false-unique burden, and `L95_cal` floors for completion and throughput, subject to the absolute direct deadline and authorized budgets. [v0.1.4 thresholds][base-freeze]
4. **Signed freeze, before opening sealed inputs.** Bind corpus/view/split/guideline and relation-gold digests, all representational/semantic ontologies, prompt variants, capability oracle, engine/adapter or fallback, route policy, inventory, host and deployment, authorization class, workload, scorer, error semantics, comparator, support, bootstrap seed and every numeric gate. Include strict per-type/per-predicate, micro/macro and FR/EN floors, W, complete cited document and false-unique gates, coverage declaration requirements, completion/throughput, cold/warm latency, drift, memory and both cost ceilings. Signer and custodian verify the freeze. No thresholds are fitted using the sealed split.
5. **Sealed run and replay.** Evaluate the preregistered matrix and comparator as a single blinded campaign under the signed manifest. Keep each format result, count each family once per paired draw, and pool only the preregistered common schedule/weights. Join under custody, publish aggregate TP/FP/FN, denominators, estimates/bounds and verdicts per engine × caller ontology, format, language, domain, workflow, disclosure, route/placement and E medium. Reproduce the signed report offline from immutable inputs, outcome ledger, receipts, gold join, timing and settlement. Report missing rows or observations. A blind failure is retained. Tuning, changing a threshold or selecting another finalist from blind outcomes requires a new freeze and fresh sealed families. Changed ontology, prompt, engine, recipe, route, rights or data policy invalidates affected qualification.

The aggregate scorecard has one row per frozen scope and metric. Its grouping keys include semantic ontology digest and format/representation digest, engine or fallback identity (or `unknown`), selector/route, instruction, workflow, placement and source population. Each row carries independent families, scheduled/completed documents, requested/executed/omitted items, abstentions, gold, predictions, TP/FP/FN, point estimate, interval, signed limit, paired difference where applicable, evidence digest and verdict. Forbidden or unavailable combinations receive their disposition and counts. No pooled engine or format score can qualify a failing constituent scope.

**Verdict per scope.** A witnessed breach is `fail`. Missing evidence, insufficient family support, unavailable identity proof or missing numerical thresholds give `insufficient evidence`. Only a complete, unexpired, permitted scope meeting every signed gate receives `pass`. An entity-only subset may qualify under an accurately declared partial profile. Its full-ontology relation/status row still shows missed gold and coverage. A synthetic pass is scoped to synthetic inputs. Require zero accepted invalid coordinates, dangling endpoints, illegal windows, silent truncation, invalid/missing success receipts, unexpected identity or mode, unauthorized disclosure, cross-partition links and experimental output promoted to production. Test hard failures directly even on zero-output engines. Give same-build placement parity its own gate, including the error/receipt arms and no-field-loss wire round trip.

## 8. Engram delivery lots

Start every lot with the named failing witness, then make that test pass through the normal consumer or scorer entry point. Counts below cap **added plus deleted lines** per lot, including tests, fixtures, make/lock edits and generated changes. Use the shared code from earlier lots and installed X-NER vectors. If a change exceeds its cap, split at a testable green boundary. R6b budgets 28.5 h for E00–E05 and 33 h for E06–E09. These are the design’s 61.5 h engram estimate. The sublots below allocate explicit witnesses to the format and ArchiMate requirements. Their effort against that estimate needs confirmation at implementation. Corpus commissioning, independent annotation, rights and live qualification are separate from that estimate. [v0.1.4 lots][base-lots] · [r6b §6][r6]

| Lot | Changed-line cap | Failing witness → bounded delivery |
|---|---:|---|
| E00 | 140 | A changed suite or installed package pin verifies → make the Node runner reject it and exercise the existing no-Python guard. |
| E01a | 140 | Translations or a sealed source body leak into another split/git → enforce family grouping, rights/view and external `CorpusRef`. |
| E01b | 145 | A reused prediction or greedy overlap passes → reproduce the seed’s 16/0/0, exact/IoU assignment and failed-positive counts. |
| E01c | 130 | A zero reference or absent FR support yields a pass → enforce support, paired bounds and positive calibration floors. |
| E06a | 135 | An unannotated document becomes edge-negative, or half a joint citation set suffices → add assertion IDs, occurrence references, alternatives and signed adjudication metadata. |
| E06a · BPMN inputs | 120 | Reversed `SequenceFlow` endpoints survive comparison against expected meaning → pin the generated projection and exercise the installed X-NER readers on all four inputs against the independent inventory. |
| E06a · ArchiMate inputs | 120 | A `Serving` source swap or lost access mode goes undetected → add the ArchiMate projection and run its four-format vectors through the same installed X-NER readers. |
| E06b | 140 | A duplicate, reversed edge, wrong second occurrence or wrong statement scores a TP → implement strict cited one-to-one edge matching over existing scorer primitives. |
| E06b · diagnostics | 115 | Supplied gold endpoints inflate the release score → add isolated component, citation-conditional and oracle-endpoint reports. |
| E06c | 140 | Swapped event arguments or an uncited required attribute passes → score grounded attribute, trigger, role and whole-frame gold. |
| E06d · declarations | 135 | A false complete result, ignored instruction or stranded dependent predicate passes → compare item status/reason and exact closure against the frozen coverage oracle. |
| E06d · denominators | 135 | Omitting a predicate or a failed primary improves aggregate recall → implement all-request, supported-only and all-route counts by engine, ontology and format. |
| E02 | 145 | A wrong artifact/deployment pin, Unicode projection or serving identity passes → exercise the selected installed host through the port. A/C include whole-manifest V2 ONNX verification, B the pinned LLM binding. |
| E03 | 145 | A stale selector or dropped admitted-error receipt yields a success → exercise shared V2 fixtures in-process and through both registered mounts, including uncertain delivery. |
| E04a-1 | 130 | A single-word “513 seam” or invented trace passes → verify the planner, paired controls and original-text indices. |
| E04a-2 · time and cost | 140 | Fast refusals hide slow successes or unknown-identity spend disappears → gate both warm p95s and reconcile scheduled/completed cost. |
| E04a-2 · replay drift | 120 | A repeated run swaps edge direction with identical returned names → canonicalize graph claims, validate receipt-linked traces and compute both drift rates. |
| E04a-3 | 145 | An unpinned or silently truncated serving reply counts as completed → wire campaign collection to the approved installed adapter and preserve every scheduled outcome. |
| E05a | 145 | SJ-9 direct attempts twice or publishes after a failed call → enforce single-attempt policy, same-space persisted citations and separate dreaming policy. |
| E05b | 135 | The second mention in a multibyte overlap links to the first or disappears at merge → project chunk bases, persist E citations and check L’s partitioned outcome. |
| E08a | 135 | A disabled binding loads NER or returns only a pending stub on an extractable control → exercise the independent entry, its own receipt and source read-back. |
| E07a | 130 | A proposed motion scores as adopted on a page locator alone → compare API-on/off immo assertions on a frozen page and verify EN-L2 citations. |
| E07b | 140 | A shared footer links two startups to the same office → compare synthetic scrap/profile claims using the raw HTML witness and per-field citations. |
| E07c | 145 | A verbal connector or implicit port borrows its task’s span → compare process routes and require grounded reification or dependent abstention. |
| E07c · ArchiMate | 115 | A native `uses` edge passes with caller endpoints reversed → run both paths on the frozen architecture gold and inspect the persisted cited `Serving` edge. |
| E08b | 140 | A continuation reruns grounded items or spends an unsettled reservation → resume only outstanding scope in a separately admitted job, with one final document score. |
| E09a | 135 | The plain installed CLI requires host code → expose the structural port seam and exercise plain, injected and remote-only installation witnesses. |
| E09b | 140 | A wrong-tenant/external grant succeeds or a selected peer changes the binding → drive a scoped CLI invocation and compare its cited local/delegated envelopes. |
| E04b · freeze | 120 | Opening a sealed input before a signature or changing an ontology, prompt, fallback or threshold afterward succeeds → bind and verify the complete freeze. |
| E04b · replay | 140 | Dropping a sealed outcome or re-running inference can reproduce a passing report → require digest-identical offline assessment from the signed evidence ledger. |

Use the inherited scoped gate in `scripts/ner.mk` with the proposed test case/file as `SCOPE`. On the shared workstation every heavy command, including a multi-file/full Vitest run, typecheck, lint, build, build:server or mutant batch, takes the same lock. Run its subprocesses serially with one mutant worker. Set the test process’s temp directory to its lane for any fixtures using the platform temp directory.

```sh
nice -n 19 flock /run/user/1000/engram-heavy.lock make -f scripts/ner.mk test-ner-engram SCOPE="$TEST_SCOPE" ENV=test-engram-ner
```

Put copies and probes under `/home/antoinefa/.cache-tmp/engram-lanes/<run-name>/` and remove the lane copy on completion. Development gold, scorer and no-NER harness work can start with public or authorized synthetic fixtures. Both E06a input lots start after X-NER delivers the installed readers and conformance vectors for all four formats. E02/E03/E09 and any live comparison consume X-NER’s installed neutral/host tuples, four-format vectors, binding inventory, wire parity and **independently executable cited relation** on the selected synthetic engine. The service team owns codecs, host, federation and engine implementation. Engram consumes these witnesses and keeps cluster-mesh out of its dependency graph. SJ-9 rows 71b/71c/72 repin the accepted packages, packed closures, V2 port, validator and citations. [r6b §§1, 6][r6]

The runner’s intended evidence flow is `verify → calibration run → signed freeze → sealed run → offline replay`. Only the zero-NER-effects **conformance** replay may use the inherited disabled-manifest exception to the threshold freeze. Sealed API-off extraction quality still requires the full signed freeze. Track source rights, installed contract evidence, measured runtime results and signed thresholds independently.

## 9. Open questions for the owner

1. **GO-1. Should local production await verified training-data rights, or may it accept the documented residual risk for the specified X Small INT8 artifact?** **A (recommended)** keeps X Small INT8/FP32 and Dilys experimental until rights are verified because all three share the Knowledgator training corpus. This limit also applies while GO-1 is pending. **B** accepts the documented residual risk only for the specified use of `knowledgator/gliner-x-small`, `onnx/model_quantized.onnx`, revision `d51a0984d11084a55f9df3899d9dbf7704f580f5`, SHA-256 `d76b3349fd4bfe44573221c0912ed459f432d14317552fdc65935dabcb833c4a`. Integrity and measured qualification remain prerequisites.
2. **GO-2. May any named external recipient process real engram inputs, or must they stay on owner-controlled infrastructure?** **A (recommended)** keeps real inputs on owner-controlled infrastructure to avoid disclosing source text, ontologies, prompts and quotes to external recipients. **B** permits qualified real-data processing at one named recipient. An authorization must name the peer/provider and account, actual region/failover, classes of text/ontology/prompt/quotes, purpose, retention, served revision, amount/currency and period. Each downstream recipient needs its own grant, including an external generation service on the no-NER path. Under A or while GO-2 is pending, external trials require a separately authorized synthetic view and test budget.
3. **Which r6b engine strategy should the first campaign fund?** **A (342 h)** pairs local mentions with a Fastino relation candidate. **B (286 h)** uses a structured-output LLM alone. **C (354 h, recommended)** pairs local mentions with structured generation to cover both span-only requests and richer caller schemas. It includes a synthetic Fastino comparison and requires qualifying and maintaining two serving profiles. Each total includes 61.5 h of engram work and each strategy requires the independent engram comparator. Pending a selection, strategy-specific implementation and live comparison have no funded slot. With GO-1 requiring verified rights and GO-2 keeping real inputs local, the named candidates currently provide zero eligible production model engines for real narrative text. Existing deterministic readers cover only their evidenced scope. [r6b owner decisions][r6]

[base]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/spec/ner-qualification/SPEC_NER_QUALIFICATION_DATASETS_AND_METRICS.md
[base-data]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/spec/ner-qualification/SPEC_NER_QUALIFICATION_DATASETS_AND_METRICS.md#L81-L157
[base-metrics]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/spec/ner-qualification/SPEC_NER_QUALIFICATION_DATASETS_AND_METRICS.md#L159-L246
[base-freeze]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/spec/ner-qualification/SPEC_NER_QUALIFICATION_DATASETS_AND_METRICS.md#L248-L303
[base-lots]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/spec/ner-qualification/SPEC_NER_QUALIFICATION_DATASETS_AND_METRICS.md#L431-L455
[r6]: /home/antoinefa/src/sentropic/.tmp/ner-dossier/NER-DESIGN-r6.md
[carbon]: /home/antoinefa/src/sentropic/.h2a/reviews/ner-r6-carbon.md:139
[owner]: /home/antoinefa/src/sentropic/.tmp/ner-dossier/OWNER-VERBATIM-29-11-1734.md
[bpmn]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/src/bpmn-profile/profile.ts#L25-L145
[bpmn-test]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/tests/bpmn-profile-generator.test.ts#L119-L180
[bpmn-bundle]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/src/bpmn-profile/bundle.ts#L15-L33
[bpmn-lower]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/src/bpmn-profile/lower.ts#L17-L33
[archi]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/src/archi.ts#L14-L121
[archi-tables]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/src/ontology-guardian/archi-archimate.ts#L206-L389
[archi-mode]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/src/ontology-guardian/archi-archimate.ts#L961-L975
[archi-tuples]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/src/ontology-guardian/archi-profile.ts#L52-L84
[app]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/profiles/app-context/v1/profile.yaml#L5-L240
[demo]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/tests/fixtures/profile-demo/graphify/ontology-profile.yaml#L5-L62
[prompts]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/src/profile-prompts.ts#L145-L154
[batch]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/src/extraction-batch.ts#L2975-L2990
[merge]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/src/extract-git.ts#L1034-L1055
[cites]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/src/citations.ts#L131-L170
[scrap]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/src/scrap/extract.ts#L186-L245
[quote-match]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/src/scrap/quote-match.ts#L138-L164
[session-port]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/src/session-extraction-adapter.ts#L130-L152
[session-merge]: https://github.com/rhanka/engram/blob/811a24a37ea9c1496087727cc8a68cc400189fba/src/session-extraction-adapter.ts#L653-L738
