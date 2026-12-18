> **Status: SIGNED OFF** by DS Diagram and Engram on 17 December 2026 (contract §7 step 1). DS evidence: DS `scratchpad/rev/studio-contract-v1-review.md`, section "v2 check". Owner validation of the migration plan and its five rules: 17 December 2026.

# Studio and Diagram Editor · bridge and guard contract v2

17 December 2026 · Final design for DS Diagram, DS Studio and Engram · Owner rule 4

## Change log from v1

The twelve entries below resolve DS `scratchpad/rev/studio-contract-v1-review.md` §5.

| Review item | Decision and location |
|---|---|
| B1 · Trusted direct edits | §§4–5, §7. A matching host gesture saves once without Accept. Agent drafts always require preview and a user decision. |
| B2 · DS PR #478 | §§1, 7. Map E1 types, hold both exports and move the planner, heads, journal and receipts to Core in D2. |
| B3 · Scene and ontology | §§2–4, §7. Resolve a project-only `SceneHead`, lower domain fields before profile validation and isolate coordinates. |
| B4 · Schema ownership | §§6–7. Elements ships both Studio schemas and their fixtures, keeping extension changes out of the Core release chain. |
| N1 · `reviewedBase` | §§3, 5. Only the digest carries this name. `Review` previews and `Proposal` carry `base: Base`. |
| N2 · `proposalId` | §§1, 5. The host allocates an opaque, project-unique ID independently of `opId`. |
| N3 · Digest bytes | §§1–2, 5, 7. `canonicalBytes` is the sole canonicaliser for new digests. Cross-check #478 with shared vectors. |
| N4 · Editor §6 | §3. Add optional `extensions` to the exact envelope and its strict decoders. |
| N5 · Elements layering | §§1, 6. `studio-intents` takes ref types through Canvas only. |
| N6 · Vue peer | §7. DS aligns the exact optional Elements peer and blocks mismatched installs. |
| N7 · Release permission | §7. Only the archive upload job gets `contents: write`. Test the workflow boundary. |
| N8 · Canvas minor | §7. Reserve the next free Canvas minor after #477 and #478. |

**One contract before D2.** DS Diagram and Engram record agreement on this version and its witnesses before coding the shared path. D1, the citation-svelte transplant, proceeds independently. DS owns reusable editing. Engram owns the ontology declaration, validation and source policy. Both Studio hosts run the same pinned implementation.

The contract adopts DS `scratchpad/lanes/cond/diagram-editor-design.md` §§2–6 and 8, the §9 release test and §10 option A, with the §6 amendment below. Wire versions stay at `ds:diagram-edit/1` and `engram.ontology-authoring@1`. The implementation baseline is Engram `faea9376c` and DS `9ec87c31a` plus PR #478. The APIs below specify the implementation target for D and E. The file map distinguishes existing code from planned changes.

## 1. Ownership and file map

Paths beginning with `packages/` or `apps/` belong to DS. Package names below use the `@sentropic/` scope. Entries under `src/studio-…` and `studio/src/host/` belong to Engram.

| Home | Existing types and functions to reuse |
|---|---|
| `diagram-core` in `packages/diagram-core/src/` | `refs.ts` defines `DocumentRef, ViewRef, EntityRef, RelationRef, PortRef, OccurrenceRef`, constructors and `parseRef`. `document.ts` defines `SemanticDocument, Entity, Relation, RelationEndpoint`. `state.ts` defines `DiagramState {document, views}`. `view.ts` defines `ViewDocument` and the occurrence types. |
| Same Core | `profile.ts` defines `ProfileId, ProfileRegistry`. `bindings.ts` defines `ExecutorProfileBindings`. Pass `allProfilesRegistry` and `shippedExecutorBindings` from `profiles/index.ts` explicitly. `commands.ts` defines `Command, Transaction, TransactionOutcome, Inverse, applyTransaction`. Use `validateState` from `validate.ts` and `Diagnostic` from `diagnostics.ts`. |
| Same Core | `diagram-placement.ts` owns `DiagramPlacement` and its lock helpers. `project-view-manifest.ts` owns `BootstrapIdentity, ProjectViewHead, advanceViewHead`. `sha256.ts` supplies `canonicalBytes` and `sha256Hex`. `canonical.ts` supplies `serialiseContent` for comparisons ignoring revisions. |
| `diagram-canvas` in `packages/diagram-canvas/src/` | `scene.ts` defines `SceneFrame, buildScene`. `presentation/diagramSceneModel.ts` defines `SceneLayoutInput, layoutScene, resolveScene`. `presentation/ontologyTypes.ts` defines single-entity `Selection`. `explorer-bridge.ts` demonstrates a narrow adapter. |
| `graph` in `packages/graph/src/` | `types.ts` defines `RenderGraphBuffers, GraphRenderer, CameraState`. `layout-client.ts` defines `LayoutClientRequest, createLayoutClient`. Keep `presentation.ts` and `shape-geometry.ts` as the existing presentation and shape sources. |
| Engram | `src/studio-scene.ts` defines `StudioScene, StudioSceneNode, StudioSceneEdge`. `src/ontology-reconciliation.ts` defines `OntologyReconciliationCandidatesResponse`. `src/ontology-studio.ts` exposes `StudioStore` for aggregate and window reads. `src/ontology-patch.ts` validates and applies one patch. None is a project writer. |

**Shared implementation** · DS adds `@sentropic/diagram-core/edit` at `packages/diagram-core/src/edit/index.ts` with its own export. The module is pure, DOM-free and dependency-free. Hosts perform all I/O.

| File under `packages/diagram-core/src/edit/` | Authority |
|---|---|
| `batch.ts`, `ops.ts` | `Base, Batch, Acceptance, CoreOp, EditOp` including the typed extension slot. Closed runtime decoding matches the schemas. |
| `capabilities.ts`, `extensions.ts` | `FamilyCapabilities, Capability, EditExtension, registerExtension`. Explicit per-host bindings, no global mutable registry. |
| `plan.ts`, `validate.ts`, `diagnostics.ts` | `planEdit, Validator, EditDiagnostic`. Derive dependencies, lower commands, stage private candidates and check all effects. |
| `heads.ts`, `constraints.ts` | Versioned `ProjectManifest, SceneHead, RetainedHead, ConstraintCompanion`. Keep historical manifests readable. |
| `port.ts`, `review.ts` | `DiagramPort, Scope, Snapshot, Review, Proposal, Conflict`. Public requests and results plus the private proposal record. |
| `journal.ts`, `store.ts`, `receipt.ts`, `history.ts`, `outbox.ts` | `ProjectStore, ProjectSnapshot, ValidatedCommit, RequestKey, Receipt, AuditEvent, EventPage, OutboxItem, Delivery` and proposal lifecycle types. Core defines journal transitions and replay. Hosts implement storage. |

- `@sentropic/diagram-canvas/edit-bridge` at `packages/diagram-canvas/src/edit-bridge.ts` adapts selection, occurrences, input and preview geometry to a host port. Expose typed intent builders, selected port data types and `DocumentRef, ViewRef, EntityRef, RelationRef, OccurrenceRef` for UI consumers. No second planner, registry, storage implementation or wholesale Core export.
- `@sentropic/graph/scene` at `packages/graph/src/scene/{types,incremental,digest,index}.ts` supplies the pure scene projector injected by each host. Core consumes a projection callback. No Core ↔ graph runtime import.
- `@sentropic/design-system-svelte/ontology-studio` at `packages/components-svelte/src/lib/ontology-studio/` provides the reader and exports neutral types from `data/{dataset,candidates,answer}.ts`. Its optional `/editor` entry renders drafts, diagnostics, review and history through the Canvas adapter. Elements and Svelte never import Core or Codecs directly, including subpaths.
- Engram owns `contracts/studio/ontology-authoring-v1.json` and `src/studio-authoring/{ops,lower,validate,index}.ts`. Supply one versioned, dependency-free ESM build, declarations, neutral operation schemas, vectors and hashes. This is a trusted build input for both hosts, separate from every dataset. DS republishes the wire schemas and conformance cases for tools from the pinned declaration. It never maintains a second copy of the domain rules. No product file parser, CLI, Svelte runtime or DOM in the pack.
- The two trusted Studio composition roots are DS `apps/docs/src/lib/studio/demoPort.ts` and Engram `src/studio-editor/port.ts`. Both import Core directly, verify the pack and register it locally. The actual stores are `apps/docs/src/lib/studio/indexedDb.ts` and `src/studio-editor/{file-store,store-port}.ts`.

