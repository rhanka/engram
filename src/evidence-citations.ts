import { citationKey } from "./citations.js";
import { citationHasNumberedPages, normalizedCitationPage } from "./cited-source-refs.js";
import type { Extraction, GraphEdge, GraphNode, OntologyCitation, OntologyEvidenceRecord } from "./types.js";

export function evidenceCitations(evidence: OntologyEvidenceRecord): OntologyCitation[] {
  const {
    source_file, source_url, rawRef, docSha, sourceUrl, page, section, paragraph_id, figure_id,
    bbox, region, modality, excerpt, quoteSpan, quote, source_location,
  } = evidence;
  // An empty list records that no explicit citation survived validation.
  if (Array.isArray(evidence.citations)) {
    return evidence.citations
      .filter(citation => typeof citation?.source_file === "string" && citation.source_file.trim())
      .map(citation => typeof quote === "string" ? { quote, ...citation } : citation);
  }
  if (typeof source_file !== "string" || !source_file.trim()) return [];
  return [{
    source_file,
    ...(source_url !== undefined ? { source_url } : {}),
    ...(rawRef !== undefined ? { rawRef } : {}),
    ...(docSha !== undefined ? { docSha } : {}),
    ...(sourceUrl !== undefined ? { sourceUrl } : {}),
    ...(page !== undefined ? { page } : {}),
    ...(section !== undefined ? { section } : {}),
    ...(typeof source_location === "string" ? { source_location } : {}),
    ...(paragraph_id !== undefined ? { paragraph_id } : {}),
    ...(figure_id !== undefined ? { figure_id } : {}),
    ...(bbox !== undefined ? { bbox } : {}),
    ...(region !== undefined ? { region } : {}),
    ...(modality !== undefined ? { modality } : {}),
    ...(excerpt !== undefined ? { excerpt } : {}),
    ...(quoteSpan !== undefined ? { quoteSpan } : {}),
    ...(quote !== undefined ? { quote } : {}),
  }];
}

export function withNumericPage(citation: OntologyCitation): OntologyCitation {
  if (!citation || !citationHasNumberedPages({ ...citation })) return citation;
  const page = normalizedCitationPage({ ...citation });
  return page === undefined || page === citation.page ? citation : { ...citation, page };
}

/** Resolve each fragment's evidence IDs before combining it with other fragments. */
export function withEvidenceCitations(extraction: Extraction): Extraction {
  const byId = new Map<string, OntologyCitation[]>();
  for (const evidence of Array.isArray(extraction.evidence) ? extraction.evidence : []) {
    if (typeof evidence?.id !== "string" || !evidence.id.trim()) continue;
    const id = evidence.id.trim();
    const existing = byId.get(id) ?? [];
    existing.push(...evidenceCitations(evidence));
    byId.set(id, existing);
  }

  function attach<T extends GraphNode | GraphEdge>(entity: T): T {
    const value: unknown = entity?.evidence_refs;
    const refs = typeof value === "string" ? [value.trim()] : value;
    const cited = Array.isArray(refs)
      ? refs.flatMap(ref => typeof ref === "string" ? byId.get(ref.trim()) ?? [] : [])
      : [];
    const direct = entity?.citations;
    if (cited.length === 0) {
      if (!Array.isArray(direct)) return entity;
      const normalized = direct.map(withNumericPage);
      return normalized.some((citation, index) => citation !== direct[index])
        ? { ...entity, citations: normalized }
        : entity;
    }

    const byLocator = new Map<string, OntologyCitation>();
    for (const citation of [...cited, ...(Array.isArray(direct) ? direct : [])]) {
      if (!citation || typeof citation.source_file !== "string") continue;
      const normalized = withNumericPage(citation);
      const key = JSON.stringify([citationKey(normalized, { includeBbox: true }), normalized.figure_id, normalized.region]);
      byLocator.set(key, { ...byLocator.get(key), ...normalized });
    }
    return { ...entity, citations: [...byLocator.values()] };
  }

  return {
    ...extraction,
    nodes: Array.isArray(extraction.nodes) ? extraction.nodes.map(attach) : extraction.nodes,
    edges: Array.isArray(extraction.edges) ? extraction.edges.map(attach) : extraction.edges,
  };
}
