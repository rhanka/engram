# SPEC — Unique, repository-qualified graph ids and a graph header

Status: **DRAFT — design only, no implementation. Owner decisions: section 6. D3 comes before lot 0, D2 before lot 1,
the others before lot 3; only the credentials part of lot 0 can start without one.**

Date: 2026-12-30

Baseline: `main` at `c1eb50222` (package 0.38.0). Every `file:line` below is at this commit.

Origin: request E1 of the Sentropic session, for the owner's ontology indexing. Related:
`spec/SPEC_ID_DIFF_REPUBLISH_GUARD.md`, which blocks a publication when ids move; section 4.1 gives it
the list of the moves that were wanted.

**In short.** A file id becomes `file:<repository>#<path>`. The id of a symbol starts with it. A thing read in
prose is named by its place, never by the model. Each graph carries a header, and `merge-graphs` keeps them
all. A collision stops the write or is recorded. All ids change, so this is a new graph format with a
converter; section 4.2 lists what breaks.

A fact with a `file:line` was read in the code. A consequence marked *(by reading)* was deduced and not run.
The counts taken from E1 were not run again. No repository was indexed for this spec.

## 0. What is wrong today

| # | Fact | Where |
| --- | --- | --- |
| F1 | A file id is the last folder plus the stem. The rest of the path and the extension are dropped. The Git extractor holds a twin of the function. | `src/extract-core.ts:577-588`, `src/extract-git.ts:235-247` |
| F2 | The id function loses information: any run of other characters becomes `_`, and case is folded. `a-b.ts` and `A_B.ts` share one id. | `src/node-id.ts:26-33`, `src/node-id.ts:42-48` |
| F3 | The id depends on the list of files given, not on the repository: the root is the common folder of that list, and no caller passes a root. A hook rebuild of one changed file takes the folder of that file as root, so the file gets a second id (`index` beside `x_index`) and both stay *(by reading)*. | `src/extract-core.ts:541-566`, `src/extract-core.ts:7558`; callers `src/pipeline.ts:195`, `src/cli.ts:3742`, `src/watch.ts:281`, `src/skill-runtime.ts:1125`; merge `src/watch.ts:331-355` |
| F4 | The graph keeps the last record written under an id, without a message. | `src/build.ts:433` |
| F5 | In one file, a second symbol with the same id is dropped without a message. | `src/extract-core.ts:2944-2952` |
| F6 | `engram build --fragment` also joins the records of one file whose labels are equal once normalised: the methods `A.render` and `B.render` become one *(by reading)*. Only a count is printed. | `src/cli.ts:3632`, `src/build.ts:538`, `src/build.ts:301-352` |
| F7 | A type that is named but not found gets its bare name as id, in the same space as the files of the root: a type `Types` and a file `types.ts` share `types`. | `src/extract-core.ts:2978-2990` |
| F8 | The id of a thing read in prose is written by the model. When two fragments use one id, the first wins, without a message. | `src/skills/skill.md:313`, `src/skills/skill.md:365-367`, `src/direct-llm-extract.ts:98-130` |
| F9 | A file without an extractor leaves no record and no diagnostic. A file whose extraction fails leaves a diagnostic and no record. | `src/extract-core.ts:7874-7875`, `src/extract-core.ts:7886-7891` |
| F10 | `merge-graphs` joins by id, and guesses the repository of a node from the folder that holds the graph file. | `src/merge-graphs.ts:42-60`, `src/merge-graphs.ts:86-104` |
| F11 | The commit of a graph is `HEAD` when the file is written, not when the sources are read. | `src/export.ts:244-252` |
| F12 | The repository key keeps the user and token of an HTTPS remote. It changes with the URL rewriting of the machine and, without a remote, with the absolute path. | `src/repo-key.ts:51-55`, `src/repo-key.ts:87`, `src/repo-key.ts:106-109` |

A longer stem would not be enough. The id function, the root and every place that joins by id change
together.

## 1. Id grammar (`engram-id/1`)

### 1.1 Forms

