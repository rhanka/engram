# SPEC — Unique, repository-qualified graph ids and a graph header

Status: **DRAFT — design only, no implementation. Owner decisions: section 6.** The credentials fix (lot 0a)
needs none of them. D3 comes before lot 0b, D2 and D9 before lot 1, D1, D5 and D6 before lot 2, D8 before lot 3, D4
before lot 6, D7 before lot 10. Sections 1 to 5 describe the recommended options; another answer changes the
parts named in its row.

Date: 2026-12-30, round 3. D9 was added on 2027-01-01, after the last review.

Baseline: `main` at `7bd269b28` (package 0.38.0). Every `file:line` below is at this commit.

Origin: request E1 of the Sentropic session, for the owner's ontology indexing. Related:
`spec/SPEC_ID_DIFF_REPUBLISH_GUARD.md`, which blocks a publication when ids move; section 4.1 gives it
the list of the moves that were wanted.

**In short.** A file id becomes `file:<repository>#<path>`. The id of a symbol starts with it. A thing read in
prose is named by its place, never by the model. Each graph carries a header, and `merge-graphs` keeps them
all. A collision stops the write or is recorded. All ids change, so this is a new graph format with a
converter; section 4.2 lists what breaks.

A fact with a `file:line` was read in the code. A consequence marked *(by reading)* was deduced and not run.
The counts taken from E1 were not run again. No repository was indexed for this spec. The rules of 1.1, 1.2 and
1.5 were tried in a scratch script that loads no code of the repository. That is not a test of the build: T4,
T5, T18 and T22 are.

## 0. What is wrong today

| # | Fact | Where |
| --- | --- | --- |
| F1 | A file id is the last folder plus the stem. The rest of the path and the extension are dropped. The Git extractor holds a copy of the function, and the corpus code a third one. | `src/extract-core.ts:577-588`, `src/extract-git.ts:235-247`, `src/corpus/occurrences.ts:60-63` |
| F2 | The id function loses information: any run of other characters becomes `_`, and case is folded. `a-b.ts` and `A_B.ts` share one id. | `src/node-id.ts:26-33`, `src/node-id.ts:42-48` |
| F3 | The id depends on the list of files given, not on the repository: the root is the common folder of that list, and no caller passes a root. A hook rebuild of one changed file takes the folder of that file as root, so the file gets a second id (`index` beside `x_index`) and both stay *(by reading)*. | `src/extract-core.ts:541-566`, `src/extract-core.ts:7558`; callers `src/pipeline.ts:195`, `src/cli.ts:3742`, `src/watch.ts:281`, `src/skill-runtime.ts:1125`; merge `src/watch.ts:331-355` |
| F4 | The graph keeps the last record written under an id, without a message. | `src/build.ts:433` |
| F5 | In one file, a second symbol with the same id is dropped without a message. | `src/extract-core.ts:2944-2952` |
| F6 | `engram build --fragment` also joins the records of one file whose labels are equal once normalised: the methods `A.render` and `B.render` become one *(by reading)*. Only a count is printed. | `src/cli.ts:3632`, `src/build.ts:538`, `src/build.ts:301-352` |
| F7 | A type that is named but not found gets its bare name as id, in the same space as the files of the root: a type `Types` and a file `types.ts` share `types`. | `src/extract-core.ts:2978-2990` |
| F8 | The id of a thing read in prose is written by the model. When two fragments use one id, the first wins, without a message. | `src/skills/skill.md:313`, `src/skills/skill.md:365-367`, `src/direct-llm-extract.ts:98-130` |
| F9 | A file without an extractor leaves no record and no diagnostic. A file whose extraction fails leaves a diagnostic and no record. | `src/extract-core.ts:7874-7875`, `src/extract-core.ts:7886-7891` |
| F10 | `merge-graphs` joins by id, and guesses the repository of a node from the folder that holds the graph file. | `src/merge-graphs.ts:42-60`, `src/merge-graphs.ts:86-104` |
| F11 | The commit of a graph is `HEAD` when the file is written, not when the sources are read. | `src/export.ts:244-251` |
| F12 | The repository key keeps the user, the password, the token, the query and the fragment of a remote URL. It changes with the URL rewriting of the machine and, without a remote, with the absolute path. | `src/pr.ts:85-94`, `src/repo-key.ts:43`, `src/repo-key.ts:51-55`, `src/repo-key.ts:59`, `src/repo-key.ts:87`, `src/repo-key.ts:106-109` |
| F13 | A graph keeps one `provenance`. When two readings are joined, the last one wins, without a message. | `src/build.ts:465`, `src/build.ts:530`, `src/extract-git.ts:356` |
| F14 | In the default scope, a file whose path is not ASCII is never read: Git quotes the path, the quoted path is not on the disk, and the file is only counted as missing *(by reading)*. | `src/input-scope.ts:139-145`, `src/input-scope.ts:170-177` |

A longer stem would not be enough. The id function, the root and every place that joins by id change
together.

## 1. Id grammar (`engram-id/1`)

### 1.1 Forms

```text
repository  repo:<host>/<segment>{/<segment>}        as today, with the escapes below
commit      commit:<repository>@<sha>                as today (src/repo-key.ts:113-115)
branch      branch:<repository>#<branch>             as today (src/repo-key.ts:118-120)
pr          pr:<repository>#<number>                 as today (src/repo-key.ts:123-125)

file        file:<repository>#<path>
symbol      <file>::<kind>/<name>{.<name>}[~<n>]
heading     <file>::heading/<title>{/<title>}[~<n>]
rule        <file>::rule/<identifier>[~<n>][/<term>]
quote       <file>::quote/<hex32>[/<term>]

name        name:<repository>#<space>/<name>         named here, not found here
external    ext:<authority>/<name>                   the name comes from a public registry
given       given:<repository>#<owner>/<key>         record of another system, with its own key
group       group:<repository>#<hex32>               hyperedge
legacy      legacy:<repository>#<hex32>              written by the converter only (4.1)
```

```text
file:repo:github.com/acme/r#src/x/index.ts
file:repo:github.com/acme/r#src/x/index.ts::function/one
file:repo:github.com/acme/r#src/auth.ts::method/Session.render~2
file:repo:github.com/acme/r#docs/rules.md::rule/R12
file:repo:github.com/acme/r#docs/rules.md::quote/3f1c…/color%20token
given:repo:github.com/acme/r#plan/lot-1
```

**1. Escape.** One function is used once on each part, before the parts are joined. It reads the bytes of the
part once, from left to right, and writes `%XX` (upper case) for each byte of a character that its slot does not
allow, and for each byte that is not valid UTF-8. `%` comes first: it is in every list, so a `%` of the text
becomes `%25` and is never taken for an escape. There is no second pass.

| Slot | Escaped |
| --- | --- |
| each `<segment>` of a repository | `%` `#` `/` W C |
| each segment of `<path>` | `%` `#` `:` W C |
| `<name>`, `<title>`, `<identifier>`, `<term>`, `<owner>`, `<key>` | `%` `#` `:` `/` `.` `~` W C |
| `<host>`, `<sha>`, `<number>`, `<kind>`, `<space>`, `<authority>`, `<n>`, `<hex32>` | nothing: a text outside the pattern below is refused |
| `<branch>` | nothing: it ends the id, as today. A name that is not valid UTF-8 gets no record |

W is white space: U+0009–000D, 0020, 0085, 00A0, 1680, 2000–200A, 2028, 2029, 202F, 205F, 3000, FEFF. C is
control: U+0000–001F, 007F–009F. Both lists are written in the module, because `\s` follows the Unicode version
of the engine. All other characters stay as they are: case, accents, `@`, `\`. There is no Unicode
normalisation of a path or a name.

| Slot | Pattern |
| --- | --- |
| `<host>` | a name without `/` `?` `#` `@` `%` `:` `[` `]` W C, or an IPv6 address in brackets (hex digits, `:` and `.`); then an optional `:` and a port number |
| `<kind>` | `class` (every declared type), `function`, `method`, `const`, `namespace`, `case`, `server`, else `symbol`. Given by the branch of the extractor, never by the label |
| `<space>` | `type`, `module`, `path`, `doc`, `command`, `env`, `sdk`, `framework`, and `term`, used with D4(b) only |
| `<authority>` | `npm`, `pypi`, `nuget`, `rfc` |
| `<n>` | decimal, 2 or more, no leading zero. The first of a family has no rank |
| `<number>`, `<sha>`, `<hex32>` | decimal, 1 or more, no leading zero; 40 or 64, and 32, lower-case hex digits |

**No part is empty**: no host, segment, name, title, identifier, term, owner, key or branch. No segment of a path
is `.` or `..`. A thing without a name, such as a heading without text, gets no record.

**2. Reading back.** The strict reader goes from left to right and looks for each mark only after the one before:
the repository up to the first `#` (for `commit:`, up to the last `@`), the path up to the next `::`, the kind up
to the next `/`. So the `::` of an IPv6 host never ends a path:
`file:repo:[2001:db8::1]/a/b#src/x.ts::function/one` has the path `src/x.ts`. The reader accepts an id only when
making it again gives the same text: `%61` for `a`, `~1` and `~02` are refused, so a thing has one spelling. Two
different inputs never give one id; for the forms with a `<hex32>`, short of two equal hashes of 128 bits. The
scratch script checked the ten new forms, `commit:`, `branch:` and `pr:` on 400,000 generated texts, with IPv6
hosts and with raw bytes in paths and repository keys: no reading error and no shared id. When one character is
taken out of a list (`%`, `#` or `/` of a repository, `%` or `:` of a path, `/`, `.` or `~` of a name), the same
script finds errors.

