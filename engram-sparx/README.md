# engram-sparx loader — engram models into Sparx Enterprise Architect 17.1

Turns an engram model into an **artefact set** for Sparx EA on a workstation where only EA itself is available:

| Output | What | Status |
|---|---|---|
| `<name>.js` | EA JavaScript console builder (primary) | Built from automation calls proven on the target EA 17.1, plus flagged ones (table below) |
| `<name>.xmi` | EA-flavoured XMI 2.1 for *Import Package from XMI* (**experimental**) | Well-formed and self-consistent; **not round-tripped through EA, and outside the integrity guarantee** (see *Operator procedure*) |
| `<name>.model.json` | The normalised `engram-sparx-model/1` input, with its entry, fingerprint and references | For review and diffing |
| `<name>.set.json` | The manifest of the set: `{ entry, fingerprint, files: { "<name>.model.json": sha256, "<name>.js": sha256, "<name>.xmi": sha256 } }`, plus, for a model with prerequisites, `requires: { "<entry>": { fingerprint, files } }` — the exact sets it was generated against | What identifies **this generation**: checked when the set is used as a prerequisite and, by hand, at delivery |

engram stays the source of truth; EA is a projection. The loader reads the bundles and never writes into
`ontologies/`. Outputs go to the directory given by `--out` (a host adapter may give it a default, e.g. a git-ignored
`dist/sparx/`): they are rebuilt from a reviewed commit, not versioned.

## Generate

```sh
npm ci                                                          # in the package directory
node sparx.mjs bundle ontologies/EX-CONCEPT --out dist/sparx
node sparx.mjs bundle ontologies/EX-ERD --out dist/sparx
node sparx.mjs emit model.json --name GAP-B --entry EX-GAP-B --out dist/sparx \
  --provenance ontologies/EX-GAP-B/bundle/PROVENANCE.json --reference EX-CONCEPT --note-view dia-gaps
node sparx.mjs views path/to/views --layouts path/to/layouts --out dist/sparx \
  --reference EX-CONCEPT                                        # EXPERIMENTAL, see "Views (experimental)"
node sparx.mjs bundle ontologies/EX-APP --out dist/sparx        # root sets without XMI (see "Root sets without XMI")
node sparx.mjs bundle ontologies/EX-MIG --out dist/sparx
node sparx.mjs views test/fixtures/plateau-views --out dist/sparx \
  --reference EX-APP --reference EX-MIG                         # EXPERIMENTAL; the plateau views
node sparx.mjs model ontologies/EX-CONCEPT                      # print the model only
npm test
```

| Option | Meaning |
|---|---|
| `--out DIR` | output directory, **required** (except for `model`): the loader has no default path |
| `--root-notes TEXT` | `bundle` and `views`: the notes of the root package, `{id}` replaced by the entry id (bundle) or the name of the view set (views); default `BUNDLE_NOTES` / `VIEWS_NOTES` (*Extraction*) |
| `--name N` | output file name, default the entry id |
| `--entry E` | the model's own engram entry id (letters, digits, `.` `_` `-`); default `root.entry`, then `root.name` |
| `--provenance FILE` | the `PROVENANCE.json` whose `fingerprint` identifies the bundle state; `bundle` reads it from the entry itself |
| `--reference E[,E2]` | entries imported beforehand by their own file (the option may also be repeated); the set `<out>/<E>.set.json`, `.model.json`, `.js` and `.xmi` (none for a root set without XMI, see *Root sets without XMI*) must already exist, and E must have no prerequisite of its own |
| `--note-view D[,D2]` | note-centred layout for these diagram ids (same as `diagram.layout = "note-centred"` in the model) |
| `--erd-style entity\|table` | default `entity` |
| `--layouts DIR` | `views` only: `<DIR>/<view id>.layout.json`, when there is one, places the diagram objects of that view |
| `--layout-scale N` | `views` only: factor applied to the layout coordinates (default 1: one layout unit = one EA diagram unit) |
| `--log-file` | the builder also writes its report to a new file in the user's temp folder; **off by default** |

Output rules. Every check runs before anything is written; if one fails, **no file is written**. `publish()` enforces
the rest itself, whoever calls it, and refuses with `nothing was written`:

