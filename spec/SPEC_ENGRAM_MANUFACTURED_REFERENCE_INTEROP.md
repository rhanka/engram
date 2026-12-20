# SPEC — engram Manufactured Object Reference Nomenclature Interoperability & Bijectivity

| Field | Value |
|---|---|
| Document ID | `SPEC-ENGRAM-MANUFACTURED-REFERENCE-INTEROP` |
| Status | **Draft — companion design specification to `SPEC_ENGRAM_MANUFACTURED_PROFILE.md` (Option C "hybrid", 2026-12-19). Not admitted.** |
| Date | 2026-12-19 |
| Branch / Baseline | `design/manufactured-object-ontology` (`@sentropic/engram` `0.34.0`) |
| Target Profiles | `engram.manufactured/0.1.0` (`engram:manufactured@0.1.0`, definition) and `engram.manufactured-record/0.1.0` (`engram:manufactured-record@0.1.0`, append-only record) |
| Carrier Format | `engram.mfg-carrier/0.1.0` (derived directly from `engram.carrier/0.1.0` and `engram.sparx-carrier/0.1` patterns) |
| Runtime Dependency Policy | Node/TS only (`>=20`). Zero Python. **Zero new runtime npm dependencies** (§7.1). |
| Companion Profile Spec | `spec/SPEC_ENGRAM_MANUFACTURED_PROFILE.md` (defines schemas, types, relations, rollup, binder, lots L1..L10; §12 delegates to this file) |

---

## 0. Reading Guide and Evidence Tags

| Tag | Meaning |
|---|---|
| `[FACT]` | Verified first-hand in this repository at the cited `path:line`, or verified in `package.json`. |
| `[PUBLIC-VERIFIED]` | Verified against public standards-body, consortium, or repository sources (MESA, DMSC, NIST, MBx-IF, OASIS, Regenstrief, SIX Group) on 2026-12-19; no proprietary standard prose was opened or copied. |
| `[JUDGMENT]` | Architectural or contract decision proposed by the design author within the owner's Option C ("hybrid") framework. |
| `source-gap` | Normative artifact, exact schema file header, redistribution clause, or sample file list not directly opened in this session; must be verified before vendoring or admission. |
| `unverified against the standard text` | Standard edition, entity name, XSD element name, or clause mapping cited from domain architecture or public overviews without opening the paid ISO/IEC normative specification text. |

No ISO, IEC, ANSI, SAE, or consortium standard prose is reproduced anywhere in this document. No customer, insurer, or aircraft names appear anywhere in this document.

---

## 1. Purpose, Owner Request, and Scope

### 1.1 Owner Request (2026-12-19, Verbatim French)

> « J aimerais aussi au passage qu on permette le portage en engram de nomenclatures de reference normalisees pour les 3 domaines et garantir la bijectivité import/export.. »

Translated into engineering requirements:
1. Enable importing into `engram` **standardized reference nomenclatures** (bills of materials and their directly associated structures, plans, and records) across all **three domains**: **PLM** (engineering design), **MES** (manufacturing execution/operations), and **QA** (quality inspection and results).
2. Guarantee **import/export bijectivity** across every supported reference format so that round-tripping an external standard document through `engram` preserves both the modelled graph and every unmodelled semantic/structural element modulo each format's explicitly declared canonicalizer $C_F$ (§3.2 Law 1, §4), without silent data loss, and refuses with a named diagnostic whenever exactness cannot hold.

### 1.2 Alignment with Option C ("Hybrid") Profile Architecture

Per `spec/SPEC_ENGRAM_MANUFACTURED_PROFILE.md` (§1.3, §3–§5, §9), the target ontology is split across two exact-pinned profiles:
- **`engram.manufactured/0.1.0`** (16 node types, 47 relations) in four partitions:
  - `design` (8 types): `Item`, `BomLine`, `Occurrence`, `Feature`, `Configuration`, `Interface`, `CharacteristicDef`, `Requirement`
  - `plan` (4 types): `AssemblyPlan`, `Operation`, `WorkCentre`, `Annotation`
  - `cost` (3 types): `Characteristic`, `Offer`, `CostBasis`
  - `representation` (1 type): `Representation`
- **`engram.manufactured-record/0.1.0`** (5 node types, 8 intra-profile FK relations, pinned via opaque `*Ref` IDs and `ProducedUnit.definitionSnapshotRef` checked by a pure binder):
  - `ProducedUnit`, `InstalledComponent`, `OperationRecord`, `Measurement`, `Nonconformity`

This interoperability specification does **not** alter `engram.data-model/0.1.0`, `src/model-schemas.ts`, or either manufactured profile's core schema. Every format codec translates strictly between external wire bytes and valid datasets of those two profiles plus a sealed **reference carrier** (`engram.mfg-carrier/0.1.0`).

### 1.3 Explicit Non-Goals

- **No CAD geometry kernel or BREP tessellation.** Geometric entities (solids, surfaces, B-splines, tessellated meshes, graphical PMI presentation) remain opaque in the residual carrier; only structural references (`Representation.sourceRef`, `sha256`, `mediaType`, `lengthUnit`) and rigid `Occurrence.placement` transforms enter `engram`.
- **No shop-floor MES/ERP messaging broker or SOAP/OAGIS transport stack.** Codecs operate purely on bounded `Uint8Array` document payloads (zero network I/O, zero external schema fetching).
- **No external XML parser or Python toolchain.** All XML parsing, canonicalization, writing, and STEP Part 21 parsing/writing execute in pure Node/TypeScript reusing `src/diagram-pivot/` primitives.
- **No silent dropping or heuristic merging.** Every input construct lands in exactly one of three explicit buckets: mapped into the `engram` graph, preserved verbatim in the sealed residual carrier, or explicitly declared as normalized syntactic trivia (Class B) in $C_F$ (§3.2 Law 1 & Law 4); any unclassified construct refuses with a closed diagnostic code.

---

## 2. Candidate Exchange Formats Across the Three Domains

### 2.1 Domain-to-Format-to-Profile Matrix

| Domain | Format ID | Standard & Wire Form | Target Engram Profile(s) & Partitions | Priority |
|---|---|---|---|---|
| **PLM (Design)** | `ap242-xml` | **ISO 10303-242** XML: `ISO/TS 10303-3001` (Ed. 1 BO Model) & `ISO/TS 10303-4442` (Ed. 2/3/4 Domain Model), `.stpx` / `.xml` *(optional `.stpxz` ZIP container)* | `engram.manufactured/0.1.0` (`design`, `cost` [`Characteristic` only], `representation`) | **P0 (Primary PLM XML)** |
| **PLM (Design)** | `ap242-p21` | **ISO 10303-242** Part 21 clear text (`ISO 10303-21` Ed. 2 `2;1` & Ed. 3 `3;1`), `.stp` / `.step` | `engram.manufactured/0.1.0` (`design`, `cost` [`Characteristic` only], `representation`) | **P0 (Primary PLM CAD/PDM)** |
| **PLM / Lifecycle** | `plcs-xml` | **ISO 10303-239 (PLCS)** XML (`ISO 10303-28` / OASIS DEXlib / PLCSlib templates) | `engram.manufactured/0.1.0` (`design`, `plan`) + `engram.manufactured-record/0.1.0` (`ProducedUnit`, `InstalledComponent`, `OperationRecord`, `Nonconformity`) | **P2 (Phase 2 MRO & serialized lifecycle)** |
| **MES (Manufacturing)** | `b2mml` | **IEC 62264 / ANSI/ISA-95** via **MESA B2MML V0700** XML (`http://www.mesa.org/xml/B2MML`; V0600 compatibility table noted) | `engram.manufactured/0.1.0` (`design`, `plan`, `cost` [`Characteristic`]) + `engram.manufactured-record/0.1.0` (`ProducedUnit`, `InstalledComponent`, `OperationRecord`, `Measurement`) | **P0 (Primary MES)** |
| **QA (Quality)** | `qif3` | **ISO 23952:2020 (QIF 3.0)** XML (`http://qifstandards.org/xsd/qif3`, `<QIFDocument>`: MBD links, Plans, Resources, Results) | `engram.manufactured/0.1.0` (`design`, `plan`, `representation`) + `engram.manufactured-record/0.1.0` (`ProducedUnit`, `OperationRecord`, `Measurement`, `Nonconformity`) | **P0 (Primary QA)** |

---

### 2.2 PLM Domain — ISO 10303-242 (STEP AP242: XML & Part 21)

#### 2.2.1 Covered Subset (`engram.manufactured/0.1.0`)

All ISO 10303-242 entity and XML element names below are `unverified against the standard text` and must be pinned against the target schema before admission of the mapping table.

| Engram Type / Field (`manufactured/0.1.0`) | Partition | AP242 XML (`3001` BO Model / `4442` Domain Model) | AP242 Part 21 (`ISO 10303-21` MIM entities) | Notes |
|---|---|---|---|---|
| `Item` (`partNumber`, `revision`, `label`, `itemKind`, `makeOrBuy`) | `design` | `Part` (`id`, `name`), `PartVersion` (`id`), `PartView` (`initialContext`), `makeOrBuy` classification | `PRODUCT`, `PRODUCT_DEFINITION_FORMATION` (or `_WITH_SPECIFIED_SOURCE` for `makeOrBuy`), `PRODUCT_DEFINITION`, `PRODUCT_RELATED_PRODUCT_CATEGORY` | `itemKind = assembly` when referenced as parent in any assembly usage; else `part` (or `material`/`tool` via classification) |
| `BomLine` (`parentItemId`, `componentItemId`, `findNumber`, `quantity`, `unit`, `effectiveFrom`, `effectiveTo`) | `design` | `NextAssemblyOccurrenceUsage` / `QuantifiedAssemblyComponentUsage` / `PartOccurrence`, `referenceDesignator`, `quantity`, `EffectivityAssignment` | `NEXT_ASSEMBLY_USAGE_OCCURRENCE`, `QUANTIFIED_ASSEMBLY_COMPONENT_USAGE`, `DATED_EFFECTIVITY`, `APPLIED_EFFECTIVITY_ASSIGNMENT` | `lineScope = "design"` unless AP242 view context declares manufacturing BOM view (`MBOM` → optional `manufacturing-only` tag) |
| `Occurrence` (`bomLineId`, `index`, `label`, `placement`) | `design` | `NextAssemblyOccurrenceUsage` / `SpecifiedOccurrence`, `Transformation` (`AxisPlacement` / `CartesianTransformation`) | `NEXT_ASSEMBLY_USAGE_OCCURRENCE` + `CONTEXT_DEPENDENT_SHAPE_REPRESENTATION` + `REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION` + `ITEM_DEFINED_TRANSFORMATION` between two `AXIS2_PLACEMENT_3D` | Rigid 3D frames convert to unit quaternion + translation `[x,y,z]` + `lengthUnit`; non-rigid/scaled transforms refuse or stay residual (§5.4) |
| `Feature` (`itemId`, `code`, `featureKind`, `featureClass`, `label`) | `design` | `ShapeElement` / `DatumFeature` / `DerivedShapeElement` | `SHAPE_ASPECT`, `DATUM_FEATURE`, `COMPOSITE_SHAPE_ASPECT` | Semantic PMI datum/feature anchors only |
| `Configuration` + `selects` | `design` | `ProductConfiguration` / `ConfigurationEffectivity` / `Specification` | `CONFIGURATION_DESIGN`, `CONFIGURATION_ITEM`, `CONFIGURATION_EFFECTIVITY` | Mapped when configuration selections resolve to `BomLine`s; complex Boolean option expressions stay residual |
| `Interface` (`joinMode`, `mobility`, `aOccurrenceId`, `bOccurrenceId`) | `design` | `KinematicPair` / `AssemblyConstraint` (when present) | `KINEMATIC_PAIR`, `REVOLUTE_PAIR`, `PRISMATIC_PAIR`, `RIGID_LINK_REPRESENTATION` *(when present)* | Common CAD exports omit kinematics; absent kinematics produce zero `Interface` rows |
| `CharacteristicDef` + `Characteristic` (declared) | `design` / `cost` | `PropertyValueAssignment` (`NumericalValue`, `StringValue`, `ValueWithUnit`), `MassProperty` | `PROPERTY_DEFINITION`, `PROPERTY_DEFINITION_REPRESENTATION`, `MEASURE_REPRESENTATION_ITEM`, `DESCRIPTIVE_REPRESENTATION_ITEM` | Direct facts only (`basis = "designed"` or `"supplier-declared"`); never writes derived rollups |
| `Requirement` (PMI tolerances & limits) | `design` | `GeometricTolerance`, `DimensionalSize`, `DimensionalLocation`, `PlusMinusBounds`, `LimitsAndFits` | `DIMENSIONAL_SIZE`, `DIMENSIONAL_LOCATION`, `GEOMETRIC_TOLERANCE` subtypes, `PLUS_MINUS_TOLERANCE`, `TOLERANCE_VALUE`, `MEASURE_WITH_UNIT` | Semantic PMI only; `criticality` defaults to `major` (or from `PropertyValueAssignment` KC classification), `authority = "plm-ap242"` |
| `Representation` (`dim`, `role`, `sourceRef`, `sha256`, `lengthUnit`) | `representation` | `DigitalFile` / `ExternalGeometricModel` / `GeometricModel` file pointer | `DOCUMENT_FILE`, `EXTERNAL_SOURCE`, `APPLIED_DOCUMENT_REFERENCE`, plus reference to the source `.stp` file itself | Geometry bytes never enter `engram`; external `.stp`/`.stpx` geometry remains in residual carrier |

#### 2.2.2 Outside the Engram Model (Preserved in Residual Carrier)

Every construct below is captured losslessly inside `carrier.residual` (and declared in `carrier.notCovered`):
- **Exact 3D geometry & topology:** `ADVANCED_BREP_SHAPE_REPRESENTATION`, `MANIFOLD_SOLID_BREP`, `SHELL_BASED_SURFACE_MODEL`, `TESSELLATED_SOLID`, `CARTESIAN_POINT`, `DIRECTION`, `B_SPLINE_SURFACE_WITH_KNOTS`, `ADVANCED_FACE`, edge loops, curves, styling (`DRAUGHTING_PRE_DEFINED_COLOUR`, `STYLED_ITEM`, layers).
- **Graphical / polyline PMI presentation:** presentation placements, camera annotations, 3D leader strokes, tessellated glyph curves.
- **Composites, electrical harnesses, kinematics solvers, additive manufacturing build parameters, and AP242 Ed. 2/3 limited `process_plan` stubs** (until explicitly mapped in a later revision).
- **PDM workflow metadata:** approval signatures, security classifications, change requests/ECO narratives, multi-organization addresses, `HEADER` provenance (`FILE_NAME`, `FILE_DESCRIPTION`, `FILE_SCHEMA`), Part 21 Ed. 3 `ANCHOR` / `REFERENCE` / `SIGNATURE` sections.
- **Outside AP242 entirely (never expected in AP242 imports):** supplier `Offer`, `CostBasis`, `laborRatePerHour`, shop-floor `OperationRecord`, QIF-grade `Measurement` results, and QA `Nonconformity` dispositions.

#### 2.2.3 Schema Availability and Licence (`ap242-xml` & `ap242-p21`)

- **Normative ISO texts** (`ISO 10303-242` Ed. 1/2/3/4, `ISO/TS 10303-3001`, `ISO/TS 10303-4442`, `ISO 10303-21` Ed. 2/3): **paid proprietary ISO standards** (`[PUBLIC-VERIFIED]`). Text must never be copied or vendored.
- **AP242 XML Schemas (`.xsd`)**: publicly downloadable for implementation via the **MBx Interoperability Forum (MBx-IF)** (prostep ivip / PDES, Inc. / AFNeT) for both `ISO/TS 10303-3001` (`bo_model`, Ed. 1/2) and `ISO/TS 10303-4442` (`domain_model`, Ed. 2–4) (`[PUBLIC-VERIFIED]`).
- **Character-exact `targetNamespace` URIs (`source-gap`):** Public secondary references indicate `http://standards.iso.org/iso/ts/10303/-3001/-ed-*/tech/xml-schema/bo_model` (with a leading hyphen in `-ed-1`/`-ed-2`) for the BO Model and `http://standards.iso.org/iso/ts/10303/-4442/ed-*/tech/xml-schema/domain_model` (with **no** leading hyphen before `ed-`, and both `http://` and `https://` variants appearing in secondary references) for the Domain Model. Because the MBx-IF-hosted `.xsd` files have not been directly opened in this session, the exact `targetNamespace` strings for every supported `-3001` and `-4442` edition remain **`source-gap`** and **must be verified character-for-character against the downloaded MBx-IF `.xsd` file headers** before pinning dispatch constants in `ap242-xml-pins.ts` (entry gate of lot I4).
- **Redistribution licence for vendoring into an MIT npm repository:** **`source-gap`**. ISO holds copyright on the underlying EXPRESS and XSD artifacts even where MBx-IF hosts them for implementers. Therefore `engram` must **not** commit ISO-copyrighted AP242 `.xsd` or `.exp` files into the repository without explicit written redistribution clearance; runtime codecs use clean-room TypeScript mapping tables pinned by verified target namespace URI and schema version string.

---

### 2.3 PLM / Lifecycle Companion — ISO 10303-239 (PLCS)

#### 2.3.1 Relevance and Covered Subset

ISO 10303-239 (Product Life Cycle Support) bridges the exact boundary that AP242 leaves open: **as-designed vs as-planned vs as-realized configuration baselines**, **individual serialized assets**, **maintenance/assembly procedures**, and **nonconformity/work-order lifecycle tracking**. All entity names below are `unverified against the standard text`.

| Engram Profile & Type | Partition | PLCS Concept / Entity | Scope Note |
|---|---|---|---|
| `manufactured`: `Item`, `BomLine` | `design` | `Part`, `Part_version`, `Part_view_definition`, `Next_assembly_usage` | Configuration-managed EBOM/as-designed views |
| `manufactured`: `AssemblyPlan`, `Operation` | `plan` | `Task_method`, `Task_method_version`, `Task_step`, `Resource_item` | Procedural task sequences (MRO / Phase 2) |
| `manufactured-record`: `ProducedUnit` (serial) | record | `Product_as_individual`, `Product_as_individual_version`, `Product_as_realized` | Individual serialized units pinned to an exact part version |
| `manufactured-record`: `InstalledComponent` | record | `Product_as_realized` assembly breakdown (`Next_assembly_usage` on realized items) | Serialized component installation history |
| `manufactured-record`: `OperationRecord`, `Nonconformity` | record | `Activity_actual`, `Work_done`, `Observation`, `Deviation` / `Nonconformance` | Realized maintenance/production activity and deviations |