**3. Bytes.** A path goes to the escape as the bytes that Git or the disk gives (`-z`, `Buffer`). So do the name
of a folder that enters a repository key, and the decoded `%XX` of a remote URL (1.5). Decoded to text first, each
bad byte becomes U+FFFD, and two files share an id. JSON cannot hold such a path: `source_file` then keeps the
escaped form. A name with half of a surrogate pair is refused; a JSON escape can give one.

**4. Path.** From the top level of the Git repository, as Git records it. A file that Git does not track uses its
path from the same top level. Outside Git, the root of the build is used. On Windows, a `\` read from the disk
is a separator and becomes `/`; elsewhere it is a character of the name. A submodule or a nested repository has
its own key. A file outside the root is refused. `source_file` does not change: it stays relative to the root of
the build (`src/portable-artifacts.ts:129-135`).

**5. Names.** The whole chain: namespace, class, member. Today the members of a namespace keep the scope of the
file (`src/extract-core.ts:2443-2447`).

**6. `~<n>`.** The second and later declaration of one kind and one chain of names in a file, in source order.
Nothing is dropped. A call goes to the first of the family: an index entry with two ids is not resolved today
(`src/extract-core.ts:609-616`), so without this rule an overloaded function would lose its calls.

**7. Never in an id:** a line number (today `src/extract-core.ts:4025`, `src/extract-core.ts:4171`,
`src/extract-core.ts:5089`), a commit (`commit:` apart), a date, a label that was cut. An id has no maximal
length: code must not cut it, nor use it as a file name (4.2).

**8. Ids that this grammar does not make.** The table is closed, and a test compares it with the code (T25). The
admission of section 3 takes these ids as they are.

| Prefix | Made by | Note |
| --- | --- | --- |
| `registry_` | `src/profile-registry.ts:160`, `src/entity-linking.ts:822-824` | Key of a registry row, without a repository (section 8). A record of this kind is known by its fields `registry_id` and `registry_record_id` (`src/profile-registry.ts:169-170`), not by the prefix: a file `registry.ts` gives `registry_foo` today |
| `memory:` | `src/graph-memory-projection.ts:54` | Key of a memory |
| `conversation:` | `src/conversations.ts:222-224` | Hash of the path of the project folder |
| `agent-session:` | `src/conversations.ts:226-228` | Tool and session number |
| `class:` | `src/ontology-class-hierarchies.ts:41-46` | In `class-hierarchies.json`, never a node of `graph.json` (`src/ontology-class-hierarchies.ts:4-13`) |
| `spec:` `specsec:` `req:` `twp:` `titem:` `tdec:` `entity:` `field:` `route:` `comp:` `ep:` `diag:` | `src/app-context/node-id.ts:5-27` | Application context. Nothing calls it today. The prefix, then a hash of 32 hex digits that holds the repository key (`src/app-context/node-id.ts:42-44`), and nothing else: the key `req:12` of a planning tool is not one of these ids |

The nine other prefixes of that map take the forms above when it is wired: `file:`, `commit:` and `branch:`
(`src/app-context/node-id.ts:18-20`) as they are here; `sym:` a symbol; `mcpcfg:` a file; `mcpsrv:`
`<file>::server/`; `mcpcmd:` `name:…#command/`; `mcppkg:` `ext:`; `env:` `name:…#env/`. The ids `community:`
(`src/wiki-description-generation.ts:243`), `flow:` (`src/flows.ts:190-200`) and `reconcile:`
(`src/ontology-reconciliation.ts:1559`) are never nodes: they are made again from the graph.

### 1.2 Things read in prose: the model gives handles, code gives ids

**From the answer of a model to ids**

1. **Handle.** The `id` that a model writes is a handle: it ties together the records, edges and hyperedges of
   one answer. It never reaches the graph, even when it looks like a form of 1.1.
2. **One fragment for each answer.** Today the assistant joins the answers of its sub-agents in one file before
   any code reads them (`src/skills/skill-opencode.md:227`, `src/skills/skill-droid.md:228`,
   `src/skills/skill-codex.md:257`), so equal handles of two answers meet there. The skills must write one file
   for each answer, and an option that takes an answer also takes a folder of them. When two records of one answer
   share a handle and get two ids, both are kept, and an edge that names this handle is dropped, with the
   diagnostic `handle-ambiguous`.
3. **Asked of the model.** For each record: a source file, a label, and `place`, which holds a quote and `block`,
   the first words of the block that holds the quote. Both are copied from the file. Today there is no quote
   (`src/skills/skill.md:313`).
4. **One resolver, at every door.** It makes the id of each record from the file, the label and `place`, by the
   rules below, never from the id that it finds, and these three fields stay on the record. So a fragment that is
   resolved twice, on the same files, does not change, and no command needs to know whether its input was resolved
   before. The resolver takes each fragment alone, before it is cached or joined to another one.

   | Step | Reads | Then |
   | --- | --- | --- |
   | `save-semantic-cache` (`src/skill-runtime.ts:1176-1191`) | `--input`: handles | The cache holds ids only, and refuses any other text. The input file is not written again |
   | `merge-semantic` (`src/skill-runtime.ts:1198-1205`) | `--cached`: ids. `--new`: handles | Each is resolved alone, then both are joined under section 3 |
   | `finalize-build`, `finalize-update` (`src/skill-runtime.ts:1291-1305`, `src/skill-runtime.ts:1370-1384`) | `--cached`: ids. `--semantic-new`: handles | The same, and the new fragment is cached |
   | `merge-extraction` (`src/skill-runtime.ts:1243`), `extract --semantic` (`src/cli.ts:3755-3756`) | Ids or handles | Joined with the records of the code |
   | `extract --backend` (`src/direct-llm-extract.ts:319`), the batch path (`src/extraction-batch.ts:2741`) | Handles, one fragment for each chunk | Each chunk is resolved before the chunks are joined |

   `merge-semantic` and `merge-extraction` get the option `--root`, because the resolver reads the files. The
   scripts inside the skills and the CLI (`src/skills/skill.md:345-409`, `src/cli.ts:1151-1197`) call these commands
   and lose their own copies.
5. **Ends of edges, members of hyperedges.** Each one is looked up among the records of its fragment, then among
   the handles of the prompt (item 15), then read as an id of 1.1, those of its item 8 included. Such an id is
   kept: it can only point at a record that exists, because section 3 drops an edge without an end. Anything else
   drops the edge, with `edge-end-missing`.
6. **Checks**, in this order.
   - The fragment validator keeps its caps (`src/semantic-fragment-validation.ts:28-37`) and no longer judges the
     text of an id. Today it refuses `/`, `..`, `#`, `%`, `~` and more than 256 characters
     (`src/semantic-fragment-validation.ts:39-49`, `src/semantic-fragment-validation.ts:195-213`), to protect files
     that are named after an id (`src/semantic-fragment-validation.ts:8-9`), so it would skip every fragment of the
     cache. File names will come from a hash (4.2).
   - The sanitizer looks up the members of a hyperedge as in item 5. Today it removes those that are not in the
     fragment, so a group of functions is lost *(by reading)* (`src/semantic-fragment-validation.ts:372-394`).
   - The resolver. After it, the strict reader of 1.1 accepts every id of the fragment.
   - The other validator refuses an edge to a node outside the fragment, `commit:` and `branch:` apart
     (`src/validate.ts:127-132`, `src/validate.ts:25-28`). It must let each id of 1.1 pass.

**From the file to a place**

7. **Lines, then blocks.** The file is cut into lines at CR LF, LF or CR, before any other rule. A heading line, a
   list item, a table row or a paragraph is a block; an empty line ends it. Its opening marks (`#`, `-`, `*`, `+`,
   `1.`, `1)`, `a)`, `|`) are read at the start of a line and are not part of its text: a list that is numbered
   again changes no id. The quote and `block` are cut in the same way.
8. **Identifier.** ASCII letters and digits, in parts joined by `-`, `_` or `.`, with at least one digit, and not
   digits alone: `R12`, `4.2`, `REQ-7`; not `1` or `a`, which are list marks. It opens the block, alone or after
   marks of emphasis (`*`, `_`, back quote), and is read before the text rule, because such a mark can tell where
   it ends. After it comes a mark of emphasis; or `:`, `)` or `|`; or a dash (`–`, `—`, or `-` after a space); or a
   point that a space or the end of the block follows; or the end of the block. In a heading, a space is enough.
   The identifier and the sign after it belong to no sentence: `R1: The key expires.` holds the sentence
   `The key expires.`, and a record with the label `R12` is the rule itself.
9. **Text rule, on each block.** It applies to a block, the quote, `block`, the label and the title of a heading,
   never to a whole file, whose lines it would join. In this order: `*` and the back quote go; a run of `_` goes,
   unless a word character stands on each side of it; NFC; each run of W becomes one space; both ends are trimmed. A
   word character is a letter, a digit or a combining mark. Every comparison and every hash uses the result: a CRLF
   checkout gives the ids of an LF one, `_AuthService_`, `*AuthService*` and `AuthService` are one text, and
   `auth_service` keeps its `_`.
10. **Sentence.** It starts after the identifier, if there is one. It ends at `.`, `!`, `?` or `…`, with the quotes
    and brackets that close there, when white space or the end of the block follows; at `。`, `！` and `？`, always.
    There is no list of abbreviations: `e.g. x` is cut, each time at the same place. `Intl.Segmenter` is excluded:
    its result follows the ICU version of Node.
