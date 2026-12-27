# Engram knowledge packs

Design for review · 2026-12-27

A **knowledge pack** is a scoped set of entities, assertions and citations conforming to a named, pinned model edition. An ontology can be installed with zero packs. A pack can change without changing its model. The [encyclopedic model](SPEC_ENGRAM_ENCYCLOPEDIC_ONTOLOGY.md) is one application.

Keep one publication mechanism. Extend the corpus release and its existing head per scope and purpose to cover the whole installed set. This makes a change of model, facts, indexes and source progress visible together. A reader can finish a query against the previous release. How many named entities should be materialized in a graph file is a separate, measurable question (§7).

## 1. What the branch already provides

Baseline `99ee03343`. Paths and lines refer to that tree. **Exists** means usable for the stated purpose. **Partial** needs adaptation. **Missing** identifies the closest current boundary or planned work. The following sections propose changes.

| Need | State | Evidence and limit |
| --- | --- | --- |
| Model and typed profile definitions | Exists | `src/metamodel/types.ts:113–151`, `src/model-schemas.ts:32–59,170–176`, `src/ontology-profile.ts:330–376`, `src/profile-validate.ts:691–716`. Shape, keys, endpoints and extraction checks. Typed data models and metamodel tags are distinct input forms. |
| Profile and governance pins | Exists | `src/profile-version-index.ts:17–52`, `src/model-governance.ts:28–30,161–182`. Verify exact profile, base and storage declarations. `profiles/reference-standard/v1/profile.yaml:83–85` allows non-file citations. |
| Lineage authority and composition | Exists | `src/lineage-registry/ports.ts:129–162,324–330`, `src/lineage-registry/third-party/contracts.ts:102–136`, `spec/SPEC_ENGRAM_METAMODEL_AND_LINEAGE_REGISTRY.md:522–545`. Version, parent, mapping and composition pins. Public third-party raw bytes have a size limit. |
| Ontology packages and static packs | Partial | `engram-ontologies/package.json:19–34`, `engram-ontologies/registry/catalogue.v1.json:124–142`, `engram-ontologies/attach-pack.mjs:37–72`. Catalogue dependencies, verified base and optional overlay, whole inventory merge. `engram-ontologies/profiles/client-sourcing-fr/0.1.0/profile.yaml:5–37` and `engram-ontologies/VALIDATION.md:3–14` illustrate typed inventories. No live ownership or detach here. |
| Portable graph and incremental inputs | Partial | `spec/SPEC_GRAPH_STORAGE_BACKENDS.md:7–14,74–83`, `src/build.ts:219–227,509`, `src/graph.ts:49–51`, `src/export.ts:306–321,407–409`, `src/detect.ts:984–1056`, `src/watch.ts:838–854`. File deltas and graph rewrite exist. Source cursors and pack-level withdrawal are missing. |
| SQL graph read models | Partial | `src/storage/types.ts:474–483`, `src/storage/sqlite.ts:374–430,757,820,932`, `src/storage/postgres.ts:385–436,1074,1215,1537`. Namespaced projections, windows or neighbours and tombstones. Pair/relation keys lose repeated occurrences. No atomic pack set. |
| SQLite and Postgres memory | Exists | `engram-memory/contracts/index.ts:761–852`, `engram-memory/sqlite.ts:790–796,894`, `engram-memory/postgres.ts:524–530,574`, `engram-memory/store-factory.ts:111–129`, `plan/08-BRANCH_MEMORY_FINALIZATION.md:49–68`. Fenced memory journal and checkpoints have memory-specific admission, outbox and recovery semantics. Keep them for agent memory. |
| Assertions, evidence, edits and time | Partial | `src/corpus/identity.ts:4–13`, `src/corpus/assertion-rows.ts:11–32,68`, `src/corpus/edits.ts:6–11,93–143`, `src/corpus/as-of.ts:105–121`. Reuse occurrence and slot identity, withdrawals and authority cuts. The edit pin is specific to a backend fixture. |
| Revision citations | Partial | `spec/SPEC_CITATIONS.md:66–107`, `src/citations.ts:47–58,134–158,394,559`, `src/citation-validator/source-kind.ts:36–49`. Inline selection, full sidecar and document locators exist. Web revisions and structured statement evidence need their own versioned locator arm. |
| Seal, verify and publish | Exists | `src/corpus/commands-verify.ts:14–66`, `src/corpus/publish.ts:33–64`, `src/storage/corpus-head-write.ts:22–36`, `src/storage/publication-fence.ts:123–148`. Verification and head comparison are separate operations. The Linux fence serializes writers. |
| Conditional rollback and retention | Partial | `src/storage/corpus-head.ts:6–15,24–40`, `src/corpus/publish.ts:45–63`, `src/corpus/leases.ts:131–145`. Reuse head comparison, generations, operation receipts and retirement. Add eligibility checks, durable reachability and space reservations. |
| Generic sources, mutable pack membership and scalable sealing | Missing | `src/corpus/manifest.ts:38–42,55–92` closes the v1 shape around Git inputs and fixed shards. `src/corpus/shards.ts:95–129` sorts tables and buffers shard bytes. `src/corpus/staging.ts:18–34` requires synchronous finalization. `plan/11-BRANCH_GRAPHLM_CORPUS.md:853–859` plans external joins, paging, resume and deltas. |
| Bounded update queue | Partial | `engram-live/scheduler.ts:3–63,130–159,240–275`, `engram-live/factory-local.ts:2254–2272`, `engram-live/generation.ts:689–709`, `plan/09-BRANCH_LIVE_GIT_INDEXING.md:312–314`. Budgets, retries and progress ports exist. Work tokens are Git-scoped and durability is injected. |
| Local and hosted execution | Partial | `src/corpus/commands-verify.ts:14–36`, `src/storage/publication-fence.ts:39–60,123–135`, `spec/SPEC_L3A_GENERIC_MODULE_STORAGE_PORT.md:168–204`. Local commands and file fencing exist. Hosted generation capabilities are specified. No pack worker is supplied. |
| Reader pin, revocation and freshness | Partial | `src/corpus/leases.ts:11–23,39,58–81,122–145`, `src/corpus/eligibility.ts:51–58,81–92,131–160`, `spec/SPEC_ENGRAM_GRAPHLM_CORPUS.md:242–244`. Leases and terminal exclusion exist in process. Durable multi-process retirement, pack status and erasure across restores are missing. |
| Pack screening and erasure | Missing | `src/corpus/eligibility.ts:10–13,60–78` binds revocable inputs to a GraphLM acknowledgement. `engram-memory/logical-backup.ts:529–565` checks a memory restore. Neither covers a pack policy or all copies of its data. |
| Model migration with data | Missing | `src/profile-bundle.ts:992–1036`, `src/metamodel/semver-gate.ts:1620–1632,1797` classify changes. No pack backfill or coordinated activation follows. |
| Placement evidence | Partial | `src/graph-size-guard.ts:15–36` gives a hard limit. `engram-ontologies/VALIDATION.md:3–14` records structural validation and `plan/11-BRANCH_GRAPHLM_CORPUS.md:856` proposes a corpus scale run. Neither compares pack placements. |

