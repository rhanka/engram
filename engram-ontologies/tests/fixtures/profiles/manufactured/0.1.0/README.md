# Engram manufactured profile 0.1.0

`engram.manufactured/0.1.0` (`engram:manufactured@0.1.0`) is a **draft**
definition profile for manufactured objects expressed in
`engram.data-model/0.1.0`. It organizes 16 node types and 47 single-endpoint
relations across four partitions declared in [semantics.json](semantics.json):

| Partition | Node types |
|---|---|
| `design` | `Item`, `BomLine`, `Occurrence`, `Feature`, `Configuration`, `Interface`, `CharacteristicDef`, `Requirement` |
| `plan` | `AssemblyPlan`, `Operation`, `WorkCentre`, `Annotation` |
| `cost` | `Characteristic`, `Offer`, `CostBasis` |
| `representation` | `Representation` |

## Boundaries and identity

- Structural `design` types (`Item`, `BomLine`, `Occurrence`, `Feature`,
  `Configuration`, `Interface`, `CharacteristicDef`) hold zero references to
  `plan` types.
- `Requirement` and `Characteristic` each expose six mutually exclusive subject
  foreign keys (`about*` and `requirementAbout*`). `operationId` is reserved
  exclusively for process-scoped rows whose other five subject keys are null.
- `Item` uniqueness across revisions is declared as `(partNumber, revision)`.
- Exact decimal attributes use `decimal(38,10)` for quantities/values and
  `decimal(18,4)` for prices/durations.
- `Representation` stores metadata and SHA-256 digests only; geometry bytes
  never enter the ontology.

## Release contract

The native ID is `manufactured`, the schema profile is `manufactured/0.1.0`,
and the registry coordinate is `engram:manufactured@0.1.0`. Loaders verify the
manifest digest, each member's raw SHA-256 hash, the rebuilt
`engram.profile-bundle/0.1.0` digest, the native pin, and the release bundle
digest. The pack omits `bundle.json` and ships with `lifecycle: "draft"` and
zero admission receipts.

See [SPEC_ENGRAM_MANUFACTURED_PROFILE.md](../../../spec/SPEC_ENGRAM_MANUFACTURED_PROFILE.md)
for full specification details and later lot plans.
