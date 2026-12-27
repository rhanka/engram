# Engram knowledge packs

Design for review · 2026-12-27

The [ontology](SPEC_ENGRAM_ENCYCLOPEDIC_ONTOLOGY.md) defines the rules. A **knowledge pack** holds entities, assertions and citations that satisfy a named model version. The proposed first delivery supports the model alone or with one pack. Use synthetic inputs and **no personal data**.

Extend the corpus release for one scope and purpose. Its head selects model, knowledge, indexes and source positions together. The workspace graph stays canonical for its own data. Measure placement before building a pack index.

## 1. Inventory at `6b18ed79a`

| Need | State | Branch evidence and boundary |
| --- | --- | --- |
| Type and relation checks | Exists | `src/metamodel/types.ts:113–148`, `src/model-schemas.ts:32–59,160–224`, `src/ontology-profile.ts:330–376,449–470`. Typed profiles and metamodel v1 are separate forms. |
| Exact profile and base pins | Exists | `src/profile-version-index.ts:17–52` checks digests and base chains. `src/model-governance.ts:161–179` checks storage declarations. |
| Lineage registry | Exists | `src/lineage-registry/ports.ts:129–162,324–330` records template, parent, mapping and composition pins. See `spec/SPEC_ENGRAM_METAMODEL_AND_LINEAGE_REGISTRY.md:522–531` for metamodel version rules. |
| Ontology packages | Partial | `engram-ontologies/package.json:19–33`, `engram-ontologies/registry/catalogue.v1.json:124–142`, `engram-ontologies/attach-pack.mjs:37–72`. Static, checked overlay of two whole inventories. No live detach. |
| Incremental graph | Partial | `src/detect.ts:984–1006,1040–1057`, `src/watch.ts:838–855`, `src/build.ts:219–225,509–515`. File changes and graph merge lack source revision order. `spec/SPEC_GRAPH_STORAGE_BACKENDS.md:7–14,74–83` keeps SQL mirrors optional. |
| Graph stores | Partial | `src/storage/sqlite.ts:374–446,757–811`, `src/storage/postgres.ts:418–423,1215–1222,1537–1548`. Scoped nodes, edges and tombstones. A pair and relation share one edge key. SQLite indexes both directions but `pushGraph` buffers graph rows. |
| Agent memory | Exists | `engram-memory/contracts/index.ts:761–785,841–852`, `engram-memory/sqlite.ts:790–796`, `engram-memory/postgres.ts:524–530`, `plan/08-BRANCH_MEMORY_FINALIZATION.md:49–55`. Keep admission and fenced checkpoints specific to memory. |
| Evidence and citations | Partial | `src/corpus/assertion-rows.ts:11–32,110–129`, `src/citations.ts:47–58,394–401,559–567`, `spec/SPEC_CITATIONS.md:66–79`. Occurrences, inline selection and sidecar exist. Add revision locators to the document kinds in `src/citation-validator/source-kind.ts:36–49`. |
| Non-Git pack manifest | Missing | `src/corpus/sources.ts:41–57,71–74` uses Git OIDs and a 32 MiB command buffer. `src/corpus/manifest.ts:55–92` requires inputs, versions and 24 files. `src/corpus/verify-row-assertions.ts:32–37` ties revision validity to one version per source row. |
| Ordered withdrawal | Partial | `src/corpus/edits.ts:6–11,93–143` pins a fixture and rejects an absent row as `unknown-withdrawal`. `src/corpus/as-of.ts:3,105–121` folds authority cuts and imports `engram-memory/dist/index.js`, a build dependency even in isolation. |
| Scheduling | Partial | `engram-live/scheduler.ts:5,53–63,106–117,240–274` uses Git scopes, synchronous progress, a 4 MiB batch ceiling and capped delays without durable retry deadlines. `plan/09-BRANCH_LIVE_GIT_INDEXING.md:312–314` leaves durable compaction to storage. |
| Streaming seal and verification | Partial | `src/corpus/shards.ts:95–129` and `src/corpus/manifest.ts:38–42` sort whole tables. `src/corpus/identity.ts:4–6,20–129` hashes or parses whole values. `src/corpus/commands-verify.ts:21–48` reads shards twice, decodes all rows and indexes joins in RAM via `src/corpus/verify-files.ts:81–97`, `src/corpus/verify-row-tables.ts:71–119` and `src/corpus/verify-row-joins.ts:61–69`. |
| Bounded resume | Missing | `src/corpus/staging.ts:18–34` requires a synchronous callback. Disk joins, paging and restart are planned in `plan/11-BRANCH_GRAPHLM_CORPUS.md:853–855` (D04–D06). |
| Conditional publication | Exists | `src/corpus/publish.ts:43–64` compares release ID and generation, writes request, head and receipt. The asynchronous fence requires a head path and Linux process identity (`src/storage/publication-fence.ts:29–35,95–116,123–148`). |
| Durable opens and revocation | Partial | `src/storage/corpus-head-write.ts:18–36` can fail after rename. `src/storage/corpus-head.ts:24–40` syncs visible receipts. `src/corpus/leases.ts:18–23,48–69,131–145` opens the head alone with in-process leases and a wall clock by default. `src/corpus/eligibility.ts:51–78,146–160` has an in-process ledger and GraphLM acknowledgement. |
| Coordinated model change | Missing | `src/ontology-profile.ts:693–725` normalizes a whole profile. `src/profile-bundle.ts:992–1036` compares whole bundles and `src/metamodel/semver-gate.ts:1620–1634` classifies document pairs. Pack migration and model-only activation need a release contract. |
| Pack policy and hosted operation | Missing | `src/corpus/eligibility.ts:10–14,51–58` and memory restore checks in `engram-memory/logical-backup.ts:529–538` do not cover all copies. `spec/SPEC_L3A_GENERIC_MODULE_STORAGE_PORT.md:168–179,196–204` describes capabilities for other modules. |
| Placement evidence | Partial | `src/graph-size-guard.ts:15–36` sets a file limit. The corpus scale exercise in `plan/11-BRANCH_GRAPHLM_CORPUS.md:856` measures a different workload. |

