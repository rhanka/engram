import assert from "node:assert/strict";
import { deepFreeze, normalizeOntologyProfile, parseOntologyProfile, validateOntologyProfile } from "../ontology-profile.js";
import { bundleProfileCanonical, PROFILE_BUNDLE_SCHEMA_0_1_0, verifyProfileBundle } from "../profile-bundle.js";
import { buildProfileVersionIndex, type ProfileVersionIndex, type ProfileVersionRegistration } from "../profile-version-index.js";
import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import { parseFormatVersion } from "../sheet-ontology/format-version.js";
import { MANUFACTURED_REF, manufacturedBundleDigest, readManufacturedAssets, type ManufacturedAssets } from "./assets.js";

export interface ManufacturedPins {
  readonly nativeDigest: string;
  readonly manifestDigest: string;
  readonly bundleDigest: string;
}
export interface ManufacturedTrust extends ManufacturedAssets {
  readonly model: ManufacturedPins;
  readonly snapshot: ManufacturedPins;
}
export interface MfgL1Diagnostic {
  readonly severity: "error";
  readonly code: "mfg-pack-invalid" | "mfg-identity-duplicate" | "mfg-subject-arity" | "mfg-operation-id-scope";
  readonly path: string;
  readonly subjectRef: string;
  readonly partNumber?: string;
  readonly revision?: string;
}

type Claim = Parameters<ProfileVersionIndex["resolve"]>[0];
type IndexCode = Extract<ReturnType<ProfileVersionIndex["resolve"]>, { ok: false }>["code"];

export class ManufacturedRefusal extends LinkedRefusal {
  constructor(readonly diagnostics: readonly MfgL1Diagnostic[]) { super("invalid_input"); }
}
export class ManufacturedIndexRefusal extends LinkedRefusal {
  constructor(readonly nativeCode: IndexCode) { super("invalid_input"); }
}

const packIssue: MfgL1Diagnostic = { severity: "error", code: "mfg-pack-invalid", path: "pack", subjectRef: "pack[0]" };
const partitions = {
  design: ["Item", "BomLine", "Occurrence", "Feature", "Configuration", "Interface", "CharacteristicDef", "Requirement"],
  plan: ["AssemblyPlan", "Operation", "WorkCentre", "Annotation"],
  cost: ["Characteristic", "Offer", "CostBasis"],
  representation: ["Representation"],
};
const policy = { oneWayBoundary: "plan->design", processAttachmentEdges: ["requirementAboutOperation", "aboutOperation"] };
const subjectFks = ["itemId", "bomLineId", "occurrenceId", "featureId", "interfaceId", "operationId"] as const;

function verify(trust: ManufacturedTrust) {
  const assets = readManufacturedAssets(trust);
  const { nativePin: profilePin, nativeBundleDigest, manifestDigest, bundleDigest } = assets;
  const semantics = { schema: "engram.manufactured-semantics/0.1.0", profilePin, partitions, policy, customRules: {} };
  assert.deepEqual(assets.semantics, semantics);
  const discovery = {
    schema: "studio.discovery-profile/1",
    profilePin,
    info: { views: [{ id: "structure", family: "tree", version: "0.1.0" }] },
    slice: {
      cancellable: true, scope: "configuration",
      rows: { Item: "Items", BomLine: "BOM Lines", Operation: "Operations" },
      relations: ["lineOf", "component", "actsOn", "verifies"],
      fallback: ["grouped-list", "graph", "catalogue"],
    },
  };
  assert.deepEqual(assets.discovery, discovery);
  const authored = parseOntologyProfile(assets.yaml, "profile.yaml");
  assert.deepEqual(validateOntologyProfile(authored), []);
  assert.deepEqual([authored.id, authored.default_language, authored.data_model?.format], ["manufactured", "en", "engram.data-model/0.1.0"]);
  const profile = normalizeOntologyProfile(authored);
  const { id, version, profile_hash: nativeDigest } = profile;
  assert.deepEqual({ id, version, contentDigest: nativeDigest }, profilePin);
  const rebuilt = bundleProfileCanonical(authored);
  const bundle = rebuilt.ok ? rebuilt.bundle : undefined;
  assert.deepEqual(bundle?.profilePin, profilePin);
  assert.deepEqual(verifyProfileBundle(bundle), { ok: true, schema: PROFILE_BUNDLE_SCHEMA_0_1_0, digest: nativeBundleDigest });
  assert.equal(manufacturedBundleDigest(nativeBundleDigest, assets.hashes), bundleDigest);
  const pins = { nativeDigest, manifestDigest, bundleDigest };
  assert.deepEqual(trust.model, pins);
  assert.deepEqual(trust.snapshot, pins);
  return { authored, release: { profile, pins, nativeBundleDigest, semantics, discovery } };
}