11. **Place.** The quote is searched in the blocks, joined by one space. Its place is the block where it starts and
    the first sentence that it touches. This is the sentence of the file, not the text that the model copied: a model
    cuts one sentence differently from one run to the next.
    - The block opens with an identifier: the id is `rule/<identifier>`. The second and later blocks of the file with
      the same identifier get `~2`, `~3`, in source order: a list added later in the file changes no earlier id. A
      second `R12` put *before* the first one takes its id: that is the price of a rank. A rule keeps its id when its
      text is edited.
    - Else the id is `quote/<hex32>` of the sentence. An edited sentence is a new statement, with a new id.
12. **Several places, or none.** Each place where the quote is found gives an id. When `block` opens the text of
    some of these blocks, only those places count; when it opens none of them, it is ignored.

    | Ids that are left | Result |
    | --- | --- |
    | One | It is the id. Several places can give it: two equal sentences of a file are one statement, and the record lists its places |
    | Two or more: two rules, or two sentences | Not admitted, `quote-ambiguous`: the quote is too short, or `block` is missing |
    | None, or the file is not in the table of 1.4 | Not admitted, `quote-not-found` |

13. **Term.** `<term>` is added, to a rule as to a quote, when the label is found in the sentence of the place,
    letter case aside, with no word character and no `_` just before or after it. The first match from the left
    counts, and the id takes the text of the file, with its case: `authservice` gives `AuthService`. `Auth Service`
    is not in `AuthService` and gives no term. A term keeps apart two things named in one sentence. With D4(b), it
    also gives one record `name:<repository>#term/<term in lower case>`, linked to each of its places. Code makes
    these records again from the ids each time a graph is built, not in a fragment: the cache leaves out a record
    without a source file (`src/cache.ts:542-544`). The model still chooses the words; section 6, D4, says what
    follows.
14. **Hashes.** Each `<hex32>` is the first 32 hex digits of SHA-256 over the canonical JSON (RFC 8785,
    `src/ontology-guardian/canonical.ts:11-16`) of the list below, the recipe of
    `src/app-context/node-id.ts:42-44`. A change of a list is a new id scheme.

    | Form | List |
    | --- | --- |
    | `quote` | `["engram-quote/1", <sentence>]` |
    | `group` | `["engram-group/1", <relation>, [<ids of the members, each once, sorted by code unit>]]` |
    | `legacy` | `["engram-legacy/1", <old id>]` |

**Other cases**

15. **From prose to code.** Prompts give the model a short handle for each file and symbol (`f1`, `f1.s3`). The
    command that writes this list keeps the table of these handles beside it, and the resolver puts the real ids
    back. This replaces the equality of ids that keeps the short form alive today (`src/extract-core.ts:1020-1024`,
    `src/skills/skill.md:394-396`).
16. Comments and docstrings are read by code. They always use `quote/`, and their records have no `place`.
17. An image has no text that code can check. Only its file record is admitted; what the model says of it
    becomes an attribute of that record.
18. **Who wrote the fragment** decides what an id in it means. The first row that fits decides: a fragment that
    declares `id_scheme` is checked strictly, even with a `provenance`, which always names an owner
    (`src/validate.ts:8-14`).

    | Door | Meaning of the ids |
    | --- | --- |
    | A model: `extract --semantic`, `--backend`, the batch path, the commands that the skills call | Handles, always. `id_scheme` and `provenance` written by a model are dropped |
    | A program that declares `id_scheme: "engram-id/1"`: `engram build --fragment`, the API | Ids of 1.1, those of its item 8 included. The fragment is refused when one is not |
    | A program with an owner: a new option `--owner`, else `provenance.source_owner` | An id of 1.1 is kept, those of its item 8 included, such as a conversation or a registry row. Any other id is a key and becomes `given:<repository>#<owner>/<key>`, in a record, at the end of an edge and in a hyperedge |
    | A program with neither | Handles. A record without a source file and a `place` is refused |

    `given:` is for records that come from no file. Planning records are the known case: they arrive by
    `engram build --fragment plan.json` with their own keys, such as `lot-1` (`docs/plan-graph.md:3`).
19. **The field `key`**, with D9(a). A `given:` record can also hold `key`: the text that people, documents and
    saved views cite, such as `sample-repo/payments`. It is not the `<key>` of the id, which is the `id` that the
    program wrote. Engram keeps it in the graph as it was written, character for character, and never makes one. One
    repository and one owner hold a `key` on one record only (section 3); two repositories can hold the same one. On
    any other record, `key` is an ordinary field, and no lookup reads it.

### 1.3 Names that are shared

| Today | Where | New id |
| --- | --- | --- |
| Bare name of a type (F7) | `src/extract-core.ts:2978-2990` | `name:…#type/` |
| Bare name of a module | `src/extract-core.ts:1775`, `src/extract-core.ts:1966`, `src/extract-core.ts:1987` | The file, when the table of 1.4 finds it, else `name:…#module/` |
| `ref`, `go_pkg`: imports with no record behind them, so the edge is lost without a message | `src/extract-core.ts:1012`, `src/extract-core.ts:5244-5246` | None. The edge is dropped and counted (`edge-end-missing`, section 3) |
| Decision record or RFC named in a comment | `src/extract-core.ts:4186-4200` | `name:…#doc/ADR-0011`, `ext:rfc/<number>` |
| .NET SDK, target framework | `src/extract-core.ts:6780`, `src/extract-core.ts:6788` | `name:…#sdk/`, `name:…#framework/` |
| NuGet package | `src/extract-core.ts:6798` | `ext:nuget/` |
| .NET project reference | `src/extract-core.ts:6812` | The file, when the table finds it, else `name:…#path/` |
| MCP command, package, variable | `src/extract-core.ts:7099`, `src/extract-core.ts:7108`, `src/extract-core.ts:7119` | `name:…#command/`; `ext:npm/` or `ext:pypi/`, by the pattern that matched (`src/extract-core.ts:6976-6977`); `name:…#env/` |

- A `name:` record has no `source_file`; the citing file stays on the edge. Two repositories that name `Config`
  no longer share it.
- `ext:` is the only form that two repositories share, and on purpose. It is used only when a registry outside
  the repositories gives the name. The name is first put in the form of that registry: lower case for NuGet and
  PyPI, and for PyPI one `-` for each run of `-`, `_` and `.`.
- `group:` replaces the hyperedge id written by the model, which joins the members of two groups without a
  message (`src/hyperedges.ts:89-96`).

### 1.4 One table of file ids for each run

One function makes a table *path → file id* from the list of files, once, before any file is read. The AST
extractor, the Git extractor, the corpus code, the semantic path and the header all receive this table. It
replaces `inferCommonRoot`, `remapFileNodeIds`, `buildCodeFileNodeIdMap` and the copy in
`src/corpus/occurrences.ts:60-63`. Consequences:

- One file record is made for each entry of the table, by the caller, before the extractors run. A file without
  an extractor, or whose extraction fails, keeps its record and gets a diagnostic (F9).
- A `file:` record exists only for a file that was read. A project that a `.sln` names but that is not in the
  table becomes a `name:` record (today a record whose id and source are an absolute path,
  `src/extract-core.ts:6857-6865`).
- A rebuild of one file uses the table of all files, so its ids do not change (F3). It also drops the records of a
  file that is no longer in the table, and those that a changed file does not give any more (section 3). Today only
  the records of deleted code files go (`src/semantic-cleanup.ts:85-94`): the record of a deleted document would
  stay, and the count of the second criterion would be wrong. With D9(a), a `given:` record stays, whatever its
  `source_file`.
- An import is resolved in the table. Today `./x.js` becomes `x.ts` without a look at the disk
  (`src/extract-core.ts:934-941`), and other languages keep only a module name (1.3), which meets a file or a
  stub by chance. Edges that existed by chance go away: lot 3 gives the counts before and after.
- A Go type is declared in one file and used by the package. Today its id holds only the name of the folder
  (`src/extract-core.ts:5220`, `src/extract-core.ts:5284-5296`). A pass over the folder finds the file that
  declares the type.
- Both extractors use one root. Today a build root below the top level loses its `MODIFIES` edges, because the
  map is relative to one and numstat to the other (`src/pipeline.ts:196-198`, `src/extract-git.ts:1322`)
  *(by reading)*.

**Paths from Git.** Every reader uses `-z` and bytes. `core.quotepath=off` is not enough: Git still quotes `"`, `\`
and control characters. The readers are the default scope (F14), numstat (`src/extract-git.ts:283-292`), the
change list of the CLI, which also cuts a path at a comma (`src/cli.ts:98-103`, `src/cli.ts:115-125`), and the
hooks (`src/hooks.ts:96`, `src/hooks.ts:124`, `src/hooks.ts:139`). A hook hands its list over in an environment
variable (`src/hooks.ts:101`, read at `src/watch.ts:98-113`), which cannot hold a NUL byte: it hands over the two
commits instead, and the code asks Git for the list.

The forms live in one pure module, without Git and without the file system, because `engram-live` compiles a
closed list of modules (`scripts/build-live.mjs:213-218`). The repository key is an argument. Only this module
makes an id of these forms or takes one apart. For all other code, and for the studio (4.2), an id is opaque.

### 1.5 Repository key: to fix first

**Credentials: lot 0a, alone, first.** One function cleans the URL before `githubRepoFromRemote`
(`src/pr.ts:85-94`) and `remoteKeyFromUrl` (`src/repo-key.ts:39-67`) see it. The first one knows no user part, so
`https://x-access-token:<token>@github.com/acme/r.git` fails there and reaches the second one, which copies the
token. The rules, in this order:

1. The URL is cleaned after every rewriting by Git (`insteadOf`), because CI puts tokens in these rules.
2. With `://`, the authority goes from there to the first `/`, `?` or `#`. The query and the fragment are dropped.
   Without `://` (`user@host:path`), the text before the first `/` is used.