## 2. Benchmark before construction (lot 1)

Run the standalone benchmark with Node 22.22.1, one size at a time.

~~~sh
export TMPDIR=.tmp/tmpdir
export BENCH_COMMIT="$(git rev-parse HEAD)"
mkdir -p "$TMPDIR" .tmp/bench
flock -F /home/antoinefa/src/engram/.tmp/test.lock node tests/knowledge-bench.mjs --size 10000 > .tmp/bench/10000.jsonl
~~~

Repeat manually for 100000, 1000000 and, when disk permits, 10000000. The script uses the standard library and an existing SQLite driver. It checks the SHA-256 digests of graph.ts, graph-json-serialization.ts, export.ts, serve.ts, storage/sqlite.ts and graph-size-guard.ts before starting. Log the source commit, script digest, CPU, kernel, filesystem, power profile, Node, SQLite, driver and host load. Reuse an existing driver read-only through NODE_PATH if the worktree lacks it. The inventory is synthetic.

### Inventory and locality

- Number slots from zero as s: plus eight decimal digits. Each block of ten contains a release group, recording, composition, musical group and six genres. The release group has two includesTrack occurrences for the same recording. Position is 01 or 02 and occurrence ID is the source ID, a colon and the position. The recording links to its composition and to the first musical group on its logical 1,000-slot page. Each hub receives 100 credits.
- Keep that topology in both layouts. The near layout stores a block and its hub on the same page. The spread layout shifts each slot to a page by floor(page count × slot offset within the block / 10), wrapping at the end. In the spread layout recordings, release groups, compositions and hubs are fetched from distant pages. Use spread for the decision and report near as the optimistic case.
- Use 128-byte ASCII slots, tab-separated and space-padded before the final LF. Fields are ID, type, item revision, French label, English label, citation, composition ID, group ID, recording ID and two positions. Labels are fr-<id>-<revision> and en-<id>-<revision>. Citations are doc/<id>/<revision>. Unused fields are empty. A blank slot is absent. SHA-256 each page and hash the concatenated raw page digests in order. Log each inventory root, populated count and byte length.
- Cut 1 has revision 1 everywhere. Cut 2 changes offsets 0–8 of every page to revision 2 and removes offset 9. Cut 3 restores every slot at revision 3. Generate all three complete inventories before measuring. Verify offset 9 on every page during preparation, outside lookup timing and without individual simulated network waits. Derive expected answers separately from slot arithmetic. Count all three inventories in peak disk.