- the output directory may not be a symbolic link, nor sit inside an engram entry (a directory with `entry.yaml`,
  `bundle/` or `PROVENANCE.json` at any level above it), inside an `ontologies/` tree (this repository's included),
  or inside an input;
- the output name must be a plain file name (letters, digits, `.` `_` `-`, not starting with a dot) and every
  destination must sit directly in the output directory; the name of a referenced entry is refused
  (`--name EX-CONCEPT` on a model that references EX-CONCEPT);
- each of the four destinations (three for a views model, which has no XMI; the artefacts and the manifest — a stale manifest that cannot be replaced
  stops the publication) must be absent or a regular file — never a symbolic link — and may not be an input of the
  generation: the source, the provenance file, every file the views adapter read (views and resolved layouts), and every prerequisite file read from the output directory. A prerequisite is made by one of two constructors only, and `generate()` accepts nothing else:
  `loadPrerequisite(dir, entry[, name])` reads the manifest and the three files, refuses a set the manifest does
  not describe, and captures their canonical paths;
  `inMemoryPrerequisite({ entry, js, xmi })` declares two texts that have no file, **for rehearsal only**: a
  generation verified against one is refused by `publish()`.
  `generate()` returns a frozen result and registers, privately, what is to be published with it: the three
  texts, the name, the verdict of the checks and the captured paths. **`publish()` takes that very object**: a
  copy, an edited or a partial result is refused before anything is written, so the protection of file-backed
  prerequisites cannot be lost or altered on the way, whatever their file names;
- nothing named `.engram-sparx-*` may be present in the output directory (see *Leftovers* below);
- all of the above is checked first. Each of the four files is then written in full to a temporary file in the
  output directory (short writes continued, size checked, synced), and the temporary files are renamed over their
  destinations one after the other, **the manifest last**.

**Publication is not a transaction, and makes no all-or-nothing promise.** The outputs are disposable and
regenerable; their integrity is enforced where they are **consumed**, not while they are written:

| What happened | What the loader says and does |
|---|---|
| A check refused the publication | the reason, and `nothing was written` (true: nothing was) |
| A write or the first rename failed | `no destination was replaced`; the run's temporary files are removed |
| A later rename failed | `publication INCOMPLETE`: the exact list of the destinations this run already replaced and of those it did not. The set `<name>.*` **may be inconsistent and must be regenerated**. Nothing is rolled back; the run's remaining temporary files are removed |
| The process was killed between two renames | the same state, and a `.engram-sparx-tmp-*` file left behind (a leftover, below) |

The repair is always the same: **run the generation again**.

Set identity. The bundle fingerprint names a bundle state, not a generation: two generations of one bundle state
(another `--erd-style`, other notes, another loader version) carry the same entry and the same fingerprint and
different files. What identifies a generation is the manifest, `<name>.set.json`: the SHA-256 of each of the three
files. It is renamed into place last, so after an incomplete publication the manifest is the previous one, or is
absent, and does not describe the files. `loadPrerequisite()` (hence `--reference`) and `verify()` accept a set
only if:

- its manifest exists, is of the expected entry, and lists exactly the artefacts at hand with the SHA-256 of each
  one's content as it is;
- the manifest, the model file, the builder (embedded) and the XMI (tagged values of its root package) declare the
  same entry and the same fingerprint;
- the set is a **root**: no `requires` in its manifest, no entry required by its builder, no reference in its
  model file. **Nested prerequisites are not supported** — a dependent model is never itself a prerequisite, and
  is refused as one by name: `nested prerequisites are not supported: <entry> is itself a dependent model`. A
  model may reference several roots. One generation per root entry is then all there is to keep consistent;
- its **PLAN is a root**, checked on the data of its builder whatever `needs` says (`rootInventory` in
  `lib/checks.mjs`; an empty `needs` does not prove that nothing is referenced): no referenced element or connector
  (`refs`, `refConnectors`); the ids of the created elements and connectors unique together; each created element
  and model connector carrying exactly one tagged value named `engram_id` (also enforced by the closed schema), its
  value created once in its kind; no tagged value on a note link; both ends of every connector, every diagram object,
  hidden link and route resolving to created objects; the expected counts equal to those of the arrays. Otherwise
  `… is not a root: <what>` (`artefact set incomplete or inconsistent: regenerate the set`). The result is the
  **creation inventory** of the root, by `engram_id`.

The manifest file names are matched exactly (`<name>.model.json`, `<name>.js`, `<name>.xmi`).

**Root sets without XMI** (extension of the set identity contract, 2026-12-12). A set has no XMI when the plan of its
builder is one the XMI emitter does not implement because of its types; such a set is a prerequisite like any other
root, under this rule (`noXmiTypes` and `prerequisiteIdentity` in `lib/checks.mjs`, `loadPrerequisite` in `sparx.mjs`):

- **When it is allowed.** Decided by the builder, never by the files at hand: the builder carries the **current plain
  runtime** (a bundle or emit plan: not the views runtime, not a released runtime) and its PLAN **creates at least
  one ArchiMate type the XMI emitter does not implement** — an element type other than business object, data object
  and grouping, or a flow, access, serving, triggering or assignment (`XMI_ELEMENTS`, `XMI_CONNECTORS` of
  `lib/plan.mjs`, read from the creation types of the PLAN). Its set is then exactly `<name>.model.json`,
  `<name>.js` and `<name>.set.json`, and its manifest lists exactly the first two. Every other rule of a root set
  applies unchanged: one generation (manifest, model file and builder of the same entry and fingerprint), no
  `requires`, no reference, no `root.ownership`.
- **What is checked against the PLAN instead of an XMI.** The PLAN is first validated as a root (above: it
  references nothing, creates each `engram_id` once, resolves every end) and gives the **creation inventory**; the
  types that decide "no XMI" are read from its creation records only (`PLAN.elements`, `PLAN.connectors`; what a
  PLAN references is in `refs` and `refConnectors`, and a root has none). Each object a dependent references must
  be **in that inventory**: an element whose `engram_id` is the referenced bare id, with the same creation type
  (`ArchiMate3::ArchiMate_<X>`) as the dependent declares; a connector (not a note link) whose `engram_id` is the
  referenced bare id, with the same creation type, whose **two ends are referenced elements of that same entry, each
  in the inventory**, and which runs from the created element of the expected source to the created element of the
  expected target. Anything else — absent, another type, other or swapped ends — fails the verification, and
  `publish()` writes nothing (a root that creates an `engram_id` twice is refused earlier, when the set is loaded).
  The mock rehearsal (prerequisite builder run first, dependent preflight) applies as for any prerequisite and does
  not replace these static checks.
- **Refusal 1: the wrong files.** A set that should have an XMI and has none (`no XMI (<name>.xmi), and the plan of
  its builder is one the XMI emitter implements`; a builder of the views runtime or of a released runtime always
  needs its XMI, and is named so), and a set without XMI by construction with a `<name>.xmi` next to
  it or listed (`an XMI (<name>.xmi), although the plan of its builder uses …`): both `artefact set incomplete or
  inconsistent: regenerate the set`.
- **Refusal 2: a dependent that has an XMI.** A dependent whose own plan has an XMI may not reference a set without
  XMI: its XMI would point at objects no XMI defines (`the prerequisite <entry> has no XMI …`, XMI check failed).
  Views models have no XMI, so they are not concerned.

A dependent model's own manifest carries `requires`, `{ "<prerequisite entry>": { fingerprint, files } }`: the
manifest of each prerequisite set it was generated against, as loaded from its files. The **generation identity
of a dependent set is its three content hashes and its `requires`** together: the same three files verified
against another generation of a root are another generation of the dependent, although their bytes are equal.
No digest of the manifest is needed, since a dependent set is never consumed as a prerequisite. On the
workstation only the builders run, so the delivery verification (step 1b) compares the executable part of these
commitments: for each required root, the SHA-256 of its builder and its fingerprint.

In-memory prerequisites are for **rehearsal only**. `inMemoryPrerequisite({ entry, js, xmi })` lets a caller
verify a dependent model against two texts it holds, but two texts are not a published set (no model file, and
nothing ties them to one generation beyond their agreeing on entry and fingerprint): `publish()` refuses a
generation verified against one. To publish, load each prerequisite from its files.

Otherwise: `artefact set incomplete or inconsistent: regenerate the set (<entry>: <what was found>)`. A set
generated before manifests existed has none: regenerate it. Do not deliver a set by hand after an `INCOMPLETE` or
a killed run.

Leftovers. The loader never deletes or restores anything it did not create in the current run. If the output
directory holds anything named `.engram-sparx-*` — a `.engram-sparx-tmp-*` file of a killed run, or a
`.engram-sparx-stage-*` directory left by an earlier version of the loader — the run **refuses to publish**, names it
and writes nothing. Manual step: inspect it (in a staging directory of an earlier version, a `<name>.previous`
file may be the only copy of a file that version had replaced; keep it if you need it), delete it, then run the
generation again.

A regular file from an earlier generation is replaced: that is the purpose of an output directory.

Dependencies (dev only, no Python): `acorn` 8.19.2 for the ES syntax checks — the version exists on the npm registry
and the lockfile integrity matches it (`npm view acorn@8.19.2 dist.integrity`); `saxes` 5.0.1 for XML
well-formedness — it is the exact version `exceljs` 4.4.0 already brings into this repository, so it adds no package
to the tree (a newer major would add a second copy). Its only dependency is `xmlchars`.

## Contract `engram-sparx-model/1`

```
format:     "engram-sparx-model/1"                 the key may also be named `contract`; each one present must be right
root:       { name, notes, entry?, fingerprint?, references?: [{ entry, fingerprint }], ownership?: "model" }
packages:   [{ id, name, parent|null }]        optional; package null = the root package
elements:   [{ id, entry?, package, name, type, notes, tags:{}, attributes:[{ name, type, notes, pk, fk, nullable }] }]
            type: BusinessObject | DataObject | Contract | ApplicationComponent | ApplicationFunction | Principle |
                  Constraint | Assessment | Gap | Grouping | ApplicationInterface | Plateau | WorkPackage |
                  Deliverable | ImplementationEvent | BusinessProcess | BusinessRole | BusinessActor |
                  BusinessFunction | BusinessService | BusinessInterface | BusinessCollaboration | Capability |
                  ValueStream | Value | Driver | Stakeholder | Goal | Outcome            (ArchiMate) | Entity | Note
connectors: [{ id, entry?, engramId?, type, source, target, name, sourceCard, targetCard, notes, accessMode? }]
            type: Association | Realization | Aggregation | Composition | Specialization | Relationship
                  | Flow | Access | Serving | Triggering | Assignment | Influence   (between ArchiMate elements only)
            accessMode: read | write | readwrite                          (on an Access only)
diagrams:   [{ id, package, name, kind: archimate|erd, layout?: "note-centred", elements:[ids],
               nesting?: { child: parent }, connectors?: [ids], positions?: [{ id, x, y, w, h }],
               routes?: [{ id: connector, points: [[x, y], ...] }] }]
```

Ids are non-empty strings, unique across the model. Attribute names are unique inside an entity.

Rules applied by the loader (guardian gate, the modelling convention, entry READMEs):

- ArchiMate3 stereotypes: every ArchiMate element type `<X>` of the contract is created as
  `ArchiMate3::ArchiMate_<X>` (`_BusinessObject`, `_DataObject`, `_Contract`, `_ApplicationComponent`,
  `_ApplicationFunction`, `_Principle`, `_Constraint`, `_Assessment`, `_Gap`, `_Grouping`, `_ApplicationInterface`,
  `_Plateau`, `_WorkPackage`, `_Deliverable`, `_ImplementationEvent`; and, **added for the V8 view sets
  (2026-12-15), EXPERIMENTAL**, `_BusinessProcess`, `_BusinessRole`, `_BusinessActor`, `_BusinessFunction`,
  `_BusinessService`, `_BusinessInterface`, `_BusinessCollaboration`, `_Capability`, `_ValueStream`, `_Value`, `_Driver`,
  `_Stakeholder`, `_Goal`, `_Outcome` — all of them measured, the last fourteen by the V8 run of 2026-12-15, see
  *Measured on EA 17.1*); connectors
  `ArchiMate3::ArchiMate_Association`, `_Composition`, `_Aggregation`, `_Specialization`, `_Realization`, `_Flow`,
  `_Access`, `_Serving`, `_Triggering`, `_Assignment` and `_Influence` (added for the V8 view sets, EXPERIMENTAL;
  all eleven measured, the assignment and the influence by V8) between ArchiMate elements. For aggregation and composition
  the source is the whole (ArchiMate direction). As soon as an entity is involved the connector is plain UML
  (`Association`, `Generalization`, `Realisation`); flow, access, serving, triggering, assignment and influence have no UML
  counterpart here and are refused with an entity.
- Relationship rules: a **version-pinned lookup table**, no rule of thumb. `lib/archimate32-relations.json` gives,
  for each ordered pair of the 29 ArchiMate element types of the contract (29 × 29) and each of the 11 relationship
  types (9251 combinations), whether ArchiMate 3.2 allows it; a pair it does not allow is refused when the plan is
  built, naming the connector, the pair and the table (`archimateRule` in `lib/model.mjs`). `Relationship` is an
  association. The table is **derived from Archi's ArchiMate 3.2 relationship matrix**
  (`com.archimatetool.model/model/relationships.xml` at tag `release_5.12.1`, commit
  `2e3c4235acce74aeeedba8026b7c721d16b0cf84`, SHA-256
  `82cc8d11b174f3edf700fc8d6e3e061d4d9d8e65e5ec0f3c323d94f98a2681e7`; the `source` member of the table records the
  URL, the hash and the licence — MIT, Archi's licence file at that commit). Only the derived fact table for the
  supported types is kept, not Archi's file. `tools/archimate32-relations.mjs` makes it from the downloaded file
  (`curl` command in its header), refuses any other bytes, and `--check` compares it with the committed table.
  `npm test` also derives the table **independently** (regular expressions instead of the script's XML
  parser, key letters read from Archi's `relationships-keys.xml`, pinned by its own SHA-256) and compares the 9251
  answers and the committed bytes. It reads the two pinned files from `SPARX_ARCHI_DIR` — offline: both must be
  there, a missing one is named — and nothing is ever downloaded; with the variable unset the test is **skipped**,
  its reason printed (where to put the two files). Upstream, commit, licence text and regeneration command: `NOTICE`.
  Archi's matrix implements Appendix B of the specification; **independent verification of the table against the
  normative Appendix B is not done here: it is listed as assumed** (see "Assumed").
- Access mode: **not represented natively.** Kept as a last line of the connector notes, `[accessMode : read]`,
  like any tag that is not `engram_id`: read, write and read-write produce the same EA access relationship.
  Connectors keep exactly one tagged value. Which property the ArchiMate3 MDG uses for the access type is not
  known off EA (see "Assumed"); a supplied value is kept as given (falsy included) until validation refuses what is
  not `read`, `write` or `readwrite`, or is not on an Access.
- An ArchiMate-only relationship (flow, access, serving, triggering, assignment, influence) needs two ArchiMate elements: one
  with a note at an end is refused, before the note-link rule below applies.
- `engramId` (optional): the connector's id in its owner entry when it is not the model id — what its identity,
  GUID, `engram_id` and the lookup in a referenced import use; no `/`. Two entries may then give one id to two
  connectors of one model. Absent, the model id is that id, as before.
- `root.ownership` (absent, or `"model"`): how the objects that no referenced entry provides are owned. Absent
  (bundle and emit models), each belongs to the entry that defines it; `"model"` (the views adapter), they belong to
  the model (see "Identity").
- Diagram members, all optional. `nesting`: on this diagram the child is drawn inside the parent (any depth; the
  model is not changed, and another diagram may nest the same element elsewhere). `connectors`: the connectors this
  diagram shows — EA draws every connector whose two ends are on a diagram, so the others between its elements are
  hidden there. `positions`: the place of each element of the diagram, top-left origin, EA diagram units; given for
  all its elements or not at all, and then no layout is computed. `routes` (with `positions`): the line of a
  connector the diagram shows, from its source to its target, in the same coordinates. A model that uses none of
  them is written exactly as before. When a diagram gives `nesting` or `connectors` (explicit membership, as every
  view does), that membership is authoritative: no nesting is inferred from a grouping's aggregations and nothing
  is hidden by the layout (implicit grouping links, note-centred proposal), so what the diagram shows is the same
  whether its positions are computed or given.
- Multiplicities on `Association` and `Relationship` only; on any other type they are dropped with a warning. A bare
  `*` is refused. An empty multiplicity stays empty.
- **Tagged values.** Elements and connectors carry exactly one, `engram_id`, derived from their canonical identity
  (below): the bare id for what the importing entry owns, `<owner entry>/<id>` for an object defined by another
  entry that is not referenced. At most 255 characters: a longer value is refused at generation (EA would move it to a memo).
  The root package of an import — and only it — carries exactly two: `engram_entry` and `engram_fingerprint`
  (rule R-A below). Any other tag of a model
  (`details_entity`, `gap_class`, `scope`…), empty ones included, is **not** written as a tagged value: it is kept
  as a last line of the element notes, `[key : value ; …]`.
- A connector with a `Note` at either end becomes an EA `NoteLink`, whatever its declared type, always created from
  the note to the annotated element. Note links are diagram annotation: no name, notes or tagged value, and they
  are counted apart from the model connectors.
- A `Note` element shows its name, then its notes, then the folded tags.
- Notes are copied verbatim (French). The Derived flag is never set; `is_derived` stays registry metadata.
- No attributes outside `Entity`. The logical ERD uses «entity» classes, never DataObjects. An attribute with an
  empty `type` is created untyped; no type is invented.
- `attributes[].fk` is `false`, `true`, or the target as `"entity.attribute"` (then added to the attribute notes).

### Views (experimental)

**EXPERIMENTAL.** The views feature (the `views` command and every contract member it uses: the twelve element types
and five relationship types added for it, the fourteen element types and the influence added for the views of the
index, `root.ownership`, `nesting`, `connectors`, `positions`, `routes`) stays
experimental **until an acceptance import into a disposable EA 17.1 repository passes and the access mode is
persisted natively and read back** (item 5), unless the guardian explicitly accepts that limitation. Nothing of it
has been run on EA; the mock reproduces the loader's own assumptions. That import must check, and report:

1. every new element type (`ArchiMate3::ArchiMate_ApplicationComponent`, `_ApplicationFunction`, `_Contract`,
   `_Principle`, `_Constraint`, `_Assessment`, `_Gap`; `_ApplicationInterface`, `_Plateau`, `_WorkPackage`,
   `_Deliverable`, `_ImplementationEvent`, added for the plateau views and the application and migration
   profiles; all created and read back on EA 17.1 since 2026-12-13, see *Measured on EA 17.1*; `_BusinessProcess`,
   `_BusinessRole`, `_BusinessActor`, `_BusinessFunction`, `_BusinessService`, `_BusinessInterface`,
   `_BusinessCollaboration`, `_Capability`, `_ValueStream`, `_Value`, `_Driver`, `_Stakeholder`, `_Goal`, `_Outcome`,
   added for the V8 view sets on 2026-12-15, created and read back on EA 17.1 by the V8 run of 2026-12-15) and
   every new connector type (`_Flow`, `_Access`, `_Serving`, `_Triggering`, `_Assignment`; `_Influence`, added for the
   V8 view sets; all of them created and read back on EA 17.1, the last two by V8) is created by `AddNew` with
   that creation type.
   Checks 2 and 3 below apply to the types added for the V8 view sets as to the others, and their measured base and MetaType
   then go to *Measured on EA 17.1*;
2. their stereotypes persist, short (`Stereotype`) and qualified (`FQStereotype`), and the UML base type
   (`Type`) EA reports is one the plan accepts;
3. endpoint identity (semantic direction), for every connector type: `ClientID` is the element of the view
   relation's source and `SupplierID` that of its target, read back through a fresh connector. This is what the
   import must preserve. The graphical notation is checked apart and is not the same thing: EA draws it from the
   relationship type and, for an access, from its mode (read: arrowhead towards the accessor, the source; write:
   towards the passive element, the target; read-write: both ends; access with no mode: no arrowhead). An arrow
   drawn "backwards" on a read access is the right notation, not a reversed connector;
4. diagram creation: `ArchiMate3::Business` accepted, objects at their positions, nesting drawn as given, the
   hidden links hidden;
5. access mode, **natively**: which property the ArchiMate3 MDG uses for it (measured on accesses of each mode set
   by hand); then the builder must set that property from `accessMode`, persist it and read it back (a failed
   read-back is an error), for created connectors, and compare it for referenced ones. Until then the mode is only
   in the notes, every access is drawn the same, and the experimental label stays;
6. an **asymmetric routed connector**, after closing and reopening the diagram: its bend points where the layout
   puts them (not mirrored, not transposed), `DiagramLinks.GetAt(i).Path` and `.LineStyle` as written; and, on a
   diagram where EA itself made a link for a connector, one link per connector after the import (reused, not
   duplicated), hidden ones hidden.

A views model has **no XMI**: the XMI path refuses it (see "XMI"). Its set is `<name>.model.json`, `<name>.js` and
`<name>.set.json`; it is not a prerequisite of another set.

View-set adapter (`lib/from-views.mjs`, command `views <dir>`): one JSON file per ArchiMate view,
`{ id, title, elements: [{ id, type, name, parent|null, engram? }], relations: [{ id, type, source, target, label?,
accessMode?, engram? }] }`, gives **one model with one diagram per view**.

| In the views | In the model and in EA |
|---|---|
| An element id used by several views | one model element, one EA element, shown on each of those diagrams; it must be declared the same (type, name, binding) everywhere |
| `type` | the ArchiMate3 stereotype of that name |
| `parent` | the `nesting` of that view's diagram: the element is drawn inside its parent, containers behind. It is per view; the EA element itself stays directly in the package |
| A relation id used by several views | one connector, whose model id is that view relation id; each diagram shows the relations its view lists and hides the others between its elements. Connectors are indexed by their identity `(entry, id)` — bound: the binding; unbound: the view model and the view id — so one id under two entries is two connectors |
| `label`, `accessMode` | the connector name; the access mode in its notes |
| `engram: { entry, id }` on an element | its canonical identity `<entry>/<id>`. If `<entry>` is a referenced entry (`--reference`), the element is **referenced** under the shared GUID and found by `engram_id` in that entry's import, never re-created. Otherwise it is **owned by the view model** (`root.ownership: "model"`): created in its package, GUID seeded with (view model entry, `element`, `"<entry>/<id>"`), `engram_id = <entry>/<id>` kept as the binding. Nothing is created on behalf of another entry |
| `engram: { entry, id }` on a relation | the connector takes that entry and that id (`engramId`). Bound to a referenced entry it is referenced, and must exist there between the same two elements; it is never created here (absent from the import: refused, `PREREQUISITE MISSING` and the prerequisite XMI check). Otherwise it is owned by the view model like an element: GUID seeded with (view model entry, `connector`, `"<entry>/<id>"`), `engram_id = <entry>/<id>`, R-B applies (not between two referenced elements). Two dossiers that bind the same foreign relation therefore never claim the same identity: their GUIDs differ |
| No `engram` | the object belongs to the view model, under its view id (a relation without binding is never taken for a relation of its ends' entry) |
| One view relation id, one binding | the same view relation id bound to two identities in two views is refused, and so is one identity under two view relation ids or with different declarations. One id under two entries is two identities, accepted. Once ownership is resolved, two view relations that reach one connector identity by different paths — an unbound `r-1` and `alias` bound to `{ entry: <the view model's entry>, id: "r-1" }` (`--entry` included) — are refused too, both named (`connector identity collision`, below) |
| The view files | the root `engram_fingerprint`: the SHA-256 of their names and contents (`--provenance` overrides it). It is the **semantic source identity** of the views; the layout files are not part of it. The **rendered generation identity**, layouts included, is given by the artefact hashes of the set manifest (`<name>.set.json`): a layout change alters them, not the fingerprint. The entry is the dossier directory name (`--entry` overrides it) |
| `<layouts>/<view id>.layout.json` (`{ id, width, height, nodes: [{ id, x, y, w, h }], edges? }`) | the `positions` of that diagram, multiplied by `--layout-scale`; it must place each element of the view once. A view without a layout file gets a computed layout (`lib/layout.mjs`: containers packed, children inside). The file must sit directly in the layout directory **after path resolution** and be a regular file, not a link: a view id that leads elsewhere (`..`, a separator) or a linked layout — dangling or not: the entry is inspected with `lstat`, so a dangling link is never taken for an absent layout — is refused. Every file read (views and resolved layouts) is an input of the output checks |

A relation between two referenced elements belongs to the view model unless it is bound to a relation of their
entry: unbound, it is new, and R-B refuses it at planning. Bind it to the relation that entry really has, or leave
it out of the view.

Edge routes. `edges` of a layout file give, for a relation of the view (by its view id, each once), the points of
its line from source to target. They become the `routes` of the diagram. In the builder a route keeps its **bend
points** only — the first and last points sit on the element borders, where EA attaches the line itself — and a
line of two points is not routed. Reloading after the layouts were regenerated is a plain re-run of the command.

Two builders. The plans of the bundle and emit paths are emitted exactly as before: same data keys, same runtime,
same bytes. **Every plan of views** (model ownership, explicit diagram membership, positions or routes), routes or
not, gets the *views builder*: `routes` on every diagram of its data (possibly empty), and the same runtime with one
block inserted (`runtime/builder-routes.js`). In it, every diagram link the builder needs — a hidden link as well
as a route — **reuses the link the diagram already holds for the connector** when there is one, and is created
otherwise, so a link EA made by itself is never duplicated. Each route is written as the `Path` of the link with
`LineStyle = 3`, then **both are read back** through a fresh diagram after `Refresh`; a path or line style not
stored as written is a `WARN [route-readback]`. The checks accept each builder with its own closed schema and its
own fixed runtime, never a mix, and refuse a views builder whose data routes a connector twice on a
diagram, routes a connector that is not in the plan, whose two ends are not on the diagram, or that the diagram
hides. Routing is cosmetic: a route EA refuses is a warning, and the import is still complete.

Bundle adapter (`lib/from-bundle.mjs`): `business_objects.csv` + `groupings.csv` + `relations.csv` give the
conceptual model; `entities.csv` + `attributes.csv` + the `relationship` rows give the ERD (`has_attribute` and
`references` rows are carried by the attributes). The fingerprint comes from `bundle/PROVENANCE.json`. Stops the
export: an attribute without its entity; an unknown relation type; a `has_attribute` row whose entity or attribute
is not in the registries or that contradicts `attributes.entity_id`; an attribute without exactly one such row; a
`references` row whose ends are not registry attributes or that contradicts `fk_entity` / `fk_attribute`; a
foreign key without exactly one such row. Not
exported, by contract: `meaning`, `evidence_ref`, `source_text`, `scope`, and `traces.csv`.

Dispatch on the **full profile**. A `bundle/profile.yaml` that exists must be a mapping with a non-empty `registries`
mapping, each registry a mapping with its `node_type` (and a `source`, if any, that is a name): an empty, `null` or
malformed profile is refused, never taken for an absent one. Each declaration resolves to one file (`source`, or the
registry name, + `.csv`) and two declarations on one file are refused, both named. The registry files of the bundle
must be exactly those files (a file outside the profile, or a registry without its file, is refused), and the node
types of every declaration decide:
the conceptual path above when they are `BusinessObject` (`business_objects.csv`) and optionally `Grouping`
(`groupings.csv`); the logical ERD path when they are `LogicalEntity` (`entities.csv`) and optionally
`LogicalAttribute` (`attributes.csv`); the ArchiMate profile path below when every node type is an ArchiMate element
type of the contract — a conceptual bundle with one more ArchiMate registry is exported whole by that path; anything
else is refused, naming the node types not covered (EX-ACTORS: `BusinessActor`; EX-MIXED:
`MotivationElement`), where the detection by file of the earlier versions took such bundles for conceptual ones and
left registries out. Only a bundle without `profile.yaml` keeps that detection by file (`business_objects.csv`, then
`entities.csv`). EX-CONCEPT and EX-ERD take the historical paths: same models, same bytes.

ArchiMate profiles: a bundle whose `bundle/profile.yaml` maps every registry
to an ArchiMate element type of the contract gives one element per registry row (`label` as name, `summary` as
notes; groupings first, then the registries in profile order), one connector per `relations.csv` row (`flow`,
`access`, `serving`, `triggering`, `assignment` besides the five above; the note copied verbatim — the access mode
written in it, « access = write », is not interpreted) and one ArchiMate diagram of all the elements. Stops the
export: a missing registry file, a row whose `archimate_type` is not its registry's node type in kebab case
(**mandatory**: a header without the column, checked even when the registry has no row, or an empty cell is refused
like a wrong value), an unknown relation type. Not exported, by contract: the lifecycle, interpretation and evidence columns, and `cross_relations.csv`
(relations to other entries; a root set has no prerequisite). It covers:

| Entry | Profile | Result |
|---|---|---|
| `EX-APP` | application: 12 components, 3 interfaces, 8 data objects, 4 sector roles (business objects), 3 groupings; 34 relations | a root set **without XMI** (flow, serving, access; see *Root sets without XMI*): 30 elements, 34 connectors, 1 diagram |
| `EX-MIG` | implementation and migration: 4 plateaus, 3 gaps, 6 deliverables, 4 implementation events, 10 work packages; 22 relations | a root set **without XMI** (triggering): 27 elements, 22 connectors, 1 diagram. The plateau - deliverable link is a realization from the deliverable (`r-pl-first-dlv-analysis`, id kept): the pinned table has no aggregation from a plateau to a deliverable (`ao`) and gives Deliverable -> Plateau `or` (a decision of the source repository) |

The plateau views (`test/fixtures/plateau-views`, a synthetic plateau view set) with `--reference
EX-APP --reference EX-MIG`: 24 elements and 31 connectors, all referenced — 17 elements and 22
connectors in the EX-APP import, 7 elements (4 plateaus, 3 gaps) and 9 connectors (3 triggerings, 6
associations) in the EX-MIG import; the views model creates its root package and its 6 diagrams only (34
diagram objects, no element, no connector, no tagged value but the two of its root). Import order: EX-APP,
EX-MIG, then the views. With `--reference EX-APP` alone, the plateaus, gaps and their relations are
owned by the views model (`engram_id = EX-MIG/<id>`). No layout file is committed for these views: each diagram
gets a computed layout.

## Identity, provenance and referenced entries

**Canonical identity.** Every element and connector has one identity `{ owner entry, id }`, computed once
(`identityOf` in `lib/plan.mjs`); its GUID and its persisted `engram_id` both come from it, so the two never
disagree. Two model ids that resolve to the same identity are refused.

**Connector identity, after ownership.** Once the owner of every connector is resolved, `assertConnectorIdentities`
(`lib/plan.mjs`) refuses two connectors — two view relations, or two connectors of a model (an `engramId` equal
to another connector's id under the same owner) — that resolve to one identity, naming both and saying which is
created and which is referenced (`connector identity collision: ...`). Three faces are compared over the whole
plan, created and referenced connectors together: the canonical identity `<owner>/<id>`, the GUID seed, and the
`engram_id` where it is read (this model's import for a created connector, the owner's import for a referenced
one), so a connector created here never takes the identity of one resolved from a referenced import. The
resolution rules make these faces one-to-one images of each other, and an owner that is referenced makes the
connector referenced; each face is still checked, so that a change of the rules cannot let two connectors share
one. The same bare `engram_id` in two imports (`r-1` created here, `r-1` of a referenced entry) is two identities,
accepted.

**GUIDs.** A name-based UUID (SHA-1) of the canonical tuple `[owner entry, kind, id]`, JSON-encoded; for an
attribute the tuple is `[owner entry, "attribute", element id, attribute name]`. The kind (`root`, `package`,
`element`, `attribute`, `connector`, `diagram`) keeps the namespaces apart and the encoding has no boundary
ambiguity. GUIDs are written into the XMI; the automation API cannot set one, so the JS builder relies on the
tagged values instead.

**Owner entry** — the entry that defines the id, not the file that emits it:

| Object | Identity, first rule that applies |
|---|---|
| Element | The identity string is `tags.engram_id` when the model gives one, else the model id; it reads `<id>` or `<entry>/<id>` (the note `note-gap-01` tagged `EX-GAP-B/gap-01` is `gap-01`). Owner: 1. its `entry` field; 2. the `<entry>/` prefix; 3. the model's own entry. Refused: an empty entry or id part, a second `/`, an `entry` field that contradicts the prefix |
| Connector | The id is the model id (no `/`). Owner: 1. its `entry` field; 2. with `root.ownership: "model"`, the model's own entry (nothing is inferred from the ends); 3. the owner entry of its two ends when they share one; 4. otherwise (a link across entries: the mapping case) the model's own entry. **A referenced owner must own both ends** (its connector is found between two elements of its import only). Without `root.ownership`, **only the model's own entry may own a link whose ends belong to other entries**: any other owner must own both ends, else the connector is refused |
| Package, diagram | the model's own entry |

**Model ownership** (`root.ownership: "model"`, set by the views adapter). An element or connector whose owner entry
is neither the model's entry nor referenced is **owned by the model itself**: its GUID is seeded with
`[model entry, kind, "<owner>/<id>"]` (one string; a model's own ids hold no `/`, so it collides with none of them)
and its `engram_id` is `<owner>/<id>`, kept as the binding. Two models that bind the same foreign object therefore
never claim one identity, and nothing is created on behalf of another entry. A referenced owner is unchanged
(referenced, found in its import, never created), and so is R-B.

Without `root.ownership` (the bundle and emit paths), an object of an entry that is not referenced is created on
that entry's behalf, under that entry's GUID — what GAP-B does for the IT entities of EX-B and their
relationships, both ends of which that entry owns (below). This is the accepted base behaviour, kept unchanged so
that the three existing sets stay byte-identical; the extension of 7adf807 (a connector created on behalf of an
entry that owns one end only) is removed.

Refused at planning, because the loader does not support them: a connector of a referenced entry that does not own
both its ends; without `root.ownership`, a connector of another entry that does not own both its ends; a note link
owned by a referenced entry (a note link carries no `engram_id` to be found by); a new connector between two
referenced elements (R-B); a new specialization whose specific element is referenced.

Applied to GAP-B: `bo-*`, `grp-*`, `r-*`, `g-*` → EX-CONCEPT, the same GUIDs as in `EX-CONCEPT.xmi`; the IT entities
and their relationships → EX-B; data objects, their specializations, realizations, gap notes, note links,
packages and diagrams → EX-GAP-B. `bundle/mapping.csv` is not needed: the `engram_id` tags of the model
name the owner of every element.

**R-A, owner provenance on the root package.** The root package of every import (JS and XMI) carries exactly two
tagged values, `engram_entry = <entry>` and `engram_fingerprint = <bundle fingerprint from PROVENANCE.json>`. This is
how an import is recognised later; `engram_id` stays bare in the owner's file and is never matched outside the
owner's root. The builder reads the two values back, through a fresh object, right after writing them: if they are
not there exactly once each, with nothing else, it stops with the empty root and reports it.

**Referenced entries.** `--reference E` (or `root.references`) declares that entry E is imported beforehand by its
own file. The model records the fingerprint of E it was built against (taken from `<out>/<E>.model.json`). E's
elements and connectors are then **referenced, never re-created**. Before creating anything, the JS builder:

1. refuses any new connector whose two ends are both referenced (R-B): it would survive the deletion of the dated
   package. The generator refuses the same thing earlier and names the connector;
2. scans the whole repository once (the selected package first, then every model) for packages tagged
   `engram_entry = E` and `engram_fingerprint = <the recorded fingerprint>`. **Exactly one must match.** None →
   `PREREQUISITE MISSING`; several → `PREREQUISITE AMBIGUOUS`; both list the candidates (name, creation date,
   fingerprint) and end with `Nothing was created.` A candidate must carry exactly these two tagged values, once
   each and nothing else (R-A): otherwise it is `AMBIGUOUS` too — the builder never takes a first occurrence;
3. looks each referenced element up by its bare `engram_id` **under that root only**, skipping nested roots of
   other imports; each must be found exactly once and carry exactly one `engram_id`;
4. looks each referenced connector up **among the connectors whose two ends are elements of that root** — the
   connectors that import owns. A link that another import attached to one of these elements (same bare
   `engram_id` or not) has an end elsewhere and is not a candidate. In that set the `engram_id` must exist exactly
   once, on whatever element, and the connector must carry exactly one; then: same direction, same two ends, same
   UML base type, same short **and** qualified stereotype. A plain UML connector must have neither stereotype and
   the aggregation of both its ends must be the expected one — that is what tells a UML association, aggregation
   and composition apart.

The inspection fails closed: a collection that cannot be refreshed, a package whose element cannot be read, any
read error stops with `PREFLIGHT FAILED: the repository could not be inspected (…). Nothing was created.` Only a
model root node (`Package.IsModel`) may legitimately have no element. The builder also refuses a plan whose
referenced connector is not declared in the entry of both its ends (`PREFLIGHT REFUSED`).

New connectors and diagram objects then attach to the existing elements. Every connector the import creates has
at least one end inside the new package, so deleting that package removes all of them.

XMI: referenced elements and connectors are not emitted; connectors and diagram objects point at their GUIDs. GUIDs
do not depend on the fingerprint, so the generator checks, in each prerequisite XMI — by namespace, not by prefix:
the document element is `XMI` of the XMI 2.1 namespace, with one `Model` of the UML 2.1 namespace, ids and
metaclasses are the XMI-namespace `id` and `type` attributes with the type prefix resolved — that there is exactly
one element directly under the model (any other direct child, such as an `ownedComment`, is refused), and that it
is a `packagedElement` in no namespace, of metaclass UML `Package`, with an id; that **this root package** carries exactly `engram_entry` and
`engram_fingerprint`, once each in any order, with the values this model was built against (a tagged value
elsewhere in the file proves nothing); and that every referenced object is defined **inside that root package, in
the XMI of its own owner entry, as the expected XMI metaclass** (`uml:Class`, `uml:Comment`, `uml:Association`,
`uml:Realization`, `uml:Generalization`) — a GUID carried by another kind of object is not the referenced object. Two structural rules back this:
provenance tagged values are read only where the loader emits them (`xmi:XMI > xmi:Extension > elements > element >
tags > tag`, the last four in no namespace, the tag naming the element that holds it); and an object counts as
defined only as a `packagedElement` or `ownedComment` of a package, or a `generalization` of a class, in no
namespace, of an allowed UML metaclass, in a chain of such definitions up to the root package. Import the owner's XMI first, into the
same repository. A new specialization whose specific element is referenced is refused (UML nests it in the
specific class, which the file does not emit).

Ownership is not creation. The IT entities are owned by EX-B and carry its GUIDs, but no
EX-B file exists yet, so GAP-B creates them (in its package 2), tagged
`engram_id = EX-B/<id>` since they are not GAP-B's own. The day that entry gets its own
file, add it to `--reference` and GAP-B will point at it instead. The data objects are owned and created by
GAP-B. (This is the creation on behalf of another entry of the accepted base, kept for GAP-B only by
the bundle and emit paths; a views model owns such objects itself — "Model ownership" above.)

## ERD representation in EA — choice and reason

| Option | What it is | Verdict |
|---|---|---|
| **«entity» classes on a Data Modeling diagram, connector notation Information Engineering** | Plain UML classes with stereotype `entity`, typed attributes, `PK`/`FK` attribute stereotypes, UML associations whose multiplicities EA draws as crow's feet | **Emitted by default.** Entities stay logical (in the source metamodel a «table» is physical), and every element is a native class any EA edition opens |
| `--erd-style table` | EA Data Modeling tables (`Table`), columns with the PK / FK / NOT NULL flags | Available, **not run on EA yet**. EA's most native IE rendering, but it labels the entities as physical tables |
| ERD MDG technology (`ERD::Entity`, Chen diagram) | Chen notation: attributes as ellipses, relationships as diamonds | Rejected: it is not Information Engineering notation |

The crow's feet depend on one diagram setting, `TConnectorNotation=Information Engineering` in the diagram's
`StyleEx`. The notation is part of the model's meaning, so a refusal by EA is an **error** (`ERROR
[diagram-notation]`, result `INCOMPLETE`); the model itself is complete and the fix is manual: diagram
*Properties > Connectors > Connector Notation > Information Engineering*.

## The generated builder

The `.js` file is three fixed texts around one data literal: a fixed header, `var PLAN = {…}`, and the fixed
runtime (`runtime/builder-runtime.js`). Model text (names, notes, entry ids) appears only inside the literal, as
JSON string literals with every non-ASCII code unit written `\uXXXX`. It never appears in a comment or as code.
Three checks enforce it: the literal must be JSON in the generator's own canonical form (no code, comment, getter,
duplicate or reordered key); its content must match a **closed schema** — every object has exactly the expected
keys, each of the expected type, the root tags are the two provenance values, each element and model connector
carries exactly one `engram_id` of at most 255 characters; and the whole file must be byte-for-byte what the
generator emits for the verified plan. A prerequisite builder passes the first two (there is no plan to compare it
with) and must be of the expected entry and fingerprint; for a prerequisite read from files, the entry and the
fingerprint its model file declares must be the same ones — the three artefacts of a prerequisite are one
generation or the set is refused, at load and again in `verify()`, whoever calls `generate()`. Artefacts supplied
for an entry of which the model references nothing are refused too. Consequence: a prerequisite generated by an earlier
version of the loader has another runtime and is refused — regenerate the set together — **unless that runtime is a
released one**.

Released runtimes. A set already delivered and imported need not be imported again when only the runtime changed.
The runtimes of such deliveries are kept byte for byte in `runtime/released/` and pinned twice, both checked when the
module loads (`RELEASED_RUNTIMES` in `lib/emit-builder.mjs`): the SHA-256 of the archived file's bytes, trailing
whitespace included, and the SHA-256 of the text a builder embeds (the file without its trailing whitespace, as the
current runtime is read). A **prerequisite** builder may carry
one of them; everything else of the shape check applies (fixed head, canonical closed-schema literal, entry,
fingerprint, one generation with its model file and XMI, its manifest). In the rehearsal its own PLAN literal is run
under the current runtime: the literal decides what is created, a released runtime differs only in what it reads back
and how it reports. A builder generated here always carries the current runtime, and a released runtime altered by one
character is no released runtime: refused, never executed.

**No runtime is released under the `engram-sparx` name yet**: the list is empty. The one released runtime of the
deliveries made under the former prefix (`v1`, the sets of 2026-12-11) left the directory with the
rename: its bytes carry the former prefix, and a renamed copy would no longer be the delivered runtime. A delivered
runtime that a later one supersedes is added then, its file under `runtime/released/`.

Errors and warnings. An error makes the result `INCOMPLETE`: any `AddNew` or `Update()` failure (`Update()`
returning `false` is a failure, reported with `GetLastError()`), connector ends included; the IE notation; any
difference found by the read-back. After the build, the builder re-reads through fresh repository objects
(`GetPackageByID`, `GetElementByID`, `GetConnectorByID`, `GetDiagramByID`) and compares with the plan:

| Object | Read back |
|---|---|
| Root package | package, element and diagram counts; notes; exactly the two provenance tagged values, each once; the **connector inventory**: every connector with an end on an element of the root is a connector of the plan, or one that a dependent plan given to the verify-only mode **declares** (see *Verify-only mode*: positive proof, left out and counted); anything else is an error — an extra link inside the import, a link to content outside any import, a link to an import this plan references, a link to another import that no given dependent plan declares (`unverifiable`) — and an `engram_id` is carried by one connector only among all the connectors with an end in the import, cross-import ones included, the declared ones apart |
| Element | name, the **owning package** (`PackageID`), notes, `Type` and `MetaType` (for a measured ArchiMate3 type exactly the measured base and MetaType, see *Measured on EA 17.1*; for an unmeasured one the plan's base, MetaType not compared), `Stereotype` and, for every ArchiMate3 element (measured or not), `FQStereotype` equal to its creation type `ArchiMate3::ArchiMate_<X>`, exactly one `engram_id` with its value and no other tagged value, attribute count |
| Attribute | present by name, `Type`, notes, bounds and `PK` / `FK` stereotype (or the three column flags with `--erd-style table`) |
| Connector | both ends, UML base type and `MetaType` (for a measured ArchiMate3 type exactly the measured base and MetaType, e.g. `Dependency` / `Realization` for an `ArchiMate3::ArchiMate_Realization`, see *Measured on EA 17.1*; for an unmeasured one any base of the plan, MetaType not compared), short and qualified stereotype, the aggregation of both ends for plain UML, multiplicities, notes, exactly one `engram_id` and no other tagged value (none at all on a note link) |
| Diagram | the owning package, object count, each expected element on it exactly once, the **bounds** of each object (left and right as planned; top and bottom either as planned or both with the inverted sign — EA stores them negative, documented, not measured on EA 17.1 — with one convention for the whole diagram, set by its first object that matches one; anything else is a warning, one per diagram), the notation, each hidden link still hidden |

Notes are content (annotations, the folded tags, foreign-key targets): they are compared once line ends are
normalised, and a difference is an error. Warnings are cosmetic only: a diagram type fallback, a hidden link that
could not be hidden or did not stay hidden, a diagram object away from its planned bounds.

Where the result is read. The builder opens no diagram (an opened diagram takes the place of the console tab and
hides the result line before it can be read) and does not refresh the Project Browser (on EA 17.1 a refresh closes
the console and ends the script, *Measured on EA 17.1*): the new package shows once the operator reloads the browser. The result line is
written to *System Output > Script* (`Session.Output`) and returned to the console, and, once a root package exists,
**at the top of the notes of that package**: the result line, the first 20 errors (then their count), a line
`----`, then the package's own notes. Those lines are ASCII (any other character becomes `?`) and at most 400
characters each. The write is read back. If the write or its read-back fails, the plan's own notes are written back
and read back: when they are, the model is as planned and the missing report is a warning (`WARN [result-notes]`);
when they are not, the root package notes are not what the plan says and that is an error (`ERROR [result-notes]`,
result `INCOMPLETE`). Either way the result line ends with `- result NOT in the root package notes`. The final result
line is written to *System Output* only after this step, so it is the last line there. A run refused before any
package is created (preflight) has no package: its result is the console line alone.

Verify-only mode. Typed before the `eval` on the same console line (with or without `var`), `ENGRAM_SPARX_VERIFY`
takes one of two forms: `var ENGRAM_SPARX_VERIFY=true;`, or a list of 1 to 64 dependent builder file paths,
`var ENGRAM_SPARX_VERIFY=["<dir1>\\GAP-B.js"];` (*Connectors of dependents* below). Either form starts the
verify-only mode; `ENGRAM_SPARX_VERIFY` not defined, or `false`, imports. Any other value (`"yes"`, `1`, `{}`, `[]`, a
list holding something else than non-empty strings, a value that cannot be read) is a malformed request:
`engram-sparx VERIFY: FAILED … malformed request: …`, nothing read, nothing changed, and the flag is kept as it is (a
repeated line fails again, it never imports). In the verify-only mode a builder creates, updates and deletes nothing,
and opens nothing. It looks for the one import of its entry carrying exactly its
two provenance tagged values with its fingerprint, finds what the plan describes inside it — packages by name under
their parent, elements by `engram_id`, connectors between the ends of the plan by `engram_id` (a note link by its two
ends), diagrams by name in their package (when the plan gives one name to several diagrams of a package — names are
deliverable labels and may repeat — each is the one of that name that shows exactly its elements, by the `ElementID`s
of its diagram objects, never by order) — and runs on it the read-back of a build (the table above): the root package counts (an
element added or removed inside the import is an error), the owning package of each element and diagram (an element
moved to another package of the import is an error), the connector inventory (an extra or duplicated connector is an
error) and the bounds of the diagram objects (a warning).

Dry-run mode (added 2026-12-16 for a first import into a real repository; first run on EA 17.1 in V8c, 2026-12-16).
`var ENGRAM_SPARX_DRYRUN=true;` typed before the `eval` on the same console line: the builder creates, updates and deletes
nothing. It reads the package selected in the Project Browser — none selected, or a **model root** (`ParentID` 0), is
`DRY-RUN FAILED`, nothing created (*Target package* below) —, runs the read-only preflight of an import (prerequisites, the whole
repository scanned for import roots), lists the imports of its entry already present, and ends with `engram-sparx DRY-RUN:
OK - <entry> - … - would create under package '<name>' (id <n>, {GUID}) one root package '<name> (import <date> <time>)'
holding …; <k> earlier import(s) of this entry - nothing was created - <n> ms`. The flag is reset by the run. Any other value
than `true` or `false`, or `ENGRAM_SPARX_VERIFY` set on the same line, is a malformed request: `DRY-RUN FAILED`, nothing
changed, the flag kept. A dry run does not prove that EA accepts the writes (a locked package, model security or
rights): only the import does.

Target package (import and dry run). The target is the package selected in the Project Browser, and it must be a
package **inside** a model. Measured on EA 17.1 in V8c (2026-12-16): with no package selected,
`Repository.GetTreeSelectedPackage()` does not return nothing, it returns the model root (`Model`, id 1, `ParentID`
0), and the dry run of that run reported `would create under package 'Model' (id 1)`: an import would have created
its root at the top of the repository. Since then the import and the dry run refuse a model root as they refuse no
selection: `ERROR [fatal] build: the selected package '<name>' (id <n>) is a model root (ParentID 0): an import
would land at the top of the repository. Select a package inside a model. Nothing was created.` (`RESULT:
INCOMPLETE … no root package created`; the dry run: `DRY-RUN: FAILED … nothing was created`). The import no longer
falls back to the first model. The verify-only mode does not depend on the selection: it searches the whole
repository. Each generated builder is rehearsed against both refusals (*What is verified*).

Expected target (optional). `var ENGRAM_SPARX_TARGET="<package name>";` — or the package GUID in its `{…}` form,
compared without case — typed in the console before the builder line (on its own line in the same console tab, so
that the builder line stays short; the run does not reset it): the import and the dry run then refuse, with an
`ERROR` and nothing created, a selected package that is not that one (`… is not the expected target '<name>'
(ENGRAM_SPARX_TARGET). Select that package. Nothing was created.`); a value that is not a non-empty string is refused
the same way. On a match, the output says `engram-sparx: target package '<name>' ({GUID}) is the expected target`.
Not set: only the model-root refusal applies. The dry run states the target it read, name, id and GUID
(`would create under package '<name>' (id <n>, {GUID})`), so that a procedure on a shared repository can run the
dry run, check the target, and give the same TARGET to the import. The model-root refusal holds whatever TARGET says.

Elapsed time. Every `RESULT`, `DRY-RUN`, `VERIFY` and `COUNT` line ends with the elapsed time of the run in
milliseconds, `… - <n> ms` (from the start of the builder or count tool to the line). The copy of the result line in
the root package notes has no elapsed time. A reader of these lines takes the suffix as part of the line: every check
of this directory reads them by their start.

Connectors of dependents: positive proof only. A connector between this import and another import is accepted only
when the plan of the dependent that made it is given to the verifier: `ENGRAM_SPARX_VERIFY` is then a list of the
dependent builder files instead of `true`, e.g. `var ENGRAM_SPARX_VERIFY = ["C:\\...\\GAP-B.js"];`. For each file the
verifier reads the PLAN literal with a strict JSON parser of its own (RFC 8259 grammar, no duplicate key, nothing after
the value; nothing of the file is evaluated or executed) and requires: that plan `needs` this entry **with this fingerprint**; its import is
in the repository once, with its own entry and fingerprint (a dependent given but not imported proves nothing and
is said so); and the connector is declared by that plan with its identity and both ends — the end in this import
resolved through the plan's `refs` and `engram_id`, the other through its own elements' `engram_id` in its import —
each declaration — its two ends and its identity — accepting one repository connector only, whichever plan given
declares it. A dependent import given twice (the same path twice, or two paths to plans resolving to the same root
package) is refused, as is a dependent whose import is the one verified. A connector to another import that no given plan declares is
`unverifiable`: an error, never OK. Without a list, every connector to another import is unverifiable: delete the
dependents first, or give their builders (verified by their SHA-256 like any file of the delivery). A dependent's referenced elements and
connectors are found as its import finds them. The root package notes may carry a result written by the builder
above the plan's notes. Not checked: routes and z-order (cosmetic); bounds are warnings, not errors. The line returned is `engram-sparx VERIFY: OK - <entry>
- 0 error(s) … - root package: <name> - nothing was changed - <n> ms`, or `engram-sparx VERIFY: FAILED …` with the first error;
the list is in *System Output > Script*. A well-formed request is reset to `false` by the run: the next line imports. The mode
exists in builders of the current runtime only, so a verification is always run with a current builder. **Imports made
under the former prefix are not recognised**: a builder of that prefix ignores `ENGRAM_SPARX_VERIFY` and
**imports**; and a current builder in verify-only mode fails on such an import (its root package notes start with the
former result line: `notes not persisted`), and refuses a dependent builder of that prefix in its list (`is not a
engram-sparx builder`). The runtime reads nothing but its PLAN literal and the two flags, so no alias of the former
prefix can be injected: such an import is deleted and imported again with the current builders.

Log file: **off by default**. With `--log-file` the builder writes one new file per run in the user's temp folder,
`engram-sparx-<name>-<date>-<time>.log` (a counter is added if it exists), created with overwrite off; a failure to
write it is stated in the result line. Without it the builder touches nothing outside the repository.

## What is verified, what is assumed

Verified on the target EA 17.1 (JavaScript console), per the conductor's findings: `Packages.AddNew(name,"Package")`,
`Elements.AddNew(name,"ArchiMate3::ArchiMate_BusinessObject")` and `…_Grouping`,
`Connectors.AddNew(name,"ArchiMate3::ArchiMate_Association")` with `SupplierID` and end `Cardinality`,
`TaggedValues.AddNew`, `Diagrams.AddNew`, `DiagramObjects.AddNew("l=..;r=..;t=..;b=..;","")` + `ElementID`,
`Update()`, `new COMObject("Scripting.FileSystemObject")`.

### Measured on EA 17.1

The base type and the MetaType EA 17.1 stores for an object created with each ArchiMate3 creation type, read on the
imports of 2026-12-12 and 2026-12-13 and on the V8 run of 2026-12-15 (tables below). For each of them `Stereotype` is
`ArchiMate_<X>` and `FQStereotype` is `ArchiMate3::ArchiMate_<X>`; `MetaType` is the concept name `<X>`. Since V8 the
table covers every ArchiMate type of the contract: 29 element types and 11 connector types. V8 read every earlier entry
again, with the same values; the column *First measured* gives the run that measured it first.

The V8b run of 2026-12-16 re-imported the 24 view sets with this table into a new disposable repository on EA 17.1:
24/24 RESULT OK, 24/24 VERIFY OK, 0 error, 0 warning, counts as expected, and the verify-only lookup of two
same-named diagrams in one package (`views-5`) passed.

| Concept `<X>` | Kind | Creation type | `Type` (UML base) | `MetaType` | First measured |
|---|---|---|---|---|---|
| Grouping | element | `ArchiMate3::ArchiMate_Grouping` | `Boundary` | `Grouping` | 2026-12-12 |
| BusinessObject | element | `ArchiMate3::ArchiMate_BusinessObject` | `Class` | `BusinessObject` | 2026-12-12 |
| DataObject | element | `ArchiMate3::ArchiMate_DataObject` | `Class` | `DataObject` | 2026-12-12 |
| Gap | element | `ArchiMate3::ArchiMate_Gap` | `Class` | `Gap` | 2026-12-12 |
| Assessment | element | `ArchiMate3::ArchiMate_Assessment` | `Class` | `Assessment` | 2026-12-12 |
| Principle | element | `ArchiMate3::ArchiMate_Principle` | `Class` | `Principle` | 2026-12-12 |
| Constraint | element | `ArchiMate3::ArchiMate_Constraint` | `Class` | `Constraint` | 2026-12-12 |
| Contract | element | `ArchiMate3::ArchiMate_Contract` | `Class` | `Contract` | 2026-12-12 |
| ApplicationComponent | element | `ArchiMate3::ArchiMate_ApplicationComponent` | `Component` | `ApplicationComponent` | 2026-12-12 |
| ApplicationFunction | element | `ArchiMate3::ArchiMate_ApplicationFunction` | `Activity` | `ApplicationFunction` | 2026-12-12 |
| ApplicationInterface | element | `ArchiMate3::ArchiMate_ApplicationInterface` | `Interface` | `ApplicationInterface` | 2026-12-13 (transfer-v6) |
| Plateau | element | `ArchiMate3::ArchiMate_Plateau` | `Class` | `Plateau` | 2026-12-13 (transfer-v6) |
| WorkPackage | element | `ArchiMate3::ArchiMate_WorkPackage` | `Class` | `WorkPackage` | 2026-12-13 (transfer-v6) |
| Deliverable | element | `ArchiMate3::ArchiMate_Deliverable` | `Class` | `Deliverable` | 2026-12-13 (transfer-v6) |
| ImplementationEvent | element | `ArchiMate3::ArchiMate_ImplementationEvent` | `Activity` | `ImplementationEvent` | 2026-12-13 (transfer-v6) |
| BusinessProcess | element | `ArchiMate3::ArchiMate_BusinessProcess` | `Activity` | `BusinessProcess` | V8, 2026-12-15 |
| BusinessFunction | element | `ArchiMate3::ArchiMate_BusinessFunction` | `Activity` | `BusinessFunction` | V8, 2026-12-15 |
| BusinessService | element | `ArchiMate3::ArchiMate_BusinessService` | `Activity` | `BusinessService` | V8, 2026-12-15 |
| ValueStream | element | `ArchiMate3::ArchiMate_ValueStream` | `Activity` | `ValueStream` | V8, 2026-12-15 |
| BusinessInterface | element | `ArchiMate3::ArchiMate_BusinessInterface` | `Interface` | `BusinessInterface` | V8, 2026-12-15 |
| BusinessActor | element | `ArchiMate3::ArchiMate_BusinessActor` | `Class` | `BusinessActor` | V8, 2026-12-15 |
| BusinessRole | element | `ArchiMate3::ArchiMate_BusinessRole` | `Class` | `BusinessRole` | V8, 2026-12-15 |
| BusinessCollaboration | element | `ArchiMate3::ArchiMate_BusinessCollaboration` | `Class` | `BusinessCollaboration` | V8, 2026-12-15 |
| Capability | element | `ArchiMate3::ArchiMate_Capability` | `Class` | `Capability` | V8, 2026-12-15 |
| Value | element | `ArchiMate3::ArchiMate_Value` | `Class` | `Value` | V8, 2026-12-15 |
| Driver | element | `ArchiMate3::ArchiMate_Driver` | `Class` | `Driver` | V8, 2026-12-15 |
| Stakeholder | element | `ArchiMate3::ArchiMate_Stakeholder` | `Class` | `Stakeholder` | V8, 2026-12-15 |
| Goal | element | `ArchiMate3::ArchiMate_Goal` | `Class` | `Goal` | V8, 2026-12-15 |
| Outcome | element | `ArchiMate3::ArchiMate_Outcome` | `Class` | `Outcome` | V8, 2026-12-15 |
| Association | connector | `ArchiMate3::ArchiMate_Association` | `Association` | `Association` | 2026-12-12 |
| Realization | connector | `ArchiMate3::ArchiMate_Realization` | `Dependency` | `Realization` | 2026-12-12 |
| Specialization | connector | `ArchiMate3::ArchiMate_Specialization` | `Generalization` | `Specialization` | 2026-12-12 |
| Access | connector | `ArchiMate3::ArchiMate_Access` | `Dependency` | `Access` | 2026-12-12 |
| Flow | connector | `ArchiMate3::ArchiMate_Flow` | `ControlFlow` | `Flow` | 2026-12-12 |
| Composition | connector | `ArchiMate3::ArchiMate_Composition` | `Association` | `Composition` | 2026-12-12 |
| Aggregation | connector | `ArchiMate3::ArchiMate_Aggregation` | `Association` | `Aggregation` | 2026-12-12 |
| Serving | connector | `ArchiMate3::ArchiMate_Serving` | `Association` | `Serving` | 2026-12-13 (transfer-v6) |
| Triggering | connector | `ArchiMate3::ArchiMate_Triggering` | `ControlFlow` | `Triggering` | 2026-12-13 (transfer-v6) |
| Assignment | connector | `ArchiMate3::ArchiMate_Assignment` | `Association` | `Assignment` | V8, 2026-12-15 |
| Influence | connector | `ArchiMate3::ArchiMate_Influence` | `ControlFlow` | `Influence` | V8, 2026-12-15 |

Consequence in the loader: the read-back of a build, the verify-only mode and the preflight of a referenced connector
accept, for a measured type, **this base and this MetaType only** (with the plan's short and qualified stereotype),
whatever bases the PLAN data lists: `MEASURED_ELEMENT` and `MEASURED_CONNECTOR` in `runtime/builder-runtime.js`. They
replace `STORED_BASE` and `STORED_CONNECTOR_BASE`, which widened the plan's base with a candidate set (`Class` or
`Boundary`, `Realisation` or `Realization` or `Dependency`, …): those candidates are refused now. A type error on a
measured type ends with `expected Type <base>, Stereotype '…', FQStereotype '…', MetaType '<X>' (measured on EA
17.1…)`. Elements as connectors: the qualified stereotype must be exactly the creation type, for measured and
unmeasured types alike, so the same short stereotype and MetaType from another profile is refused. The EA mock (`lib/ea-mock.mjs`) stores exactly these values.

**Unmeasured** (never read back on EA 17.1): since V8, no ArchiMate type of the contract. The tolerant check stays for a
type not in the tables: the element Representation, known to the mock but outside the contract (the generator refuses
it), and any type added later until it is measured. It accepts any base the PLAN data lists (`ARCHIMATE_BASE` in
`lib/model.mjs`), the MetaType not compared, the short and qualified stereotype compared; a type error on it ends with
`(unmeasured on EA 17.1…)`. The mock stores Representation as assumed: `Class`, MetaType `Representation`. Plain UML types
(entities, notes, note links) are outside this table and keep their check and their messages (no `FQStereotype`
compared for a plain UML element).

The runs that gave these values follow; the consequences written in their tables are those of their time, superseded by the table above.

Measured on EA 17.1 (2026-12-12): first real import, local project, the views builder `delivery-set.js`
(lot transfer-v2, runtime v1) over the EX-CONCEPT import of the 2026-12-11 sets. Its created / expected table gave
1 package, 141 / 141 elements, 175 / 175 connectors and 21 / 21 diagrams. Its read-back reported, for each of the 38
grouping zones, `ERROR [readback] z-…: is a Boundary with stereotype 'ArchiMate_Grouping', expected Class with
'ArchiMate_Grouping'`; the result was `INCOMPLETE` because of that expectation, not of missing content. The result
line itself could not be read: the first diagram opened at the end took the place of the console tab.

| Measured | Evidence | Consequence in the loader |
|---|---|---|
| `Element.Type` of an element created with `Elements.AddNew(name,"ArchiMate3::ArchiMate_Grouping")` is `Boundary`; its `Stereotype` is `ArchiMate_Grouping` | the 38 read-back errors above | creation unchanged (the profile type gives the Boundary); the read-back accepts `Class` or `Boundary` for that stereotype only (`STORED_BASE` in the runtime); the mock stores a grouping as a `Boundary`. The PLAN data and the XMI are unchanged (`sType` stays `Class` in the XMI, whose import by EA remains assumed) |
| Element creation types `ArchiMate3::ArchiMate_` + `ApplicationComponent`, `ApplicationFunction`, `BusinessObject`, `DataObject`, `Contract`, `Principle`, `Constraint`, `Assessment`, `Gap`, `Grouping` are accepted by `Elements.AddNew` + `Update()` | 141 / 141 elements created (10, 9, 22, 34, 4, 1, 1, 1, 21, 38) | none |
| Connector creation types `ArchiMate3::ArchiMate_` + `Association`, `Realization`, `Specialization`, `Access`, `Flow`, `Composition` are accepted by `Connectors.AddNew` + `SupplierID` + `Update()` | 175 / 175 connectors created (74, 34, 8, 37, 15, 7) | none |
| A diagram opened by the script at the end replaces the console tab | the result line could not be read, in this run and in the v1 runs | no diagram is opened; the result goes into the root package notes as well (*Where the result is read*) |
| The console input line holds about 600 characters | operator report | the procedure lines are short; a test keeps each documented line within 600 characters with a 200-character path |
| `Repository.RefreshModelView` closes the console and ends the script (measured 2026-12-12) | lot transfer-v3, `EX-CONCEPT.js` `7b5fb458…` (the builder called `RefreshModelView` right after its read-back), new local project: the package `EX-CONCEPT (import …)` was created and no diagram opened, but the *Console* tab closed during the run: no result line, and the package notes held the plan's description only (no `engram-sparx RESULT`, no `----`) | no `RefreshModelView`, `ReloadPackage`, `RefreshOpenDiagrams` or `OpenDiagram` call in the runtime, in any generated builder or in the count tool (static test); the mock ends the run on any of them; the operator reloads the Project Browser by hand |
| With no package selected, `Repository.GetTreeSelectedPackage()` returns the model root (`Model`, id 1, `ParentID` 0), not nothing (measured 2026-12-16) | lot V8c, dry run with nothing selected: `would create under package 'Model' (id 1)` | the import and the dry run refuse a model root as their target, nothing created (*Target package*) |
| Long lines pasted into the console degrade, and a line holding `^` is rejected whole (fr-CA keyboard) | operator report | every documented console line has no `^`, and stays within 135 characters with a short folder (`<dir>\\`), the list form of the verify-only line within 155 (test); long results go to the root package notes; `tools/count.js` gives the counts in one short line |

Measured on EA 17.1 (2026-12-12), second import: lot transfer-v4, project the shared acceptance project, the views builder
`delivery-set.js` (`8dacd896…`) over the EX-CONCEPT import of 19h27 (verified `VERIFY: OK` first). Every count
created = expected (141 elements, 175 connectors, 21 diagrams, 286 diagram objects, 316 `engram_id`, 67 hidden links,
14 / 14 and 12 / 12 referenced); the result was written at the head of the root package notes (the final notes write
is proven) and read `INCOMPLETE - 53 error(s)`, all of them read-back type expectations, none of content:

| Measured | Evidence | Consequence in the loader |
|---|---|---|
| `Element.Type` of an `ArchiMate3::ArchiMate_ApplicationComponent` is `Component` | 10 `ERROR [readback] ac-…: is a Component with stereotype 'ArchiMate_ApplicationComponent', expected Class` | the read-back accepts `Class` or `Component` for that stereotype only (`STORED_BASE`) |
| `Element.Type` of an `ArchiMate3::ArchiMate_ApplicationFunction` is `Activity` | 9 `ERROR [readback] af-…: is a Activity …, expected Class` | the read-back accepts `Class` or `Activity` for that stereotype only (`STORED_BASE`) |
| `Element.Type` of `ArchiMate_BusinessObject`, `_DataObject`, `_Contract`, `_Principle`, `_Constraint`, `_Assessment`, `_Gap` is `Class` | their 22, 34, 4, 1, 1, 1 and 21 elements passed a read-back that accepts `Class` only for them | none |
| `Connector.Type` of an `ArchiMate3::ArchiMate_Realization` is `Dependency` (`Stereotype` `ArchiMate_Realization`, `FQStereotype` `ArchiMate3::ArchiMate_Realization`, ends aggregation 0 / 0) | 34 `ERROR [readback] … is not the ArchiMate3::ArchiMate_Realization of the plan (type Dependency, stereotype 'ArchiMate_Realization' / 'ArchiMate3::ArchiMate_Realization', end aggregation 0 / 0)` (real-01..15, realization-do-*): the values in parentheses are the ones **read** from EA (`typeText` of the connector read through `GetConnectorByID`), not the plan's, which expected `Realisation`. The aggregation of the ends is not compared for a profile connector: it was not the mismatch | the read-back accepts `Realisation`, `Realization` or `Dependency`, with the exact short and qualified stereotype of the plan only (`STORED_CONNECTOR_BASE`) |
| `Connector.Type` of `ArchiMate_Association` is `Association`, of `ArchiMate_Specialization` `Generalization`; of `_Composition` and `_Aggregation`, `_Access`, `_Flow` one of the bases accepted (`Association` / `Aggregation`; `Dependency` / `Association`; `Dependency` / `ControlFlow` / `InformationFlow`) | their 74, 8, 7, 37, 15 connectors passed; the 11 aggregations of EX-CONCEPT passed its verify-only run | which base exactly: printed by v5 (`INFO [measure]`) |

Measured on EA 17.1 (2026-12-13), third import: lot transfer-v6, project the shared acceptance project, the root builders
`EX-APP.js` (`1ef582eb…`, import 10h04) and `EX-MIG.js` (`d2d72e32…`, import 10h14), both imported
next to the verified EX-CONCEPT and delivery-set imports. Every count created = expected (EX-APP: 92
elements, 112 connectors, 1 diagram, 92 diagram objects, 18 hidden links; EX-MIG: 92 elements, 50 connectors, 1
diagram, 92 diagram objects); both diagrams were created as `ArchiMate3::Business`, the first diagram type of the plan
(`DIAGRAM_TYPES.archimate` in `lib/plan.mjs`), no `Logical` fallback. Both results read `INCOMPLETE - 12 error(s)`, all
of them read-back type expectations on types then unmeasured, none of content. In every case `Stereotype` was
`ArchiMate_<X>`, `FQStereotype` `ArchiMate3::ArchiMate_<X>` and `MetaType` `<X>`:

| Measured | Evidence (field lines) | Consequence in the loader |
|---|---|---|
| `Element.Type` of an `ArchiMate3::ArchiMate_ApplicationInterface` is `Interface` | 5 `ERROR [readback]` on EX-APP: read Type 'Interface', MetaType 'ApplicationInterface', FQStereotype exact; expected Class (unmeasured) | measured: `Interface` / `ApplicationInterface` only |
| `Connector.Type` of an `ArchiMate3::ArchiMate_Serving` is `Association` | 7 `ERROR [readback]` on EX-APP: read Type 'Association', MetaType 'Serving', FQStereotype exact, ends aggregation 0 / 0; expected Dependency (unmeasured) | measured: `Association` / `Serving` only |
| `Element.Type` of an `ArchiMate3::ArchiMate_ImplementationEvent` is `Activity` | 12 `ERROR [readback]` on EX-MIG: read Type 'Activity', MetaType 'ImplementationEvent', FQStereotype exact; expected Class (unmeasured) | measured: `Activity` / `ImplementationEvent` only |
| `Element.Type` of `_Plateau`, `_WorkPackage`, `_Deliverable` is `Class`; `Connector.Type` of `_Triggering` is `ControlFlow` | `INFO [measure]` on EX-MIG: Plateau Class (5), Deliverable Class (17), WorkPackage Class (54), Triggering ControlFlow (4); with Gap Class (4), Association Association (22), Aggregation Association (16), Realization Dependency (8), as already measured | measured: these bases and MetaTypes only |

The PLAN data is unchanged (`ARCHIMATE_BASE` in `lib/model.mjs` keeps the bases listed before the measurement): the
bundle fingerprints, the model files and the PLAN literals of the transfer-v6 sets stay the same, and a builder of the
current runtime verifies the two imports of 10h04 and 10h14 (lot transfer-v7).

Measured on EA 17.1 (2026-12-15), fourth run, **V8**: lot V8, the 24 view sets
imported one after the other into a **new disposable local project** (never the shared acceptance project), each
followed by its verify-only run. Every created / expected count matched in the 24 sets (packages, elements, connectors,
`engram_id`, diagrams, diagram objects, hidden links). 14 sets read `RESULT: OK`; the 10 others `INCOMPLETE`, all of
their errors read-back type expectations on the types added for the V8 view sets, none of content. In every case `Stereotype`
was `ArchiMate_<X>`, `FQStereotype` `ArchiMate3::ArchiMate_<X>` and `MetaType` `<X>`:

| Measured | Evidence (field lines) | Consequence in the loader |
|---|---|---|
| `Element.Type` of `_BusinessProcess`, `_BusinessFunction`, `_BusinessService`, `_ValueStream` is `Activity` | `ERROR [readback]`: read Type 'Activity', MetaType '<X>', FQStereotype exact; expected Class (unmeasured) | measured: `Activity` / `<X>` only |
| `Element.Type` of `_BusinessInterface` is `Interface` | `ERROR [readback]`: read Type 'Interface', MetaType 'BusinessInterface', FQStereotype exact; expected Class (unmeasured) | measured: `Interface` / `BusinessInterface` only |
| `Connector.Type` of `_Influence` is `ControlFlow` | `ERROR [readback]`: read Type 'ControlFlow', MetaType 'Influence', FQStereotype exact, ends aggregation 0 / 0; expected Dependency (unmeasured) | measured: `ControlFlow` / `Influence` only |
| `Element.Type` of `_BusinessActor`, `_BusinessRole`, `_BusinessCollaboration`, `_Capability`, `_Value`, `_Driver`, `_Stakeholder`, `_Goal`, `_Outcome` is `Class`; `Connector.Type` of `_Assignment` is `Association` | `INFO [measure]` lines of the passing sets, read with the tolerant check (the plan's `Class`; `Dependency` or `Association`) | measured: these bases and MetaTypes only (the assignment's `Dependency` is refused now) |
| Every type measured before (table above) | `INFO [measure]` lines: the same base and MetaType | none |

One finding of V8 is not a type: the verify-only run of one set (`views-5`) reported two `ERROR [verify]`, one
per diagram, because two diagrams of that set's package have the same name and the verify-only mode found a diagram by
its name alone. Its import read back every diagram; only the verify-only mode was affected. Fixed in the runtime: the
verify-only mode expects a name as many times as the plan gives it in the package, and tells the diagrams of one name
apart by the elements each shows (the names, deliverable labels, are kept).

Every type error now prints what was read and what was expected: `… is not the <creation type> of the plan: read Type
'…', Stereotype '…', FQStereotype '…', StereotypeEx '…', MetaType '…'[, ends aggregation a / b]; expected Type …,
Stereotype '…'[, FQStereotype '…' (ends not compared) | , no stereotype, ends aggregation a / b]`. The read-back of a
build and the verify-only mode print one line `INFO [measure] <element|connector> <creation type>: Type '…', Stereotype
'…', MetaType '…' (<count>)` per distinct value read for the profile types of the plan: the measurement is recorded at
each run. No verified EA 17.1 reference of the ArchiMate3 MDG base types was consulted: the base of every type of the
contract is the one measured (above); representation, outside the contract, stays assumed, with the bases of the plan.

Still assumed after these imports: the `Element.Type` of an ArchiMate3 type not measured (*Measured on EA 17.1*,
unmeasured paragraph: none of the contract since V8); the diagram type of the gap views (`ArchiMate3::Business` or the `Logical` fallback: the warnings
were not read; the two diagrams of lot transfer-v6 were created as `ArchiMate3::Business`); hidden links, routes and
z-order; everything in the table below. Connector base types: measured, see *Measured on EA 17.1* (association,
realization, specialization, access, flow, composition, aggregation, serving, triggering, assignment, influence, each
accepted with its measured base and MetaType only).

**Measured since 2026-12-13** (added 2026-12-12 for the plateau views and the application and migration profiles,
assumed until then as `Class`): `ApplicationInterface` (`Interface`), `Plateau`, `WorkPackage`, `Deliverable` (`Class`) and
`ImplementationEvent` (`Activity`), each created by `Elements.AddNew(name, "ArchiMate3::ArchiMate_<X>")` on EA 17.1 (lot
transfer-v6, third import above) and now in `MEASURED_ELEMENT`. WorkPackage, Deliverable and ImplementationEvent are not
in the plateau views: they are the node types of EX-MIG, needed for that entry to be a prerequisite
(`--reference`), accepted by the guardian on that ground (2026-12-12).

Assumed (documented EA automation API, not yet run on the workstation). The builder reports each failure by name:

| Call | Used for | If EA refuses |
|---|---|---|
| `Repository.GetTreeSelectedPackage()` | parent package | none, or a model root (`ParentID` 0, what EA 17.1 returns when nothing is selected, V8c): refused, nothing created |
| `Package.Element.TaggedValues` (read and `AddNew`) | `engram_entry` / `engram_fingerprint` on the root package | fatal: the import stops with an empty root package to delete. **Every import depends on it** |
| `Collection.Refresh()` before every read, `TaggedValues.Count` / `GetAt`, `Elements.GetAt`, `Connectors.GetAt`, `Packages.GetAt`, `Package.IsModel` (a model root node has no `Element`), `Connector.ClientID`, `Type`, `Stereotype`, `FQStereotype`, `Package.Created` | preflight of a referenced entry | `PREFLIGHT FAILED` or `PREREQUISITE MISSING`, nothing created |
| `Connector.Type` of an ArchiMate3 connector = its UML base (measured for all eleven, assignment and influence by V8, see *Measured on EA 17.1*) and `FQStereotype` = `ArchiMate3::ArchiMate_<X>` | type check of referenced and created connectors | `PREREQUISITE MISSING` (referenced) or `ERROR [readback]` (created) although the content may be right: report the type and stereotype printed in the message |
| `Element.Type` = `Class` / `Note` (measured for the ArchiMate3 types listed above: `Boundary` for a grouping, `Component`, `Activity`, `Interface`) and `Element.Stereotype` = `ArchiMate_<X>`, `entity` or `table`; `Attribute.Type`, `LowerBound`, `UpperBound`, `Stereotype` / `StereotypeEx`, `IsOrdered`, `IsCollection`, `AllowDuplicates`; `ConnectorEnd.Aggregation`; `DiagramObject.ElementID`, `DiagramLink.ConnectorID` / `IsHidden` read through fresh objects | read-back of persisted properties | `ERROR [readback]`, result `INCOMPLETE` although the content may be complete |
| `Repository.GetPackageByID`, `GetElementByID`, `GetConnectorByID`, `GetDiagramByID` | read-back | `ERROR [readback]`, result `INCOMPLETE` although the content may be complete |
| **Access type** (read / write / read-write) of an `ArchiMate_Access`: the property the ArchiMate3 MDG stores it in (a tagged value, or the connector direction) | **not represented natively**: not set by the builder, the mode is written in the connector notes; EA draws a plain access, the same for the three modes (referenced access connectors included) | to measure on EA 17.1: create one access of each mode by hand, read its tagged values and `Direction`; then set it in the runtime (a tagged value would need the guardian's agreement: connectors carry `engram_id` only) |
| Nesting by position only: an element placed inside a grouping on a diagram is not made its child in the model (`ParentID` untouched), and EA keeps it where it is put | views with groupings | if EA re-parents or moves it, report it; the diagram objects carry explicit coordinates and z-order |
| Layout coordinates used as EA diagram units, 1:1 (`--layout-scale` to change it), y growing downwards as for the computed layouts | views with a layout file | diagram too large or too small: regenerate with another scale |
| Bend points: the diagram's existing link of the connector, else `DiagramLinks.AddNew("","")` + `ConnectorID`; `Path = "x1:y1;x2:y2;"` — one `x:y;` per bend point, in diagram units, **y negative downwards**, ends excluded — and `LineStyle = 3` (custom line); read back through `GetDiagramByID` + `DiagramLinks.Refresh()`. **None of this is measured on EA 17.1**: the Path format, its sign convention, whether a link created by script before the diagram is first opened is kept, and whether `LineStyle` is needed. The mock follows the documented object convention (`DiagramObjects.AddNew` takes `t`/`b` positive, the repository stores `top`/`bottom` negative) and stores a path as written, so it cannot tell a mirrored path from a right one: the acceptance import (item 6) must | routed connectors of the views | `WARN [route-link]` or `WARN [route-readback]` (cosmetic), or lines drawn straight or mirrored: the model is complete. To settle it, route one connector by hand in EA, read `DiagramLinks.GetAt(i).Path` and `.LineStyle` in the console, and report them: the format is one line in `lib/plan.mjs` |
| ArchiMate creation types not in *Measured on EA 17.1* (`_Aggregation` is **measured**, not assumed: field line `INFO [measure] connector ArchiMate3::ArchiMate_Aggregation: Type 'Association', Stereotype 'ArchiMate_Aggregation', MetaType 'Aggregation' (11)`; `_Composition`, `_Specialization`, `_Realization`, `_DataObject`: creation measured too, see above) | other ArchiMate types | `ERROR [connector]` / `[element]` |
| The ArchiMate 3.2 relationship table (`lib/archimate32-relations.json`) is derived from Archi's matrix (`release_5.12.1`), which implements Appendix B of the specification; **not verified independently against the normative Appendix B** | refusal of the relationships it does not allow, at planning | a relationship the specification allows is refused, or one it excludes is let through: report the pair; a new pin of the matrix is a new run of `tools/archimate32-relations.mjs` |
| Diamond at the source end of ArchiMate composition/aggregation | whole → part reading | check visually; if reversed, report it (one-line fix in `lib/model.mjs`) |
| **To measure on EA 17.1 before the ArchiMate3 aggregation / composition mapping counts as proven** (one `ArchiMate3::ArchiMate_Aggregation` and one `_Composition` created by the builder, read in the console): 1. `Connector.Type`: measured, `Association` for both (*Measured on EA 17.1*); 2. `ClientEnd.Aggregation` **and** `SupplierEnd.Aggregation` (0, 1 or 2 on each end); 3. the side the diamond is drawn on, against source = whole | type check of these connectors; the base is checked against the measured `Association`, the end aggregation of a profile connector is not compared | until the ends and the diamond are measured the mapping is an assumption. Then: compare the two measured end values for profile connectors, and swap the ends if the diamond is on the wrong side |
| `Elements.AddNew(name,"Class")` + `Stereotype="entity"`, `Attributes.AddNew(name,type)` with `Stereotype`, `LowerBound`, `UpperBound`, `Pos`, `Notes` | ERD entities | `ERROR [element]` / `[attribute]` |
| `Elements.AddNew("","Note")`, `Connectors.AddNew("","NoteLink")` | gap notes and their links | `ERROR [element]` / `[connector]` |
| `Connectors.AddNew(name,"Generalization")`, `"Realisation"`, `ClientEnd.Aggregation`, `ConnectorEnd.Update()` | UML links between entities, connector ends | `ERROR [connector]` / `[connector-details]` |
| Diagram types `ArchiMate3::Business`, `Extended::Data Modeling` | MDG diagram types | falls back to `Logical` with a warning; elements render the same |
| `Diagram.StyleEx` with `TConnectorNotation` | IE crow's feet | `ERROR [diagram-notation]`; set the notation by hand |
| `DiagramLinks.AddNew` + `IsHidden` | hidden links (see Layout) | warning; the links stay visible (delete them from the diagram only, never from the model) |
| `DiagramObject.Sequence` | groupings behind their members | ignored; use *Z-Order > Send to back* |
| Notes read back equal to what was written, line ends apart (`Package.Notes`, `Element.Notes`, `Attribute.Notes`, `Connector.Notes`) | read-back of notes | `ERROR [readback] … notes not persisted` although the text may be there in another form (EA formatting): report the note as EA shows it |
| `Session.Output`, `Repository.WriteOutput`, `FileExists`, `CreateTextFile(path,false,true)`; `Package.Notes` + `Update()` on a package read through `GetPackageByID` (the result in the root package notes) | reporting | skipped or stated in the result line. `RefreshModelView` and `OpenDiagram` are never called (they end the console on EA 17.1) |

Choices kept, and why:

| Choice | Status | Reason |
|---|---|---|
| `Association` **or** `Aggregation` accepted as `Connector.Type` of an ArchiMate3 aggregation / composition | closed: measured `Association` for both (*Measured on EA 17.1*); the runtime accepts that base only, `ARCHIMATE_BASE` in `lib/model.mjs` (PLAN data) is left as it is so that the sets already imported keep their identity | — |
| End aggregation of an ArchiMate3 connector not compared | kept | The builder sets no aggregation on a profile connector; EA draws the diamond from the stereotype and may or may not report it on an end (see the diamond row above). Comparing it to 0 could fail a correct import. Plain UML connectors, where the builder does set it, are compared on both ends |
| A tagged value other than `engram_id` on a created element or connector | **error** (guardian rule), with an allowlist | `CFG.profileTags` in the runtime lists the names EA or a profile adds by itself; it is empty because none is known. If EA 17.1 adds one, the error names it: add it to the list, with the guardian's agreement, and regenerate |
| Attribute position (`Pos`) not compared | kept | The order of attributes is display order, not part of the contract (`ordinal` only sorts them); name, type, notes, bounds and keys are compared |
| Publication is not transactional: no journal, no roll-back, no automatic recovery | decided by the guardian | Outputs are disposable and regenerable. A journal and a recovery path were more code and more failure states than the files are worth; integrity is enforced at consumption instead (a prerequisite set is accepted only as its manifest describes it, checked at load and in `verify()`; at delivery, by the mandatory step 1b), and leftovers fail closed. See *Output rules* |
| No separate check of duplicate persisted `engram_id` among created elements | kept | The persisted value is a one-to-one image of the canonical identity, whose uniqueness is enforced. Connectors have the explicit check of all three faces, created and referenced together ("Connector identity, after ownership"). Existing (prerequisite) identities are checked for uniqueness in preflight, elements and connectors |

XMI (experimental): implemented for the features of the bundle and emit models only. **A plan that uses a feature of
the views is refused by the XMI path** — the element types other than business object, data object, grouping,
entity and note; the relationship types flow, access, serving, triggering, assignment; `root.ownership`; explicit
diagram membership (`nesting`, `connectors`); given `positions` and `routes` — with `the XMI export does not
implement …: use the JS builder (<name>.js) for this model`. Such a generation has no XMI: its set is the model,
the builder and the manifest; `verify()` still checks that every referenced object is defined inside the root
package of the prerequisite XMI of its owner entry (or, for an owner set without XMI, created by its builder); `publish()` refuses to run next to a `<name>.xmi` left by an
earlier generation (named, not deleted). The XMI of the three existing kinds is unchanged, byte for byte.
Everything about how EA *reads* the file is assumed — the `xmi:Extension` layout, the stereotype `xrefs`, the
UML base of each ArchiMate stereotype, the package tagged values, diagram geometry and `style2`, hidden links, and
references to GUIDs defined by another file. Verified offline only: well-formed, ASCII, unique ids, every reference
resolves (inside the file or in the XMI of the owner entry, itself of the expected fingerprint), counts match the
model. The XMI path is experimental and outside the integrity guarantee: use it only if the JS path is
unavailable, and on a scratch package first. A deterministic XMI re-import updates in place: the fresh-package
guarantee applies to the JS builder only.

Offline validation (`lib/checks.mjs`), run by every generation and by the tests, in this order:

1. static, on the builder **and on every prerequisite builder**: ASCII only; parses as ES3 with no reserved word as
   property name, and as ES5 (acorn); builder shape (fixed head + canonical closed-schema data literal + fixed
   runtime); the builder is the canonical emission of the plan; prerequisite artefacts present for the referenced entries
   and for no other, each set the one its manifest describes (content hashes) and one generation (manifest, model
   file, builder and XMI of the same entry and fingerprint), of the expected fingerprint. **If any static check fails, no builder is executed — neither the generated one nor a
   prerequisite** (Node's `vm` is not a security boundary);
2. rehearsal in a Node mock of the EA object model (`lib/ea-mock.mjs`), on a repository that already holds content
   — including look-alikes with the same names and bare `engram_id` outside any import root — and, for a model with
   references, after running the prerequisite builders. Two setups: package selected; package selected and MDG
   diagram types refused. A third run selects nothing, a fourth the model root: both refused, nothing created. Asserted: counts equal the plan; no object left without `Update()`; the committed state
   of every pre-existing object is unchanged (the size of the connector lists apart: a new link is listed by the
   existing element it starts from or ends on); every new connector has an end in the new package (R-B); deleting
   the new root restores the previous snapshot exactly, connector lists included;
3. an injected failure must give `INCOMPLETE`; so must a repository that silently alters a saved `engram_id` or
   root tagged value; without its prerequisite a referencing model must stop with nothing created;
4. XMI checks: R-A on the root package of the file and of each prerequisite file, referenced objects inside the
   root package of their owner's file.

The mock keeps the proxy a script holds apart from the committed record: `Collection.GetAt` and
`Repository.Get*ByID` return a fresh view built from the committed state only (a dropped property reads as absent,
never as what the script had set), and a `persist` hook lets a test make a successful `Update()` lose, alter or
drop properties. As in EA, an element lists the connectors of both its ends, and elements and diagrams carry the
`PackageID` of their package; a grouping is stored as a `Boundary`; an object read again has its collections
loaded from the committed state. `RefreshModelView`, `ReloadPackage`, `RefreshOpenDiagrams` and `OpenDiagram`
close the console, as measured: the call throws and so does every later call into the mock, so nothing the script
does afterwards is saved or output, and the run has no verdict (`closed` names the call); `reopen()` is the
operator opening the console again. It proves control flow, counts, read-back and
non-interference. It does not prove that EA accepts a type string. The `vm` timeout of one execution is 10 s; measured, the largest
builder at hand (GAP-B) runs in about 13 ms.

## Operator procedure (target workstation)

Scope of the integrity guarantee. It covers the **JS builder path** below, with the delivery verification of step
1b. The **XMI import path is experimental and outside the guarantee**: EA's XMI import checks no prerequisite, GUIDs
do not depend on the fingerprint, and a dependent XMI imported over an older prerequisite resolves its references
silently. Nothing in the loader verifies that path on the workstation.

0. **Order.** `EX-CONCEPT.js` first, then `GAP-B.js`: the gap model references the 12 conceptual elements and the
   17 links of EX-CONCEPT and does not re-create them. Use the `EX-CONCEPT.js` delivered **in the same delivery** as
   `GAP-B.js`, and keep exactly one import of it in the repository. `EX-ERD.js` is independent.
1. **Download.** Extract the delivered lot into a **short folder**, `<dir>` below: a drive letter and one short folder name (or save each raw file
   with its exact name, `.js` not `.js.txt`). The console lines below name `<dir>\\`: replace `<dir>` by
   your folder, keep it short (each line then stays within about 135 characters). A delivery holds, for each model, the builder `<name>.js` **and its manifest
   `<name>.set.json`**. A complete delivery takes one run of the generator per entry, all into the same output
   directory, the prerequisites first (EX-CONCEPT, then GAP-B against it); deliver the files of that directory
   as they are after the last run.
1b. **Verify the delivery — mandatory, before any import.**
   - For each `<name>.js` to import, compute its SHA-256 and compare it with the value its manifest gives for
     `<name>.js` (`files` in `<name>.set.json`; 64 hexadecimal characters, case does not matter):

     ```
     certutil -hashfile "<dir>\EX-CONCEPT.js" SHA256
     ```

     A difference, or a missing manifest: **stop**, do not import, ask for the delivery again.
   - Never mix files of two deliveries: every file imported in one session comes from the same downloaded set. If
     an earlier download is still in the folder, remove it first.
   - Dependencies — **every `requires` entry of every delivered dependent**. A dependent model (one whose manifest
     has `requires`) may depend on several roots, and each one is checked, not only the first. For each dependent
     `<D>` and each entry `<R>` listed under `requires` in `<D>.set.json`:
       1. `requires` > `<R>` > `files` > `<R>.js` must equal the SHA-256 you computed for the delivered `<R>.js`
          (the builder you verified against `<R>.set.json` above);
       2. `requires` > `<R>` > `fingerprint` must equal the `fingerprint` of `<R>.set.json`.

     Example: `GAP-B.set.json` records, under `requires` > `EX-CONCEPT` > `files` > `EX-CONCEPT.js`, the SHA-256
     of the prerequisite builder it was generated against; it must equal the SHA-256 computed for the delivered
     `EX-CONCEPT.js`, and the `fingerprint` next to it the one in `EX-CONCEPT.set.json`. A dependent that also required
     EX-ERD would be checked the same way against `EX-ERD.js` and `EX-ERD.set.json`.
     Any difference, for any entry: **stop** — the sets are not of the same delivery (a root regenerated after the
     dependent keeps its fingerprint and changes its builder; the builder's own preflight cannot see it).
   - In the EA repository, **before each dependent is imported**: for every root it requires there is exactly one
     package of that root, created with result `OK` by the `<R>.js` verified above, in this delivery, and not edited
     since. An import of a root made from **another delivery** is deleted first (the dependents built on it before
     it), even when its fingerprint is the same: the preflight checks the entry and the fingerprint of the import
     it finds, and cannot tell two generations of one bundle state apart.
   - **A root kept from an earlier delivery.** When only the runtime changed, a dependent may be generated against the
     set of a root that is already imported, if that set's builder carries a released runtime (*Released runtimes*;
     none today: until one is released, every root is imported again with its current builder). Its `requires` then names that earlier builder (for EX-CONCEPT:
     `EX-CONCEPT.js` SHA-256 `600ab205…`), and the delivery carries the earlier `<R>.set.json` (not `<R>.js`, which
     is not imported again). Check `requires` > `<R>` against that `<R>.set.json` (same `files`, same
     `fingerprint`) and against the `<R>.js` kept from the earlier delivery (its SHA-256). The import of `<R>` kept
     is the one that builder made, the only one, not edited since. Its own result does not decide (a `v1` import of a
     root holding groupings said `INCOMPLETE`, one false `is a Boundary …` per grouping, and its line was hidden by
     the diagram it opened), nor do counts. **It is kept only if the verify-only run passes on it**: the delivery
     carries, in a folder `vf\` (verify), the current `<R>.js` of the same bundle state and its manifest
     `<R>.set.json` (check the SHA-256 of that `<R>.js` against that manifest, as above). Before the dependent is
     imported, in the console (steps 2–3), type the line below (one line). It changes nothing.
     Every dependent of `<R>` still in the repository must be deleted first (the dependent being replaced is), or its
     builder given in the list (*Connectors of dependents*): for EX-CONCEPT, an import of `GAP-B` made from the
     sets of 2026-12-11 is given with its `GAP-B.js` of that delivery (second line below).

     ```
     var ENGRAM_SPARX_VERIFY=true;eval(new COMObject("Scripting.FileSystemObject").OpenTextFile("<dir>\\vf\\EX-CONCEPT.js",1).ReadAll())
     var ENGRAM_SPARX_VERIFY=["<dir1>\\GAP-B.js"];eval(new COMObject("Scripting.FileSystemObject").OpenTextFile("<dir>\\vf\\EX-CONCEPT.js",1).ReadAll())
     ```

     `engram-sparx VERIFY: OK - EX-CONCEPT - 0 error(s) …`: keep the import, go on with the dependent. `VERIFY: FAILED`
     (any error, `MISSING`, `AMBIGUOUS` or `unverifiable` included): delete the dependents, then that import, and import the current
     `<R>.js` with a dependent generated against it. Either line above verifies: it starts with `var ENGRAM_SPARX_VERIFY=`
     and `true;` or the list of dependent builders, and it names the file of the verify folder (`vf`; with a folder `<dir>\\`
     these two lines are 126 and 147 characters long). Without the flag (or
     with `false`), or with a builder of the former prefix, it imports; with any other value, it fails as a malformed request and
     changes nothing.
2. **Open EA** on a local scratch project (first import: not the shared repository; the target path is open item
   OPEN-8 of EX-CONCEPT). In the Project Browser, select the package that will receive the import. With nothing
   selected, EA 17.1 hands the model root to the builder, which refuses it (nothing created): a model root is never
   a target. Select it again **before each import**: the builder creates its package
   under the selected one, so a root of an earlier import left selected (to read its notes or count it) would receive
   the next import.
3. **Open the JavaScript console** (*Specialize > Tools > Scripting*, *Console* tab, JavaScript engine).
4. **Type one line** per file (keep the doubled backslashes). An import line starts with `var ENGRAM_SPARX_VERIFY=false;`:
   a flag left by an earlier verify-only line can never turn it into a verification, nor a malformed one into a
   refusal:

   ```
   var ENGRAM_SPARX_VERIFY=false;eval(new COMObject("Scripting.FileSystemObject").OpenTextFile("<dir>\\EX-CONCEPT.js",1).ReadAll())
   ```

   The same line with `delivery-set.js`, `GAP-B.js` or `EX-ERD.js`. The line has no `^` (a
   pasted line holding one is rejected whole on a fr-CA keyboard), backtick, `¨` or `|`. Long pasted lines degrade:
   keep the folder short (with `<dir>\\` each line is within about 135 characters; the console itself takes about 600).
   Forward slashes (`"<dir>/EX-CONCEPT.js"`) should also work with FileSystemObject (not tried). Neither the builder nor
   the count tool refreshes the Project Browser or opens a diagram (on EA 17.1 a refresh closes the console and ends
   the script): once the line has returned, reload the browser by hand (select the package that received the import
   and use EA's reload or refresh command of the Project Browser) to see the new package.
5. **Read the result.** The line returns `engram-sparx RESULT: OK - <entry> - 0 error(s) …` and the name of the package
   it created, e.g. `EX-CONCEPT (import 2026-12-11 14h05)`. No diagram is opened: the line stays in the console. The
   same line, followed by the first 20 errors, is **at the top of the notes of that package**: select it in the
   Project Browser and read the *Notes* window (the package's own notes follow the line `----`). The detail is in the *System Output > Script* tab (and,
   for a file generated with `--log-file`, in the log file named at the end of the line). `INCOMPLETE` lists every failed step as `ERROR [step] id: reason` and
   repeats the first one in the result line.

   | Result | Meaning | What to do |
   |---|---|---|
   | `PREREQUISITE MISSING: no import of EX-CONCEPT with fingerprint …` | EX-CONCEPT is not in this repository, or was imported from another delivery (the candidates are listed) | run the `EX-CONCEPT.js` of the same set, then this file again. Nothing to delete |
   | `PREREQUISITE AMBIGUOUS: 2 imports of EX-CONCEPT …` | the same EX-CONCEPT was imported more than once | keep **only** a package that this session's verified `EX-CONCEPT.js` (step 1b) created with result `OK` and that nobody has edited since. A package of unknown provenance, an experimental XMI import or an edited package is never the one to keep: delete it. If no listed package qualifies, delete them all and run the verified `EX-CONCEPT.js` again. Import a dependent only once the prerequisite import has said `OK` |
   | `PREREQUISITE MISSING: the import … has no element …` / `connector …` | the EX-CONCEPT import is incomplete or was edited | delete it, run `EX-CONCEPT.js`, then this file |
   | `PREREQUISITE AMBIGUOUS: the package … carries …` / `… carries 2 engram_id …` | the EX-CONCEPT import was edited: duplicated tagged values | delete it, run `EX-CONCEPT.js`, then this file |
   | `PREFLIGHT FAILED: the repository could not be inspected (…)` | EA refused a read; the builder does not decide on a partial view | nothing to delete; report the message |
   | `PREFLIGHT REFUSED: …` | the file would link two elements it does not own, or was altered | do not import; report it |
6. **Check after the import.** Select the root package the import created (`<name> (import …)`) and type the line of
   the count tool delivered with the builders; it reads only (no update, no refresh, no diagram opened):

   ```
   eval(new COMObject("Scripting.FileSystemObject").OpenTextFile("<dir>\\count.js",1).ReadAll())
   ```

   It returns one line, `engram-sparx COUNT: el=… cx=… dia=… dobj=… tags=… ptags=… pkg=… - <n> ms`, over the selected package and
   its sub-packages: `el` elements, `cx` distinct connectors with at least one end on one of those elements (note
   links included), `dia` diagrams, `dobj` their diagram objects, `tags` tagged values of those elements and
   connectors, `ptags` tagged values of the packages themselves. For an import they are the figures of its plan
   (`expect`: elements; connectors + noteLinks; diagrams; diagramObjects; tags; packageTags). EX-CONCEPT:
   `el=12 cx=17 dia=1 dobj=12 tags=29 ptags=2`, read before any dependent is imported (a dependent's connectors to
   EX-CONCEPT have an end there and count too). Select the receiving package again before the next import (step 2).

   | Model | Elements | Connectors | Attributes | Diagram |
   |---|---|---|---|---|
   | EX-CONCEPT | 12 (9 business objects, 3 groupings) | 17 (8 relations, 9 grouping memberships) | 0 | 1, ArchiMate |
   | EX-ERD | 7 entities | 6 relationships | 21 | 1, ERD in IE notation |
   | GAP-B | 55 created (12 entities, 12 data objects, 7 business objects, 24 notes) in 4 packages, plus 12 referenced from EX-CONCEPT | 54 created, plus 64 note links; 17 referenced | 134, untyped | 4: conceptual, IT ERD, mapping, gaps |

   - The created / expected table shows no `MISMATCH`; the root package has the tagged values `engram_entry` and
     `engram_fingerprint`.
   - EX-CONCEPT: the business objects sit inside their three groupings; multiplicities appear on the associations
     only; the composition Alpha → Foxtrot has its diamond on the Alpha side; each element and connector
     has the tagged value `engram_id`.
   - EX-ERD: «entity» classes with typed attributes, `PK` / `FK` markers, crow's feet on the relationships
     (many on the child side). Accents display correctly in names and notes.
   - GAP-B: `referenced elements found: 12 / 12` and `referenced connectors found: 17 / 17`; Alpha exists
     once in the repository and its *Find in all Diagrams* lists the EX-CONCEPT diagram and three GAP diagrams. The
     gap view shows business objects on the left, data objects on the right and the 24 notes in two columns between
     them; the connectors that the conceptual and mapping views already show are hidden on that view only.
   - Connector routing is EA's default (straight lines); move lines by hand if a label is hidden.
7. **Roll back.** The builder only adds one dated package; on existing content it only adds connectors and diagram
   objects that point at referenced elements, and those go away with the package. To undo: right-click the dated
   package in the Project Browser > *Delete*, confirm (GAP before EX-CONCEPT). Do this before any retry after an
   `INCOMPLETE` result that created a root package. Each run creates a new dated package, never a merge.

Experimental path, XMI — **outside the integrity guarantee** (see the scope note above): use it only if the JS path
is unavailable, on a scratch repository, and check the result by eye. Select the target package, *Publish > Model Exchange > Import Package from XMI* (or
`Repository.GetProjectInterface().ImportPackageXMI`), choose `<name>.xmi`. Order: `EX-CONCEPT.xmi` before
`GAP-B.xmi`, and never *Strip GUIDs* on either, or the references break. Re-importing the same file into the
same repository updates the package in place. A package imported by XMI and one built by the JS builder are
unrelated copies. Roll back: delete the imported package.

## Layout

Computed at generation time (`lib/layout.mjs`). A grouping that aggregates or composes other elements of the diagram
becomes a container, recursively; the links from that grouping to the members drawn inside it are hidden on that
diagram (the nesting shows them). Without groupings there is one band per element type, and inside a band the
elements are layered along the connectors (referenced elements above, referencing below), ordered by barycenter,
with each upper element pulled over the elements that point at it. Entity boxes are sized from their attribute
list. A diagram that holds notes is laid out the same way and keeps every relationship.

Note-centred view, **opt-in per diagram** (`--note-view <id>` or `layout: "note-centred"`): the first element type
in a left column, the other types in a right column, the notes between them (two columns above 12 notes), each
level with what it annotates. On that view a model connector is hidden only if another diagram of the model still
shows it; a connector no other diagram shows stays visible. That filter concerns only what the note-centred layout
hides: when the diagram holds groupings with members, the container layout applies and the links to the members
drawn inside their grouping stay hidden as on any diagram.

## Files

| File | Role |
|---|---|
| `index.mjs` | the one entry point for a host repository: the adapters, `generate()`, `publish()`, the prerequisite constructors, `main()`, the paths `CLI` and `COUNT_JS` |
| `sparx.mjs`, `cli.mjs` | the command line (`node sparx.mjs …`) and its `main()` |
| `lib/generation.mjs` | `generate()` (frozen, registered result), the two prerequisite constructors (a set is accepted only as its manifest describes it) and `publish()` (temporary file then rename per file, manifest last, exact report on failure) |
| `lib/output.mjs` | output safety (`assertSafeOutput`) and the write of one file in full |
| `lib/model.mjs`, `lib/model-contract.mjs`, `lib/model-ea.mjs` | contract validation, its vocabulary, EA type mapping, ArchiMate relationship lookup |
| `lib/archimate32-relations.json`, `tools/archimate32-relations.mjs` | the ArchiMate 3.2 relationship table of the supported types (derived, pinned source in its `source` member) and the script that derives it from Archi's `relationships.xml` |
| `lib/from-bundle.mjs`, `lib/csv.mjs` | engram bundle adapter (read-only): conceptual, logical ERD and ArchiMate profiles; its CSV reader |
| `lib/from-views.mjs` | ArchiMate view-set adapter (read-only, experimental): one diagram per view, engram bindings, model ownership, layout files contained in their directory |
| `lib/plan.mjs`, `lib/plan-identity.mjs` | model → plan: canonical identity, owners, GUIDs, references, refusals, EA types, tags, layout, expected counts |
| `lib/layout.mjs`, `lib/layout-boxes.mjs`, `lib/layout-notes.mjs` | diagram layout |
| `lib/emit-builder.mjs`, `runtime/builder-runtime.js`, `runtime/builder-routes.js` | JS builder: fixed head + data literal + fixed ES3-level runtime; the block added to the runtime of a plan that routes connectors |
| `lib/emit-xmi.mjs` | XMI 2.1 (refuses a plan that uses the views features) |
| `tools/count.js` | read-only EA console count tool, shipped next to the sets it counts |
| `tools/gen-fixtures.mjs` | writes the synthetic test fixtures (`test/fixtures/`) from its own parameters |
| `NOTICE` | upstream, pinned commit, MIT licence text and regeneration command of `lib/archimate32-relations.json` |
| `contracts/ea-17.1-fr.json` | the measured EA 17.1 type table, a contract artefact (*Extraction*) |
| `lib/checks*.mjs`, `lib/ea-mock*.mjs` | offline validation: static checks, rehearsal in the EA mock, XMI and set checks |
| `test/*.test.mjs`, `test/helpers*.mjs`, `test/fixtures/` | the tests, on synthetic fixtures (`EX-*` entries, a plateau view set) |

## Extraction

This directory is repository-agnostic: it moves **as is** into the engram repository, as the sub-package
`engram-sparx/` (`@sentropic/engram-sparx`, see `package.json`), behind the verb `engram export sparx` (`--verify`).
A host repository keeps only a thin adapter that imports `index.mjs` and injects its own texts and defaults.

**What moves.** Every file of this directory, and nothing else: `package.json`, `package-lock.json`, `README.md`, `NOTICE`, `index.mjs`,
`sparx.mjs`, `cli.mjs`, `lib/`, `runtime/`, `tools/`, `contracts/`, `test/` (with `fixtures/`). The
`boundary.test.mjs` test holds the directory to the rules below.

**Boundary rules** (checked by `test/boundary.test.mjs`):

- no relative import leaves the directory; the packages imported are `node:` built-ins and the three pinned in
  `package.json`: `yaml` (entry and profile files), `acorn` (ES3/ES5 syntax check of a builder) and `saxes` (XMI
  well-formedness). The tests use `node:test` and the same three packages only. Zero Python;
- nothing reads a path of the host repository by default: the CLI requires `--out`, the adapters read only the
  directories they are given;
- no client or repository name in any file (code, tests, fixtures, documentation); the former prefix
  named nowhere; no deployment wording (operator machine, index of the first repository) and no
  drive-letter lot path: a lot folder is written `<dir>`;
- the fixtures are synthetic **from scratch**: `tools/gen-fixtures.mjs` writes all of `test/fixtures/` from its own
  parameters (invented ids, names, counts and shapes; each `PROVENANCE.json` fingerprint is the SHA-256 of the
  generated bundle files). Coverage: every node and relation type of the conceptual, logical ERD, application and
  implementation-and-migration profiles, groupings with members, foreign keys, a profile the adapter refuses, and a
  view set binding two entries with objects drawn in several views; and `type-views/EX-TYPES`, the synthetic set of
  the X1 runs on EA, which creates every element and relationship type of `contracts/ea-17.1-fr.json`
  (`test/type-coverage.test.mjs`). An element drawn twice in one diagram is not in the model contract (a diagram
  lists an element once): an X1 run that needs one adds the second occurrence by hand in EA, after the verification.
  `node tools/gen-fixtures.mjs` regenerates them;
- every Node module (`*.mjs`) holds at most 150 counted lines (non-blank, non-comment); every non-test module
  starts with `// @ts-check` and types its exports in JSDoc. **Exempt**: the JScript files that run inside EA, not
  in Node — `runtime/builder-runtime.js`, `runtime/builder-routes.js`, the released runtimes under
  `runtime/released/` when there are some (byte-for-byte records of delivered runtimes) and `tools/count.js`. The data file
  `lib/archimate32-relations.json` is not code.

**Adapter contract.** A host imports `index.mjs` only:

| Export | What a host passes or gets |
|---|---|
| `fromBundle(entryDir, { notes })` | `notes`: the root package notes, `{id}` replaced by the entry id; default `BUNDLE_NOTES` = `Projection Sparx de l'entrée engram {id} ; source de vérité : engram.` |
| `fromViews(viewsDir, { layouts, scale, notes })` | `notes`: `{id}` replaced by the name of the view set; default `VIEWS_NOTES` = `Vues ArchiMate de l'ensemble {id} ; source de vérité : les fichiers de vues.` |
| `generate(model, options)`, `publish(g, out, inputs)` | the generation and its publication into the output directory the host chooses |
| `loadPrerequisite(dir, entry[, name])`, `inMemoryPrerequisite({ entry, js, xmi })` | the two prerequisite constructors |
| `main(argv)`, `CLI` | the command line in process, or its path to run it as a child process; `--out` and `--root-notes` are the injected values |
| `COUNT_JS` | the path of the read-only count tool, for a host that ships it with a lot |
| `normalize`, `FORMAT`, `ARCHIMATE_RELATIONS`, `archimateRule`, `assertSafeOutput` | the model contract and the relationship table, for a host that checks its own views |

The root package notes are part of the model, the builder and the set manifest: a host that has published sets with
its own text passes that same text, and its sets stay byte-identical. The names `engram-sparx` (model format
`engram-sparx-model/1`, the console lines `engram-sparx RESULT` / `VERIFY` / `DRY-RUN` / `COUNT`, the flags
`ENGRAM_SPARX_VERIFY` and `ENGRAM_SPARX_DRYRUN`, the `.engram-sparx-*` leftovers) are the loader's own prefix, in the
runtime and in every set generated here.

**Status of the renamed runtime.** Every EA 17.1 run of the contract artefact (transfer-v2 to V8b) was made with the
runtime under its former prefix: proven on EA 17.1 under its former prefix at source commit 4ed1f3d.
The rename changed nothing else: the sets generated at that commit and after it differ by the prefix only (a diff
with the prefix normalised is empty, the manifests' hashes recomputed on the renamed files). **The re-proof of the
renamed runtime is pending**: the synthetic X1 run on the engram side and the next delivery lot of the host
repository. Imports made under the former prefix are not recognised by verify-only or dry-run, and no alias can be
injected (*Verify-only mode*). The status is recorded in `contracts/ea-17.1-fr.json` (`provenance.runtimeStatus`).

**Contract artefact.** `contracts/ea-17.1-fr.json` is the measured EA 17.1 table (*Measured on EA 17.1*), keyed by EA
version and locale: for each ArchiMate3 creation type, the base type and the MetaType EA stores, the run that first
measured it, and the runs that gave the table (transfer-v2 to V8b, with their dates and counts; V8b: 24 sets of 24
imported and verified, no error). The runtime embeds the same table (`MEASURED_ELEMENT`, `MEASURED_CONNECTOR`), kept
there so that the runtime text of the delivered sets does not change; `test/contract.test.mjs` holds the runtime and
the EA mock equal to the artefact, entry for entry. A measurement on another EA version or locale is a new file.

**Run the tests** in the package directory: `npm ci && npm test` (`node --test test/*.test.mjs`); `package-lock.json`
pins `yaml` 2.8.3, `acorn` 8.19.2 and `saxes` 5.0.1 with their integrity hashes. The independent derivation of the
ArchiMate table reads the two pinned Archi files from `SPARX_ARCHI_DIR`, and is skipped, its reason printed, without it.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
