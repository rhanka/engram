# Engram long-document source format

`document-long/0.1.0` stores one version of a long document as ordered content, provenance and open questions. Chapter order and subject-based reading paths use the same body. Renderers use the same source for screen, print and object indexing.

## Files and identity

All files are UTF-8. The names of the part files carry no meaning.

| File | Records |
| --- | --- |
| `volume.json` | Volume identity, default readership, related volumes, part order and reading paths |
| A part file | `id`, `genre`, `numero`, `titre`, `corps`, `trace`, `points`, and optional `objets` |
| `sources.json` | `{ sources: [...] }`, including the source identified by `original` when present |
| `valeurs.json` | Optional `{ valeurs: [...] }` for values used in the document |
| Statement files | Original statements in JSON Lines, addressed through a source's `enonces` |

The manifest has `id`, `format: "document-long/0.1.0"`, `prefixe`, `titre`, optional `sousTitre`, `reference`, `version`, `date`, `langue`, `statut`, `diffusion` and optional `original`. Each `autresVolumes` entry carries `id`, `numero`, `titre` and `reference`. Each ordered `parties` entry pairs the part's `id` and its relative `fichier`. Part genres are `liminaire`, `chapitre` and `annexe`. Part and heading numbers are display strings or null.

The `version` field records the author's own version of the document.

An ID begins with the volume's `prefixe` and contains only unaccented lowercase ASCII letters, digits and hyphens, up to 96 characters including the prefix. Allocate IDs independently of content, number and position. IDs identify volumes, parts, reading paths, blocks, list items, rows, figure elements and links, questions and choices. IDs are unique across these entities and across related volumes, using case-insensitive comparison. Keep the ID on the surviving first fragment of a split or merge. Preserve it when an object moves or its wording changes. Record removal as `retiré` in the trace and reserve the ID permanently. These rules apply to question choices as well.

Column keys are independent of the column's title and ordinal position. A key is unique within its table, contains lowercase ASCII letters, digits and hyphens, and has at most 32 characters. As an author rule, keep it for the life of the column. A cell is addressed by its row ID and column key.

## Body

| `type` | Content |
| --- | --- |
| `titre` | `niveau` 2, 3 or 4, `numero`, `texte`. Level 4 is intended for unnumbered headings. |
| `paragraphe` | `texte` |
| `liste` | `ordonnee` and `items`. Each item has `id`, `texte` and optional nested `items` of the same list kind. |
| `tableau` | `titre`, `nomLigne`, `colonnes`, `lignes`, optional `sansEnTete` and optional `sorte: "fiche"` |
| `figure` | `numero`, `legende`, `question`, `genre`, `lecture`, `boites`, `liens`, optional `grande` |
| `encadre` | `sorte` (`note`, `règle`, `essai`), `titre` and nested `corps` |

Every block has an `id`. Text is plain Unicode with ordinary U+0020 spaces. Use Unicode superscripts and subscripts where possible, such as m² and CO₂, or spell them out. Put remarks in an inset. HTML, Markdown, emphasis, formula notation, note markers, output page references, layout dimensions and styled colors are outside this format. The renderer handles spacing, typography and pagination. Parts, blocks, items, rows and cards may use `objets` for index links. Rows may also use `objetsCellules`, mapping column keys to object IDs.

For a table, `colonnes` entries contain `cle`, `titre` and optional `alignement`. Each row has `id` and `cellules`, a map from keys to text or a list of lines. `nomLigne` is an ordered list of column keys. Join the corresponding cells to get the row's display name. All components must be present and the resulting names must be unique within the table. The table title is required for navigation and accessibility, including when the source table had no title.

For a figure, `legende` contains the caption text without the generated figure label. `question` states what the figure explains and `lecture` describes the diagram in words. Each `boites` entry has `id`, `mots`, `forme`, `type`, `colonne`, `ligne`, `parent` and optional index-only `classe`. Coordinates are zero-based integers on a common grid. A frame is a `cadre`. Cards have `parent: null` or the ID of their frame. Each grid position holds at most one card. A frame starts at the minimum column and row of its cards and immediately precedes them as a contiguous run in `boites`. Frames are nonempty and disjoint. The order of `boites` supplies the reading order. Each link carries `id`, `de`, `vers`, `mot`, `relation` and boolean `pointe`. Link ends belong to the same figure and can be cards or frames. Use `mot: null` or a short label.