```text
repository  repo:<host>/<path>                       form unchanged (src/repo-key.ts:69-110)
commit      commit:<repository>@<sha>                unchanged (src/repo-key.ts:113-115)
branch      branch:<repository>#<name>               unchanged (src/repo-key.ts:118-120)
pr          pr:<repository>#<n>                      unchanged (src/repo-key.ts:123-125)

file        file:<repository>#<path>
symbol      <file>::<kind>/<name>{.<name>}[~<n>]
heading     <file>::heading/<title>{/<title>}[~<n>]
rule        <file>::rule/<identifier>[/<term>]
quote       <file>::quote/<hex32>[/<term>]

name        name:<repository>#<space>/<name>         named here, not found here
external    ext:<authority>/<name>                   npm, pypi, nuget, go, rfc
group       group:<repository>#<hex32>               hyperedge: its relation and its sorted members
legacy      legacy:<repository>#<hex32>              written by the converter only (4.1)
```

```text
file:repo:github.com/acme/r#src/x/index.ts
file:repo:github.com/acme/r#src/x/index.ts::function/one
file:repo:github.com/acme/r#src/auth.ts::method/Session.render~2
file:repo:github.com/acme/r#docs/rules.md::rule/R12
file:repo:github.com/acme/r#docs/rules.md::quote/3f1c…/color%20token
```

1. **Path.** From the top level of the Git repository, as Git records it: `/`, extension and case kept, no
   Unicode change. A file that Git does not track uses its path from the same top level. Outside Git, the
   root of the build is used. A submodule or a nested repository has its own key. `source_file` does not
   change: it stays relative to the root of the build (`src/portable-artifacts.ts:129-135`).
2. **Escape.** `%XX` (UTF-8, upper case) for `%`, `#`, `:`, white space and control characters; in names,
   also `/`, `.` and `~`; in a repository key, `#`. A byte that is not valid UTF-8 is escaped too. Each id can be
   read back into its parts, and two different inputs never give one id: a scratch script checked it on 400,000
   generated texts for the nine new forms (no repository code; T4 repeats it in the build, with raw bytes).
3. **Kind.** A closed list, given by the branch of the extractor and never by the label: `class` (every
   declared type), `function`, `method`, `const`, `namespace`, `case`, `server`, else `symbol`.
4. **Names.** The whole chain: namespace, class, member. Today the members of a namespace keep the scope of
   the file (`src/extract-core.ts:2443-2447`).
5. **`~n`.** The second and later declaration of one kind and one chain of names in a file, in source order. Nothing is
   dropped. A call goes to the first of the family: an index entry with two ids is not resolved today
   (`src/extract-core.ts:609-616`), so without this rule an overloaded function would lose its calls.
6. **Never in an id:** a line number (today `src/extract-core.ts:4025`, `src/extract-core.ts:4171`,
   `src/extract-core.ts:5089`), a commit, a date, a label that was cut.

Not touched: registry records (`src/profile-registry.ts:160`), `memory:`
(`src/graph-memory-projection.ts:54`) and `conversation:` ids (`src/conversations.ts:222-224`). They do not
come from a path. `src/app-context/node-id.ts:15-27` already uses the prefixes `file:` and `commit:` with a
hash; nothing calls it today. When it is wired, its files, commits and branches take the ids above.

### 1.2 Things read in prose: the model gives handles, code gives ids

1. The `id` that a model writes is a handle. It is valid inside one fragment and never reaches the graph.
2. A record read in prose carries a source file and a quote. Code looks for the quote in that file (NFC, white
   space collapsed). The prompt must ask for the quote: today the record has none
   (`src/skills/skill.md:313`).
3. **Place.** When the block that holds the quote (heading, list item, table row) opens with an identifier
   written in the file, such as `R12` or `4.2`, and no other block of the file opens with it, the id is
   `rule/<identifier>`. Otherwise it is `quote/<hex32>`: the first 32 hex digits of SHA-256 over the canonical
   JSON of `["engram-quote/1", <sentence>]`, the recipe of `src/app-context/node-id.ts:42-44`. A rule keeps its
   id when its text is edited. An edited sentence is a new statement, with a new id.
4. `<sentence>` is the first sentence of the file that the quote touches, not the text that the model copied:
   a model cuts the same sentence differently from one run to the next. Code cuts sentences with a fixed rule.
   `Intl.Segmenter` is excluded: its result follows the ICU version of Node.
5. `<term>` is added when the label of the record is found word for word in the sentence: it is then text of the
   file, not of the model. It keeps apart two things named in one sentence.
6. A quote that is not found in the file: the record is not admitted, and the diagnostic `quote-not-found` is
   recorded.