### DS PR #478 to D2

`feat/diagram-editor-l1` at `2d0d1309b` on `9ec87c31a` adds Canvas `src/editor/{commands,project,geometry,session,index}.ts`, Svelte `src/lib/diagram-editor/{DiagramEditor,Reader,Viewport}.svelte` and `examples/diagram-editor`. It changes no Core file. Its six-card `archimate@2` project binds `document:loans`, `view:cooperation` and `ds:cooperation-constraints/1`.

**Neither `@sentropic/diagram-canvas/editor` (`./editor`) nor `@sentropic/design-system-svelte/diagram-editor` (`./diagram-editor`) is stable before D2.** These entries exist on the branch. DS keeps both out of published export maps until D2 passes. Run E1 from workspace sources in the interim. In D2 DS moves the planner, heads, journal logic and receipts to `diagram-core/edit`. Keep the fixture in the example, expose only `./edit-bridge` for Canvas editing and bind the enhanced Svelte UI to that adapter. Retire the fixture API.

| #478 implementation | D2 type or behavior |
|---|---|
| `Batch`, `checkBatch`, `fields()` | Keep the seven required keys, 16 ops and 16 KiB E1 caps. Decode the optional §3 field in Core. E1 advertises no extensions. |
| `ProposalOp`, `Gesture`, `stage(..., agent)` | `planEdit` derives capabilities from the host. Preserve lock tests, assignment docks and final pin-respecting layout. E1 keeps `move` and `unpin` user-only. Translate a changed `move.member` into explicit visual `group` or `ungroup` alongside the move. Never infer semantic containment. |
| `Review {proposalId,candidateDigest,reviewedBase}` (three strings) with `proposalId === opId` | `Acceptance` carries that triple. Allocate the proposal ID independently. |
| `Preview {status:"preview",review,expiresAt,candidate: Project,added,moved,rerouted}` returns the whole project | `Review` preview with `kind`, `base`, ID, digest, expiry, `readSet`, `writeSet`, `ChangeList` and diagnostics. Paint from authorized diffs. Keep the whole candidate private. |
| `Decision` with a string message or a receipt | Return `Refusal` with indexed diagnostics, `Conflict` with current base and three-way differences, or a `Receipt`. Source review is a separate review outcome. |
| Synchronous `ProposalPort` with `read(): Snapshot` and `propose(Batch): Response` | Use the eight async `DiagramPort` methods and a bounded `Snapshot`. Keep `accept`, `reject` and direct input host-only. Replace `edit(id,"undo"/"redo")` with §5 checked reversions. |
| Svelte `DiagramEditor` takes `storage`, `ask(snapshot,opId)` returning `Batch` or a promise, and `ready(port)`. `Viewport` takes `candidate?: Project`. | Inject host callbacks through the bridge. Give `ready` only async read and propose. Await `ask`, treat its result as a proposal, and render bounded changes over the reader. |
| In-memory pending `Map` evicts at 16, rejected `Set` lives in memory, `reject` returns void | Persist proposals, review material and terminal decisions across reopen. Return `ProposalStatus` or refusal. No silent eviction. |
| `EditorStorage.load/compareAndSwap` over one `Journal` blob with 40 undo snapshots | The host may reuse IndexedDB compare-and-swap behind `ProjectStore`. Core owns the journal, inverse and replay rules. Include proposal log, outbox and cursors. |
| `Receipt {opId,requestDigest,candidateDigest,reviewedBase,sequence,kind}` lacks principal, `eventId` and result | Use `Receipt` with scoped `RequestKey` (including principal), request and candidate digests, `proposalId`, `eventId`, `result: Base`, `outcome` and optional `outboxId`. Move sequence and decision to `AuditEvent`. |
| `AuditEntry` with `"local-author"`, time, after head, operations, pins and moves | Bind actual principal, reviewer, delegation, authority, before/after, causation, validation and inverse per §5. |
| `head()` hashes `{view,placement,constraints,sequence}` using global audit length, then `{schema:"ds:cooperation/1",recipe:"rank/1",profile,notation,document,viewHead}` | Keep `Base` shape. Use §2 `RetainedHead` per changed view and `ProjectManifest` covering all heads, source, generation, extensions and policy. Never reinterpret a fixture digest as a D2 head. |
| `sha256Hex(canonicalise(value))` over request or action alone and separately the candidate project | Use `H([method, sha256Hex(originalText)])` for the request, §5's full candidate preimage and §2's canonicaliser. Restart old pending reviews with fresh IDs. |

### Read-only data boundary

The Svelte types describe normalized in-memory values. `StudioDataset` carries stable `id, modelId, revision`, display hints and cancellable scene, graph, entity, queue and optional search, evidence and process readers. `CandidatePage` carries a revision, freshness and coverage, offset/limit/total and rows with a distinct row ID, both entity IDs, status, reasons, scores and evidence IDs. `AnswerView` carries the question, outcome, nullable prose, top ID and ordered evidence with scores, quotes and optional retrieval details. All three are DS-neutral. A reader can never grant a write capability.

Engram `studio/src/host/{reader,queue,search,sources}.js` checks source schemas, aliases, hashes, joins, pagination and availability before adapting them. File, inline and live paths share this boundary. Keep raw patches, ranking, matching, policy and provenance resolution in Engram. DS docs receive only normalized, immutable, rights-cleared assets. The demo's edits are local overlays.

## 2. Identity, heads and geometry

**Studio graphs have no durable placement under `ds:diagram-edit/1`.** `src/graph-layout.ts` bakes `x/y` and `fx/fy` for every node. `studio/src/components/GraphCanvas.svelte` keeps drag overrides in a per-instance map. Reconciliation fixes a pair and can draw a synthetic link. Treating these coordinates as author locks would pin the whole graph, including display aids. Studio lacks a retained occurrence drawing. Keep session arrangement and authoritative scene derivation separate.

**Digest rule.** `H(x) = sha256Hex(canonicalBytes(x))`. Core `sha256.ts` supplies the sole canonicaliser for new structured digests. `canonicalBytes` returns RFC 8785 JSON text. `sha256Hex` hashes its UTF-8 bytes to 64 lowercase hex digits. Reject duplicate keys at ingress, nonfinite values, invalid Unicode, unsafe integer counters and non-JSON input before hashing. Keep ordered arrays intact. Sort unordered refs by Unicode code point. JSON object keys follow RFC 8785 UTF-16 ordering. Use typed tuples to avoid delimiter collisions.

**Cross-vectors against #478.** Require equal bytes from `canonicalise` and `canonicalBytes` on the shared valid inputs. `{"b":2,"a":1}` becomes `{"a":1,"b":2}` with digest `43258cff783fe7036d8a43033f830adfc60ec037382473548ac742b888292777`. For `{"\uE000":1,"\uD83D\uDE00":2,"a":[-0,1e-7,1.5]}` expect `a` first, then U+1F600, then U+E000, zero without a sign and digest `1adb3cb35193af74318258f99f97edd4a18a9c7dc6037341a88b31c8c389479c`. Require refusal for an undefined member, an undefined array slot or a lone surrogate even where `canonicalise` omits, substitutes or escapes it. Never fall back to that serializer.

