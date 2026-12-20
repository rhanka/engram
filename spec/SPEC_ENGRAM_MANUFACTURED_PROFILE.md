# SPEC — engram Manufactured Object Ontology Profiles (`engram.manufactured/0.1.0` and `engram.manufactured-record/0.1.0`)

| Field | Value |
|---|---|
| Document ID | `SPEC-ENGRAM-MANUFACTURED-PROFILE` |
| Status | **Draft — owner decision recorded (option C "hybrid", 2026-12-19). Not admitted.** |
| Date | 2026-12-19 |
| Branch / Baseline | `design/manufactured-object-ontology` at `0579006ea` (`@sentropic/engram` `0.34.0`) |
| Profile coordinates | `engram:manufactured@0.1.0` (definition) and `engram:manufactured-record@0.1.0` (append-only record) |
| Data-model format | `engram.data-model/0.1.0` (`src/model-schemas.ts`) |
| Lifecycle on creation | `draft` (both profiles; zero admission receipts exist today) |
| Tooling constraint | Node/TS only. Zero Python script, job, parser, or runtime dependency. Synthetic fixtures only. |
| Inputs consolidated | `DOSSIER-mfg-ontology-v2.md`, `DOSSIER-mfg-ontology-v3.md`, `CARBON-completion-mfg-v3.md` (verdict: GO WITH CORRECTIONS — all six corrections adopted), `DESIGN-manufactured-object-ontology.md` (binder mechanism reused; divergences noted), `OWNER-ADDENDUM-20h1x.md` |
| Companion interop spec | `spec/SPEC_ENGRAM_MANUFACTURED_REFERENCE_INTEROP.md` (written in parallel; see §12) |

---

## 0. Reading Guide and Evidence Tags

| Tag | Meaning |
|---|---|
| `[FACT]` | Verified first-hand in this repository at the cited `path:line` or verified arithmetically from the stated dossier figures. |
| `[JUDGMENT]` | Design choice proposed by the spec author within the owner's decided option C "hybrid" envelope. |
| `source-gap` | Source artifact not opened or not present in this repository (e.g., licensed standard texts, external CAD parser, DS-owned addendum). |
| `unverified against the standard text` | Standard name, edition, entity name, or clause number cited from design dossiers / review without opening the licensed normative standard text (§11). |

---

## 1. Scope, Non-Goals, and Owner Decisions

### 1.1 Scope

This specification defines the **hybrid** engram ontology for manufactured (assembled) objects across PLM (engineering design), MES (manufacturing routing and control plan), and QA (as-built records and traceability):

1. **Definition profile `engram.manufactured/0.1.0`** (`engram:manufactured@0.1.0`): a single versioned nomenclature organized into four partitions — `design` (`structure` + shared metric definitions + requirements), `plan` (routing + control plan + work centres + annotations), `cost` (declared characteristics + supplier offers + cost basis), and `representation` (2D/3D geometry and drawing references) — with a one-way boundary `plan → design` (§5).
2. **Record profile `engram.manufactured-record/0.1.0`** (`engram:manufactured-record@0.1.0`): a separate, append-only execution and quality ledger holding produced units (serials and lots), installed components, operation records, measurements, nonconformities, the persons who performed, measured, and decided (§4.2 `Person`), and their participations (§4.2 `Participation`), pinned to an exact definition version and snapshot digest, verified by a pure cross-profile binder (§9) with zero typed cross-profile edges.
3. **Computed projections** (never persisted in project sources per G0 invariant I-6): assembly characteristic rollups with direct-value override visibility (§6), parts + labour cost rollups (§6), EBOM / MBOM / as-built views without duplicating the bill of materials (§5.3), computed measurement verdicts (§7), and the eight traceability rules plus effectivity checking (§8).
4. **Read-only Design System (DS) boundary** (§10.1–§10.3) and **lot-based TDD implementation plan L1..L10** (§13).
5. **Persons.** The record profile carries the people behind execution and quality facts as a first-class `Person` type — operators, inspectors, approvers, and other actors — linked to `OperationRecord`, `Measurement`, and `Nonconformity` through first-class `Participation` rows — one row per (person, host record), so several people can take part in one record, in order (§4.2–§4.3). **Personal-data handling is a usage concern outside this ontology**: whether a given deployment masks or refuses personal data is decided and enforced on the deployment's side, not by this open-source software (owner direction 20/12/2026, §1.3).

### 1.2 Explicit Non-Goals

- **No CAD/BREP kernel, geometry tessellation, mesh storage, or kinematics solver.** Geometry bytes never enter the ontology; `Representation` stores metadata and SHA-256 digests only.
- **No 2D/3D renderer, WebGL/Three.js scene, layout engine, or manual HTML/PDF template inside engram.** Under G0 decision G2 (`spec/SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md:22`, verbatim): « Engram governs profiles, schemas, fixtures and migrations. The Design System retains and publishes the generic @sentropic/diagram-core executor, layout and rendering. Consumers pin profiles; no second diagram metamodel. »
- **No ERP/PLM/MES execution engine** (no inventory ledger, purchasing workflow, shop-floor scheduler, MRP netting, or accounting journal).
- **No Python** in any parser, converter, validator, test, or build step.
- **No modification to `src/model-schemas.ts`, `src/metamodel/`, or G0 contracts** for `0.1.0`. Both profiles conform strictly to `engram.data-model/0.1.0`.
- **No automatic promotion to `published`.** Both profiles start in `lifecycle: "draft"` in `registry/entries.v1.json`, mirroring `profiles/togaf/0.1.0/`.
- **No personal-data masking, refusal, or redaction rule inside engram.** The ontology carries persons (§4.2 `Person`); whether a deployment masks or refuses personal data is a matter of **use**, handled on the deployment's side, not of this open-source software (owner direction 20/12/2026, §1.3).

### 1.3 Owner Decisions (2026-12-19 and 2026-12-20, Verbatim Quotes)

No customer, insurer, or aircraft names appear in this specification. Factual owner statements guiding this specification:

- **Core manufactured object ontology (~20:0x):**
  > « Engram doit disposer dune ontologie parts / assemblage feature pour tout objet manufacturier - caractwristiques etc. L ontologie a t elle deja ete initiee cote engram ? »
- **Assembly characteristics, 2D/3D DS representation, assembly process, and costs (~20:1x, `OWNER-ADDENDUM-20h1x.md`):**
  > « L assemblage lui meme a ses caracteristiques propres herite ou pas en direct de ses composants. Et la representation d une ontologie d un objet manu doit etr en 2d ou 3d design system. Il faut aussi l ontologie de l assemblage et bien sur le prix des pieces et cout (chareg) des etapes d assemblage. »
- **Studio extraction, annotation, steps, and manual (earlier same day):**
  > « je veux que chaque piece fasse partie d'une ontologie engram ... chaque piece extractible zoomable avec ses metadonnées (vue du studio ontologique). possibilité d'annoter et de mettre en étapes les assemblage - une ontologie de montage sera un assemblage »
  > « le studio permettra de faire un manuel d'assemblage a partir de deux ontologies: les pieces, et la séquence d'instruction d'assemblage »
- **PLM-to-MES-to-QA placement and traceability (~21:2x and ~21:3x):**
  > « les caractéristiques et exigences relatives a la structure sont-ils dans la meme nomenclature ? (je pense PLM to MES to QA) »
  > « je ne sais pas si ce doit être avec mais j'imagine que c'est important de pouvoir tracer les choses, je en sais pas si ce doit être dans la meme nomenclature »
- **Binding architectural decision (2026-12-19):** **Option C "hybrid"** (corresponding to Option 3 in `DOSSIER-mfg-ontology-v3.md` §3):
  - One definition profile `engram.manufactured/0.1.0` holding a single nomenclature (`design`/`structure`, `plan` [routing + control plan], `cost`, `representation`; one-way boundary `plan → design`).
  - One separate append-only record profile `engram.manufactured-record/0.1.0` (produced units, serials/lots, installed components, operation records, measurements, nonconformities), pinned to an exact definition version and checked by a binder (pinned opaque identifiers, no typed cross-profile edge).