| Path | Preparation and reads |
| --- | --- |
| A · Graph file | Write the engram-graph/2 envelope with directed links, sorted pair edges, topology signature, null communities and two-space UTF-8 JSON. Store both labels, type, revision and citation offset on nodes. Carry track positions and occurrence IDs in evidence_observations. Check the node lower bound first and count all serialized bytes, including the escaped signature, before writing. Refuse above the smaller of 536,870,912 bytes and the V8 string limit. The 76-byte minimum node alone rules out 10 million slots. Sync the file and its directory. On startup and after preparation, stat, read and parse the whole file and construct ID and adjacency maps. |
| B · Local SQLite | Freeze better-sqlite3 when available or use node:sqlite. Load the exact SQLite graph schema and indexes with WAL, FULL sync and foreign keys enabled. Load a private city_slug per cut via prepared statements and record both 1,000-slot and 50,000-slot transactions. Store both occurrences in track_occurrences with a key on slug, source ID and occurrence ID. Write graph_meta last and checkpoint. Bind the slug on every query. Order outgoing links by relation and target. Read the second credit page of 20 via a source-ID cursor and read tracks by position and occurrence ID. The existing inbound index covers slug and target. It lacks a relation and source suffix. |
| C · On demand | The supervisor serves an immutable root on loopback HTTP with a 50 ms simulated delay per response and unlimited local transfer bandwidth. Send the page digest list as JSON and stream the inventory or one raw page as binary. Validate the digest list against the pinned root. Verify every streamed page in preparation and discard the payload. Verify each page fetched for reads and retain up to eight pages per open root in a least-recently-used cache. Reject out-of-range slot N locally. A page miss while disconnected returns unavailable. |

A and B verify the pinned inventory and each page during preparation. For citations, both read by stored offset and verify the page digest again. A and B persist their projections. C has no persistent client projection, so its update time measures a different durability level.

### Execution and decision

1. Use a supervisor and one child process at a time, with one preparation worker thread when needed. For each layout rotate the three trials A/B/C, B/C/A, C/A/B. Prepare cut 1 in a separate child. Time five fresh starts per trial from spawn through the verified recording in slot 1. Leave OS caches intact. Keep the fifth child for the traces.
2. Run one serial reader. Reset x to 27122026 for each 100-round trace. Before selecting the block, set x to (1664525x + 1013904223) mod 2³² and then use x mod (N/10). Each round reads the recording, absent slot N, outgoing recording links, the second page of hub credits, ordered track occurrences and the composition citation. Verify the answer against the cut pinned by the request. Measure each lookup class separately and report complete round latency at rest.
3. Run a trace at rest on each cut. For each refresh, start one private preparation and loop the trace until preparation finishes, the active root switches and the first verified answer from the new cut returns. Then run one complete post-switch trace. The graph-file path loads the new cut via the same stat, read, parse and map construction used at startup. Requests already in progress keep their original root. Include scheduling delay and fail a lookup beyond two seconds. Cap refresh preparation at 14 minutes.
4. Repeat the trace disconnected on cut 3. For C, also preload nine distinct pages while connected. Demand the evicted first page offline, then reconnect and return a cut-1 response on that miss. Both probes must be refused. Report offline misses separately from connected scores.
5. Report preparation time, startup p95, median and p95 by class and phase using nearest rank, cache hits, transfer bytes, sampled peak combined RSS and per-process VmSwap summed across the benchmark, and steady and peak allocated disk. Freshness is 60 seconds of assumed polling delay plus measured elapsed time until the first verified answer from the new cut. Keep C’s 50 ms configured response delay and measured server wait separate from client wall time. Log server responses, bytes and cumulative wait separately. Laptop memory totals include the server.
6. Use a marked working directory under .tmp/tmpdir, with journals alongside the database. Reuse it serially within a size and clear each path’s projection before the next trial. Check host limits during preparation, reserve space before writes or batches, and monitor both processes from the supervisor. On completion, quota refusal, interruption or failure, reap the child, close the server and remove only that run’s directory. A killed supervisor can leave its marked directory for manual recovery once its owners have exited. Emit JSON lines to stdout. Each invocation ends after one size.

