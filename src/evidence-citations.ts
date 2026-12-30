import { citationKey } from "./citations.js";
import { citationHasNumberedPages, normalizedCitationPage } from "./cited-source-refs.js";
import type { Extraction, GraphEdge, GraphNode, OntologyCitation, OntologyEvidenceRecord } from "./types.js";

function evidenceCitations(evidence: OntologyEvidenceRecord): OntologyCitation[] {
  const { source_file, source_url, page, section, paragraph_id, figure_id, bbox, quote, source_location } = evidence;
  if (Array.isArray(evidence.citations) && evidence.citations.length > 0) {
    return evidence.citations
      .filter(citation => typeof citation?.source_file === "string" && citation.source_file.trim())
      .map(citation => typeof quote === "string" ? { quote, ...citation } : citation);
  }
  if (typeof source_file !== "string" || !source_file.trim()) return [];
  return [{
    source_file,
    ...(source_url !== undefined ? { source_url } : {}),
    ...(page !== undefined ? { page } : {}),
    ...(section !== undefined ? { section } : {}),
    ...(typeof source_location === "string" ? { source_location } : {}),
    ...(paragraph_id !== undefined ? { paragraph_id } : {}),
    ...(figure_id !== undefined ? { figure_id } : {}),
    ...(bbox !== undefined ? { bbox } : {}),
    ...(quote !== undefined ? { quote } : {}),
  }];
}

function withNumericPage(citation: OntologyCitation): OntologyCitation {
  if (!citationHasNumberedPages({ ...citation })) return citation;
  const page = normalizedCitationPage({ ...citation });
  return page === undefined || page === citation.page ? citation : { ...citation, page };
}

/** Resolve each fragment's evidence IDs before combining it with other fragments. */
export function withEvidenceCitations(extraction: Extraction): Extraction {
  if (!Array.isArray(extraction.evidence) || extraction.evidence.length === 0) return extraction;
  const byId = new Map<string, OntologyCitation[]>();
  for (const evidence of extraction.evidence) {
    if (typeof evidence?.id !== "string" || !evidence.id.trim()) continue;
    const id = evidence.id.trim();
    const existing = byId.get(id) ?? [];
    existing.push(...evidenceCitations(evidence));
    byId.set(id, existing);
  }

  function attach<T extends GraphNode | GraphEdge>(entity: T): T {
    const value: unknown = entity?.evidence_refs;
    const refs = typeof value === "string" ? [value.trim()] : value;
    if (!Array.isArray(refs)) return entity;
    const cited = refs.flatMap(ref => typeof ref === "string" ? byId.get(ref.trim()) ?? [] : []);
    if (cited.length === 0) return entity;

    const byLocator = new Map<string, OntologyCitation>();
    for (const citation of [...cited, ...(Array.isArray(entity.citations) ? entity.citations : [])]) {
      if (!citation || typeof citation.source_file !== "string") continue;
      const normalized = withNumericPage(citation);
      const key = JSON.stringify([citationKey(normalized, { includeBbox: true }), normalized.figure_id, normalized.region]);
      byLocator.set(key, { ...byLocator.get(key), ...normalized });
    }
    return { ...entity, citations: [...byLocator.values()] };
  }

  return {
    ...extraction,
    nodes: (extraction.nodes ?? []).map(attach),
    edges: (extraction.edges ?? []).map(attach),
  };
}
