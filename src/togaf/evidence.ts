import Graph from "graphology";
import type { EvidenceObservation } from "../types.js";
import { z } from "zod";
import { assertionIdentityOf, edgeKey, GRAPH_FORMAT_VERSION, upsertRelationEdge } from "../graph.js";
import { annotationFor, invalid } from "./annotations.js";

const id = z.string().min(1);
const node = z.strictObject({ id, legacy: z.boolean().optional() });
const link = node.extend({ id: id.optional(), src: id, dst: id, relation: id, _src: id.optional(), _tgt: id.optional() });
// Identity projection of the authorized raw rows. Review fields live only in the pinned file.
const inventory = z.strictObject({ nodes: z.array(node), links: z.array(link) });
export type ReviewRows = z.infer<typeof inventory>;
const citation = z.strictObject({ source_file: id, citationId: id });
const observation = z.strictObject({
  source_file: z.string().optional(), citationId: z.string().optional(), evidence_refs: z.array(z.string()).min(1).optional(),
  status: z.enum(["candidate", "validated", "reference", "rejected", "superseded"]).optional(),
  confidence: z.enum(["EXTRACTED", "INFERRED", "AMBIGUOUS"]).optional(),
  confidence_score: z.number().min(0).max(1).optional(),
});
type Observation = z.infer<typeof observation>;
const group = z.strictObject({ id, observations: z.array(observation).min(1), annotation: z.unknown().optional() });
const file = z.strictObject({
  citations: z.array(citation), evidenceIds: z.array(id), nodes: z.array(group), relations: z.array(group),
});
type Evidence = z.infer<typeof file>;

function groups(list: Evidence["nodes"]) {
  const byId = new Map(list.map(row => [row.id, row]));
  if (byId.size !== list.length) invalid();
  return byId;
}

function evidenced(o: Observation) {
  return !!(o.source_file && o.citationId && o.evidence_refs);
}

function reviewer(data: Evidence, revision: number) {
  const ids = new Set(data.evidenceIds);
  const nodes = groups(data.nodes), relations = groups(data.relations);
  const unmatched = new Set([...nodes.values(), ...relations.values()]);
  function review(type: "entity" | "relation", id: string, legacy = false) {
    const table = type === "entity" ? nodes : relations;
    const entry = table.get(id);
    if (entry) unmatched.delete(entry);
    const observations: Observation[] = entry?.observations ?? [{}];
    for (const o of observations) {
      const { source_file, citationId, evidence_refs } = o;
      if (!legacy && !evidenced(o)) invalid();
      if (!legacy && type === "relation" && (!o.status || !o.confidence)) invalid();
      if ((source_file !== undefined || citationId !== undefined) && !data.citations.some(pair =>
        (source_file === undefined || source_file === pair.source_file) &&
        (citationId === undefined || citationId === pair.citationId))) invalid();
      if (evidence_refs?.some(ref => !ids.has(ref))) invalid();
    }
    return { id, legacy, observations, ...annotationFor(type, id, revision, entry?.annotation) };
  }
  return { review, remaining: () => unmatched.size };
}
type Review = ReturnType<ReturnType<typeof reviewer>["review"]>;

function summarize(reviews: Review[]) {
  const observations = reviews.flatMap(r => r.observations);
  const proposed = observations.some(o => o.status === "candidate");
  const rejected = observations.some(o => o.status === "rejected");
  const verified = (o: Observation) => o.status === "validated" || o.status === "reference";
  const active = proposed || observations.some(verified);
  const confirmed = !rejected && observations.some(o => verified(o) && evidenced(o));
  const scores = observations.flatMap(o => o.confidence_score ?? []);
  return { reviews, active, proposed, disputed: active && rejected, confirmed,
    confidence_score: scores.length ? scores.reduce((a, b) => Math.max(a, b)) : undefined };
}

/** Shape only. Scope, authorization and subject matching are checked separately. */
export function parseReviewInputs(input: unknown, rows: unknown) {
  const parsed = file.safeParse(input), raw = inventory.safeParse(rows);
  if (!parsed.success || !raw.success) return invalid();
  return { data: parsed.data, raw: raw.data };
}

/** Check every raw review before inserting even the first observation into the multigraph. */
export function inspectEvidence(input: unknown, rows: ReviewRows, revision: number) {
  const { data, raw } = parseReviewInputs(input, rows);
  const { review, remaining } = reviewer(data, revision);
  const nodes = raw.nodes.map(n => review("entity", n.id, n.legacy));
  const subjects = new Map<string, string>();
  const assertions = raw.links.map(row => {
    const { src, tgt, relation } = assertionIdentityOf(row.src, row.dst, row);
    const key = edgeKey(src, tgt, relation), id = row.id ?? "private:" + key;
    if (subjects.has(id) && subjects.get(id) !== key) invalid();
    subjects.set(id, key);
    return { src, tgt, relation, record: review("relation", id, row.legacy) };
  });
  if (remaining()) invalid();

  const graph = new Graph({ multi: true, type: "directed" });
  const history = new Map<string, Review[]>();
  for (const { src, tgt, relation, record } of assertions) {
    graph.mergeNode(src); graph.mergeNode(tgt);
    const key = edgeKey(src, tgt, relation);
    const reviews = history.get(key) ?? [];
    reviews.push(record);
    history.set(key, reviews);
    for (const o of record.observations) {
      const { source_file, citationId, evidence_refs, confidence, confidence_score } = o;
      const citations = citationId ? [{ source_file, citationId }] : undefined;
      upsertRelationEdge(graph, src, tgt, { relation, source_file, citations, evidence_refs, confidence, confidence_score });
    }
  }
  const links = graph.mapEdges((key, attrs, source, target) => ({
    source, target, relation: attrs.relation as string, evidence_observations: attrs.evidence_observations as EvidenceObservation[],
    confidence: attrs.confidence as Observation["confidence"], ...summarize(history.get(key)!),
  }));
  return { graph_format: GRAPH_FORMAT_VERSION, nodes, links };
}

export type ReviewedLink = ReturnType<typeof inspectEvidence>["links"][number];

export function realizationCoverage(links: readonly ReviewedLink[], abbId: string, complete: boolean) {
  const incoming = links.filter(l => l.relation === "realizes" && l.target === abbId);
  if (incoming.some(l => l.confirmed)) return "partial";
  return complete && !incoming.some(l => l.active) ? "uncovered" : "unknown";
}