7. **From prose to code.** Prompts give the model a short handle for each file and symbol (`f1`, `f1.s3`), and
   code puts the real id back. This replaces the equality of ids that keeps the short form alive today
   (`src/extract-core.ts:1020-1024`, `src/skills/skill.md:394-396`). An unknown handle drops the edge and is
   recorded. The validator refuses an edge to a node outside the fragment, `commit:` and `branch:` apart
   (`src/validate.ts:25-28`, `src/validate.ts:140-147`): the ids of code records must pass too.
8. Comments and docstrings are read by code. They use `quote/` too.
9. An image has no text that code can check. Only its file record is admitted; what the model says of it
   becomes an attribute of that record.

### 1.3 Names that are shared

- `name:` replaces the bare ids of F7 and the global ids of cited documents, commands and variables
  (`src/extract-core.ts:4196`, `src/extract-core.ts:7099`, `src/extract-core.ts:7119`). `<space>` is `type`,
  `module`, `path`, `doc`, `command`, `env` or `term`. The record has no `source_file`; the citing file stays on
  the edge. Two repositories that name `Config` no longer share it.
- `ext:` is the only form that two repositories share, and on purpose. It is used only when a registry outside
  the repositories gives the name.
- `group:` replaces the hyperedge id written by the model, which joins the members of two groups without a
  message (`src/hyperedges.ts:89-96`).

### 1.4 One table of file ids for each run

One function makes a table *path → file id* from the list of files, once, before any file is read. The AST
extractor, the Git extractor, the semantic path and the header all receive this table. It replaces
`inferCommonRoot`, `remapFileNodeIds` and `buildCodeFileNodeIdMap`. Consequences:

- One file record is made for each entry of the table, by the caller, before the extractors run. A file without
  an extractor, or whose extraction fails, keeps its record and gets a diagnostic (F9).
- A `file:` record exists only for a file that was read. A project that a `.sln` names but that is not in the
  table becomes a `name:` record (today a record whose id and source are an absolute path,
  `src/extract-core.ts:6857-6865`).
- A rebuild of one file uses the table of all files, so its ids do not change (F3).
- An import is resolved in the table. Today `./x.js` becomes `x.ts` without a look at the disk
  (`src/extract-core.ts:934-941`), and other languages keep only a module name
  (`src/extract-core.ts:1775`, `src/extract-core.ts:1966`, `src/extract-core.ts:1987`), which meets a file or
  a stub by chance. Edges that existed by chance go away: lot 3 gives the counts before and after.
- A Go type is declared in one file and used by the package. Today its id holds only the name of the folder
  (`src/extract-core.ts:5220`, `src/extract-core.ts:5284-5296`). A pass over the folder finds the file that
  declares the type.
- Git must give paths unquoted: `-z`, or `core.quotepath=off` in the shell hooks. Today it quotes a path that is
  not ASCII, and the path is not found: numstat (`src/extract-git.ts:283-292`), change list of the hooks
  (`src/hooks.ts:96`, `src/hooks.ts:124`, `src/hooks.ts:139`).
- Both extractors use one root. Today a build root below the top level loses its `MODIFIES` edges, because the
  map is relative to one and numstat to the other (`src/pipeline.ts:196-198`, `src/extract-git.ts:1322`)
  *(by reading)*.

The forms live in one pure module, without Git and without the file system, because `engram-live` compiles a
closed list of modules (`scripts/build-live.mjs:213-218`). The repository key is an argument.

### 1.5 Repository key: to fix first

| Case | Today | Change |
| --- | --- | --- |
| HTTPS remote with a user or a token | Copied into the key, then into each commit record (`src/extract-git.ts:309-314`) and into `provenance.source_id` (`src/extract-git.ts:1347`) | Removed. **A secret leaks here**: this is lot 0, and it can ship alone. A graph already written can hold the token: revoke it, then convert or build the graph again |
| URL rewriting (`insteadOf`) | `git remote get-url` gives the rewritten URL | Read the recorded URL; expand it only when its host has no dot (an alias) |
| No remote | Folder name and hash of the absolute path | `repo:local/<12 hex>` of the first commit on the first-parent line. A copy of the repository keeps the key |
| Shallow clone, no commit, or no Git | Same | Key given by the user, else today's form with the diagnostic `repository-key-not-portable` |
| Fork, rename, difference of case | Another key | Key given by the user in `engram.yaml` (decision D3) |

Other remotes keep their key, so their `commit:`, `branch:` and `pr:` ids do not change.

## 2. Graph header