/** Fail closed on any pack, member, manifest, or pin mismatch. */
export function verifyManufacturedPack(trust: ManufacturedTrust) {
  try { return deepFreeze(verify(trust)); }
  catch { throw new ManufacturedRefusal([packIssue]); }
}

/** Verify the pack and resolve only the exact manufactured@0.1.0 pin and digest. */
export function resolveManufacturedRelease(
  trust: ManufacturedTrust, claim: Claim, registrations: readonly ProfileVersionRegistration[] = [],
) {
  const { authored, release } = verifyManufacturedPack(trust);
  const pin = { namespace: "engram", ref: MANUFACTURED_REF, digest: release.pins.nativeDigest };
  let built: ReturnType<typeof buildProfileVersionIndex>;
  try { built = buildProfileVersionIndex([{ pin, profile: authored }, ...registrations]); }
  catch { throw new ManufacturedIndexRefusal("invalid-profile"); }
  if (!built.ok) throw new ManufacturedIndexRefusal(built.code);
  let request: Claim;
  let version: ReturnType<typeof parseFormatVersion>;
  try {
    const { ref, namespace, digest } = claim;
    request = { ref, namespace, digest };
    version = parseFormatVersion(/^[a-z][a-z0-9-]{0,63}@(.+)$/.exec(ref)?.[1] ?? "");
  } catch { throw new ManufacturedIndexRefusal("invalid-ref"); }
  if (!version.ok || version.tuple[0] !== 0) throw new ManufacturedIndexRefusal("invalid-ref");
  const resolved = built.index.resolve(request);
  if (!resolved.ok) throw new ManufacturedIndexRefusal(resolved.code);
  if (request.namespace === undefined) throw new ManufacturedIndexRefusal("invalid-ref");
  if (resolved.entry.pin.namespace !== pin.namespace) throw new ManufacturedIndexRefusal("namespace-mismatch");
  if (resolved.entry.pin.ref !== pin.ref) throw new ManufacturedIndexRefusal("unknown-ref");
  return deepFreeze({ ...release, entry: resolved.entry });
}

/** Refuse duplicate Item (partNumber, revision) identity pairs. */
export function checkItemUniqueness(
  items: readonly { readonly id: string; readonly partNumber: string; readonly revision: string }[],
): MfgL1Diagnostic[] {
  const seen = new Set<string>();
  const out: MfgL1Diagnostic[] = [];
  items.forEach((item, index) => {
    const key = JSON.stringify([item.partNumber, item.revision]);
    if (seen.has(key)) {
      out.push({
        severity: "error", code: "mfg-identity-duplicate", path: "nodes",
        subjectRef: `Item[${index}]`, partNumber: item.partNumber, revision: item.revision,
      });
    } else seen.add(key);
  });
  return out;
}

/** Enforce §5.2 item 3: operationId is allowed only on process Requirement/Characteristic rows. */
export function checkProcessOperationId(nodeType: string, row: Readonly<Record<string, unknown>>): MfgL1Diagnostic[] {
  if (nodeType === "Requirement" || nodeType === "Characteristic") {
    return subjectFks.filter(fk => row[fk] != null).length === 1 ? [] : [
      { severity: "error", code: "mfg-subject-arity", path: "nodes", subjectRef: nodeType },
    ];
  }
  return row.operationId == null ? [] : [
    { severity: "error", code: "mfg-operation-id-scope", path: "nodes", subjectRef: nodeType },
  ];
}
