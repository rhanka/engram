import { ARCHI_0_2_0, ARCHI_0_2_0_PIN, ARCHI_ENTRY_0_2_0, ARCHI1_DECLARATION, ARCHI_V1, ARCHI_V1_PIN, RECORD_ARCHI_V1 } from "../ontology-guardian/archi-profile.js";
import { canonicalBytes, digestOfPreimage } from "../ontology-guardian/canonical.js";
import { fromInternalDigest, toInternalDigest } from "../ontology-guardian/digests.js";
import type { Digest, Pin } from "../ontology-guardian/types.js";
import { deepFreeze } from "../ontology-profile.js";
import { PROFILE_BUNDLE_SCHEMA_V1 } from "../profile-bundle.js";
import { ARCHI_BOOTSTRAP_KEY_0_2_0, ARCHI_V1_BOOTSTRAP_KEY, type LineageRegistryKey, type LineageRegistryStoredRow } from "./ports.js";

export function archiBootstrapColumns(
  key: LineageRegistryKey,
  declaration: typeof ARCHI1_DECLARATION | typeof ARCHI_0_2_0.declaration,
  profilePin: Pin,
  artifactDigest: Digest,
  pinsDigest: Digest,
  tag: string,
): Omit<LineageRegistryStoredRow, "pinnedRawBytes"> {
  const presentationDigest = fromInternalDigest(
    digestOfPreimage({
      node_visual_encoding: Object.fromEntries(declaration.entityTypes.map((entity) => [entity.id, null])),
      presentation: null,
    }),
  );
  const bundleDigest = digestOfPreimage({
    schema: PROFILE_BUNDLE_SCHEMA_V1,
    document: declaration,
    registries: {},
    registriesMode: "bindings-only",
  });
  return deepFreeze({
    ...key,
    metamodelVersion: "engram.metamodel/legacy-v0" as const,
    templateDigestSha256: fromInternalDigest(profilePin.contentDigest),
    presentationDigest,
    rawSha256: fromInternalDigest(artifactDigest),
    pinsDigest: fromInternalDigest(pinsDigest),
    bundleDigest: fromInternalDigest(bundleDigest),
    mappingDigestSha256: null,
    parentPin: null,
    mappingPin: null,
    composedLineagePins: [],
    nodeTypeIds: declaration.entityTypes.map((entity) => entity.id),
    locked: true,
    pinnedBundleJson: canonicalBytes({
      schema: PROFILE_BUNDLE_SCHEMA_V1,
      digest: bundleDigest,
      profileId: profilePin.id,
      profileVersion: profilePin.version,
      profileHash: profilePin.contentDigest,
      presentationHash: toInternalDigest(presentationDigest),
      documentProjection: declaration,
      registries: {},
      registriesMode: "bindings-only",
    }),
    provenance: {
      sourceRepo: "engram",
      sourcePath: "src/ontology-guardian/archi-profile.ts",
      sourceRevision: "builtin:" + tag,
    },
    writerMandate: null,
    registeredAtIso: "1970-01-01T00:00:00.000Z",
    originTxId: "bootstrap:" + tag,
  });
}

export function legacyArchiBootstrapColumns() {
  return archiBootstrapColumns(
    ARCHI_V1_BOOTSTRAP_KEY, ARCHI1_DECLARATION, ARCHI_V1_PIN, ARCHI_V1.artifactDigest,
    RECORD_ARCHI_V1.digests!.pinsDigest, ARCHI1_DECLARATION.id,
  );
}

/** Prepared row for the explicit Archi coordinate and the independent B1 envelope. */
export function archiBootstrapRecord0xy(): LineageRegistryStoredRow {
  const declaration = ARCHI_0_2_0.declaration;
  const columns = archiBootstrapColumns(
    ARCHI_BOOTSTRAP_KEY_0_2_0, declaration, ARCHI_0_2_0_PIN, ARCHI_0_2_0.artifactDigest,
    ARCHI_ENTRY_0_2_0.record.digests!.pinsDigest, declaration.id,
  );
  return Object.freeze({ ...columns, pinnedRawBytes: new TextEncoder().encode(canonicalBytes(declaration)) });
}

/** Compare the complete detached bytes and every column of a governed lock. */
export function archiBootstrapMismatch(row: Record<string, unknown>, expected: LineageRegistryStoredRow): string | undefined {
  const { pinnedRawBytes, ...columns } = expected;
  for (const [name, value] of Object.entries(columns)) {
    if (!Object.hasOwn(row, name) || canonicalBytes(row[name]) !== canonicalBytes(value)) return name;
  }
  const supplied = row.pinnedRawBytes;
  if (!(supplied instanceof Uint8Array) || !Buffer.from(supplied).equals(pinnedRawBytes)) return "pinnedRawBytes";
  return Object.keys(row).find(name => !Object.hasOwn(expected, name));
}
