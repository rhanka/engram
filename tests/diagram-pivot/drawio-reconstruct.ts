// The picture-side return path of the drawio codec: the read `importDrawioFile`
// performs is turned back into the semantic subgraph and the view it draws, each
// occurrence key recomputed from its record ref as the contract does (r5 §2.2).
// Nothing here reads the carrier payload, so a codec that echoed its carrier
// instead of its cells cannot survive the reconstruction the round trip asserts.
import type { CarrierSemanticSubgraph, CarrierViewDocument } from "../../src/diagram-pivot/carrier-projection.js";
import { extractDrawio } from "../../src/diagram-pivot/drawio/decode.js";
import type { KeyedTuple } from "../../src/diagram-pivot/keys.js";
import { occurrenceKey } from "../../src/diagram-pivot/keys.js";
import type { LedgerEntry } from "../../src/diagram-pivot/ledger.js";
import type { ObservedObject } from "../../src/diagram-pivot/observation.js";
import { compareCodePoints } from "../../src/diagram-pivot/order.js";
import type { Placement } from "../../src/diagram-pivot/port-change.js";

type GluedEnd = { readonly role: string; readonly foreignId: string | null };

export interface CellDocument {
  readonly sectionId: string;
  readonly viewId: string;
  readonly semanticSubgraph: CarrierSemanticSubgraph;
  readonly viewDocument: CarrierViewDocument;
  readonly objects: readonly ObservedObject[];
}

export interface CellBindings {
  readonly tuples: readonly KeyedTuple[];
  readonly ledger: readonly LedgerEntry[];
  readonly placements: Readonly<Record<string, Placement>>;
}

const fail = (message: string): Error => new Error(`cells: ${message}`);

function bindingOf(viewId: string, object: ObservedObject): { readonly key: string; readonly recordRef: string } {
  const recordRef = object.ref;
  if (recordRef === undefined) throw fail(`${object.foreignId} draws no record`);
  const derived = occurrenceKey({ viewId, recordRef });
  if (derived.status !== "ok") throw fail(`${object.foreignId} derives no occurrence key`);
  return { key: derived.key, recordRef };
}

function gluedPair(object: ObservedObject): readonly [GluedEnd, GluedEnd] {
  const ends = object.ends ?? [];
  const first = ends[0];
  const second = ends[1];
  if (ends.length !== 2 || first === undefined || second === undefined) {
    throw fail(`${object.foreignId} glues ${ends.length} ends, not two`);
  }
  return [first, second];
}

function drawnKind(object: ObservedObject, kind: "entity" | "relation"): boolean {
  return object.ref?.startsWith(`${kind}:`) === true;
}

/** Rebuilds, from the cells alone, the document a file draws: refs, labels,
 * glued ends and the occurrence address each record is drawn at. */
export function reconstruct(bytes: Uint8Array, viewId: string): CellDocument {
  const read = extractDrawio(bytes);
  if (read.status !== "ok") throw fail(`the read is ${read.status}`);
  const objects = read.observation.objects;
  const byForeign = new Map(objects.map((object) => [object.foreignId, object]));
  const cellAt = (foreignId: string | null): ObservedObject => {
    const cell = foreignId === null ? undefined : byForeign.get(foreignId);
    if (cell === undefined) throw fail(`a glued end names no drawn cell: ${String(foreignId)}`);
    return cell;
  };
  const recordAt = (foreignId: string | null): string => bindingOf(viewId, cellAt(foreignId)).recordRef;
  const occurrenceOf = (object: ObservedObject): string => `occurrence:${bindingOf(viewId, object).key}`;
  const entities = objects.filter((object) => drawnKind(object, "entity"));
  const relations = objects.filter((object) => drawnKind(object, "relation"));
  return {
    sectionId: read.sectionId,
    viewId,
    objects,
    semanticSubgraph: {
      entities: entities.map((object) => ({ id: bindingOf(viewId, object).recordRef, name: object.text ?? "" })),
      relations: relations.map((object) => {
        const [source, target] = gluedPair(object);
        return {
          id: bindingOf(viewId, object).recordRef,
          ...(object.text === undefined ? {} : { name: object.text }),
          ends: [
            { role: source.role, entity: recordAt(source.foreignId) },
            { role: target.role, entity: recordAt(target.foreignId) },
          ] as const,
        };
      }),
    },
    viewDocument: {
      viewId,
      nodes: entities.map(occurrenceOf),
      edges: relations.map((object) => {
        const [source, target] = gluedPair(object);
        return {
          occurrence: occurrenceOf(object),
          relation: bindingOf(viewId, object).recordRef,
          ends: [
            { role: source.role, occurrence: occurrenceOf(cellAt(source.foreignId)) },
            { role: target.role, occurrence: occurrenceOf(cellAt(target.foreignId)) },
          ] as const,
        };
      }),
    },
  };
}

/** The binding a file carries in its own cells: ids, refs, keys and geometry. */
export function bindingsOf(document: CellDocument): CellBindings {
  const tuples: KeyedTuple[] = [];
  const ledger: LedgerEntry[] = [];
  const placements: Record<string, Placement> = {};
  for (const object of document.objects) {
    const { key, recordRef } = bindingOf(document.viewId, object);
    tuples.push({ key, viewId: document.viewId, recordRef, n: 0 });
    ledger.push({ foreignId: object.foreignId, key, viewId: document.viewId, recordRef, n: 0, retired: false });
    if (object.placement !== undefined) placements[key] = object.placement;
  }
  ledger.sort((left, right) => compareCodePoints(left.foreignId, right.foreignId));
  return { tuples, ledger, placements };
}
