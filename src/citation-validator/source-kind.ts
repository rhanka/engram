// CA1 (§A0.1–§A0.2, §A1b, §A2.1–§A2.2): the document-citation record. An optional `sourceKind` selects one closed row of
// place keys, enforced on the record alone; a record without it keeps today's rule.
// CA3 (§A3, §A4): the same rows carry the render keys — a bare digest naming the render unit, the box it governs, and an
// informative native box. A record without `sourceKind` keeps today's `bbox` arm, ordering unchecked.
import { SchemaFailure } from "../../engram-memory/dist/validation.js";
import { isRecord } from "../model-schemas.js";
import { isDigest } from "../ontology-guardian/types.js";

type R = Record<string, unknown>; type Ok = (v: unknown) => boolean;
const need = (cond: unknown, msg: string): void => { if (!cond) throw new SchemaFailure(`citation-validator: ${msg}`); };
const has = (value: unknown, key: string): boolean => isRecord(value) && Object.hasOwn(value, key);
/** §A2.1 identity-bearing place keys — the only place keys a row admits. */
const PLACE = ["slide", "shapeId", "tab", "cell", "range", "line"] as const;
/** §A3/§A4 render keys — non-identity, so a row admits them by name and no other row may carry them. */
const RENDER_KEYS = ["bbox", "renderRef", "nativeBbox"] as const;
/** Today's closed locator key set, unchanged for a record without `sourceKind`. */
const LEGACY_KEYS = "prefix suffix textSpan jsonLd page bbox section paragraphId sourceLocation";
const INT = (v: unknown): boolean => Number.isInteger(v) && (v as number) >= 1;
const SHAPE_ID = /^(?:0|[1-9][0-9]*)$/, TAB = /^(?!')(?!.*'$)[^[\]:*?/\\]{1,31}$/;
/** §A2.1/§A5.1: the cell form is fixed per kind — a pptx table cell is `R<r>C<c>`, an xlsx cell the A1 address — so the
 *  `cell` arm below admits either form only for the closed key set, and each row narrows to its own (`Row.cell`). */
const RC = /^R[1-9][0-9]*C[1-9][0-9]*$/, A1 = /^[A-Z]{1,3}[1-9][0-9]*$/;
const RANGE = /^(?:[A-Z]{1,3}[1-9][0-9]*:[A-Z]{1,3}[1-9][0-9]*|[1-9][0-9]*:[1-9][0-9]*)$/;
/** §A4: four slide EMU corners, ordered on both axes — the only shape a native box takes. */
const NATIVE: Ok = (v) => Array.isArray(v) && v.length === 4 && v.every(Number.isInteger) && v[0] <= v[2] && v[1] <= v[3];
/** §A3: a box on a named render unit never crosses an axis of it; a flat box is ordered, so it survives. */
const ordered = (box: unknown): boolean => !Array.isArray(box) || ((box[0] as number) <= (box[2] as number) && (box[1] as number) <= (box[3] as number));
const matches = (re: RegExp): Ok => (v) => typeof v === "string" && re.test(v);
/** §A2.1 arms of the new place keys, spread into the closed `locators` rule of `schemas.ts`. */
export const PLACE_ARMS: Record<string, Ok> = { slide: INT, line: INT, shapeId: (v) => typeof v === "string" && SHAPE_ID.test(v),
  tab: (v) => typeof v === "string" && TAB.test(v), cell: (v) => matches(RC)(v) || matches(A1)(v), range: (v) => typeof v === "string" && RANGE.test(v) };