### 2.1 Fields

```json
"headers": [{
  "schema": "engram-graph-header/1",
  "repository": "repo:github.com/acme/r",
  "commit": "<40 hex>",
  "dirty": false,
  "files_read": 2,
  "engram_version": "0.39.0",
  "profile": { "name": "code-git", "version": "1", "digest": "sha256:…" },
  "id_scheme": "engram-id/1"
}]
```

- `headers` is always a list in the `graph` block, sorted by repository, then commit. A build writes one entry
  for each repository read.
- `commit` is read once, before the first source (F11); `null` outside Git. `built_from_commit` becomes a copy.
- `profile` is the configured ontology profile (`src/ontology-profile.ts:681-683`,
  `src/ontology-profile.ts:715`), else the built-in `code-git` (`src/extract-git.ts:30-32`). The digest
  leaves out local paths (`src/ontology-guardian/digests.ts:107-127`).
- `engram_version` comes from one helper; there are three today (`src/cli.ts:87-94`, `src/serve.ts:198-200`,
  `src/skill-runtime.ts:211-218`).
- `dirty` and `files_read` are additions to E1. Engram reads the files on disk (`src/extract-core.ts:390-394`),
  so a commit alone can be a false claim: `dirty` is true when a file that was read is not the one of the commit.
  `files_read` is the size of the table of 1.4: the second criterion of E1 can then be checked on the graph
  alone.
- When branches were asked for (D6), a field `refs` lists their names and commits.
- The date of reading stays in `provenance.observed_at` only (`src/extract-git.ts:120-129`).
- The header has its own strict reader. It must not pass through `sanitizeMetadata`, which escapes HTML and
  cuts lists at 50 (`src/security.ts:405-431`): a merge of 51 repositories would lose a header.

`Extraction` (`src/types.ts:156-168`), `buildFromJson` (`src/build.ts:411-414`), the reader of an existing
graph (`src/build.ts:274-283`), `toJson` (its list of kept attributes is closed: `src/export.ts:358-364`) and
the merge driver must carry it. A writer refuses a graph without a header.

### 2.2 `merge-graphs`

1. Input: graphs of the new format only. An older one is refused, with the name of the converter.
2. The headers are united and sorted; identical ones become one. The order of the arguments no longer changes
   the bytes (today the first graph wins, `src/merge-graphs.ts:97-101`).
3. The repository of a node comes from its id, not from the folder of the file. The example
   `engram merge-graphs repoA.json repoB.json` (`README.md:360`) puts both graphs in one folder, so both get
   the same tag today.
4. The same path in two repositories gives two ids. Both files stay, with their symbols.
5. One repository at two commits is refused, and so is one repository twice when one header is `dirty`: ids hold
   no commit, so two versions of a file would be taken for one. At one commit, both graphs are joined under
   section 3 (for example a code graph and an ontology graph).
6. Community numbers are shifted so that two graphs do not share one, and the labels move with them: labels
   are keyed by number (`src/community-labels.ts:85-97`).
7. The `provenance` of each graph moves into its header, and `built_from_commit` is left out. One value cannot
   describe two readings.

### 2.3 Git merge driver

It joins two versions of one graph. It keeps both headers until the next full build, which writes one. It keeps
the community labels of the current side, and no longer unites both sides by number
(`src/merge-driver.ts:77-91`). Two formats: it stops, and the graph is built again. The common ancestor is
checked too although it is not used (`src/merge-driver.ts:108`): an older ancestor must be ignored, else the
first merge after the migration fails.

## 3. Collision policy

**Anchor**: the parts of an id before the escape (repository, path, kind, names, rank).

| Case | Result |
| --- | --- |
| Same id, same anchor | One thing. The records are joined field by field. A value read by code wins over one from a model, else the first source in sort order. The other value is recorded. |
| Same id, other anchor, id made from code | **Error `graph-id-collision`.** Both records are named. Nothing is written; the old graph stays. |
| Two prose records at one place, not kept apart by a term | One record. The other label becomes an alias. The diagnostic `prose-same-place` is recorded. |
| An id outside the forms and the untouched ids of 1.1 | A handle. It is made again from the place (1.2), or the record is refused with a diagnostic. |
| Two rows of one `graph.json` with one id | Equal: one. Different: error on load. |

Diagnostics use the shape that exists, `ExtractionMergeConflict` (`src/extract-git.ts:387-404`). They are
sorted, kept in the graph, shown in the report and counted on `stderr`. The count alone, as in F6, is not enough.