| Source | Binding |
|---|---|
| Host scope | Authenticate workspace, project, principal and any delegated agent independently of payload data. Allocate immutable dataset and model IDs from the host catalogue. Use a reserved, tagged singleton for a flat pack. A path, title or URL is never identity. |
| Studio graph | `documentId = documentRef("studio-" + H([datasetId, modelId]))`. `viewId = viewRef("scene-" + H([documentId, "instance", 1]))`. Graph, Reconciliation and Search share this view. Pair, union, filters, drawers and camera create no extra heads. |
| Typed facts | Map stable source identities through a persistent, bijective crosswalk, e.g. `entityRef("e-" + H([documentId, sourceKey]))` and a distinct relation namespace. Keep originals for round trip. Refuse collisions, unstable parallel-edge IDs and synthetic targets. Allocate new IDs once per draft. |
| Bound drawing | Bind the dataset/model to the existing document and each retained `view.viewId` explicitly. Verify `semanticDocumentId`. Keep its actual notation, IDs and placements. Reject ambiguous crosswalks. Do not infer a binding from a dataset's subject matter. |
| Dataset revision | `StudioDataset.revision` is the opaque source revision. Bind it and source/manifest digests in the project. Never coerce it to a number. A fresh graph projection starts with `document.revision = 0`. A bound project retains its current semantic revision. |
| `Base.revision` | Use the stored nonnegative safe integer `DiagramState.document.revision`. One semantic Core transaction advances it once. A companion-only decision, pin or view change advances its own sequence and project digest while preserving this number. Undo and redo follow the same rule. |
| `Base.viewHeads` | Map every bound view ID in the project to its actual head digest, including the scene ID for Studio. Include the full map in the reviewed base. A host unable to check all heads cannot accept. Advance only changed heads, once each. |
| `Base.projectDigest` | `H(ProjectManifest)` over `{schema:"ds:edit-project/1",workspace,project,documentId,sourceRevision,sourceDigest,generation,modelDigest,revision,pins,companions,recipeDigest,viewHeads}`. Hash the full stored semantic document for `modelDigest`. `pins` binds profile, schema, binding, extension, validator and policy versions and digests. `companions` maps IDs to digest and sequence, including decisions, bindings and lineage. Exclude principals, proposals, receipts, audit clocks, event cursors, transport and session state. |

A new source revision invalidates prior reviews even if the numbers coincide. Demo partitions use `[studioSchema,datasetId,modelId,revision,documentId]` with a reset generation checked inside the transaction. Live re-ingestion remaps by stable ID under a checked new binding. An unknown or mismatched binding stays inspectable.

### Scene head and incremental results

- **The Studio scene is a project view backed only by `SceneHead`.** Resolve `Batch.viewId` in the project binding and verify `Base.viewHeads[viewId]` even though `DiagramState.views` is empty. This ID never has a Core `ViewDocument`, occurrence, retained source, placement or constraint entry. Never synthesize a view or emit `create-view` or `replace-view` for it. The planner calls the injected scene projector. Unknown or multiply bound IDs fail closed.
- `SceneHead = {schema:"ds:studio-scene-head/1",documentId,viewId,sequence,sourceRevision,seedDigest,projectionDigest,recipeDigest}`. Use `H(SceneHead)`. Start at sequence 0 and increment for a changed binding or projection only, even if a later undo restores the same positions. The seed is the immutable full source scene, including imported layout metadata and positions. The projection covers sorted real nodes and edges, roles, labels, measured extents, world centres and resolved routes, before folds, windows and filtering. The recipe binds algorithm, precision, fonts, metrics, target class and budget. Never hash GPU buffers or pretend this is an ArchiMate bootstrap.
- The authoritative result is reproducible from the seed and ordered accepted effects. Keep the scene head and replay inputs, with geometry diffs for audit and undo. A derived cache is disposable and must rehash correctly. There is no writable placement document, user position or lock in this mode. Scene `x/y/fx/fy` remain projection inputs only. Never write them to `generic@2` `pinned`, any semantic attribute or an occurrence lock. An independently supplied semantic `pinned` value has no placement authority.
- On entering review show the canonical full-scene result, suspending session offsets and layout experiments. Preserve the user's camera where possible. Reader-only Force/Radial/Layers/Grid/Metro, Spread, Links, Reset and drag are explicit local controls labelled “This session”. Worker results require the same input digest and generation. Never feed them into review, acceptance, reopen or export of accepted changes.
- For a merge keep the survivor's exact centre. Remove the absorbed node, keep a gap, redirect only reviewed ends and repair affected routes. For a split preserve the retained identity at its centre, or name a primary replacement in the preview. Place fresh IDs near the old centre, then near related neighbours. For add use the same gap search, starting at the lowest-ID neighbour's centre or a fixed origin for an isolated node. Deletion never compacts. Reuse every unaffected position and preserve imported coordinates exactly.
- Reserve all existing boxes, hidden members and fixed obstacles. Order new refs by stable ID. Scan outward in fixed square rings starting east, clockwise, using the pinned grid, extents and clearance. Start each ring on the east axis and take one grid step at a time along the perimeter. Round new values to 1/64 world unit, ties away from zero. Check collisions, changed labels, affected and crossing edges. Use versioned finite bounds, no random seed or elapsed-time cutoff. On exhaustion return `no-legal-gap` with refs and a recovery such as a smaller batch. Never move an existing neighbour to make space.
- Include the derived geometry diff and result digest in the candidate. Display one **Model** and **Placement** review for mixed effects, with one undo step. Accept only that result, never a post-accept force solve. Reopen and undo recheck replay and the exact preimage. Refuse if another edit occupies a required position.

### Retained drawings use the diagram rules

For an actual retained diagram use `ds:diagram-placement/1`. Pin a specific occurrence's top-left in view-world units, X right and Y down. Check document, view, mode, finite coordinates, map key, occurrence kind and exact rectangle agreement in addition to `pinOccurrence, unpinOccurrence, verifyPlacementLocks`. Unpin keeps the point. Preserve foreign or unsupported imported material and refuse incompatible writes. A reading focus, semantic attribute or folded representative grants no lock authority.

Preserve the legacy ArchiMate schema-3 `ProjectViewHead` digest over the exact historical `JSON.stringify` bytes. Compare the stored head inside the writer even with `advanceViewHead`. For new retained drawings including D2 E1, use `H(RetainedHead)` over `{schema:"ds:retained-head/1",documentId,viewId,sequence,family,viewSchema,sourceDigest,presentationDigest,retainedViewDigest,placementDigest,constraintDigest}`. Bind the source and presentation for that view. Advance its sequence only on a change. Persist glue, bends, relative offsets, size and layer locks and recipe version in the versioned constraint companion. Keep legacy constraints in the project manifest without modifying old head bytes.

A user drop can move and pin together. Only the user may move a pinned item, release a lock or reset pins after reviewing each release. **An AI move of an unlocked object requires an explicit operation and a preview.** No implicit movement through ancestors, cascades, deletion or routing. An explicit scoped layout may propose a visible reflow of free items. Freeze the complement, locks, hidden descendants and manual bends. Only an explicit view action can reflow the view. Preserve existing positions on ordinary edits and leave deletion gaps.

Resolve snap distances through the inverse camera once. Keep grid, guides, connector magnets and container adoption independent. Preview and drop share one legal target. Keep semantic ports distinct from visual side glue keyed by occurrence and end role. Redocking preserves semantics. Reconnecting updates every affected retained endpoint. Require explicit semantic intent, unique parent and acyclicity for adoption, preserve child world positions and recompute relative offsets. Invalid or ambiguous drops restore the original state. A fold never rewrites underlying endpoints.

## 3. Envelope, capabilities and operations

