# Sheet diagram format

A diagram tab is a table whose header row names at least `type`, `key` and
`value`, plus an optional `part` column and the derived columns its marker
declares. Row 2 is the marker: `type = meta`, `key = engram.diagram`, and a YAML
`value` that starts with `format: <spelling>`.

| Spelling | Status | Readers and writers |
| --- | --- | --- |
| `engram.sheet-diagram/1` | baseline 0.1.0, deprecated | `importSheetRowsToDiagram`, `validateWorkbookTabs`, `exportDiagramToSheetRows` |
| `engram.sheet-diagram/0.2.0` | public 0.2.0 | `importSheetTabsV2`, `validateSheetTabsV2`, `exportSheetTabsV2` |
| `engram.sheet-diagram/2` | closed | refused with `sheet-format-unsupported` |

All of them are exported by `@sentropic/engram/sheet-ontology` (Node) and by
`@sentropic/engram/sheet-ontology/browser`, where `createSheetOntologyBrowser({ sha256Hex })`
binds every hashing operation to the host's synchronous SHA-256 port.

## BPMN semantic tabs in the browser

The browser factory also returns `importSemanticSheet(bytes, options?)` and
`exportSemanticSheet(document, options?)`. `bytes` is a `Uint8Array` of BPMN 2.0
semantic XML built in the page's own realm (`new TextEncoder().encode(text)`);
the result is `{ ok: true, bundle, rows }`, where `rows` is a complete 0.2.0 tab,
or a `SemanticSheetRefusal` (a `LinkedRefusal`, `code: "invalid_input"`) whose
`reason` names the failure. A `null`, a string, a plain array or malformed XML is
refused as `malformed-xml`; a cell over the limit or a tab over `maxRows` as
`sheet-cell-limit-exceeded`. `exportSemanticSheet` writes the canonical XML text,
which reads back to the same document. The bundle needs `TextEncoder` and
`TextDecoder` from the page; it reads no Node built-in, file or network.

A refusal also says where and why, when the reader or the sheet codec knows it:
`path` locates the element or slot (`$` is the `definitions` element, for example
`$.rootElements[0].flowElements[0].isForCompensation`), `message` is the finding
text, and `rule` is the tree rule of an `invalid-tree` refusal (for example `N-1`,
an omitted default). `reason` stays the closed code. Without a finding, `path` and
`rule` are absent and `message` is the code; the options guard of the browser
factory answers `internal-error` with a fixed `message` and never forwards the
thrown value or its stack.

By default every attribute that the pinned `bpmn@2` descriptor declares with a
default must be written out, as in 0.33.0. The opt-in option
`completeDefaults: true` fills each omitted one (for example `isInterrupting`,
`startQuantity` or `expressionLanguage`) from the descriptor before validation;
a present value is kept and an unknown attribute is still refused. The resulting
rows are those of the explicit document, and `exportSemanticSheet` writes the
explicit canonical form. With diagram interchange (`bpmndi`) planes, the option
completes the semantic part the same way and the view rows are unchanged. A `bpmn:documentation` directly under
`bpmn:definitions` is not conforming BPMN 2.0 (`tDefinitions` has no
documentation slot) and is refused as `unsupported-element` at `$.documentation`.

## Migrating a 0.1.0 tab to 0.2.0

Changing the marker to `format: engram.sheet-diagram/0.2.0` is not enough. A
0.1.0 tab whose marker alone is edited is refused, because 0.2.0 also changes the
marker and the view rows. The cell limits and the attribute codec are unchanged
from 0.1.0; points 3 and 4 restate them because a migrated tab is checked against
them again. In the marker, drop `viewSchemaVersion`: a 0.2.0 marker row that
still carries it is refused with `sheet-meta-field-invalid`. Then:

1. **View child keys.** A 0.1.0 view child key in any view bucket (`group:<id>`,
   `occ:<id>`, `pocc:<id>`, `rocc:<id>` or `summary:<id>`) becomes `<bucket>:<N>:<viewId>:<id>` in 0.2.0, where `N` is the
   UTF-16 length of `viewId` (for example `occ:1:D:o` under `view:D`). A key in the
   old form is refused with `invalid-view-key`.
2. **Geometry.** Per-element geometry goes into the `view` rows of the occurrence
   buckets: an `occ:*` row carries `geometry: {x: 0, y: 0, width: 10, height: 6}`
   in its `value`, an `rocc:*` relation row its `waypoints`. The
   `view.x`, `view.y`, `view.w` and `view.h` columns are view-level only: they
   render the camera and canvas of the `view:<viewId>` header row and never place
   an element.
3. **Long cells.** A value longer than one cell is split on line boundaries into
   several rows with the same `type` and `key`, numbered `1`, `2`, … in the
   `part` column. Export writes at most 30 000 characters and 240 line feeds per
   part; import admits a cell up to 32 767 UTF-16 units and 253 line feeds and
   refuses a longer one with `sheet-cell-limit-exceeded`.
4. **Attributes without a profile schema.** An attribute that the profile does
   not declare needs an explicit `$kind`, for example
   `name: { $kind: text, value: Legend }`; a bare value is refused.
5. **BPMN tabs.** A BPMN tab is produced by `importSemanticSheet` from the BPMN
   XML: do not paste XML inside a `view` value. Its marker omits `viewKind` and
   carries the native pin `metamodel: bpmn`, `ref: 2.0.0`, `profileRefs: [bpmn@2]`.
6. **Read the details.** Do not stop at the refusal `reason`. A result that
   carries `diagnostics` lists `diagnostics[].message` and `diagnostics[].path`
   (and the row) for each finding; a 0.2.0 refusal also carries `tab`,
   `subjectRef` and `row`.