One admission function applies the table. It replaces each of these silent rules:

| Place | Rule today |
| --- | --- |
| `src/build.ts:433`, `src/graph.ts:331`, `src/extract-git.ts:351-354`, `src/merge-graphs.ts:102-104`, `src/merge-driver.ts:159`, `src/skill-runtime.ts:374-391` | last wins |
| `src/cli.ts:548-559`, `src/skill-runtime.ts:551-600`, `src/skill-runtime.ts:1193-1260`, `src/direct-llm-extract.ts:98-130`, `src/skills/skill.md:365-367`, `src/skills/skill.md:394-396`, `src/cli.ts:1180-1186` | first wins |
| `src/watch.ts:340-355` | new wins, old kept if absent |
| `src/extract-core.ts:2944-2952` | second dropped |
| `src/build.ts:163-170`, `src/build.ts:301-352` | equal labels are joined and the shorter id wins. Kept only for prose records of one place |
| `src/hyperedges.ts:89-96` | members united |

The skills call the function instead of their own `seen` sets. The optional pass that rewrites id prefixes
(`src/assembly-hygiene.ts:183-192`) does not touch the new forms.

## 4. Migration

### 4.1 Table old id to new id

`engram migrate-ids --dry-run | --apply` writes `<state folder>/id-map.json`:

```json
{ "schema": "engram-id-map/1", "repository": "repo:github.com/acme/r", "commit": "<40 hex>",
  "entries": [
    { "old": "x_index", "new": ["file:…#lib/x/index.ts", "file:…#src/x/index.ts"], "status": "split" },
    { "old": "x_index_one", "new": ["file:…#src/x/index.ts::function/one"], "status": "renamed" },
    { "old": "some_idea", "new": ["legacy:…#5b0e…"], "status": "unresolved" } ],
  "unchanged": 412 }
```

1. **Backup first, mandatory, in its own folder.** Today's backup is best effort, is written over on the same day
   (`src/export.ts:59-69`, `src/export.ts:97-110`) and leaves out `ontology/citations.json`
   (`src/export.ts:41-49`).
2. **Code is read again**, at the commit of the graph, with the old and the new id function on the same parse.
   A record that was overwritten is not in the old graph: it can be read again, not converted.
3. **What cost tokens or a human decision is carried**: descriptions, citations, records and edges read by a
   model, community labels, reconciliation decisions. A prose record gets its place from the quote of its
   citation, else from its label when the file holds it word for word, else a `legacy:` id and the status
   `unresolved`. The share of the last case is `unknown`: the dry run gives it.
4. An edge that ends on a `split` id is decided by its `source_file`. If that is not enough, it is listed, not
   guessed.
5. Check: number of entries + `unchanged` = number of nodes in the old graph, and each new id is in the new
   graph. Entries are sorted. A second run gives the same file.
6. An old id that holds a user or a token (1.5) is not written in the table: its SHA-256 is, and a lookup hashes
   the id it is given.
7. A merged graph is refused: convert its sources, then merge again.

The table is the documented override that the id-diff guard asks for
(`spec/SPEC_ID_DIFF_REPUBLISH_GUARD.md`, section 7bis).

### 4.2 What breaks