| Figure field | Allowed values |
| --- | --- |
| `genre` | `structure en couches`, `vue en blocs`, `réseau`, `processus`, `organisation` |
| `forme` | `boîte`, `élément`, `étape`, `cadre` |
| `type` | `business-actor`, `business-role`, `business-process`, `business-object`, `application-service`, `application-function`, `application-component`, `application-interface`, `data-object`, `artifact`, `technology-service`, `node`, `device`, `equipment`, `facility`, `communication-network`, `path`, `grouping`, `requirement`, `constraint` |
| `relation` | `composition`, `aggregation`, `assignment`, `realization`, `serving`, `access`, `influence`, `triggering`, `flow`, `association`, `specialization` |

The limit is four columns, four rows and sixteen cards. As an author rule for a new large drawing, create an overview followed by linked details. Append a letter to the overview number for each detail. Set `grande: true` when an original drawing must be retained above the limits. The checker refuses it within the limits and on figures marked `ajouté` or `remplacé`.

## Reading paths and cross-references

A section starts at a heading and ends before the next heading of the same or higher rank, or at the end of the part. `parcours` entries have `id`, `titre` and `etapes`, an ordered list of part and heading IDs. A path cannot repeat a step or contain both a step and an ancestor of that step. A whole-part step covers that part's sections. A section step also covers its subsections. The checker lists uncovered section IDs in document order.

Paragraphs, list items, tables, rows, figures and cards can carry `renvois: [{ mots, vers, volume?, colonne? }]`. Match `mots` exactly once in the item or paragraph text, table title, figure caption, card text or the row cell selected by `colonne`. An explicit reference anchors relative wording such as “the next table.” A target number in linked words must agree with the target or a containing section or part.

For an in-folder object, use its ID as `vers`. An off-folder target uses `volume` and `vers` together. Declare the other volume in `autresVolumes` and use its first part ID when linking to the whole volume. To link to an omitted part of an extract, use the current volume ID. An explicit current volume ID is invalid for an object present in the folder. Supply the other volume's manifest to check that the remote object exists. The checker reports the reference as unresolved if the other volume is unavailable or the target is outside the current extract.

## Provenance, values and readership

Each trace entry has `bloc` and `etat`. The states are `gardé` for unchanged text, `adapté` for revised text, `remplacé` for substituted content, `ajouté` for new content and `retiré` for removed content. Except for `gardé`, provide a `raison`. `sources` gives source IDs and `valeurs` gives value IDs. A retired entry may record its preceding block in `apres` and the last text of an originally new passage in `dernierTexte`.

In a complete source, each part heading and body passage has one effective entry. A row, card or diagram link can inherit the table or figure's trace. Rows and cards under a `gardé` parent require their own quotes. Links and list containers have no quotation text of their own. `ajouté` entries omit `origine`. Other states with an original passage cite it in `origine`.

A citation uses Engram's `OntologyCitation` locator and quote fields. Supply `source_file`, `quote`, and a `page` or `section`. Use `paragraph_id` for the statement ID when available. `figure_id` and `docSha` are optional. `excerpt` is invalid. An original statement has `id`, `page`, `section`, `genre` and `mots`. `quoteSpan: [start, end]` identifies a substring using UTF-16 offsets with an exclusive end. A quote with no span covers the whole statement. Quotes must occur at their stated locations. Overlapping citations are allowed and together must cover each printable statement. Coverage exemptions match French statement genres case-insensitively. The exempt genres are `trait` or `traits` followed by `figure` or `dessin`, with an optional `de` or `du` between the words, and `en-tête de page`, `en tête de page`, `pied de page` and `table des matières`.

Compare a kept passage to the joined quotations, ignoring whitespace and table cell separators. Compare a heading with its number, ignoring the period directly after a part number. Compare a table's header cells and rows; its supplied navigation title can be new. Compare a figure's caption after removing the generated label from the original caption. An adapted passage has changed words. An adapted figure can retain its caption if the reason explains the changed drawing.

Source records have `id`, `genre`, `titre` and `diffusion`. Source genres are `original`, `public`, `plan`, `règle`, `calcul`, `mesure` and `réunion`. Optional fields include `editeur`, `edition`, `url`, `lu_le`, `fichier`, `pages`, `sha256` and `enonces`. Record `url` and `lu_le` for public material. Value records contain `id`, `nom`, `texte`, `valeur`, `unite`, `sources` and optional `condition` and `calcul`. As an author rule, supply the measurement conditions in `condition` for performance values.