3. That text is cut after its **last** `@`: a password can hold an `@`. So an `@` in the first folder of a
   `user@host:path` remote makes it unusable: code cannot tell it from a password.
4. What is left must fit the pattern of `<host>`; in `user@host:path`, the host ends at the first `:` outside
   brackets. Else the remote is not usable, and the key is that of a repository without a remote. The refused
   URL is never printed.

The scratch script tried 28 invented remotes: 11 give their secret to today's key and none to the new one, and the
13 ordinary ones keep their key.

A key that holds a token puts it in the records of commits and branches (`src/extract-git.ts:306-335`) and of
pull requests (`src/extract-gh.ts:171-194`), in `provenance.source_id` (`src/extract-git.ts:1347`,
`src/extract-gh.ts:255`), in the `repo` tag of `merge-graphs` (`src/merge-graphs.ts:86-91`) and in the commit
edges of conversations (`src/conversations.ts:418-443`). **Revoke the token, then build the graph again.**

Lot 0a moves the `commit:`, `branch:` and `pr:` ids of a remote with a user part, a query or a fragment, also a
harmless one such as `https://org@dev.azure.com/org/p/_git/r`. A hook rebuild keeps the records that it did not
make (`src/watch.ts:339-355`). So lot 0a also drops, at each rebuild, the old records of these three kinds whose
key can hold a secret: its host does not fit the pattern of 1.1, or the key holds a `?` or a `#`. Two keys always
pass: the one that the rebuild computes now, and one that starts with `repo:local/`, which never came from a URL.
The key is read in the field `repo` of the record (`src/extract-git.ts:314`, `src/extract-git.ts:331`,
`src/extract-gh.ts:179`), not in its id: in `branch:repo:git.example.com/a/b#<token>#main`, the token looks like a
part of the branch name. A pull request that was dropped comes back at its next reading. A merged graph is merged
again.

Copies stay, in the dated backups (`src/export.ts:59-69`) and in the Git history of a graph that was committed.
That is why the token must be revoked.

**The rest of the key: lot 0b, in the same release as lots 3 to 9.** It moves ids too. Alone, it would leave old
and new records side by side in graphs of the old format, with no converter.

