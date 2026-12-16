// CA1 (§A0.1–§A0.2, §A1b, §A2.1–§A2.2): the document-citation record. An optional `sourceKind` selects one closed row of
// place keys, enforced on the record alone; a record without it keeps today's rule. Render keys (§A3/A4) and the
// `partial` status (§A5) arrive in later lots, so no row admits a render key yet: see `RENDER`.
import { SchemaFailure } from "../../engram-memory/dist/validation.js";
import { isRecord } from "../model-schemas.js";

type R = Record<string, unknown>; type Ok = (v: unknown) => boolean;
const need = (cond: unknown, msg: string): void => { if (!cond) throw new SchemaFailure(`citation-validator: ${msg}`); };
const has = (value: unknown, key: string): boolean => isRecord(value) && Object.hasOwn(value, key);
/** §A2.1 identity-bearing place keys — the only place keys a row admits. */
const PLACE = ["slide", "shapeId", "tab", "cell", "range", "line"] as const;
/** §A2.2/§A3: CA1 admits no render key on a `sourceKind` record. `renderRef` does not exist yet, so a `bbox` here would
 *  name a render unit the record cannot identify — and an `xlsx` `bbox` needs a `renderRef` even once it does. CA3
 *  re-admits `bbox` together with `renderRef`; the `xlsx` row then requires the `renderRef` of every `bbox` it carries. */
const RENDER = ["bbox"] as const;
/** Today's closed locator key set, unchanged for a record without `sourceKind`. */
const LEGACY_KEYS = "prefix suffix textSpan jsonLd page bbox section paragraphId sourceLocation";
const INT = (v: unknown): boolean => Number.isInteger(v) && (v as number) >= 1;
const SHAPE_ID = /^(?:0|[1-9][0-9]*)$/, TAB = /^(?!')(?!.*'$)[^[\]:*?/\\]{1,31}$/;
/** §A2.1/§A5.1: the cell form is fixed per kind — a pptx table cell is `R<r>C<c>`, an xlsx cell the A1 address — so the
 *  `cell` arm below admits either form only for the closed key set, and each row narrows to its own (`Row.cell`). */
const RC = /^R[1-9][0-9]*C[1-9][0-9]*$/, A1 = /^[A-Z]{1,3}[1-9][0-9]*$/;
const RANGE = /^(?:[A-Z]{1,3}[1-9][0-9]*:[A-Z]{1,3}[1-9][0-9]*|[1-9][0-9]*:[1-9][0-9]*)$/;
const matches = (re: RegExp): Ok => (v) => typeof v === "string" && re.test(v);
/** §A2.1 arms of the new place keys, spread into the closed `locators` rule of `schemas.ts`. */
export const PLACE_ARMS: Record<string, Ok> = { slide: INT, line: INT, shapeId: (v) => typeof v === "string" && SHAPE_ID.test(v),
  tab: (v) => typeof v === "string" && TAB.test(v), cell: (v) => matches(RC)(v) || matches(A1)(v), range: (v) => typeof v === "string" && RANGE.test(v) };
type Row = Readonly<{ required: readonly string[]; oneOf: readonly string[]; forbidden: readonly string[]; cell?: RegExp }>;
const TEXT: Row = { required: ["line"], oneOf: [], forbidden: ["slide", "shapeId", "tab", "cell", "range"] };
/** §A2.2, one closed row per admitted `sourceKind`. The optional place keys are those the row neither requires, shares nor forbids. */
const ROWS: Record<string, Row> = { pptx: { required: ["slide", "shapeId"], oneOf: [], forbidden: ["tab", "range", "line"], cell: RC },
  xlsx: { required: ["tab", "cell"], oneOf: ["cell", "range"], forbidden: ["slide", "shapeId", "line"], cell: A1 },
  markdown: TEXT, "plain-text": TEXT, csv: TEXT };
const GROUNDED = new Set(["exact", "normalized", "elided"]), NOT_GROUNDED_TEXT = ["textSpan", "prefix", "suffix", "bbox"];
/** §A0.1: the closed locator key set widens only where the record names a document kind; `page` is no row's key (§A2.1). */
export const admitLocatorKeys = (citation: unknown): string => has(citation, "sourceKind") ? `${LEGACY_KEYS} ${PLACE.join(" ")}` : LEGACY_KEYS;
/** §A2.2 applied once `sourceKind` is present: kind, exactly-one-of, range, required keys, no-place-key, forbidden keys, text rules. */
export function checkDocumentCitation(rec: R): void {
  if (!Object.hasOwn(rec, "sourceKind")) return;
  const kind = rec.sourceKind, row = typeof kind === "string" && Object.hasOwn(ROWS, kind) ? ROWS[kind] : undefined;
  need(row, `citation sourceKind ${JSON.stringify(kind)} is refused: no unit extraction is defined for it`);
  const { required, oneOf, forbidden, cell } = row as Row, loc = rec.locators as R, status = rec.groundingStatus;
  const grounded = typeof status === "string" && GROUNDED.has(status), present: string[] = PLACE.filter((key) => has(loc, key));
  need(!has(rec.ontologyCitation, "modality"), "citation ontologyCitation carries modality beside sourceKind");
  need(oneOf.filter((key) => present.includes(key)).length <= 1, `citation locators carry more than one of ${oneOf.join(", ")}`);
  for (const key of [...forbidden, "page", ...RENDER]) need(!has(loc, key), `citation locators carry "${key}", forbidden for sourceKind ${String(kind)}`);
  need(!has(loc, "cell") || (cell !== undefined && matches(cell)(loc.cell)), `citation locators carry a "cell" that is not the ${String(kind)} cell form`);
  need(!grounded || !present.includes("range"), 'citation locators carry the place key "range" on a grounded record');
  if (grounded) for (const key of required) need(has(loc, key), `citation locators miss the required place key "${key}" for sourceKind ${String(kind)}`);
  need(present.length > 0, "citation locators carry no place key");
  need(status !== "jsonld", "citation groundingStatus jsonld is refused for sourceKind records");
  if (!grounded) for (const key of NOT_GROUNDED_TEXT) need(!has(loc, key), `citation locators carry ${key} on a "${String(status)}" record`);
  need(!(has(loc, "prefix") || has(loc, "suffix")) || has(loc, "textSpan"), "citation locators carry prefix or suffix without a textSpan");
}