Readership goes from `public` through `partenaire` to `interne`. Trace entries and questions may override the volume's `diffusion`. They can cite only sources available to their effective readers.

## Open questions

A question is a `point-ouvert` record with its own `id` and a `bloc` in the same part. Provide `texte`, `pourquoi`, `hypothese`, `quiRepond` (a role), and `etat` (`ouvert` or `repondu`). `reponse` is null or contains `texte`, `date` and optional `source`. `portee` records related `objets` and `blocs`, and may name a table cell's `colonne`. `reprend` can name a recorded disagreement. The renderer places a question after its anchor, or after the enclosing list, table or figure for an item, row or card.

Use optional `options: [{ id, libelle, consequence }]` for choices. When present, `recommandee` names one of the question's choices by ID. Legacy records can use `consequences: [{ id?, si, alors }]` and recommend a legacy choice by ID when `options` is absent. A legacy list can omit all choice IDs. Within a list, choice labels must be distinct. Questions can use `renvois`, including the same `volume` and `vers` pair for an external target. Add `mots` when the link is anchored in the question text.

Count text lengths in Unicode code points. A question's `texte` has at most 200 code points, and its `pourquoi` and `hypothese` have at most 2000 each. When `options` is present, it contains 2 to 12 entries. Each option's `libelle` has at most 300 code points and its `consequence` has at most 2000. For each violation, the checker reports an error with the question ID, the field, the observed length or count, and the applicable limit.

Assign a new ID when an option's meaning changes. Retire the previous ID and never reuse a retired ID. Authors apply this rule across revisions.

## Rendering, editions and comment anchors

Produce editions and extracts from one source. The body has the same text and IDs in each edition and has no `diffusion` field, including on section headings. Edits such as removing restricted traces, questions or sources are file transformations performed when generating an edition. An edition may omit `original`, the statement files, optional index data and all trace entries. The checker validates the records present in such an edition. Full trace completeness is checked on source volumes identifying their original.

On the document element, set `data-document-id` from `volume.id`, `data-document-version` from `volume.version` and `data-document-title` from `volume.titre`. Set `data-anchor-id` from each passage's ID. Derive `data-anchor-label` at render time in canonical part and block order:

1. Name the enclosing section with its displayed number and title. Use the part's number and title when there is no enclosing heading. For an unnumbered section, use its title in the context of the closest numbered heading or part.
2. Append the passage type and its one-based position among passages of that type within the section. For example, a section's second paragraph can be labeled “6.2 Loading orders, paragraph 2.” Use the table title and the composed row name for a row. Use the figure number and caption to give context to a card, frame or link. A question or choice uses its associated passage's context.
3. Compute labels consistently across navigation modes and editions using the source order. A label is display metadata and may change with wording or numbering.

The source has no label field for comments. A thread identifies its passage by anchor ID and preserves an exact quote. Render origin and reason anchors as `<block>~origin` and `<block>~reason`. Use `<table>~column~<key>` as the DOM ID of a column header. The character `~` is reserved for these generated identifiers and forbidden in source IDs.

## Checker

Run `engram document check <volume.json>`. Repeat `--other-volume <volume.json>` for each additional manifest to check. The checker exits with `0` when there are no errors and `1` for a validation or file-read error. If a file in the main volume fails to load, the checker reports the load error and skips validation of the assembled volume.

The checker writes validation errors and unresolved-reference warnings to stderr as `<id> [<code>] <message>`, using the offending ID when available. Unresolved references use `ref.unresolved` and count toward the cross-reference total. They leave the exit status at `0` when there are no errors.

The checker writes the following four summary lines to stdout, including zero counts.

```text
Sections outside all reading paths: <comma-separated IDs or none>
Inherited trace entries: <count>. Cross-references: <count>.
Legacy choices without IDs: <count>.
Document check: <count> error(s).
```

A single snapshot can detect obvious title-derived volume IDs and obvious title- or position-derived column keys. The checker checks original coverage when statement files are available and verifies external target existence when the other volume is supplied.

Author rules include allocating IDs independently of content, keeping IDs and column keys across revisions, and using role names in questions. For new large drawings, authors organize the overview and numbered details. Authors supply measurement conditions for performance values.