| Consumer | What breaks | Answer |
| --- | --- | --- |
| Older Engram, new graph | Refused as an unknown format (`src/graph.ts:31-39`) | Wanted. All writers of one graph upgrade together, as for `/2` (`CHANGELOG.md:126`) |
| New Engram, older graph | Refused. A file without a format marker is accepted today, and so is a graph in memory, by the same check (`src/graph.ts:31-34`, `src/export.ts:297`) | The message names the converter. The check is split: a file must have the marker, a graph in memory need not |
| Studio | Old links find nothing: `?node=` (`src/ontology-studio.ts:646-650`), `/api/ontology/entity/<id>` (`src/ontology-studio.ts:661-666`). Exported pages hold old ids (`src/studio-export.ts:639-640`) | Old ids are looked up in the table. Pages are exported again |
| Citations, descriptions | Both sidecars are keyed by id (`src/citations.ts:561-581`, `src/studio-assets.ts:196-206`), and the first is signed over ids (`src/citations.ts:519-537`) | The converter writes keys and signature again |
| Community labels | Keyed by number, and the numbers follow the order of ids (`src/cluster.ts:24-26`, `src/cluster.ts:229-235`): labels would move to other groups | `remapCommunitiesToPrevious` with translated ids (`src/cluster.ts:258-261`). The hook path does not call it today (`src/watch.ts:433`): it must |
| Annotation registry | The subject key holds the id (`src/status-confidence/annotation.ts:55-63`), link ids hash it (`src/status-confidence/link-id.ts:79-94`), and the digest of an entry covers it (`src/annotation-trust/parse.ts:100-101`) | Entries are never written again. Old ids are looked up in the table when they are read. New ids are safe in a key: `%` and `/` are encoded (`src/status-confidence/annotation.ts:31-34`) |
| `merge-graphs`, merge driver | Older graphs are refused. Files grow (below) and the driver stops at 50 MiB (`src/merge-driver.ts:29`) | Sections 2.2 and 2.3 |
| MCP query tools | `get_node` folds the case of ids and takes the first match (`src/serve.ts:501-513`); `shortest_path` asks for "the exact node ID" but never looks one up (`src/serve.ts:839-861`); long ids are cut at 256 in answers (`src/security.ts:377-389`) | Order: exact id, then id without the repository when only one fits, then old id, then label. Several matches: a list, never the first. Ids are not cut |
| CLI `path`, `explain`, `tree` | Only labels and sources are compared (`src/cli.ts:569-585`) | Same order |
| Fragments made outside Engram | Their ids become handles (`src/cli.ts:3618-3633`, `src/cli.ts:3755-3756`): a record without a source file and a quote is refused | The functions that make ids are exported; an id they made is kept |
| Database mirrors | The default push merges (`src/storage/postgres.ts:1082`), so old rows stay beside new ones. Erasures are keyed by id (`src/storage/postgres.ts:537-561`): **an erased record would come back under its new id** | Translate the erasures first, then push in replace mode. Compute the embeddings again: they are keyed by id (`src/storage/vector/pgvector.ts:115-121`) |
| Reconciliation log | Decisions name node ids (`src/ontology-patch.ts:284-297`) | Looked up in the table |
| Extraction caches | The key has no version of the extractor (`src/cache.ts:208-220`): old ids would come back | A folder for each version |
| Skills | They hold the id rule, a merge script and the format marker (`src/skills/skill.md:1683`) | Same release. Users run `engram install` again |
| TypeScript API | `extract` (`src/index.ts:460`), `codeFileNodeId` and `buildCodeFileNodeIdMap` (`src/index.ts:464-465`), `toJson` without a header | Decision D8 |
| `@sentropic/engram-live` | It compiles `src/extract-core.ts` (`scripts/build-live.mjs:213-218`): new ids and arguments | Its own prerelease; consumers pin exact versions (`docs/operations/live-package-release.md:25`) |
| Prose graphs | One idea read in 40 files is 40 records, not one. Records read in an image become attributes of its file | Decision D4 |
| Graphs in this repository | `docs/studio`, `worked/*/graph.json`, two fixtures of `tests/fixtures/multi-links` | Built again in lot 10 |
| Other repositories | Uses of exact ids in sentropic, h2a, track and cluster-mesh are `unknown` | Each owner checks before the upgrade |

**Size.** Estimated on the committed demo graph (`docs/studio/graph.json`, 5,420 nodes, 10,490 links): 6.5 MB
becomes about 10.2 MB. The topology signature holds each id and each edge in full
(`src/graph-json-serialization.ts:21-28`); as a digest (`topo/3`), the file is about 7.9 MB. The digest is
part of the new format.

### 4.3 SemVer and release

- `src/metamodel/semver-gate.ts:1744-1791` judges profile templates: a breaking difference needs a MAJOR of the
  *template* (`src/metamodel/semver-gate.ts:1768-1769`). Graph ids and the graph format are not among its
  inputs, so the gate is `N-A`. It would fire if this work changed an `id_prefix`
  (`src/metamodel/validate-versioning.ts:123`): it must not.
- The release job checks that the tag is merged and equals the package version
  (`.github/workflows/typescript-ci.yml:253-269`). It does not judge the kind of change: people must.
- The change breaks the file format, the ids and the API. The package is at `0.x`, where breaking changes ship
  as a minor with a changelog entry and a converter (0.37.0 and 0.38.0, `CHANGELOG.md:5`,
  `CHANGELOG.md:15`). See decision D7.

