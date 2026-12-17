import { withCarrierNesting, type CarrierSemanticSubgraph, type CarrierViewDocument } from "../carrier-projection.js";
import { invalid, refuse } from "../check-internal.js";
import type { PivotDocument, PivotRelationEnd, PivotViewEdgeEnd } from "../contract-fields.js";
import type { KeyedTuple } from "../keys.js";
import type { Rank, Refused } from "../port.js";
import { rankedOccurrence, rankTable } from "../ranks.js";
import type { By } from "./contracts.js";

const semanticEnd = ({ role, entity }: PivotRelationEnd) => ({ role, entity });

/** P5 needs every record, even when it has no occurrence in this view. */
export function compactSemantic(pivot: PivotDocument): CarrierSemanticSubgraph {
  return {
    entities: pivot.elements.map(({ entity, name }) => ({ id: entity, name })),
    relations: pivot.relations.map(({ relation, name, profile, type, ends }) => ({
      id: relation, ...(name === undefined ? {} : { name }), profile, type,
      ends: [semanticEnd(ends[0]), semanticEnd(ends[1])],
    })),
  };
}

type Compact = Readonly<{
  status: "ok"; semanticSubgraph: CarrierSemanticSubgraph; viewDocument: CarrierViewDocument;
  tuples: readonly KeyedTuple[]; parents: By<string>;
}>;

/** Use the same projection for the prepared diagram and a recovered original. */
export function compact(
  pivot: PivotDocument, viewId: string, ranks: readonly Rank[], keyOf: By<string>,
): Compact | Refused {
  const views = pivot.views.filter(v => v.view === viewId);
  if (views.length !== 1) return refuse([invalid("viewId", "expected one matching view")]);
  const view = views[0]!;
  const table = rankTable(ranks);
  if (table.status !== "ok") return table;
  const tuples: KeyedTuple[] = [];
  const seen = new Set<string>();
  for (const item of [...view.nodes, ...view.edges]) {
    const recordRef = "entity" in item ? item.entity : item.relation;
    const tuple = { recordRef, viewId, n: 0 };
    const result = rankedOccurrence(table.table, tuple);
    if (result.status !== "ok") return result;
    const { key } = result;
    if (seen.has(key) || keyOf[item.occurrence] !== key) {
      return refuse([invalid("ids.keyOf", "occurrence does not match its unique ranked tuple")]);
    }
    seen.add(key);
    tuples.push({ key, ...tuple });
  }
  if (Object.keys(keyOf).length !== tuples.length) return refuse([invalid("ids.keyOf", "unexpected occurrence")]);

  const nodes = new Set(view.nodes.map(n => n.occurrence));
  const references = [
    ...view.nodes.flatMap(n => n.parent === undefined ? [] : [n.parent]),
    ...view.edges.flatMap(e => e.ends.map(end => end.occurrence)),
    ...(view.zones ?? []).flatMap(zone => zone.members),
  ];
  if (references.some(id => !nodes.has(id))) return refuse([invalid("view", "expected a drawn node occurrence")]);

  const address = (id: string) => "occurrence:" + keyOf[id];
  const end = ({ role, occurrence }: PivotViewEdgeEnd) => ({ role, occurrence: address(occurrence) });
  const parents: Record<string, string> = Object.create(null);
  const rewritten = view.nodes.map(({ occurrence, parent, ...rest }) => {
    if (parent !== undefined) parents[keyOf[occurrence]!] = keyOf[parent]!;
    return { ...rest, occurrence: address(occurrence), ...(parent === undefined ? {} : { parent: address(parent) }) };
  });
  const zones = view.zones?.map(zone => ({ ...zone, members: zone.members.map(address) }));
  const viewDocument = withCarrierNesting({
    viewId, nodes: rewritten.map(n => n.occurrence),
    edges: view.edges.map(({ occurrence, relation, ends }) => ({
      occurrence: address(occurrence), relation, ends: [end(ends[0]), end(ends[1])],
    })),
  }, { ...view, nodes: rewritten, zones });
  return { status: "ok", semanticSubgraph: compactSemantic(pivot), viewDocument, tuples, parents };
}