#### 2.3.2 Outside the Engram Model (Residual Carrier)

Supportability engineering (LSA), fleet/mission scheduling, spares provisioning, contractual warranty structures, organization/person directories (noting `engram.manufactured-record/0.1.0` privacy rule banning personal names), and PLCS Reference Data Library (RDL / OWL) URIs beyond mapped classifications stay in the residual carrier.

#### 2.3.3 Schema Availability and Licence (`plcs-xml`)

- **Normative ISO 10303-239 texts & EXPRESS schemas:** paid ISO standards (`[PUBLIC-VERIFIED]`).
- **OASIS PLCS TC DEXlib / PLCSlib artifacts:** publicly hosted and developed under the **OASIS IPR Policy** (`[PUBLIC-VERIFIED]`); exact per-archive copyright and redistribution/modification clauses for DEXlib/PLCSlib XML schemas are **`source-gap`** until directly inspected.
- **Redistribution of ISO-derived XML schemas inside an MIT package:** **`source-gap`**. Scheduled as **Phase 2 (lot I9)** after the three P0 domain codecs (AP242, B2MML, QIF 3.0).

---

### 2.4 MES Domain — IEC 62264 / ANSI/ISA-95 via MESA B2MML

#### 2.4.1 Covered Subset (`manufactured` + `manufactured-record`)

Target release: **MESA B2MML V0700** (`http://www.mesa.org/xml/B2MML`, aligned with IEC 62264 / ISA-95 2018–2019 editions; V0600 supported via version-pinned namespace alias if needed). Element names below are `unverified against the standard text` of IEC 62264; the namespace URI and core XSD filenames (`B2MML-Material.xsd`, `B2MML-Equipment.xsd`, `B2MML-ProcessSegment.xsd`, `B2MML-OperationsDefinition.xsd`, `B2MML-OperationsPerformance.xsd`, `B2MML-TestSpecification.xsd`, `B2MML-AllExtensions.xsd`) are `[PUBLIC-VERIFIED]` against `MESAInternational/B2MML-BatchML` (`B2MML-ProductDefinition.xsd` exact V0700 filename status is `source-gap` until the upstream tag is directly inspected at I8).

| Engram Profile & Type | Partition | B2MML XSD & Elements | Notes |
|---|---|---|---|
| `manufactured`: `Item` | `design` | `B2MML-Material.xsd`: `MaterialDefinition` (`ID`, `Description`, `MaterialClassID`) | Maps `part` / `material` / `consumable` / `assembly`; `Equipment` with tool class maps to `itemKind = "tool"` |
| `manufactured`: `BomLine` | `design` | `B2MML-OperationsDefinition.xsd` / `B2MML-ProductDefinition.xsd`: `BillOfMaterial` / `MaterialSpecification` (`MaterialDefinitionID`, `Quantity`, `MaterialUse`: `Consumed` / `Produced` / `Consumable`) | `MaterialUse = "Consumable"` maps to `lineScope = "manufacturing-only"`; `Produced` links to parent assembly or `Operation.yieldsItemId` |
| `manufactured`: `WorkCentre` | `plan` | `B2MML-Equipment.xsd`: `Equipment`, `HierarchyScope` (`EquipmentID`, `EquipmentElementLevel`: `Enterprise` / `Site` / `Area` / `WorkCenter` / `ProductionLine` / `ProcessCell` / `WorkUnit` / `WorkCell`) | Direct 1:1 hierarchy alignment with `workCentreKind` enum in `SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §3.2 |
| `manufactured`: `AssemblyPlan` | `plan` | `B2MML-OperationsDefinition.xsd` / `B2MML-ProductDefinition.xsd`: `OperationsDefinition` (`ID`, `Version`, `OperationsType`) / `ProductProductionRule` | Links to target `Item` (`Produced` material) and optional `Configuration` |
| `manufactured`: `Operation` + `precedes` + `consumes` + `usesTool` + `yields` | `plan` | `B2MML-ProcessSegment.xsd` & `B2MML-OperationsDefinition.xsd`: `OperationsSegment` / `ProcessSegment` (`ID`, `Description`, `Duration`), `SegmentDependency` (`Dependency`), `MaterialSpecification`, `EquipmentSpecification`, `PersonnelSpecification` | `Duration` (ISO 8601 `xs:duration` or value+unit) converts to exact `durationMinutes`; `PersonnelSpecification` count maps to `operators` and qualification to `skill`; `SegmentDependency` maps to `precedes` |
| `manufactured`: `CharacteristicDef` + `Characteristic` | `design` / `cost` | `MaterialDefinitionProperty`, `ParameterSpecification` (`ID`, `Value` [`ValueString`, `UnitOfMeasure`, `DataType`]) | Typed quantities, enums, and texts; exact decimal parsing |
| `manufactured`: `Requirement` + `verifies` | `design` / `plan` | `B2MML-Material.xsd` / `B2MML-TestSpecification.xsd`: `MaterialTestSpecification` / `TestSpecification` (`EvaluatedProperty`, lower/upper limits), linked to `OperationsSegment` | Maps MES in-process quality specifications into `Requirement` + `verifies` |
| `manufactured-record`: `ProducedUnit` (lot/sublot/serial) | record | `B2MML-Material.xsd`: `MaterialLot`, `MaterialSubLot` (`ID`, `MaterialDefinitionID`, `Quantity`, `Status`) | `MaterialLot.ID` → `lotNumber` (or `serialNumber` when unit quantity = `1` and serialized tag present) |
| `manufactured-record`: `InstalledComponent` | record | `B2MML-OperationsPerformance.xsd`: `MaterialActual` (`MaterialUse = "Consumed"` vs `"Produced"`, `MaterialLotID`, `MaterialSubLotID`, `Quantity`) | Captures lot genealogy and split-lot consumption via `bomLineRef` + `consumedQuantity` (`SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §4.2) |
| `manufactured-record`: `OperationRecord` | record | `B2MML-OperationsPerformance.xsd`: `OperationsPerformance` → `OperationsResponse` → `SegmentResponse` (`ID`, `ProcessSegmentID`, `ActualStartTime`, `ActualEndTime`, `PersonnelActual` role/count) | `actualMinutes` derived from `ActualEndTime - ActualStartTime` when exact; **personal identifiers in `PersonnelActual` stay in residual / never enter engram** (privacy rule) |
| `manufactured-record`: `Measurement` | record | `B2MML-Material.xsd` / `B2MML-OperationsPerformance.xsd`: `QATestResult` / `TestResult` (`TestDateTime`, `Result`, `ExpirationTime`) | Mapped to `Measurement` (`value`, `unit`, `statedVerdict`); verdict recomputed by `engram` binder |

#### 2.4.2 Outside the Engram Model (Residual Carrier)

- **OAGIS / BOD envelope metadata:** `<ApplicationArea>` (`Sender`, `Receiver`, `CreationDateTime`, `BODID`, `Signature`), verb wrappers (`Show*`, `Get*`, `Process*`, `Sync*`, `Acknowledge*`).
- **Scheduling, dispatch, and inventory state:** `OperationsSchedule`, `OperationsRequest`, `WorkSchedule`, `JobList`, `StorageLocation`, `EquipmentCapability`, `PersonnelCapability`, `PhysicalAsset` maintenance calendars, `WorkAlert`, `TransactionProfile`.
- **Personal operator IDs** inside `PersonnelActual` (preserved in residual for exact B2MML round-trip ONLY if explicitly permitted by tenant privacy policy, or refused/redacted under strict privacy mode — see §8.3 Open Question #3).
- **Custom vendor extensions:** `Extended:*` elements from `B2MML-AllExtensions.xsd`.
- **Outside B2MML:** 3D `Occurrence.placement` transforms, geometric `Feature`/`Interface` models, supplier `Offer` catalogues, and detailed GD&T tolerancing.

#### 2.4.3 Schema Availability and Licence (`b2mml`)

- **Normative IEC 62264 / ANSI/ISA-95 texts:** paid IEC / ISA standards (`[PUBLIC-VERIFIED]`).
- **MESA B2MML XSD Schemas (`MESAInternational/B2MML-BatchML`, V0700):** publicly hosted on GitHub under the **MESA Permissive Attribution Licence** (`[PUBLIC-VERIFIED]`): free permission to use, copy, modify, and redistribute for any purpose without fee or royalty, provided MESA International is acknowledged with: *"The Business To Manufacturing Markup Language (B2MML) is used courtesy of MESA International."*
- **Vendoring eligibility:** **Eligible for direct vendoring in test/schema packs** under `PINS.json` + verbatim `LICENSE` + required attribution notice. Exact commit SHA, per-file licence headers, and sample XML inventory in `MESAInternational/B2MML-BatchML` are **`source-gap`** and serve as an **explicit entry gate for lot I8** (prior to vendoring). Lot I5 executes strictly against clean-room synthetic structural tables (`b2mml-pins.ts`) and does not depend on external vendoring clearance.

---

### 2.5 QA Domain — ISO 23952:2020 (QIF 3.0)

#### 2.5.1 Covered Subset (`manufactured` + `manufactured-record`)

Target release: **QIF 3.0 / ISO 23952:2020** (`http://qifstandards.org/xsd/qif3`, root element `<QIFDocument versionQIF="3.0.0">`). Element names below are `unverified against the standard text` of ISO 23952, while the namespace URI, `QIFDocument.xsd` root structure, and `QPId` persistent UUID architecture are `[PUBLIC-VERIFIED]` via DMSC / `QualityInformationFramework` public resources.

| Engram Profile & Type | Partition | QIF 3.0 Section & Elements | Notes |
|---|---|---|---|
| `manufactured`: `Item`, `BomLine`, `Occurrence` | `design` | `Product`: `PartSet` / `Part`, `AssemblySet` / `Assembly`, `ComponentSet` / `Component` (`QPId`, `PartNumber`, `Version`, `Transform`) | `Component` transforms map to `Occurrence.placement` when rigid; `QPId` preserved in carrier ledger |
| `manufactured`: `Feature` | `design` | `Features`: `FeatureDefinitions`, `FeatureNominals`, `FeatureItems` (`id`, `QPId`, `FeatureName`, feature type: cylinder, plane, circle, etc.) | Links geometric feature identity directly to MBD via `QPId` |
| `manufactured`: `CharacteristicDef` + `Requirement` | `design` | `Characteristics`: `CharacteristicDefinitions` (dimension/GD&T tolerance zone, `ToleranceValue`, `MinValue`/`MaxValue`), `CharacteristicNominals` (`TargetValue`), `CharacteristicItems` (`Name`, `KeyCharacteristic` → `criticality`, `FeatureItemIds`) | Quantitative scalar bounds map to `nominal`, `lowerLimit`, `upperLimit`, `unit`; pass/fail (`BooleanCharacteristic*`) maps to attribute `Requirement` |
| `manufactured`: `Representation` | `representation` | `ExternalQIFReferences` / `ModelNumber` / `CADFile` reference + `QPId` anchor | Links QA characteristics back to MBD CAD artifact by logical ref + digest (zero geometry bytes imported) |
| `manufactured`: `AssemblyPlan`, `Operation`, `verifies` | `plan` | `Plan` (**QIF Plans**): `MeasurementPlan`, `PlanRoot` (`OrderedActionGroup`, `UnorderedActionGroup`, `MeasureEvaluateSpecifiedAction`, `MeasureEvaluateAllAction`), `WorkInstruction`, `PreferredResourceIds` | Inspection steps become `Operation` (`operationKind = "inspect"` or `"test"`); target `CharacteristicItemId`s become `verifies` edges |
| `manufactured-record`: `ProducedUnit` | record | `Results` (**QIF Results**): `MeasurementsResults` → `MeasurementResults` → `InspectionTraceability` (`InspectingOrganization`, `SerialNumber`, `LotNumber`, `PartNumber`, `WorkOrderNumber`), `ActualComponentIds` | Maps serial/lot number and pins against `definitionSnapshotRef` |
| `manufactured-record`: `OperationRecord` | record | `MeasurementResults` (`InspectionStart`, `InspectionEnd`, `InspectionMode`, `Inspector` role only) | Duration computed from timestamps; **personal inspector names stay in residual / never enter `engram`** |
| `manufactured-record`: `Measurement` | record | `MeasuredCharacteristics` → `CharacteristicMeasurements` → `*CharacteristicMeasurement` (`CharacteristicItemId`, `Value`, `Status` [`CharacteristicStatusEnum`: `PASS`/`FAIL`/etc.], `MeasurementDeviceIds` → `instrumentRef`, `MeasuredFeatureIds`) | `Value` + `<FileUnits>` → exact decimal + UCUM `unit`; `Status` → `statedVerdict` (`PASS` → `conforming`, `FAIL` → `nonconforming`); `engram` recomputes verdict and flags `mfg-verdict-divergence` if contradicted |
| `manufactured-record`: `Nonconformity` | record | `MeasurementResults` nonconformance / `InspectionStatus` / `ActualComponent` disposition & `NotedEvent` (when present) | When QIF carries explicit disposition/event metadata, maps to `Nonconformity`; otherwise failing measurements without disposition trigger `mfg-nonconformity-missing` per `SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §8.1 |

#### 2.5.2 Outside the Engram Model (Residual Carrier)

- **QIF MBD geometry & presentation:** `<TopologySet>`, `<GeometrySet>`, `<PartNote>`, 3D tessellated meshes, visualization curves, PMI visual callout placement.
- **QIF Resources detailed metrology definitions:** CMM probe trees, rotary tables, fixture calibration matrices, uncertainty budgets, temperature compensation curves (only device ID/name maps to `Measurement.instrumentRef`; full `<MeasurementResources>` stays in residual).
- **QIF Rules (`<Rules>`):** DMERules / sampling rule expressions (`QIFRules`).
- **QIF Statistics (`<Statistics>`):** `StatisticalStudiesResults`, Cp/Cpk, control charts, subgroup aggregates (derived statistics are never stored as raw facts per G0 I-6; preserved in residual for exact QIF round-trip).
- **Multi-point raw measurement clouds & feature actuals:** `<MeasuredFeatures>` point clouds, fit algorithms, datum reference frames, coordinate transformations, and `<QIFDocumentHeader>` application provenance.

#### 2.5.3 Schema Availability and Licence (`qif3`)

- **Normative ISO 23952:2020 text:** paid ISO / ANSI-DMSC standard (`[PUBLIC-VERIFIED]`).
- **QIF 3.0 Community Samples & Tools (`QualityInformationFramework/qif-community`, `qif-validation-tools`):** publicly hosted on GitHub under the **Boost Software License 1.0 (BSL-1.0)** (`[PUBLIC-VERIFIED]`); individual sample file provenance and third-party binding headers remain **`source-gap`** until audited at the entry gate of lot I8.
- **Official QIF 3.0 XSD Schema Bundle (`QIFDocument.xsd` and included XSDs from `qifstandards.org`):** freely downloadable for implementation from DMSC (`[PUBLIC-VERIFIED]`), **but exact redistribution clause for bundling verbatim XSDs inside a third-party MIT repo is `source-gap`** until the downloaded archive's license file header is directly inspected. Do not vendor QIF XSDs into `src/` before verifying redistribution rights; `qif-community` BSL-1.0 sample XML files are eligible as audited test fixtures (§6).

---

## 3. The Bijectivity Contract

### 3.1 Existing Engram Mechanisms Reused (`[FACT]`)

`engram` already implements a rigorous bijective codec & carrier architecture across `src/diagram-pivot/` and `src/bpmn-profile/`. Rather than inventing a second framework, manufactured reference interop reuses these exact patterns:

| Existing Module (`[FACT]`) | Verified Mechanism | How Manufactured Interop Reuses It |
|---|---|---|
| `src/ontology-guardian/canonical.ts:10-22` | `canonicalBytes`, `tryCanonicalBytes`, `sha256Hex`, `digestOfPreimage` (RFC 8785 + SHA-256; `canonicalBytes` re-exported at `:12` from `canonical-core.ts` and returns the canonical JSON **text** as a string) | Seals every carrier facet, binding ledger, semantic subgraph, and `definitionSnapshotRef`. |
| `src/diagram-pivot/carrier-types.ts:12-38`, `carrier.ts:31-105`, `carrier-verify.ts:99-105` | `engram.carrier/0.1.0`: closed field allowlist, facet digests, `carrierDigest`, fail-closed `unverified` vs `refused`, never trusting presented digests (`verifyCarrier` exported at `carrier-verify.ts:99` in a 105-line file) | Base structure for `engram.mfg-carrier/0.1.0`; every facet digest and `carrierDigest` is recomputed on load and export. |
| `src/diagram-pivot/keys.ts:18-123`, `keys-base32.ts:40-53` | `deriveOccurrenceKey(viewId, recordRef, n)` → `deriveKey("k1", [viewId, recordRef, n])` (exact 3-element RFC 8785 tuple → `k1` + 26-char unpadded lowercase RFC 4648 base32 of SHA-256); recomputed, never trusted; `checkKeyTuples(..., allowRanks)` (`keys.ts:102`; `rankOf` `:58`, `occurrenceKey` `:76`); `codec-key-collision` | Mints deterministic, language-neutral `engram` primary keys (`k1` prefix only, matching `OCCURRENCE_KEY_PATTERN`) from the exact 3-element tuple `[viewId, recordRef, n]` where `viewId = format`, `recordRef = canonicalBytes([scope, nativeId])`, `n = rank` (§5.1). |
| `src/diagram-pivot/ledger.ts:13-138` | `LedgerEntry` (`foreignId`, `key`, `viewId`, `recordRef`, `n`, `retired`), sorted by `foreignId` in Unicode code-point order (`compareCodePoints`, `ledger.ts:98`), 1:1 live pairing, retired keys never rebound; `allowRanks` parameterized (`ledger.ts:37, 81, 130`); structural fault → `refused`, pairing fault → `unverified` (`codec-binding-conflict`) | Exact binding ledger between format IDs (`#10`, `QPId`, B2MML `<ID>`) and `engram` record IDs; `entry.foreignId = canonicalBytes([scope, nativeId, n])` ensures uniqueness across scopes and multi-rank expansions under the duplicate-`foreignId` check in `pairingDiagnostics` (`ledger.ts:111-127`, `:116`). |
| `src/diagram-pivot/ranks.ts:14-131` | `RankFacts` (`recordRef`, `live`, `highWater`, `retired`); ranks read back, never guessed; retired ranks never reused; `readRankRows(ranks, true)` (`ranks.ts:80`; `readFacts` at `:36`) accepts `n >= 0` and omits the default `{ live: [0], highWater: 0 }` row (`ranks.ts:69-71`). *(Note `[FACT]`: `rankTable` at `ranks.ts:99-105` hardcodes `allowRanks = false` and `highWater === 0` retired computation.)* | Generalized multi-occurrence rank tracking (`n >= 0`) via `readRankRows(carrier.ranks, true)` plus a thin multi-rank retired helper (`{ r in 0..highWater | r not in live }`) in `carrier-verify.ts`, without altering `src/diagram-pivot/ranks.ts`. |
| `src/diagram-pivot/sparx-carrier.ts:17-34`, `sparx-carrier-seal.ts:18-69`, `sparx-carrier-normalise.ts:1-127`, `sparx-carrier-verify.ts:21-168` | Explicit `notCovered` list sealed in envelope; closed-list normalisation before row-hash comparison; `present \| missing \| extra \| hash-mismatch` verification report; integrity-first exit-2; export self-check (`D4.8`) | Governs `notCovered` declaration, row-hash verification, tamper detection, and mandatory export self-check before bytes leave `export`. |
| `src/diagram-pivot/bounds.ts:14-37`, `bounds-forbidden.ts:7-32`, `codes.ts:33-175` | Frozen `READ_BOUNDS` (`file.bytes: 128 MiB`, `xml.depth: 64`, `xml.elementsPerPart: 1M`, `xml.tokensPerFile: 8M`), `READ_FORBIDDEN` (`doctype`, `entity`, `xinclude`, `external-target`, etc.), four diagnostic kinds (`refused \| unverified \| changed \| blocked`) | Shared bounded-read limits, non-resolution security guarantees, and diagnostic kind taxonomy. |
| `src/diagram-pivot/xml-read.ts:1-21`, `xml-read-core.ts:1-99`, `xml-write.ts:1-174`, `xml-encoding.ts:1-53` | Pure-TS, zero-dependency, non-resolving XML 1.0 reader (`readXml`), writer (`writeXml`), and byte-preserving attribute patcher (`writeXmlEdits`) | Sole XML runtime engine for `ap242-xml`, `b2mml`, `qif3`, and `plcs-xml`. Zero external XML npm packages. |
| `src/bpmn-profile/nx.ts:1-84`, `tree-normal-form.ts:25-115`, `xml-read.ts:1-59`, `xsd.ts:1-141`, `spec/SPEC_ENGRAM_BPMN_PROFILE.md:1729-1953` | Strict normal-form rules (`N-1..N-7`), exact syntactic XML normalisation (`NX-1..NX-4`), schema-derived child-order tables (`xsd.ts`), pinned vendor manifest (`PINS.json`), and `B-T` / `B-I` / `B-G` / `B-X` / `B-N` round-trip proof methodology | Direct model for per-format XML normal forms, schema-pinned child ordering, and dual-direction property proofs. |

### 3.2 Formal Bijectivity Contract

Let $F \in \{\texttt{ap242-xml}, \texttt{ap242-p21}, \texttt{b2mml}, \texttt{qif3}, \texttt{plcs-xml}\}$ be a supported reference format with:
- Covered engram projection operator $\pi_{\Sigma_F}$ (selecting only the profile partitions, node types, relations, and fields mapped by $F$ per §2);
- Total, deterministic canonicalization function $C_F: \text{Uint8Array} \to \{\text{ok}, \text{bytes}: \text{Uint8Array}\} \mid \text{Refused}$ (§4);
- Pure functions (zero network/filesystem I/O, never throw):
  - `importRef(format, bytes, options?) -> { status: "ok", graph, carrier, report } | Refused`
  - `exportRef(format, graph, carrier?, options?) -> { status: "ok", bytes, carrier, idMap, report } | Refused`
    *(where `idMap: ReadonlyMap<string, string>` maps each exported `engram` record `id` in $\pi_{\Sigma_F}(G)$ to its recomputed `k1` key in the returned `carrier.ledger`; `idMap` is the identity map on all records already bound in a valid carrier $K$)*
  - `verifyRefCarrier(carrier, expected?) -> { status: "ok", carrier } | { status: "unverified", diagnostics }`

Four normative laws define bijectivity:

#### Law 1 — Foreign-Document Round-Trip Bijectivity (`import` then `export`)
For every admissible document $X$ in format $F$, let `(G, K) = importRef(F, X)`. Without mutating `G`:
$$C_F(\text{exportRef}(F, G, K).\text{bytes}) \equiv_{\text{bytes}} C_F(X)$$

To make the exact boundary unambiguous between byte-identical preservation and canonical equivalence, every construct in $X$ belongs to exactly one of two explicitly defined classes:

- **Class (A) — Preserved constructs (re-emitted byte-identically under $C_F$, and raw-byte identical from the first canonical export onward per P3):**
  1. Every **modelled fact** mapped into `G` (items, BOM lines, occurrences, features, configurations, interfaces, characteristics, requirements, plans, operations, work centres, annotations, representations, produced units, installed components, operation records, measurements, nonconformities, exact decimal values, UCUM units, text strings, and lexical restoration hints in `K.lexicalHints` such as original `foreignUnit`, `foreignIdMeta`, and unedited `AXIS2_PLACEMENT_3D` / `Matrix33` coordinates).
  2. Every **unmodelled semantic/structural construct** stored verbatim in `K.residual` (CAD BREP geometry and styling, graphical PMI presentation, OAGIS `<ApplicationArea>`, QIF `<GeometrySet>` / `<MeasurementResources>` / `<Rules>` / `<Statistics>`, vendor `Extended:*` elements and attributes, Part 21 `HEADER` / `ANCHOR` / `REFERENCE` / `SIGNATURE` sections, and anchored sibling order).
  Class (A) constructs are **never dropped**: their serialization inside `exportRef(F, G, K).bytes` is byte-identical under $C_F$ to $C_F(X)$, and raw-byte identical across repeated round-trips (P3).

- **Class (B) — Canonical-equivalent (normalized-away) syntactic trivia (explicitly declared lossy on raw bytes; survives only as $C_F$-equivalence):**
  1. Under $C_{\text{xml}}$ (§4.1): UTF-8 BOM, `\r\n`/`\r` line endings, XML declaration formatting, redundant `xmlns` re-declarations and non-canonical prefix aliases (when not restored via `lexicalHints`), attribute ordering and single-vs-double quotes, whitespace-only indentation inside element-only containers (CX-4), CDATA wrappers vs escaped character data and `<a/>` vs `<a></a>` empty-element syntax (CX-5), **XML comments (`<!-- ... -->`) and non-declaration processing instructions (`<?...?>`)** (CX-6), and equivalent lexical spellings of modelled numeric/boolean/UTC-dateTime scalars (CX-7/CX-8).
  2. Under $C_{\text{p21}}$ (§4.2): UTF-8 BOM, `\r\n`/`\r` line endings, whitespace and line-wrapping around punctuation, **Part 21 block comments (`/* ... */`)** (CP-1), keyword and enumeration casing, leading zeros on `#<n>` and `DATA`-section entity order (CP-3/CP-4), equivalent `\X\`/`\X2\`/`\X4\`/`\S\`/UTF-8 encodings of identical Unicode text (CP-1), and equivalent base-10 spellings of the same `INTEGER` or `REAL` while strictly preserving the `INTEGER`-vs-`REAL` syntactic distinction (CP-5).

**Explicit raw-byte scope:** Raw-byte equality `exportRef(F, G, K).bytes === X` does **not** hold when $X$ contains Class (B) trivia (for example, XML comments, processing instructions, Part 21 block comments, or pretty-printed container indentation). Bijectivity holds strictly modulo $C_F$ (`C_F(export) === C_F(X)`) for all Class (A) and Class (B) inputs, and holds as exact raw-byte equality (`X1 === X2`) on every cycle once in canonical form (P3).

#### Law 2 — Engram-Graph Round-Trip Bijectivity (`export` then `import` on $\Sigma_F$)
Because `engram` `id`s are opaque internal primary keys (`SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §3.5) whereas external standards enforce format-native identifier grammars (Part 21 `#<n>`, QIF RFC 4122 UUID `QPId` / uint `id`, AP242 XML `xs:ID`, B2MML `IdentifierType`), Law 2 distinguishes carrier-backed and carrier-less exports explicitly:

- **Law 2a — Carrier-backed identity-preserving round-trip ($K \neq \varnothing$):**
  For every valid `engram` dataset $G$ whose covered records in $\pi_{\Sigma_F}(G)$ are bound in a valid carrier $K$ for format $F$:
  $$\text{canonicalBytes}(\pi_{\Sigma_F}(\text{importRef}(F, \text{exportRef}(F, G, K).\text{bytes}).G)) \equiv_{\text{bytes}} \text{canonicalBytes}(\pi_{\Sigma_F}(G))$$
  Every node `id` (bound `k1` key), relation, unit, exact decimal value, lexical hint, and `Occurrence.placement` survives verbatim, with `exportRef`'s `idMap` equal to the identity map on all existing records.

- **Law 2b — Carrier-less canonical-isomorphism round-trip ($K = \varnothing$):**
  For any valid `engram` dataset $G$ with arbitrary author-chosen opaque `id`s exported without a prior carrier (`const e = exportRef(F, G)`):
  1. `exportRef` emits a deterministic canonical document in format $F$ (zero non-standard vendor `id`-injection hacks), seals a fresh carrier `e.carrier`, and returns an explicit 1:1 bijection $\phi = \texttt{e.idMap}: \text{Ids}(\pi_{\Sigma_F}(G)) \to \text{Ids}(\pi_{\Sigma_F}(G_{\text{re}}))$ mapping each source record `id` in $\pi_{\Sigma_F}(G)$ to the `k1` key minted from its deterministically assigned foreign tuple `(F, recordRef, n)`.
  2. Re-importing from bytes alone (`const r = importRef(F, e.bytes)`) yields a graph $G_{\text{re}} = r.G$ such that substituting every `id` and FK / `*Ref` in $\pi_{\Sigma_F}(G)$ via $\phi$ makes every exact field (`decimal`, `int`, `string`, `text`, `date`, `timestamptz`, `enum`, `boolean`) and every relation **RFC 8785 byte-identical**:
     $$\text{canonicalBytes}(\phi(\pi^{\text{exact}}_{\Sigma_F}(G))) \equiv_{\text{bytes}} \text{canonicalBytes}(\pi^{\text{exact}}_{\Sigma_F}(G_{\text{re}}))$$
     where $\pi^{\text{exact}}_{\Sigma_F}$ is $\pi_{\Sigma_F}$ excluding floating-point rigid `Occurrence.placement` matrices; `Occurrence.placement` is verified separately after canonical hemisphere normalization (§5.4) within rigid-transform tolerance (`|Δtranslation| <= 1e-9` in `lengthUnit`, geodesic rotation error `|1 - |q · q'|| <= 1e-12`).
  3. On the immediately following carrier-backed cycle (`exportRef(F, r.G, r.carrier)` → `importRef`), Law 2a holds with $\phi = \text{id}$ and bit-identical `Occurrence.placement`.

- **Common Law 2 invariants (both 2a and 2b):**
  - Derived values (rolled-up mass, rolled-up cost, computed verdicts) are **never** emitted as direct facts (`G0` invariant I-6); if a format schema requires an explicit total field, it is reconciled and tagged in the carrier as derived-projection-only so re-import never converts a derived value into a stored `Characteristic`.
  - Fields outside $\Sigma_F$ (e.g., `Offer` and `CostBasis` when exporting to `ap242-xml`) are reported in `report.notCovered`. Under `{ strict: true }`, exporting a graph with non-empty data outside $\Sigma_F$ **refuses** with `mfg-interop-not-covered-loss`; under default mode, it succeeds with an explicit non-empty `report.notCovered` inventory (never silently ignored).

#### Law 3 — Edit-and-Re-Export Residual Non-Interference
If a user imports `(G, K) = importRef(F, X)`, edits modelled facts in `G` to obtain `G'` (e.g., tightens `Requirement.upperLimit`, adds an `Operation`, records a `Measurement`), and calls `exportRef(F, G', K)`:
1. Only the mapped projections corresponding to changed `engram` records are rewritten, reusing their bound foreign IDs from `K.ledger`; any newly added records in `G'` receive deterministic fresh foreign IDs (e.g., `max(#n) + 1` in Part 21) and new entries in the updated `carrier.ledger` and `idMap`.
2. Every untouched residual XML subtree, residual attribute, and residual Part 21 entity in `K.residual` is re-emitted byte-identically at its recorded anchor position under $C_F$.
3. **Fail-closed conflict rule:** If `G'` deletes a modelled entity that owns a non-empty residual anchor (e.g., deleting an `Item` referenced by residual BREP faces in Part 21, or deleting a QIF `Feature` referenced by residual `<TopologySet>`), OR mutates any content covered by a Part 21 Ed. 3 `SIGNATURE` / XMLDSig block, `exportRef` **refuses** with `mfg-interop-residual-orphan` or `mfg-interop-signature-invalidated` rather than emitting a broken file or silently dropping residual data.

#### Law 4 — Zero Silent Drops & Export Self-Check
1. **Partition completeness:** During `importRef(F, X)`, every parsed XML element, attribute, significant text node, or Part 21 section/entity is classified into exactly one of: (a) mapped into `G` (tracked by `K.ledger`, Class A), (b) stored verbatim in `K.residual` (Class A), or (c) syntactic trivia explicitly listed under Class (B) in $C_F$ (§4). Any unclassified construct refuses immediately (`mfg-interop-unclassified-construct`).
2. **Export self-check (mirroring `sparx-carrier-normalise.ts` D4.8):** Before returning `status: "ok"`, `exportRef` verifies its emitted bytes by running $C_F$ and (when `G` is unmodified relative to `K.semanticDigest`) asserting `sha256(C_F(emitted)) === K.canonicalSourceDigest`. Any discrepancy refuses immediately with `mfg-interop-roundtrip-selfcheck-failed`.

### 3.3 Reference Carrier Schema (`engram.mfg-carrier/0.1.0`)

Reusing the exact structure of `PivotCarrier` (`src/diagram-pivot/carrier-types.ts:20-38`) and `SparxCarrierEnvelope` (`src/diagram-pivot/sparx-carrier.ts:30`):

```ts
export const MFG_CARRIER_FORMAT = "engram.mfg-carrier/0.1.0" as const;

export interface MfgCarrierPin {
  readonly format: "ap242-xml" | "ap242-p21" | "b2mml" | "qif3" | "plcs-xml";
  readonly schemaId: string;           // e.g. "iso-10303-4442-ed3", "b2mml-v0700", "qif-3.0.0"
  readonly schemaVersion: string;      // exact pinned version string
  readonly schemaDigest: string;       // 64-hex SHA-256 of pinned mapping table / XSD descriptor
  readonly canonicalizerVersion: string; // e.g. "c-xml/0.1.0" or "c-p21/0.1.0"
}

export interface MfgResidualSlot {
  readonly anchorKey: string;          // k1 key of owning mapped record, or "$root" / "$header" / "$p21-tail"
  readonly position: string;           // deterministic slot path + sibling index before/after anchor
  readonly kind: "xml-element" | "xml-attr" | "xml-text" | "p21-entity" | "p21-section";
  readonly payload: unknown;           // canonical JSON representation of XmlElement / attr / P21 AST
  readonly payloadDigest: string;      // 64-hex SHA-256(canonicalBytes(payload))
}

export interface MfgLexicalHint {
  readonly key: string;                // k1 key of mapped record + field path
  readonly foreignUnit?: string;       // original lexical unit token (e.g. "Kilograms", "MMT")
  readonly foreignNumber?: string;     // original lexical numeric string when precision/format matters
  readonly foreignPrefix?: string;     // original XML namespace prefix if restored on export
  readonly foreignIdMeta?: Readonly<Record<string, string>>; // e.g. B2MML schemeID/schemeAgencyID
}

export interface MfgReferenceCarrier {
  readonly format: typeof MFG_CARRIER_FORMAT;
  readonly pin: MfgCarrierPin;
  readonly definitionPin: { readonly id: "manufactured"; readonly version: "0.1.0"; readonly contentDigest: string };
  readonly recordPin?: { readonly id: "manufactured-record"; readonly version: "0.1.0"; readonly contentDigest: string }; // mandatory iff pin.format ∈ { "b2mml", "qif3", "plcs-xml" }; omitted for definition-only formats
  readonly rawSourceDigest: string;       // SHA-256 of original imported bytes (informational provenance)
  readonly canonicalSourceDigest: string; // SHA-256 of C_F(imported bytes) — Law 1 anchor
  readonly semanticDigest: string;        // SHA-256 of canonicalBytes(covered G projection)
  readonly residualDigest: string;        // SHA-256 of canonicalBytes(residuals)
  readonly ledgerDigest: string;          // SHA-256 of canonicalBytes(ledger)
  readonly tuples: readonly KeyedTuple[]; // k1 occurrence keys recomputed via deriveOccurrenceKey(viewId, recordRef, n)
  readonly ranks: readonly Rank[];        // multi-occurrence rank table (allowRanks = true; default { live:[0], highWater:0 } omitted per ranks.ts:69-71)
  readonly ledger: readonly LedgerEntry[];// sorted by foreignId in Unicode code-point order (compareCodePoints, independent of Part 21 numeric emission order CP-3), 1:1 live pairing, retired never rebound
  readonly lexicalHints: readonly MfgLexicalHint[]; // sorted by key
  readonly residuals: readonly MfgResidualSlot[];   // sorted by (anchorKey, position)
  readonly notCovered: readonly string[]; // explicit list of unmodelled domains/sections
  readonly hasSignature: boolean;         // true if input carried Part 21 SIGNATURE or XMLDSig
  readonly carrierDigest: string;         // SHA-256 of canonicalBytes(all fields above)
}
```

**Verification contract (`verifyMfgCarrier`):** Mirrors `src/diagram-pivot/carrier-verify.ts:99-105` (`verifyCarrier`, exported at `:99` in a 105-line file) verbatim in discipline, translating any reused `src/diagram-pivot/` `codec-*` refusal/unverified codes at the boundary into the closed `mfg-interop-*` catalog (§3.4):
1. **Closed allowlist & `recordPin` presence:** Closed allowlist of top-level keys; missing required field or unknown field → `unverified` (`mfg-interop-carrier-mismatch`). Specifically for **`recordPin`**:
   - **Record-capable formats** (`b2mml`, `qif3`, `plcs-xml`, whose $\Sigma_F$ includes `engram.manufactured-record/0.1.0` types): `recordPin` is **mandatory** (and likewise whenever any record-partition data appears in the associated dataset); missing `recordPin` → **`unverified`** (`mfg-interop-carrier-mismatch`).
   - **Definition-only formats** (`ap242-xml`, `ap242-p21`): `recordPin` **must be omitted** (`undefined`); an unexpected `recordPin` → **`unverified`** (`mfg-interop-carrier-mismatch`).