- **Ontology vs use — persons (owner direction 2026-12-20, verbatim):**
  > « tu confonds le logiciel libre et son emploi. L import export est fait pour l intelligence comprenant l intelligence des nom. Fais la part des choses entre l ontologie et son emploi »

  Meaning, recorded as the governing rule for this revision: the ontology must be able to carry everything, **including the names of operators, inspectors, approvers, and other people** — import/export exists for intelligence, including the intelligence of names. Whether a given deployment masks or refuses personal data is a matter of **use**, not of the open-source software. **Conductor decision (reversible):** the ontology carries persons; engram ships **no** masking/refusal rule; a deployment handles its personal data on its side. Implemented in §4.2 (`Person`, `Participation`), §4.3 (relations #9–#12), and §4.4.

### 1.4 Options Considered and Flip Criteria

| Option | Shape | Traceability mechanism | Estimated effort & reversibility | Status |
|---|---|---|---|---|
| **Option 1** | Single profile; partitions `design` ← `plan` ← `record` over shared occurrences | Typed intra-profile edges validated at load | 23 node types (16 definition + 7 record), 10 lots; single version across three authorities; `draft` removable | Not selected |
| **Option 2** | Three separate linked profiles (design, plan, record), line-to-line trace links | Two cross-profile binders (`design ← plan`, `plan ← record`) + line-origin rule | **12–13 lots** (3 profiles + 2 binders; per Carbon review §3/§4.1); highest reconciliation cost | Not selected |
| **Option C / 3 ("hybrid")** | Definition profile `engram.manufactured/0.1.0` (16 types) + append-only record profile `engram.manufactured-record/0.1.0` (7 types, incl. `Person` and `Participation` since 2026-12-20) | Typed intra-profile edges inside definition + binder (`record → definition`) + end-to-end trace test | 10 lots (L9–L10 deferrable without blocking L1–L8); removing record leaves definition untouched | **Selected (2026-12-19)** |
| *Native STEP AP242 (dropped)* | Mirror AP242 entities as native engram types | — | Retired from option set: AP242 does not natively cover full shop-floor MES execution, QIF-grade inspection results, or QA nonconformity workflows (§11) | Dropped |

**Key rationale and flip criterion (`CARBON-completion-mfg-v3.md` §3):**
- Creating serial `#0001` must never bump the revision of engineering design or routing. Separating the immutable, append-only record ledger matches both domain lifecycle asymmetry and G0 pin semantics.
- Inside `engram.manufactured/0.1.0`, `design` and `plan` cross-reference densely (`actsOn`, `consumes`, `actsOnInterface`, `verifies`); keeping them in one profile avoids maintaining duplicate BOM trees. Distinct engineering vs methods ownership can be managed via separate source modules / `CODEOWNERS` inside the same snapshot.
- **What would trigger splitting `plan` later (toward Option 2):** (a) **asynchronous release cadences** — publishing routing revision v1.4 against frozen design v1.0 without cutting a combined definition snapshot — or (b) deep factory BOM restructuring that cannot be expressed as a step-grouped projection over `design` occurrences (§5.3).

### 1.5 Reused Engram Mechanisms

| Concern | Existing mechanism (`[FACT]`) |
|---|---|
| Profile schema & validator | `engram.data-model/0.1.0` (`src/model-schemas.ts:13-287`, `src/ontology-profile.ts:335-385`) |
| Profile pack layout & loader pattern | `profiles/togaf/0.1.0/{profile.yaml,semantics.json,discovery.json,manifest.json,README.md}` and `src/togaf/{assets,diagnostics,policy,registry,release,verify}.ts` |
| Partition declaration convention | `profiles/fragrance/0.1.0/semantics.json` (`partitions` map) |
| Canonical bundle & digest verification | `bundleProfileCanonical`, `verifyProfileBundle`, `PROFILE_BUNDLE_SCHEMA_0_1_0` (`src/profile-bundle.ts`) |
| Exact version & registry resolution | `parseFormatVersion` (`src/sheet-ontology/format-version.ts`), `buildProfileVersionIndex` (`src/profile-version-index.ts`), `registry/entries.v1.json` (`sentropic.registry-package/v1`, `sentropic.registry-entry/v1`) |
| Admission verdict separation | `checkAdmission`, `checkProfilePayloadCoherence`, `projectProfileAdmissionEntry` (`src/ontology-guardian/admission.ts`), pattern of `src/togaf/registry.ts:64-71, 77-86` |
| Coverage triplet | `complete \| partial \| unknown` (`src/togaf/coverage.ts:7`) |
| Cross-profile binder pattern | Opaque pinned identifiers verified by a pure binder (reused from `DESIGN-manufactured-object-ontology.md` §5.1, avoiding G0 S-4 `endpoint-without-join`) |
| G0 invariants obeyed | I-6 ("No direct graph writes: graph.json and derived ontology artifacts are never the direct write target; writes go to project-owned sources through the patch flow.", `spec/SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md:79`), I-9 ("No second diagram metamodel: diagram-core types remain the single shape; the guardian references both admitted profile shapes through explicit, versioned adapters and invents no third shape.", `:82`), I-12 ("New identifiers are language-neutral; persisted values in another language remain readable under explicit mappings and are never rewritten in place.", `:85`), S-4 (`endpoint-without-join`, `:460`, `:474`, `Q-G0-3` `:1390`) |
| View-mechanism boundary | `spec/SPEC_ENGRAM_PROFILE_VIEW_MECHANISM.md` (§0.1, §0.3): view grammar is metamodel-owned, domain views belong to domain ontologies, and DS folds, lays out, and renders (`engram.data-model/0.1.0` `PROFILE_SCHEMA` declares no `views` key, `src/model-schemas.ts:268`; `metamodel_version` cannot be combined with `data_model`, `src/ontology-profile.ts:338`) |
| Tabular & workbook adapters (L7) | `src/table-adapter/`, `src/sheet-ontology/` (`engram.sheet-diagram/0.2.0`) |
| Studio / DS contracts | `spec/SPEC_ONTOLOGY_STUDIO_DATA_PORT_CONTRACT.md`, `spec/SPEC_ONTOLOGY_DIAGRAM_VIEW_SCHEMA_V2.md`, `src/studio-scene.ts`, `spec/SPEC_STUDIO_DS_BRIDGE_CONTRACT.md` |

### 1.6 Divergences from `DESIGN-manufactured-object-ontology.md`

The owner's decision adopts the hybrid dossier model while **reusing** the Helium design note's cross-profile binder mechanism (for `manufactured-record → manufactured` only). Explicit divergences:

| Topic | Helium design note (`DESIGN-manufactured-object-ontology.md`) | This specification (owner option C "hybrid") |
|---|---|---|
| Profile split | Two definition profiles (`engram.mfg`, `engram.assembly`) joined by binder | One definition profile (`engram.manufactured/0.1.0`) for design + plan + cost + representation; binder reserved for `engram.manufactured-record/0.1.0 → engram.manufactured/0.1.0` |
| Profile IDs | `mfg`, `assembly` | `manufactured`, `manufactured-record` |
| Requirements, measurements, serials | Not typed; free `checkpointJson` on `AssemblyStep` | Typed `Requirement`, `ProducedUnit`, `InstalledComponent`, `OperationRecord`, `Measurement`, `Nonconformity`, `Person`, `Participation` with §8 rules |
| Characteristic subjects | `item`, `bom-line`, `occurrence`, `feature`, `joint` | Same five plus `operation` (six subjects) |
| Variants & alternates | `VariantGroup`, `VariantMember`, `OptionConstraint`, `AlternateLink` | `Configuration` + `selects` + `BomLine.selection`/`alternativeGroup`/`isDefaultChoice` (simpler; richer constraint algebra can derive in a later profile if needed) |
| Units, currency, prices | Dedicated `UnitDef`, `FxRate`, `PriceEntry`, `SupplierOffer` row types; `decimal(38,10)` / `(18,4)` | UCUM unit codes and ISO 4217 currency codes as attributes; `Offer` and `CostBasis` (exact decimal arithmetic retained in compute layer) |
| Read contract | Additive `engram.mfg-render-contract/0.1.0` | Proposed read-only addendum `manufactured-read-v1` to `SPEC_STUDIO_DS_BRIDGE_CONTRACT.md` (§10.1) |
| Lot numbering | Lots 0–9 | Lots L1–L10 (§13) |

---

## 2. `engram.data-model/0.1.0` Constraints Driving Both Profiles

Every normative declaration in §3 and §4 is shaped directly by verified rules in `src/model-schemas.ts` (`[FACT]`):

1. **Format and exact version (`src/model-schemas.ts:13, 31-37`):** `data_model.format` is `"engram.data-model/0.1.0"`, and `version` must be the exact string `"0.1.0"` (no ranges, tags, or suffixes).
2. **Closed `LogicalType` set (`src/model-schemas.ts:44-51, 69-70, 74-95`):** Allowed attribute types are `string` (`minLength?`, `maxLength?`), `text` (`minLength?`, `maxLength?`), `boolean`, `date`, `int`, `bigint`, `timestamptz`, `uuid`, `json`, `decimal` (`precision` integer `1..38`, `scale` integer `0..precision`, lines `88-93`), and `{ enumRef }`. The `LogicalType` union accepted by `validateLogicalType` (`src/model-schemas.ts:44-51, 74-95`) has no `quantity`, `struct`, or `array` kind — `NativeScalarSchema` (`src/model-schemas.ts:5-11`) declares `quantity` (`:8`) and `struct` (`:11`) for other consumers, but `validateLogicalType` refuses them (`:79`, "kind ... is not allowed").
   - Numeric values with units are stored as `decimal` + `unit` (`string`, UCUM code).
   - Structured payloads (`placement`, `measurementRefs`) use `json`, strictly validated by profile code.
3. **Reserved keys (`src/model-schemas.ts:72`):** Attribute, enum, and map keys must never be `__proto__`, `prototype`, `constructor`, `sourcePath`, `profile_hash`, or `bound_source_path`.
4. **Single `source` and single `target` type per relation (`src/model-schemas.ts:170-176`, error at `:174`):** `validateModelFkEdges` rejects any `relation_types.<id>` whose `source` or `target` lists more than one node type. Consequently:
   - `Part` and `Assembly` are unified into one `Item` node type discriminated by `itemKind` (so switching a bought part to a detailed assembly later preserves all foreign keys).
   - Polymorphic subject links are declared as **separate uniquely named relations** (six `about*` relations for `Characteristic`, six `requirementAbout*` relations for `Requirement`, four `annotates*` relations for `Annotation`, three `represents*` relations for `Representation`). A single relation name cannot be shared between `Characteristic` and `Requirement` because `source` admits one node type only.
5. **FK-backed relations (`src/model-schemas.ts:177-195`):**
   - Must NOT declare `attributes`, `key`, `unique`, or `endpoints` (`:188`).
   - `cardinality.out` must be `{ min: 0, max: 1 }` when the FK field is nullable, or `{ min: 1, max: 1 }` when non-nullable (`:193`).
   - `cardinality.in` must be `{ min: 0, max: 1 }` when the local FK fields cover a declared `key` or `unique` tuple, or `{ min: 0, max: "many" }` otherwise (`:194`). *(Correction over `DOSSIER-mfg-ontology-v2.md` §A.3: `stepOf` must declare `in: { min: 0, max: "many" }` in `profile.yaml`; the rule "each `AssemblyPlan` has at least one `Operation`" is enforced in `src/manufactured/process.ts`.)*
6. **Join-table (attributed M:N) relations (`src/model-schemas.ts:198-223`):**
   - Declare `attributes`, `key`, optional `unique`, and `endpoints: { source: { fields, targetFields }, target: { fields, targetFields } }`.
   - Endpoint `fields` on the relation row must be **non-nullable** (`nonNull = true` at `:210`); `targetFields` must match a target primary key or **non-nullable** `unique` tuple (`src/model-schemas.ts:164-165`).
7. **Nullable columns in `unique` tuples:** `validateModelKeys` permits nullable attributes in `unique` (`src/model-schemas.ts:146`), while `validateFieldPair` excludes such tuples as FK targets (`src/model-schemas.ts:164`). For conditional uniqueness (e.g., `(resolvedSubject, defId)` across six nullable subject FKs, `ProducedUnit` serial vs lot, `InstalledComponent` occurrence vs bulk line), `key: [id]` is declared in YAML and conditional uniqueness is enforced in the profile validator so unrelated rows with `null` columns never collide.
8. **Decimal representation in JSON/YAML rows:** All `decimal` values serialize as exact canonical base-10 strings (no IEEE-754 binary float drift) and are computed via BigInt-scaled arithmetic (§6.1).
9. **Core enums must include maintenance verbs now:** G0 states S-1 ("A child may add types and relations and narrow constraints.", `spec/SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md:457`) and S-2 ("A child may not remove a parent type, widen a cardinality, or redeclare an attribute.", `:458`). Neither rule mentions enumerations verbatim; **`[JUDGMENT]`** treating a `data_model.enums` domain as a constraint means derived profiles may narrow an enum only to a declared subset of the parent's values and must not widen it (§10.4). Therefore the maintenance verbs are declared directly in `0.1.0` across these three enums: `operationKind` includes `remove` and `inspect` (`install, remove, inspect, adjust, test, other`), `occurrenceRole` includes `remove` and `inspect` (`install, remove, inspect`), and `interfaceEffect` includes `break` and `check` (`make, break, check`).

---

## 3. Definition Profile: `engram.manufactured/0.1.0`

Pack layout (mirroring `profiles/togaf/0.1.0/`):

```text
profiles/manufactured/0.1.0/
  profile.yaml       # native engram.data-model/0.1.0 declaration (16 node types, 47 relations)
  semantics.json     # schema: "engram.manufactured-semantics/0.1.0", partitions, policies, pin
  discovery.json     # schema: "studio.discovery-profile/1"
  manifest.json      # engram.profile-bundle/0.1.0 hashes, nativePin, bundleDigest
  README.md          # human authoring note & attribution
```

Profile header fields: `id: manufactured`, `version: "0.1.0"`, `default_language: en`, `data_model.format: engram.data-model/0.1.0`, `citation_policy: { minimum_granularity: file, require_source_file: true }`, `evidence_policy: { require_evidence_refs: true, min_refs: 1 }`, `hardening: { statuses: [candidate, validated, reference, rejected, superseded], default_status: candidate }`.

### 3.1 Architecture Overview

```mermaid
flowchart LR
  subgraph DEF["engram.manufactured/0.1.0 (Definition Profile — 16 types)"]
    subgraph DESIGN["partition: design (8 types)"]
      ITEM["Item"]
      BOM["BomLine"]
      OCC["Occurrence"]
      FEAT["Feature"]
      CFG["Configuration"]
      IFACE["Interface"]
      CDEF["CharacteristicDef"]
      REQ["Requirement"]
    end
    subgraph PLAN["partition: plan (4 types)"]
      AP["AssemblyPlan"]
      OP["Operation"]
      WC["WorkCentre"]
      ANN["Annotation"]
    end
    subgraph COST["partition: cost (3 types)"]
      CHAR["Characteristic"]
      OFF["Offer"]
      CB["CostBasis"]
    end
    subgraph REPR["partition: representation (1 type)"]
      REP["Representation"]
    end
  end

  subgraph REC["engram.manufactured-record/0.1.0 (Append-Only Record — 7 types)"]
    PU["ProducedUnit"]
    IC["InstalledComponent"]
    OPR["OperationRecord"]
    MEAS["Measurement"]
    NC["Nonconformity"]
    PER["Person"]
    PART["Participation"]
  end

  BOM --> ITEM
  OCC --> BOM
  FEAT --> ITEM
  CFG --> ITEM
  CFG -->|"selects"| BOM
  IFACE --> ITEM
  IFACE --> OCC
  IFACE -.-> FEAT
  IFACE -.-> BOM
  REQ --> CDEF
  REQ -->|"requirementAboutItem"| ITEM
  REQ -.->|"requirementAboutOperation"| OP
  AP --> ITEM
  AP -.-> CFG
  OP --> AP
  OP -.-> WC
  OP -->|"actsOn / consumes / actsOnInterface"| OCC
  OP -->|"usesTool / yields"| ITEM
  OP -->|"verifies"| REQ
  ANN -->|"annotatesOperation"| OP
  ANN -->|"annotatesOccurrence"| OCC
  ANN -->|"annotatesItem"| ITEM
  ANN -->|"annotatesFeature"| FEAT
  CHAR --> CDEF
  CHAR -->|"aboutItem"| ITEM
  CHAR -.->|"aboutOperation"| OP
  OFF --> ITEM
  CB -.-> CFG
  REP --> ITEM
  REP --> OCC
  REP --> OP

  IC --> PU
  OPR --> PU
  MEAS --> OPR
  MEAS --> PU
  MEAS -.->|"supersedes"| MEAS
  NC --> PU
  NC -.->|"reverifiedBy"| MEAS
  PART -->|"participatesInOperation"| OPR
  PART -->|"participatesInMeasurement"| MEAS
  PART -->|"participatesInNonconformity"| NC
  PART -->|"ofPerson"| PER

  REC ==>|"opaque *Ref IDs + definitionSnapshotRef (binder-verified, no typed FK)"| DEF
```

*Diagram scope note:* Partial rendering for readability. `Requirement` and `Characteristic` each declare 5 design-side subject FKs (`*Item`, `*BomLine`, `*Occurrence`, `*Feature`, `*Interface`) plus 1 isolated process FK (`*Operation`), for 6 `requirementAbout*` and 6 `about*` relations total; only `*Item` and `*Operation` are drawn above. All four `annotates*` edges are shown. See §3.4 for the complete 47-relation table.

### 3.2 Shared Enums (`data_model.enums` in `engram.manufactured/0.1.0`)

| Enum name | Allowed values |
|---|---|
| `itemKind` | `part`, `assembly`, `material`, `consumable`, `tool` |
| `makeOrBuy` | `make`, `buy`, `make-or-buy`, `unknown` |
| `bomSelection` | `required`, `optional`, `one-of` |
| `lineScope` | `design`, `manufacturing-only` |
| `featureKind` | `form`, `function` |
| `joinMode` | `screw`, `stud-interlock`, `snap-fit`, `press-fit`, `magnet`, `adhesive`, `solder`, `plug`, `axle`, `other` |
| `mobility` | `fixed`, `revolute`, `prismatic`, `free` |
| `valueKind` | `quantity`, `text`, `enum`, `money` |
| `rollupRule` | `sum`, `max`, `min`, `custom`, `none` |
| `rollupBasis` | `installed`, `procured`, `per-item`, `none` |
| `charBasis` | `designed`, `supplier-declared` |
| `valueStatus` | `known`, `unverified`, `unknown`, `N-A` |
| `criticality` | `critical`, `major`, `minor`, `informative` |
| `verificationMethod` | `control-plan`, `calculation`, `incoming-inspection`, `none` |
| `workCentreKind` | `enterprise`, `site`, `area`, `work-center`, `production-line`, `process-cell`, `work-unit`, `work-cell`, `other` |
| `operationKind` | `install`, `remove`, `inspect`, `adjust`, `test`, `other` |
| `occurrenceRole` | `install`, `remove`, `inspect` |
| `interfaceEffect` | `make`, `break`, `check` |
| `annotationKind` | `note`, `warning`, `caution`, `callout` |
| `quantityBasis` | `installed`, `procured` |
| `offerPolicy` | `preferred`, `lowest-unit-price`, `envelope` |
| `repDim` | `2d`, `3d` |
| `repRole` | `geometry`, `drawing`, `exploded`, `thumbnail` |

*Shorthand in §3.3 and §4.2:* `str` = `{ kind: string, minLength: 1 }`; `dec(p,s)` = `{ kind: decimal, precision: p, scale: s }`. Attributes marked `?` have `nullable: true`; all others have `nullable: false`. Every node type has `id: str` (non-null primary key component `[id]`).

### 3.3 Node Types (16)

#### Partition `design` (8 types)

| Node type | `key` / `unique` | Attributes (`name: type`, `?` = nullable) | Validator rules beyond schema |
|---|---|---|---|
| `Item` | `key: [id]`; `unique: [[partNumber, revision]]` | `id: str`, `label: str`, `partNumber: str`, `revision: str`, `itemKind: enum(itemKind)`, `makeOrBuy: enum(makeOrBuy)` | Continuity across revisions is carried by `partNumber`. Changing a bought `part` to `assembly` later keeps its `id` and FKs valid. |
| `BomLine` | `key: [id]`; `unique: [[parentItemId, findNumber]]` | `id: str`, `parentItemId: str`, `componentItemId: str`, `findNumber: str`, `quantity: dec(38,10)`, `unit: str`, `procuredQuantity?: dec(38,10)`, `selection: enum(bomSelection)`, `alternativeGroup?: str`, `isDefaultChoice: boolean`, `lineScope: enum(lineScope)`, `effectiveFrom?: date`, `effectiveTo?: date` | `parentItemId` must reference an `Item` with `itemKind = "assembly"`. `quantity > 0`; if present, `procuredQuantity >= 0`. `alternativeGroup` required iff `selection = "one-of"`; at most one `isDefaultChoice = true` per `(parentItemId, alternativeGroup)`. If both effectivity dates present, `effectiveFrom <= effectiveTo` (`mfg-effectivity-range-invalid`). BOM graph must be acyclic (`mfg-bom-cycle`). `unit` is a UCUM code. |
| `Occurrence` | `key: [id]`; `unique: [[bomLineId, index]]` | `id: str`, `bomLineId: str`, `index: int`, `label: str`, `placement?: json` | `index >= 1`. When parent `BomLine.unit` is discrete count (`"1"` / UCUM `"{each}"`), occurrence count `<= BomLine.quantity` (`mfg-occurrence-overflow`). `placement`, when non-null, obeys §10.2 fixed schema (`mfg-placement-invalid`). Optional for bulk consumables. |
| `Feature` | `key: [id]`; `unique: [[itemId, code]]` | `id: str`, `itemId: str`, `code: str`, `featureKind: enum(featureKind)`, `featureClass: str`, `label: str` | `featureClass` is domain-extensible (e.g., `magnet-pocket`, `output-shaft`, `mounting-hole`). |
| `Configuration` | `key: [id]`; `unique: [[rootItemId, label]]` | `id: str`, `rootItemId: str`, `label: str`, `description?: text` | `rootItemId` must reference an `Item` with `itemKind = "assembly"`. Selected lines come from join relation `selects`; at most one line selected per `(parentItemId, alternativeGroup)` (`mfg-config-conflict`). |
| `Interface` | `key: [id]` | `id: str`, `assemblyItemId: str`, `aOccurrenceId: str`, `bOccurrenceId: str`, `aFeatureId?: str`, `bFeatureId?: str`, `joinMode: enum(joinMode)`, `mobility: enum(mobility)`, `fastenerLineId?: str` | `assemblyItemId` must have `itemKind = "assembly"`. Both `aOccurrenceId` and `bOccurrenceId` must belong to the same `assemblyItemId` scope (`mfg-interface-scope-invalid`), with `aOccurrenceId != bOccurrenceId`. If `aFeatureId`/`bFeatureId` set, each must belong to the corresponding occurrence's `componentItemId`. |
| `CharacteristicDef` | `key: [id]` | `id: str`, `label: str`, `valueKind: enum(valueKind)`, `dimension?: str`, `canonicalUnit?: str`, `rollupRule: enum(rollupRule)`, `rollupBasis: enum(rollupBasis)`, `customRuleId?: str` | Shared dictionary for `Requirement`, `Characteristic`, and (by pinned ref) `Measurement`. `canonicalUnit` (UCUM) required when `valueKind = "quantity"`. `customRuleId` required iff `rollupRule = "custom"`, pointing to a deterministic registered rule in `semantics.json`. Zero outgoing FKs. |
| `Requirement` | `key: [id]` *(validator enforces unique `(subjectType, subjectId, defId, authority)`)* | `id: str`, `defId: str`, `nominal?: dec(38,10)`, `lowerLimit?: dec(38,10)`, `upperLimit?: dec(38,10)`, `unit?: str`, `criticality: enum(criticality)`, `verificationMethod: enum(verificationMethod)`, `authority: str`, `sourceRef: str`, `itemId?: str`, `bomLineId?: str`, `occurrenceId?: str`, `featureId?: str`, `interfaceId?: str`, `operationId?: str` | **Exact one** of the six subject FKs must be non-null (`mfg-subject-arity`). If `defId.valueKind` is `"quantity"` or `"money"`, `unit` is required (UCUM code for `quantity`, ISO 4217 code for `money`) and dimension-compatible with `defId.canonicalUnit` for `quantity` (`mfg-unit-mismatch`), and at least one of `nominal`, `lowerLimit`, `upperLimit` is set; if both limits set, `lowerLimit <= upperLimit`. Attribute (pass/fail) requirements omit `nominal`/`lowerLimit`/`upperLimit`/`unit` (when `defId.valueKind` is `enum` or `text`, or via a dedicated pass/fail definition). In `0.1.0`, only `verificationMethod = "calculation"` exempts a `critical`/`major` `Requirement` from T3 (`verifies` edge required); `sourceRef` cites the calculation basis. See §5.2 regarding `operationId`. |

#### Partition `plan` (4 types)

| Node type | `key` / `unique` | Attributes (`name: type`, `?` = nullable) | Validator rules beyond schema |
|---|---|---|---|
| `AssemblyPlan` | `key: [id]`; `unique: [[assemblyItemId, label]]` | `id: str`, `assemblyItemId: str`, `configurationId?: str`, `label: str` | `assemblyItemId` must have `itemKind = "assembly"`. Multiple plans allowed per assembly (assembly, removal, repair). If `configurationId` set, its `rootItemId` must match `assemblyItemId`. Validator requires `>= 1` `Operation` referencing this plan. |
| `Operation` | `key: [id]`; `unique: [[planId, sequence]]` | `id: str`, `planId: str`, `sequence: int`, `operationKind: enum(operationKind)`, `label: str`, `instruction: text`, `durationMinutes?: dec(18,4)`, `operators: int`, `skill?: str`, `workCentreId?: str`, `yieldsItemId?: str` | `sequence >= 1` defines the **total order** for manual pagination; any `precedes` edge contradicting `sequence` refuses (`mfg-precedence-order-conflict`). `operators >= 1`; `durationMinutes >= 0`. Every occurrence targeted by `actsOn` must belong to the plan's assembly scope. |
| `WorkCentre` | `key: [id]` | `id: str`, `label: str`, `kind: enum(workCentreKind)`, `parentWorkCentreId?: str` | Optional self-FK `parentWorkCentreId` models site/area/work-center/work-unit hierarchy (acyclic). |
| `Annotation` | `key: [id]` | `id: str`, `kind: enum(annotationKind)`, `text: text`, `operationId?: str`, `occurrenceId?: str`, `itemId?: str`, `featureId?: str` | **At least one** of the four target FKs must be non-null (`mfg-annotation-target-missing`). Written through engram's patch flow like any sourced fact. |

#### Partition `cost` (3 types)

| Node type | `key` / `unique` | Attributes (`name: type`, `?` = nullable) | Validator rules beyond schema |
|---|---|---|---|
| `Characteristic` | `key: [id]` *(validator enforces unique `(subjectType, subjectId, defId)`)* | `id: str`, `defId: str`, `basis: enum(charBasis)`, `itemId?: str`, `bomLineId?: str`, `occurrenceId?: str`, `featureId?: str`, `interfaceId?: str`, `operationId?: str`, `value?: dec(38,10)`, `valueMax?: dec(38,10)`, `unit?: str`, `valueText?: text`, `status: enum(valueStatus)`, `asOfDate?: date` | **Direct sourced values only** — derived values are never stored here (G0 I-6; §6.2). Tolerance fields (`tolPlus`/`tolMinus`) were **removed in v3**: requested tolerance belongs on `Requirement`; declared dispersion uses `[value, valueMax]`. **Exact one** of the six subject FKs must be non-null (`mfg-subject-arity`). If `value` and `valueMax` are set, `value <= valueMax`. `unit` must match `defId.canonicalUnit` dimension (`mfg-unit-mismatch`). See §5.2 regarding `operationId`. |
| `Offer` | `key: [id]`; `unique: [[itemId, supplier, packQuantity, asOfDate]]` | `id: str`, `itemId: str`, `supplier: str`, `price?: dec(18,4)`, `priceMax?: dec(18,4)`, `currency: str`, `packQuantity: dec(38,10)`, `asOfDate: date`, `sourceRef: str`, `status: enum(valueStatus)`, `isPreferred: boolean` | `currency` is ISO 4217 (3 uppercase ASCII letters). `packQuantity > 0`. At most one `isPreferred = true` per `itemId`. `price = null` permitted when `status = "unknown"` or `"unverified"`. If `priceMax` set, `price <= priceMax`. External URLs are reference metadata only, never fetched. |
| `CostBasis` | `key: [id]` | `id: str`, `configurationId?: str`, `currency: str`, `asOfDate: date`, `laborRatePerHour?: dec(18,4)`, `quantityBasis: enum(quantityBasis)`, `offerPolicy: enum(offerPolicy)`, `fxSourceRef?: str`, `fxRatesJson?: json` | `currency` is ISO 4217. `laborRatePerHour = null` reports labour in time only. `fxRatesJson`, when present, maps `"<SRC>-><DST>"` to `{ rate: "<decimal>", asOfDate: "YYYY-MM-DD", sourceRef: "..." }` for deterministic cross-currency conversion (never implicit FX). |

#### Partition `representation` (1 type)

| Node type | `key` / `unique` | Attributes (`name: type`, `?` = nullable) | Validator rules beyond schema |
|---|---|---|---|
| `Representation` | `key: [id]` | `id: str`, `dim: enum(repDim)`, `role: enum(repRole)`, `mediaType: str`, `sourceRef: str`, `sha256: str`, `lengthUnit?: str`, `cadSourceRef?: str`, `itemId?: str`, `occurrenceId?: str`, `operationId?: str` | **Exact one** of `itemId`, `occurrenceId`, `operationId` must be non-null (`mfg-subject-arity`). `sha256` is 64 lowercase hex characters; digest mismatch refuses in the read contract (§10.1). **Never embeds geometry bytes.** `sourceRef` is a relative logical ref, never an identity. |

### 3.4 Relation Types in `engram.manufactured/0.1.0` (47 Total: 40 FK-Backed + 7 Join-Table)

Every relation below declares **exact one** `source` type and **exact one** `target` type (`src/model-schemas.ts:174`).

#### FK-backed relations (40)

| # | Relation ID | Source (`field`) → Target (`id`) | `out` | `in` |
|---|---|---|---|---|
| 1 | `lineOf` | `BomLine.parentItemId → Item` | 1..1 | 0..many |
| 2 | `component` | `BomLine.componentItemId → Item` | 1..1 | 0..many |
| 3 | `occurrenceOf` | `Occurrence.bomLineId → BomLine` | 1..1 | 0..many |
| 4 | `featureOf` | `Feature.itemId → Item` | 1..1 | 0..many |
| 5 | `configOf` | `Configuration.rootItemId → Item` | 1..1 | 0..many |
| 6 | `interfaceOf` | `Interface.assemblyItemId → Item` | 1..1 | 0..many |
| 7 | `joinsA` | `Interface.aOccurrenceId → Occurrence` | 1..1 | 0..many |
| 8 | `joinsB` | `Interface.bOccurrenceId → Occurrence` | 1..1 | 0..many |
| 9 | `viaA` | `Interface.aFeatureId → Feature` | 0..1 | 0..many |
| 10 | `viaB` | `Interface.bFeatureId → Feature` | 0..1 | 0..many |
| 11 | `fastenedBy` | `Interface.fastenerLineId → BomLine` | 0..1 | 0..many |
| 12 | `quantifies` | `Requirement.defId → CharacteristicDef` | 1..1 | 0..many |
| 13 | `requirementAboutItem` | `Requirement.itemId → Item` | 0..1 | 0..many |
| 14 | `requirementAboutBomLine` | `Requirement.bomLineId → BomLine` | 0..1 | 0..many |
| 15 | `requirementAboutOccurrence` | `Requirement.occurrenceId → Occurrence` | 0..1 | 0..many |
| 16 | `requirementAboutFeature` | `Requirement.featureId → Feature` | 0..1 | 0..many |
| 17 | `requirementAboutInterface` | `Requirement.interfaceId → Interface` | 0..1 | 0..many |
| 18 | `requirementAboutOperation` | `Requirement.operationId → Operation` | 0..1 | 0..many |
| 19 | `planOf` | `AssemblyPlan.assemblyItemId → Item` | 1..1 | 0..many |
| 20 | `planFor` | `AssemblyPlan.configurationId → Configuration` | 0..1 | 0..many |
| 21 | `stepOf` | `Operation.planId → AssemblyPlan` | 1..1 | 0..many |
| 22 | `atWorkCentre` | `Operation.workCentreId → WorkCentre` | 0..1 | 0..many |
| 23 | `yields` | `Operation.yieldsItemId → Item` | 0..1 | 0..many |
| 24 | `parentWorkCentre` | `WorkCentre.parentWorkCentreId → WorkCentre` | 0..1 | 0..many |
| 25 | `annotatesOperation` | `Annotation.operationId → Operation` | 0..1 | 0..many |
| 26 | `annotatesOccurrence` | `Annotation.occurrenceId → Occurrence` | 0..1 | 0..many |
| 27 | `annotatesItem` | `Annotation.itemId → Item` | 0..1 | 0..many |
| 28 | `annotatesFeature` | `Annotation.featureId → Feature` | 0..1 | 0..many |
| 29 | `defines` | `Characteristic.defId → CharacteristicDef` | 1..1 | 0..many |
| 30 | `aboutItem` | `Characteristic.itemId → Item` | 0..1 | 0..many |
| 31 | `aboutBomLine` | `Characteristic.bomLineId → BomLine` | 0..1 | 0..many |
| 32 | `aboutOccurrence` | `Characteristic.occurrenceId → Occurrence` | 0..1 | 0..many |
| 33 | `aboutFeature` | `Characteristic.featureId → Feature` | 0..1 | 0..many |
| 34 | `aboutInterface` | `Characteristic.interfaceId → Interface` | 0..1 | 0..many |
| 35 | `aboutOperation` | `Characteristic.operationId → Operation` | 0..1 | 0..many |
| 36 | `offerFor` | `Offer.itemId → Item` | 1..1 | 0..many |
| 37 | `costFor` | `CostBasis.configurationId → Configuration` | 0..1 | 0..many |
| 38 | `representsItem` | `Representation.itemId → Item` | 0..1 | 0..many |
| 39 | `representsOccurrence` | `Representation.occurrenceId → Occurrence` | 0..1 | 0..many |
| 40 | `representsOperation` | `Representation.operationId → Operation` | 0..1 | 0..many |

*Design note on the six `about*` relations (Carbon correction #3):* Relations #30–#35 (`aboutItem`, `aboutBomLine`, `aboutOccurrence`, `aboutFeature`, `aboutInterface`, `aboutOperation`) attach a `Characteristic` to exactly one of the six subject types. Because `src/model-schemas.ts:174` binds each relation ID to a single source type, `Requirement` declares its parallel six typed relations #13–#18 (`requirementAboutItem`..`requirementAboutOperation`), also with exact-1 arity invariant enforced by the validator.

#### Join-table relations (7)

All seven declare `key: [src, dst]`, `endpoints: { source: { fields: [src], targetFields: [id] }, target: { fields: [dst], targetFields: [id] } }`, non-null `src: str` and `dst: str`, and `cardinality: { out: { min: 0, max: "many" }, in: { min: 0, max: "many" } }`.

| # | Relation ID | Source → Target | Extra attributes | Validator rules |
|---|---|---|---|---|
| 41 | `selects` | `Configuration → BomLine` | — | Selected line must be reachable from `Configuration.rootItemId`; at most one line per `alternativeGroup`. |
| 42 | `precedes` | `Operation → Operation` | — | Both operations share the same `planId`; DAG is acyclic; `src.sequence < dst.sequence`. |
| 43 | `actsOn` | `Operation → Occurrence` | `role: enum(occurrenceRole)` | Target occurrence belongs to the plan's assembly scope. |
| 44 | `consumes` | `Operation → BomLine` | `quantity: dec(38,10)` | `quantity > 0`. Targets bulk/consumable lines without occurrences or sub-assembly usage. |
| 45 | `actsOnInterface` | `Operation → Interface` | `effect: enum(interfaceEffect)` | `effect` = `make \| break \| check` (replaces v1's `realizes`). |
| 46 | `usesTool` | `Operation → Item` | — | Target `Item` must have `itemKind = "tool"`. |
| 47 | `verifies` | `Operation → Requirement` | — | Defines the control plan pairs `(operation, requirement)`. |

### 3.5 Identity Rules

1. Every `id` is opaque and language-neutral (`^[A-Za-z][A-Za-z0-9._:-]{0,127}$`, G0 I-12). A path, URL, filename (`.stl`, `.step`), title, `findNumber`, or `sequence` is never an `id`.
2. A new engineering revision creates a new `Item` row; `partNumber` carries continuity across revisions.
3. Promoting a bought `part` (modeled as a leaf) to an expanded `assembly` changes `itemKind` only — zero broken FKs.
4. `BomLine` parent-child edges form a DAG (reusable sub-assemblies allowed, cycles refused).
5. Every sourced fact carries a file-level citation and at least one evidence reference (`citation_policy`, `evidence_policy`).
6. `Operation.sequence` defines the total order of a plan; `precedes` expresses partial-order dependencies and must never contradict `sequence`.

---

## 4. Record Profile: `engram.manufactured-record/0.1.0`

Pack layout:

```text
profiles/manufactured-record/0.1.0/
  profile.yaml       # native engram.data-model/0.1.0 declaration (7 node types, 12 relations)
  semantics.json     # schema: "engram.manufactured-record-semantics/0.1.0", definitionPin, rules
  manifest.json      # engram.profile-bundle/0.1.0 hashes, nativePin, bundleDigest
  README.md          # binder usage, append-only rule, ontology-vs-use note on persons
```

Profile header: `id: manufactured-record`, `version: "0.1.0"`, `default_language: en`, `data_model.format: engram.data-model/0.1.0`, `citation_policy`, `evidence_policy`, and `hardening` identical to §3. **Zero typed cross-profile foreign keys.** Every field ending in `Ref` that targets `engram.manufactured/0.1.0` is an opaque `str` verified solely by the binder (§9).

### 4.1 Shared Enums (`data_model.enums` in `engram.manufactured-record/0.1.0`)

| Enum name | Allowed values |
|---|---|
| `statedVerdict` | `conforming`, `nonconforming` |
| `disposition` | `pending`, `use-as-is`, `rework`, `repair`, `scrap`, `return` |

### 4.2 Node Types (7 — Incorporating All Six Carbon v3 Review Corrections)

| Node type | `key` / Conditional uniqueness | Attributes (`name: type`, `?` = nullable) | Validator & Carbon correction notes |
|---|---|---|---|
| `ProducedUnit` | `key: [id]`; validator unique `(definitionSnapshotRef, itemRef, serialNumber)` when serialized, or `(definitionSnapshotRef, itemRef, lotNumber)` when lot-tracked | `id: str`, `definitionSnapshotRef: str`, `itemRef: str`, `configurationRef?: str`, `serialNumber?: str`, `lotNumber?: str`, `quantity: dec(38,10)`, `unit: str`, `builtAt: date` | **Carbon correction #1:** `definitionSnapshotRef` pins the immutable definition version/digest (`<profile>@<version>#sha256=<digest>` or dataset snapshot digest) so traceability resolves deterministically across revisions. `configurationRef` is nullable so variant-less items require no dummy `Configuration` row; when `null`, non-optional and `isDefaultChoice = true` `BomLine`s of `itemRef` are in scope. **Exact one** of `serialNumber` or `lotNumber` must be non-null; when serialized, `quantity` must equal `1`. `quantity > 0`. |
| `InstalledComponent` | `key: [id]`; validator unique `(parentUnitId, occurrenceRef, componentUnitId)` when `occurrenceRef != null` *(takes priority when both refs are set)*, else `(parentUnitId, bomLineRef, componentUnitId)` | `id: str`, `parentUnitId: str`, `occurrenceRef?: str`, `bomLineRef?: str`, `componentUnitId: str`, `consumedQuantity: dec(38,10)`, `unit: str`, `substitution: boolean`, `deviationPermitRef?: str` | **Carbon correction #3 (lot splits & bulk):** Adds optional `bomLineRef` (for `manufacturing-only` consumables or bulk lines without an `Occurrence`) and `consumedQuantity` (`> 0`), and includes `componentUnitId` in the uniqueness tuple so a single placement can consume split lots (e.g., 2 from Lot A + 2 from Lot B). At least one of `occurrenceRef` or `bomLineRef` must be non-null; when **both** are non-null, uniqueness uses the `occurrenceRef` tuple and the binder verifies `occurrenceRef` belongs to `bomLineRef` (else `mfg-as-built-mismatch`). `parentUnitId != componentUnitId`; as-built tree must be acyclic. Optional `deviationPermitRef` records an authorized pre-production substitution waiver. |
| `OperationRecord` | `key: [id]` | `id: str`, `operationRef: str`, `unitId: str`, `performedAt: timestamptz`, `actualMinutes: dec(18,4)`, `operators: int`, `performerRole: str` | `actualMinutes >= 0`; `operators >= 1`. `operators` totals every performer slot of the operation — one per named performer plus each anonymous count-only entry carried in the residual carrier (interop spec §2.4.1) — so `operators >= count(Participation rows on the operation)`, with equality iff no anonymous count-only entry exists. `performerRole` stores the operation-level role/qualification label (e.g., `assembler`, `qc-inspector`) and remains a plain attribute; per the conductor ruling (round 3) it is a **read-side convenience only and is never written back** — export never emits a role absent from the source (interop spec §5.1 item 4). The people who performed the operation are **not** an attribute of this row: each performer is linked through a `Participation` row (`participatesInOperation`, §4.3 relation #9), so one `OperationRecord` can involve several people, in order, without any cardinality limit. Realized labour cost rolls up using `actualMinutes × operators` under a `CostBasis`, comparable against planned `durationMinutes`. |
| `Measurement` | `key: [id]` | `id: str`, `requirementRef: str`, `unitId: str`, `operationRecordId: str`, `value?: dec(38,10)`, `unit?: str`, `method: str`, `instrumentRef: str`, `measuredAt: timestamptz`, `statedVerdict: enum(statedVerdict)`, `supersedesMeasurementId?: str` | **Carbon correction #3 (rework & attribute checks):** `value` and `unit` are nullable **together** for qualitative/attribute pass-fail checks (e.g., visual inspection, leak check, boot check) documented by `method` and `statedVerdict`; for scalar checks both `value` and `unit` are required. `supersedesMeasurementId` (intra-profile self-FK) links a re-inspection measurement to the earlier measurement it replaces for the same `(unitId, requirementRef)`; cycles and cross-unit/cross-requirement links fail (`mfg-supersession-invalid`). The inspector(s) who performed the measurement are linked through `Participation` rows (`participatesInMeasurement`, §4.3 relation #10). |
| `Nonconformity` | `key: [id]` | `id: str`, `unitId: str`, `description: text`, `measurementRefs: json`, `reverificationMeasurementRef?: str`, `deviationPermitRef?: str`, `disposition: enum(disposition)`, `authority?: str`, `decidedAt?: timestamptz` | **Carbon correction #2 (NC link, rework, deviation):** `measurementRefs` is a JSON array of `Measurement.id` strings (`length >= 1` for measurement-triggered nonconformities; `[]` permitted only for assembly mismatches). `reverificationMeasurementRef` (intra-profile FK to `Measurement.id`) is **required** when `disposition` is `rework` or `repair` (`mfg-reverification-invalid`). `deviationPermitRef` records an optional pre-production waiver (departure authorized before manufacture). `authority` (the deciding role/body, kept as a free-text attribute — it **may** name a person or body but holds intentionally no FK to `Person`) and `decidedAt` are nullable while `disposition = "pending"` and **required** once decided. The approver(s) who decided the disposition are linked through `Participation` rows (`participatesInNonconformity`, §4.3 relation #11). |
| `Person` | `key: [id]` — **identity is the key only**; no `unique` tuple and no name-based uniqueness | `id: str`, `displayName: str`, `organisation?: str`, `roles: json` | **First-class person type (owner direction 2026-12-20, §1.3).** Carries the people behind execution and quality facts. **Identity rule (conductor ruling 2026-12-20):** `Person` identity is its `id` key — a native identifier when the source provides one (e.g., B2MML `PersonnelID`, QIF `InspectorId`), otherwise a stable key derived per the interop spec §5.1 rules — and **never** `displayName` or `organisation`. Two distinct people who share a name (homonyms) stay distinct rows; no uniqueness constraint on `(displayName, organisation)` exists, and no diagnostic rejects a second person with the same name. `displayName` is the person's name as recorded (the ontology carries names — import/export exists for intelligence, including the intelligence of names); `organisation` is the optional employer/team. `roles` is a strictly validated JSON array of role strings, with this exact validation contract: **(a)** `[]` is allowed (a source document may omit any role); **(b)** every element must be a non-empty string and all elements must be pairwise distinct — duplicates and empty strings fail with `mfg-person-roles-invalid`; **(c)** array order is preserved verbatim (never sorted) so Law 2a/2b `canonicalBytes` comparison is deterministic; **(d)** invalid JSON (non-array, non-string element, empty string, duplicate element) fails with diagnostic code **`mfg-person-roles-invalid`** (`error`, §8.3). No masking, refusal, or redaction rule exists in engram: whether a deployment masks or refuses personal data is a **usage** concern handled on the deployment's side, outside this ontology. |
| `Participation` | `key: [id]`; validator-enforced conditional uniqueness per host: unique `(operationRecordId, sequence)` / `(measurementId, sequence)` / `(nonconformityId, sequence)` when the host FK and `sequence` are non-null, and unique `(operationRecordId, personId)` / `(measurementId, personId)` / `(nonconformityId, personId)` per host | `id: str`, `operationRecordId?: str`, `measurementId?: str`, `nonconformityId?: str`, `personId: str`, `role?: str`, `sequence?: int` | **Participation node type (conductor ruling 2026-12-20, round 2).** Models several people taking part in one record while keeping every relation at exactly one source and one target type (`src/model-schemas.ts:174`): each `Participation` row links **exactly one** `Person` (`personId`, relation `ofPerson`) to **exactly one** host record through **one typed relation per host type** — `operationRecordId` → `OperationRecord` (`participatesInOperation`), `measurementId` → `Measurement` (`participatesInMeasurement`), `nonconformityId` → `Nonconformity` (`participatesInNonconformity`) — so B2MML `PersonnelActual` / QIF `Inspector` lists round-trip exactly, order included. **Exact one** of the three host FKs must be non-null (`mfg-participation-arity`), mirroring the `Requirement`/`Characteristic`/`Representation` exact-one subject-FK pattern (`mfg-subject-arity`); `personId` is non-nullable and must resolve to a `Person` row (`mfg-trace-unresolved` otherwise). `sequence` (when present, `>= 1`) defines the participation order inside one host and is unique per host; the same `(host, personId)` pair may appear at most once per host. `role` is the participation-level role (e.g., `assembler` on one operation, `qc-inspector` on another) and is distinct from `Person.roles[]` (the person's standing roles). The row's `id` is the participation identifier (`participationId` in the conductor ruling). `Participation` rows are append-only like every record row. |

*Why `measurementRefs` and `Person.roles` use `json`:* `engram.data-model/0.1.0` has no array type (§2). Keeping `measurementRefs` as a strictly validated JSON string array preserves the record profile's single source of truth; every referenced ID is validated against `Measurement` rows in the same record dataset by the record validator (dangling IDs fail with `mfg-trace-unresolved`). `Person.roles` follows the same strictly validated JSON string-array pattern.

### 4.3 Intra-Profile Relations in `engram.manufactured-record/0.1.0` (12 FK-Backed)

Every relation below declares **exact one** `source` type and **exact one** `target` type (`src/model-schemas.ts:174`); the four person-related relations are separate uniquely named relations because a single relation name cannot be shared across `Participation`'s three host target types, nor across host sources (§2 item 4). No typed cross-profile edge is introduced: `Person` and `Participation` live inside the record profile. Participation replaces the round-1 scalar person FKs (`performedByPersonId` / `measuredByPersonId` / `decidedByPersonId`, removed in round 2): one `Participation` row per (person, host record) pair carries the link, so one host record can involve several people, in order, and each relation keeps one source and one target type.

| # | Relation ID | Source (`field`) → Target (`id`) | `out` | `in` |
|---|---|---|---|---|
| 1 | `parentUnit` | `InstalledComponent.parentUnitId → ProducedUnit` | 1..1 | 0..many |
| 2 | `componentUnit` | `InstalledComponent.componentUnitId → ProducedUnit` | 1..1 | 0..many |
| 3 | `onUnit` | `OperationRecord.unitId → ProducedUnit` | 1..1 | 0..many |
| 4 | `measurementOfUnit` | `Measurement.unitId → ProducedUnit` | 1..1 | 0..many |
| 5 | `recordedIn` | `Measurement.operationRecordId → OperationRecord` | 1..1 | 0..many |
| 6 | `supersedes` | `Measurement.supersedesMeasurementId → Measurement` | 0..1 | 0..many |
| 7 | `nonconformityOnUnit` | `Nonconformity.unitId → ProducedUnit` | 1..1 | 0..many |
| 8 | `reverifiedBy` | `Nonconformity.reverificationMeasurementRef → Measurement` | 0..1 | 0..many |
| 9 | `participatesInOperation` | `Participation.operationRecordId → OperationRecord` | 0..1 | 0..many |
| 10 | `participatesInMeasurement` | `Participation.measurementId → Measurement` | 0..1 | 0..many |
| 11 | `participatesInNonconformity` | `Participation.nonconformityId → Nonconformity` | 0..1 | 0..many |
| 12 | `ofPerson` | `Participation.personId → Person` | 1..1 | 0..many |

*Note on #6 (`supersedes`):* Declared `in: { min: 0, max: "many" }` because `supersedesMeasurementId` is not marked `unique` in YAML; the record validator enforces linear supersession chains (at most one successor per measurement, zero cycles) so rework history stays unambiguous.

### 4.4 Append-Only and Ontology-vs-Use Semantics

- Record rows are **append-only**: a recorded measurement is never overwritten in place; re-inspection appends a new `Measurement` setting `supersedesMeasurementId`. A `Nonconformity` disposition transition appends a superseding event or records the decision via engram's controlled patch flow (preserving prior audit trail; exact event-log storage mechanism is an implementation detail of L9–L10).
- **The ontology carries persons; personal-data handling is a usage concern outside this ontology** (owner direction 2026-12-20, §1.3). `Person` rows — including `displayName` — and the `Participation` rows that link them to `OperationRecord`, `Measurement`, and `Nonconformity` (relations `participatesInOperation` / `participatesInMeasurement` / `participatesInNonconformity` / `ofPerson`, §4.3) are first-class record facts. `performerRole` (on `OperationRecord`), `Participation.role`, and `authority` (on `Requirement`, `Nonconformity`) remain role/title **attributes**, kept alongside the person links. Engram ships **no** masking, refusal, or redaction rule: whether a given deployment masks or refuses personal data is decided and enforced on the deployment's side, not by this open-source software.

---

## 5. Partitions, One-Way Boundary, and Projected BOM Views

### 5.1 Partition Map (`profiles/manufactured/0.1.0/semantics.json`)

Following the `partitions` convention of `profiles/fragrance/0.1.0/semantics.json`:

| Partition | Node types | Count |
|---|---|---|
| `design` (core `structure` + shared defs + `Requirement`) | `Item`, `BomLine`, `Occurrence`, `Feature`, `Configuration`, `Interface`, `CharacteristicDef`, `Requirement` | 8 |
| `plan` (routing + control plan) | `AssemblyPlan`, `Operation`, `WorkCentre`, `Annotation` | 4 |
| `cost` | `Characteristic`, `Offer`, `CostBasis` | 3 |
| `representation` | `Representation` | 1 |

### 5.2 One-Way Boundary Rule (`record → plan → design`)

1. **Across profiles:** `engram.manufactured-record/0.1.0` references `engram.manufactured/0.1.0` via opaque pinned `*Ref` IDs verified by the binder (§9). Zero definition types reference any record type (`no definition type references a record type`, L10 test).
2. **Inside `engram.manufactured/0.1.0`:**
   - The **7 structural `design` types** (`Requirement` excepted — see item 3): `Item`, `BomLine`, `Occurrence`, `Feature`, `Configuration`, `Interface`, and `CharacteristicDef` hold **zero** references (FK or join-table) to `plan`, `cost`, or `representation`. Enforced by a static L1 test (`no structural design type references a plan type`).
   - `plan` (`AssemblyPlan`, `Operation`, `WorkCentre`, `Annotation`) references `design` freely (and `Operation.verifies → Requirement`), never the inverse for structural types.
   - `cost` (`Offer`, `CostBasis`, `Characteristic`) references `design` (and `Characteristic.operationId` only as the isolated process-characteristic attachment below).
   - `representation` (`Representation`) references `Item`/`Occurrence` (`design`) or `Operation` (`plan`).
3. **Explicitly isolated process-attachment FKs:** Because both `Requirement` (product or process requirement) and `Characteristic` (product or process declared value) accept `operationId` as one of their six mutually exclusive subject FKs, two edges cross toward `plan`: `requirementAboutOperation` (`Requirement → Operation`) and `aboutOperation` (`Characteristic → Operation`). These are **explicitly allowed exclusively** for process-scoped rows (rows whose other five subject FKs are `null`). If `plan` is ever extracted into a separate profile, rows with `operationId != null` migrate cleanly with `plan` while product rows stay with `design`; no structural `design` row is touched.

### 5.3 Three BOM Views as Projections (Without Three Copies)

| View | Origin system | Projection over the hybrid model |
|---|---|---|
| **EBOM** (as-designed) | PLM | `Item`, `BomLine` with `lineScope = "design"`, `Occurrence`, `Feature`, `Interface`, `CharacteristicDef`, `Requirement` (excluding `operationId != null`), `Characteristic` (`basis = designed` / `supplier-declared`) |
| **MBOM + routing + control plan** (as-planned) | MES | **Computed projection** (not a stored duplicate tree): the same `design` `Occurrence`s grouped by `Operation` (`actsOn`, `consumes`), plus `BomLine` with `lineScope = "manufacturing-only"`, plus intermediate sub-assemblies emitted by `yields`, linked to `WorkCentre`; control plan = the `(Operation, Requirement)` pairs of `verifies` |
| **As-built dossier** (as-realized) | QA | `ProducedUnit`, `InstalledComponent` (referencing the planned `occurrenceRef` or `bomLineRef` without copying the BOM line), `OperationRecord`, `Measurement`, `Nonconformity` |

**Stated limit (`[JUDGMENT]`):** If a manufacturing site restructures sub-assemblies into groupings unrelated to routing operations, the computed MBOM projection no longer suffices; that condition triggers splitting `plan` into its own profile (Option 2, §1.4).

---

## 6. Rollup Rules, Units, Characteristics, and Costing

### 6.1 Exact Decimal Arithmetic and Units

- All `decimal` values compute via integer-scaled `BigInt` arithmetic (zero IEEE-754 binary float drift).
- Unit codes use **UCUM** ASCII strings (`g`, `mm`, `cm3`, `N.m`, `Cel`, `min`, `{each}`); currency codes use **ISO 4217** 3-letter codes (`USD`, `CAD`, `EUR`).
- Rollup converts every contributing value into `CharacteristicDef.canonicalUnit` before aggregating. Incompatible dimensions refuse with `mfg-unit-mismatch`.

### 6.2 Derived vs Direct Characteristics and Override Coexistence

- Every `CharacteristicDef` declares `rollupRule` (`sum | max | min | custom | none`) and `rollupBasis` (`installed | procured | per-item | none`).
  - `sum`: recursive sum of `effectiveValue(component) × qty` (where `qty` follows `rollupBasis`), converted to `canonicalUnit`.
  - `max` / `min`: extremal value across resolved components without multiplying by `qty` (intensive properties such as maximum operating temperature).
  - `custom`: invokes a named deterministic function pinned in `semantics.json` via `customRuleId`; unknown ID refuses (`mfg-custom-rule-unknown`).
  - `none`: property is never rolled up from components.
- **Derived values are never persisted (G0 I-6).** Only direct sourced facts live in `Characteristic` rows. The read contract exposes both origins explicitly labeled `origin = "derived"` (carrying `configurationId`, optional `costBasisId`, and `coverage`) and `origin = "direct"`.
- **Override rule:** When an assembly carries a direct `Characteristic` on a `CharacteristicDef` that also has a rollup rule, the direct value is the effective value **and** the derived value remains visible alongside it. A discrepancy beyond tolerance emits warning `mfg-override-divergence`.
- **Coverage triplet** (reusing `src/togaf/coverage.ts:7`): `complete` (all contributing children known), `partial` (n of m known; count exposed), or `unknown` (zero known). Missing child values are **never** silently treated as zero.

### 6.3 Variant Selection (`Configuration`)

- Within an `alternativeGroup` of `selection = "one-of"` lines:
  - Use the line selected by the active `Configuration` (`selects`).
  - Otherwise fall back to the line marked `isDefaultChoice = true` (at most one per group).
  - If neither exists, emit the **envelope** `[min, max]` across candidate branches with `coverage = "partial"`.
- A `selection = "optional"` line enters rollups **only** when selected by the active `Configuration`.
- Comparing two variants uses two `Configuration` rows without mutating any `BomLine`.

### 6.4 Cost Rollup (Parts + Step Labour Charge)

- **Parts cost** = `Σ` selected lines (`quantity` if `CostBasis.quantityBasis = "installed"`, `procuredQuantity ?? quantity` if `"procured"`) × unit price of selected `Offer` (`price / packQuantity`).
- **Offer selection** (`CostBasis.offerPolicy`):
  - `preferred`: the unique `Offer` with `isPreferred = true` for that `Item`.
  - `lowest-unit-price`: minimum `price / packQuantity` among known offers.
  - `envelope`: `[min, max]` across all known offers.
- **FX conversion:** Cross-currency sums are refused (`mfg-currency-mismatch`) unless `CostBasis.fxRatesJson` supplies an explicit dated and sourced rate.
- **Step labour charge:** `personMinutes = durationMinutes × operators`. If `CostBasis.laborRatePerHour` is set, `labourCost = (personMinutes / 60) × laborRatePerHour`; if null, labour is reported in time only alongside parts cost.
- **No double-counting on recursion:**
  - `make` sub-assembly: sum of child components **plus** the labour charge of its `AssemblyPlan` for the active `Configuration`.
  - `buy` item/sub-assembly: its selected `Offer` alone, even if its internal BOM is documented for reference.
- **Incomplete pricing:** Any `unknown` or `unverified` price marks the total `coverage = "partial"` with explicit `unknownCount` / `unverifiedCount`.

### 6.5 Worked Example — Quadruped 8-Servo Assembly (`stp-mp8`, USD)

Source figures verified against `DOSSIER-mfg-ontology-v2.md` §D.1 (`[FACT]` arithmetic checked in Node):

| Item (`partNumber`) | `itemKind` | `quantity` / `procuredQuantity` | Offer price (USD) | Mass |
|---|---|---|---|---|
| `stp-mp8` | `assembly` | — | derived | derived |
| `core-e` (common electronics) | `assembly` | `1` / `1` | `63.73` (derived from 9 lines: `15.89 + 9.99 + 3.00 + 7.95 + 2.41 + 2.50 + 6.50 + 12.99 + 2.50`) | `101.5 g` (derived) |
| `mg90s-180` | `part` | `8` / `10` (8 `Occurrence` rows) | `20.24` per pack of `10` (`2.024` unit) | `13.4 g` each |
| extension spring `0.4 mm` | `part` | `4` / `4` | `2.50` per lot of `4` (`unverified`) | `4.0 g` total |
| bearings + fasteners + printed structure | `assembly` (to detail) | `1` / `1` | `8.00` (`unverified`) | `101.0 g` |

- **Derived mass (`sum`, `installed`):** `101.5 + 8 × 13.4 + 4.0 + 101.0 = 313.7 g`.
- **Derived parts cost (`procured`):** `63.73 + 20.24 + 2.50 + 8.00 = 94.47 USD` (`coverage = partial` because two lines are `unverified`).
- **Derived parts cost (`installed`):** `63.73 + 8 × 2.024 + 2.50 + 8.00 = 90.422 USD` (rounded half-up to 2 decimals: `90.42 USD`).
- **Example step:** `Operation` `sequence = 2`, `operationKind = install`, `actsOn` → occurrence "servo #1, front-left shoulder" (`role = install`), `actsOnInterface` (`effect = make`) → servo ↔ drum (`joinMode = screw`, `mobility = fixed`), `consumes` → fastener line `qty = 2`, `Annotation` (`kind = caution`) reminding to center the servo before tightening.
- **Labour illustration (synthetic, outside fixture):** 3 steps of `40`, `80`, and `30 min` at `1` operator = `150` person-minutes (`2 h 30`). Without `laborRatePerHour`: `94.47 USD + 2 h 30`. At synthetic `30 USD/h`: `75.00 USD` labour → **`169.47 USD`** total.

---

## 7. Requirement, Characteristic, and Measurement Semantics & Computed Verdicts

### 7.1 Three Distinct Records Sharing One `CharacteristicDef`

| Property | `Requirement` | `Characteristic` | `Measurement` |
|---|---|---|---|
| States | what is **demanded** | what design or supplier **declares** | what was **observed** on a real unit |
| Lifecycle stage | design (PLM) | design / sourcing | inspection / test (QA) |
| Profile | `engram.manufactured/0.1.0` | `engram.manufactured/0.1.0` | `engram.manufactured-record/0.1.0` |
| Subject | item, BOM line, occurrence, feature, interface, or operation | same six | produced unit (serial or lot), linked to a `Requirement` |
| Authority field | `authority` (who demands) — free text that may name a role, body, or person, with **intentionally no FK to record-side `Person`** (definition-to-record boundary, §5.2 item 1) | `basis` (`designed \| supplier-declared`) | `performerRole` (on `OperationRecord`), `method`, `instrumentRef`, plus the person links via `Participation` rows (§4.3): `participatesInOperation` (host `OperationRecord`), `participatesInMeasurement` (host `Measurement`), `participatesInNonconformity` (host `Nonconformity`), each row pointing at one `Person` via `ofPerson` |
| Shared anchor | `defId → CharacteristicDef` | `defId → CharacteristicDef` | `requirementRef → Requirement` (which resolves `defId`) |

### 7.2 Quantitative vs Attribute (Pass/Fail) Measurements

- **Quantitative check:** `Measurement.value` and `Measurement.unit` are both non-null; `unit` converts to `Requirement.unit` (dimension mismatch refuses with `mfg-unit-mismatch`).
- **Attribute (pass/fail) check:** `Measurement.value` and `Measurement.unit` are both `null`; `method` and `statedVerdict` are mandatory (e.g., visual weld check, leak test, firmware boot check).

### 7.3 Computed Verdict Algorithm

Just like derived characteristics, a measurement's authoritative verdict is **computed**, never trusted blindly from `statedVerdict`:

- **Verifiable requirement definition** (shared with §8.2): a `Requirement` is **verifiable** iff it is either (a) a **bounded scalar** requirement (`defId.valueKind` in `{ "quantity", "money" }` with `lowerLimit != null || upperLimit != null`), or (b) an **attribute (pass/fail)** requirement (`defId.valueKind` in `{ "enum", "text" }`, or all of `nominal`, `lowerLimit`, `upperLimit`, and `unit` null). A nominal-only scalar requirement (`lowerLimit == null && upperLimit == null && nominal != null`) is **non-bounded** and excluded from §8.2 rule 1's active-`conforming` gate.

1. Resolve `Measurement.requirementRef` in the pinned definition snapshot (§9). Missing → `mfg-trace-unresolved` (refusal).
2. **Scalar / quantitative case (`value != null`):** convert `value` to `Requirement.unit` (UCUM for `quantity`, ISO 4217 for `money`).
   - If `lowerLimit == null && upperLimit == null` (nominal-only non-bounded requirement): set `computedVerdict = "indeterminate"`, omit `margin`, emit warning **`mfg-verdict-indeterminate`**, and preserve `statedVerdict` without emitting `mfg-verdict-divergence` (no bounds exist to contradict `statedVerdict`).
   - Otherwise check inclusive bounds: `(lowerLimit == null || v >= lowerLimit) && (upperLimit == null || v <= upperLimit)`.
   - Compute `margin` (distance to nearest violated/active bound, positive when inside, negative when outside).
   - `computedVerdict = "conforming"` if inside bounds, else `"nonconforming"`.
3. **Attribute case (`value == null`):** `computedVerdict` equals `statedVerdict` (no scalar bounds exist to recompute), tagged `verdictBasis = "attribute-stated"` so readers distinguish computed scalar checks from qualitative attestations.
4. **Divergence check:** Whenever `computedVerdict` is `"conforming"` or `"nonconforming"` and `computedVerdict !== statedVerdict`, emit warning **`mfg-verdict-divergence`** (the computed verdict governs downstream rules such as `mfg-nonconformity-missing`).
5. **Pre-production deviation permit:** If a measurement fails original limits **or** an `InstalledComponent` substitutes a part, an authorized `deviationPermitRef` (linked via a `Nonconformity` with `authority` + `decidedAt`, or directly on `InstalledComponent` for substitutions) documents the pre-production waiver without erasing the underlying out-of-limit fact.

### 7.4 Supersession, Rework, and Repair Closure

- A `Measurement` `m` is **superseded** if another `Measurement` `m2` in the same record dataset sets `m2.supersedesMeasurementId = m.id`.
- A `Measurement` is **active** iff it is not superseded.
- Constraints: `m2` must share `m.unitId` and `m.requirementRef`; supersession chains must be acyclic and unbranched (at most one direct successor per measurement). Violation emits `mfg-supersession-invalid`.
- When a `Nonconformity` carries `disposition = "rework"` or `"repair"`:
  - `reverificationMeasurementRef` is required and must reference a `Measurement` on the same `unitId` that transitively supersedes the failing measurement(s) in `measurementRefs` (`mfg-reverification-invalid`).
  - For **`rework`**: the reverification measurement must compute `conforming` against the original `Requirement` limits (restoring full conformity).
  - For **`repair`**: `reverificationMeasurementRef` records the post-repair verification check; if it still departs from original limits, authorization is recorded by `authority` + `decidedAt` (concession) and optional `deviationPermitRef`.

### 7.5 Worked Traceability Chain (`stp-mp8`, Serial `0001`)

Requirements are drawn from `DOSSIER-mfg-ontology-v3.md` Annex I; measurements are **synthetic** (no physical test was performed):

| `Requirement` | Subject | Declared / derived value | `verificationMethod` / `Operation` (`verifies`) | Synthetic `Measurement` (serial `0001`) | Computed verdict |
|---|---|---|---|---|---|
| Parts cost `<= 100 USD`, `major` | `Item` `stp-mp8` | derived `94.47 USD` → margin `+5.53 USD` | `calculation` (no `Operation`; `sourceRef` cites cost rollup) | — | — (no measurement; T2 absent at design time) |
| Foot-tip play `<= 2.5 mm`, `critical` | `Occurrence` "front-left foot" | none → `mfg-requirement-without-value` (info) | `control-plan` / step 7, `inspect`, test rig | `1.8 mm`, calipers | `conforming` (margin `+0.7 mm`) |
| Servo case temp `<= 50 Cel` after 5 min no-load trot, `major` | `BomLine` `mg90s-180` in `stp-mp8` | none → `mfg-requirement-without-value` (info) | `control-plan` / step 8, `test` | `54 Cel` | `nonconforming` → `Nonconformity` (`disposition = "pending"`, `measurementRefs = [m-temp-0001]`) |

Trace from serial `0001`: `ProducedUnit` (`definitionSnapshotRef`, `itemRef = stp-mp8`, `configurationRef`, `serialNumber = "0001"`) → 8 `InstalledComponent` rows (referencing servo lot `ProducedUnit`) → 2 `OperationRecord` rows → 2 `Measurement` rows → 2 `Requirement` rows → their `CharacteristicDef` rows. Removing the `Nonconformity` row triggers `mfg-nonconformity-missing`.

---

## 8. Traceability Rules (8 + Effectivity) and Diagnostic Catalog

### 8.1 Core Traceability Rules (H.3) + Effectivity Rule (Carbon Correction #4)

| # | Link | Condition | Diagnostic code | Level | Layer |
|---|---|---|---|---|---|
| T1 | Requirement → Characteristic | A `Requirement` whose subject has no direct or derived `Characteristic` for the same `defId` | `mfg-requirement-without-value` | `info` | definition (L3) |
| T2 | Requirement → Characteristic | Direct or derived `Characteristic` value lies outside `[lowerLimit, upperLimit]` | `mfg-design-out-of-limits` | `error` | definition (L3) |
| T3 | Requirement → Control plan | A `critical` or `major` `Requirement` (unless `verificationMethod = "calculation"`; in `0.1.0`, `incoming-inspection` is not exempted and requires an `Operation` with `verifies`) has no `Operation` referencing it via `verifies` in a plan for its assembly | `mfg-requirement-unverified` | `error` | definition (L4) |
| T4 | Control → Measurement | An `OperationRecord` executed an `Operation` that `verifies` a `Requirement`, yet no active `Measurement` exists for `(unitId, requirementRef)` | `mfg-measurement-missing` | `error` | binder / record (L10) |
| T5 | Record → Definition | A `Measurement.requirementRef`, `OperationRecord.operationRef`, `ProducedUnit.itemRef`, `ProducedUnit.configurationRef` (when non-null), `InstalledComponent.occurrenceRef`/`bomLineRef`, or `Nonconformity.measurementRefs[]` entry does not resolve in the pinned definition snapshot (or record dataset for `measurementRefs`); or, in definition validation, a `Requirement.defId` or `Characteristic.defId` does not resolve in `CharacteristicDef` (§3.3; extended in lot L4 to definition-internal FK and join-edge refs: `AssemblyPlan.assemblyItemId`/`configurationId`, `Operation.planId`/`workCentreId`/`yieldsItemId`, `WorkCentre.parentWorkCentreId`, `Interface` occurrence/feature/fastener refs, `Annotation` target FKs, `Feature.itemId`, and `precedes`/`actsOn`/`consumes`/`actsOnInterface`/`usesTool`/`verifies` endpoints) | `mfg-trace-unresolved` | `refusal` | definition (L3–L4) / binder / record (L9–L10) |
| T6 | Measurement → Nonconformity | An **active** `Measurement` with `computedVerdict = "nonconforming"` is not listed in `measurementRefs` of any `Nonconformity` on the same `unitId` | `mfg-nonconformity-missing` | `error` | record (L10) |
| T7 | Unit → Structure | An `InstalledComponent` targets an unknown `occurrenceRef`/`bomLineRef`, sets both refs with mismatched ownership (`occurrenceRef.bomLineId !== bomLineRef`), or installs a `componentUnitId` whose `itemRef` differs from the planned component without `substitution = true` (and without valid `deviationPermitRef` waiver) | `mfg-as-built-mismatch` | `error` | binder (L9–L10) |
| T8 | End-to-end | Unit completeness state (rework-aware; see §8.2) | *(computed state: `complete` \| `incomplete`)* | `computed` | record / binder (L10) |
| T9 | Unit → Effectivity | An `InstalledComponent` or resolved `BomLine` selected by `ProducedUnit.configurationRef` (or, when `configurationRef` is `null`, resolved non-optional and `isDefaultChoice = true` `BomLine`s of `ProducedUnit.itemRef`) has `effectiveFrom` / `effectiveTo` violated by `ProducedUnit.builtAt` (`builtAt < effectiveFrom` or `builtAt > effectiveTo`), with no linked `deviationPermitRef` waiver | `mfg-effectivity-out-of-range` | `error` | binder (L9–L10) |

### 8.2 Rework-Aware End-to-End Completeness (Rule T8)

**Verifiable requirement definition** (mirrored in §7.3): a `Requirement` is **verifiable** iff it is either (a) a **bounded scalar** requirement (`defId.valueKind` in `{ "quantity", "money" }` with `lowerLimit != null || upperLimit != null`), or (b) an **attribute (pass/fail)** requirement (`defId.valueKind` in `{ "enum", "text" }`, or all of `nominal`, `lowerLimit`, `upperLimit`, and `unit` null).

A `ProducedUnit` `u` has computed completeness state **`complete`** iff **all** of the following hold (otherwise **`incomplete`**, with blocking reasons listed):

1. Every **verifiable** `Requirement` in scope of `(u.itemRef, u.configurationRef)` (when `u.configurationRef` is `null`, scope covers `u.itemRef` plus non-optional and `isDefaultChoice = true` `BomLine`s) satisfies one of:
   - `verificationMethod = "calculation"` with a direct or derived `Characteristic` in scope and no T2 (`mfg-design-out-of-limits`) error (and no failing `Measurement` on `u`); **or**
   - an **active** (non-superseded) `Measurement` with `computedVerdict = "conforming"`; **or**
   - a decided `Nonconformity` (`disposition != "pending"`, `authority` and `decidedAt` populated) covering its failing measurement via `measurementRefs`, where `disposition = "use-as-is"` (concession) **or** `disposition in { "rework", "repair" }` with a valid `reverificationMeasurementRef` (§7.4).

   **Precedence when both paths exist:** when a calculation-verified requirement has a failing `Measurement` covered by a decided `Nonconformity`, bullet 3 governs (the measurement path), and the calculation exemption of bullet 1 does not apply.
2. Every `Nonconformity` on `u` has `disposition != "pending"` with non-null `authority` and `decidedAt`.
3. Zero `refusal` or `error` diagnostics exist for `u` (including T4, T5, T6, T7, T9).

**Non-bounded (`indeterminate`) completeness rule:** A nominal-only scalar `Requirement` (`lowerLimit == null && upperLimit == null && nominal != null`) is **excluded** from rule 1's active-`conforming` gate so it cannot deadlock completeness. Any `Measurement` recorded against it yields `computedVerdict = "indeterminate"` and emits warning **`mfg-verdict-indeterminate`** (§7.3, §8.3). Rule 2 still applies unconditionally: if a `Nonconformity` is opened against that measurement on `u` (for example after an inspector recorded `statedVerdict = "nonconforming"`), `u` remains **`incomplete`** until that `Nonconformity` is decided.

### 8.3 Companion Diagnostic Codes

Deterministic sorting mirrors `src/togaf/diagnostics.ts` (`path`, severity/order rank, `subjectRef`); raw private row values are never echoed in diagnostics.

| Code | Level | Trigger |
|---|---|---|
| `mfg-pack-invalid` | `refusal` | Tampered manifest/member SHA-256, unknown policy key, invalid `profile.yaml`, shadowed registry entry |
| `mfg-binder-pin-mismatch` | `refusal` | `ProducedUnit.definitionSnapshotRef` or record `semantics.json` `definitionPin` mismatches the supplied definition snapshot |
| `mfg-bom-cycle` | `error` | Cycle in `BomLine` parent-child graph or `WorkCentre.parentWorkCentreId` |
| `mfg-precedence-order-conflict` | `error` | Cycle in `precedes` or `src.sequence >= dst.sequence` |
| `mfg-subject-arity` | `error` | `Requirement`, `Characteristic`, or `Representation` does not set exact one subject FK |
| `mfg-identity-duplicate` | `error` | Two `Item` rows share `partNumber` and `revision`; or duplicate `Requirement` `(subjectType, subjectId, defId, authority)` / `Characteristic` `(subjectType, subjectId, defId)` (§3.3; extended in lot L3); or duplicate `AssemblyPlan` `(assemblyItemId, label)` / `Operation` `(planId, sequence)` / `Feature` `(itemId, code)` (§3.3; extended in lot L4); or a duplicate `(src, dst)` edge on a join-table relation declaring `key: [src, dst]` (`selects`, `precedes`, `actsOn`, `consumes`, `actsOnInterface`, `usesTool`, `verifies`; §3.4; extended in lot L4) |
| `mfg-operation-id-scope` | `error` | `operationId` set on a row other than a process `Requirement` or `Characteristic` |
| `mfg-operation-scope-invalid` | `error` | Operation join-edge target invalid: `actsOn` occurrence outside the plan's assembly scope (§3.4 relation 43) or `usesTool` target not an `itemKind = "tool"` Item (relation 46); added in lot L4 — no prior §8.3 code existed |
| `mfg-plan-invalid` | `error` | `AssemblyPlan` `assemblyItemId` does not reference an `itemKind = "assembly"` Item, `configurationId` `rootItemId` mismatches `assemblyItemId`, or zero `Operation` rows reference the plan (§3.3; added in lot L4 — no prior §8.3 code existed) |
| `mfg-annotation-target-missing` | `error` | `Annotation` sets zero target FKs |
| `mfg-occurrence-overflow` | `error` | Discrete `Occurrence` count exceeds `BomLine.quantity` |
| `mfg-interface-scope-invalid` | `error` | `Interface` joins occurrences from different assemblies, self-joins, or mismatched feature owner |
| `mfg-config-conflict` | `error` | Multiple default choices or multiple selected lines in one `alternativeGroup`; `alternativeGroup` present without `selection = "one-of"` or absent on a `one-of` line (§3.3 iff); a `selects` target that is an unknown line id or not reachable from `Configuration.rootItemId` (§3.4 relation 41 — no separate code assigned) |
| `mfg-placement-invalid` | `error` | `placement` JSON fails §10.2 schema or non-unit quaternion |
| `mfg-effectivity-range-invalid` | `error` | `BomLine` sets both effectivity dates with `effectiveFrom` after `effectiveTo` (§3.3; added in lot L2 — the catalogue previously named only the binder-side `mfg-effectivity-out-of-range` of T9) |
| `mfg-unit-mismatch` | `error` | Incompatible UCUM dimensions in rollup, requirement, or measurement comparison; or `rollupRule = "sum"` over an affine unit with non-zero offset (e.g., `Cel`, `[degF]`) (§6.1–§6.2; extended in lot L3) |
| `mfg-decimal-invalid` | `refusal` | Non-canonical decimal string in a `dec(p,s)` value, quantity, limit, or tolerance (§6.1; added in lot L3 — the catalogue previously had no dedicated code for malformed decimal text) |
| `mfg-range-invalid` | `error` | `Requirement` limit ordering/completeness violation (`lowerLimit > upperLimit`, none of `nominal`/`lowerLimit`/`upperLimit` set for `quantity`/`money`, or any set for `enum`/`text`) or `Characteristic` `value > valueMax` (§3.3; added in lot L3 — no prior §8.3 code existed); or `Operation` `sequence < 1` / `operators < 1` / `durationMinutes < 0` or `consumes` `quantity <= 0` (§3.3–§3.4; extended in lot L4) |
| `mfg-rollup-basis-invalid` | `error` | `CharacteristicDef` sets `rollupRule = "sum"` with `rollupBasis = "none"` (§6.2; added in lot L3 — no prior §8.3 code existed) |
| `mfg-currency-mismatch` | `error` | Cross-currency cost aggregation without an explicit dated/sourced FX entry |
| `mfg-custom-rule-unknown` | `error` | `CharacteristicDef.customRuleId` not registered in `semantics.json` |
| `mfg-supersession-invalid` | `error` | Cycle, branch, cross-unit, or cross-requirement `supersedesMeasurementId` |
| `mfg-person-roles-invalid` | `error` | `Person.roles` is not a JSON array of pairwise-distinct non-empty strings (non-array, non-string element, empty string, or duplicate element; `[]` is valid) |
| `mfg-participation-arity` | `error` | `Participation` sets zero or more than one of `operationRecordId` / `measurementId` / `nonconformityId`, a duplicate `(host, sequence)`, or a duplicate `(host, personId)` pair |
| `mfg-reverification-invalid` | `error` | Missing or invalid `reverificationMeasurementRef` for `rework`/`repair` |
| `mfg-override-divergence` | `warning` | Direct assembly `Characteristic` interval is not contained within `[derivedMin - tolerance, derivedMax + tolerance]` (default tolerance `0`; §6.2) |
| `mfg-verdict-divergence` | `warning` | `Measurement.statedVerdict` contradicts `computedVerdict` |
| `mfg-verdict-indeterminate` | `warning` | Scalar `Measurement` targets a nominal-only `Requirement` (`lowerLimit == null && upperLimit == null`), yielding `computedVerdict = "indeterminate"` with no bounds to evaluate |
| `mfg-uninstalled-occurrence` | `warning` | Resolved `Occurrence` or `BomLine` of a plan's own assembly is never covered by one of that plan's Operations (`actsOn` with `role = "install"` / `consumes`); a sub-assembly that has its own `AssemblyPlan` is reported by that plan, never flattened into the parent plan's scope (§8.3; clarified in lot L4 — §14 "installs every resolved `Occurrence"` governs the `actsOn` role) |
| `mfg-revision-drift` | `warning` | Multiple revisions of the same `partNumber` cited inside one configuration |
| `mfg-geometry-digest-mismatch` | `refusal` | `Representation.sha256` mismatches referenced file digest in read contract |

---

## 9. Binder Contract (`engram.manufactured-record/0.1.0` → `engram.manufactured/0.1.0`)

Reused directly from `DESIGN-manufactured-object-ontology.md` §5.1 (`checkAssemblyCoverage` pattern). Because G0 rule S-4 forbids typed cross-profile endpoints (`endpoint-without-join`, `spec/SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md:460, 474, 1390`), record datasets reference definition entities solely by **opaque pinned identifiers** checked by a pure binder.

### 9.1 Pin Format

```ts
export interface DefinitionPin {
  readonly id: "manufactured";
  readonly version: "0.1.0";
  readonly contentDigest: string; // 64 lowercase hex (profile_hash of profile.yaml)
}

/**
 * Immutable anchor stored in ProducedUnit.definitionSnapshotRef and the binder input.
 * Format: "manufactured@0.1.0#sha256=<64-hex-snapshotDigest>"
 * where snapshotDigest = sha256(canonicalBytes(definitionDataset)).
 */
export type DefinitionSnapshotRef = string;
```

### 9.2 Binder Checks (Ordered, Fail-Closed on B1–B3)

```ts
export interface ManufacturedBindResult {
  readonly ok: boolean;
  readonly definitionPin: DefinitionPin;
  readonly definitionSnapshotRef: DefinitionSnapshotRef;
  readonly diagnostics: readonly MfgDiagnostic[];
  readonly verdicts: readonly ComputedMeasurementVerdict[];
  readonly unitCompleteness: readonly UnitCompletenessReport[];
}
```

| Step | Check | On failure |
|---|---|---|
| **B1** | Verify `engram.manufactured/0.1.0` and `engram.manufactured-record/0.1.0` packs independently (manifest, member hashes, `bundleProfileCanonical`, `verifyProfileBundle`, registry entry; admission verdict returned separately, matching `src/togaf/registry.ts:77-86`). | `mfg-pack-invalid` (`refusal`, stop) |
| **B2** | Verify `recordSemantics.definitionPin` equals `definition.nativePin` exactly (no floating version, no `latest`). | `mfg-binder-pin-mismatch` (`refusal`, stop) |
| **B3** | Recompute `definitionSnapshotRef` from `canonicalBytes(definitionDataset)` and confirm every `ProducedUnit.definitionSnapshotRef` matches verbatim. | `mfg-binder-pin-mismatch` (`refusal`, stop) |
| **B4** | Validate definition dataset alone (structure, features, units, requirements, control plan, costing) before binding records. | definition diagnostics |
| **B5** | Resolve every opaque `*Ref`: `ProducedUnit.itemRef`, `ProducedUnit.configurationRef` (when non-null), `InstalledComponent.{occurrenceRef, bomLineRef}`, `OperationRecord.operationRef`, `Measurement.requirementRef`, plus intra-record `Nonconformity.measurementRefs[]`. Record-side schema and validator checks also run at this step, before B10 returns `ok: true`: `Person.roles` (`mfg-person-roles-invalid`), `Participation` host-FK arity and `(host, sequence)` / `(host, personId)` uniqueness (`mfg-participation-arity`), and `Participation.personId` plus host FK resolution (`mfg-trace-unresolved`). | `mfg-trace-unresolved` (`refusal`) |
| **B6** | Verify `InstalledComponent` against planned `BomLine`/`Occurrence`: expected `componentItemId` vs installed unit's `itemRef`, `substitution` flag, optional `deviationPermitRef`, unit compatibility, split-lot uniqueness (`occurrenceRef` tuple wins when both refs are set), and `occurrenceRef.bomLineId === bomLineRef` when both are non-null. | `mfg-as-built-mismatch` / `mfg-unit-mismatch` (`error`) |
| **B7** | Evaluate effectivity: for each `InstalledComponent` and each resolved `BomLine` of `ProducedUnit.configurationRef` (or non-optional and `isDefaultChoice = true` lines of `itemRef` when `configurationRef` is `null`), verify `effectiveFrom <= builtAt <= effectiveTo` (inclusive when bounds are present), unless waived via `deviationPermitRef`. | `mfg-effectivity-out-of-range` (`error`) |
| **B8** | Validate `Measurement.supersedesMeasurementId` chains (acyclic, unbranched, same unit and requirement) and `Nonconformity.reverificationMeasurementRef` for `rework`/`repair`. | `mfg-supersession-invalid` / `mfg-reverification-invalid` (`error`) |
| **B9** | Compute `verdict` per `Measurement` (§7.3); emit `mfg-verdict-indeterminate` when `computedVerdict = "indeterminate"`, check `statedVerdict` divergence, `mfg-measurement-missing` (T4), and `mfg-nonconformity-missing` (T6). | `mfg-verdict-indeterminate` / `mfg-verdict-divergence` (`warning`), T4/T6 (`error`) |
| **B10** | Compute T8 end-to-end `unitCompleteness` per `ProducedUnit`, sort diagnostics deterministically, and return `deepFreeze(...)`. | pure read-only output |

**Contract guarantees:** Pure function; zero I/O; zero mutation of definition or record datasets; zero write capability; zero leakage of raw private row values inside diagnostics.

---

## 10. Representation (2D/3D DS), Annotations, and Customization

### 10.1 Read-Only Studio / DS Contract (`manufactured-read-v1`)

Reuses `spec/SPEC_ONTOLOGY_STUDIO_DATA_PORT_CONTRACT.md` (host manifest, exact pins, pagination, `scene_hierarchies` for BOM and step trees), `spec/SPEC_ONTOLOGY_DIAGRAM_VIEW_SCHEMA_V2.md` (2D schematic/exploded block views), and `src/studio-scene.ts` (2D graphs without mutating `StudioSceneNode`).

Because `StudioSceneNode` lacks `z`, quaternion, geometry references, and step visibility deltas, L6 proposes a read-only addendum **`manufactured-read-v1`** to `spec/SPEC_STUDIO_DS_BRIDGE_CONTRACT.md` (read-only; grants zero write capability):

- Emits: exact pins (`definitionPin`, `recordPin?`, `definitionSnapshotRef`, `configurationId`, `costBasisId?`), BOM hierarchy tree, expanded `Occurrence` list with `placement`, direct and derived `Characteristic` views (both origins preserved), `Requirement` rows and computed verdicts (when record bound), `Interface` list, ordered `Operation` steps with `actsOn` / `consumes` / `actsOnInterface` / `usesTool` / `verifies` links, `Annotation` items, and `Representation` references (`sourceRef`, `sha256`, `mediaType`, `dim`, `role`).
- **Never returns geometry bytes.** Digest mismatch refuses with `mfg-geometry-digest-mismatch`.
- **Optional view hints (`viewHint`):** camera pose and explode vectors are optional fields of the read contract only (not stored in `profile.yaml`), because G0 assigns "Rendering, layout, components, themes and the render standard." to the Design System (`spec/SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md:62`).
- **View-mechanism alignment:** `manufactured-read-v1` carries exact pins and references only; no `views` grammar block is declared in `profiles/manufactured/0.1.0/profile.yaml` (`src/model-schemas.ts:268`, `src/ontology-profile.ts:338`), keeping view grammar metamodel-owned and folding, layout, and rendering DS-owned per `spec/SPEC_ENGRAM_PROFILE_VIEW_MECHANISM.md` §0.1.
- **Proposed 3D display format (to decide with DS, §15):** glTF 2.0 binary (`model/gltf-binary`) for scenes and STL (`model/stl`) tolerated for isolated printed parts, both addressed strictly by `sourceRef` + `sha256`.

### 10.2 Fixed `placement` Schema

One canonical JSON schema on `Occurrence.placement`:

```json
{
  "translation": [0, 0, 0],
  "rotation": [0, 0, 0, 1],
  "lengthUnit": "mm"
}
```

- `translation`: 3 finite numbers `[x, y, z]`, relative to parent frame.
- `rotation`: unit quaternion `[x, y, z, w]` (`|‖q‖ - 1| <= 1e-6`), right-handed frame, zero scaling.
- `lengthUnit`: UCUM length code (e.g., `"mm"`, `"m"`).
- **Up-axis choice (`Y`-up vs `Z`-up):** deferred to the single agreement inside `manufactured-read-v1` with the DS (§15).

### 10.3 Annotations

`Annotation` (`note | warning | caution | callout`) is authored via engram's standard patch flow (never direct write to derived views), attaches to at least one `Operation`, `Occurrence`, `Item`, or `Feature`, and is emitted verbatim in `manufactured-read-v1`.

### 10.4 Customization Without Forking Core (G0 §3)

Derived domain profiles pin `engram:manufactured@0.1.0` and apply only G0 §3.2's closed delta operations (`spec/SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md:524-527`): `add`, `narrow`, `rename-with-mapping`, `deprecate-term`. G0 states S-1 ("A child may add types and relations and narrow constraints.", `:457`) and S-2 ("A child may not remove a parent type, widen a cardinality, or redeclare an attribute.", `:458`).

**`[JUDGMENT]` Enum-narrowing rule:** Neither S-1 nor S-2 mentions enumerations verbatim. This specification treats a declared `data_model.enums` value list as a constraint under S-1 ("narrow constraints"): narrowing means declaring a subset of the parent's enum values, and any declared value outside the parent domain refuses. Because G0 §3.4 does not define a dedicated enum-widening error code, `src/manufactured/derive-check.ts` (L7) implements this enum-subset validation directly.

| Example derived profile | Adds | Narrows |
|---|---|---|
| `manufactured-robot-kit` | actuator torque, voltage, travel, protocol; `featureClass` values (output shaft, horn) | `joinMode ⊂ { screw, press-fit, magnet, solder, plug, axle }` |
| `manufactured-brick` | stud grid pitch, plate height, color | `joinMode ⊂ { stud-interlock, axle, snap-fit }`; grid-snapped `placement` |
| `manufactured-maintenance` (phase 2) | zone, interval, authorization code, task reference | narrowed per third-party maintenance manual (`source-gap`) |

---

## 11. Standards Crosswalk Table

> **Notice:** No licensed standard text was opened for this specification. **Every row below is `unverified against the standard text`.** Only standard names, editions, entity/concept names, and clause numbers are cited — zero standard text is copied.

| Engram concept | External standard mapping (name, edition, entity/clause only) | Status |
|---|---|---|
| `Item` + `revision` + `makeOrBuy` | ISO 10303-242 (STEP AP242): `product`, `product_definition_formation`, `product_definition_formation_with_specified_source`, `product_definition`; ISO 10303-239 (PLCS): `Part`, `Part_version`, `Part_view_definition`; ERP item master | unverified against the standard text |
| `BomLine` | ISO 10303-242: `next_assembly_usage_occurrence`, `quantified_assembly_component_usage` *(note: `promissory_usage_occurrence` omitted — rejected in v2)*; ISO 10303-239: `Next_assembly_usage`; ERP BOM line | unverified against the standard text |
| `Occurrence.placement` | ISO 10303-242: `context_dependent_shape_representation`, `item_defined_transformation`, `axis2_placement_3d`; glTF 2.0 `node` (TRS/matrix) | unverified against the standard text |
| `Feature` | ISO 10303-242 / Part 224: `shape_aspect`, `datum_feature`; ISO 10303-239: `Interface_connector`, `Zone` | unverified against the standard text |
| `Characteristic` (declared) | ISO 10303-242: `property_definition`, `property_definition_representation` | unverified against the standard text |
| `Requirement` (tolerances) | ISO 10303-242 PMI: `dimensional_size`, `geometric_tolerance` | unverified against the standard text |
| `Interface` & kinematics | ISO 10303-242 / Part 105: `kinematic_pair`, `revolute_pair`, `prismatic_pair`; URDF `<joint>` (`revolute`, `prismatic`, `fixed`) | unverified against the standard text |
| `AssemblyPlan`, `Operation` | IEC 62264 (ANSI/ISA-95): operations definition & segments; ISO 10303-239 (PLCS): `Task_method`, `Task_step`, `Resource_item`; S1000D procedural data modules; ERP routing | unverified against the standard text |
| `WorkCentre` hierarchy | IEC 62264-1 / ANSI/ISA-95.00.01: `Enterprise` → `Site` → `Area` → `Work Center` (`Production Line`, `Process Cell`) → `Work Unit` (`Work Cell`, `Unit`) | unverified against the standard text |
| `OperationRecord` | IEC 62264: operations performance (operation responses) | unverified against the standard text |
| `ProducedUnit` (lot) | IEC 62264-1/-2: `Material Lot`, `Material Sublot` (with `Test Specification` / `QA Test Result` pairing) | unverified against the standard text |
| `ProducedUnit` (serial) | ISO 10303-239 (PLCS): `Product_as_individual`, `Product_as_realized` | unverified against the standard text |
| `verifies` pairs (control plan) | IATF 16949:2016 (§8.5.1.1 & Annex A); AIAG *Control Plan Manual* (1st ed., 2024) — Prototype / Pre-launch / Production; inspection plan as metrology subset | unverified against the standard text |
| First-article accountability (`ProducedUnit` + `Measurement` + `Nonconformity`) | SAE AS9102 Rev C (2023): Form 1 (Part Number Accountability), Form 2 (Product Accountability), Form 3 (Characteristic Accountability) | unverified against the standard text |
| `criticality` | SAE AS9100D (§8.1, §8.5.1) & AS9103 (*Critical Items*, *Key Characteristics*); IATF 16949:2016 (§8.3.3.3, *Special Characteristics*) | unverified against the standard text |
| `Nonconformity`, `disposition`, `deviationPermitRef` | ISO 9001:2015 (§8.7, §8.7.2); ISO 9000:2015 (§3.12.5 concession, §3.12.6 deviation permit, §3.12.8 rework, §3.12.9 repair) | unverified against the standard text |
| Metrology calibration (`instrumentRef`, deferred check) | ISO 9001:2015 (§7.1.5) | unverified against the standard text |
| Measurement plans & results (`Requirement` → `verifies` → `Measurement`) | ISO 23952:2020 (QIF v3.0): `QIF MBD`, `QIF Plans`, `QIF Resources`, `QIF Rules`, `QIF Results`, `QIF Statistics`, persistent `QPId`; DMIS (ISO 22093) | unverified against the standard text |
| As-designed / as-planned / as-realized views | ISO 10007:2017 (§5.3–§5.5 configuration baselines & status accounting) combined with PLM/CMII and ISO 10303-239 (PLCS) | unverified against the standard text |
| AP242 process & quality boundary | ISO 10303-242 Ed. 2/3 includes limited `process_plan` hooks; detailed machining/inspection execution belongs to ISO 10303-238 (STEP-NC), inspection results to ISO 23952 (QIF) / ISO 22093 (DMIS), and individual as-built/NC lifecycle to ISO 10303-239 (PLCS) | unverified against the standard text |
| `Offer`, `CostBasis` | Outside core ISO 10303-242 / S1000D / URDF / glTF; ERP domain (supplier rates, lot size, cost rollup) | unverified against the standard text |
| Units | UCUM (ASCII grammar); QUDT (RDF ontology referencing UCUM) | unverified against the standard text |
| Currencies | ISO 4217 (3-letter codes and minor units; no FX rates or sources) | unverified against the standard text |
| 3D display asset | glTF 2.0 (`scene`, `node`, `extras` carrying `occurrenceId`) | unverified against the standard text |
| Robot kinematic exchange | URDF (`<link>`, `<joint>`) | unverified against the standard text |

---

## 12. Reference nomenclature interop

This section is reserved. Reference nomenclature interoperability is specified separately in `spec/SPEC_ENGRAM_MANUFACTURED_REFERENCE_INTEROP.md` (authored in a parallel lane; not duplicated here).

---

## 13. Lot Plan (L1..L10)

**Common rules:** Node/TS only, zero Python, RED test written before implementation, **<= 150 counted lines per code file**, synthetic fixtures only, no customer/insurer/aircraft names. Lots L9 and L10 are deferrable without blocking L1–L8.

**`profile.yaml` line-budget guard:** `profiles/togaf/0.1.0/profile.yaml` declares 9 node types in 126 lines using YAML anchors and flow syntax. The 150-line cap targets code modules; for `profiles/manufactured/0.1.0/profile.yaml` (16 node types, 47 relations), keep the same compact anchored style and report before writing if it exceeds 150 lines rather than trimming types or relations. Before starting L1, verify in a quick test that `validateOntologyProfile` accepts nullable multi-FK nodes, `decimal(38,10)` / `(18,4)`, and `json` attributes.

| Lot | Goal | Files (<= 150 counted lines each) | Named RED tests | Gate |
|---|---|---|---|---|
| **L1** | Declare `engram.manufactured/0.1.0` (`design`, `plan`, `cost`, `representation`), publish in `draft` | `profiles/manufactured/0.1.0/{profile.yaml,manifest.json,semantics.json,discovery.json,README.md}`, `src/manufactured/{assets,registry,release}.ts`, `registry/entries.v1.json` entry | `declares the sixteen node types with exact keys`; `declares six about and six requirementAbout relations with single endpoints`; `refuses two items with the same part number and revision`; `no structural design type references a plan type` *(checks `Item`, `BomLine`, `Occurrence`, `Feature`, `Configuration`, `Interface`, `CharacteristicDef`; `Requirement` excepted per §5.2 item 3)*; `allows operationId only on process Requirement and Characteristic rows`; `resolves the release only under its exact pin and digest` | `npx vitest run tests/manufactured/profile.test.ts && npm run lint` |
| **L2** | Structure rules, `Configuration`, effectivity dates | `src/manufactured/{diagnostics,structure-rules,structure-checks,configuration}.ts` | `refuses a bill of materials cycle`; `refuses two default choices in one alternative group`; `refuses a configuration selecting two lines of one group`; `refuses more occurrences than the line quantity`; `refuses a placement outside the fixed schema`; `refuses an effectivity range with effectiveFrom after effectiveTo` | `npx vitest run tests/manufactured/structure.test.ts && npm run lint` |
| **L3** | Characteristics, `Requirement`, units, exact-decimal rollup & override | `src/manufactured/{characteristics,requirements,rollup,units}.ts` | `derives assembly mass as a sum over installed quantities`; `never persists a derived value`; `keeps direct and derived values and warns on divergence`; `returns an envelope when a one-of group is unresolved`; `excludes an optional line unless selected`; `refuses a rollup across incompatible units`; `flags a declared value outside the requirement limits`; `accepts a requirement on a line or an occurrence`; `refuses a requirement whose unit mismatches its definition` | `npx vitest run tests/manufactured/rollup.test.ts && npm run lint` |
| **L4** | Interfaces, assembly plan, control plan, MBOM view, annotations | `src/manufactured/{interfaces,process,control-plan,manufacturing-view,annotations}.ts` | `refuses an interface joining occurrences of two assemblies`; `refuses a precedence contradicting the sequence`; `refuses an operation acting on an occurrence outside its assembly`; `reports occurrences and lines never installed by any operation`; `refuses an annotation without a target`; `flags a critical requirement no operation verifies`; `exempts a critical or major requirement when verificationMethod is calculation`; `lists the control plan as operation and requirement pairs`; `projects the manufacturing view without storing a second tree`; `keeps manufacturing-only lines out of the design view` | `npx vitest run tests/manufactured/process.test.ts && npm run lint` |
| **L5** | Offers, FX conversion, parts + labour cost rollup | `src/manufactured/{cost,offers}.ts` | `total cost equals parts plus labour under one cost basis`; `divides a pack price by its pack quantity`; `selects the offer by the declared policy`; `adds sub-assembly labour once and never double counts a bought item`; `refuses mixed currencies without a dated rate`; `unknown price yields a partial total with counts` | `npx vitest run tests/manufactured/cost.test.ts && npm run lint` |
| **L6** | Read-only DS contract (`manufactured-read-v1`) | `contracts/studio/manufactured-read-v1.json`, `src/manufactured/read.ts`, `studio/src/host/product.js` | `returns tree, direct and derived characteristics, requirements, steps with their occurrences, annotations and geometry references`; `never returns geometry bytes`; `refuses a geometry reference whose digest mismatches`; `a reader grants no write capability` | `npx vitest run tests/manufactured/read.test.ts && npm run lint` |
| **L7** | Derived domain extension proof + lossless sheet round-trip *(implements enum-subset validation in `derive-check.ts`: narrowing = declared subset of parent values; any value outside parent domain refuses)* | `profiles/manufactured-robot-kit/0.1.0/*`, `src/manufactured/{derive-check,sheet-rows}.ts` | `adds servo characteristics without redeclaring a core attribute`; `refuses a widened core enumeration`; `round-trips items, lines, requirements and operations through sheet rows` | `npx vitest run tests/manufactured/derive-sheet.test.ts && npm run lint` |
| **L8** | Product-structure STEP text reader & ERP mapping *(no TS tessellation, zero Python)* | `profiles/manufactured/0.1.0/mapping-step.json`, `src/manufactured/step-tree.ts` | `maps a product structure tree to items, lines and placements`; `ignores geometry entities without failing`; `keeps unmapped entities as preserved-unvalidated`; `refuses an unpinned mapping file` | `npx vitest run tests/manufactured/step.test.ts && npm run lint` |
| **L9** *(deferrable)* | Record profile `engram.manufactured-record/0.1.0` (7 node types incl. `Person` and `Participation`, 12 FK relations) + binder (`definitionSnapshotRef`, lot splits, effectivity) | `profiles/manufactured-record/0.1.0/{profile.yaml,manifest.json,semantics.json,README.md}`, `src/manufactured-record/{assets,registry,binder}.ts`, `registry/entries.v1.json` entry | `refuses a record bound to an unpinned definition`; `refuses a ProducedUnit without definitionSnapshotRef`; `accepts a ProducedUnit without configurationRef for a variant-less item`; `refuses a measurement whose requirement is absent from the pinned version`; `refuses a component installed at an unknown occurrence`; `checks bomLineRef matches occurrenceRef when both are set`; `allows split lots consuming the same occurrence with distinct componentUnitId`; `accepts manufacturing-only installed component keyed by bomLineRef`; `flags mfg-effectivity-out-of-range when builtAt falls outside BomLine dates`; `declares Person with display name, optional organisation and roles keyed by id only`; `keeps two distinct persons with the same displayName as separate rows`; `rejects a Person whose roles JSON is not an array of distinct non-empty strings with mfg-person-roles-invalid`; `links several participants to one operation record via participatesInOperation in sequence order`; `links a measurement to its inspector via participatesInMeasurement and ofPerson`; `links a nonconformity to its approver via participatesInNonconformity and ofPerson`; `rejects a Participation with zero or two host FKs with mfg-participation-arity`; `accepts an OperationRecord, Measurement, or Nonconformity with zero Participation rows` | `npx vitest run tests/manufactured-record/binder.test.ts && npm run lint` |
| **L10** *(deferrable)* | Computed verdicts, rework supersession, nonconformities, end-to-end traceability | `src/manufactured-record/{conformity,trace}.ts` | `computes the verdict from the requirement limits`; `accepts an attribute pass-fail measurement with null value`; `warns mfg-verdict-indeterminate on a nominal-only requirement without blocking completeness`; `warns when a stated verdict contradicts the computed one`; `flags a nonconforming measurement without a decision`; `requires reverificationMeasurementRef on rework or repair`; `handles deviationPermitRef pre-production waivers`; `rejects branched or cyclic supersedesMeasurementId chains`; `traces a serial number back to its requirement and forward to every measurement`; `traces an operation record, measurement, or nonconformity to the person who performed, measured, or decided it (via Participation)`; `no definition type references a record type` | `npx vitest run tests/manufactured-record/trace.test.ts && npm run lint` |

**L8 boundary note:** `step-tree.ts` parses only the product-structure subset of text STEP files (items, revisions, assembly usages, rigid placements). Display geometry arrives pre-converted and referenced by `Representation.sourceRef` + `sha256`; the external conversion tool remains `source-gap` under the zero-Python rule.

**Open Track items referenced in `DOSSIER-mfg-ontology-v2.md` §2 (`[FACT]`):** generic `01MA8FPN4VNHRECCHTCTH83QYE` → L1–L5; N1 `01MA7SR0099PCMSDPHYC0VQKT3` → L1, L8; N2 `01MA7SR06SXRPJBP8ZX4Q2WNFY` → L4; A2 `01MA7TTGWZ7M1EB9TZTTC4D6FN` → L7; PLM/ERP `01M6YM5VTH99ACDG8ZX6DXBY5X` → L8. *(Do not touch `.track/` from this lane.)*

---

## 14. Acceptance Criteria Tied to the Owner's Words

| Owner phrase (verbatim) | Verifiable criterion | Lots |
|---|---|---|
| « ontologie parts / assemblage feature … caractéristiques » | Synthetic fixtures load with zero blocking diagnostics; every part carries typed characteristics with UCUM units. | L1–L3 |
| « caractéristiques propres, héritées ou pas » | Derived mass (`313.7 g` on synthetic `stp-mp8`) and direct override coexist with both origins visible and divergence warned; two `Configuration`s yield two rollups without editing any `BomLine`. | L3 |
| « ontologie de l'assemblage », « mettre en étapes » | An ordered `AssemblyPlan` installs every resolved `Occurrence`; any omitted occurrence emits `mfg-uninstalled-occurrence`; `precedes` matches `sequence`. | L4 |
| « possibilité d'annoter » | An `Annotation` attached to an operation, occurrence, item, or feature appears verbatim in `manufactured-read-v1`. | L4, L6 |
| « prix des pièces et coût (charge) des étapes » | Cost rollup reproduces `94.47 USD` (`procured`) / `90.42 USD` (`installed`, exact `90.422`) on the synthetic `stp-mp8` equivalent and adds labour charge (`169.47 USD` at synthetic `30 USD/h` for `150` person-min) without double-counting `buy` items. | L5 |
| « représentation … en 2D ou 3D design system » | `manufactured-read-v1` supplies BOM tree, fixed `placement` transforms, and SHA-256-checked geometry references (zero mesh bytes); the DS renders with no other source. | L6 (+ DS lot) |
| « chaque pièce extractible, zoomable, avec ses métadonnées » | Selecting an `Occurrence` returns item identity, characteristics (direct + derived), requirements, verdicts (if bound), offers, annotations, and geometry reference. | L6 |
| « manuel d'assemblage à partir de deux ontologies » | Paginated manual builds deterministically from `design` + `plan`, naming each step's `actsOn` occurrences, `consumes` bulk lines, tools, and annotations. | L4, L6 |
| « pour tout objet manufacturier », « personnalisables » | Derived domain extension (`manufactured-robot-kit`) adds domain characteristics without modifying `engram.manufactured/0.1.0`; widening a core enum refuses. | L7 |
| « caractéristiques et exigences relatives à la structure » | `Requirement` and `Characteristic` share subject and `CharacteristicDef`; design margin / out-of-limits diagnostics compute cleanly. | L3 |
| « PLM to MES to QA » | EBOM, MBOM + control plan, and as-built views derive from one dataset with zero copied BOM lines. | L4, L9 |
| « pouvoir tracer les choses » | End-to-end test `traces a serial number back to its requirement and forward to every measurement` passes; every broken link among T1–T9 emits its declared diagnostic code. | L9–L10 |

---

## 15. Open Questions

1. **Default cost basis:** `procured` (`94.47 USD` in §6.5) vs `installed` (`90.42 USD`, exact `90.422`)? Confirm that labour remains time-only (`personMinutes`) when `laborRatePerHour` is omitted.
2. **Addendum `manufactured-read-v1` to `SPEC_STUDIO_DS_BRIDGE_CONTRACT.md`:** Confirm with the DS team: read-only product reader shape, glTF 2.0 binary (+ tolerated STL for isolated parts) as display asset formats, vertical up-axis (`Y` vs `Z`), optional `viewHint` camera/explode framing field, and rendering of requirements + computed verdicts on a selected occurrence.
3. **Record profile timing:** Implement L9–L10 immediately after L1–L8, or ship L1–L8 first (design, routing, requirements, control plan, cost) and activate L9–L10 when serialized build tracking starts?
4. **G0 admission & store constraints for `engram.manufactured-record/0.1.0` (`source-gap`):** Verify whether a binder-linked record profile passes G0 admission as a standard `engram.data-model/0.1.0` profile without a new receipt arm, and confirm retention/volume bounds for large serial/measurement ledgers.
5. **Multi-sample inspection (`n > 1`):** `0.1.0` assumes one active `Measurement` per `(unitId, requirementRef)` (rework chains use `supersedesMeasurementId`). Statistical sampling plans (multiple concurrent measurements per unit/lot and requirement) require an explicit `sampleIndex` / sampling rule in a later revision.
6. **Metrology calibration validity (ISO 9001:2015 §7.1.5):** `instrumentRef` is an opaque string in `0.1.0`; checking calibration validity at `measuredAt` is deferred until regulated-QA scope requires it.
7. **Deviation permit entity vs opaque ref:** `deviationPermitRef` is an opaque string in `0.1.0`. Promote to a typed `DeviationPermit` record (effective quantity/date window, approving authority, affected requirements/lines) if pre-production waivers become frequent.
8. **Trigger to split `plan` into its own profile:** Revisit Option 2 (§1.4) only if an early user needs asynchronous routing releases against a frozen design version or deep factory BOM restructuring beyond step projection.

---

## Revision log (round 2)

Addresses independent review `.tmp/REVIEW-mfg-spec.md` (verdict: `CHANGES REQUIRED`) and conductor rulings on round 2. All repository line citations were re-verified against `src/model-schemas.ts`, `src/ontology-profile.ts`, `src/togaf/registry.ts`, `spec/SPEC_ONTOLOGY_GUARDIAN_G0_CONTRACTS.md`, and `spec/SPEC_ENGRAM_PROFILE_VIEW_MECHANISM.md`. Companion spec `spec/SPEC_ENGRAM_MANUFACTURED_REFERENCE_INTEROP.md` was checked for consistency and left unmodified.

| Finding ID | Disposition | Change made (or reason) |
|---|---|---|
| **MAJOR-1** | Fixed (conductor ruling) | Added enum `verificationMethod` (`control-plan`, `calculation`, `incoming-inspection`, `none`) in §3.2 and non-nullable `verificationMethod: enum(verificationMethod)` on `Requirement` in §3.3 (also clarified `valueKind` `"money"` uses ISO 4217 `unit` to align with §7.5 row 1). Updated T3 (§8.1) to exempt only `verificationMethod = "calculation"` (`incoming-inspection` requires an `Operation` with `verifies` in `0.1.0`), updated §7.5 row 1, updated §8.2 rule 1 so calculation-verified requirements are satisfied when a direct/derived `Characteristic` exists with no T2 error and no failing `Measurement`, and added the matching L4 RED test in §13. |
| **MAJOR-2** | Fixed (conductor ruling) | Defined **verifiable** `Requirement` identically in §7.3 and §8.2 (bounded scalar with `valueKind` in `{ "quantity", "money" }` and at least one bound, or attribute pass/fail). Added companion warning diagnostic **`mfg-verdict-indeterminate`** in §8.3, wired into §7.3 step 2 and §9.2 B9. Added the explicit non-bounded completeness rule in §8.2 (nominal-only scalar requirements are excluded from rule 1's active-`conforming` gate so they do not deadlock, while rule 2 still blocks `complete` if a `Nonconformity` is opened against such a measurement). Added the matching L10 RED test in §13. |
| **MAJOR-3** | Fixed (conductor ruling) | Re-cited G0 `S-1` (`:457`), `S-2` (`:458`), and §3.2 (`:524-527`) verbatim in §2 item 9 and §10.4. Tagged the enum-domain reading as `[JUDGMENT]` (neither S-1 nor S-2 names enumerations verbatim). Explicitly assigned enum-subset validation (narrowing = declared subset of parent values; any value outside the parent domain refuses) to `src/manufactured/derive-check.ts` in §10.4 and §13 L7, noting G0 §3.4 has no built-in enum-widening error code. |
| **MINOR-1** | Fixed (+ extra verified drifts) | Updated `src/model-schemas.ts` line citations in §2: item 2 `79-91` → `69-70, 74-95` (`decimal` at `88-93`); item 3 `71` → `72`; item 4 `154-156` → `170-176` (`:174`); item 5 `164-174` → `177-195` (`:188`, `:193`, `:194`); item 6 `177-194` → `198-223` (extra drift found during verification) and `146-148` → `164-165` (`nonNull = true` at `:210`); item 7 cited `:146` and `:164`. Also fixed `:154` → `:174` in §3.4 (two occurrences) and tightened `src/togaf/registry.ts:62-86` → `:64-71, 77-86` (§1.5) and `:73-86` → `:77-86` (§9.2 B1). Quoted G0 decision G2 (`:22`), invariants `I-6` (`:79`), `I-9` (`:82`), `I-12` (`:85`), and §0.2 (`:62`) verbatim. |
| **MINOR-2** | Fixed | Reworded §2 item 9 to list the maintenance verbs per enum rather than collectively (`operationKind`: `remove`, `inspect`; `occurrenceRole`: `remove`, `inspect`; `interfaceEffect`: `break`, `check`). |
| **MINOR-3** | Fixed | Clarified §5.2 item 2 as "the 7 structural `design` types (`Requirement` excepted — see item 3)" and updated the L1 RED test name to `no structural design type references a plan type`, naming all 7 types explicitly. |
| **MINOR-4** | Fixed | Relabeled the §3.1 Mermaid edges to `requirementAboutItem`, `requirementAboutOperation`, `aboutItem`, and `aboutOperation`, added the missing `annotatesItem` and `annotatesFeature` edges (labeling all four `annotates*` edges), and added a scope note explaining that the remaining four design-side FKs of `Requirement` and `Characteristic` are omitted for readability. |
| **MINOR-5** | Fixed | Specified explicit precedence on `InstalledComponent` (§4.2, §8.1 T7, §9.2 B6): when both `occurrenceRef` and `bomLineRef` are non-null, uniqueness uses the `occurrenceRef` tuple and the binder verifies `occurrenceRef.bomLineId === bomLineRef` (otherwise `mfg-as-built-mismatch`), plus a matching L9 RED test. |
| **MINOR-6** | Fixed | Made `ProducedUnit.configurationRef` nullable (`configurationRef?: str`) in §4.2 so variant-less items require no dummy `Configuration` row; updated §8.1 T5/T9, §8.2 rule 1, and §9.2 B5/B7 to resolve non-optional and `isDefaultChoice = true` `BomLine`s of `itemRef` when `configurationRef` is `null`, plus a matching L9 RED test. |
| **MINOR-7** | Fixed | Added `spec/SPEC_ENGRAM_PROFILE_VIEW_MECHANISM.md` (§0.1, §0.3) to §1.5 (citing `src/model-schemas.ts:268` and `src/ontology-profile.ts:338`) and added a one-line alignment note in §10.1 confirming `manufactured-read-v1` carries pins and references only with no `views` block in `profiles/manufactured/0.1.0/profile.yaml`. |

## Round 3 minors (conductor-ruled)

Addresses the "New defects introduced by the round-2 revision" findings in `.tmp/REVIEW2-mfg-spec.md` (verdict: `APPROVE WITH MINORS`). Each finding was re-verified first-hand against `src/model-schemas.ts` before editing.

- **MINOR-8** → §2 item 2 reworded: the claim is now scoped to the `LogicalType` union accepted by `validateLogicalType` (`src/model-schemas.ts:44-51, 74-95`), which has no `quantity`/`struct`/`array` kind, with the explicit note that `NativeScalarSchema` (`src/model-schemas.ts:5-11`) declares `quantity` (`:8`) and `struct` (`:11`) for other consumers while `validateLogicalType` refuses them (`:79`). Verified: `quantity` at `:8`, `struct` at `:11`, refusal at `:79`.
- **MINOR-9** → §8.2 rule 1: added the precedence sentence — when a calculation-verified requirement has a failing `Measurement` covered by a decided `Nonconformity`, bullet 3 governs (the measurement path) and the calculation exemption of bullet 1 does not apply.
- **MINOR-10** → §7.5 row 1 "Computed verdict" cell changed from "conforming by design (no T2)" to "— (no measurement; T2 absent at design time)", so the cell no longer mixes a design-time T2 absence with the three-value `computedVerdict` vocabulary of §7.3.

---

## Revision log (owner direction 20/12: ontology vs use)

Addresses the owner direction of 2026-12-20 (verbatim in §1.3): « tu confonds le logiciel libre et son emploi. L import export est fait pour l intelligence comprenant l intelligence des nom. Fais la part des choses entre l ontologie et son emploi » — the ontology must be able to carry everything, **including the names of operators, inspectors, approvers, and other people**; whether a given deployment masks or refuses personal data is a matter of **use**, not of the open-source software. **Conductor decision (reversible):** the ontology carries persons; engram ships **no** masking/refusal rule; a deployment handles its personal data on its side.

| # | Change | Sections |
|---|---|---|
| 1 | Removed every rule that forbade personal names in the record profile: the `OperationRecord` "Privacy rule" (former §4.2), the §4.4 bullet "No personal names, emails, or operator identifiers enter `engram.manufactured-record/0.1.0`", and the `README.md` "privacy rule" pack note. | §4.2, §4.4, §4 pack layout |
| 2 | Added first-class node type `Person` (`id`, `displayName`, optional `organisation`, `roles` JSON string array) to `engram.manufactured-record/0.1.0` — record profile grows from 5 to **6 node types**. *(Round 2 supersession: the `unique: [[displayName, organisation]]` tuple was removed — identity is the `id` key only — and `Participation` was added as a 7th type; see the round-2 Person revision log below.)* | §4.2 |
| 3 | Added nullable person FKs and their relations, each with exact one source and one target type (`src/model-schemas.ts:174`), no typed cross-profile edge: `OperationRecord.performedByPersonId → Person` (`performedBy`), `Measurement.measuredByPersonId → Person` (`measuredBy`), `Nonconformity.decidedByPersonId → Person` (`decidedBy`) — intra-profile relations grow from 8 to **11 FK-backed**. `performerRole` (on `OperationRecord`) and `authority` (on `Requirement`, `Nonconformity`) are kept as role/title **attributes** alongside the person FKs. *(Round 2 supersession: the scalar `*ByPersonId` FKs were replaced by `Participation` rows with one typed relation per host — see the round-2 Person revision log below.)* | §4.2, §4.3, §3.1 diagram, §7.1 |
| 4 | Stated in scope and non-goals: "personal-data handling is a usage concern outside this ontology"; engram ships no masking, refusal, or redaction rule. | §1.1 item 5, §1.2, §1.3, §4.4 |
| 5 | Updated type/relation counts everywhere (5 → 6 record types, 8 → 11 record relations) and added the matching RED tests to lots L9 and L10. *(Round 2 supersession: counts are now 7 record types / 12 relations with `Participation`, and the RED tests were renamed accordingly — see the round-2 Person revision log below.)* | §1.4, §3.1, §4 pack layout, §4.2 heading, §4.3, §13 L9–L10 |
| 6 | Companion interop spec `spec/SPEC_ENGRAM_MANUFACTURED_REFERENCE_INTEROP.md` amended in parallel: B2MML `PersonnelActual` / QIF `Inspector` map losslessly onto `Person`; the personal-identifier open question is recorded as decided by the owner; the fixtures open question is recorded as decided by the conductor (synthetic in-repo fixtures only for now). | companion spec §2.4, §2.5, §8.2, §8.3 |

---

## Revision log (Person amendment, round 2)

Addresses the independent review `.tmp/REVIEW-persons.md` (verdict: `CHANGES REQUIRED`) and the conductor rulings of 2026-12-20: (1) several people per record are modelled as a first-class `Participation` node type — one row per (person, host record), with one typed relation per host type so every relation keeps exactly one source and one target type (`src/model-schemas.ts:174`) and B2MML `PersonnelActual` / QIF `Inspector` lists round-trip exactly, order included; (2) `Person` identity is a key (native identifier when the source provides one, otherwise a stable derived key per interop §5.1), never `displayName`/`organisation` — homonyms stay distinct; (3) every new mapping gets named RED tests (QIF `Inspector` in I6, `Person` edge cases in L9, quad-08 persons in I7). Every finding was verified first-hand against `src/model-schemas.ts` (`:146`, `:164-165`, `:170-176`, `:174`, `:177-195`, `:193-194`, `:198-223`) and `src/diagram-pivot/codes.ts:46` before editing. Companion spec `spec/SPEC_ENGRAM_MANUFACTURED_REFERENCE_INTEROP.md` amended in parallel.

| Finding ID | Disposition | Change made |
|---|---|---|
| **BLOCKING-1** (`performedBy` `out: 0..1` contradicts multi-person `PersonnelActual`) | Fixed (conductor ruling 1) | Removed the scalar `performedByPersonId` / `measuredByPersonId` / `decidedByPersonId` FKs from `OperationRecord` / `Measurement` / `Nonconformity` (§4.2) and the relations `performedBy` / `measuredBy` / `decidedBy` (§4.3). Added node type **`Participation`** (§4.2): one row per (person, host record) with `personId` (non-nullable), exactly one of `operationRecordId` / `measurementId` / `nonconformityId` (nullable host FKs, exact-one arity enforced by `mfg-participation-arity`, mirroring the `Requirement`/`Characteristic`/`Representation` exact-one subject-FK pattern of `mfg-subject-arity`), optional `role`, optional `sequence` (`>= 1`, unique per host). Relations #9–#12 (§4.3): `participatesInOperation`, `participatesInMeasurement`, `participatesInNonconformity` (each `Participation` → one host type, `out: 0..1`, `in: 0..many` per `src/model-schemas.ts:193-194`) and `ofPerson` (`Participation.personId → Person`, `1..1`). Record profile grows 6 → **7 node types**, 11 → **12 FK relations**; counts updated in §1.1, §1.4, §3.1 diagram, §4 pack layout, §4.2 heading, §4.3, §13 L9. |
| **MAJOR-1** (`unique: [[displayName, organisation]]` breaks homonyms) | Fixed (conductor ruling 2) | `Person` now declares `key: [id]` only — no `unique` tuple, no name-based uniqueness, no diagnostic rejecting a same-name second person (§4.2). Identity is the `id` key: native identifier when the source provides one, otherwise a stable derived key per interop §5.1 `"person"` scope; homonymous persons stay distinct rows. |
| **MAJOR-2** (incomplete lossless mapping: `organisation`, §5.1 scope, `performerRole` vs `roles[]`, count vs rows, QIF `decidedBy`) | Fixed | All five gaps closed in the companion interop spec: `Person.organisation` mapped from QIF `InspectingOrganization` and reported in `report.notCovered` for B2MML (§2.4.1, §2.5.1); `"person"` and `"participation"` scopes, missing-ID fallback, and Law 2b canonical person ordering added to §5.1; exact `performerRole` / `Participation.role` / `Person.roles[]` precedence specified (§5.1 item 4, §2.4.1); `PersonnelActual` count-vs-rows export reconstruction specified (§2.4.1); QIF `Nonconformity` approver links declared outside $\Sigma_{\texttt{qif3}}$ and reported in `notCovered` (§2.5.1). |
| **MAJOR-3** (missing RED tests: I6 `Inspector`, L9 edge cases, I5 multi-performer/homonym, quad-08 persons) | Fixed (conductor ruling 3) | L9 (§13) gains named RED tests: `keeps two distinct persons with the same displayName as separate rows`; `rejects a Person whose roles JSON is not an array of distinct non-empty strings with mfg-person-roles-invalid`; `links several participants to one operation record via participatesInOperation in sequence order`; `rejects a Participation with zero or two host FKs with mfg-participation-arity`. Interop I5 gains `keeps two distinct PersonnelIDs sharing one Name as separate Person rows that round-trip distinctly (homonym rule)` and `round-trips several PersonnelActual elements on one SegmentResponse through ordered Participation rows`; I6 gains `maps QIF Inspector losslessly onto a Person row linked via participatesInOperation and participatesInMeasurement (through Participation and ofPerson) and round-trips it byte-identically`; I7/P7 and §6.2 quad-08 gain synthetic `Person`/`Participation` rows (two named operators incl. one homonym pair + anonymous count entry in B2MML; one `Inspector` in QIF). |
| **MINOR-1** (decided items 3 and 6 still inside §8.3) | Fixed (companion spec) | Interop §8.3 now contains only open items (renumbered 1–4); former items 3 and 6 moved to new **§8.4 Recorded Decisions** as D1 and D2 with their historical numbers preserved; all cross-references (`§7.3` common rules, revision-log rows) updated. |
| **MINOR-2** (`blocked` kind unused in §3.4) | Fixed (companion spec) | Interop §3.4 now states explicitly that `blocked` is kept for taxonomy parity with `src/diagram-pivot/codes.ts:46` (`CODEC_DIAGNOSTIC_KINDS`) and has zero assigned `mfg-interop-*` codes in `0.1.0`. |
| **MINOR-3** (stale counts and omissions) | Fixed | §1.3 heading now reads "Owner Decisions (2026-12-19 and 2026-12-20, Verbatim Quotes)"; §1.4 Option 1 count updated to 23 node types (16 definition + 7 record); §1.6 divergence table row now lists `Person` and `Participation`; interop §3.2 Law 1 Class (A) enumeration now includes persons and participations. |
| **MINOR-4** (§7.1 conflates host types; `Requirement.authority` boundary unstated) | Fixed | §7.1 "Authority field" cell now annotates each person link with its host type (`participatesInOperation` on `OperationRecord`, `participatesInMeasurement` on `Measurement`, `participatesInNonconformity` on `Nonconformity`, each via `ofPerson` to one `Person`) and states that definition-side `Requirement.authority` is free text that may name a role, body, or person with intentionally no FK to record-side `Person` (preserving L10 `no definition type references a record type` and G0 S-4). |
| **MINOR-5** (`Person.roles` validation contract unspecified) | Fixed | §4.2 `Person` row now states the four rules explicitly: (a) `[]` allowed; (b) elements non-empty and pairwise distinct; (c) array order preserved verbatim (never sorted) for deterministic Law 2a/2b `canonicalBytes` comparison; (d) invalid JSON fails with new diagnostic **`mfg-person-roles-invalid`** (`error`), added to the §8.3 catalog alongside **`mfg-participation-arity`**. |
| **MINOR-6** (L10 test name omits `OperationRecord`) | Fixed | L10 RED test broadened to `traces an operation record, measurement, or nonconformity to the person who performed, measured, or decided it (via Participation)`. |

---

## Revision log (Conductor-ruled resolutions, Person amendment, round 3)

Applies the conductor-ruled resolutions (no further review round) to the round-3 independent review `.tmp/REVIEW2-persons.md` (verdict: `CHANGES REQUIRED`). The review confirmed the ontology schema itself is structurally sound and fully compliant with `src/model-schemas.ts`; the round-1 `MAJOR-2` row was PARTIAL with two remaining round-trip defects (the new MAJOR-1 and MAJOR-2 below), plus four minors. Each finding was re-verified first-hand against the repository before editing (`src/model-schemas.ts`, `src/diagram-pivot/codes.ts:46`, and the §3.3/§4.2/§8.3/§9.2 rows of this spec). Companion spec `spec/SPEC_ENGRAM_MANUFACTURED_REFERENCE_INTEROP.md` amended in parallel.

| Finding ID | Disposition | Change made |
|---|---|---|
| **MAJOR-1** (mixed named + anonymous count-only `PersonnelActual` unspecified; contradicts `quad-08.b2mml.xml`) | Fixed (conductor ruling 1) | Companion interop §2.4.1 now specifies three export-reconstruction cases: (a) all named, (b) all anonymous, and (c) mixed named + anonymous count-only entries on the same `SegmentResponse`. In case (c) the named entries become `Person` + `Participation` rows while each anonymous count-only entry creates no placeholder `Person`/`Participation` row and is kept in the residual carrier as an ordered count record attached to the same `SegmentResponse`, so export rebuilds the original list in its original order. The `operators` invariant is stated in this spec §4.2 `OperationRecord`: `operators >= count(Participation rows on the operation)`, equality iff no anonymous count-only entry exists. An entry with a `Name` but no `PersonnelID` is not anonymous (it takes the §5.1 missing-ID fallback). The quad-08 case is described in interop §6.2 and covered by a named I5 RED test. |
| **MAJOR-2** (`performerRole` fallback fabricates roles absent from the source) | Fixed (conductor ruling 2) | Companion interop §5.1 item 4 rewritten: export never emits a role absent from the source; a role element is re-emitted only from `Participation.role` when that participation carries a role; `performerRole` is a read-side convenience only and is never written back; when `Participation.role === null` export emits no role element (exact absent/empty form preserved in `K.lexicalHints`); any fallback to `OperationRecord.performerRole` is reserved strictly for target schemas where the role element is syntactically mandatory and absent in `G`, never for an optional role the source omitted. This spec §4.2 `OperationRecord` row states the same rule. Named RED test added in interop I5: `export emits no role absent from the source`. |
| **MINOR-1** (dangling cross-reference from `quad-08.qif3.xml` to an absent I5 `participatesInNonconformity` test) | Fixed (companion spec) | Interop §6.2 item 3 now reads that `participatesInNonconformity` is covered by the L9/L10 RED tests, with the explicit reasons (B2MML §2.4.1 does not map `Nonconformity` in `0.1.0`; QIF carries no approver element per §2.5.1). |
| **MINOR-2** (inaccurate analogy to `Annotation` target-FK arity) | Fixed | §4.2 `Participation` row and the round-2 revision-log restatement now say the exact-one host-FK arity mirrors the `Requirement`/`Characteristic`/`Representation` exact-one subject-FK pattern (`mfg-subject-arity`) — verified: `Annotation` (§3.3) enforces at least one target FK (`mfg-annotation-target-missing`), not exact one. |
| **MINOR-3** (duplicate `(SegmentResponse, PersonnelID)` behaviour unspecified) | Fixed (companion spec) | Interop §5.1 item 2 and §2.4.1 now state explicitly that a source listing the same native person ID twice on one host record is refused on import with `mfg-participation-arity` (duplicate `(host, personId)` pair); the codec does not silently collapse or merge the entries, and duplicate-person multi-role entries are not modelled in `0.1.0`. |
| **MINOR-4** (§9.2 binder table omits record-side `Person`/`Participation` validation) | Fixed | §9.2 B5 now states that record-side schema and validator checks run at that step before B10 returns `ok: true`: `Person.roles` (`mfg-person-roles-invalid`), `Participation` host-FK arity and `(host, sequence)` / `(host, personId)` uniqueness (`mfg-participation-arity`), and `Participation.personId` plus host FK resolution (`mfg-trace-unresolved`). Optional L9 RED test added in §13: `accepts an OperationRecord, Measurement, or Nonconformity with zero Participation rows`. |