## 5. Determinism

Same bytes, `observed_at` apart, when these are the same: commit, clean tree, Engram version, profile, options,
and earlier state (none, or the same graph, labels and descriptions).

| Cause of a difference today | Change |
| --- | --- |
| Branches active in the last 30 days, from the clock and the local refs (`src/extract-git.ts:164-193`) | Only the history of the commit that was read (decision D6) |
| `HEAD` read when the file is written (`src/export.ts:244-252`) | Read once, at the start |
| Absolute paths in keys and ids (`src/repo-key.ts:106-109`, `src/extract-core.ts:6751`, `src/extract-core.ts:6812`), URL rewriting, list of files (F3) | Sections 1.4 and 1.5 |
| Hyperedges and graph attributes written in arrival order (`src/export.ts:374`, `src/graph.ts:367-378`) | Sorted |
| Cache without a version (`src/cache.ts:208-220`) | A folder for each version |
| "Last wins" and "first wins" | Sort order (section 3) |

Limits. A new call to a model may give other records: the promise covers code, and prose whose fragments are in
the cache. Another Engram version changes the header, by design. A graph updated step by step has the same
*ids* as a full build, not always the same bytes: its community numbers follow the last graph. A shallow clone
holds less history, so it gives another graph: it must be marked `partial`, which only an explicit bound does
today (`src/extract-git.ts:1342-1351`).

## 6. Options

Each row changes a public contract, so each one is an **OWNER DECISION**.

| # | Choice | Options and consequence | Recommendation |
| --- | --- | --- | --- |
| **D1** | Where the new ids go | **(a)** New format `engram-graph/3` and a converter: older writers are refused, all upgrade together. **(b)** Same format, ids changed in place: an older writer accepts the file, mixes both kinds of id and drops the header. **(c)** Old ids kept, a second field `uid`: nothing breaks, but the join still uses the old id, so records are still lost | **(a)** |
| **D2** | Form of the ids | **(a)** Readable path: longer files, ids that people can read and search. **(b)** Hash of the path: short, but a table is needed to read any graph. For two declarations of one name: rank in the file (simple; a new overload placed before shifts the next ones), or signature (stable; needs a rule for each language) | **(a)**, with the rank |
| **D3** | Key without a remote, fork, rename | **(a)** First commit, and an optional key in `engram.yaml`. Two projects started from one template commit share a key: `merge-graphs` refuses them (2.2, rule 5) until a key is set. A history rewritten from its first commit changes the key. **(b)** Today's path hash: two computers never agree | **(a)** |
| **D4** | One idea in several files | **(a)** One record for each place, no link: exact, but the hubs of prose graphs go away. **(b)** The same, plus a `name:<repository>#term/<term>` record that code links to each place where the term was checked: hubs stay, and no id comes from the model. **(c)** One shared record, as today: against E1 | **(b)** |
| **D5** | Collision | **(a)** Error for code, recorded diagnostic for prose. **(b)** Diagnostic for both: the build always ends, and a wrong graph can be published | **(a)** |
| **D6** | Git history by default | **(a)** Commits that the read commit reaches, no branch record: criterion 4 holds between two clones. Branches on request. **(b)** Active branches, as today: criterion 4 fails when a local branch moves or 30 days pass | **(a)** |
| **D7** | Release | **(a)** 0.39.0, with the converter in the same release. **(b)** 1.0.0: a clearer sign, but it also promises the stability of every other contract. In both cases the table stays readable for as long as annotation entries hold old ids; only the converter can retire | **(a)** |
| **D8** | API | **(a)** `extract(paths)` keeps working: it finds the top level and the key itself, and options can set them. `codeFileNodeId` and `buildCodeFileNodeIdMap` are removed for the table of 1.4. **(b)** The key becomes a mandatory argument: each caller must change, the script of E1 included | **(a)** |

Not open, because E1 or the brief settles them: the repository is in each id, the model never gives an id,
nothing is overwritten in silence, each graph has a header.

## 7. Tests and lots

### 7.1 Tests

**Criterion 1 — the two invented files give two file records and two functions**

- T1 `src/x/index.ts` (`one`) and `lib/x/index.ts` (`two`), through `extract` and `build` as in the script of
  E1: 4 records in, 4 kept.
- T2 Pairs that share an id today: `index.ts` and `index.md` in one folder, `a-b.ts` and `a_b.ts`, `B.ts` and
  `b.ts`, a type `Types` and `types.ts`, two Go folders `util`.