**Expected peak disk for planning, decimal MB.** Allow 64 MB scratch plus three cuts (current, previous, staging) of 128 bytes per slot. Budget an additional 384 bytes per slot per cut for A or 512 for B including indexes. C includes the simulated source on disk. Refine forecasts from the preceding size. An estimate alone cannot disqualify B. Stop before a reserved batch would cross the quota and report the measured peak and last completed range when available.

| N | A | B | C |
| ---: | ---: | ---: | ---: |
| 10,000 | 79.36 | 83.2 | 67.84 |
| 100,000 | 217.6 | 256 | 102.4 |
| 1,000,000 | 1,600 | 1,984 | 448 |
| 10,000,000 | Refused | 19,264 projected, stop at quota | 3,904 |

**Frozen limits.** Cap combined RSS at the lesser of 12 GB and initial available memory minus 4 GB, with no benchmark-process swap. Cap local files at 10 GB, using decimal GB. Stop if /home has less than 43 GB free or available memory falls below 8 GB. At the start of a size, wait up to ten minutes for the one-minute load average to fall to 24 or below. Then record the observed load and proceed if the resource floors hold.

Pool 15 starts and require startup p95 ≤ 2 s. Every trial must meet lookup p95 ≤ 100 ms per class at rest and during updates, and worst freshness ≤ 15 min. Require complete offline answers for installation. A wrong answer, mixed cut, exceeded limit or resource refusal eliminates that path at that size. Missing samples without a recorded refusal leave the decision open.

Prefer offline availability, then the lower worst lookup p95, then the shorter worst update between paths with equal durability, then the smaller peak disk. If A wins, permit a file projection only at passing sizes. If B wins, extend SQLite in lot 8. Score C separately for connected use against A and B. A connected win permits an online option only. A required offline miss disqualifies C for installation. If no path passes, retain the current release, reduce scope to a measured passing size or remeasure on a qualified host. Never extrapolate a crossover.

## 3. One release contract

Add a closed `engram_corpus_release_v2` variant beside unchanged v1. Reject unknown fields or versions, ambiguous pins and divergent bytes at an immutable coordinate. Verify the publisher independently. Keep the manifest bounded by pointing to paged catalogues.

| Binding | Required fields or references |
| --- | --- |
| Release | Scope, purpose, permitted parent or null, model, ordered pack digests, per-authority UInt64 cursors, policy, source plan, logical state digest, physical catalogue root and withdrawal root. The head assigns generation. |
| Model | Publisher namespace, ID, version, profile digest, exact base and composition pins, mapping and validator versions and digests, model source revision and file descriptors. Resolve with `buildProfileVersionIndex`. See §6 for zero packs. |
| Pack | Publisher-qualified stable ID, definition version and digest, matching model pin, selectors, languages, allowed fields, boundaries, rights and policy versions, retention, freshness and limits. Dependencies are empty in the first delivery. |
| Source | Authority, incarnation, adapter version, immutable inventory and partition bounds, order and deletion contract, coverage, opaque position, native revision per item or batch, source time when known, UTC observation and reconciliation times. Bind the native position to the corpus cursor. |
| Pages | Table, schema, key range, row count, byte length, relative path and SHA-256. Cover membership, entities, observations, assertions, evidence, citations, withdrawals and coverage. Bind optional read indexes to the same logical roots. |