| Case | Today | Change |
| --- | --- | --- |
| URL rewriting (`insteadOf`) | `git remote get-url` gives the rewritten URL (`src/repo-key.ts:87`) | Read the recorded URL and clean it. When no host with a dot is left (an alias such as `gh:`), take the URL that Git rewrites, and clean that one. The cleaning comes first because a user name can hold a dot: `john.doe@my_alias:team/r.git` |
| `%XX` or an empty folder (`a//b`) in a URL path | Kept | `%XX` is decoded to bytes, then escaped by 1.1: `My%20Project` keeps its key, `caf%C3%A9` and `café` share one. An empty folder is left out |
| No remote | Folder name and hash of the absolute path (`src/repo-key.ts:106-109`) | `repo:local/<12 hex>` of the first commit on the first-parent line. A copy of the repository keeps the key |
| Shallow clone, no commit, or no Git | Same | Key given by the user, else today's form, escaped, with the diagnostic `repository-key-not-portable` |
| Fork, rename, difference of case | Another key | Key given by the user in `engram.yaml` (decision D3), checked by the reader of 1.1 |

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
  "id_scheme": "engram-id/1",
  "provenance": [{ "source_owner": "git", "source_id": "repo:github.com/acme/r", "observed_at": "<date>",
                   "source_hash": "<40 hex>", "adapter_version": "<version>" }]
}]
```

| Field | Value |
| --- | --- |
| `schema`, `id_scheme` | As above |
| `repository` | The key of 1.5 |
| `commit` | Read once, before the first source (F11); `null` outside Git. `built_from_commit` becomes a copy |
| `dirty` | Engram reads the files on disk (`src/extract-core.ts:390-394`), so a commit alone can be a false claim. `false` only when what was read is what the commit holds, in the scope: each file of the commit was there and unchanged, as `git status` sees it (line ends that Git itself changed do not count), and no other file was read. So a deleted file gives `true`. Today it is only counted (`src/input-scope.ts:170-177`), together with submodules and links to a folder: these are not files and do not count here. Always `true` when `commit` is `null` |
| `files_read` | Size of the table of 1.4: the second criterion of E1 can be checked on the graph alone |
| `engram_version` | From one helper. There are eight today: `src/cli.ts:87`, `src/serve.ts:198`, `src/skill-runtime.ts:211`, and in `src/storage/`, `postgres.ts:124`, `sqlite.ts:144`, `neo4j.ts:79`, `spanner.ts:84`, `file.ts:27` |
| `profile` | The configured ontology profile (`src/ontology-profile.ts:681-683`, `src/ontology-profile.ts:715`), else the built-in `code-git` (`src/extract-git.ts:30-32`). The digest leaves out local paths (`src/ontology-guardian/digests.ts:107-127`) |
| `refs`, optional | Names and commits of the branches, sorted by name, when they were asked for (D6) |
| `provenance`, optional | One record for each reading, in the shape that exists (`src/types.ts:142-153`), sorted by its canonical JSON without `observed_at`, then by the whole one. It replaces `graph.provenance` (F13). `partial` is also set for a shallow clone |

- **Strict reader.** Every field but the last two is required. A field that is missing, unknown or of the wrong
  type is refused. A new field is a new schema. The header must not pass through `sanitizeMetadata`, which
  escapes HTML and cuts lists at 50 (`src/security.ts:405-431`): a merge of 51 repositories would lose one.
- **Total order.** `headers` is always a list, in the `graph` block. It is sorted by `repository`; then `commit`,
  `null` first; then the canonical JSON of the header without its `observed_at`; then the whole canonical JSON.
  Texts are compared by code unit (`src/graph-json-serialization.ts:5`). Headers that are equal become one. So
  two headers of one commit, for a code graph and an ontology graph, have one order.
- **Who writes it.** A build writes one header for each repository read. A rebuild writes it again, with its own
  commit. When it reads code only, as the hooks do, prose records can be older than that commit; the stale
  marker says so, as today (`src/hooks.ts:60`). `engram build --fragment` reads no source: it keeps the headers of
  the graph and adds the `provenance` of the fragment; on a new graph, `files_read` is 0.
- The date of reading stays in `provenance.observed_at` only (`src/extract-git.ts:120-129`).

`Extraction` (`src/types.ts:156-168`), `buildFromJson` (`src/build.ts:411-414`), the reader of an existing
graph (`src/build.ts:274-283`), `toJson` (its list of kept attributes is closed: `src/export.ts:358-364`) and
the merge driver must carry it. A writer refuses a graph without a header.

### 2.2 `merge-graphs`

1. **Input.** Graphs of the new format only. An older one is refused, with the name of the converter. A graph
   with `memory:` records is refused as today (`src/graph.ts:351`).
2. **One order of the inputs**, so that the order of the arguments never changes the bytes (today the first graph
   wins, `src/merge-graphs.ts:97-101`). The inputs are sorted by the canonical JSON of their headers without
   `observed_at`; then by the SHA-256 of the canonical JSON of the whole graph without `observed_at`; then of
   the whole graph. Two inputs that are equal under the last key are one input.
3. **Headers** are united and sorted (2.1).
4. **Communities.** In the order of rule 2, the numbers of each input start after the highest number given so far.
   The labels move with them: they are keyed by number (`src/community-labels.ts:85-97`). A record that two
   inputs hold keeps the community of the first.
5. **Records, edges and hyperedges** are joined under section 3, then sorted.
6. **Repository of a node.** It comes from its id, not from the folder of the file. The example
   `engram merge-graphs repoA.json repoB.json` (`README.md:360`) puts both graphs in one folder, so both get
   the same tag today. The field `repo` of a record holds this key, for a reader that takes ids as opaque; an id
   without a repository gives no `repo`. The same path in two repositories gives two ids: both files stay, with
   their symbols.
7. **One repository twice.** Ids hold no commit, so two versions of a file would be taken for one.

   | Headers of the repository | Result |
   | --- | --- |
   | Two commits | Refused |
   | One commit, all with `dirty: false` | Joined, also with two profiles (a code graph and an ontology graph) |
   | One of them has `dirty: true`, so also `commit: null` | Refused: nothing shows that both read the same files |

8. **The `graph` block** of the result holds the headers and the labels. `built_from_commit` and each other
   attribute describe one input, and are left out.

### 2.3 Git merge driver

It joins two versions of one graph. It keeps the headers of both, sorted (2.1). Such a graph has two headers of one
repository, and `merge-graphs` refuses it (rule 7) until the next rebuild, which writes one. Where the hooks are
installed, the one that runs after a merge does it at once (`src/hooks.ts:132-143`).

The driver keeps the community labels of the current side, and no longer unites both sides by number
(`src/merge-driver.ts:77-91`). Two formats: it stops, and the graph is built again. The common ancestor is
checked too although it is not used (`src/merge-driver.ts:108`): an older ancestor must be ignored, else the
first merge after the migration fails.

## 3. Collision policy

**Anchor**: the parts of an id before the escape (repository, path, kind, names, rank).

**A later reading is not a collision.** A run that adds to an existing graph (a hook, `finalize-update`,
`engram build --fragment`) replaces what it reads again. The values of the new record win, but a model or a program
never replaces a value read by code. A description or a citation that was added to the old record stays, as today
(`src/watch.ts:341-353`), and so does what a model said of an image (1.2, item 17).

When a file is read again without a failure, its old records that the same reader does not give any more are
dropped. Those of code have an id that starts with the id of the file, and no `place`; those of a model have a
`place`, or a `legacy:` id (1.2, items 3 and 16; 4.1). Today each old record is put back (`src/watch.ts:354`), so a
function that was removed from a file stays in the graph after a hook rebuild *(by reading)*. With the new ids, the
old text of an edited sentence and a rank `~2` that is gone would stay too.

The table is about the records of one run, and of graphs that are merged.

| Case | Result |
| --- | --- |
| Same id, same anchor | One thing. The records are joined field by field. A value read by code wins over any other; then the one of the first source file by code unit; then the first by canonical JSON. The other value is recorded. The label and the `place` of a prose record count as one field: taken from two records, they could lead the resolver to another id |
| Same id, other anchor, id made from code | **Error `graph-id-collision`.** Both records are named. Nothing is written; the old graph stays |
| Same `registry_` id, other `registry_id`, `registry_record_id` or `registry_partition` | Same error. The id folds the keys `A-1` and `A_1` into one, and the second row is skipped without a message (`src/profile-registry.ts:160-161`). It also leaves out the partition (`src/profile-registry.ts:171`), which other code counts as a part of the identity (`src/build.ts:210-212`, `src/entity-linking.ts:808-809`). A partition that is missing on one side is not another one |
| With D9(a): the same `key` on two `given:` ids of one repository and one owner, or two `key`s on one `given:` id | Same error. When a fragment updates a graph, the check is made on the result: a new `key` on one id is a later reading |
| Two prose records at one place, not kept apart by a term | One record. The other label becomes an alias. The diagnostic `prose-same-place` is recorded |
| An id outside the forms and the table of 1.1 | It is resolved by its door (1.2, item 18), or the record is refused with a diagnostic |
| An edge or a hyperedge that names a record that is not there | Dropped, with the diagnostic `edge-end-missing`. Today there is no message (`src/graph.ts:337`, `src/relation-replay.ts:42`) |
| Two rows of one `graph.json` with one id | Equal: one. Different: error on load |

Diagnostics use the shape that exists, `ExtractionMergeConflict` (`src/extract-git.ts:387-404`). They are
sorted, kept in the graph, shown in the report and counted on `stderr`. The count alone, as in F6, is not enough.

One admission function applies the table. It replaces each of these silent rules:

| Place | Rule today |
| --- | --- |
| `src/build.ts:433`, `src/graph.ts:331`, `src/extract-git.ts:351-354`, `src/merge-graphs.ts:102-104`, `src/merge-driver.ts:159`, `src/skill-runtime.ts:374-391`, `src/sheets-projection.ts:80` | last wins |
| `src/build.ts:465`, `src/build.ts:530`, `src/extract-git.ts:356` | last `provenance` wins: it becomes a list in the header |
| `src/cli.ts:548-559`, `src/skill-runtime.ts:551-600`, `src/skill-runtime.ts:1193-1260`, `src/direct-llm-extract.ts:98-130`, `src/skills/skill.md:365-367`, `src/skills/skill.md:394-396`, `src/cli.ts:1180-1186` | first wins |
| `src/watch.ts:68-82`, `src/skill-runtime.ts:347-361` | first hyperedge wins |
| `src/hyperedges.ts:89-96` | members of the hyperedges are united |
| `src/watch.ts:340-355` | new wins, old kept if absent |
| `src/extract-core.ts:2944-2952`, `src/profile-registry.ts:161` | second dropped |
| `src/build.ts:163-170`, `src/build.ts:301-352` | equal labels are joined and the shorter id wins. Kept only for prose records of one place |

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

1. **Backup first, mandatory, in its own folder**, of every file that the converter writes: the graph, labels,
   analysis, flows, `ontology/citations.json`, `ontology/reconciliation/*`, `wiki/descriptions*.json` and the
   folders of descriptions. Today's backup is best effort, is written over on the same day
   (`src/export.ts:59-69`, `src/export.ts:97-110`) and leaves out the last five (`src/export.ts:41-49`).
2. **No answer is waited for.** The converter stops when a folder of description or label instructions still waits
   for its answers (`src/node-descriptions.ts:68`, `src/community-labeling.ts:60`): they name old ids and old
   numbers.
3. **Code is read again**, at the commit that the graph gives (else the user gives it), with the old and the new id
   function on the same parse.
   A record that was overwritten is not in the old graph: it can be read again, not converted.
4. **What cost tokens or a human decision is carried**: descriptions, citations, records and edges read by a
   model, community labels, reconciliation decisions. A prose record gets its place from the quote of its
   citation, else from its label when the file holds it word for word, else a `legacy:` id and the status
   `unresolved`, until a model reads its file again. The share of the last case is `unknown`: the dry run gives it.
   With D9(a), a record that a program wrote is not prose: the converter takes its fragment again, with
   `--fragment <file> --owner <name>` once for each owner, and gives each record the id of that door (1.2, item
   18). All its fields stay. The converter stops when a record holds a `key` and is in no fragment, and names it:
   the user gives the fragment, or accepts the rules for prose.
5. **`split`.** What the old record held goes to the new record that has its `source_file`. An edge that ends on
   the old id is decided by its own `source_file`. If that is not enough, it is listed, not guessed.
6. **Reading a `split` entry later.** An erasure goes to **all** the targets: an erased record must never come back.
   Every other reader gets the list, as an ambiguous answer; it never takes the first one.
7. Check: number of entries + `unchanged` = number of nodes in the old graph, and each new id is in the new
   graph. Entries are sorted. A second run gives the same file.
8. An old id whose key can hold a secret (the test of lot 0a, 1.5) is not written in the table: its SHA-256 is,
   and a lookup hashes the id it is given.
9. A merged graph is refused: convert its sources, then merge again.

The table is the documented override that the id-diff guard asks for
(`spec/SPEC_ID_DIFF_REPUBLISH_GUARD.md:91`, section 7bis).

### 4.2 What breaks

The last column is the lot that does the work.

**Lookup order**, for every program that takes an id: exact id; id without its repository; old id, in the table;
key of a `given:` record; label. The first step that finds something decides. Several matches in that step, or
a `split` entry: the answer is a list, never the first one.

With D9(a), the key of a `given:` record is the end of its id without the escapes, or its field `key`. A caller can
ask for this field only, so that an old id with the same text does not answer first, and can name a repository and
an owner.

#### Files and formats

| Consumer | What breaks | Answer | Lot |
| --- | --- | --- | --- |
| Older Engram, new graph | Refused as an unknown format (`src/graph.ts:31-39`) | Wanted. All writers of one graph upgrade together, as for `/2` (`CHANGELOG.md:126`) | 4 |
| New Engram, older graph | Refused. A file without a format marker is accepted today, and so is a graph in memory, by the same check (`src/graph.ts:31-34`, `src/export.ts:297`) | The message names the converter. The check is split: a file must have the marker, a graph in memory need not | 4 |
| Format marker written as text | The portable check no longer knows a graph (`src/portable-artifacts.ts:357`). A TOGAF result that is not a graph file carries the marker (`src/togaf/evidence.ts:118`). Six skill files hold it (`src/skills/skill.md:1683`) | One constant (`src/graph.ts:12`) for all. The TOGAF result gets its own marker | 4, 6 |
| Topology signature | Written in six places: `src/export.ts:272`, `src/graph-json-serialization.ts:27`, `src/storage/postgres.ts:161`, `src/storage/sqlite.ts:181`, `src/storage/neo4j.ts:116`, `src/storage/spanner.ts:121`. Read in seven files, such as `src/watch.ts:391-399`, `src/qa.ts:819-828`, `src/temporal-recall.ts:227-236` | One function writes `topo/3`. An older signature means "changed" | 4 |
| `graph.provenance` | Read at `src/build.ts:276`, `src/watch.ts:227`, `src/temporal-recall.ts:376` | Read from the headers | 4 |
| Time slice | It keeps the `graph` block and signs again (`src/graph-time-slice.ts:266-274`) | The headers stay and the signature is `topo/3`. `window` says that the file is a part | 4 |
| `merge-graphs`, merge driver | Older graphs are refused. Files grow (below) and the driver stops at 50 MiB (`src/merge-driver.ts:29`) | Sections 2.2 and 2.3 | 5 |

**Size.** Estimated on the committed demo graph (`docs/studio/graph.json`, 5,420 nodes, 10,490 links): 6.5 MB
becomes about 10.2 MB. The topology signature holds each id and each edge in full; as a digest (`topo/3`), the
file is about 7.9 MB. The digest is part of the new format.

#### State files that hold ids

| Consumer | What breaks | Answer | Lot |
| --- | --- | --- | --- |
| Descriptions | The id is the key (`src/studio-assets.ts:196-206`), and is also in `target_id`, `node_content_hash` (neighbours or members) and `cache_key`, beside `graph_hash` (`src/wiki-descriptions.ts:146-201`). With new keys alone, each entry is stale (`src/wiki-descriptions.ts:275-331`) and is left out without a message (`src/wiki-descriptions.ts:338-367`): all texts would be paid for again | The converter computes the four values again on the new graph, for the entries that were fresh on the old one. The others stay stale | 7 |
| Description prompts | They show ids, and answers must copy them (`src/node-descriptions.ts:116-127`, `src/node-descriptions.ts:746-750`); an id with a mistake is dropped without a message (`src/node-descriptions.ts:259-260`) | Handles `n1`, `n2`, as in 1.2. An unknown one is recorded | 6 |
| Citations | Keyed by id (`src/citations.ts:561-581`) and signed over ids (`src/citations.ts:519-537`) | The converter writes keys and signature again | 7 |
| Community labels, analysis | Labels are keyed by number, and the numbers follow the order of ids (`src/cluster.ts:24-26`, `src/cluster.ts:229-235`): labels would move to other groups | `remapCommunitiesToPrevious` with translated ids (`src/cluster.ts:258-261`). The hook path does not call it today (`src/watch.ts:433`): it must | 5, 7 |
| Flows | Entry points, paths and flow ids hold node ids (`src/flows.ts:23-36`, `src/flows.ts:190-200`) | `flows.json` is built again | 7 |
| Reconciliation queue | `candidates.json` names ids and a graph hash (`src/ontology-reconciliation.ts:50-74`), and is stale with another hash (`src/ontology-reconciliation-api.ts:72-79`) | Built again | 7 |
| Reconciliation log and patches | Decisions name ids (`src/ontology-patch.ts:284-297`). A patch made on another graph is refused (`src/ontology-patch.ts:523`) | The log is not written again: its ids are looked up when it is read. A waiting patch is made again | 7 |
| Memory | The host names code ids in `code_targets`; one that is not in the graph is dropped without a message (`src/graph-memory-projection.ts:217`, `src/graph-memory-projection.ts:252-255`): each memory loses its `memory_about` edges | The targets pass the lookup first. One that is not found, or is `split`, gives a diagnostic | 8 |
| Annotation registry | The subject key holds the id (`src/status-confidence/annotation.ts:55-63`), link ids hash it (`src/status-confidence/link-id.ts:79-94`), and the digest of an entry covers it (`src/annotation-trust/parse.ts:100-101`) | Entries are never written again. Old ids are looked up when they are read. New ids are safe in a key: `%` and `/` are encoded (`src/status-confidence/annotation.ts:31-34`) | 8 |
| Extraction caches | The key has no version of the extractor (`src/cache.ts:208-220`): old ids would come back | A folder for each version of the extractor and each repository key | 6 |
| File names made from ids | Each other character becomes `-` (`src/wiki-description-generation.ts:135-140`, `src/ontology-output.ts:184-186`): `src/a/b.ts` and `src/a-b.ts` share a file, and a long id passes the limit of 255 bytes | The name is the first 32 hex digits of SHA-256 of the id. The id is in the file | 8 |

#### Exports and databases

| Consumer | What breaks | Answer | Lot |
| --- | --- | --- | --- |
| Wiki | Old ids in the analysis file are dropped with a count, and the export throws when none is left (`src/wiki.ts:404-427`) | The converter translates the analysis file | 7 |
| Sheets | An older graph is refused (`src/sheets-projection.ts:66`). Two rows of one id are joined (`src/sheets-projection.ts:80`). `resolveEntityReference` already takes a list of moves and refuses an ambiguous one (`src/sheets-projection.ts:124-137`) | Section 3 for the rows. The table gives that list. With D9(a), `key` joins the kept fields (`src/sheets-projection.ts:19`) | 8 |
| Cypher, Spanner, GraphML, SVG, canvas | They write ids and no header (`src/export.ts:453`, `src/export.ts:604`, `src/export.ts:735`, `src/export.ts:795`, `src/export.ts:903`). Cypher and Spanner add to what the database holds (`src/export.ts:462`, `src/export.ts:636`), so old rows stay beside new ones | The headers are written where the format has a place for them (comment, metadata). The Cypher and Spanner files say in their first lines that the old graph must be removed first | 8 |
| Push to Neo4j | The mode is fixed to `merge` (`src/export.ts:724`): old rows stay | The options take a mode; `replace` after a migration | 8 |
| PostgreSQL, SQLite, Neo4j and Spanner mirrors | The default mode is `merge` (`src/storage/postgres.ts:1082`, `src/storage/sqlite.ts:764`, `src/storage/neo4j.ts:410`, `src/storage/spanner.ts:528`): old rows stay. Their row about the graph has no place for a header (`src/storage/postgres.ts:991-996`, `src/storage/neo4j.ts:336-340`) | Push in `replace` mode after a migration. That row also holds the headers | 8 |
| Erasures, in PostgreSQL and SQLite | Keyed by the ids of nodes and of edge ends (`src/storage/postgres.ts:537-565`, `src/storage/sqlite.ts:417-445`): **an erased record would come back under its new id** | Translated before the push, to all targets (4.1, rule 6) | 8 |
| Vectors | Keyed by id (`src/storage/vector/pgvector.ts:115-121`, `src/storage/vector/postgres-exact.ts:42`) | Computed again | 8 |

#### Programs and people that ask by id

| Consumer | What breaks | Answer | Lot |
| --- | --- | --- | --- |
| MCP `get_node`, `get_neighbors` | Both fold case and take the first match (`src/serve.ts:501-526`, `src/serve.ts:434-446`, `src/serve.ts:528-550`): `B.ts` and `b.ts` are one | Lookup order | 8 |
| MCP `shortest_path` | It asks for "the exact node ID" but never looks one up (`src/serve.ts:839-861`) | Lookup order | 8 |
| `plan_blocked_by`, `plan_critical_path`, in MCP and CLI | Exact id only (`src/plan-graph/blocked-by.ts:11-15`, `src/plan-graph/critical-path.ts:27-32`, `src/plan-graph/cli.ts:62-65`): `lot-1` is not found | Lookup order: the key is enough | 8 |
| MCP `list_reconciliation_candidates`, `apply_ontology_patch` | They take ids (`src/serve.ts:1222-1239`, `src/serve.ts:1293`) | Lookup order for the first. The second refuses a patch made on another graph, as today | 8 |
| Ids in MCP answers | Cut at 256 characters (`src/serve.ts:228-230`, `src/security.ts:377-389`): a cut id cannot be used in the next call | Not cut | 8 |
| CLI `path`, `explain`, `tree` | Only labels and sources are compared (`src/cli.ts:569-585`) | Lookup order | 8 |
| Studio, old links | `?node=` (`src/ontology-studio.ts:646-650`) and `/api/ontology/entity/<id>` (`src/ontology-studio.ts:661-666`) find nothing. Exported pages hold old ids (`src/studio-export.ts:631-640`) | Lookup order. Pages are exported again | 8 |
| Studio, new ids | They hold `/`, `#` and `%`, and can end in `.ts`. Today the studio reads the prefix `class:` in an id (`studio/src/lib/classNodes.js:181`) and shows the id in its panel (`studio/src/components/EntityPanel.svelte:138`) | The studio takes every id as an opaque string: it reads nothing in it, builds none from another, and shows it only in its technical part (studio contract agreed with the design system, `CONTRAT.md`, section 16, point 2). What it shows comes from fields such as `label`, `source_file` and `repo`. With D9(a), the scene also carries `key` (`src/studio-scene.ts:257-299`, `studio/src/lib/graphAdapter.js:83`). The client encodes an id once and the server decodes it once, as today (`studio/src/lib/api.js:217`, `src/ontology-studio.ts:663`). An id never goes into a client route, where a last part with an extension is taken for a file (`src/studio-assets.ts:118-122`): it goes into the query, like `?node=` | 8 |

#### Producers and packages

| Consumer | What breaks | Answer | Lot |
| --- | --- | --- | --- |
| Fragments made outside Engram | Their ids become handles (`src/cli.ts:3618-3633`, `src/cli.ts:3755-3756`) | The doors of 1.2, item 18. The functions that make ids are exported | 6 |
| Planning records | Their keys are not ids of 1.1 (`docs/plan-graph.md:3`) | `given:` ids. A plan file without an owner needs `--owner` | 6 |
| Fragment validator | It refuses every new id (1.2, item 6). It is called before the cache is written and before each merge (`src/skill-runtime.ts:1180`, `src/skill-runtime.ts:297-318`), in the batch path (`src/extraction-batch.ts:1374`) and by the skills, and it is exported (`src/index.ts:488-499`). `extract --semantic` and `--backend` do not call it (`src/cli.ts:3755-3756`, `src/direct-llm-extract.ts:218-225`) | It keeps its caps and no longer judges the text of an id. The resolver follows it at every door (1.2, items 4 to 6) | 6 |
| Skills | They hold the id rule, a merge script and the format marker (`src/skills/skill.md:1683`). They ask the assistant to join the answers of its sub-agents in one file (`src/skills/skill-codex.md:257`) | One file for each answer, and commands in place of the scripts (1.2, items 2 and 4). Same release. Users run `engram install` again | 6 |
| Prose graphs | One idea read in 40 files is 40 records, not one. Records read in an image become attributes of its file | Decision D4 | 6 |
| Git-flow view, pull requests | Without branch records, the view loses names and unmerged branches, and the edges of a pull request to its branches have no end (`src/extract-gh.ts:228-233`) | Decision D6 | 3 |
| TypeScript API | `extract` (`src/index.ts:460`), `codeFileNodeId` and `buildCodeFileNodeIdMap` (`src/index.ts:464-465`), `toJson` without a header | Decision D8 | 3, 4 |
| `@sentropic/engram-live` | It compiles a closed list of modules, `src/extract-core.ts` among them (`scripts/build-live.mjs:213-218`): new ids and arguments | The module of forms joins the list. Its own prerelease; consumers pin exact versions (`docs/operations/live-package-release.md:25`) | 10 |
| Graphs in this repository | `docs/studio`, `worked/*/graph.json`, two fixtures of `tests/fixtures/multi-links` | Built again | 10 |
| Other repositories | Uses of exact ids in sentropic, h2a, track and cluster-mesh are `unknown` | Each owner checks before the upgrade | 10 |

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
| `HEAD` read when the file is written (`src/export.ts:244-251`) | Read once, at the start |
| Absolute paths in keys and ids (`src/repo-key.ts:106-109`, `src/extract-core.ts:6751`, `src/extract-core.ts:6812`), URL rewriting, list of files (F3) | Sections 1.4 and 1.5 |
| Hyperedges and graph attributes written in arrival order (`src/export.ts:374`, `src/graph.ts:367-378`) | Sorted |
| Order of the arguments of `merge-graphs` (`src/merge-graphs.ts:97-101`), one `provenance` for several readings (F13) | Orders of 2.1 and 2.2 |
| Line ends of the checkout, in a hashed text | Lines first, then the text rule on each block (1.2) |
| Cache without a version (`src/cache.ts:208-220`) | A folder for each version and each repository key |
| "Last wins" and "first wins" | Order of section 3 |

Limits. A new call to a model may give other records: the promise covers code, and prose whose fragments are in
the cache. Another Engram version changes the header, by design. Two checkouts with other line ends have the same
*ids*, not always the same bytes. In a graph updated step by step, each thing has the *id* of a full build, but the
bytes can differ: community numbers follow the last graph, and an old edge whose two ends still exist is put back,
as today (`src/watch.ts:356`), with the `name:` record where it can end. A shallow clone holds less history, so it
gives another graph: it must be marked `partial`, which only an explicit bound does today
(`src/extract-git.ts:1341-1351`). Two versions of Node can differ on a character that Unicode added between them:
whether it is a letter, and its lower case.

## 6. Options

Each row changes a public contract, so each one is an **OWNER DECISION**. "Parts" are the parts of this spec that
another answer changes.

| # | Choice | Options and consequence | Recommendation | Parts |
| --- | --- | --- | --- | --- |
| **D1** | Where the new ids go | **(a)** New format `engram-graph/3` and a converter: older writers are refused, all upgrade together. **(b)** Same format, ids changed in place: an older writer accepts the file, mixes both kinds of id and drops the header. **(c)** Old ids kept, a second field `uid`: nothing breaks, but the join still uses the old id, so records are still lost | **(a)** | 2, 3, 4 |
| **D2** | Form of the ids: two separate answers | *Path.* **(a)** Readable: longer files, ids that people can read and search. They carry the names of folders and files, so a copy that is cut for an audience must remove or replace ids like any other name (studio contract, rule 10 of section 8.2). **(b)** Hash: short, but a table is needed to read any graph. It hides a path only from a reader who cannot guess it, and the names after `::` stay readable. The studio works with both: it takes every id as an opaque string (4.2). *Second declaration of one name.* **(r)** Rank in the file: simple, but a new overload placed before the others shifts their ranks, and what is keyed by id (description, citation) then sits on another overload. **(s)** Signature: stable when the order changes; it needs a rule for each language, and a change of a parameter changes the id | **(a)** and **(r)** | 1.1 |
| **D3** | Key without a remote, fork, rename | **(a)** First commit, and an optional key in `engram.yaml`. The ids of commits and branches of a repository without a remote change once. Two projects started from one template commit share a key: `merge-graphs` refuses them (2.2, rule 7) until a key is set. A history rewritten from its first commit changes the key. **(b)** Today's path hash, and no setting: these ids do not change, but two computers never agree, so criterion 4 fails without a remote, and a fork or a rename always gives another key | **(a)** | 1.5 |
| **D4** | One idea in several files | **(a)** One record for each place, no link: exact, but the hubs of prose graphs go away. **(b)** The same, plus one `term` record for each term that code found in the text: hubs stay, and their text is always text of the files. But the model still picks the words: `color token` in one file and `color tokens` in another give two hubs, another run can pick other words, and a name that is not in the sentence gives no hub. **(c)** One shared record, as today: against E1 | **(b)** | 1.2, 3, 4.2 |
| **D5** | Collision | **(a)** Error for code and registry rows, recorded diagnostic for prose. With the forms of 1.1, code can only collide by a bug; two registry keys that fold into one, or one key in two partitions, stop the build or the merge until someone changes the registry. **(b)** Diagnostic for all: the build always ends, and a wrong graph can be published | **(a)** | 3 |
| **D6** | Git history by default | **(a)** Commits that the read commit reaches, no branch record: criterion 4 holds between two clones. By default the Git-flow view then draws the longest line as trunk (`spec/SPEC_GITFLOW_VIEW.md:53-57`), without branch names or unmerged branches, and `ON_BRANCH` (`src/extract-git.ts:1325-1336`), `FROM_BRANCH` and `INTO_BRANCH` edges are gone. An option brings branches back and lists them in `refs`. **(b)** Active branches, as today: the view and these edges stay, but criterion 4 fails when a local branch moves or 30 days pass | **(a)** | 2.1, 4.2, 5 |
| **D7** | Release | **(a)** 0.39.0, with the converter in the same release. **(b)** 1.0.0: a clearer sign, but it also promises the stability of every other contract. In both cases the table stays readable for as long as annotation entries hold old ids; only the converter can retire | **(a)** | 4.3 |
| **D8** | API | **(a)** Calls keep their form. `extract(paths)` finds the top level and the key itself, and options can set them. `extract` makes the header and `buildFromJson` carries it; `toJson` refuses a graph that has none, so a program that makes a graph by hand fails when it runs, with a message that names the function to call. `codeFileNodeId` and `buildCodeFileNodeIdMap` are removed for the table of 1.4. **(b)** The key, for `extract`, and the header, for `toJson`, become mandatory arguments: each caller must change, the script of E1 included, and TypeScript shows where | **(a)** | 2.1, 4.2 |
| **D9** | Graph written by hand, where each element has its own `id` and `key` | **(a)** The id changes and the field `key` is guaranteed: kept as it was written, held by one record only for one repository and one owner, and found by a lookup, as the own id is. Only a tool outside Engram that compares ids as text must change: it reads `key`, or translates once with the table. With D5(a), one `key` on two ids stops the build or the merge, also when an element gets a new own id and keeps its `key`. **(b)** The id also stays as written, in a graph declared as hand-written: a tool that compares ids keeps working, but 1.1 needs a form without a prefix, known by a field and not by its text, and two graphs that hold one own id can no longer be merged. The changes for `key` are still needed. **(c)** The field `key` becomes the end of the id: one name for each element, but the own id then counts in its fragment only. A view that cites the own id of an element added after the migration finds nothing, and an edge to an element that is not in the fragment is dropped | **(a)** | 1.1, 1.2, 1.4, 2.2, 3, 4 |

Not open, because E1 or the brief settles them: the repository is in the id of each file, of each symbol and of
each thing read in prose; the model never gives an id; nothing is overwritten in silence; each graph has a header.

## 7. Tests and lots

### 7.1 Tests

**Criterion 1 — the two invented files give two file records and two functions**

- T1 `src/x/index.ts` (`one`) and `lib/x/index.ts` (`two`), through `extract` and `build` as in the script of
  E1: 4 records in, 4 kept.
- T2 Pairs that share an id today: `index.ts` and `index.md` in one folder, `a-b.ts` and `a_b.ts`, `B.ts` and
  `b.ts`, a type `Types` and `types.ts`, two Go folders `util`.
- T3 In one file: `A.render` and `B.render`, one name in two namespaces, an overload. All kept, also through
  `engram build --fragment`; a call to the overloaded function still has its edge.
- T4 Property test on the module of forms, for each slot: read back gives the parts; no two inputs share an id; a
  symbol id starts with the id of its file; a second spelling is refused. The inputs hold each character of the
  lists of 1.1, bytes that are not UTF-8 in paths and in repository keys, IPv6 hosts, and repository keys with `%`,
  `#` and a space. Fixed cases: heading `A/B`, and `B` under `A`; heading `Foo~2`, and the second `Foo`; identifier
  `A/B`, and `A` with term `B`; `file:repo:[2001:db8::1]/a/b#src/x.ts::function/one`, whose file is `src/x.ts`.
  Refused: each form with an empty part, and a path with a segment `.` or `..`.
