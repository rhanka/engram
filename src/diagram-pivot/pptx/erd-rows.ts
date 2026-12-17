import type { PivotElement, PivotRelation } from "../contract-fields.js";
import type { Refused } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import type { ErdEnd, ErdRow, Side } from "./contracts.js";
import { boxEMU, shape, type DrawingContext } from "./labels.js";
import { own } from "./own.js";
import { outOfScope } from "./presets.js";
import { connectionSite } from "./sites.js";

type RowSite = Pick<ErdRow, "sites"> & { readonly id: number };
export type RowSites = ReadonlyMap<string, RowSite>;
type Rows = { readonly sites: RowSites; readonly objects: readonly XmlElement[] };

export function erdRows(ctx: DrawingContext, occurrence: string, key: string, element: PivotElement): Rows | Refused {
  const rows = own(ctx.page.erd?.rows, occurrence);
  const parts = new Map(element.parts.map(part => [part.id, part.name]));
  if (!Array.isArray(rows) || parts.size !== element.parts.length || rows.length !== parts.size) {
    return outOfScope(occurrence, "expected one row per declared column");
  }
  const sites = new Map<string, RowSite>();
  const objects: XmlElement[] = [];
  const rowIds = own(ctx.ids.erdRows, key);
  for (const row of rows) {
    const id = own(rowIds, row?.partId);
    if (!row?.box || !row.sites || !parts.has(row.partId) || sites.has(row.partId) || !ctx.reserve(id)) {
      return outOfScope(occurrence, "missing or ambiguous ERD row");
    }
    for (const [side, index] of Object.entries(row.sites)) {
      if (!Number.isInteger(index) || connectionSite("rect", side as Side) !== index) {
        return outOfScope(occurrence, "row site does not match its rectangle side");
      }
    }
    const box = boxEMU(ctx.forward, row.box);
    if ("status" in box) return box;
    sites.set(row.partId, { id, sites: row.sites });
    objects.push(shape(id, key, box, parts.get(row.partId)!, ctx.style, { role: "erd-row" }));
  }
  return { sites, objects };
}

type End = { readonly rows?: RowSites; readonly side: Side };
type Glue = { id: number; idx: number };
type Anchors = { source: Glue; target: Glue; markers: XmlElement[] };

export function erdAnchors(
  ctx: DrawingContext, occurrence: string, key: string, relation: PivotRelation, source: End, target: End,
): Anchors | Refused {
  const ends = own(ctx.page.erd?.ends, occurrence);
  const from = own(ends, "source"), to = own(ends, "target");
  const pairs = relation.attributes.pairs;
  if (!from || !to || !source.rows || !target.rows || !Array.isArray(pairs)) {
    return outOfScope(occurrence, "foreign key needs explicit column anchors and pairs");
  }
  // A composite key may have many pairs. Never choose an anchor from pair order or row proximity.
  let matches = 0;
  for (const pair of pairs) {
    if (!Array.isArray(pair) || pair.length !== 2 || !source.rows.has(pair[0]) || !target.rows.has(pair[1])) {
      return outOfScope(occurrence, "foreign key pair must reference declared columns");
    }
    if (pair[0] === from.partId && pair[1] === to.partId) matches++;
  }
  if (matches !== 1) return outOfScope(occurrence, "anchors must select exactly one declared column pair");

  const markers: XmlElement[] = [];
  const markerIds = own(ctx.ids.erdMarkers, key);
  const glue = (role: "source" | "target", end: End, anchor: ErdEnd): Glue | Refused => {
    const { partId, cardinality, markerBox } = anchor;
    const model = relation.ends.find(e => e.role === role)!;
    const row = end.rows!.get(partId)!;
    const idx = own(row.sites, end.side);
    const id = own(markerIds, role);
    if (idx === undefined || !markerBox || !["1", "0..1", "1..n", "0..n"].includes(cardinality) ||
        (model.part !== undefined && model.part !== partId) ||
        (model.multiplicity !== undefined && model.multiplicity !== cardinality) || !ctx.reserve(id)) {
      return outOfScope(occurrence, `invalid ERD ${role} site or marker`);
    }
    const box = boxEMU(ctx.forward, markerBox);
    if ("status" in box) return box;
    markers.push(shape(id, key, box, cardinality, ctx.style, { role: "erd-marker" }));
    return { id: row.id, idx };
  };
  const start = glue("source", source, from);
  if ("status" in start) return start;
  const finish = glue("target", target, to);
  if ("status" in finish) return finish;
  return { source: start, target: finish, markers };
}