```ts
// Signatures show the shared contracts. Family payloads use the pinned schemas.
type Id = string
type Sha256 = string
type Base = {
  revision: number
  projectDigest: Sha256
  viewHeads: Readonly<Record<ViewRef, Sha256>>
}
type EditOp<X extends {op: string} = never> = CoreOp | X
type Batch<X extends {op: string} = never> = {
  schema: "ds:diagram-edit/1"
  opId: Id
  documentId: DocumentRef
  viewId: ViewRef
  profile: ProfileId
  extensions?: readonly Id[]
  base: Base
  ops: readonly EditOp<X>[]
}
type Acceptance = {proposalId: Id, candidateDigest: Sha256, reviewedBase: Sha256}
type Capability = {allowed: true} | {allowed: false, code: string, recovery: string}
type Intent = {op: string, targets: readonly Id[], field?: string}
interface FamilyCapabilities {
  check(snapshot: Snapshot, intent: Intent, selection: readonly Id[]): Capability
}
interface EditExtension<X extends {op: string}> {
  id: Id
  schemaDigest: Sha256
  buildDigest: Sha256
  decode(value: unknown, context: PlanContext): X | Refusal
  lower(op: X, context: PlanContext): StagedEffects | Refusal
  validate: Validator
}
```

**Project binding.** `profile` is exclusively a Core notation in `document.profileRefs`, such as `archimate@2`. Preserve a bound drawing's notation. For standalone Studio, create a checked `generic@2` projection with `views: {}` and the §2 scene ID. Keep domain types, attributes, provenance and crosswalks in the versioned ontology companion. Validate the complete projection and round trip. Missing, lossy or out-of-limit bindings permit inspection only.

**Extension registration.** Engram declares `engram.ontology-authoring@1` separately from notation and private `ui@1`. Each trusted host calls the new `registerExtension` at startup with the allowlisted ID, declaration and build digests, typed decoder, lowerer and validator. Pin that binding. Core's `ProfileRegistry` and `ExecutorProfileBindings` retain their existing purpose. `SemanticDocument.extensions` and `apply-preserved-extension` handle preserved import data and cannot register operations. No dynamic registration from a payload.

**Amendment to editor design §6.** DS lists exactly `schema, opId, documentId, viewId, profile, base, ops` as required and `extensions?: readonly Id[]` as the only optional envelope field. Update the §6 text, schemas and #478 exact-key check together. Omit it for unextended batches, including E1. The pinned Studio declaration allows only `["engram.ontology-authoring@1"]`. Require it for every ontology tag or domain use of a Core tag. Check `read` advertisement, registration and pins. Core enforces the injected declaration without hardcoding its ID. Reject empty, repeated, unknown or mismatched declarations and all extra keys.

**Closed profile.** Look up the actual target type in `profiles/generic2.ts`. Studio projects ordinary entities to `node`, explicit containers to `container`, directed relations to `link` (source/target) and legal containment to `contains` (parent/child). Core also declares `legend`, `legend-key`, `port` and `association`. They confer no extra Studio capability. Node attributes are `name, state, weight, duration, createdAt, pinned, tags, owner, category`. A `container` can have `description`. A `node` cannot. Apply the declared types, required values, limits, endpoint roles and hierarchy rules unchanged.

### Capability decisions

Intersect family support, extension, complete snapshot, principal and delegation rights, source authority, view, selection, field, layer and storage capability. Advertise legal targets, parent and port choices, scopes, limits and reasons. Recheck on proposal and acceptance, even for hidden UI actions. A refusal returns diagnostics and changes no content.

| Situation | Decision and recovery |
|---|---|
| Static, inline, M1, ordinary viewer, no writer or no authenticated rights | `read-only`. Offer inspection or opening the authorized host. |
| Degree window, missing authoritative side, unknown binding or stale queue | `incomplete-snapshot`, `profile-mismatch` or `stale-candidate`. Hydrate, correct the binding or refresh and reselect. |
| Synthetic item, collapsed aggregate, ambiguous occurrence or unstable ID | `unresolved-ref`. Reveal and choose original members or obtain a stable crosswalk. |
| Any Studio graph `move, resize, pin, unpin, layout` including layout-only, reset, glue, waypoints or drawing-only changes | `no-durable-placement` for users and agents. Use a session control or open a separately bound retained diagram. Refuse the entire mixed batch. |
| Retained pin or locked layer threatened directly or indirectly | `pin-conflict` or `layer-locked`. Return protected refs and the smallest safe alternative. No agent override. |
| Unmanaged source with review rights | `needs-source-review`. Accept a request only. Without review rights return `source-read-only`. |
| Incomplete inverse, unqualified round trip or missing serialization | `unsafe-commit`. Stay in inspection until a safe writer and restore path exist. |

### Closed `ds:diagram-edit/1` vocabulary

Use typed references and exact schemas, never arbitrary paths, array indices, raw commands or caller-provided inverses. The first three rows are the supported Studio semantic subset. Each operation still needs a positive capability.

| Core tags | Inputs and effect |
|---|---|
| `test`, `addEntity`, `setAttribute` | Compare a declared field to a typed value, create a fresh typed entity, or set a declared writable field. Check status, evidence and trust. Use `create-entity` or the matching attribute update for Core fields. |
| `connect`, `reconnect`, `reparent` | Stable relation ID, kind, roles, typed ends and when applicable occurrence attachments. Use `create-relation` or `update-relation`. Name old and new parent and explicit typed membership. Check all affected views. |
| `deleteEntity`, `deleteRelation` | Stable target and explicit dependency disposition. Use corresponding delete commands. Preview all removals and refuse implicit cascades. |
| Retained families only | `addOccurrence, removeOccurrence, addPort, deletePort, move, resize, pin, unpin, redock, setWaypoints, group, ungroup, setLayer, setFoldDefault`. Require typed owners, scope and family support. |
| `layout` | Optional last operation, even alone. Use `incremental, selection, container` or `view` with named targets and mandatory pin respect for agents. Omission permits incremental repair only. |

Engram declares these additional operation tags. Require a reason and known evidence where policy applies. Validate immutable row and choice-set revisions against authoritative records. Never infer a match or choose a process by score.

| Tags | Required intent and guards |
|---|---|
| `defineType, changeType, retireType` | Type/class key, kind, applicable label, parent, fields, membership, domains/ranges, replacement and migration map. Check uniqueness, cycles, affected instances and incident relations. Update companion schema and all dependent facts together. |
| `mergeMatch` | Row, source, survivor, explicit field and edge resolutions, origins, evidence and reason. Require a current pair and compatible partitions/trust. Record redirects and provenance for every field, end and binding. |
| `splitEntity` | Original and retained/restored/new IDs, exhaustive partition of mentions, aliases, fields, ends, citations and process bindings. Name permitted sharing. Require explicit allocation for missing lineage. Never manufacture old facts. |
| `rejectMatch` | Row, candidate, canonical, reason and evidence. On acceptance record the decision and pair suppression at the reviewed base. Graph topology stays intact. Freeze checked visible rows for bulk, show exclusions before review and refuse intersecting incompatible effects. |
| `bindCitation, unbindCitation` | Binding, typed subject, citation, source/anchor revision, order and rationale. Resolve duplicate quotes explicitly. Preserve grounding and source bytes. |
| `bindProcess, unbindProcess` | Binding, entity/relation/citation subject, registry, partition if present, forest, record, role, choice-set revision, evidence and rationale. Verify eligibility and cardinality. Require explicit selection and confirmation even for one result. Replace atomically. |
| `dismissProcessChoices` | Optional explicit negative decision with subject, revision and reason. Defer alone writes nothing. A changed set clears the selection and requires a new review. |

**Example with no geometry command.** Against a `generic@2` graph carrying this extension, include `extensions: ["engram.ontology-authoring@1"]`, a fresh `opId`, the actual `documentId, viewId, base` returned by `read` and this `ops` array.

```json
[{"op":"rejectMatch","row":"pair-17","candidate":"entity:c17","canonical":"entity:k4",
  "reason":"Separate registered records","evidence":["e17","e42"]}]
```

The accepted candidate advances the decision companion and project digest. The graph scene head and semantic revision remain unchanged. Rejecting the preview instead leaves even the decision companion untouched.