2. **Envelope & facet digests:** Recompute `carrierDigest` over RFC 8785 bytes of all fields except `carrierDigest`; mismatch → `unverified` (`mfg-interop-carrier-mismatch`). Recompute `residualDigest`, `ledgerDigest`, and every `payloadDigest`; any mismatch → `unverified`.
3. **Identity, rank, and ledger recomputation (3-tuple contract, §5.1):**
   - Validate `tuples` via `checkKeyTuples(carrier.tuples, true)` — recomputing `deriveOccurrenceKey(viewId, recordRef, n)` = `deriveKey("k1", [viewId, recordRef, n])` for every entry (`codec-key-collision` → `mfg-interop-key-collision`).
   - Validate `ranks` via `readRankRows(carrier.ranks, true)` (omitting default `{ live: [0], highWater: 0 }` per `ranks.ts:69-71`) and compute multi-rank retired sets `{ r in 0..highWater | r not in live }` directly in `carrier-verify.ts` (never calling rank-0-only `rankTable` at `ranks.ts:99-105`); any rank conflict → `mfg-interop-rank-conflict`.
   - Validate `ledger` via `checkLedger(carrier.ledger, "ledger", true)` — enforcing Unicode code-point order on `entry.foreignId` (`compareCodePoints`, `ledger.ts:98`, explicitly independent of Part 21's numeric entity emission order in CP-3), exact 3-tuple key recomputation, 1:1 live pairing, and no rebinding of retired keys (`codec-binding-conflict` → `mfg-interop-binding-conflict`; structural fault → `mfg-interop-carrier-mismatch`).
4. **Profile bundle pin verification:** Verify `definitionPin` matches the active `engram.manufactured/0.1.0` bundle pin, and (when present on a record-capable format) verify `recordPin` matches the active `engram.manufactured-record/0.1.0` bundle pin; any mismatch in `id`, `version`, or `contentDigest` → **`refused`** (`mfg-interop-schema-pin-mismatch`).

### 3.4 Closed Interop Diagnostic Catalog

Following `src/diagram-pivot/codes.ts:33-175`, every diagnostic code has exactly one fixed kind (`refused | unverified | changed | blocked`) and deterministic sorting (`path`, `code`, `key`). Raw private values are never echoed in messages. **Namespace isolation rule:** Every public API in `src/manufactured-interop/` emits **exclusively** codes from this closed `mfg-interop-*` catalog; whenever a reused `src/diagram-pivot/` primitive (`readXml`, `writeXml`, `checkKeyTuples`, `checkLedger`, `readRankRows`) returns a `codec-*` diagnostic, the boundary module translates it deterministically to its corresponding `mfg-interop-*` code below so callers never observe mixed namespaces.

| Code | Kind | Trigger |
|---|---|---|
| `mfg-interop-unsupported-format` | `refused` | Unknown format ID or unsupported schema edition/namespace URI |
| `mfg-interop-schema-pin-mismatch` | `refused` | Supplied mapping table, descriptor, or profile pin digest disagrees with pinned constant |
| `mfg-interop-read-malformed` | `refused` | Ill-formed XML, broken UTF-8, or invalid Part 21 lexical/grammar structure |
| `mfg-interop-read-forbidden` | `refused` | `DOCTYPE`, custom entity, XInclude, external DTD/entity resolution, or unsafe ZIP entry (`bounds-forbidden.ts`) |
| `mfg-interop-read-limit` | `refused` | Exceeds `READ_BOUNDS` (`file.bytes`, `xml.depth`, `xml.elementsPerPart`, `xml.tokensPerFile`, or Part 21 entity ceiling) |
| `mfg-interop-encoding-unsupported` | `refused` | XML encoding outside supported set (e.g., UTF-16 / EBCDIC / unrecognized charset) |
| `mfg-interop-unclassified-construct` | `refused` | Parser encountered a construct neither mapped to `G` nor captured in `K.residual` (guards Law 4) |
| `mfg-interop-unit-unmappable` | `refused` | Format unit cannot map unambiguously to UCUM via the pinned unit table |
| `mfg-interop-currency-unmappable` | `refused` | Currency token is not a valid pinned ISO 4217 3-letter code |
| `mfg-interop-decimal-overflow` | `refused` | Scalar decimal exceeds `decimal(38,10)` / `decimal(18,4)` bounds or contains non-finite `NaN`/`Infinity` in a modelled field |
| `mfg-interop-ambiguous-id` | `refused` | Duplicate foreign ID within one scope, or non-deterministic key derivation |
| `mfg-interop-key-collision` | `refused` | Two distinct foreign tuples derive the same `k1` key (reuses `codec-key-collision` check) |
| `mfg-interop-rank-conflict` | `refused` | Retired rank reused, live rank `> highWater`, or occurrence cardinality exceeds rank table |
| `mfg-interop-residual-orphan` | `refused` | Graph edit deleted or detached the anchor record of one or more non-empty `K.residual` slots |
| `mfg-interop-signature-invalidated` | `refused` | Graph edit mutated content inside a document carrying a Part 21 Ed. 3 `SIGNATURE` or XMLDSig (`hasSignature = true`) without explicit unsigned override |
| `mfg-interop-not-covered-loss` | `refused` | `exportRef(..., { strict: true })` asked to export a graph containing non-empty facts outside $\Sigma_F$ |
| `mfg-interop-roundtrip-selfcheck-failed` | `refused` | Export self-check (Law 4) failed to match `K.canonicalSourceDigest` on unmodified graph or failed canonical re-parse |
| `mfg-interop-carrier-missing` | `unverified` | Verification or residual-preserving export invoked without a required carrier |
| `mfg-interop-carrier-mismatch` | `unverified` | Tampered/corrupt carrier field, digest mismatch, or facet disagreement |
| `mfg-interop-binding-conflict` | `unverified` | Ledger maps two foreign IDs to one `k1` key, or rebinds a retired key |
| `mfg-interop-carrier-drift` | `changed` | Observed re-imported file has a valid carrier whose `semanticDigest` differs from the observed records (external edit detected) |
| `mfg-interop-privacy-blocked` | `blocked` | Strict privacy policy refuses storing personal operator/inspector names inside residual carrier |

---

## 4. Per-Format Canonicalization and Bijectivity Property Tests

### 4.1 XML Canonicalization ($C_{\text{xml}}$, Format Version `c-xml/0.1.0`)

$C_{\text{xml}}$ is defined cleanly on top of `src/diagram-pivot/xml-read.ts` (`readXml`), `src/diagram-pivot/xml-write.ts` (`writeXml`), and the syntactic-normalisation discipline of `src/bpmn-profile/nx.ts` (`NX-1..NX-4`). It requires **no DOM** and **no external C14N package**.

| Rule | Normative Canonical Form ($C_{\text{xml}}$) | Rationale & Alignment with Existing Code |
|---|---|---|
| **CX-1 (Encoding & Preamble)** | UTF-8 without BOM. Exact preamble `<?xml version="1.0" encoding="UTF-8"?>\n` prepended around `writeXml` output (the writer at `xml-write.ts:88-132` — `writeXml` exported at `:130`, writer class ending at `:122` — emits no XML declaration), with a single trailing `\n`. All `\r\n` and `\r` normalized to `\n`. `<!DOCTYPE>` and custom entities refused with `mfg-interop-read-forbidden` (translating `xml-tokens.ts:67` / `xml-entities.ts:14`'s `codec-read-forbidden`). | Matches `src/diagram-pivot/xml-encoding.ts`, `xml-entities.ts`, and `SPEC_ENGRAM_BPMN_PROFILE.md` W-7. **Parser gap noted (`[FACT]`):** `xml-encoding.ts:44-46` currently decodes only `utf-8` and `windows-1252`; UTF-16/ISO-8859-1 inputs refuse with `mfg-interop-encoding-unsupported` unless decoded in a thin pre-pass in `xml-canon-io.ts` (I1). |
| **CX-2 (Namespaces & Prefixes)** | Every element and attribute is resolved to its expanded name `(namespaceURI, localName)`. Under $C_{\text{xml}}$, each format declares a pinned prefix map on the root element only (e.g., default namespace or fixed prefix: `b2mml` default `http://www.mesa.org/xml/B2MML`, `qif` default `http://qifstandards.org/xsd/qif3`, `ap242` prefix `ap242:` for pinned `3001`/`4442` URI, `xsi:` for `http://www.w3.org/2001/XMLSchema-instance` iff at least one `xsi:*` attribute appears). Redundant inner `xmlns` re-declarations for the same URI are stripped (`NX-1` rule); non-standard foreign namespaces (e.g., B2MML extensions) bind deterministically as `ns1`, `ns2`, ... in first-appearance order sorted by URI. | Guarantees prefix-renaming invariance (`<qif:QIFDocument>` vs `<QIFDocument xmlns="...">`). Carrier `lexicalHints` optionally retains original prefixes for minimal-diff human exports, while $C_{\text{xml}}$ compares strictly under canonical prefixes. |
| **CX-3 (Attribute Order)** | On every element: namespace declarations first (`xmlns`, then `xmlns:*` sorted by prefix in Unicode code-point order `compareCodePoints`), followed by non-namespace attributes sorted by `(namespaceURI ?? "", localName)` in `compareCodePoints` order. Double quotes `"` only, single space between attributes. | Eliminates serializer attribute-order drift across PLM/MES/QA tools. |
| **CX-4 (Whitespace Policy)** | Schema-aware two-class rule (derived from pinned per-format element tables, mirroring `src/bpmn-profile/xsd.ts`): **(a) Element-only container elements** (e.g., `<OperationsPerformance>`, `<QIFDocument>`, `<MeasurementsResults>`, `<Uos>`): whitespace-only text children are stripped and emitted in **compact zero-indent form** (zero added spaces or newlines between child element tags). **(b) Text-bearing / mixed-content elements** (e.g., `<Description>`, `<Name>`, `<Note>`, `<WorkInstruction>`, `<ValueString>`): character data is preserved **verbatim** (after XML 1.0 CRLF→LF normalization); leading/trailing spaces inside text values are NEVER trimmed. Attribute values follow XML 1.0 §3.3.3 whitespace normalization (`xml-entities.ts:30-32`). | **Reason for compact zero-indent:** matches `src/diagram-pivot/xml-write.ts` verbatim (which emits zero added indentation), allowing $C_{\text{xml}}$ to reuse `writeXml` directly without a second pretty-printer, minimizing canonical byte size before SHA-256 hashing, and eliminating indentation-width drift across tools while guaranteeing zero mutation of meaningful text strings. |
| **CX-5 (Empty Elements, Escaping & CDATA)** | Elements with zero children serialize as `<name .../>` (`src/diagram-pivot/xml-write.ts:97-100`). CDATA sections are decoded to character data (`xml-read-core.ts:17`) and re-escaped strictly using `xml-write.ts:14, 22-29`'s uniform character set (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#9;`, `&#10;`, `&#13;`, and `&#127;`..`&#159;` for `\u007F-\u009F` in both attributes and text; zero CDATA sections in canonical output). | Exact 1:1 match with `xml-read-core.ts:17` (coalesces CDATA into text) and `xml-write.ts:14, 22-29, 97-100`, enabling verbatim reuse of `writeXml` without diverging escape rules. |
| **CX-6 (Comments & Processing Instructions)** | XML comments (`<!-- ... -->`) and processing instructions (`<?...?>` other than the XML declaration) are **Class (B) normalized-away trivia** (Law 1): they are dropped during canonicalization and excluded from the $C_{\text{xml}}$ equivalence class, matching W3C C14N 1.0 without comments, `src/diagram-pivot/xml-tokens.ts:52-56` (comment tokens carry no text payload), and the reader's token switch at `xml-read-core.ts:80-93`, which has no `comment` case — comment tokens simply fall through and are discarded, while `instruction` tokens (`:90-92`) yield advisories only. | Explicitly declared Law 1 Class (B) boundary: raw-byte preservation does **not** hold for XML comments or non-declaration PIs; two XML files differing only in comments/PIs compare equal under $C_{\text{xml}}$ (and implementers must never attempt to store comments in `K.residual`). *(If a future tenant requires comment-preserving patching on unmodified files, `xml-write.ts:writeXmlEdits` already supports offset-based attribute edits without touching surrounding bytes.)* |
| **CX-7 (Numeric Lexical Form)** | In schema-declared **numeric slots** (`xs:decimal`, `xs:double`, `xs:float`, `xs:integer` on modelled fields): normalize to exact canonical base-10 string via `BigInt` decimal parsing — strip leading `+`, strip redundant leading zeros (`007` → `7`), normalize `-0` / `-0.0` → `0`, strip trailing fractional zeros (`1.500` → `1.5`, `2.0` → `2`), expand scientific notation (`1.5E-3` → `0.0015`) without IEEE-754 float conversion. For `xs:double`/`xs:float` in **residual** (unmodelled) elements, preserve the exact raw lexical text untouched. | Ensures `1.50`, `1.5`, and `1.5E+0` in a tolerance or quantity compare equal without ever converting through binary float; residual CAD coordinates stay untouched. |
| **CX-8 (Boolean & Date/Time Lexical Form)** | `xs:boolean` (`0`/`1`/`true`/`false`) normalizes to `true` / `false`. `xs:dateTime` with an explicit timezone offset normalizes to UTC `Z` with stripped trailing fractional-second zeros; timezone-less `xs:date` / `xs:dateTime` retains its exact lexical value without inventing a timezone. | Prevents timezone-offset representation drift (`+00:00` vs `Z`) without fabricating timezone semantics. |
| **CX-9 (Child Element Order)** | **Preserved** in document order for all sibling elements unless a schema explicitly defines an unordered set AND the format codec declares a deterministic sort key (for residual subtrees, exact anchor order is ALWAYS preserved). Fresh carrier-less exports emit children in pinned schema sequence order (matching `SPEC_ENGRAM_BPMN_PROFILE.md` W-4). | Guarantees XSD `<xs:sequence>` validity on every export. |

### 4.2 STEP Part 21 Canonicalization ($C_{\text{p21}}$, Format Version `c-p21/0.1.0`)

ISO 10303-21 clear text files (`.stp` / `.step`) are **not XML**. `engram` implements a pure-TypeScript, bounded Part 21 lexer, parser, emitter, and canonicalizer decomposed into 9 focused modules (lot I2, strictly ≤150 counted lines per code file, zero external runtime dependencies, zero Python).

| Rule | Normative Canonical Form ($C_{\text{p21}}$) | Rationale & Edge Cases |
|---|---|---|
| **CP-1 (Encoding, Line Endings & Comments)** | UTF-8 without BOM, LF (`\n`) line endings only, trailing `\n`. Block comments `/* ... */` are **Class (B) normalized-away trivia** (Law 1): stripped during canonicalization and excluded from the $C_{\text{p21}}$ equivalence class (matching CX-6; never stored in `K.residual`). Part 21 Ed. 2 (`FILE_DESCRIPTION` implementation level `'2;1'`) encodes non-ASCII strings via canonical uppercase `\X2\<4-hex>\X0\` (BMP) / `\X4\<8-hex>\X0\` (astral); Ed. 3 (`'3;1'`) permits normalized UTF-8 NFC directly inside strings while decoding legacy `\X\`/`\X2\`/`\X4\`/`\S\` escapes identically before comparison. | Prevents false diffs from editor line-wrapping, indentation, block comments, or equivalent STEP control-directive escapes while declaring explicitly that block comments are not raw-byte preserved. |
| **CP-2 (Section Order & Framing)** | Exact section order: `ISO-10303-21;` → `HEADER;` (`FILE_DESCRIPTION`, `FILE_NAME`, `FILE_SCHEMA`, plus optional Ed. 3 `FILE_POPULATION`, `SECTION_LANGUAGE`, `SECTION_CONTEXT`) → `ENDSEC;` → optional Ed. 3 `ANCHOR;...ENDSEC;` → optional Ed. 3 `REFERENCE;...ENDSEC;` → one or more `DATA;` (or `DATA(params);`) `...ENDSEC;` → `END-ISO-10303-21;` → optional Ed. 3 `SIGNATURE;...ENDSEC;` *(exact Ed. 3 `SIGNATURE` closing delimiter syntax `ENDSEC;` vs `END_SECTION;` is `source-gap` — verify against ISO 10303-21:2016 before enabling Ed. 3 signature emission in I2)*. | Preserves full Part 21 Ed. 2 and Ed. 3 structure losslessly. |
| **CP-3 (Entity Instance Naming `#<n>` & Independent Orderings)** | **Carrier-backed mode (Law 1 & Law 2a, $K \neq \varnothing$):** original numeric `#<n>` IDs are preserved in `K.ledger` (for mapped entities) and `K.residual` (for unmodelled entities); within each `DATA` section, entities are sorted in **ascending numeric order** of `<n>` (`#9` before `#10`, removing leading zeros: `#0010` → `#10`). **Carrier-less fresh export (Law 2b / P2b, $K = \varnothing$):** entities are assigned deterministic `#1`, `#2`, ... by canonical business-key traversal of $\pi_{\Sigma_F}(G)$ (`Item` by `(partNumber, revision)`, `BomLine` by `(parentItemId, findNumber)`, `Occurrence` by `(bomLineId, index)`, etc.); `exportRef` records the resulting 1:1 bijection `idMap: OldId -> NewK1Key` so Law 2b / P2b verifies exact graph isomorphism under `idMap` (and subsequent carrier-backed cycles satisfy Law 2a with `idMap = id`). **Two independent normative orderings:** `DATA`-section emission order (ascending **numeric** `<n>`, `#9` before `#10`) and `K.ledger` entry order (**Unicode code-point** `compareCodePoints` over `entry.foreignId`, inherited verbatim from `src/diagram-pivot/ledger.ts:98`, where `"#10"` precedes `"#9"`) are **strictly independent** — both are normative in their own artifact and must never be conflated. | Reconciles carrier-backed `#<n>` preservation (Law 1 / Law 2a) with deterministic carrier-less numbering (Law 2b) and prevents implementers from "fixing" either `ledger` code-point sort or Part 21 numeric sort to match the other. |
| **CP-4 (Casing & Punctuation Spacing)** | EXPRESS entity names, header keywords, and enumerations `.T.`, `.F.`, `.U.`, `.MILLI.`, etc. are uppercase ASCII. Exactly one entity per line: `#<n>=ENTITY_NAME(arg1,arg2);` (zero spaces around `=`, `(`, `,`, `)`, `;`). Complex entity external mapping `#<n>=(SUB_A(...)SUB_B(...));` sorts component entity records alphabetically by uppercase EXPRESS entity name (ISO 10303-21 external mapping order, `unverified against the standard text`). | Eliminates multi-line wrapping and spacing noise while remaining valid Part 21. |
| **CP-5 (Scalars: INTEGER vs REAL, Null `$`, Derived `*`)** | **`INTEGER` vs `REAL` distinction is strictly preserved:** Part 21 distinguishes integer `1` from real `1.` / `1.0` syntactically by the decimal point! Under $C_{\text{p21}}$: integers normalize as exact base-10 (`+01` → `1`, `-0` → `0`); reals normalize as exact base-10 **always containing `.`** (`1.` / `1.000` / `1.0E+0` → `1.0`; `1.50E-2` → `0.015`; `-0.0` → `0.0`). In **residual** geometry entities (e.g., `CARTESIAN_POINT`), raw finite real tokens are canonicalized with exact decimal scaling (never rounded through binary float). Null `$`, derived `*`, and binary literals `"0..."` preserve exact token form (uppercase hex in binaries). | Prevents a classic STEP round-trip failure where normalizing `1.0` to `1` turns a `REAL` into an `INTEGER` and breaks strict STEP validators. |
| **CP-6 (Strings)** | Single-quoted strings preserve exact character sequence; apostrophes escaped as `''`, backslashes as `\\`. | Standard Part 21 string escaping. |
| **CP-7 (Ed. 3 `SIGNATURE` Integrity)** | If `hasSignature === true` and `G` is unchanged, the carrier reproduces the canonical file and signature bytes intact. If `G` was mutated, `exportRef` **refuses** with `mfg-interop-signature-invalidated` unless `{ dropSignature: true }` is explicitly passed. | Never emits a forged or broken cryptographic signature. |

### 4.3 Property Tests Proving Both Directions

All property tests run deterministically in Vitest using a pure-TypeScript seeded PRNG (e.g., Mulberry32 with fixed seeds in the test suite — **zero new test/runtime dependencies**, zero flakiness). Each property runs across **all P0 formats** (`ap242-xml`, `ap242-p21`, `b2mml`, `qif3`) plus `plcs-xml` once lot I9 lands:

| Property ID | Formal Statement | Generators / Inputs | Failure Condition |
|---|---|---|---|
| **P1 (Foreign Round-Trip)** | $\forall X \in \text{Fixtures}_F \cup \text{GenForeign}_F(N=50)$: `const r = importRef(F, X); const e = exportRef(F, r.graph, r.carrier); expect(C_F(e.bytes)).toEqual(C_F(X))` | Synthetic domain fixtures + audited public fixtures + seeded random valid XML/Part 21 trees with nested assemblies, tolerances, residuals | Any byte mismatch under $C_F$, or any non-`ok` status on valid input |
| **P2a (Carrier-Backed Engram Round-Trip, Law 2a)** | $\forall (G, K)$ produced by `importRef(F, X)` or a prior `exportRef(F, G0)`: `const e = exportRef(F, G, K); const r = importRef(F, e.bytes); expect(canonicalBytes(project(F, r.graph))).toEqual(canonicalBytes(project(F, G)))` and `e.idMap` is the identity map on all bound IDs | Seeded valid carrier-backed `manufactured` and `manufactured-record` datasets ($N=50$ per format) | Any `id` drift, semantic drift, placement drift, lost precision, altered relation, or phantom direct value |
| **P2b (Carrier-Less Engram Round-Trip via `idMap`, Law 2b)** | $\forall G \in \text{GenGraph}(\Sigma_F, N=50)$ with arbitrary author-chosen opaque IDs: `const e = exportRef(F, G); const r = importRef(F, e.bytes);` assert `e.idMap` is a 1:1 bijection between `Ids(project(F, G))` and `Ids(project(F, r.graph))`, `expect(canonicalBytes(remapIds(projectExact(F, G), e.idMap))).toEqual(canonicalBytes(projectExact(F, r.graph)))`, and every mapped `Occurrence.placement` matches within `|Δt| <= 1e-9` and `|1 - |q·q'|| <= 1e-12` after hemisphere normalization | Seeded valid `manufactured` and `manufactured-record` datasets with non-`k1` author-chosen opaque IDs exercising every mapped type, decimal scale, UCUM unit, rigid placement, and relation | Non-bijective `idMap`, any exact-field or relation mismatch after `idMap` substitution, placement tolerance exceeded, or phantom direct value |
| **P3 (Idempotence / Second Cycle)** | For `(G1, K1) = importRef(F, X)`, `X1 = exportRef(F, G1, K1).bytes`, `(G2, K2) = importRef(F, X1)`, `X2 = exportRef(F, G2, K2).bytes`: `X1 === X2` (exact raw bytes!), `canonicalBytes(G1) === canonicalBytes(G2)`, and `K1.canonicalSourceDigest === K2.canonicalSourceDigest` | Same as P1 | Any drift on repeated import/export cycles |
| **P4 (Residual Non-Interference)** | Inject seeded unmodelled subtrees (BREP faces, OAGIS headers, QIF statistics/rules, vendor extension attributes) into $X$; mutate a modelled field in `G` (e.g., `Requirement.upperLimit`, `Operation.durationMinutes`, `Measurement.value`); export → re-import: mutated field reflects new value AND every untouched residual slot equals original under $C_F$ | Fixtures + seeded residual injectors across all 4 P0 formats | Any dropped, reordered, or corrupted residual element/entity |
| **P5 (No Silent Drop & Tamper Refusal)** | Negative mutation suite: (a) delete parent of a residual anchor → `mfg-interop-residual-orphan`; (b) mutate a Part 21 file with `SIGNATURE` → `mfg-interop-signature-invalidated`; (c) tamper 1 byte of carrier JSON/digest → `mfg-interop-carrier-mismatch`; (d) duplicate foreign ID → `mfg-interop-ambiguous-id` / `mfg-interop-binding-conflict`; (e) inject `<!DOCTYPE>` / XXE / XInclude → `mfg-interop-read-forbidden`; (f) exceed `READ_BOUNDS` → `mfg-interop-read-limit`; (g) pass unmapped unit / decimal overflow → `mfg-interop-unit-unmappable` / `mfg-interop-decimal-overflow` | Targeted negative vectors (mirroring BPMN `B-N`) | Any silent drop, wrong code, or uncaught exception |
| **P6 (Canonicalizer Soundness)** | **Equivalence:** permuting XML attributes, renaming namespace prefixes, re-indenting element-only containers, inserting comments, or rewriting `1.50` ↔ `1.5` ↔ `1.5E+0` (or Part 21 entity order / `1.` ↔ `1.0`) yields identical $C_F$ bytes. **Non-Equivalence:** changing significant text whitespace, a single decimal digit, a unit, a foreign ID, or Part 21 `1` vs `1.0` yields strictly different $C_F$ bytes | Seeded equivalence/inequivalence pairs | False positive or false negative in $C_F$ |
| **P7 (Cross-Domain PLM→MES→QA Chain)** | Import synthetic `quad-08` (pinned 1:1 business values of `stp-mp8` per §6.2) from **AP242** (PLM design + masses + PMI tolerances) + **B2MML** (MES routing + work centres + lots + operation records) + **QIF 3.0** (QA inspection plan + serial `0001` measurements + pending `Nonconformity`), combine with the pinned `cost` partition (`Offer`s + `CostBasis`) → correlate & bind definition + record profiles (`SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §9) → assert exact rollups (`313.7 g`, `94.47 USD` procured, `90.42 USD` installed, `169.47 USD` with `150 min` labour), exact verdicts (`1.8 mm` PASS, `54 Cel` FAIL), and binder rules T1–T9 → export all three formats (confirming `Offer`/`CostBasis` reported in `notCovered`) → re-import all three → assert identical bound `ManufacturedBindResult` | Coherent multi-domain synthetic assembly (`quad-08`, §6.2 value table) | Any broken trace link, arithmetic/verdict mismatch against profile §6.5/§7.5, silent cost loss, or digest mismatch across the round-trip |

---

## 5. Identity, Units, Currency, and Exact Decimal Mapping

### 5.1 Identity Mapping: Engram Keys vs Format IDs

`engram.manufactured/0.1.0` and `engram.manufactured-record/0.1.0` require opaque, language-neutral primary IDs matching `^[A-Za-z][A-Za-z0-9._:-]{0,127}$` (`SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §3.5, G0 I-12). External standards use heterogeneous, sometimes transient or Unicode/space-bearing identifiers.

#### Normative 3-Tuple Key Derivation (Reusing `keys.ts` & `ledger.ts` Verbatim)

To reuse `deriveOccurrenceKey` (`src/diagram-pivot/keys-base32.ts:51-53`), `checkKeyTuples(..., true)` (`src/diagram-pivot/keys.ts:102-127`), and `checkLedger(..., "ledger", true)` (`src/diagram-pivot/ledger.ts:132-138`) **verbatim** without introducing a second key verifier, every imported `engram` record ID is derived from the exact **3-element** RFC 8785 preimage `[viewId, recordRef, n]`:

1. **`viewId`** = exact format ID (`"ap242-xml" | "ap242-p21" | "b2mml" | "qif3" | "plcs-xml"`).
2. **`recordRef`** = `canonicalBytes([scope, nativeId])` — the RFC 8785 canonical JSON **text** (a `string`, not raw bytes and not the array itself) of an injective 2-element packing of the format-local entity scope (e.g., `"part"`, `"usage"`, `"occ"`, `"feature"`, `"material"`, `"segment"`, `"lot"`, `"measurement"`) and the canonical native foreign identifier (`nativeId`). `canonicalBytes` (`src/ontology-guardian/canonical.ts:12`, re-exported from `canonical-core.ts`) returns a string; `recordRef` is typed `string` in `keys.ts` (`OccurrenceAddress.recordRef: string`) and validated as a non-empty string. Because RFC 8785 JSON escaping is injective and never empty, `(scope, nativeId)` maps 1:1 to `recordRef` with zero delimiter ambiguity, and `recordRef` serves as the shared key in `K.ranks`.
3. **`n`** = non-negative integer rank (`0` for primary records and single-instance bindings; `1..k` for materialized sub-occurrences expanded from one quantified foreign record).
4. **`engramId` (= `key`)** = `deriveOccurrenceKey(viewId, recordRef, n)` = `deriveKey("k1", [viewId, recordRef, n])` → `"k1"` + 26 lowercase RFC 4648 base32 characters (always valid `^[A-Za-z][A-Za-z0-9._:-]{0,127}$`, G0 I-12). For every imported node type — including `BomLine` and `Occurrence` — the `engram` primary key `id` **equals** this recomputed `k1` key; there is no separate secondary ID layer.
5. **`ledger[i].foreignId`** = `canonicalBytes([scope, nativeId, n])` — the RFC 8785 canonical JSON **text** (a `string`, typed `string` in `ledger.ts` as `LedgerEntry.foreignId` and validated as non-empty) of an injective 3-element packing of `(scope, nativeId, n)`. Packing `scope` and `n` into `ledger[i].foreignId` guarantees uniqueness across both distinct element scopes (e.g., B2MML `<MaterialDefinition><ID>X</ID>` vs `<Equipment><ID>X</ID>`) and multi-rank expansions (`n = 0, 1..k` of one `recordRef`), satisfying the global `foreignId` uniqueness invariant enforced in `pairingDiagnostics` (`src/diagram-pivot/ledger.ts:111-127`, duplicate check at `:116`) while sorting deterministically by Unicode `compareCodePoints` (`ledger.ts:98`).

**Normative type rule:** `recordRef` and `foreignId` are always the canonical JSON *text* (string) returned by `canonicalBytes` — never the packed array itself and never raw bytes. The k1 preimage is therefore the 3-element array `[viewId, recordRefText, n]`, where `recordRefText` is itself a JSON string *containing* JSON text; this double-encoding is deterministic and injective.

**Worked example (normative):** for `viewId = "ap242-p21"`, scope `"usage"`, `nativeId = "#42"`, `n = 0`:
- `recordRef` = `canonicalBytes(["usage", "#42"])` = the 15-character string `["usage","#42"]`
- `ledger[i].foreignId` = `canonicalBytes(["usage", "#42", 0])` = the string `["usage","#42",0]`
- k1 preimage = `["ap242-p21","[\"usage\",\"#42\"]",0]` (RFC 8785 text of the 3-element array)
- `key` = `deriveOccurrenceKey("ap242-p21", "[\"usage\",\"#42\"]", 0)` = `k1mt5gucxabmilrsnh73jjdhkw4i` ("k1" + 26 lowercase RFC 4648 base32 characters)

| Format | Native Identifier Shape (`nativeId`) | Stability | `recordRef` & Carrier Ledger Binding (`deriveKey("k1", [viewId, recordRef, n])`) |
|---|---|---|---|
| **AP242 XML** (`ap242-xml`) | `uid` (`xs:ID`, file-scoped XML ID) + business keys (`Part.id` = partNumber, `PartVersion.id` = revision, `NextAssemblyOccurrenceUsage.referenceDesignator`) | Business keys stable; `uid` file-scoped | `viewId = "ap242-xml"`, `nativeId = "<uid>"`, `recordRef = canonicalBytes([scope, nativeId])`, `key = deriveOccurrenceKey("ap242-xml", recordRef, n)`. `Item.partNumber` & `Item.revision` store verbatim business keys; original `uid` restored from `ledger[i].foreignId` on export. |
| **AP242 Part 21** (`ap242-p21`) | `#<positive-int>` entity instance name (leading zeros stripped, volatile across CAD saves) + optional Ed. 3 `ANCHOR` URI + business keys (`PRODUCT.id`, `PRODUCT_DEFINITION_FORMATION.id`, `NAUO.id`) | `#<n>` volatile; `ANCHOR` & business keys stable | `viewId = "ap242-p21"`, `nativeId = "#<n>"` (or `"anchor:<uri>"` when Ed. 3 `ANCHOR` exists), `recordRef = canonicalBytes([scope, nativeId])`, `key = deriveOccurrenceKey("ap242-p21", recordRef, n)`. Carrier-backed export restores exact `#<n>` (CP-3); business continuity across re-exports uses `(partNumber, revision)` and `(parentItemId, findNumber)` (`SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §3.3). |
| **PLCS** (`plcs-xml`) | `Identification_assignment` `[context, role, id]` + URN/UUID | Context-scoped stable | `viewId = "plcs-xml"`, `nativeId = [context, role, id]` (or URN/UUID string), `recordRef = canonicalBytes([scope, nativeId])`, `key = deriveOccurrenceKey("plcs-xml", recordRef, n)`; context/role metadata preserved in `K.lexicalHints`. |
| **B2MML** (`b2mml`) | `<ID schemeID="..." schemeAgencyID="..." schemeVersionID="...">text</ID>` (UN/CEFACT Core Component `IdentifierType`; may contain spaces, slashes, or Unicode) | Stable within `(schemeAgencyID, schemeID)` | `viewId = "b2mml"`, `nativeId = [schemeAgencyID ?? "", schemeID ?? "", value]`, `recordRef = canonicalBytes([scope, nativeId])`, `key = deriveOccurrenceKey("b2mml", recordRef, n)` (always valid `k1...` regardless of spaces/Unicode in `<ID>`); scheme attributes preserved in `K.lexicalHints.foreignIdMeta` for exact export. |
| **QIF 3.0** (`qif3`) | Dual IDs: **(a) `QPId`** (RFC 4122 UUID, normalized lowercase, persistent across MBD → Plans → Results) AND **(b) `id`** (`QIFIdType`, `xs:unsignedInt` local to one `<QIFDocument>`) | `QPId` globally persistent; `id` file-scoped | `viewId = "qif3"`; when `QPId` is present, `nativeId = "qpid:<uuid>"` and file-local `QIFIdType` integer is stored in `K.lexicalHints.foreignIdMeta["qifId"]` so export restores exact internal `id`/`Id` cross-references. When an element lacks `QPId`, `nativeId = "qifid:<n>"`. `recordRef = canonicalBytes([scope, nativeId])`, `key = deriveOccurrenceKey("qif3", recordRef, n)`. |

#### Multi-Occurrence Rank Table (`allowRanks = true`) & `Occurrence.index` Reconcile Rules

In `src/diagram-pivot/ranks.ts`, `readRankRows(ranks, true)` (`ranks.ts:80`; `readFacts` at `:36`) admits `n >= 0` while omitting the default single-rank entry `{ live: [0], highWater: 0 }` (`ranks.ts:69-71`). Manufactured assemblies map foreign assembly usages to `BomLine` and `Occurrence` (`SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §3.3: `Occurrence` has `key: [id]`, `unique: [[bomLineId, index]]`, `index >= 1`, and discrete-unit count `<= BomLine.quantity` policed by `mfg-occurrence-overflow`) under two normative patterns:

1. **Primary key equality:** Every imported `BomLine.id` and `Occurrence.id` **is** its recomputed `k1` key (`deriveOccurrenceKey(viewId, recordRef, n)`). There is no independent ID registry that can drift from `K.ledger`.
2. **Case A — Quantified foreign usage expanding into 1 `BomLine` + `k` `Occurrence` rows** (e.g., one AP242 `QUANTIFIED_ASSEMBLY_COMPONENT_USAGE` `#42` with `quantity = 8` and `k <= 8` materialized occurrences, or a 1:1 single-instance usage expanding into 1 `BomLine` + 1 `Occurrence`):
   - Shared `recordRef = canonicalBytes(["usage", "#42"])`.
   - **`rank = 0` is strictly reserved for the `BomLine` row itself** (`BomLine.id = k1(viewId, recordRef, 0)`, `ledger.foreignId = canonicalBytes(["usage", "#42", 0])`).
   - **Materialized `Occurrence` rows occupy ranks `n >= 1` with the normative bijection `Occurrence.index = rank`.** Thus `rank = 1..8` maps 1:1 to `Occurrence.index = 1..8` (satisfying profile §3.3 `index >= 1`), and `K.ranks` records `{ recordRef, live: [0, 1, ..., 8], highWater: 8 }` (present in `K.ranks` because `highWater >= 1`).
   - **Deletion & re-addition preserve uniqueness:** Retired ranks (`{ r in 0..highWater | r not in live }`, computed in `carrier-verify.ts` directly over `readRankRows(..., true)` because `ranks.ts:99-105` `rankTable` is rank-0-only) are **never reused** (`mfg-interop-rank-conflict`). Deleting occurrence rank `3` leaves `3` retired; adding a replacement occurrence draws `rank = highWater + 1 = 9` and assigns `Occurrence.index = 9`. Because all live occurrence ranks `n >= 1` are strictly distinct positive integers, `unique: [[bomLineId, index]]` holds by construction.
   - **Overflow preservation (`mfg-occurrence-overflow`):** For discrete units (`"1"` / UCUM `"{each}"`), the codec enforces `|live ∩ {n >= 1}| <= BomLine.quantity` (refusing any overflow with `mfg-interop-rank-conflict` on import/export, keeping the companion profile's `mfg-occurrence-overflow` invariant satisfied at every boundary).
3. **Case B — Distinct per-instance foreign usages grouped under one `BomLine`** (e.g., 8 separate AP242 `NEXT_ASSEMBLY_USAGE_OCCURRENCE` entities `#51..#58` or 8 QIF `<Component>` elements sharing one `(parentItemId, findNumber)` `BomLine` of `quantity = 8`):
   - The shared `BomLine` binds at `rank = 0` under its group anchor `recordRef = canonicalBytes(["bomline", [parentNativeId, findNumber]])` (omitting a row from `K.ranks` while `live = [0], highWater = 0` per `ranks.ts:69-71`).
   - Each foreign instance entity `#51..#58` binds under its **own** distinct `recordRef_j = canonicalBytes(["occ", "#51"])` at `rank = 0` (`Occurrence.id = k1(viewId, recordRef_j, 0)`), and receives a deterministic 1-based `Occurrence.index = 1..k` ordered by canonical `nativeId` (ascending numeric `#<n>` for Part 21, `compareCodePoints` for XML/QIF), preserved across edits via `(bomLineId, index)` / `K.lexicalHints`. Since `k = BomLine.quantity` and indices are strictly `1..k`, both `unique: [[bomLineId, index]]` and `mfg-occurrence-overflow` hold identically.

#### Cross-Domain Identity Correlation (PLM + MES + QA)
When importing a multi-domain dataset (AP242 + B2MML + QIF 3.0) into one `engram` graph, codecs **never** merge nodes by label similarity or fuzzy heuristics. Joining across domains occurs strictly via an explicit, pinned **Correlation Manifest** (`engram.mfg-correlation/0.1.0`) matching exact business anchors:
1. **PLM ↔ MES:** exact `(Item.partNumber, Item.revision)` ↔ B2MML `MaterialDefinition` `(ID, Version)` (or explicit `foreignId` mapping entry).
2. **PLM ↔ QA:** exact `(Item.partNumber, Item.revision)` and/or persistent QIF `QPId` pinned to `Item` / `Feature` / `Requirement` / `Representation`.
3. **MES ↔ QA:** exact `(ProducedUnit.itemRef, serialNumber | lotNumber)` and `Operation.id` ↔ QIF `MeasurementPlan` action group.
Any unresolved cross-domain reference fails closed in the binder (`mfg-trace-unresolved`, `SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §9.2).

### 5.2 Units Mapping (UCUM)

`engram.manufactured/0.1.0` and `engram.manufactured-record/0.1.0` represent every physical unit as a **UCUM** case-sensitive ASCII code (`SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §6.1).

- **UCUM Authority & Licence (`[PUBLIC-VERIFIED]`):** Maintained by Regenstrief Institute, Inc. (`ucum-essence.xml`, copyrighted by Regenstrief Institute, Inc. and the UCUM Organization under the UCUM Licence requiring copyright/attribution notice). Exact verbatim redistribution clauses of `ucum-essence.xml` are `source-gap` (not vendored); `engram` uses a compact, clean-room pinned unit-conversion & mapping table (SI base + prefixed + engineering units) with attribution, so full `ucum-essence.xml` vendoring is unnecessary at runtime.
- **Per-format deterministic bidirectional unit crosswalk:**

| Physical Unit | Engram UCUM | AP242 Part 21 (`ISO 10303-41`) | AP242 XML (`Unit`) | B2MML (`<UnitOfMeasure>`, UN/ECE Rec. 20) | QIF 3.0 (`<FileUnits>` / `<PrimaryUnits>`) |
|---|---|---|---|---|---|
| millimetre | `mm` | `SI_UNIT(.MILLI.,.METRE.)` | `mm` / `millimetre` | `MMT` | `<LinearUnit><SIUnitName>meter</SIUnitName><UnitName>mm</UnitName><UnitConversion><Factor>0.001</Factor></UnitConversion>` |
| metre | `m` | `SI_UNIT($,.METRE.)` | `m` / `metre` | `MTR` | `<LinearUnit><SIUnitName>meter</SIUnitName><UnitName>m</UnitName>` |
| inch (international) | `[in_i]` | `CONVERSION_BASED_UNIT('INCH', LENGTH_MEASURE_WITH_UNIT(LENGTH_MEASURE(25.4), #mm))` | `inch` | `INH` | `<LinearUnit><SIUnitName>meter</SIUnitName><UnitName>inch</UnitName><UnitConversion><Factor>0.0254</Factor></UnitConversion>` |
| gram / kilogram | `g` / `kg` | `SI_UNIT($,.GRAM.)` / `SI_UNIT(.KILO.,.GRAM.)` | `g` / `kg` | `GRM` / `KGM` | `<MassUnit><SIUnitName>kilogram</SIUnitName>...` |
| cubic centimetre | `cm3` | `DERIVED_UNIT` (`cm^3`) | `cm3` | `CMQ` | `<VolumeUnit>` (derived) |
| newton-metre | `N.m` | `DERIVED_UNIT` (`N * m`) | `N.m` | `NU` | `<ForceUnit>` × `<LinearUnit>` |
| degree Celsius / kelvin | `Cel` / `K` | `SI_UNIT($,.DEGREE_CELSIUS.)` / `SI_UNIT($,.KELVIN.)` | `Cel` / `K` | `CEL` / `KEL` | `<TemperatureUnit><SIUnitName>kelvin</SIUnitName>...` |
| degree / radian | `deg` / `rad` | `CONVERSION_BASED_UNIT('DEGREE', ...)` / `SI_UNIT($,.RADIAN.)` | `deg` / `rad` | `DD` / `C81` | `<AngularUnit><SIUnitName>radian</SIUnitName>...` |
| second / minute / hour | `s` / `min` / `h` | `SI_UNIT($,.SECOND.)` / conversion | `s` / `min` / `h` | `SEC` / `MIN` / `HUR` | `<TimeUnit><SIUnitName>second</SIUnitName>...` |
| discrete count (each) | `{each}` (or `1`) | `CONTEXT_DEPENDENT_UNIT('EACH')` / `COUNT_MEASURE` | `each` | `EA` / `C62` | dimensionless count |

- **Lossless unit round-trip rule:** When an external format uses a valid mapped synonym (e.g., B2MML `KGM` or `Kilograms` mapped via pinned alias table to UCUM `kg`), `engram` stores canonical `"kg"` in the graph **and** stores `foreignUnit: "KGM"` in `K.lexicalHints`. Export restores `"KGM"` if the graph's unit is still `"kg"`, or converts and emits the canonical foreign token if the user edited the unit in `engram`. Any unit token absent from the pinned table refuses with `mfg-interop-unit-unmappable` (never silently passed through as raw text into a `quantity` rollup).

### 5.3 Currency Mapping (ISO 4217)

- **Authority & Licence (`[PUBLIC-VERIFIED]`):** ISO 4217 Maintenance Agency (SIX Group) publishes Table A.1 (`list-one.xml`) publicly for reference; ISO retains standard IP, so `engram` embeds only a minimal pinned lookup of active 3-letter uppercase alphabetic codes + minor-unit exponents (`USD: 2`, `EUR: 2`, `CAD: 2`, `GBP: 2`, `CHF: 2`, `JPY: 0`, `BHD: 3`, etc.) without redistributing ISO prose.
- **Format coverage:** Neither AP242 nor QIF 3.0 models commercial pricing (`Offer`, `CostBasis`). In B2MML, monetary amounts appear only in optional material/parameter properties or extensions; when mapped to a `valueKind = "money"` `Characteristic` or `Offer`, the 3-letter code is validated against the pinned ISO 4217 table (unknown code refuses with `mfg-interop-currency-unmappable`). Cross-currency sums still obey `SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §6.4 (`mfg-currency-mismatch` without explicit dated FX rate).

### 5.4 Decimal Exactness and Precision Boundaries

1. **Zero IEEE-754 float path:** Every modelled decimal string from XML or Part 21 is parsed directly by a pure-TS exact decimal parser (`src/manufactured-interop/decimal.ts`, ≤150 lines) into `{ digits: bigint, scale: number }` (supporting optional sign, integer/fractional digits, and base-10 scientific exponent `[eE][+-]?[0-9]+`). `Number(...)` is never called on decimal values.
2. **Profile precision enforcement:** `engram.manufactured/0.1.0` and `engram.manufactured-record/0.1.0` declare `decimal(38,10)` for quantities/characteristics/requirements/measurements and `decimal(18,4)` for money and operation durations (`SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §3.3, §4.2).
   - If a modelled input value exceeds the column's `(precision, scale)` (e.g., 15 fractional digits or `> 10^28`), `importRef` **refuses** with `mfg-interop-decimal-overflow` rather than silently truncating or rounding!
   - **Unit-conversion exactness:** Converting between exact-rational units (e.g., `mm` ↔ `m`, `g` ↔ `kg`, `in` = exact `25.4 mm`, `min` = `60 s`) uses exact `BigInt` rational scaling. Non-terminating conversions (e.g., `deg` ↔ `rad` involving $\pi$, or `s` → `min` for `10 s`) are **never** rounded during import; instead `engram` stores the measurement/requirement in its exact imported UCUM unit (`deg`, `s`) and applies exact decimal conversion only during computed rollup/verdict evaluation, preserving full round-trip bijectivity.
3. **CAD rigid `placement` coordinates (`Occurrence.placement`):**
   - `SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §10.2 stores `placement` as JSON `{ translation: [x, y, z], rotation: [x, y, z, w], lengthUnit }` with unit quaternion tolerance `|‖q‖ - 1| <= 1e-6`.
   - Because converting an AP242 `AXIS2_PLACEMENT_3D` (`location`, `axis` Z, `ref_direction` X) or a QIF 3×3 rotation matrix to a quaternion involves `Math.sqrt` (non-exact irrational arithmetic!), converting back from quaternion to direction cosines would introduce `1e-16` float drift and violate Law 1!
   - **Bijective resolution (`[JUDGMENT]`):** Every imported or exported quaternion is canonicalized to a single hemisphere (`w > 0`, or first non-zero component of `[x, y, z]` positive when `w === 0`) so `+q` and `-q` never flip ambiguously. On import, `Occurrence.placement` receives the hemisphere-canonicalized quaternion for Studio/DS 3D display **AND** `K.lexicalHints` stores the exact original AP242 `AXIS2_PLACEMENT_3D` / QIF `Matrix33` lexical numbers plus a digest of `Occurrence.placement`. On **carrier-backed** export (Law 1 & Law 2a): if `Occurrence.placement` is unchanged, emit the exact original matrix/axes from `K.lexicalHints` (satisfying Law 1 byte-for-byte and Law 2a bit-for-bit!). On **carrier-less** export (Law 2b, `K = ∅`) or when the user edited `Occurrence.placement` in `engram`: recompute the orthogonal matrix deterministically from the quaternion, yielding round-trip accuracy within `|Δtranslation| <= 1e-9` and geodesic rotation error `|1 - |q · q'|| <= 1e-12` on the first `K = ∅` pass and bit-identical thereafter once carrier-backed.

---

## 6. Fixtures and Schema Provenance Strategy

### 6.1 Candidate Public Fixtures & Schemas — Licence Audit

**Hard rule:** Only public files with a **verified permissive licence** (Public Domain, MIT, Apache-2.0, BSD, BSL-1.0, or MESA Permissive Attribution) may be vendored into test fixtures, always paired with a `PINS.json` (SHA-256 + source URL + retrieval date, mirroring `src/bpmn-profile/vendor/omg-bpmn-20/PINS.json`) and verbatim `LICENSE` file. Never bundle third-party fixtures in `package.json#files`.

| Candidate Source | Format(s) | Verified Public Availability | Licence Status | Vendoring Verdict |
|---|---|---|---|---|
| **In-repo synthetic generator** (`tests/manufactured-interop/fixtures/gen-quad08.ts`) | `ap242-xml`, `ap242-p21`, `b2mml`, `qif3`, `plcs-xml` | Authored directly in this repo (zero external IP) | **MIT** (repo licence, `[FACT]` `package.json:249`) | **RECOMMENDED PRIMARY FIXTURE SUITE** (100% deterministic, neutral, zero IP risk) |
| **NIST MBE PMI Validation & Conformance Testing Project** (`nist.gov` / `data.gov` / NIST GitHub: FTC / STC / CTC models) | `ap242-p21` (`.stp`) | Publicly downloadable (`[PUBLIC-VERIFIED]`) | **U.S. Public Domain** (17 U.S.C. § 105, `[PUBLIC-VERIFIED]`); per-file third-party provenance audit still required before vendoring (`source-gap` on specific file headers) | **Eligible for `tests/`** (select 1–2 small audited `.stp` files ≤ 500 KB, pin SHA-256) |
| **MESA International `MESAInternational/B2MML-BatchML`** (V0700 XSDs; exact repo paths/commit SHA: `source-gap`) | `b2mml` XSDs (+ samples if present) | Publicly hosted on GitHub (`[PUBLIC-VERIFIED]`) | **MESA Permissive Attribution Licence** (`[PUBLIC-VERIFIED]`: free use/copy/modify/redistribute with attribution notice). Exact sample XML filenames & per-file headers: `source-gap` | **Eligible for `tests/` & XSD-table derivation** (I8 entry gate; mandatory MESA attribution + `PINS.json`) |
| **DMSC `QualityInformationFramework/qif-community`** (QIF sample files; exact paths: `source-gap`) | `qif3` XML instances | Publicly hosted on GitHub (`[PUBLIC-VERIFIED]`) | **Boost Software License 1.0 (BSL-1.0)** (`[PUBLIC-VERIFIED]`); per-file provenance & third-party binding headers: `source-gap` until I8 audit | **Eligible for `tests/`** (select 2–3 compact audited Plan + Results samples in I8, pin SHA-256 + `LICENSE`) |
| **DMSC `qifstandards.org` QIF 3.0 XSD bundle** (`QIFDocument.xsd` + includes) | `qif3` XSDs | Freely downloadable for implementation (`[PUBLIC-VERIFIED]`) | **`source-gap`** (redistribution right for vendoring verbatim XSDs into a public MIT repo not verified) | **Do NOT vendor** until licence header verified; use clean-room pinned tables or CI-local download outside git |
| **MBx-IF / prostep ivip AP242 XML Schemas** (`ISO/TS 10303-3001`, `-4442`) & **CAx-IF / PDM-IF test models** | `ap242-xml` XSDs & `.stpx` | MBx-IF schema hosting `[PUBLIC-VERIFIED]`; exact CAx-IF/PDM-IF public model archive terms: `source-gap` | **`source-gap` / ISO Copyright** — ISO holds IP on 10303 schemas; CAx-IF/PDM-IF test-suite redistribution into MIT repo unverified | **Do NOT vendor** ISO schemas or CAx-IF models into the repository |
| **NIST `usnistgov/SFA`** repository | `ap242-p21` (other file formats/inventory: `source-gap`) | Publicly hosted on GitHub (`[PUBLIC-VERIFIED]`) | NIST PD software; individual bundled test file formats & provenance headers: **`source-gap`** | Audit individual file headers before any vendoring |
| **OASIS PLCS DEXlib / PLCSlib** | `plcs-xml` | Publicly accessible (`[PUBLIC-VERIFIED]`) | **OASIS IPR Policy** (`[PUBLIC-VERIFIED]`); exact per-archive & ISO-derived XSD redistribution terms inside MIT repo: **`source-gap`** | **Do NOT vendor** ISO-derived schemas; use synthetic fixtures in I9 |

### 6.2 Coherent Multi-Domain Synthetic Fixture Suite (`quad-08`)

Generated deterministically in pure TypeScript inside `tests/manufactured-interop/fixtures/` as the **neutral-label 1:1 business-value equivalent of `stp-mp8`** from `SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §6.5 & §7.5 (zero customer, insurer, or aircraft names). Only item labels/part numbers are neutralized; every quantity, mass, price, duration, requirement bound, and serial `0001` measurement value is pinned verbatim so property **P7** reproduces the companion profile's exact verified arithmetic and traceability chain:

#### Pinned `quad-08` ↔ `stp-mp8` Business-Value Table

| Companion Profile (`stp-mp8`, §6.5/§7.5) | Neutral Interop Alias (`quad-08`) | `itemKind` | `quantity` / `procuredQuantity` | Mass (AP242) | Offer (native `cost` partition) | Domain Origin in P7 |
|---|---|---|---|---|---|---|
| `stp-mp8` | `quad-08` | `assembly` | — | derived **`313.7 g`** | derived **`94.47 USD`** procured (`partial`) / **`90.42 USD`** installed (`90.422` half-up) | AP242 + B2MML + QIF + native `cost` |
| `core-e` (common electronics) | `core-e` | `assembly` | `1` / `1` | `101.5 g` (derived from 9 sub-lines) | `63.73 USD` (`15.89 + 9.99 + 3.00 + 7.95 + 2.41 + 2.50 + 6.50 + 12.99 + 2.50` = `63.73`, re-verified by exact decimal summation in round 3) | AP242 (`design`) + native `cost` |
| `mg90s-180` | `servo-180` | `part` | `8` / `10` (8 `Occurrence` rows) | `13.4 g` each (`107.2 g` total) | `20.24 USD` per pack of `10` (`2.024 USD` unit) | AP242 (`design`) + B2MML (`MaterialLot` `lot-servo-2026a`) + native `cost` |
| extension spring `0.4 mm` | `spring-04` | `part` | `4` / `4` | `1.0 g` each (`4.0 g` total) | `2.50 USD` per lot of `4` (`unverified`) | AP242 (`design`) + native `cost` |
| bearings + fasteners + printed structure | `frame-kit` | `assembly` | `1` / `1` | `101.0 g` | `8.00 USD` (`unverified`) | AP242 (`design`) + native `cost` |

Pinned routing, requirements, and serial `0001` quality values (matching profile §6.5 & §7.5 verbatim):
- **Routing & labour (B2MML + native `CostBasis`):** 3 assembly/inspection `Operation` steps of `40`, `80`, and `30 min` at `1` operator = **`150` person-minutes (`2 h 30`)**; under native `CostBasis` `laborRatePerHour = 30 USD/h`, labour = **`75.00 USD`**, procured total = **`169.47 USD`**.
- **Requirements & serial `0001` results (AP242 + QIF 3.0 + native `cost`):**
  1. Parts cost `<= 100 USD` (`major`, calculation-verified on `Item` `quad-08`, native `cost`): derived `94.47 USD` → margin **`+5.53 USD`** (conforming by design).
  2. Foot-tip play `<= 2.5 mm` (`critical`, on front-left foot `Occurrence`, verified by `inspect` step): synthetic QIF `Measurement` = **`1.8 mm`** (`PASS` / `conforming`, margin **`+0.7 mm`**).
  3. Servo case temp `<= 50 Cel` (`major`, on `servo-180` `BomLine`, verified by `test` step): synthetic QIF `Measurement` = **`54 Cel`** (`FAIL` / `nonconforming`, margin **`-4 Cel`**) → triggers `Nonconformity` (`disposition = "pending"`, `measurementRefs = [m-temp-0001]`); removing the `Nonconformity` triggers `mfg-nonconformity-missing`.
- **Not-covered transparency:** Because AP242 and QIF 3.0 do not model commercial pricing, `Offer` and `CostBasis` stay in the native `cost` partition and are explicitly reported in `report.notCovered` during AP242/QIF exports (Law 2).

#### Synthetic Fixture Files

1. **`quad-08.ap242.xml`** (AP242 Domain Model `4442` XML) & **`quad-08.ap242.stp`** (AP242 Part 21 Ed. 2 + Ed. 3 variant with `ANCHOR` & `SIGNATURE` negative test): `Item` hierarchy (`quad-08`, `core-e`, `servo-180`, `spring-04`, `frame-kit`), `BomLine`s (`1`, `8`, `4`, `1`), 8 rigid `Occurrence` placements, `Feature` datums, declared mass `Characteristic`s (`101.5 g`, `13.4 g`, `1.0 g`, `101.0 g`), PMI `Requirement`s (`<= 2.5 mm`, `<= 50 Cel`), plus **realistic residual CAD geometry** (`ADVANCED_BREP_SHAPE_REPRESENTATION`, `CARTESIAN_POINT`, `STYLED_ITEM`, and XML geometric model subtrees).
2. **`quad-08.b2mml.xml`** (MESA B2MML V0700): `MaterialDefinition`s, `OperationsDefinition` + `OperationsSegment`s (`40` / `80` / `30 min`, `1` operator, `WorkCentre` hierarchy `Site → Area → WorkCenter → WorkCell`), `MaterialLot` (`lot-servo-2026a`), `OperationsPerformance` / `SegmentResponse` (execution on serial `0001`), plus **residual OAGIS `<ApplicationArea>` and `<EquipmentCapability>`**.
3. **`quad-08.qif3.xml`** (ISO 23952 QIF 3.0): `<QIFDocument>` with persistent `QPId` UUIDs linking `Part`/`Feature`/`CharacteristicItem` (foot-tip play `<= 2.5 mm`, servo case temp `<= 50 Cel`) to `MeasurementPlan` actions, `MeasurementResources` (caliper, IR probe), `MeasurementsResults` (`1.8 mm` PASS, `54 Cel` FAIL on serial `0001`), and pending `Nonconformity` disposition metadata, plus **residual `<GeometrySet>`, `<Rules>`, and `<Statistics>`**.
4. **Negative & adversarial fixtures:** malformed XML, `<!DOCTYPE>` XXE, XInclude, UTF-16 XML, Part 21 syntax error, duplicate foreign ID, unmapped unit `furlongs`, decimal overflow (`40` digits), tampered carrier digest, missing/unexpected `recordPin`, mutated signed Part 21 file, residual-orphan deletion.

---

## 7. Implementation Lot Plan (I1..I9)

### 7.1 `package.json` Audit and Zero-New-Runtime-Dependency Policy

- **`[FACT]` `package.json` (`@sentropic/engram` `0.34.0`) dependency audit:**
  - `dependencies`: `@ai-sdk/*`, `@sentropic/graph`, `ai`, `commander`, `csv-parse`, `graphology*`, `mistral-ocr`, `parse5` (HTML5 parser — **not** namespace-aware XML 1.0), `web-tree-sitter`, `yaml`, `zod`.
  - **Result:** `package.json` contains **zero** external XML parser runtime dependencies and **zero** STEP Part 21 dependencies.
  - **Existing in-repo XML & Archive stack (`[FACT]`):** `src/diagram-pivot/xml-read.ts`, `xml-read-core.ts`, `xml-tokens.ts`, `xml-tags.ts`, `xml-namespaces.ts`, `xml-entities.ts`, `xml-encoding.ts`, `xml-limits.ts`, `xml-write.ts`, `xml-advisory.ts`, `bounds.ts`, `bounds-forbidden.ts`, plus `zip-read.ts` / `zip-write.ts` (if `.stpxz` zipped AP242 XML is enabled later), plus `src/bpmn-profile/xsd.ts` (zero-dependency XSD table loader).
- **Decision (`[JUDGMENT]`):** **Zero new runtime npm dependencies** are added across lots I1..I9.
- **Test-only XSD validation (`B-X` check, zero Python):**
  1. In lot I5, pure-TypeScript structural validation runs against clean-room synthetic structural tables (`b2mml-pins.ts`, zero external vendoring dependency).
  2. In lot I8 (after the licence/commit-SHA entry gate clears), a pure-TypeScript structural XSD checker derived from audited vendored MESA V0700 XSDs mirrors `src/bpmn-profile/xsd.ts` (zero external runtime or dev dependencies).
  3. Optional CI-only shell oracle using system `xmllint --noout --schema ...` (C binary from `libxml2-utils`, zero Python) when vendored/cached XSDs are present in CI, skipped cleanly when absent locally.

### 7.2 Coordination with `SPEC_ENGRAM_MANUFACTURED_PROFILE.md` (L1..L10)

- Profile lots **L1..L5** (`engram.manufactured/0.1.0`) are prerequisites for PLM/MES/QA definition mapping (I1–I6).
- Record lots **L9..L10** (`engram.manufactured-record/0.1.0` + binder) are prerequisites for MES execution records (I5), QA measurement results (I6), cross-domain trace round-trip (I7), and PLCS (I9).
- **Relationship to L8 (`step-tree.ts`):** L8 in `SPEC_ENGRAM_MANUFACTURED_PROFILE.md` builds the initial read-only STEP product-structure stub; **lot I2 + I3** generalizes and replaces that stub with a full, bijective, carrier-backed Part 21 + AP242 XML codec pair while keeping L8's tests green.

### 7.3 Lot Table (I1..I9)

**Common rules:** Node/TS only, zero Python, **RED test written first**, **strictly ≤ 150 counted lines per code file** (no waivers — canonicalizers, parsers, and codecs are decomposed per rule/section below so every module fits comfortably within the cap), zero new runtime npm dependencies, synthetic fixtures first (licence-audited public fixtures and vendored XSD cross-checks isolated to I8 behind an explicit entry gate).

| Lot | Goal & Prereqs | Code Files (each ≤ 150 counted lines) | Named RED Tests | Gate |
|---|---|---|---|---|
| **I1** | Interop carrier (`engram.mfg-carrier/0.1.0`), 3-tuple identity helpers, diagnostics, exact decimal parser, UCUM/ISO 4217 tables, $C_{\text{xml}}$ canonicalizer *(prereq: L1, L3)* | `src/manufactured-interop/{codes,decimal,units-map,currency-map,identity,carrier-types,carrier-seal,carrier-verify,xml-canon-io,xml-canon-ns,xml-canon-ws,xml-canon-scalar,xml-canon}.ts` *(13 focused modules: `xml-canon-*` split by CX-1/5, CX-2/3, CX-4/6/9, CX-7/8, plus orchestrator)* | `seals and verifies a manufactured reference carrier with facet digests and mandatory recordPin rules`; `recomputes 3-tuple k1 keys via checkKeyTuples and checkLedger and rejects tampered digest or re-bound retired key`; `allows multi-occurrence ranks via readRankRows(..., true), enforces Occurrence.index = rank, and refuses retired rank reuse`; `canonicalizes XML attribute order, namespace prefixes, numeric decimals, and compact zero-indent container whitespace while keeping text verbatim`; `refuses DOCTYPE, external entities, and unsupported XML encodings with mfg-interop-* codes`; `parses exact decimals without binary float drift and refuses decimal(38,10) overflow`; `maps UCUM units and ISO 4217 codes bidirectionally and refuses unmapped tokens` | `npx vitest run tests/manufactured-interop/core.test.ts && npm run lint` |
| **I2** | Bounded STEP Part 21 Ed. 2 & Ed. 3 lexer, parser, emitter, and $C_{\text{p21}}$ canonicalizer *(prereq: I1)* | `src/manufactured-interop/{p21-types,p21-strings,p21-lex,p21-header,p21-data,p21-ed3,p21-parse,p21-emit,p21-canon}.ts` *(9 focused modules split by AST, string escapes, lexer, HEADER, DATA, Ed. 3 ANCHOR/REFERENCE/SIGNATURE, assembler, emitter, canonicalizer)* | `lexes and parses ISO 10303-21 Ed. 2 and Ed. 3 sections with bounded limits`; `preserves strict distinction between Part 21 integer 1 and real 1.0`; `canonicalizes Part 21 spacing, keyword casing, ascending numeric entity id order independent of ledger code-point order, and external complex entity order`; `round-trips STEP \X2\ and \X4\ string escapes and UTF-8 Ed. 3 strings losslessly`; `detects Ed. 3 SIGNATURE section and refuses mutated re-export unless dropSignature is set` | `npx vitest run tests/manufactured-interop/p21.test.ts && npm run lint` |
| **I3** | PLM **AP242 Part 21** (`ap242-p21`) bijective codec — upgrades L8 *(prereq: L1–L3, I1, I2)* | `src/manufactured-interop/{ap242-p21-structure,ap242-p21-placement,ap242-p21-pmi,ap242-p21-residual,ap242-p21-import,ap242-p21-export}.ts` *(6 focused modules)* | `imports AP242 Part 21 products, revisions, assembly usages, placements, properties, and PMI requirements`; `preserves unmodelled BREP geometry entities verbatim in residual carrier`; `reproduces C_p21 byte-identically on import then export`; `round-trips covered engram graph identically on carrier-backed export (Law 2a) and via 1:1 idMap on carrier-less export (Law 2b)`; `preserves exact AXIS2_PLACEMENT_3D coordinates when placement is untouched`; `refuses deleting an Item anchored by residual BREP entities` | `npx vitest run tests/manufactured-interop/ap242-p21.test.ts && npm run lint` |
| **I4** | PLM **AP242 XML** (`ap242-xml`, `3001` BO Model & `4442` Domain Model) bijective codec *(prereq: L1–L3, I1; **entry gate:** verify character-exact `-3001`/`-4442` `targetNamespace` URIs directly from MBx-IF `.xsd` headers per §2.2.3)* | `src/manufactured-interop/{ap242-xml-pins,ap242-xml-structure,ap242-xml-pmi,ap242-xml-residual,ap242-xml-import,ap242-xml-export}.ts` *(6 focused modules)* | `imports AP242 Domain Model 4442 and BO Model 3001 XML assembly structures and PMI tolerances`; `preserves unmodelled geometric models and ECO elements in anchored residual slots`; `reproduces C_xml byte-identically on import then export`; `round-trips covered engram graph on carrier-backed (Law 2a) and carrier-less idMap (Law 2b) paths`; `refuses unknown AP242 targetNamespace URI with mfg-interop-unsupported-format` | `npx vitest run tests/manufactured-interop/ap242-xml.test.ts && npm run lint` |
| **I5** | MES **B2MML V0700** (`b2mml`) bijective codec *(prereq: L1–L4, L9–L10, I1; clean-room synthetic structural tables — zero external vendoring dependency)* | `src/manufactured-interop/{b2mml-pins,b2mml-material,b2mml-plan,b2mml-perf,b2mml-import,b2mml-export}.ts` *(6 focused modules)* | `imports B2MML MaterialDefinition, Equipment hierarchy, OperationsDefinition, and ProcessSegments into design and plan partitions`; `imports B2MML MaterialLot and OperationsPerformance into manufactured-record with split-lot genealogy and mandatory recordPin`; `preserves OAGIS ApplicationArea and vendor extensions in residual carrier`; `never copies personal operator IDs into engram OperationRecord`; `reproduces C_xml byte-identically on B2MML import then export`; `validates exported B2MML XML against clean-room synthetic V0700 structural tables in b2mml-pins` | `npx vitest run tests/manufactured-interop/b2mml.test.ts && npm run lint` |
| **I6** | QA **QIF 3.0** (`qif3`) bijective codec *(prereq: L1–L4, L9–L10, I1)* | `src/manufactured-interop/{qif3-pins,qif3-product,qif3-plan,qif3-results,qif3-import,qif3-export}.ts` *(6 focused modules)* | `imports QIF 3.0 Product, Features, Characteristics, and Plans preserving persistent QPId anchors`; `imports QIF 3.0 MeasurementsResults into manufactured-record with mandatory recordPin and recomputes verdict`; `warns mfg-verdict-divergence when QIF Status contradicts requirement limits`; `preserves QIF GeometrySet, MeasurementResources, Rules, and Statistics verbatim in residual`; `reproduces C_xml byte-identically on QIF 3.0 import then export`; `round-trips covered QA definition and record graph on Law 2a and Law 2b paths` | `npx vitest run tests/manufactured-interop/qif3.test.ts && npm run lint` |
| **I7** | Unified interop facade, cross-domain correlation manifest, and full **Property Test Suite P1–P7** *(prereq: I3–I6)* | `src/manufactured-interop/{registry,correlate,self-check,index}.ts`, `tests/manufactured-interop/{gen-seed,gen-quad08,properties.test}.ts` | `satisfies Law 1 foreign round-trip across 50 seeded trees per format (P1)`; `satisfies Law 2a carrier-backed exact identity round-trip (P2a) and Law 2b carrier-less idMap isomorphism round-trip (P2b) per format`; `is byte-idempotent across two full round-trip cycles (P3)`; `preserves injected residual subtrees under modelled edits (P4)`; `refuses every tamper, orphan, overflow, missing recordPin, and forbidden construct with exact mfg-interop-* code (P5)`; `proves C_xml and C_p21 equivalence and non-equivalence boundaries (P6)`; `round-trips correlated PLM AP242 + MES B2MML + QA QIF 3.0 quad-08 chain reproducing stp-mp8 rollups, verdicts, and T1-T9 (P7)` | `npx vitest run tests/manufactured-interop/properties.test.ts && npm run lint` |
| **I8** | Audited public-fixture & vendored-XSD verification pack *(prereq: I7; **entry gate before RED tests:** audit and record commit SHA, SHA-256 digests, and per-file licence headers for NIST PD AP242 `.stp`, `MESAInternational/B2MML-BatchML` V0700 XSDs, and BSL-1.0 `qif-community` samples)* | `tests/manufactured-interop/vendor/{PINS.json,LICENSE*}`, `tests/manufactured-interop/{b2mml-xsd-check,public-fixtures.test}.ts` | `verifies SHA-256 pins and licence manifests of every vendored public fixture`; `round-trips audited NIST public-domain AP242 Part 21 sample under C_p21`; `round-trips audited BSL-1.0 qif-community QIF 3.0 Plan and Results samples under C_xml`; `validates exported B2MML fixtures against vendored MESA V0700 XSD structural tables (and optional CI xmllint oracle)` | `npx vitest run tests/manufactured-interop/public-fixtures.test.ts && npm run lint` |
| **I9** *(Phase 2 / deferrable)* | **PLCS (ISO 10303-239)** (`plcs-xml`) bijective codec for MRO & serialized lifecycle baselines *(prereq: I7)* | `src/manufactured-interop/{plcs-pins,plcs-design,plcs-record,plcs-import,plcs-export}.ts` *(5 focused modules)* | `imports PLCS Part_version, Task_method, Product_as_realized, and Nonconformance with mandatory recordPin`; `preserves unmodelled PLCS RDL and supportability templates in residual`; `reproduces C_xml byte-identically on PLCS import then export` | `npx vitest run tests/manufactured-interop/plcs.test.ts && npm run lint` |

---

## 8. Acceptance Criteria, Risks, and Open Questions

### 8.1 Acceptance Criteria Tied to the Owner's Words

| Owner Phrase (19/12/2026, verbatim) | Verifiable Engineering Criterion | Verified In |
|---|---|---|
| « nomenclatures de référence normalisées » | Clean, pinned bidirectional codecs cover standardized industrial exchange formats — **ISO 10303-242** (AP242 XML & Part 21), **IEC 62264 / ISA-95** (MESA B2MML V0700), and **ISO 23952** (QIF 3.0), plus Phase-2 **ISO 10303-239** (PLCS) — with explicit schema pins, UCUM / ISO 4217 mappings, and zero copied proprietary standard text. | I3, I4, I5, I6, I8, I9 |
| « pour les 3 domaines » | All three domains (**PLM / design**, **MES / manufacturing**, **QA / quality**) import into and export from the hybrid profiles (`engram.manufactured/0.1.0` + `engram.manufactured-record/0.1.0`) and join end-to-end across a single synthetic product (`quad-08`) passing binder traceability rules T1–T9 (property **P7**). | I3–I7 |
| « garantir la bijectivité import/export » | Every P0 format proves all four laws via deterministic property tests (**P1, P2a, P2b, P3–P6**) and mandatory export self-check: Class (A) modelled facts and residual constructs reproduce byte-identically under $C_F$ (`C_F(export_F(import_F(X))) === C_F(X)`) with Class (B) syntactic trivia explicitly declared canonical-equivalent; carrier-backed export preserves exact RFC 8785 identity (Law 2a) and carrier-less export preserves exact graph isomorphism via a returned 1:1 `idMap` bijection (Law 2b); untouched residuals survive modelled edits byte-identically; and every violation/tamper/drop refuses with a closed `mfg-interop-*` diagnostic. | I1–I8 |

### 8.2 Key Technical & Legal Risks

| Risk | Severity | Mitigation |
|---|---|---|
| **ISO XSD/EXPRESS copyright prevents vendoring AP242 / PLCS schemas into an MIT repo** | High | Never commit ISO-copyrighted XSDs or CAx-IF models; build clean-room TS mapping tables pinned by namespace URI; use MIT synthetic fixtures + audited PD (NIST) / BSL-1.0 (DMSC) / MESA-attributed artifacts in `tests/` only. |
| **AP242 XML Ed. 1 (`3001` BO Model) vs Ed. 2/3/4 (`4442` Domain Model) divergence** | Medium | Explicit version-dispatched `ap242-xml-pins.ts` mapping each target namespace URI to its own clean mapping table; refuse unrecognized editions cleanly (`mfg-interop-unsupported-format`). |
| **Float drift in CAD rigid transforms (`AXIS2_PLACEMENT_3D` ↔ quaternion)** | High | Preserve original exact matrix/axis lexical values in `K.lexicalHints` alongside the computed quaternion; re-emit verbatim when `Occurrence.placement` is unedited (§5.4). |
| **Part 21 `INTEGER` vs `REAL` lexical collapse or Ed. 3 `SIGNATURE` invalidation** | High | Strict distinct tokens in `p21-lex.ts` (`1` vs `1.0`); refuse mutated export when `hasSignature === true` unless explicit `dropSignature: true` (§4.2). |
| **`src/diagram-pivot/xml-encoding.ts` supports only UTF-8 and Windows-1252 (`[FACT]`)** | Medium | Explicitly refuse UTF-16/ISO-8859-1 with `mfg-interop-encoding-unsupported` in I1; optionally add a bounded UTF-16 BOM decoder in `xml-canon-io.ts` if real industrial QIF/B2MML exports arrive in UTF-16 (Windows metrology tools frequently write UTF-16!). |
| **Personal names inside B2MML `PersonnelActual` or QIF `Inspector` colliding with record privacy rule** | Medium | Never copy personal names into `engram.manufactured-record/0.1.0`; enforce configurable privacy policy (`block` vs `residual-only` vs `redact-drop-bijectivity`) — surfaced to owner below. |
| **Industrial STEP / QIF file sizes exceeding `READ_BOUNDS`** (`128 MiB` / `1M` XML elements / `8M` tokens) | Medium | Keep `READ_BOUNDS` fail-closed by default (security invariant); for huge BREP files, rely on AP242 XML lightweight product-structure `.stpx` (referencing external geometry files) rather than embedding gigabyte monolithic BREP meshes. |
| **Multi-file assemblies (AP242 external geometry refs, QIF `ExternalQIFReferences`, split B2MML BODs)** | Medium | Scope I1–I7 to single-document codecs plus explicit correlation manifest (`engram.mfg-correlation/0.1.0`); external references are preserved verbatim in residual / `Representation.sourceRef` without network/filesystem resolution. |

### 8.3 Open Questions for the Owner

1. **Primary PLM priority (`ap242-xml` vs `ap242-p21`):** Should both AP242 Part 21 (`.stp`, universal CAD export) and AP242 XML (`.stpx`, lightweight PDM BOM exchange) ship together in the first milestone (lots I2–I4), or ship Part 21 first and follow with AP242 XML (`4442` Domain Model)?
2. **AP242 XML edition scope:** Target **AP242 Domain Model (`ISO/TS 10303-4442`, Ed. 2/3/4)** first and add legacy Ed. 1 BO Model (`ISO/TS 10303-3001`) only on demand, or require both from I4?
3. **Personal identifiers in MES/QA residuals (`PersonnelActual` / QIF `Inspector`):** `engram.manufactured-record/0.1.0` forbids storing personal names. If an imported B2MML or QIF file contains an operator/inspector name, should the carrier **(a)** block import under strict privacy (`mfg-interop-privacy-blocked`), **(b)** preserve it exclusively inside an encrypted/access-controlled residual carrier to maintain exact Law 1 round-trip, or **(c)** allow explicit opt-in redaction (relaxing Law 1 on redacted PII fields)?
4. **XML UTF-16 support:** Windows metrology and MES exporters occasionally emit UTF-16 XML, whereas `src/diagram-pivot/xml-encoding.ts` currently admits UTF-8 and Windows-1252 only. Should I1 add a bounded UTF-16→UTF-8 transcoding pre-pass (normalizing to UTF-8 under $C_{\text{xml}}$), or keep UTF-8/Windows-1252 strict?
5. **Zipped AP242 XML (`.stpxz`):** `src/diagram-pivot/zip-{read,write}.ts` already exists in the repository (`[FACT]`). Should `.stpxz` archive unwrapping be included in I4 or deferred until a real `.stpxz` exchange is needed?
6. **Public fixture vendoring:** Confirm whether the repository should stay **100% synthetic MIT fixtures only** (simplest licence posture) or include the small audited public verification pack in lot I8 (NIST Public Domain `.stp`, MESA-attributed B2MML V0700 XSDs, BSL-1.0 `qif-community` XML samples under `tests/` only).

---

## 9. Revision log (round 2)

Addressed every finding from the independent round-1 review (`.tmp/REVIEW-mfg-interop.md`, Mistral 5 Flash, verdict `CHANGES REQUIRED`) after verifying each claim directly against repository source files (`src/diagram-pivot/{keys,keys-base32,ledger,ranks,carrier-verify,codes,xml-write,xml-read-core,xml-tokens,xml-encoding,xml-entities}.ts`), the companion profile (`spec/SPEC_ENGRAM_MANUFACTURED_PROFILE.md`), and public standards references.

| Finding ID | Disposition | Verification & Changes Applied |
|---|---|---|
| **BLOCKING-1** | **Accepted & Fixed** | Verified against `src/diagram-pivot/keys.ts:72-127`, `keys-base32.ts:51-53`, `ledger.ts:13-138`, and `ranks.ts:36-105`: `checkKeyTuples(..., true)` (`keys.ts:102`) and `checkLedger(..., "ledger", true)` (`ledger.ts:132`) recompute the 3-element preimage `deriveKey("k1", [viewId, recordRef, n])` (prefix `"k1"` only) and the duplicate-`foreignId` check in `pairingDiagnostics` (`ledger.ts:111-127`, `:116`) enforces global uniqueness of `entry.foreignId`. Restated §3.1, §3.3, and §5.1 on that single 3-tuple formula: `viewId = format`, `recordRef = canonicalBytes([scope, nativeId])`, `n = rank` (`>= 0`), `key = deriveOccurrenceKey(viewId, recordRef, n)`, and `ledger[i].foreignId = canonicalBytes([scope, nativeId, n])` (unique across scopes and multi-rank expansions). Also noted `[FACT]` that `ranks.ts:99-105` `rankTable` hardcodes `allowRanks = false` and `highWater === 0`, so `carrier-verify.ts` calls `readRankRows(carrier.ranks, true)` directly (respecting `ranks.ts:69-71`'s default-entry omission) and computes multi-rank retired sets `{ r in 0..highWater | r not in live }`. |
| **BLOCKING-2** | **Accepted & Fixed** | Verified against `SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §3.5 (opaque author-chosen `id`s) and §5.1/CP-3: carrier-less export cannot round-trip arbitrary opaque `id`s without injecting non-standard vendor attributes, and CP-3's `#1, #2, ...` renumbering changes derived `k1` keys. Split §3.2 Law 2 into **Law 2a** (carrier-backed `K != ∅`: exact RFC 8785 byte equality including all `id`s and bit-identical `placement`) and **Law 2b** (carrier-less `K = ∅`: `exportRef` returns an explicit 1:1 bijection `idMap: OldId -> NewK1Key` and fresh `carrier` such that remapping IDs/FKs in $\pi^{\text{exact}}_{\Sigma_F}(G)$ via `idMap` matches re-import RFC 8785 byte-identically, with `Occurrence.placement` compared within `|Δt| <= 1e-9` and `|1 - |q·q'|| <= 1e-12` after hemisphere normalization per §5.4, and exact on subsequent carrier-backed cycles). Reconciled CP-3 (§4.2), split P2 into **P2a** and **P2b** (§4.3), and updated §7.3/§8.1. |
| **MAJOR-1** | **Accepted & Fixed** | Verified `src/diagram-pivot/xml-write.ts:90-118` emits zero added indentation. Removed the undecided `(pick one ...)` parenthetical in §4.1 CX-4 and committed `c-xml/0.1.0` unconditionally to **compact zero-indent** for element-only containers, with explicit rationale (verbatim `writeXml` reuse, smaller canonical hash input, zero indentation-width drift). |
| **MAJOR-2** | **Accepted & Fixed** | Per conductor ruling, kept the **strict ≤150 counted lines per code file** cap with zero waivers. Decomposed lot I1's $C_{\text{xml}}$ into 5 per-rule modules (`xml-canon-{io,ns,ws,scalar}.ts` + `xml-canon.ts`) plus `identity.ts` (13 total focused modules), decomposed lot I2's STEP Part 21 Ed. 2/3 stack into 9 focused modules (`p21-{types,strings,lex,header,data,ed3,parse,emit,canon}.ts`), and refined I3–I6 and I9 into 5–6 focused modules each (§4.2, §7.3, §8.2). |
| **MAJOR-3** | **Accepted & Fixed** | Verified against `src/diagram-pivot/xml-tokens.ts:52-56` and the reader's token switch at `xml-read-core.ts:80-93` (comment tokens carry no payload and have no case in the switch, so they are discarded; `instruction` tokens at `:90-92` yield advisories only). Rewrote §3.2 Law 1 (and aligned §1.1, §1.3, §3.2 Law 4, §4.1 CX-6, §4.2 CP-1, §8.1) to define explicitly **Class (A) Preserved constructs** (modelled facts + `K.residual` constructs, re-emitted byte-identically under $C_F$ and raw-byte identical from the first canonical export onward per P3) versus **Class (B) Canonical-equivalent syntactic trivia** (XML comments/PIs, Part 21 block comments, BOM/CRLF, element-only indentation, attribute order/quotes, CDATA/empty tags, equivalent scalar spellings — explicitly declared lossy on raw bytes, surviving only as $C_F$-equivalence). |
| **MAJOR-4** | **Accepted & Fixed** | Re-checked AP242 XML namespaces against public secondary references: `ISO/TS 10303-3001` references show `/-ed-1/` (`http://`), while `ISO/TS 10303-4442` references show `/ed-*/` with **no** leading hyphen and both `http://` and `https://` variants. Corrected the illustrative `-4442` pattern in §2.2.3, downgraded character-exact `targetNamespace` URIs for both `-3001` and `-4442` to **`source-gap`** (never `[PUBLIC-VERIFIED]`) with a mandatory MBx-IF `.xsd` header inspection entry gate before lot I4. Audited all remaining `[PUBLIC-VERIFIED]` tags across §2.3.3, §2.4.1, §2.5.3, §5.2, and §6.1, downgrading every uninspected archive clause, filename, or file inventory to `source-gap`. |
| **MAJOR-5** | **Accepted & Fixed** | Verified against `SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §3.3 (`Occurrence` `key: [id]`, `unique: [[bomLineId, index]]`, `index >= 1`, `mfg-occurrence-overflow`). Added explicit normative rules in §5.1: (1) `Occurrence.id` equals the recomputed `k1` key (no secondary identity registry); (2) Case A (quantified foreign usage): `rank = 0` reserved for `BomLine`, `rank >= 1` for `Occurrence` with exact bijection `Occurrence.index = rank`, retired ranks never reused preserving `(bomLineId, index)` uniqueness, and `|live ∩ {n >= 1}| <= BomLine.quantity` preserving `mfg-occurrence-overflow` via `mfg-interop-rank-conflict`; (3) Case B (distinct per-instance foreign usages): per-instance `recordRef` at `rank = 0` with deterministic 1-based `index = 1..k`; (4) documented `ranks.ts:69-71` default-entry omission. |
| **MINOR-1** | **Accepted & Fixed** | Verified `src/diagram-pivot/ledger.ts:98` enforces Unicode `compareCodePoints` over `entry.foreignId` (`"#10"` before `"#9"`). Stated explicitly in §3.3 and §4.2 CP-3 that `K.ledger` code-point order and Part 21 `DATA`-section ascending numeric order (`#9` before `#10`) are two independent normative orderings and must never be conflated. |
| **MINOR-2** | **Accepted & Fixed** | Verified `codec-read-forbidden` belongs to `src/diagram-pivot/codes.ts:70`. Replaced `codec-read-forbidden` in §4.1 CX-1 with `mfg-interop-read-forbidden` and added an explicit namespace-isolation rule in §3.3/§3.4 translating all underlying `src/diagram-pivot/` `codec-*` diagnostics to closed `mfg-interop-*` codes at the module boundary. |
| **MINOR-3** | **Accepted & Fixed** | Verified exact figures against `SPEC_ENGRAM_MANUFACTURED_PROFILE.md` §6.5 & §7.5. Added a pinned `quad-08` ↔ `stp-mp8` business-value table in §6.2 (neutral labels only; identical quantities `1/8/4/1`, masses `101.5 g`, `13.4 g × 8`, `4.0 g`, `101.0 g` → `313.7 g`, native `cost` offers → `94.47 USD` procured / `90.42 USD` installed / `169.47 USD` with `150 min` at `30 USD/h`, requirements `<= 100 USD`, `<= 2.5 mm`, `<= 50 Cel`, and serial `0001` measurements `1.8 mm` PASS, `54 Cel` FAIL + pending `Nonconformity`) and updated §4.3 P7 to assert every value and `notCovered` reporting explicitly. |
| **MINOR-4** | **Accepted & Fixed** | Defined normative `recordPin` rules in §3.3: mandatory for record-capable formats (`b2mml`, `qif3`, `plcs-xml`) and omitted for definition-only formats (`ap242-xml`, `ap242-p21`); `verifyMfgCarrier` returns `unverified` (`mfg-interop-carrier-mismatch`) if `recordPin` is missing on a record-capable format / when record data is present or unexpectedly present on a definition-only format, and `refused` (`mfg-interop-schema-pin-mismatch`) when present with a mismatched `id`/`version`/`contentDigest`. |
| **MINOR-5** | **Accepted & Fixed** | Decoupled lot I5 from external XSD vendoring clearance in §2.4.3, §7.1, and §7.3: I5 validates exported B2MML XML against clean-room synthetic structural tables (`b2mml-pins.ts`), while MESA V0700 XSD vendoring and commit-SHA / per-file licence clearance become an explicit **entry gate before RED tests in lot I8**. |
| *(Self-check alignment)* | **Fixed** | While verifying `src/diagram-pivot/xml-write.ts:14, 22-29, 97-100, 88-132` for CX-4/CX-5, noted that `writeXml` escapes `&`, `<`, `>`, `"`, `\t`, `\n`, `\r`, and `\u007F-\u009F` uniformly in both attributes and text and omits the XML declaration; aligned CX-1 and CX-5 verbatim with `xml-write.ts` so $C_{\text{xml}}$ reuses `writeXml` directly. |

## Round 3 minors (conductor-ruled)

Addresses the "New defects introduced by the revision" findings in `.tmp/REVIEW2-mfg-interop.md` (verdict: `APPROVE WITH MINORS`). Every finding was re-verified first-hand against `src/diagram-pivot/`, `src/ontology-guardian/canonical.ts`, and the companion profile before editing; one finding was overturned by recomputation (see MINOR-1 below).

- **MINOR-1 (arithmetic, `core-e` offer sum) → no change to any figure; re-verification recorded.** The reviewer reported the nine addends `15.89 + 9.99 + 3.00 + 7.95 + 2.41 + 2.50 + 6.50 + 12.99 + 2.50` as summing to 65.73 against the pinned 63.73. Recomputed exactly in Node: the sum is **63.73** (the reviewer's arithmetic was in error). All downstream tables already close: procured `63.73 + 20.24 + 2.50 + 8.00 = 94.47 USD`; installed `63.73 + 8 × 2.024 + 2.50 + 8.00 = 90.422 → 90.42 USD` half-up; mass `101.5 + 8 × 13.4 + 4.0 + 101.0 = 313.7 g`; labour `150 person-min × 30 USD/h = 75.00 USD` → `169.47 USD` total; margin `100 − 94.47 = +5.53 USD`. **94.47 USD and 313.7 g are kept** — the line items prove them correct. The §6.2 `core-e` row now states the sum explicitly (`= 63.73`, re-verified by exact decimal summation in round 3) so the table is self-closing on its face.
- **MINOR-2 (`recordRef`/`foreignId` string-vs-bytes) → fixed.** §5.1 items 2 and 5 now state normatively that `recordRef` and `foreignId` are the RFC 8785 canonical JSON *text* (a `string`, per `canonicalBytes` at `src/ontology-guardian/canonical.ts:12` re-exported from `canonical-core.ts`, and per the `string` types in `keys.ts`/`ledger.ts`) — never the packed array and never raw bytes. Added a normative type-rule paragraph and a worked example: `viewId = "ap242-p21"`, scope `"usage"`, `nativeId = "#42"`, `n = 0` → `recordRef` = the string `["usage","#42"]`, `foreignId` = `["usage","#42",0]`, preimage `["ap242-p21","[\"usage\",\"#42\"]",0]`, key `k1mt5gucxabmilrsnh73jjdhkw4i`. The key value was computed with the repo's exact algorithm (RFC 8785 canonicalization + SHA-256 + unpadded lowercase RFC 4648 base32, first 26 chars) and validated by reproducing all four `k1` vectors in `tests/diagram-pivot/pptx-packed-mixed.ts` byte-for-byte. Also re-pinned `checkKeyTuples` to `keys.ts:102-127` and `checkLedger` to `ledger.ts:132-138` in the §5.1 preamble.
- **MINOR-3 (stale `[FACT]` line citations) → fixed.** Re-pinned against current source: `compareCodePoints` ordering `ledger.ts:92` → `:98`; global `foreignId` uniqueness `ledger.ts:110` → `pairingDiagnostics` at `:111-127` (duplicate check `:116`); `readRankRows` `ranks.ts:35, 76` → `:80` (`readFacts` at `:36`); `rankTable` `ranks.ts:97-105` → `:99-105`; `checkKeyTuples` `keys.ts:56, 73, 98` → `:102` (`rankOf` `:58`, `occurrenceKey` `:76`); comment-discard mechanism `xml-read-core.ts:86-88` → the token switch at `:80-93` (no `comment` case; `instruction` at `:90-92`) with `xml-tokens.ts:51-57` → `:52-56`; DOCTYPE refusal `xml-tokens.ts:66` → `:67`; `verifyCarrier` `carrier-verify.ts:36-105` → `:99-105`; XML-declaration omission `xml-write.ts:124-131` → `:88-132` (`writeXml` at `:130`); `canonical.ts:13-22` → `:10-22` (`canonicalBytes` re-export at `:12`); `codec-read-forbidden` `codes.ts:68` → `:70`. Applied in §3.1, §3.3, §4.1 (CX-1, CX-6), §4.2 (CP-3), §5.1, and the round-2 log rows that restate those citations.
