// Neutral fixtures for the `toPivot` RED tests (P2): one §7.2 envelope built from
// a semantic document and a view document. No customer, employer or
// licensed-standard content.
const DOC = "1".repeat(64);
const PROJECTION = "2".repeat(64);
const COMMIT = `sha1:${"a".repeat(40)}`;

export function map(value: unknown): Record<string, unknown> {
  return value as Record<string, unknown>;
}

export function makeEnvelope(): Record<string, unknown> {
  return {
    schema: "engram.projected-view-envelope/v1",
    pin: {
      sourcePin: { kind: "corpus-snapshot", commitOid: COMMIT, sourceGraphDigestSha256: DOC },
      templateDigestSha256: "3".repeat(64),
      presentationDigestSha256: "4".repeat(64),
      viewId: "view-neutral",
      viewVersion: "0.1.0",
      viewSemanticDigestSha256: "5".repeat(64),
      viewPresentationDigestSha256: "6".repeat(64),
      parameterBindingsDigestSha256: "7".repeat(64),
    },
    metadata: { label: "Neutral view", kind: "structural", status: "active" },
    semanticSubgraph: {
      documentId: "doc-neutral",
      schemaVersion: { major: 0, minor: 2 },
      revision: 3,
      profileRefs: ["neutral@1"],
      typeDefinitions: {
        "type:record": { id: "type:record", profile: "neutral@1", baseType: "record", label: "Record", attributes: [] },
        "type:link": { id: "type:link", profile: "neutral@1", baseType: "link", label: "Link", attributes: [] },
      },
      entities: {
        "entity:alpha": {
          id: "entity:alpha", profile: "neutral@1", type: "record",
          attributes: { name: { kind: "text", value: "Alpha" }, weight: { kind: "quantity", value: 2, unit: "kg" } },
        },
        "entity:beta": {
          id: "entity:beta", profile: "neutral@1", type: "record",
          attributes: { label: { kind: "text", value: "Beta" } },
        },
      },
      relations: {
        "relation:link": {
          id: "relation:link", profile: "neutral@1", type: "link",
          endpoints: [{ role: "source", target: "entity:alpha" }, { role: "target", target: "entity:beta" }],
          attributes: { name: { kind: "text", value: "links" } },
        },
      },
      ports: {
        "port:alpha-1": {
          id: "port:alpha-1", profile: "neutral@1", type: "field", owner: "entity:alpha",
          name: "colA", direction: "in", attributes: { key: { kind: "boolean", value: true } },
        },
      },
      resources: {},
      extensions: [],
    },
    viewDocument: {
      viewId: "view-neutral",
      semanticDocumentId: "doc-neutral",
      revision: 3,
      entityOccurrences: {
        "occurrence:o-alpha": { id: "occurrence:o-alpha", entity: "entity:alpha", geometry: { x: 0, y: 0, width: 0, height: 0 } },
        "occurrence:o-beta": {
          id: "occurrence:o-beta", entity: "entity:beta",
          geometry: { x: 0, y: 0, width: 0, height: 0 }, group: "grp.beta",
        },
      },
      relationOccurrences: {
        "occurrence:r-1": {
          id: "occurrence:r-1", relation: "relation:link",
          endpoints: [{ role: "source", occurrence: "occurrence:o-alpha" }, { role: "target", occurrence: "occurrence:o-beta" }],
        },
      },
      portOccurrences: {},
      groups: { "grp.beta": { id: "grp.beta", label: "Group", collapsed: false, occurrence: "occurrence:o-alpha" } },
      filters: [],
      presentation: { camera: { x: 0, y: 0, zoom: 1 } },
    },
    projectionDigestSha256: PROJECTION,
  };
}

export function threeEndedRelation(): unknown {
  const envelope = makeEnvelope();
  const relation = map(map(envelope.semanticSubgraph).relations)["relation:link"] as Record<string, unknown>;
  (relation.endpoints as unknown[]).push({ role: "extra", target: "entity:beta" });
  return envelope;
}

export function threeEndedViewEdge(): unknown {
  const envelope = makeEnvelope();
  const edge = map(map(envelope.viewDocument).relationOccurrences)["occurrence:r-1"] as Record<string, unknown>;
  (edge.endpoints as unknown[]).push({ role: "extra", occurrence: "occurrence:o-alpha" });
  return envelope;
}

export function liveGitEnvelope(): unknown {
  const envelope = makeEnvelope();
  map(envelope.pin).sourcePin = {
    kind: "live-git-generation", cloneKey: "clone-a", commitOid: COMMIT, generationId: "gen-1",
  };
  return envelope;
}

/** The same value with every object's keys in reverse order. */
export function reverseKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (typeof value === "object" && value !== null) {
    const source = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(source).reverse().map((key) => [key, reverseKeys(source[key])]));
  }
  return value;
}