## 4. One planner and one validation path

```ts
type Json = null | boolean | number | string | readonly Json[] | {readonly [key: string]: Json}
type Value = {kind: "value", value: Json} | {kind: "absent" | "redacted"}
type EditDiagnostic = {
  opIndex: number | null
  severity: "error" | "warning"
  code: string
  refs: readonly Id[]
  path: string
  message: string
  recovery: string
}
type Validator = (candidate: CandidateState, context: PlanContext) => readonly EditDiagnostic[]
type Conflict = {
  kind: "conflict"
  currentBase: Base
  differences: readonly {
    refs: readonly Id[], path: string, base: Value, current: Value, proposed: Value
  }[]
}
```

`opIndex` is zero-based, null for batch-level failures. `path` locates the affected field for display. Preserve Core code, refs and path, map command indices to the originating op and add recovery. `Value` is a permitted typed value or an explicit absent or redacted marker. Never leak an inaccessible value. For example, a conflict on a relationship target shows the old, current and proposed ends and affected IDs.

1. The Core envelope parser checks §3 exact keys, version, scope, profile, extension pins, op discriminators and structural shapes. Bound bytes, op count, text, geometry, nesting and expansion first. Reject duplicate keys, duplicate created IDs and malformed refs. Take the strictest host, family and pack limits. Defer type and field membership to step 3. Keep evidence and imported text inert.
2. Resolve the immutable base, project view kind and staged predecessors in order. Derive read/write sets including parents, incident edges, hidden members, locks, ports, obstacles, affected views, evidence, decisions and source revisions. Resolve each target against its type at that step. Interleave steps 2 and 3 for each op, including `test` at its position.
3. **Dispatch before Core profile validation.** Use the pinned declaration to discriminate extension tags and domain variants of Core tags by op, target kind and type or field. `X` includes these typed variants. A wholly native op follows the Core path. If a Core tag carries a domain type, role, field or attribute, the extension decoder and lowerer handle the entire op via `decode` and `lower`. Require the exact §3 extension and a unique mapping. Without `extensions`, refuse every domain variant. Reject missing handlers, ambiguous names, undeclared fields or disallowed types. Never retry a failed native validation as an extension or widen the profile.
   - `addEntity` with an ontology type lowers to a typed `node` with a valid required `name` plus companion identity and domain fields. A domain `connect` lowers to a legal `link` and companion relation with the original kind and roles. Refuse a lossy or invalid mapping.
   - `setAttribute` on a node's declared ontology `description` writes a reversible companion delta only. A subsequent `test` reads that staged value. A native container description uses its Core schema. Preserve domain provenance even for projected fields.
   - Compile legal Core mutations to one final `applyTransaction` from the original base with `allProfilesRegistry` and `shippedExecutorBindings`. Combine reversible companion effects in the same project commit. Skip Core for companion-only changes. Never submit an empty transaction.
4. Stage full retained sources before projection. Only retained drawings use public `replace-view` with source and collapsed set. A transaction solely of those commands preserves semantic revision. Raw `move-occurrence` bumps it. A lock alone needs just a checked placement update. For a scene, derive geometry and `SceneHead` directly from the projected document, companion, seed and effects, with no Core view command. Never accept `internalRestore` from outside. Private dry runs publish nothing.
5. Validate the **whole prospective state** with `validateState`, the bound family validator and host authority checks. Studio additionally requires the pack's DOM-free `validateOntology` from `src/studio-authoring/validate.ts`. Include all views, companion schema, references, uniqueness, trust and status, relation matrix, direction, cardinalities, cycles, partitions, coverage, decisions, provenance, bindings, locks and export fidelity. For example check the ArchiMate matrix when bound. No silent fallback to a skeleton.
6. Both `demoPort` and the Engram server run the same pack and vector digest at proposal and again at commit, including direct gestures and Core-only Studio edits. An error such as a cycle, stale evidence or unmapped end blocks the batch. A presentation warning such as label crowding with a complete text equivalent remains visible and nonblocking. Include warnings and validator versions in the reviewed digest. UI hints, toolbar filtering and agent checks confer no authority.

`PlanContext` includes the authorized immutable state, staged predecessors, current op index, explicit bindings, projector, limits and policy. `StagedEffects` names typed semantic intents, dependency refs and reversible companion changes. `CandidateState` contains the full private next state, derived geometry and effect list. Define these in `edit/plan.ts`. The portable pack uses compatible structural types and imports no host. Reject duplicate tag registrations. A domain variant may share an existing tag only through its declared §3 type or field slot. Register no overlapping variant.

## 5. Review and the trusted writer

### Public port

```ts
type Scope = {documentId: DocumentRef, viewId: ViewRef}
type Page = {cursor?: string, limit: number}
type ChangeList = {
  model: readonly Change[], placement: readonly Change[], evidence: readonly Id[]
}
type Change = {refs: readonly Id[], path: string, before: Value, after: Value}
type Snapshot = Scope & {
  base: Base, sourceRevision: string, profile: ProfileId, extensions: readonly Id[],
  facts: readonly Json[], targets: readonly Id[], capabilities: Readonly<Record<string, Capability>>,
  limits: Readonly<Record<string, number>>, busy: boolean, truncated: boolean,
  nextCursor: string | null
}
type Revert = {eventId: Id, opId: Id, base: Base}
type Refusal = {kind: "refused", diagnostics: readonly EditDiagnostic[], existing?: Status}
type Review = Conflict | Refusal | {
  kind: "preview" | "needs-source-review"
  proposalId: Id
  base: Base
  candidateDigest: Sha256
  expiresAt: number
  readSet: readonly Id[]
  writeSet: readonly Id[]
  changes: ChangeList
  diagnostics: readonly EditDiagnostic[]
}
interface DiagramPort<X extends {op: string} = never> {
  read(query: Scope & Page & {selection?: readonly Id[], depth?: number}): Promise<Snapshot>
  propose(batch: Batch<X>): Promise<Review>
  accept(review: Acceptance): Promise<Receipt | Review>
  reject(proposalId: Id): Promise<ProposalStatus | Refusal>
  status(opId: Id): Promise<Status | null>
  history(query: Scope & Page): Promise<EventPage>
  undo(request: Revert): Promise<Review>
  redo(request: Revert): Promise<Review>
}
```

A port instance is bound to the authenticated project. The JSON values in these signatures stand for schema-checked family data. Storage types and references stay private. The wire projection of status and history strips payload handles and unauthorized fields. For read-only inputs without a valid binding use the neutral reader and do not mount an edit port. `Snapshot` returns immutable authorized facts and typed IDs, source and policy versions, heads, occurrence boxes and pins where present, allowed operations, limits, reasons, truncation and next cursor. Drafts, local text, folds, gestures and unaccepted previews stay outside content. Cancel input on Escape or lost capture. During a gesture, reads see the last commit and a busy indication. Never send pending text as model data.

**Propose.** The caller supplies a fresh `opId` for each request. The host alone allocates an opaque `proposalId` unique within the project across resets, with a uniqueness check before insertion. Never equate it with `opId` or let clients derive or choose it. A retry reuses the stored ID. A restage gets a new ID. Persist the immutable proposal before returning `preview` or `needs-source-review`. A refusal or conflict has no acceptable candidate.

**Review material.** The preview's `base: Base` equals `Proposal.base` and the stored snapshot's base. `ChangeList` includes before/after facts, evidence, dependencies, losses, locks, routes and geometry with an overlay and keyboard-readable text. Keep the full candidate private. Define `candidateDigest = H([requestDigest,base,versions,readSet,writeSet,contentDigest,changes,diagnostics,result])` where `versions` includes mapping and validation pins, `contentDigest` binds the exact prospective content or held change and source request, and `result` is the resulting `Base`. No mutable client data contributes. Partial selection supersedes the old proposal and requires a new batch, IDs, validation and preview.