Stream table names in fixed order and rows in canonical primary-key byte order. Hash length-prefixed canonical records under distinct v2 domains using the conventions of `src/corpus/identity.ts:4–13`. Logical identity is independent of batch and page boundaries. A pack digest binds definition, dependencies and logical roots. Hash the entire release body including its physical catalogue root for the release ID. Keep receipts outside their own preimages.

An entity key is (authority, native ID). Version the resolver. Reuse fact, scoped slot, assertion and occurrence identities. Bind each support to a typed value, qualifiers, rank, mapping pin, revision-specific source reference and ordered evidence links. Keep each track occurrence distinct. A citation carries authority, item or document, revision, locator, retrieval time, language if relevant, licence and attribution. Deduplicate within a revision. Verify evidence independently of inline selection.

**Ownership.** Both endpoints must be admitted by the owning pack. Detach by publishing the remaining set and retaining revision floors. For shared data require exact common core and resolver pins, acyclic transitive dependencies by digest and intersected permissions. Refuse a missing required dependency. Recheck optional dependents and keep other owners' eligible supports. Never merge on a label or external ID alone. A reviewed merge revalidates all owners. A split moves only proven links and suspends ambiguous ones.

## 4. Asynchronous refresh

Run a local process on request or on a schedule until its work limit, with no permanent service. Use one asynchronous corpus coordinator per head outside the Git scheduler. Hosted execution would require authenticated scheduling, distributed fencing, shared durable leases, tenant quotas, monitoring and controlled backups.

1. **Plan.** Compare the declared source revision and content digest on each wake. Pin a finite, complete ordered inventory, optionally partitioned, its required ranges, base head, target model, policy and source incarnation. A partial scan, search miss or timeout cannot establish absence. Changes after the cut queue another pass.
2. **Claim.** Under `withCorpusHeadFence` grant one renewable writer claim with increasing epoch. Persist one control record beside the head with increasing revision, writer and target epochs, expiry, plan, discovery position, queue, receipts, retry deadlines and floor root. Sync immutable child pages first. Extend `writeDurable` to replace this record and re-sync after uncertain rename before trusting it. Compare revision, live claim and pins under the fence at every transition.
3. **Limit writes.** Reserve a hard per-attempt byte quota from free space after charging live, retained and leased roots, other reservations and an emergency control margin. Prepare bounded chunks in RAM outside the fence. The storage layer must acquire the same fence, recheck epoch, expiry and remaining quota and complete one bounded allocation and write before release. Include creation, spill, SQL transactions, journals, temporary files and cleanup. No deferred writes or writable handles may escape this guard.
4. **Take over.** Fence the expired writer by incrementing the epoch before cleanup. Verify reachable pages, finish or roll back outstanding database work and reclaim stale private files and namespaces before granting new space. Charge leftovers until confirmed freed. If the fence is held by a suspended process, wait or time out. Never steal a live ticket or rely on a pre-write check outside the lock.
5. **Queue.** Key work by plan and range, binding the input digest on first use. Atomically record queued work with the next discovery position. Exact replay returns its receipt. Conflicting bytes require reconciliation. Bound pending rows, bytes, tasks and elapsed time. Stop discovery at the high watermark, drain and resume below the low watermark. Persist attempts before dispatch and the later of capped exponential backoff with jitter and any source retry deadline before sleeping.
6. **Stage.** Parse incrementally, sort bounded runs, merge on disk with bounded fan-in and write immutable Arrow pages. Page indexes and high-degree joins too. Reserve memory before decoding. Split at record boundaries. Park an oversized record, invalid input or exhausted retry in its partition and release active credit. Other partitions drain. A required gap blocks the entire switch until repaired or explicitly excluded by a new plan. Report aggregate size bands. Never silently truncate.
7. **Resume.** Commit page receipts with the contiguous frontier and confirmed floors. Keep later receipts beyond a hole. Verify referenced bytes and pins, replay missing work from the immutable input and discard incomplete files. Preserve acknowledged observation times. Lost floor state requires full authoritative reconciliation before publication. A bad queue alone can restart from the serving cut.
8. **Verify.** Independently stream page digests, lengths, row counts, key order across boundaries, joins through a disk index, model conformance, policy, evidence and withdrawals. Reconstruct coverage from the plan. A resealed gap fails. Finish and check any private index against the same roots. Sync pages, indexes, manifest and directories including the parent after rename. Seal the exact bytes and floor root. Only publication advances reader-visible progress.