- T5 Prose.
  - Two fragments with one model id, in two files: two records. The id that a model gave to a record never appears
    in a graph, even when it has a form of 1.1.
  - `R12` gives `rule/`, a sentence without identifier gives `quote/`. The label `R12` gives `rule/R12` without a
    term. A numbered list or a second `R12` added after a block changes no earlier id.
  - One clause in the rules `R1` and `R2`: with `block`, the right rule; without it, no record and
    `quote-ambiguous`. A short quote that fits two sentences: the same result. A quote that fits none: no record and
    `quote-not-found`.
  - Two equal sentences: one record with two places. The same file with CRLF, with CR alone, with tabs, with other
    list numbers or with other marks of emphasis: same ids.
  - Two labels in one sentence: two terms. `authservice` and `AuthService`: one id. `_AuthService_`,
    `*AuthService*` and the same name between back quotes: the term `AuthService`. `service` is no term in a
    sentence that holds only `auth_service`. Two labels that are not in the sentence: one record and
    `prose-same-place`.
  - With D4(b): one term in two files gives one hub with two edges; `color token` and `color tokens` give two.
- T6 A broken escape, injected: error `graph-id-collision`, both records named, old graph intact. One test for
  each place of section 3. Registry keys `A-1` and `A_1`, and one key with two partitions in two graphs: same error.
  An edge without an end: `edge-end-missing`.