**Accept.** A separate authenticated user action supplies exactly `{proposalId,candidateDigest,reviewedBase}`. Everywhere `reviewedBase: Sha256` means the preview's `base.projectDigest` string. Resolve it through the proposal to the stored graph and all heads. Require the same scope, reviewer, delegation, pending unexpired record, base, rights, validation and candidate. Refuse replacement operations, content, subsets and approval flags. Missing or changed evidence writes no content. For disjoint changes restage on current heads with fresh IDs and review. For overlap return `Conflict` and offer Keep current, Restage or Cancel. Never silently rebase.

**Reject.** `diagram.reject` and expiry record **only a terminal proposal-log entry**. Model, retained views, scene, placement, constraints, decisions, heads, source outbox, accepted events, receipts and undo/redo bytes stay identical. The log is the source of proposal status. Rejection is never `rejectMatch`. That operation requires a new proposal and acceptance and is reversible.

### Trusted direct gestures

**Authority.** Only the trusted host's focused enhanced editor may bind an authenticated, non-delegated user's own input to its private `commitGesture` callback. The DS browser app scopes its local author to the current partition. The Engram writer binds the enabled, authorized interactive session and checks origin and project. Host code captures a live pointer, keyboard, form or accessible toolbar action, its target, starting base, generation and rendered effects. The callback is absent from all eight public methods and cannot accept caller-supplied authority. Escape, lost capture or a view switch cancels the draft. Yield to native text input and composition. A DOM event flag, submitted JSON, ordinary API credentials or a claimed actor cannot confer this authority.

1. A retained drop (including its visible pin and attached routes), Enter on a managed form, a nudge or a single toolbar command needs **no Accept click** when it passes these checks. Show the exact bounded result as a ghost, form diff or keyboard readout before saving. For a nudge show that step's resulting point and pin. Studio reader drags stay session-only.
2. Stage the whole batch through §4 `planEdit`. The host binds the displayed diff and diagnostics on the starting base to this one action. Require the same base, targets, values, membership, locks, routes and every other effect in the staged result. Bind the displayed plan’s `candidateDigest` and `shownDigest = H([base,changes,diagnostics])` to the private callback. Recompute both from the final plan and require equality. All changes must be visible, fully authorized and locally writable. No layout, cascade, source request, bulk decision, destructive reset, extra effect or unseen warning qualifies.
3. For a valid edit that fails the direct criteria, return the normal `Review` without a content write. A stale or illegal edit returns conflict or refusal. Never silently commit a recomputation. AI, agent, delegated, MCP and A2UI drafts always go through proposal → preview → explicit user acceptance, including when opened in the trusted UI. Never promote an existing proposal through the gesture path.
4. For an exact match create a fresh `Proposal` and call `commit` with `authority: {kind:"user-gesture", proposal}`. Persist proposal, request and review material, pending and accepted log entries, candidate and all §5 commit records in **one store transaction**. No prior `saveProposal` or externally visible pending interval. Recheck the single-use host binding and both digests under the store lock. On failure expose neither a new proposal nor a partial save.
5. Record `user-gesture`, gesture kind, displayed digest, reviewer, proposal ID, operation ID and normal validation, audit, receipt and inverse data. Save one event, one `Saved` receipt and one undo entry for the entire gesture, including move plus pin. A retry recovers that receipt. Use the same checked undo/redo rules as a reviewed commit.

### ProjectStore, private to an authenticated host

```ts
type RequestKey = {workspace: Id, project: Id, principal: Id, opId: Id}
type Request = {key: RequestKey, requestDigest: Sha256}
type ProjectSnapshot = Scope & {
  model: DiagramState, manifest: ProjectManifest, base: Base, generation: number,
  retained: Readonly<Partial<Record<ViewRef, ViewDocument>>>
  placement: Readonly<Partial<Record<ViewRef, DiagramPlacement>>>
  constraints: Readonly<Partial<Record<ViewRef, ConstraintCompanion>>>
  companionRefs: readonly Id[], sceneRef?: Id
}
type ProposalStatus = "pending" | "rejected" | "expired" | "superseded" | "accepted"
type Proposal = Request & Scope & {
  proposalId: Id
  reviewer: Id
  delegatedAgent?: Id
  createdAt: number
  expiresAt: number
  base: Base
  candidateDigest: Sha256
  readSet: readonly Id[]
  writeSet: readonly Id[]
  requestRef: Id
  reviewedSnapshotRef: Id
  candidateRef: Id
  review: Extract<Review, {proposalId: Id}>
}
type ProposalEntry = {
  proposalId: Id, request: Request, status: ProposalStatus,
  at: number, actor: Id, reason?: string
}
type Receipt = Request & {
  proposalId: Id, candidateDigest: Sha256, eventId: Id, result: Base,
  outcome: "Saved" | "Proposed", outboxId?: Id
}
type OutboxItem = {
  id: Id, request: Request, version: number, sourceRevision: string,
  kind: "source-review" | "legacy-projection", payloadRef: Id,
  status: "Proposed" | "sent" | "approved" | "incorporated" | "declined"
        | "withdrawn" | "retry" | "projected", attempts: number
}
type Delivery = {
  status: "sent" | "approved" | "declined" | "retry" | "projected"
  externalRef?: Id, evidenceRef: Id, attempt: number
}
type Status = {entry: ProposalEntry, receipt?: Receipt, outbox?: OutboxItem}
type AuditEvent = Request & {
  sequence: number, eventId: Id, causationId: Id, delegatedAgent?: Id,
  proposalId: Id, authorityKind: "user" | "user-gesture" | "incorporation"
  gesture?: {kind: "drop" | "submit" | "nudge" | "toolbar" | "undo" | "redo", shownDigest: Sha256}
  proposedAt: number, decidedAt: number, reviewer: Id, decision: string,
  sourceRevision: string, validationRef: Id, versions: Readonly<Record<string, string>>,
  before: Base, after: Base, operationsRef: Id, pinDiffRef: Id, geometryDiffRef: Id,
  inverseRef: Id, receiptRef: Id
}
type EventPage = {events: readonly AuditEvent[], nextCursor: string | null}
type ValidatedCommit = Request & {
  authority: {kind: "user", acceptance: Acceptance, proposal: Proposal}
           | {kind: "user-gesture", proposal: Proposal}
           | {kind: "incorporation", originalReceipt: Receipt, sourceProofRef: Id}
  next: ProjectSnapshot,
  validationRef: Id, inverseRef: Id, event: AuditEvent, receipt: Receipt,
  outbox: readonly OutboxItem[]
  expectedOutboxVersions: Readonly<Record<Id, number>>
}
interface ProjectStore {
  load(scope: Scope): Promise<ProjectSnapshot>
  saveProposal(proposal: Proposal, supersedes?: Id): Promise<Proposal | Status | Conflict | Refusal>
  loadProposal(id: Id): Promise<{proposal: Proposal, entry: ProposalEntry} | null>
  loadReviewMaterial(id: Id): Promise<{
    method: string, originalText: string, request: Json, reviewed: ProjectSnapshot, candidate: CandidateState
  } | null>
  rejectProposal(id: Id, reason?: string): Promise<ProposalEntry | Refusal>
  expireProposals(now: number, limit: number): Promise<number>
  proposalLog(page: Page): Promise<{entries: readonly ProposalEntry[], nextCursor: string | null}>
  status(key: RequestKey): Promise<Status | null>
  receipt(request: Request): Promise<Receipt | Refusal | null>
  commit(expected: Base, value: ValidatedCommit): Promise<Receipt | Conflict | Refusal>
  outbox(id: Id): Promise<OutboxItem | null>
  pendingOutbox(page: Page): Promise<{items: readonly OutboxItem[], nextCursor: string | null}>
  transitionOutbox(id: Id, expectedVersion: number, update: Delivery): Promise<OutboxItem | Refusal>
  events(scope: Scope, page: Page): Promise<EventPage>
}
```

### Required transaction semantics

