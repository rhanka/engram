import type { OntologyProfile } from "../../../src/types.js";
import { normalizeOntologyProfile } from "../../../src/ontology-profile.js";
import { stableForHash } from "../../../src/ontology-guardian/digests.js";
import type { OntologyRecord, Pin } from "../../../src/ontology-guardian/types.js";
import archived from "./p1-7-baseline.json";

/** §6(b) FX-OP-09 successor removes one relation from the frozen OpenERP predecessor. */
export function buildOpenerpSuccessorV2(): OntologyProfile {
  const predecessor = structuredClone(archived.profile);
  const { "quote_handoffs.opportunity_id": _removed, ...relation_types } = predecessor.relation_types;
  return { ...predecessor, version: "2", relation_types };
}

/** §6(b) expected successor triple (Node-computed, never adjusted to fit code). */
export const SUCCESSOR_V2_DIGESTS = {
  contentDigest: "da41330ae7318fc723982e7a0e855376cef742a2431259d00b9ec0b8c3b81837",
  pinsDigest: "2dd66ac77bca68a8bc12b49b45b9aba2ec64cc3121b3e9f1b729357ffa496166",
  resultDigest: "df3e2bdcfe945e725cd83ae838c4fd89ba7eb515058cd6e7022a38f412db8a09",
} as const;

/** §6(b) version-only control triple ([ONT] unchanged, N1 version + Pin at 2). */
export const VERSION_ONLY_V2_DIGESTS = {
  contentDigest: "5b8137063525c84e2662ec1e350233298e9fab7d0615c428bf24728d911228e0",
  pinsDigest: "cb4732603161a4a1b9c834790f9ea313d780a25c96f73903d9a85bd6e317e256",
  resultDigest: "2513c3dcfc0de54b968d5f602b103cd1f7a682de13669f9d744e78e202123a96",
} as const;

export const SUCCESSOR_V2_PIN: Pin = {
  id: "openerp",
  version: "2",
  contentDigest: SUCCESSOR_V2_DIGESTS.contentDigest,
};

export function buildFrozenF4Bundle() {
  const document = buildOpenerpSuccessorV2();
  const profile = normalizeOntologyProfile(document);
  return {
    schema: "engram.profile-bundle/0.1.0",
    digest: "9b75b7248cdcbf76c3479ff238201c543e44a10e96be8d254cce15489e1a5c1b",
    profileId: SUCCESSOR_V2_PIN.id,
    profileVersion: SUCCESSOR_V2_PIN.version,
    profileHash: SUCCESSOR_V2_PIN.contentDigest,
    profile: { ...stableForHash(profile) as object, profile_hash: profile.profile_hash },
    documentProjection: stableForHash(document),
    extensions: {}, registries: {}, registriesMode: "bindings-only",
    profilePin: { ...SUCCESSOR_V2_PIN, version: "0.2.0" },
    predecessor: { schema: "engram.profile-bundle/v1", digest: "f46c89554b3ed0daf51689bbec7bd70fa8333e26039ed127b63f455b4adea750" },
  };
}

/** Draft record for the tier-N successor (admission path §1.5, corpus still absent). */
export const RECORD_OPENERP_V2_SUCCESSOR: OntologyRecord = {
  namespace: "openerp",
  id: "openerp",
  version: "2",
  owner: "openerp",
  lifecycle: "draft",
  completeness: "complete",
  visibility: "public",
  profileShape: "engram-profile",
  artifactKind: "profile",
  profileRef: { canonicalRef: "openerp@2", contentDigest: SUCCESSOR_V2_DIGESTS.contentDigest },
  digests: {
    contentDigest: SUCCESSOR_V2_DIGESTS.contentDigest,
    pinsDigest: SUCCESSOR_V2_DIGESTS.pinsDigest,
    resultEvidence: { evidenceState: "resolved", digest: SUCCESSOR_V2_DIGESTS.resultDigest },
  },
  lineage: {
    parents: [],
    mappings: ["openerp-open-standards@1", "openerp-odoo@1", "openerp-sap@1"],
    migrations: [],
  },
  consumers: [],
};
