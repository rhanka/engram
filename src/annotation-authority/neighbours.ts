import { readFileSync } from "node:fs";
import { join } from "node:path";
import { registrySeedNodeId } from "../registry-node-id.js";
import type { TypedEntityOccurrenceV1 } from "../types.js";

/** Use verified links from an earlier pass as contextual evidence for a new mention. */
export function knownMentionNeighbours(stateDir: string, registryByType: Readonly<Record<string, string>>) {
  let occurrences: TypedEntityOccurrenceV1[];
  let links: Array<{ source: string; target: string; relation?: string }>;
  try {
    occurrences = JSON.parse(readFileSync(join(stateDir, "ontology", "occurrences.json"), "utf8"));
    links = JSON.parse(readFileSync(join(stateDir, "graph.json"), "utf8")).links;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  if (!Array.isArray(occurrences) || !Array.isArray(links)) return undefined;
  const byFile = new Map<string, TypedEntityOccurrenceV1[]>();
  for (const occurrence of occurrences) {
    if (occurrence.resolution !== "linked" || !occurrence.registry_record_id
      || !registryByType[occurrence.node_type]) continue;
    const file = byFile.get(occurrence.source_file) ?? [];
    file.push(occurrence);
    byFile.set(occurrence.source_file, file);
  }
  const byNode = new Map<string, typeof links>();
  for (const link of links) {
    if (typeof link.source !== "string" || typeof link.target !== "string") continue;
    for (const endpoint of [link.source, link.target]) {
      const index = byNode.get(endpoint) ?? [];
      index.push(link);
      byNode.set(endpoint, index);
    }
  }
  return (file: string, paragraph: string, start: number, registry: string, candidates: readonly string[]) => {
    const nodes = new Map(candidates.map(id => [registrySeedNodeId(registry, id), id]));
    const reasons = new Map<string, string>();
    for (const occurrence of byFile.get(file) ?? []) {
      const from = occurrence.offsets.start - start;
      const to = occurrence.offsets.end - start;
      if (from < 0 || to > paragraph.length || paragraph.slice(from, to) !== occurrence.raw_span) continue;
      const node = registrySeedNodeId(registryByType[occurrence.node_type]!, occurrence.registry_record_id!);
      for (const link of byNode.get(node) ?? []) {
        const candidate = nodes.get(link.source === node ? link.target : link.source);
        if (candidate !== undefined && !reasons.has(candidate)) {
          reasons.set(candidate, `${link.source}->${link.relation ?? "linked"}->${link.target}`);
        }
      }
    }
    return reasons;
  };
}