## 2. Release contract

Use the existing catalogue to discover a model and optional content. An installed pack declares a publisher-qualified stable name and a revision of its definition. A release locks the following inputs. Reject unknown contract versions, ambiguous coordinates and the same immutable coordinate with different content.

| Binding | Required content |
| --- | --- |
| Model | Namespace, model ID, edition, content digest, exact profile reference and digest, core and composed pins, mapping and validator versions and digests. Verify publisher authority separately. |
| Pack | Stable ID, definition version and digest, scope, purpose, selectors, languages, allowed fields and boundaries, policy and rights pins, freshness objective, retention and resource ceilings. |
| Sources | Per authority, the adapter pin, declared input, immutable revision or complete change interval, revision ordering, coverage, cursor, source time if known, actual observation time and reconciliation time in UTC. |
| Dependencies | Required and selected optional pack IDs with exact content digests, allowed scope and model pins. Resolve transitively in dependency order. Refuse cycles, divergent pins, missing requirements and incompatible grants. |
| Contents | Roots of memberships, observations, assertions, evidence links, citations, withdrawals, resolver and validation results. Bind sorted file or page descriptors, row counts, lengths and digests. Bind derived indexes to their exact source roots. |

Extend the corpus manifest with a separately versioned closed profile. Preserve v1 unchanged. Reuse strict intake and `digestFor` with distinct versioned domains. Stream the canonical bytes in primary-key order. Identical logical rows must hash identically across batching and spill boundaries. A pack digest covers its descriptor, dependency pins and logical roots. A release binds the ordered pack digests, model pins, authority cuts, permitted parent and physical catalogue. Verification and publication receipts bind that result from outside the digest. Fetch time belongs to the immutable observation. Retry of acknowledged work preserves it. The corpus head alone assigns the publication generation.

Use the existing corpus tables and assertion/evidence links. Add pack ownership to the release projection. Keep the portable workspace graph canonical for its existing scope. A pack projection is explicitly selected and versioned separately from workspace rebuilds. SQL is an optional, reproducible read projection of the release. Neither a graph mirror nor the memory journal commits pack progress.

### Shared identity and removal

- An observed key is `(authority, native ID)`. Canonicalize through a release-pinned resolver. Cross-authority equivalence needs explicit reviewed evidence. Labels and matching external IDs cannot merge records. Preserve the permitted original key, revision and redirect chain. A loop, missing destination or exceeded hop bound suspends the join.
- Each pack owns admissions, supports and citations independently. Key membership by pack and canonical ID, support ownership by pack and assertion ID, and evidence ownership by pack and evidence ID within a release. Share identical permitted bytes only within the same access and erasure boundary. Each local edge needs **both endpoints admitted by its owner** at this cut. An owner may reference an exact dependency's bytes after its own validation and admission. Missing endpoints yield a permitted boundary reason or a protected omission.
- Require exact common core and resolver pins. Apply §3 before projecting any pack or common view. Expose only fields permitted by the requesting view and originating pack. Preserve distinct evidence for coincident facts. For an incompatible classification withhold the contested node and dependent joins pending a pinned decision.
- For a merge, resolve and revalidate the survivor for every owner. For a split, keep distinct keys and inspect each incoming assertion. Move it only on an updated target or an explicit reviewed assignment tied to the affected revisions. Suspend ambiguous links. Never redirect every incoming edge to one successor.
- Detach through publication. Refuse while a required dependent remains unless the same change removes or rebinds it. Revalidate optional dependents without the detached content. Release only that pack's memberships and supports. Keep other owners' eligible evidence and the source withdrawal history. Reclaim unreachable bytes after §4 retention. Erasure takes precedence.