**Ordinary factual withdrawal.** Compare authenticated revisions before filtering by rank, membership or eligibility, within one authority, incarnation, key and field scope. For snapshot-only sources use successive complete ordered cuts. Never sort opaque cursors or use arrival time. Equal revision and content deduplicate. Divergent content at equal revision, expired history or a reset stops the job. Require an authenticated new inventory, reconciliation with old keys and invalidation of prior continuations.

A complete replacement withdraws omitted fields. Absence from a proven complete inventory withdraws a key at that cut. Leaving a selector ends only that membership. Recheck inbound links. A confirmed withdrawal at 200 defeats a late 100 even if 200 yields no eligible row. Only a provably later revision can restore it. Keep the maximum revision and disposition through compaction, detach, supersession and rollback where permitted. Reconcile all owners against serving and pending floors. For forbidden identifiers use §7 instead.

## 5. Publish, open and recover

Reserve the pack purpose for verified v2 operations. Use the existing Linux head fence on a local filesystem with durable rename and directory sync. Keep network, parsing, sorting, verification and traversal outside it. Refuse unsupported hosts. Keep tickets transient and persist claims separately.

**Switch.** Persist the operation ID and payload digest before dispatch. Extend `publish` under its existing fence. First reconcile any outstanding request. Return the stored outcome on exact replay and conflict on changed payload. For a new operation recheck expected `(release_id, generation)`, live writer, model target epoch, policy, source incarnation, verified manifest and current floor root. Changed floors force revalidation. A competing head requires replanning. Sync the request, replace and sync the head at generation +1, then durably write the receipt.

**Recovery for both `openPinned` and writers.** Under that fence read `requests/pending.json`, `head.json` and the head operation's receipt. A visible rename alone cannot authorize a lease. Require a sealed published receipt matching scope, purpose, operation, payload, expected base, committed release and generation, and verified logical digest. Use the same checks for repair.

| Interruption | Required disposition |
| --- | --- |
| Before request, including after private index completion | Keep the old release. Recheck or reclaim the unreferenced preparation. |
| Request durable, head still at the expected base | Serve only the base with its own synced receipt. Never issue the pending receipt from this state. Retry the intent only after all switch checks. Absence is valid only for an uninitialized head. |
| Head matches pending, receipt missing or sync uncertain | Re-sync the head directory and ancestors, rebuild a missing receipt from the exact sealed request, sync the receipt directory even for an existing visible receipt, then re-read and match. Finish before granting a lease or overwriting pending. |
| Receipt durable, reply lost | Return the same receipt without advancing. Deny inconsistent, missing or unrepairable state and any sync failure. An old receipt never grants access. |

**Read.** Register a durable shared lease in the same short critical section as recovery and head selection. Reuse that handle across the query, including pages, citations, continuations and caches. Bind model, generation, release, indexes, policy, field view, valid time and authority cursors. Never fall through to another generation. Check before use and disclosure. Bound both reader and writer leases by boot ID and suspend-aware monotonic time. Refuse use or renewal on reboot, clock uncertainty, expiry or revocation.

Show serving and desired versions, generation, source cut, last successful reconciliation, age, lag versus target and queue status including pauses and failures. Mark unknown lag explicitly. Offline time and sleep count. Failed polls never reset age.

