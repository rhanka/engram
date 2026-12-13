// The carrier payload contains record and occurrence structure. Layout is in placements.
import { isRecord } from "./check-internal.js";
import type { PivotRelationEnd, PivotViewEdge } from "./contract-fields.js";

type SemanticEnd = Pick<PivotRelationEnd, "role" | "entity">;

export interface CarrierSemanticSubgraph {
  readonly entities: readonly { readonly id: string; readonly name: string }[];
  readonly relations: readonly {
    readonly id: string;
    readonly name?: string;
    readonly ends: readonly [SemanticEnd, SemanticEnd];
  }[];
}

export interface CarrierViewDocument {
  readonly viewId: string;
  readonly nodes: readonly string[];
  readonly edges?: readonly PivotViewEdge[];
}

function hasFields(value: unknown, fields: readonly string[]): value is Record<string, unknown> {
  return isRecord(value) && Object.keys(value).every((key) => fields.includes(key));
}

function identifier(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function validEnds(value: unknown, target: "entity" | "occurrence"): boolean {
  return Array.isArray(value) && value.length === 2 && value.every(
    (end) => hasFields(end, ["role", target]) && identifier(end.role) && identifier(end[target]),
  );
}

export function validSemanticSubgraph(value: unknown): value is CarrierSemanticSubgraph {
  return hasFields(value, ["entities", "relations"])
    && Array.isArray(value.entities)
    && value.entities.every((entity) => hasFields(entity, ["id", "name"])
      && identifier(entity.id) && typeof entity.name === "string")
    && Array.isArray(value.relations)
    && value.relations.every((relation) => hasFields(relation, ["id", "name", "ends"])
      && identifier(relation.id) && (relation.name === undefined || typeof relation.name === "string")
      && validEnds(relation.ends, "entity"));
}

export function validViewDocument(value: unknown): value is CarrierViewDocument {
  return hasFields(value, ["viewId", "nodes", "edges"])
    && identifier(value.viewId)
    && Array.isArray(value.nodes) && value.nodes.every(identifier)
    && (value.edges === undefined || (Array.isArray(value.edges)
      && value.edges.every((edge) => hasFields(edge, ["occurrence", "relation", "ends"])
        && identifier(edge.occurrence) && identifier(edge.relation) && validEnds(edge.ends, "occurrence"))));
}