### Observations and citations

A support binds subject, predicate, typed object, scope qualifiers, rank or source status, occurrence key, authority, revision, source and retrieval times, mapping pin and ordered evidence links. Reuse corpus fact, assertion and slot keys. Include the revision in the source reference. Generalize the edit template pin and derive single-valued slots from the exact model and qualifying scope. Order occurrences independently of graph pairs. For repeated tracks retain each occurrence in corpus rows and expose its key on traversal, even if one graph edge summarizes the pair.

A citation identifies authority, document or item, revision, locator, language where applicable, retrieval time, applicable licence and attribution. Validate the join and revision independently of inline citation selection. Deduplication must distinguish revisions. A source with no external locator can still support a statement **observed at that source**. Mark the absence of independent sourcing.

For Wikidata use `wd:Q…` and the statement GUID with uppercase item prefix and lowercase UUID, scoped to a revision. Keep mainsnak kind, datatype, original value details, allowed qualifiers and references in order and permitted reference hashes. Preserve time precision, calendar and uncertainty including P813, and quantity units and bounds. P248 or P854 identifies a source. Wikimedia-only locators and P143 alone indicate Wikimedia provenance. P813 alone is source-less. A locator does not establish credibility. Record permitted exclusions and withhold claims whose material scope was lost.

For [Wikipedia revisions](https://www.mediawiki.org/wiki/API:Revisions), verify edition, language, page ID, revision ID, title at revision, revision time, permanent link and history URL. A sitelink is a discovery hint. Check redirects and new titles separately. A timeout marks verification pending. Confirmed suppression withdraws the citation. A page revision and a Wikidata item revision are independent.

## 3. Asynchronous ingestion and precedence

A job moves from **planned** through **queued**, **staging**, **verified** and **published**. It can pause, retry, fail or be superseded. Persist progress in corpus staging through the scheduler's durability ports. Reuse the planned paging and checkpoint work in plan/11 D04–D06 and the edit path in E03. Generalize the scheduler's scope and token binding without manufacturing Git worktrees. Every source, pack, policy and model refresh uses this queue.

Keep one durable scheduler control record per head beside the job receipts. Use the durable write primitive in §1 under the existing head fence. Each worker transition checks the current claim, expiry, epoch, target pins and previous control revision before replacing the record. It points to immutable pages of pending work, completed receipts and confirmed revision floors. Sync referenced pages first. A single replacement commits the new queue state and progress together. A crash leaves the previous or the next checkpoint. Only the release head makes content readable.

1. **Declare the cut.** Record base head, desired model and policy pins, source authority and incarnation, partition, selectors, opaque continuation, ordering contract, deletion semantics and reconciliation schedule. Pin an immutable snapshot or a finite end watermark. Distinguish source position from corpus UInt64 system cursor. Bind the opaque position to the latter in the release. Never compare cursors across authorities.
2. **Find changes.** For versioned files use the existing manifest diff plus content digests and a complete inventory. For a database use a consistent snapshot and changes from its matching log position. For a feed, overlap polls, deduplicate and periodically reconcile known keys and selection scope. [RecentChanges](https://www.mediawiki.org/wiki/API:RecentChanges) and search results are hints. Confirm native revisions, redirects, ranks, references and removals. A timeout, truncated response or missed search hit cannot delete anything.
3. **Admit work.** Scope a work ID to the source incarnation, base, pins, partition and interval or page. Bind a digest of the permitted input descriptor. Commit the work and the next discovery position together before following it. Queue replayable non-identifying ranges for screened sources. Lease a bounded batch with a writer epoch. Identical redelivery returns its receipt. A reused key with different bytes stops the job for reconciliation.
4. **Stage.** Reserve memory, disk and queue credit before reading. Limit rows, decoded and encoded bytes, concurrent tasks, duration and attempts. Stream parse, screen under §6, sort bounded runs, spill permitted data, merge by key and checkpoint verified page digests. Page incoming links and ownership indexes, even for a single large hub. Bound merge fan-in, validation, hashing and index writes too. Share unchanged immutable pages. Split batches at record boundaries. If one record cannot be streamed within limits, pause with an aggregate size diagnostic. Never silently drop rich records. Stop discovery at the queue high watermark, keep draining, and resume below the low watermark. Release queue credits on durable staging. Account for disk separately.
5. **Recover.** Advance the contiguous frontier only over acknowledged pages, retaining receipts beyond any gap. Verify checkpoint bindings and page hashes on resume. Replay holes and discard unreferenced partial files. A bad checkpoint forces replay from the published cut. Persist attempts before dispatch and retry deadlines before sleeping. Use bounded exponential backoff with jitter. Park until a longer source retry deadline even if the scheduler timer caps earlier. Park exhausted, malformed or unauthorized work for explicit repair. Unaffected partitions may finish staging. A required gap blocks the switch. Only declared policy exclusions or boundaries count as completed dispositions. Expose stalls and keep the old release.
6. **Close the cut.** Verify every partition through its declared end. Recompute coverage from the plan, including deletions and permitted exclusions. Check source continuity, ownership, typed endpoints, evidence, digests, rights and dependencies. Rebuild affected indexes and cross-pack joins. Publish only the verified closure via §4. Only the published release advances the reader-visible cursor.

**Coverage limits.** Capture a starting feed position before a long scan and replay through a fixed end, including overlap. Carry later events to the next job. If a live service cannot provide historical reads at the cut, pin the actual native revision vector for a declared finite inventory and show the scan interval. Do not claim a simultaneous source snapshot or complete discovery from a capped query. If the contract requires either guarantee, refuse that input. A late notice behind the cursor triggers a new reconciliation at the current frontier. A missed notice must still be found by the scheduled sweep.

### Newest observation wins, including a withdrawal

Order confirmed observations for each authority and native key by **source revision** before filtering by eligibility, facet, rank or pack. Compare within the same source incarnation and field scope. Arrival and valid times never decide precedence. Equal revision and equal source content deduplicate. An equal revision with differing source content, expired history or reset token stops incremental publication. Require a fresh authenticated complete inventory and explicit reconciliation of the old keys before admitting a new incarnation. Fence off all old continuations and receipts. For sources without revision order compare complete, sequential snapshots under an exclusive capture claim. Never sort opaque tokens.

A complete replacement retires all previous supports in its scope, including omitted fields. Apply a patch only to its exact predecessor. Fetch the full record on a gap. A confirmed deletion closes all its supports and rechecks incoming joins. A confirmed departure from a selector removes that membership only. For a deletion without a record revision use the authoritative deletion log position or complete snapshot boundary. A restored record must be proven later in the same ordering.

Propagate changes to every affected pack, including stale members. Revalidate a shared key at the newest revision or withhold its stale projections. Never splice fields from different revisions. A narrower response leaves unobserved fields unverified at that revision. Independent authorities keep separate supports and disagreements.

Record each confirmed maximum and its withdrawal status with the batch receipt before acknowledging it. Keep the floor through job replacement, compaction, detach and rollback. If per-key state is forbidden use §6's scope barrier. Verify against the union of the serving release and pending floors. Bind that index root to the verification result and compare it again at publication. A changed root requires revalidation. Only hints can wait for the next cut without this check. Lost floor state requires current authoritative reconciliation before another switch.

A revision that retracts a claim outranks an older positive claim even if the newer record yields no eligible row. For instance, revision 200 removing the proof required by a policy defeats revision 100 in every pack using that proof. Revoke unsafe outputs under §6. An old pack cannot supply a fallback. Distinguish explicit `novalue`, unknown `somevalue`, absent in a complete observation, unavailable input and policy withholding. Never expose an identifying reason for a protected omission.

## 4. One atomic switch

**Execution.** A local process can run to a time or work limit, stop and resume on explicit invocation or a scheduled wake-up. Nothing must stay resident. Sleep and offline periods increase the reported lag. Use the existing Linux head fence on a supported local filesystem. Refuse publication where durable rename, directory sync or fencing is unavailable. Hosted execution adds authenticated schedules, durable worker claims, tenant quotas, monitoring, backup control and distributed fencing. A shared transactional authority must provide the same conditional head, receipt and lease semantics across hosts. A host-local ticket cannot coordinate several machines. See [storage capabilities](SPEC_L3A_GENERIC_MODULE_STORAGE_PORT.md#3-profiles-and-capability-negotiation).

**Prepare out of view.** Under the short head fence grant one coordinator per head a renewable claim and increasing epoch. Another invocation joins or waits. Takeover after expiry increments the epoch, so even a resumed former owner cannot checkpoint, seal or publish. Run network, sorting and validation work outside the fence. Use private paths per attempt. Sync immutable pages, catalogue and directories including the parent after the final rename. Reserve synchronous `stageSealedRelease` for the final seal. Verify existing bytes before reusing an immutable path.

A graph file, citation sidecar and SQL projection, when selected, bind to the same source roots. For SQL extend the existing store with bounded batch writes to a private namespace. Commit all pages, counts and a completion digest there before publication. A crash can strand an unused namespace. Resolve the namespace through the release. Never maintain an independent SQL “current” pointer.

**Commit.** Extend `publish` at its existing fence. Reserve the pack head's purpose so generic unverified manifests cannot use it. Bind the expected release ID **and generation**, operation ID and manifest bytes to the verification result. Recheck the writer, target, policy and source epochs, the exact verified root and its eligibility under the fence. A new confirmed withdrawal invalidates any pending candidate that would miss it. A conflict requires a new plan against the winner with a fresh operation ID.

The existing request → head → receipt sequence makes replacement of the head the sole visibility change, including source cursors. Persist the operation ID before the first attempt. Synchronize each step before the next. On a write error after rename, completion is uncertain. Reopen under the fence and finish synchronization before acknowledging or serving that head.

| Stop or failure | Recovery under the same protocol |
| --- | --- |
| Before durable plan or discovery checkpoint | Start from the active release or previous checkpoint. Refetch the unacknowledged range. |
| During parse, spill or page acknowledgement | Ignore temporary bytes. Verify completed pages and replay any uncommitted work. |
| After seal or SQL completion, before request | Old head remains. Verify the staged root and all epochs again or reclaim it. |
| After durable request, before head | Request alone grants no visibility. Retry the same intent only if still valid and expected head unchanged. |
| Around head replacement or before receipt | Reopen to either intact head. Match operation, generation, release and payload against the pending request. Repair a committed receipt **before** another writer can overwrite the request. Refuse inconsistent metadata. |
| After receipt, before acknowledgement or cleanup | Return the stored receipt on exact replay, even after another publication. Reused operation with different payload conflicts. Resume cleanup independently. |

Only a never-initialized scope accepts an absent head. A lost or corrupt active root requires verified recovery. Keep successful operation receipts separate from expiring batch checkpoints. Return historical outcomes before testing a new claim. Erased operations in a retired authorization epoch always return unavailable. A receipt never grants read access.

**Read.** Extend `openPinned` to resolve the head and register the lease together under the fence. Persist shared expiry and revocation state across processes. A read pins the full model, release, pack set, policy and field view, valid time and authority cuts. Bind every page, traversal, citation, continuation and cache entry to that handle. Expired or revoked handles cannot renew. If a projection is missing or incomplete, fall back only to the same verified release or return unavailable. Release the publication fence before traversal.

**Report freshness.** Return the generation and release digest, actual model and pack pins, permitted per-source coverage position and time, last successful reconciliation, observation time and lag against the declared objective. A protected cursor can be represented by its corpus sequence. Mark lag unknown if the source clock or frontier is unavailable. Report age as current, stale or unknown independently of job status (idle, refreshing, paused, failed or migration pending), target edition, backlog and last safe diagnostic. A failed poll never refreshes the observation time.

**Retain and roll back.** Declare a retention interval, rollback depth, maximum lease lifetime and byte ceiling before installation. Reserve space for live, retained and staged pages, indexes, spill, receipts, journal growth and an emergency control write. Check remaining headroom before each allocation. Pause on exhaustion. Never overwrite the active generation to make room.

After expiry and lease drainage, exclude a retired root from new opens under the fence. Trace live, retained, leased, pending and staging roots outside the fence. Recheck the root set and reserve each bounded deletion batch under the fence. Restart on change. Prevent reuse while deletion is pending. Interrupted reclamation resumes idempotently.

Rollback is a new conditional publication at a higher generation. Verify the retained closure against **current** policy, model availability, revocations and the latest confirmed source revisions. Reuse it directly only if still eligible. Otherwise reproject current facts and withdrawals under the retained model or refuse rollback. Never move the authority frontier backwards. Discard incompatible job checkpoints. A historical read of an eligible old cut must show its own date and never becomes current by accident.

## 5. Evolving a model

Registration makes a model available. Activation is a separate release decision. Pin the authored profile, versioned mapping, dependencies and any transformation independently. Respect the profile format's own version grammar. A new catalogue edition cannot reuse a changed profile under the same immutable pin.

| Change | Asynchronous work | Reader contract |
| --- | --- | --- |
| Compatible, such as an optional field with unchanged semantics | Run profile compatibility and applicable metamodel gates. Diff mapping and constraints as well. Revalidate each affected pack, reusing unchanged partitions only with a proof that the changed rules cannot touch them. | Show the old model with its validated packs and the desired edition pending until the entire dependent set passes. |
| Breaking or uncertain, such as a new key, narrowed enum, changed class meaning or required field | Require a pinned transformation or authoritative re-extraction. Rebuild identities, assertions, mappings, references and indexes in dependency order. Reconcile incoming links and check counts, losses and conflicts. A failed or ambiguous conversion blocks activation. | Old compatible reads continue. Requests requiring the new edition return pending or failed. Never reinterpret old rows under a new model. |
| Large model with no packs | Queue changed type, vocabulary, constraint and mapping partitions from a versioned model source. Invalidate transitive dependents, check global uniqueness, reference closure, cycles and compatibility. Seal the new model with an empty pack list. | Bind the whole definition at open. A partial vocabulary or failed migration cannot replace the previous model. |

Use bounded work for model parsing and validation too. Pin and verify dependency-ordered modules, spill sorted symbol and reverse-reference indexes and validate cross-module constraints in passes. Keep small profiles on the native path. Where an input exceeds an existing profile or registry limit, require valid pinned modules or an explicit format extension with equivalent checks. Never split bytes arbitrarily to bypass admission.

Changing the desired target increments its durable epoch under the same fence. A job built against an older target cannot switch after that point. Carry forward only verified input pages with identical source, scope and policy bindings. Preserve confirmed withdrawals when discarding a candidate. Redo affected mappings and validation. Freeze a finite source cut for migration, queue newer notices and catch up from that cut. If a migration stalls, allow a regular refresh under the still-active model with the current target epoch, then rebase the migration. A new prohibition always preempts migration.

## 6. People, rights and withdrawal

Each pack must declare a versioned policy, field allowlist, permitted use, distribution and screening authority. No option is selected here. If policies differ, enforce the intersection for shared output. Separate inaccessible views. A grant in one pack cannot widen another's view.

| Option | Required decision and evidence | Effect |
| --- | --- | --- |
| Public professional role only | Define eligible public roles, approved professional sources and minimum public name, role, credit and citation fields. Verify role and source for every disclosure. Exclude private details, unrelated affiliations and unverified inference. | Allows qualifying contemporary credits. Requires review of processing, objections and corrections. |
| Deceased only | Require the evidence procedure below, a pinned approved source list and a reviewer for exceptions. Unknown or disputed status is treated as living. | Many contemporary credits disappear. Historical works may still have modern performers. Measure composer and performer coverage separately. |
| No person | Admit no individual or identifying reference, including indirect references. Verify that surviving group and work fields can stand alone. | Enables structural queries with fewer credits and memberships. Some titles or entire records may be lost. |

**Evidence for the deceased-only option.** Require a non-deprecated past death date and a closed, versioned register of approved independent sources. Each entry pins an authority, locator pattern, permitted fields, verification method and evidence version. For Wikidata require P570 backed by an approved P248 ID or normalized P854 origin and permitted path. Verify the cited record for the same subject and date. P813 alone, P143 alone and Wikimedia-only evidence fail. Reject unresolved disputes or contrary evidence regardless of rank. Require a comparable calendar, an upper death bound before the observation date and, if P569 is present, the latest possible birth no later than the earliest possible death. P569/P570 are screening evidence only. An absent register admits nobody under this option. An exception requires a reviewed rule change and rescreening.

**Screen before persistence.** Apply the policy in memory to every route, including P86/P175 credits, P463 and inverse P527 membership, redirects, group labels, aliases, titles, qualifiers including P1310/P2868, references, URLs, citation titles and permalinks. Inspect retained fields together. Remove a field only if meaning survives and disclosure is excluded. Otherwise withhold the enclosing record and dependent joins. Reject unreviewed free text where safety cannot be established. Persist no refused identifier, GUID, hash, response, diagnostic, queue payload or replay seed. Replace identifying continuation tokens with replayable non-identifying ranges. If safe replay is impossible, require a screened input upstream.

Independently re-evaluate sampled personal decisions in memory before discarding inputs. Audit retained non-personal boundaries separately. The protected generation summary contains only aggregate counts of inspected individual credits, projected individual credits, omitted individual credits, group credits, unresolved targets, omitted memberships, agreements and discrepancies. Separate composer and performer counts where safe. Suppress identifying small cells, their complements and revealing differences across releases. Never report per-work omissions. Count each source occurrence once per owner and cut regardless of retries. Credit coverage divides projected by inspected individual credits. Exclude groups, untyped targets and memberships. An empty denominator is inconclusive.

### Erasure overrides access and retention

1. **Deny first.** Extend the existing `eligibility.ts` scope ledger and dependent-state acknowledgement to pack readers. Ordinary corrections preserve dated historical pins. A rights withdrawal or loss of required permission is terminal for the affected supports. Serialize the durable denial and final disclosure authorization on the same scope authority. Register it before acknowledging the observation or advancing any checkpoint. Invalidate affected leases, staged grants, unissued results, caches and restores across every affected pack and purpose. Never serve a partially redacted generation. Refuse the affected read until an eligible complete view exists.
2. **Protect recovery.** If storing a key, hash or release reference could identify the subject, revoke the whole affected scope by increasing its non-identifying authorization epoch. Keep only a positive list of surviving eligible roots outside restorable content. A backup cannot restore its own grants. Missing or stale authority denies open, replay and restore. Persist a pending cleanup state first. An interruption leaves the denial in force.
3. **Rebuild through §4.** Rescreen the current source under the new epoch. If the source can still redeliver forbidden material that cannot be recognized without retaining an identifier, suspend it until the supplier proves suppression or a safe replacement is available. Republish even unchanged dependent packs whose old roots reveal the subject. Break any identifying parent reference and preserve the increasing head generation. Never reuse a terminally withdrawn support ID.
4. **Verify destruction.** Include old generations, redirect tables, discovery frames, replay logs, checkpoints, temporary runs, identifying receipts and audits, indexes, caches, exports, rollback copies, database journals and backups. Drain or fence old workers and verify that no late output survives. Destroy recoverable bytes or their isolated encryption keys. Keep only non-identifying completion status. Refuse configurations that cannot enforce required destruction. Assign responsibility for previously distributed copies separately.

**Licences.** Pin terms, attribution and reuse permission per source, citation and export. [Wikidata structured data](https://www.wikidata.org/wiki/Wikidata:Licensing) is CC0. For music consider French and English Wikipedia links and attribution metadata only. Keep article text separate. For authorized CC BY-SA 4.0 text, credit contributors, link the licence, identify changes and share adaptations on compatible terms. Imported passages may differ. Exclude lyrics, quotations and media without separate clearance. See [Wikimedia terms, section 7](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use). Have the owner review controller responsibilities, lawful basis including screening, minimization, notice, retention, post-mortem rules, rights requests and distribution in applicable jurisdictions before collection.

## 7. Which entities should be materialized?

**Decision supported today.** Keep named entities out of the ontology at every size. A full ten-million-node projection cannot fit the current graph file. Keep large packs separately addressable through the corpus. Make full graph expansion opt-in only for sizes that pass the comparison below. There is no timing evidence yet for choosing a smaller crossover or for preferring remote lookup to a local index.

The reader checks the file size then parses the whole JSON (`src/serve.ts:134–138`). The writer constructs the full string before checking it (`src/export.ts:407–409`). The limit is 512 MiB, or 536,870,912 bytes (`src/graph-size-guard.ts:15–16,27–36`). Preflight size before allocating the graph.

A local byte count on 2026-12-27 gives a conservative floor. The writer emits `id`, `community` and `community_name` at a minimum (`src/export.ts:306–313`, `src/graph-json-serialization.ts:30–36,45–47`). Count just the indented object in the root nodes array, with empty strings for ID and name, a single-digit community, two-space formatting and LF. That deliberately undersized row is 76 UTF-8 bytes excluding its trailing newline. Even ignoring separators, labels, edges and signature, 10,000,000 × 76 = 760,000,000 bytes. Below this rejection bound a streaming sizing pass must include all fields and the topology signature. Passing the size guard alone establishes no memory or latency guarantee.

### Comparison to run

| Projection | 10,000 entities | 100,000 | 1,000,000 | 10,000,000 |
| --- | --- | --- | --- | --- |
| A · Entities in the current graph file | to measure | to measure | to measure | Refused by size bound |
| B · Separate local corpus with existing SQLite GraphStore index | to measure | to measure | to measure | to measure |
| C · Resolve on demand from an immutable source snapshot | to measure | to measure | to measure | to measure |

Each cell covers **cold load, peak memory, query latency, update time and disk**. Record preflight refusals at any size, with actual limiting bytes. Never disable the guard.

- **A** materializes the full entity graph in the release's private `graph.json`. Include its evidence sidecar and the cost of rewriting it on refresh.
- **B** keeps the workspace graph small. Reuse the corpus pages and extend the SQLite projection for bounded windows, keyed lookup and paged supports. Avoid building a whole Graphology graph before the SQL push.
- **C** keeps verified membership, revision and evidence commitments locally with a bounded cache. It requires a permitted, immutable, version-addressable source snapshot. Validate coverage and conformance at preparation, streaming once if necessary. Charge that work and remote storage separately. Fetch exact revisions and verify bytes before use. A live “latest” endpoint is ineligible. A disconnected cache miss returns unavailable.

1. Freeze a generator, seed, hardware, filesystem, runtime and budgets on the target laptop. Use nested, identical synthetic releases for all paths with multilingual labels, scoped facts, citations, repeated tracks, high-degree nodes, shared keys and heavy records. Publish the input digests and row, degree, evidence and serialized size distributions. Use a controlled local source and replay recorded network conditions including delay, outage and cache eviction. Keep permission checks and answer completeness equivalent.
2. Freeze the query order, repetitions, concurrency, page limits, edit stream and poll cadence before timing. Include positive and negative ID lookups, neighbour pages, reverse credits, track order and citation resolution for common and rare keys. Compare ordered answers and evidence digests with an independently generated oracle for every cut. Alternate run order. Record cache state, cold and warm medians and p95 by class, including timeouts. Repeat with concurrent reads and one updater.
3. Measure launch to first verified answer, peak resident bytes across readers and updater, per-query latency, elapsed detection-to-visible time for the same sparse edits, deletions and full replacement, and steady and peak local disk including staging, retained roots, caches, journal and indexes. Report build, transfer and recovery costs separately. Exercise a crash, a full disk and a model-only vocabulary change. If limits interrupt a run, report affected size bands. Missing rows invalidate the comparison.

**Proposed thresholds.** Establish one control on the same machine using the existing file reader on the 10,000-entity fixture and the same query trace. Use its measured cold and per-class p95 as the interactive limits unless the owner declares different limits before the comparison. Freeze resource reserves and the freshness objective with the trace. Apply the same limits at every size. Absolute values are to measure. Missing inputs make a cell inconclusive.

| Metric | Pass threshold | Action on failure |
| --- | --- | --- |
| Load | Cold p95 ≤ startup limit | Exclude eager loading at this size. |
| Memory | Peak ≤ the smaller of the pack limit and initially available RAM less the foreground reserve, without swap or termination | Reduce page or cache size and remeasure. Exclude if still over. |
| Queries | Every class p95 ≤ its limit even during update, with all required offline answers | Exclude the path for that workload. A remote-only miss fails an offline requirement. |
| Update | Poll delay plus worst preparation and switch ≤ freshness objective, sustained drain rate greater than replay arrival rate | Reduce scope or move preparation to a qualified host. |
| Disk | Peak within the smaller of the pack allocation and available space after reserve. Every graph file within the native limit | Refuse expansion or installation before staging. Never evict leased data to pass. |

Any incorrect answer, mixed generation or forbidden disclosure disqualifies the path. Among passing paths prefer the lowest peak local disk for the required offline mode, breaking ties by worst query p95. Record the largest **tested** passing size per path and workload. If none pass, keep the last complete generation and narrow the pack or test hosted execution. Never assume an unmeasured size is safe.

## 8. Build lots

These are proposed increments. Each ceiling counts changed non-test lines including wiring. Split before exceeding it. Write each failing case first and compare with independently prepared expected records or receipts. Extend the existing plan/11 work where indicated. Keep new paths on synthetic fixtures until their publication, policy and recovery gates pass.

| Lot | Ceiling | Deliverable and discriminating test |
| --- | ---: | --- |
| 01 | 90 | Standalone offline model-pin check on a supplied pack declaration and local profile using `buildProfileVersionIndex`. Resolve a matching edition and reject an altered profile at the same coordinate or an ambiguous base. Useful before any updater exists. |
| 02 | 120 | Closed pack manifest and canonical digest. Reordering unordered membership rows preserves the digest. Altering a source revision changes it. Dropping a policy invalidates the seal. |
| 03 | 110 | Dependency closure. Reject a cycle, absent parent and divergent core digest. Removing an optional dependency must leave a valid closure. |
| 04 | 130 | Membership and detach. Two owners share a node. Removing one preserves exactly the other's supports. An edge with only the other owner's target must fail. |
| 05 | 130 | Source order and withdrawal. Replay 200 withdrawing 100, then deliver 100 again. Expect zero current supports. Reject equal revision with different bytes. |
| 06 | 120 | Resolver. Merge two keys into exactly one survivor. Split with one proven reassignment and one ambiguous join. Expect exactly one moved and one suspended. |
| 07 | 120 | Revision locators and evidence join. Distinguish two article revisions with the same title. A retrieval date alone never supplies a source. |
| 08 | 140 | Adapt scheduler claims and quotas. A superseded worker cannot checkpoint. Saturated byte credit must stop reads until capacity returns. |
| 09 | 130 | Durable discovery and retries. Interrupt between enqueue and acknowledgement. Reopen with no missed page, no duplicate result and preserved retry deadline. |
| 10 | 140 | File snapshot adapter. A partial scan keeps the old cut. A complete scan with a missing key closes its supports. |
| 10a | 130 | Feed reconciliation. Deliver a late correction behind the saved position. Verify the updated support after an overlap sweep and force full reconciliation on a reset token. |
| 10b | 120 | Database snapshot binding. Change a row during the scan. Replay from the snapshot position must expose exactly the final version, including a deletion. |
| 11 | 140 | D04 bounded joins. A reference to the last partition resolves within the cap. A missing target fails independently checked closure. |
| 12 | 140 | D05 paged catalogue. Vary batch boundaries without changing logical identity. Tamper with a page and require verification failure. |
| 13 | 130 | D06 checkpoint. Stop after a page write and before its receipt. Resume to the same root as uninterrupted processing. |
| 14 | 145 | E03 ordered deltas. A patch missing its predecessor forces refetch. A late edit behind a feed gap survives reconciliation. |
| 15 | 130 | Release verification and seal. Reseal around an omitted required interval and require refusal with the old head intact. |
| 16 | 140 | Fenced switch. Race two writers. Only one advances. Kill after the head write and recover the same receipt without a second advance. |
| 16a | 110 | Process recovery. Inject a stop at each §4 boundary and a directory sync failure. Reopen to exactly the old or new full digest and matching cursor. |
| 17 | 130 | Shared leases and freshness. Hold a reader across publication and retirement in another process. It sees one complete old result with old timestamps or explicit expiry. |
| 18 | 120 | Retention and rollback. Refuse a stale restore containing a withdrawal. A safe rollback advances generation and preserves its actual cut. |
| 18a | 110 | Reclamation. Add a lease while tracing and crash during deletion. Keep the leased page, collect the orphan once and refuse renewal after expiry. |
| 19 | 125 | Model revalidation. An additive change activates only after the last pack passes. A target change during validation invalidates the candidate. |
| 20 | 140 | Migration. A renamed key with an unmapped inbound reference blocks activation. A complete transformation preserves the expected joins. |
| 21 | 135 | Model-only refresh. A late cyclic type definition fails the whole update. A corrected release with zero packs replaces the old model. |
| 21a | 125 | Paged model validation. Find a duplicate key and a dangling reference across distant partitions. Compare the published symbol index with the small native profile. |
| 22 | 140 | Policy screening. Exercise each option on direct and inverse membership, credits and an identifying URL. A rejected canary must be absent from persisted outputs. |
| 23 | 120 | Evidence gate. Refuse an unlisted, contested or retrieval-only death source and a conflicting birth interval. Count in-memory reviewer disagreement without retaining the case. |
| 24 | 135 | Durable revocation. Revoke between selection and disclosure in different processes. Expect zero disclosed bytes even after restart. |
| 25 | 135 | Purge and restore. Restore an old backup lacking current authorization. Require refusal even with a valid original receipt. |
| 25a | 120 | Aggregate audit. Duplicate a page and add an untyped target. Counts stay stable on retry and the target stays outside the denominator. A small identifying cell is suppressed. |
| 26 | 110 | Bounded local invocation and status. Stop at the work limit, show backlog against the old cut and resume offline from a sealed input. |
| 27 | 115 | File preflight. An oversized projection stops before full allocation. Two track occurrences survive a pair-edge summary. |
| 28 | 140 | SQLite projection. Lose power after its last batch but before the switch. Readers still resolve only the previous namespace. |
| 29 | 120 | On-demand adapter. A source returning a different revision or digest must fail. A disconnected miss cannot be scored as an absence. |
| 30 | 120 | Benchmark matrix. Deliberately omit a slow class or a failed size. Require an incomplete result and no placement recommendation. |

The following source-specific lots exercise the generic contract with the music model. They remain independent of the placement decision.

| Lot | Ceiling | Deliverable and discriminating test |
| --- | ---: | --- |
| 31 | 120 | Core and music class mapping. Reject unlisted ancestor paths and a dual recording/release classification. An occupation alone creates zero credits. |
| 32 | 130 | Facet evidence. Check both directions of identifier collision against an independent list. A compatible unique capture ID with only P813 carries an unaudited, source-less status. |
| 33 | 130 | Statement mapping. Two GUIDs for one recording yield two occurrences. Conflicting ordinals yield null with a flag. A part relation cannot create a track. |
| 34 | 120 | Source adapter on saved synthetic responses. A truncated item cannot withdraw a fact. A newer complete item missing its old claim must withdraw it across owners. |
| 35 | 105 | Article citation adapter. A sitelink alone and a mismatched page/revision pair both fail. A confirmed suppressed revision disappears from citation results. |