**Retention.** Keep the current generation and at most one predecessor, the latter for up to seven days, subject to erasure. Drain leases before reclaiming. During cleanup recheck all live, retained, staged, pending and leased roots under the fence before deleting a batch. For a private SQLite slug remove occurrences, edges, nodes and `graph_meta`. Preserve shared terminal `graph_tombstones` and apply them across projections. There is no SQL current pointer.

**Rollback.** Make a new conditional publication at a higher generation, applying current permissions and all confirmed withdrawals. Rebuild from current knowledge under the retained model or refuse if the old cut would regress a cursor or restore a withdrawn fact. To restore an earlier model, record a new selection retaining the authority frontier and increment `target_epoch` under the fence before staging.

## 6. Updating the model, even without entities

A catalogue entry makes a model available. Only §5 activates it. Use the [version and composition rules](SPEC_ENGRAM_ENCYCLOPEDIC_ONTOLOGY.md#2-version-and-core). Every desired model change increments the durable `target_epoch` under the head fence. Discard stale validation and rebase on the current head. Reuse only input pages with identical authority, cut, scope and policy. Keep all confirmed withdrawals.

**Model alone.** In v2 set `packs = []`, with no knowledge sources or entity pages. Hash the empty knowledge stream and retain any withdrawal history on detach. Keep the model authority's cursor and inventory. Each file descriptor binds role (core, extension, composed profile, mapping or validator), exact pin, byte length, digest, ordered ranges with hashes and required pins. Resolve dependencies first. Music can import only its declared core. Refuse gaps, overlaps, missing pins, duplicates, cycles and conflicting digests.

Lots 2–4 pin, queue and resume verified ranges of one immutable model revision. Lot 5 orders those revisions. Lot 6 checks complete bytes, composes the whole profile, validates keys, enums, endpoints and mapping references and compares it with the serving profile. Lots 7–8 switch, pin and roll back with zero entity rows. A late error in a vocabulary keeps the complete old model available.

**Size limit.** For this delivery cap each model input and the composed document at 8 MiB or a smaller applicable charter limit. This adopts the third-party template bound (`src/lineage-registry/third-party/contracts.ts:29,131–132`, `src/lineage-registry/third-party/admit.ts:47`). Reserve RAM for both full profiles and their normalized copies. Refuse if they cannot fit. Larger definitions and paged semantic comparison are deferred. Transport ranges cannot bypass admission.

**With installed knowledge.** Diff mappings and constraints as well as profiles. For a compatible addition revalidate affected packs asynchronously at a fixed cut. For changed keys, narrower types, changed meaning or uncertain compatibility require a pinned migration or fresh extraction and rebuild joins and indexes. Block unresolved losses. Until the entire set passes, serve the prior validated combination, mark the target pending or failed and refuse requests requiring it. Queue later source changes for catch-up. The first delivery refuses automatic migration.

## 7. People and rights

**First delivery.** Accept only synthetic non-personal inputs under `no-person`. Before personal collection assign responsibility for processing, review and withdrawals. Review lawful basis, notice, objections, retention, post-mortem rules and distributed copies. Each pack must select a policy and enforce the safeguards below.

- **No person** excludes individual credits and memberships and identifying titles, group names, aliases, links or enclosing records.
- **Public professional role only** needs an approved list of public roles and sources, evidence for each disclosed credit and a minimum field list. Exclude private details and inferred affiliations.
- **Deceased only** treats doubt as living. Require an uncontested, non-deprecated death date verified for the same subject against a versioned register of independent sources. Without a register admit nobody. For Wikidata check P570 against approved P248 IDs or P854 origins and paths. Reject P143, P813 or Wikimedia alone. Require comparable calendars, latest possible death before observation and any latest birth no later than earliest death. Use dates for screening only.

**Ordinary corrections involving people.** Require either an authenticated complete inventory of current revisions at every switch, strictly ordered and reconciled before filtering, or upstream enforcement of monotone revisions per key including removals, delivering screened replacements in gap-free order. For refusals keep only a non-identifying source frontier. Advance it durably before acknowledgement. Reject older batches and unreconciled individual deliveries even after rollback. On a gap require a fresh complete inventory.

Revision 200 removing death evidence excludes the person and dependent links across owners. A later delivery of 100 cannot reopen them. An epoch alone cannot prevent replay. Ordinary factual corrections leave permitted historical reads intact and do not rotate authorization epochs. If previously held bytes become forbidden, apply erasure immediately.

Screen in memory before writing, covering credits, P463 and inverse P527 memberships, incoming links, qualifiers, references, URLs and combinations of fields. Never persist refused keys, GUIDs, hashes, payloads, logs or replay tokens. Withhold unsafe enclosing records. Recheck sampled personal decisions in memory. Keep only non-identifying generation totals. Count each occurrence once, measuring projected over inspected individual credits separately from groups, unresolved targets and memberships. Never publish per-work omissions.

**Rights erasure.** A rights demand or loss of permission overrides history. Suspend every source capable of redelivery. Before checkpoint or acknowledgement durably deny the affected scope, increase its non-identifying authorization epoch and serialize denial with final disclosure across processes and purposes. Invalidate leases, jobs, caches and unissued output. Require current authorization outside backups for every read, replay and restore. A missing authority denies access.

Resume only after both a supplier guarantee of suppression (or safe replacement) and publication of a newly screened complete release. Allow only positively authorized roots. Drop identifying parent references. Verify destruction of affected generations, redirects, replay material, temporary files, receipts, reports, indexes, database journals, exports and backups or their isolated keys. Leave denial in force after interruption. Reject deployments unable to purge. Distributed copies require separate action.

For [Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing) distinguish a CC0 structured assertion from a verified external source. Preserve allowed qualifiers, reference order, GUID, rank, units, calendar, precision and uncertainty including P813. For Wikipedia default to French and English revision links with attribution, after checking language, page, revision and permanent URL. A sitelink alone proves nothing. Exclude lyrics, quotations and media. Review [reuse terms](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use) before distributing text.

## 8. First delivery in eight lots

Cap each lot at **150 changed non-test lines**, including wiring. Write the failing checks first. Keep the synthetic benchmark and its oracle in the test tree. Reassess scope before exceeding a cap.

| Lot | Deliverable | Failure that must be caught |
| ---: | --- | --- |
| 1 | Standalone placement benchmark (§2), useful before any product change | Drop a repeated track, serve the wrong revision or omit a slow class. No recommendation may pass on invalid evidence. |
| 2 | Closed v2 manifest, profile pins and streaming digest (§3) | Change a base digest or item revision. Require refusal or a changed root respectively. Preserve v1. |
| 3 | Fenced coordinator, quotas and durable checkpoint | Resume an expired writer before file creation. It allocates zero bytes. Restart with a missing page and an unexpired retry deadline. Neither is skipped. |
| 4 | Stream one inventory through external merge, immutable Arrow pages and bounded resume (D04–D06) | Stop between page and receipt, exhaust space and resume. The resulting digest must equal the uninterrupted one. |
| 5 | Revision order and a v2 withdrawal floor independent of rows in `edits.ts` | Replay 100 after withdrawal 200 and compaction. Expect no support. Reject conflicting 200 and distinguish a partial scan from complete absence. |
| 6 | Stream verification and sealing with disk joins | Truncate a page, reseal a gap or break the final model reference. All must fail within the memory cap. |
| 7 | Extend conditional publication to epochs and withdrawal root | Race two writers, change target mid-update and stop at each request, head and receipt boundary. At most one eligible advance. |
| 8 | Shared pinned reads, freshness, recovery, retention and rollback. Add a private SQLite projection only if B wins | Fail directory sync after rename. No new lease before repair. Hold a reader in another process across a switch. Reject rollback that revives a fact. |

**Later, only on need**

- Additional source adapters, ordered deltas, hosting, connected resolution, CLI conveniences and concurrent garbage collection.
- Multiple packs, ownership changes, identity merges and splits, migrations with data and models above the size limit.
- Wikidata and music adapters, Wikipedia citations, personal policies, protected audits and verified erasure before any personal use.