/** §A3/§A4 arms of the render keys: the digest is the existing bare-hex arm, the prefixed form is not a digest. */
export const RENDER_ARMS: Record<string, Ok> = { renderRef: isDigest, nativeBbox: NATIVE };
type Row = Readonly<{ required: readonly string[]; oneOf: readonly string[]; forbidden: readonly string[]; render: readonly string[]; cell?: RegExp }>;
const TEXT: Row = { required: ["line"], oneOf: [], forbidden: ["slide", "shapeId", "tab", "cell", "range"], render: [] };
/** §A2.2, one closed row per admitted `sourceKind`. The optional place keys are those the row neither requires, shares nor forbids. */
const ROWS: Record<string, Row> = { pptx: { required: ["slide", "shapeId"], oneOf: [], forbidden: ["tab", "range", "line"], render: RENDER_KEYS, cell: RC },
  xlsx: { required: ["tab", "cell"], oneOf: ["cell", "range"], forbidden: ["slide", "shapeId", "line"], render: ["bbox", "renderRef"], cell: A1 },
  markdown: TEXT, "plain-text": TEXT, csv: TEXT };
/** §A2.2: `exact`, `normalized`, `elided` and `partial` are grounded, so the row's required place keys hold on each; only
 *  the first three carry a `textSpan`, which prefixes and suffixes hang on. */
const GROUNDED = new Set(["exact", "normalized", "elided", "partial"]), SPANNED = new Set(["exact", "normalized", "elided"]), TEXT_KEYS = ["textSpan", "prefix", "suffix"];
/** §A0.1: the closed locator key set widens only where the record names a document kind; `page` is no row's key (§A2.1). */
export const admitLocatorKeys = (citation: unknown): string => has(citation, "sourceKind") ? `${LEGACY_KEYS} ${PLACE.join(" ")} ${RENDER_KEYS.join(" ")}` : LEGACY_KEYS;
/** §A2.2 applied once `sourceKind` is present: kind, exactly-one-of, range, required keys, no-place-key, forbidden keys, text rules, §A3/A4 render rules. */
export function checkDocumentCitation(rec: R): void {
  if (!Object.hasOwn(rec, "sourceKind")) return;
  const kind = rec.sourceKind, row = typeof kind === "string" && Object.hasOwn(ROWS, kind) ? ROWS[kind] : undefined;
  need(row, `citation sourceKind ${JSON.stringify(kind)} is refused: no unit extraction is defined for it`);
  const { required, oneOf, forbidden, render, cell } = row as Row, loc = rec.locators as R, status = rec.groundingStatus;
  const grounded = typeof status === "string" && GROUNDED.has(status), spanned = typeof status === "string" && SPANNED.has(status), present: string[] = PLACE.filter((key) => has(loc, key));
  need(!has(rec.ontologyCitation, "modality"), "citation ontologyCitation carries modality beside sourceKind");
  need(oneOf.filter((key) => present.includes(key)).length <= 1, `citation locators carry more than one of ${oneOf.join(", ")}`);
  for (const key of [...forbidden, "page", ...RENDER_KEYS.filter((k) => !render.includes(k))])
    need(!has(loc, key), `citation locators carry "${key}", forbidden for sourceKind ${String(kind)}`);
  need(!has(loc, "cell") || (cell !== undefined && matches(cell)(loc.cell)), `citation locators carry a "cell" that is not the ${String(kind)} cell form`);
  need(!grounded || !present.includes("range"), 'citation locators carry the place key "range" on a grounded record');
  if (grounded) for (const key of required) need(has(loc, key), `citation locators miss the required place key "${key}" for sourceKind ${String(kind)}`);
  need(present.length > 0, "citation locators carry no place key");
  need(status !== "jsonld", "citation groundingStatus jsonld is refused for sourceKind records");
  for (const key of [...(spanned ? [] : TEXT_KEYS), ...(grounded ? [] : RENDER_KEYS)]) need(!has(loc, key), `citation locators carry ${key} on a "${String(status)}" record`);
  need(!(has(loc, "prefix") || has(loc, "suffix")) || has(loc, "textSpan"), "citation locators carry prefix or suffix without a textSpan");
  const ref = has(loc, "renderRef");
  need(!ref || has(loc, "bbox"), "citation locators carry a renderRef without a bbox to place on it");
  need(!ref || ordered(loc.bbox), "citation locators carry an unordered bbox beside a renderRef");
  need(kind !== "xlsx" || !has(loc, "bbox") || ref, "citation locators carry an xlsx bbox without a renderRef naming its grid render");
}