1. Scope each store to the workspace, project and effective principal. Resolve actor, clock and authority in the host. `requestDigest = H([method, sha256Hex(originalText)])`. For `diagram.propose`, `diagram.undo` and `diagram.redo` hash the original UTF-8 request text, including base and ordered ops or revert target. In-process originals use `canonicalBytes(request)`. For private `gesture` use `canonicalBytes({action,request})` with action `edit`, `undo` or `redo` and the complete batch or revert. Retain method and exact text for retries. Accept and reject reference the existing request.
   - Equal key, method and bytes recover the pending review, or the original terminal status and receipt in `Refusal.existing` on resubmission. `status` reports the same outcome. A repeated matching user Accept or authorized gesture retry returns its receipt even after head advance. Require the original user, authority and matching triple for Accept. A different method or bytes under the same key fail `op-id-reused`. Retain the digest and terminal identity through expiry and payload collection.
2. Serialize proposal creation, supersession, acceptance, rejection and expiration. Store the reviewed snapshot and candidate bytes behind immutable, digest-checked references with the full request and expiry. Enforce expiry at use even if the bounded sweep has not run. Use host UTC milliseconds. Only pending proposals can change state. The direct path resolves its new proposal's refs to private staged bytes and writes those bytes and both log entries in the same commit. Rejection, supersession and expiry append once to the proposal log. Losing a race returns the actual status or a refusal. No second terminal decision.
3. Within one compare-and-swap first resolve an authorized retry, then check current heads, generation, authority, source and pack pins, proposal, expiry, request and candidate digests. Revalidate the exact staged result against those inputs. A pure precomputation is safe only if every input is verified unchanged under the lock. Require gesture evidence exactly for `user-gesture`. Only that branch can insert a new proposal inside `commit`. `ValidatedCommit` is private to the writer. Clients cannot call the store or supply its contents.
4. Atomically publish `ProjectSnapshot` (model, all retained sources and projections, placement, constraints, bindings, lineage, decisions, scene and heads as applicable), acceptance-log transition, validation evidence, before/after and inverse, audit event, receipt and any outbox items. Save no intermediate version. Signal Saved only after durable commit. On failure keep the last complete head and retryable draft. Check `status` after an uncertain reply.
5. `AuditEvent` contains increasing per-project sequence, event, operation and causation IDs, principal, delegated agent if any, timestamps, source/validation versions, before/after heads, restricted payload ref or redacted operations, pin changes, geometry diff, decision, reviewer, inverse and receipt references. Preserve empty diffs. No raw chat, credentials or unrelated source bytes. Replay from a checkpoint must reproduce the digest. The journal is complete before any legacy projection.
6. Scope each opaque cursor to principal, project, generation, stream, filters and last sequence. Page strictly after that sequence in increasing order with a bounded limit. Reject foreign or invalidated cursors and request a fresh read. Filter on current rights, including status and restricted payloads. Proposal log, delivery queue and accepted history use separate streams. A proposal rejection never consumes a content-event sequence.
7. For source-controlled facts, accepting `needs-source-review` saves a versioned evidence-linked request, one event, undo record and receipt with **Proposed**. Hold the whole dependent candidate and keep content heads unchanged. `Delivery` records a verified transport result, attempt and external reference by expected version. Retry idempotently. Acknowledgement or source approval alone never applies content. On authorized re-ingestion verify expected refs, mapping, revision and effects. Incorporate only via a checked project transaction with the status transition. The private incorporation branch uses a new operation ID, verifies the original receipt and authority proof, and links the event to the accepted request. Use its original proposal ID for correlation and leave that closed log and original receipt intact. It cannot originate from a client, modify the accepted request or authorize unrelated effects. A changed result requires fresh review. Delivery alone cannot move heads. Restrict `transitionOutbox` to transport state. Withdrawal and incorporation require `commit` with expected outbox versions even when the request never changed content heads.
8. One accepted gesture, bulk or agent batch gives one undo step. Undo and redo create fresh operation and proposal IDs and checked inverse or replay events linked to the original. Keep revisions monotonic. Only the user's own explicit shortcut on an unchanged, fully described and valid inverse or replay may use the private gesture path under the same checks. Restore recorded geometry exactly. A new solve, changed effects or a source action requires review. Public `undo` and `redo` return `Review`. Agent reversions always require explicit user acceptance. Never rewind unrelated work. Divergent edits invalidate redo.
9. Restore authored bytes including missing versus empty fields, bindings, decisions and geometry. Use Core's checked inverse plus companion deltas or a bounded before-image. Refuse before publication if exact restoration is impossible. A pending source request can be withdrawn through a checked event while still revocable. After incorporation propose compensation. Preserve causation and avoid a second undo step for delivery.

### Host bindings

- **DS docs and the local E1 example** use one IndexedDB readwrite transaction over all involved stores. Finish asynchronous preparation first, verify inputs within that transaction and acknowledge on completion. Handle quota denial and tab/reset races. Changes, process choices and history stay in this browser. Fetch only approved immutable assets. No server, remote tools, sync, analytics or submission of user data.
- **Engram** adds `/api/ontology/editor/{read,propose,accept,reject,status,history,undo,redo}`. Keep loopback `--write`, authenticated scope, explicit browser-origin checks, path confinement and the 256 KiB ceiling. Reads, status and history are authorized queries. All other methods are authenticated POSTs. The existing patch route's loopback shortcut is insufficient for acceptance. The enhanced shell binds direct input separately to a private host session. Use a single-use, session-bound authorization tied to scope, generation, base, operation and displayed digest, consumed by the writer. Never expose this binding in `DiagramPort`, agent callbacks or datasets. Where the host cannot establish it, offer ordinary review only.
- Use one multi-process project lock shared with legacy writers or a serializable store transaction and unique request key. For files reread under lock, seal and sync a generation linked to the previous digest, atomically replace the pointer on the same filesystem and sync its directory. Recover only a verified complete generation. Proposal-only records never rewrite content. Refuse if any writer escapes the fence.
- For lossless legacy operations run `validateOntologyPatch` and `applyOntologyPatch` in dry-run mode against the authoritative context. Project decisions and audit idempotently from a separate legacy outbox after commit. Preserve rebuild signalling. Never chain legacy writes into a supposed transaction, infer a split from rejection or publish a partial multi-item source change.

## 6. Schema delivery and agent surface

**Decision.** Ship the Studio wire contract in the Elements npm tarball. Canvas exact-pins Core, Codecs and Svelte pin Canvas, and Elements pins Canvas and Svelte. Putting the ontology declaration in Core would force releases of all four consumers for an extension-only revision. With this split the base generator stays reusable and the Studio bytes follow Elements. No extra GitHub write permission is needed for these schemas.

| Published home | Required edit artifacts |
|---|---|
| `@sentropic/diagram-core` | Only `schemas/edit/diagram-edit-1.json` (closed base), `schemas/edit/diagram-tools-1.json` (eight methods, results, limits and diagnostics), the pure combination generator and base `fixtures/edit/` including E1. Exclude both Studio schemas, Studio fixtures and Engram code from the Core tarball. |
| `@sentropic/design-system-elements/schemas/edit/` | Mirror `ontology-authoring-1.json` from the digest-pinned Engram declaration. Generate `studio-edit-1.json` from that declaration and the pinned base using Core's generator. Place Studio cases under `schemas/edit/fixtures/` in this same package. |

DS repository-level build tooling runs the generator outside Elements sources. Emit each package's exact file allowlist, export-map entries and SHA-256 manifest. Pin generator, base, declaration, portable build and fixture versions. Include valid and refused requests, results, rendered references and replay cases. Regenerate offline and compare bytes at pack time. Reject drift, collisions, missing handlers, unresolved references and unexpected package contents.

Generate a closed Studio batch schema with the exact §3 extension declaration and additional tag and field variants. Resolve target-dependent membership in §4. For Studio, bind the tool schema's proposal input locally to the generated batch schema, retaining the unextended base branch. Never accept arbitrary extension keys. Engram extracts and verifies just these data files at build time. Keep Elements out of the CLI dependency tree.