- T7 A rebuild of one changed file gives, for this file, the ids of the full build, also after a function or the
  second of two overloads was removed from it; the records that a model read in it stay. After a code file and a
  document are deleted, the graph holds as many `file:` records as `files_read` says. A build from a folder below
  the top level keeps its `MODIFIES` edges.

**Criterion 2 — as many file records as files read**

- T8 A folder with a supported, an empty, a failing and an unsupported file, in the default scope. Their paths hold
  an accent, a space, a comma, a `"`, a `\` and, on Linux, a byte that is not UTF-8. Number of `file:`
  records = `files_read` = number of files given. A change of each file is seen by the hooks and by the CLI.
- T9 A `.sln` that names a missing project adds no `file:` record.
- T10 The design system at `78ad25b317`, at release, by the owner of that repository. Not run here.

**Criterion 3 — after `merge-graphs`, both files and both headers**

- T11 Two repositories with `src/index.ts`, both graph files in one folder: both files, both symbols, both
  headers, right repository on each.
- T12 51 graphs: 51 headers. Three graphs, two of them of one commit with two profiles, in all six orders: same
  bytes, community numbers and labels included. One graph given twice changes nothing.
- T13 Refused: one repository at two commits; twice at one commit with one `dirty: true`; twice with
  `commit: null`; an older graph; a graph without a header; a header with an unknown field.
- T14 Communities of both graphs stay apart, each with its label.
- T15 Git merge: both headers are kept, and the rebuild after the merge writes one; an older common ancestor is
  ignored.

**Criterion 4 — the same commit read twice gives the same bytes**

- T16 Two clones in two folders, cold cache then warm cache, files given in another order, another clock: only
  `observed_at` differs. `dirty` is `false`, also with a submodule and a link to a folder; it is `true` after an
  edit, after a file is deleted, with an untracked file that is read, and outside Git. A shallow clone gives
  `partial: true`.
- T17 Between the two readings: a new local branch, an `insteadOf` rule, 31 days. With branches asked for, `refs`
  lists them and no edge lacks its end.
- T18 The repository key. Remotes with a user, a password that holds `@`, a token in the user part, in the query
  and in the fragment, each for GitHub, another HTTPS host, `ssh://` and `user@host:path`, and a token that
  comes from an `insteadOf` rule: no key, id, header, tag, edge, table or message holds the secret. The ordinary
  remotes keep their key. An old commit, branch or pull request record with a secret in its key, in each of the
  three places, is gone after one rebuild; one with a clean key stays. An alias is expanded, also when its user name
  holds a dot. A copy without a remote keeps its key. A shallow clone without a remote gives
  `repository-key-not-portable`.

