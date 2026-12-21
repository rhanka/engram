/** Dependency pin classification for `sentropic.ontology-catalogue/v1` (§9 gap 5). */

import type { DependencyRelationV1, OntologyCatalogueV1 } from "./catalogue-types.js";

export interface ClassifiedDependency {
  readonly sourceId: string;
  readonly ontologyVersion: string;
  readonly targetId: string;
  readonly targetVersion: string;
  readonly relation: DependencyRelationV1;
}

export type DependencyCheckResult =
  | {
      readonly ok: true;
      readonly internal: readonly ClassifiedDependency[];
      readonly external: readonly ClassifiedDependency[];
    }
  | {
      readonly ok: false;
      readonly internal: readonly ClassifiedDependency[];
      readonly external: readonly ClassifiedDependency[];
      readonly errors: readonly string[];
    };

/** Report `ext.*` partner lineages as external without failing catalogue lookup. */
export function classifyCatalogueDependencies(catalogue: OntologyCatalogueV1): DependencyCheckResult {
  const editionIndex = new Map<string, string>();
  for (const onto of catalogue.ontologies) {
    for (const ed of onto.editions) editionIndex.set(`${onto.id}@${ed.ontologyVersion}`, ed.contentDigest);
  }
  const internal: ClassifiedDependency[] = [];
  const external: ClassifiedDependency[] = [];
  const errors: string[] = [];
  for (const onto of catalogue.ontologies) {
    for (const ed of onto.editions) {
      for (const dep of ed.dependencies) {
        const item: ClassifiedDependency = {
          sourceId: ed.id,
          ontologyVersion: ed.ontologyVersion,
          targetId: dep.targetId,
          targetVersion: dep.targetVersion,
          relation: dep.relation,
        };
        if (dep.targetId.startsWith("ext.")) {
          external.push(item);
          continue;
        }
        internal.push(item);
        const digest = editionIndex.get(`${dep.targetId}@${dep.targetVersion}`);
        if (digest === undefined) {
          errors.push(`${ed.id}@${ed.ontologyVersion}: missing internal dependency ${dep.targetId}@${dep.targetVersion}`);
        } else if (digest !== dep.targetContentDigest) {
          errors.push(`${ed.id}@${ed.ontologyVersion}: digest mismatch on ${dep.targetId}@${dep.targetVersion}`);
        }
      }
    }
  }
  return errors.length === 0 ? { ok: true, internal, external } : { ok: false, internal, external, errors };
}