### MCP and Astra

Register through the **existing h2a MCP endpoint**. The agent can inspect bounded `diagram.read`, `diagram.status` and `diagram.history` results and request `diagram.propose`, including advertised ontology ops. Expose undo and redo as proposals only. Tool permission is narrower than or equal to host permission. A process suggestion still requires the user's explicit choice. Return bounded text, structured changes and a view reference. The trusted Canvas or host UI owns `diagram.accept` and `diagram.reject`. No tool, model text, user-supplied flag or dataset may authorize a decision. Without an eligible writer show a text diff or inspection artifact only.

**Elements and A2UI.** Add the enhanced `packages/elements/src/studio-intents/index.ts` and a versioned local catalogue schema for bounded snapshots, selection and display capabilities. Take all reference and intent types from `@sentropic/diagram-canvas/edit-bridge`. Forbid even `import type` from Core or Codecs, including subpaths and generated declarations. Check source layering and the packed closure. Emit only the following intents.

| Intent | Host action |
|---|---|
| `select {documentId, viewId, refs}` | Resolve current visible targets and update local selection. |
| `openEditor {documentId, viewId, refs}` | Re-read rights, then open the eligible trusted application at that occurrence or explain inspection mode. |
| `proposeEdit {documentId, viewId, draftRef}` | Resolve a bounded draft through the host, derive a fresh base and submit through the normal guard. Return review only. |

**A2UI data never grants write access.** Any data change, including a claimed capability or approval, is inert with respect to permission. Preserve the existing read-only BPMN tag. Without a qualified live surface use a snapshot and text actions. Static archive, print, script-blocked fallback and restricted M1 output stay editor-free. No model calls, writer, storage dependency or messaging in M1. A live MCP App requires separate transport qualification.

## 7. Build order and acceptance evidence

1. **Agreement.** Record DS Diagram and Engram sign-off against v2 and the same vectors in both implementation plans. DS applies the §3 envelope amendment to editor §6. D1 stays independent. Sign-off and release are separate from this design.
2. **DS refactor in D2.** Apply the §1 mapping to #478 before stabilizing any editor entry. The Diagram maintainer owns Core's pure planner, port, journal, store contract and conformance suite in `packages/diagram-core/tests/edit/`. Run E1 through this implementation, Canvas `edit-bridge`, the enhanced Svelte UI and a host `ProjectStore`. A passing legacy fixture alone cannot qualify D2. Studio uses the same protocol independently of the later E2 shell.
3. **Engram input.** After agreement, prepare the portable extension and neutral fixture inputs independently of the DS binaries. Supply reviewed bytes to D before its demo and schema qualification. Pin one build in both hosts. No Engram release is needed for D. Test doubles are suitable for development only.
4. **D handoff.** Verify graph, citation-core and mandatory diagram-core in wave A, Canvas in B, Svelte in C, then repinned Codecs, citation-svelte and Elements in D. Reserve **the next free Canvas minor** after #477 (0.33.0) and #478. Confirm exact pins, schema and fixture hashes, browser results and the dependency inventory from packed consumers. Keep one Core → Canvas line.
5. **E handoff.** Engram consumes the exact D set and reruns the same suite against its portable pack, live file writer and transactional store. Supply the neutral catalogue and views from Engram adapters, isolate published readers and the enhanced build, and verify legacy recovery. No migration by editing exported JSON.

**Vue compatibility.** The #478 baseline `components-vue` pins Canvas 0.32.0 and graph 0.3.1, plus an optional exact peer on `@sentropic/design-system-elements@0.22.0`. Optional permits absence only. A co-install with 0.23.0 conflicts. DS #471 at `f1901aa29` moves the workspace peer and Elements to 0.23.0. Reserve a fresh Elements minor for D. DS aligns the peer and both runtime pins in the workspace and ships them with the next Vue bump. Until then exclude mismatched Vue + Elements pairs from support. Test the aligned pair and Vue without Elements. No Vue tag in D.

**Archive permission.** `elements-publish.yml` currently grants `contents: read`. Keep this at workflow level and on verification, npm publish and post-publish checks. Only npm publish needs `id-token: write`. For the separate standalone Node checker `studio-archive.mjs`, digest manifest and notices, DS prepares verified bytes in `verify` and adds `archive-upload` after `post-publish-check` on verified `elements-v*` tag pushes only. Give only this job `contents: write` and no OIDC permission. Compare the downloaded bytes to the digest from `verify` before creating or using the release for that existing tag. Skip identical assets and refuse replacements with different bytes. Extend `scripts/verify-workflow-invariants.test.mjs` to assert ordering, tag guard and permission isolation. Engram vendors the verified bytes without installing Elements.

### Required witnesses

| Shared witness | Required result |
|---|---|
| D2 E1 on the reconciled #478 path, with pointer, keyboard and touch | Move Library from (96,96) to (80,112), reopen with identical pin and semantic revision. Assign Courier east to Delivery partner west, move Courier and check docks. Refuse reverse assignment. Undo to four edges. Reject the assignment plus selection layout with only a proposal log entry. Re-propose, accept to five edges, reflow the view, move free Dispatch and preserve Library. Reopen, undo and redo both batches separately. A second pin forces new review. |
| Trusted drop, Enter, nudge and toolbar, repeat after a lost reply, interrupt before commit | Each exact gesture needs zero Accept clicks and records one closed proposal, event with displayed digest, receipt and undo step. Undo restores pins, routes and content. Redo rechecks heads. Retry never duplicates. Abort exposes no half-save. |
| Changed ghost, unshown reroute, layout, cascade, source request, agent or A2UI draft | No direct save. Valid changes return review. Forged authority fails. Agent edits and reversions need a fresh explicit user decision. A scene drag changes only the session. |
| Scene-only base and ontology-bearing `addEntity`, `connect`, `setAttribute` and `test` | Accept the project view with `views: {}`. Validate native nodes and links plus exact companion deltas. No `replace-view` or semantic coordinates. Exercise node versus container description, missing extension, unknown type and malformed native values. |
| §2 cross-vectors and §5 request identity | Compare both serializers on valid cases. Refuse invalid inputs. Reordering a JSON object's keys preserves `H(object)` but changes a wire request digest. Changing the method also changes it. The full base round-trips while `reviewedBase` stays a string. |
| Packed Core, Elements, Svelte and Canvas, archive workflow and peer fixtures | Regenerate both schema sets, verify pins, test E1 without extensions and Studio with the exact binding. Fail swapped or leaked files, forbidden type imports, premature stable exports, mismatched peers, unguarded upload or broader permissions. |
| Same operation via form, gesture, keyboard and agent, unknown extension and changed profile | Hosts agree on effects or ordered diagnostics. Invalid authority, version and field cases fail before any write. An unlocked AI move without explicit operation and preview fails. |
| Merge, split, hidden neighbour, partial effects, tied process choices and stale choice revision | No unseen move or force solve. Identical cold and warm replay across input order. Subsets get a new preview. No inferred process. One combined undo. |
| Accepted `rejectMatch` versus rejected, expired and raced proposals | Only the accepted match decision alters queue state. Test all heads, bytes and history. A second writer yields a fresh review or values for base, current and proposed. |
| Lost acknowledgement, reused ID with different bytes, quota, crash, old tab, pending request and later ingestion | Same receipt on retry, changed bytes refused, previous complete state recoverable, no partial outbox or premature incorporation. Cursor restart yields no duplicate event. |
| A2UI privilege change, absent writer, packed reader and static output | No edit grant, editor import or background write. Both public datasets pass local-only disambiguation, reset and isolation before showcase activation. |

For every ontology action require an allowed and a refused case, exact undo/redo and reopen in both hosts. Use stable fixture hashes and preserve negative controls. Evidence from replay alone makes no claim of a live model session.