**Migration**

- T19 The table: sum of entries, `split`, `unresolved`, second run identical. Each file of the backup is restored
  byte for byte. The converter stops when answers are waited for.
- T20 Descriptions stay fresh without a call to a model, and citations, labels and decisions stay on the same
  thing. A memory that names an old id keeps its `memory_about` edges; a lost target gives a diagnostic. An old id,
  an exact id and an id without its repository find the new record in each MCP tool of 4.2, in the CLI and in the
  Studio. A `split` id gives a list everywhere. An id with `#`, `/`, `%` and `.ts` passes the Studio API.
- T21 An erased record does not come back after a push, in PostgreSQL and in SQLite, and an erased `split` id
  erases all its targets. An annotation entry keeps its digest and finds its subject.
- T22 The resolver and the checks of a fragment.
  - A fragment that is resolved once and one that is resolved twice hold the same bytes.
  - `merge-semantic` with ids in `--cached` and handles in `--new`, then `merge-extraction` and
    `extract --semantic` on the result: no record is lost and no handle is left. The same through `finalize-build`,
    `--backend` and the batch path.
  - Two answers that use the handle `n1` for two things: two records, each with its own edges. One answer that does
    it: both records, no edge from `n1`, and `handle-ambiguous`.
  - A group of functions that a model read keeps all its members. A document that a model reads again after a change
    keeps no record of its old sentences, and no `legacy:` record.
  - The caps still refuse a fragment that is too large. An id longer than 256 characters passes.
  - One fragment for each row of the table of doors. With `id_scheme` and `provenance`, it is refused when one id
    does not have a form of 1.1. With an owner only, each key, such as `lot-1` or `req:12`, becomes a `given:` id,
    also at the ends of edges and in hyperedges; an id of a file and a `conversation:` id stay.
- T23 Exports: wiki, Sheets, Cypher, Spanner, GraphML, SVG, canvas, flows and time slice hold only new ids, and the
  headers where they have a place. A push in `replace` mode leaves no old row, in the four databases and through
  `pushToNeo4j`. All writers give one `topo/3`.
- T24 File names: `src/a/b.ts` and `src/a-b.ts`, and an id longer than 255 bytes, give separate files that can be
  read.
- T25 The table of 1.1, item 8: each connector (registry, memory, conversations, class hierarchies, application
  context) gives only ids that the table or a form knows. A symbol of `registry.ts` is not taken for a registry row.
- T26 Planning records: `plan.json` with an owner gives `given:` ids; `engram plan blocked-by lot-1` and the MCP tool
  find them by key; without an owner the file is refused with a clear message.
- T27 Keys written by hand, with D9(a). A fragment with an owner holds `el-1` and `el-2`, both labelled `Payments`,
  with the keys `sample-repo/payments` and `other-repo/payments`, an edge between them, and a `source_file` that is
  not in the table of 1.4.
  - After the build, a hook rebuild, a Git merge, `merge-graphs` and the converter, each is there once, with its own
    `key`. The scene and the rows of Sheets hold it.
  - `el-1`, `sample-repo/payments` and the new id find the same record in the CLI, in each MCP tool of 4.2 and in the
    Studio. In a graph without the table of 4.1, an own id equal to the `key` of another record gives a list of two.
  - Two repositories with one `key`, merged: two records. The `key` gives a list; with a repository, one record.
  - `graph-id-collision`, old graph intact: one `key` on two ids, in one fragment or between a fragment and the
    graph; two keys on one id, in two versions of a graph. In a later fragment, a new `key` on one id replaces the
    old one.
  - The converter stops on a record that holds a `key` and is in no fragment. A `key` that a model writes on a prose
    record changes no answer.

These tests pin the old form and change with it: `tests/extract-file-node-id-spec.test.ts:33`,
`tests/extract-root-symbol-ids.test.ts:28`, `tests/extract-dart-stem-ids.test.ts:29`.

### 7.2 Lots

Each lot starts with its failing tests. One subject for each commit.

| Lot | Content | Tests |
| --- | --- | --- |
| 0a | Credentials in the repository key. **The only part that can ship before the rest** | T18 (secrets) |
| 0b | Rest of the key: `insteadOf`, `%XX`, first commit, optional key | T17, T18 |
| 1 | Module of forms: make, read, escape, table of the other prefixes. No caller | T4, T25 |
| 2 | Header: type, strict reader, order, commit at the start, one version helper. Admission function. No caller | T6, T12, T27 (units) |
| 3 | Table of file ids; paths from Git; AST, Git and corpus code on it; names of 1.3; imports; Git history; counts of edges before and after | T1, T2, T3, T7, T8, T9 |
| 4 | Build, load and write: admission, header, format `/3`, one marker, `topo/3` in the six places, time slice. **Ships with lot 3**, never alone | T1, T3, T6, T13, T23 (signature, slice) |
| 5 | `merge-graphs`, merge driver and its hook, hyperedges, communities | T11, T12, T13, T14, T15 |
| 6 | Prose: handles, one resolver at every door, quotes, places, terms, doors, the field `key` (D9), fragment validator, description prompts, skills, caches | T5, T7 (records of a model), T22, T26, T27 |
| 7 | Converter and table; descriptions, citations, labels, analysis, flows, reconciliation | T19, T20, T27 |
| 8 | Consumers: MCP, CLI, Studio, memory, annotations, exports, mirrors, erasures, vectors, file names | T20, T21, T23, T24, T27 |
| 9 | Determinism | T16, T17 |
| 10 | Documentation, changelog, graphs of this repository, `engram-live` prerelease, release | T10 |

Lots 0b and 3 to 9 are one release: a graph between two of them would hold both kinds of id.

## 8. Not covered, not verified

- `unverified`: the counts of E1 (2,875, 478, 133, 19 and 296), and the count of the design system at
  `78ad25b317`.
- `unverified`: the consequences marked *(by reading)*. T3, T7, T8 and T22 settle them.
- `unknown`: uses of exact ids in other repositories; the share of prose records that end as `unresolved` or
  `quote-ambiguous`; the extra output tokens of the quotes and of `block`; the number of edges that existed only
  by a collision; whether a graph that was already published holds a token; whether the programs that write a `key`
  give the same own ids at each run (D9).
- Not covered: ids inside the ontology output (mentions, evidence, canonical entities, and relation ids that hash
  them, `src/ontology-output.ts:396-404`); what the batch path does after its chunks are joined; `source_file` of PDF,
  OCR and transcript texts; terms in a language written without spaces, which are never found; the ids that the corpus
  pilot makes for its own files (`src/corpus/pilot-ast.ts:165`): no code of `src/corpus/` writes a `graph.json`.
- Not covered: a `conversation:` id hashes a local path (`src/conversations.ts:222-224`), and the `provenance` of
  conversations holds that path (`src/conversations.ts:448`). A graph with conversations differs between two
  computers.
- Not covered: an id for links. The studio contract asks for one (`LinkId`), E1 does not. An edge has none today
  (`src/types.ts:102-103`), and two records can have several edges (`src/graph.ts:302`).
- Not covered: a `registry_` id holds no repository. In a merged graph, two repositories with one registry name and
  one row key share a record: right for a shared registry, wrong for two different ones. The values that differ are
  recorded (section 3).
- Not covered by D9(a): a `key` on an edge or a hyperedge; the Cypher and GraphML files, which write a closed list of
  fields (`src/export.ts:462`, `src/export.ts:771-774`); the removal of a `given:` record that its program no longer
  gives. It stays in the graph with its `key`, as today (`src/build.ts:514-536`).
- Out of scope: request E2.