- T3 In one file: `A.render` and `B.render`, one name in two namespaces, an overload. All kept, also through
  `engram build --fragment`; a call to the overloaded function still has its edge.
- T4 Property test on the module of forms: read back gives the parts; no two inputs share an id; a symbol id
  starts with the id of its file.
- T5 Two fragments with one model id, in two files: two records. A model id never appears in a graph. A quote
  that is not in the file: no record, one diagnostic.
- T6 A broken escape, injected: error `graph-id-collision`, both records named, old graph intact. One test for
  each place of section 3.
- T7 A rebuild of one changed file gives the ids of the full build.

**Criterion 2 — as many file records as files read**

- T8 A folder with a supported, an empty, a failing and an unsupported file, a path that is not ASCII and one
  with a space: number of `file:` records = `files_read` = number of files given.
- T9 A `.sln` that names a missing project adds no `file:` record.
- T10 The design system at `78ad25b317`, at release, by the owner of that repository. Not run here.

**Criterion 3 — after `merge-graphs`, both files and both headers**

- T11 Two repositories with `src/index.ts`, both graph files in one folder: both files, both symbols, both
  headers, right repository on each.
- T12 51 graphs: 51 headers. Arguments in another order: same bytes.
- T13 Refused: one repository at two commits, an older graph, a graph without a header.
- T14 Communities of both graphs stay apart, each with its label.
- T15 Git merge: both headers are kept; an older common ancestor is ignored.

**Criterion 4 — the same commit read twice gives the same bytes**

- T16 Two clones in two folders, cold cache then warm cache, files given in another order, another clock: only
  `observed_at` differs.
- T17 Between the two readings: a new local branch, an `insteadOf` rule, 31 days.
- T18 No key, id, header or table holds a user or a token; a copy without a remote keeps its key.

**Migration**

- T19 The table: sum of entries, `split`, `unresolved`, second run identical, backup restored.
- T20 Descriptions, citations and labels stay on the same thing. An old Studio link and an old MCP id find the
  new record.
- T21 An erased record does not come back after a push. An annotation entry keeps its digest and finds its
  subject.

These tests pin the old form and change with it: `tests/extract-file-node-id-spec.test.ts:33`,
`tests/extract-root-symbol-ids.test.ts:28`, `tests/extract-dart-stem-ids.test.ts:29`.

### 7.2 Lots

Each lot starts with its failing tests. One subject for each commit.

| Lot | Content | Tests |
| --- | --- | --- |
| 0 | Repository key: credentials, `insteadOf`, first commit, optional key. The credentials part can ship alone, before the rest | T18 |
| 1 | Module of forms: make, read, escape. No caller | T4 |
| 2 | Header: type, strict reader, commit at the start, one version helper. Admission function. No caller | T6 (unit) |
| 3 | Table of file ids; AST and Git extractors on it; imports; counts of edges before and after | T1, T2, T3, T7, T8, T9 |
| 4 | Build, load and write: admission, header, format `/3`, `topo/3`. **Ships with lot 3**, never alone | T1, T3, T6, T13 |
| 5 | `merge-graphs`, merge driver, hyperedges, communities | T11, T12, T14, T15 |
| 6 | Prose: handles, quotes, places, terms, skills, caches | T5 |
| 7 | Converter and table | T19 |
| 8 | Consumers: MCP, CLI, Studio, citations, annotations, mirrors | T20, T21 |
| 9 | Determinism | T16, T17 |
| 10 | Documentation, changelog, graphs of this repository, `engram-live` prerelease, release | T10 |

Lots 3 to 9 are one release: a graph between two of them would hold both kinds of id.

## 8. Not covered, not verified

- `unverified`: the counts of E1 (2,875, 478, 133, 19 and 296), and the count of the design system at
  `78ad25b317`.
- `unverified`: the consequences marked *(by reading)*. T3, T7 and T8 settle them.
- `unknown`: uses of exact ids in other repositories; the share of prose records that end as `unresolved`; the
  extra output tokens of the quotes; the number of edges that existed only by a collision.
- Not covered: ids inside the ontology output (mentions, evidence, canonical entities), the batch extraction
  path, `source_file` of PDF, OCR and transcript texts, and `conversation:` ids, which hash a local path
  (`src/conversations.ts:222-224`) and so differ between two computers.
- Out of scope: request E2.
