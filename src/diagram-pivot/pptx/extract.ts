import { invalid, refuse } from "../check-internal.js";
import { OBSERVATION_FORMAT, readObservation, type ObservedObject } from "../observation.js";
import type { CodecPort } from "../port-surface.js";
import type { FoundKey } from "../report-keys.js";
import type { InflateRaw } from "../zip-read.js";
import type { Pptx, SectionRead, SectionRecord } from "./contracts.js";
import { excludeQuarantine, identityCheck } from "./quarantine.js";
import { readArchive } from "./read-archive.js";
import { endsOf, placement, styleOf } from "./read-connectors.js";
import { readCustom, uncertain, type Project } from "./read-custom.js";
import { nameOf, readShapes, type Shape } from "./read-shapes.js";
import { child } from "./read-tags.js";
import { P } from "./xml.js";

function helpers(shapes: readonly Shape[]) {
  const rows = new Map<string, string>();
  const labels = new Map<string, string | undefined>();
  for (const shape of shapes) {
    const { key, role, record, foreignId } = shape;
    if (role !== "erd-row" && role !== "edge-label") continue;
    const primary = key && record.ids.primary[key];
    if (!primary) return uncertain(foreignId, "unknown helper owner");
    const owner = record.slideId + ":" + primary;
    if (role === "erd-row") rows.set(foreignId, owner);
    else {
      if (labels.has(owner)) return uncertain(foreignId, "multiple labels for one connector");
      labels.set(owner, nameOf(shape));
    }
  }
  return { status: "ok" as const, rows, labels };
}

function sectionRead(record: SectionRecord, shapes: readonly Shape[], rows: ReadonlyMap<string, string>,
  labels: ReadonlyMap<string, string | undefined>) {
  const { original, sectionId, carrier, styles, parents, approximations, inverse } = record;
  const identity = identityCheck(record, shapes);
  if (identity.status !== "ok") return identity;
  const objects: ObservedObject[] = [], found: FoundKey[] = [];
  const refs = new Map(carrier.ledger.map(row => [row.key, row.recordRef]));
  for (const shape of shapes) {
    const { key, foreignId, tags, binding, element, connector, nv, slideId } = shape;
    const props = child(element, P, "spPr");
    const position = props && placement(props, inverse, connector);
    if (!props || !position) return uncertain(foreignId, "missing or unsupported shape transform");
    const ends = connector ? endsOf(nv, slideId, rows) : undefined;
    if (connector && !ends) return uncertain(foreignId, "invalid connector ends");
    const ref = tags?.ENTITY ?? tags?.RELATION ?? (binding && refs.get(binding.key));
    const tag = tags?.FOREIGN_ID ?? (binding && foreignId);
    const text = connector ? labels.get(tag ?? foreignId) : nameOf(shape);
    const style = styleOf(props, connector);
    objects.push({ foreignId, tag, ref, text, placement: position, style, ends });
    if (key) found.push({ sectionId, key, approximations: approximations[key] ?? [] });
  }
  const section = { sectionId, carrier, styles, parents };
  const observation = {
    format: OBSERVATION_FORMAT, codec: "pptx", sectionId, frame: carrier.frame, viewId: carrier.viewId, objects,
  } as const;
  const { diagnostics, quarantined } = identity;
  return { status: "ok" as const, result: { section, original, observation, found, diagnostics, quarantined } };
}

export const makeExtract = (toPivot: Project): Pptx["extract"] => graph => {
  const deck = readCustom(graph, toPivot);
  if (deck.status !== "ok") return deck;
  const read = readShapes(graph, deck.records);
  if (read.status !== "ok") return read;
  const indexed = helpers(read.shapes);
  if (indexed.status !== "ok") return indexed;
  const primaries = new Map<SectionRecord, Shape[]>(deck.records.map(record => [record, []]));
  for (const shape of read.shapes) {
    if (shape.role === "primary") primaries.get(shape.record)!.push(shape);
  }
  const pending: SectionRead[] = [];
  for (const [record, shapes] of primaries) {
    const result = sectionRead(record, shapes, indexed.rows, indexed.labels);
    if (result.status !== "ok") return result;
    pending.push(result.result);
  }
  const sections: SectionRead[] = [];
  for (const item of excludeQuarantine(pending, read.shapes)) {
    const verified = readObservation(item.observation);
    if (verified.status !== "ok") return verified;
    sections.push({ ...item, observation: verified.observation });
  }
  return { status: "ok", sections, retired: deck.retired };
};

export function makeImportFile(
  extract: Pptx["extract"], changes: Pptx["changes"], inflateRaw?: InflateRaw,
): CodecPort["importFile"] {
  return ({ codec, bytes, state }) => {
    if (codec !== "pptx") return { ...refuse([invalid("codec", "expected pptx")]), changeList: null };
    const graph = readArchive(bytes, inflateRaw);
    if (graph.status !== "ok") return { ...graph, changeList: null };
    return changes(extract(graph), state);
  };
}
