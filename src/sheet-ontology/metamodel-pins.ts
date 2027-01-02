// S3a: native diagram profile pins (§2.2) + parameterised ArchiMate matrix
// expansion (§2.1, D-07). Every digest comes from governed code — no digest
// literal lives here. Zero `node:*` imports: the declaration digests use the
// digest seam of ontology-guardian/canonical.ts, which the browser build of the
// sheet ontology resolves to the precomputed constant digests it generates at
// build time (H3/B2), so the same pins are reached without a host port and
// without a SHA-256 in the bundle.
import pkg from "../../package.json";
import { BPMN_V2, BPMN_V2_PIN, RECORD_BPMN_V2, BPMN_BUNDLE_0_3_0 } from "../bpmn-profile/bundle.js";
import { ERD_PROFILE_ID_0_1_0 } from "../diagram-pivot/erd-profile.js";
import { ARCHI_0_2_0, ARCHI_0_2_0_PIN, ARCHI_V1, ARCHI_V1_PIN, RECORD_ARCHI_V1 } from "../ontology-guardian/archi-profile.js";
import { ARCHI_0_3_0, ARCHI_0_3_0_PIN } from "../ontology-guardian/archi2-profile.js";
import { ARCHIMATE_V2, GENERIC_V2, UML_V2, ARCHIMATE_0_3_0, GENERIC_0_3_0, UML_0_3_0 } from "../ontology-guardian/diagram-profiles.js";
import {
  ARCHIMATE_V2_PIN,
  GENERIC_V2_PIN,
  RECORD_ARCHIMATE_V1,
  RECORD_ARCHIMATE_V2,
  RECORD_GENERIC_V1,
  RECORD_GENERIC_V2,
  RECORD_UML_V1,
  RECORD_UML_V2,
  UML_V2_PIN,
  ARCHIMATE_0_3_0_PIN, GENERIC_0_3_0_PIN, UML_0_3_0_PIN,
} from "../ontology-guardian/diagram-registry.js";
import {
  ARCHIMATE_V1_DECLARATION,
  ARCHIMATE_V1_PIN,
  GENERIC_V1_DECLARATION,
  GENERIC_V1_PIN,
  UML_V1_DECLARATION,
  UML_V1_PIN,
} from "../ontology-guardian/diagram-skeletons.js";
import type { Digest, Pin } from "../ontology-guardian/types.js";
import { constantDigest } from "../ontology-guardian/canonical.js";
import type { MetamodelLifecycle, MetamodelPolicy, NativeProfilePin } from "./types.js";
import { buildAliases } from "./version-aliases.js";
import { assertUniqueVersionCoordinates } from "./exact-version-ledger.js";

/**
 * The single §3.1 `<id>@<major>` major-extraction rule (SPEC §2.1/§2.2/§2.3,
 * §3.4 `sheet-metamodel-unresolved`): a ref without a numeric major is
 * unresolvable, which is an unexpected branch in a pin table — it refuses
 * rather than inventing a major. Resolver, metamodel rows and the S4b
 * baseline step all call this one function.
 */
export function deriveMajor(ref: string): string | null {
  return /^(0|[1-9][0-9]*)(?:[.-]|$)/.exec(ref)?.[1] ?? null;
}

function majorOf(version: string): string {
  const major = deriveMajor(version);
  if (major === null) throw new Error(`sheet-meta-field-invalid: pin version without numeric major: ${version}`);
  return major;
}

function nativePin(artifactDigest: Digest, pin: Pin, lifecycle: NativeProfilePin["lifecycle"]): NativeProfilePin {
  return Object.freeze({
    metamodel: pin.id,
    ref: pin.version,
    profileId: `${pin.id}@${majorOf(pin.version)}`,
    lifecycle,
    contentDigest: pin.contentDigest,
    artifactDigest,
    engramPackageVersion: pkg.version,
  });
}

function skeletonArtifact(profileId: string, declaration: Record<string, unknown>): Digest {
  // NB1: the profile id names the constant of the browser table; canonicalJsonBytes and canonicalBytes
  // emit the same bytes for a skeleton declaration (tests/sheet-ontology-browser-parity.test.ts).
  return constantDigest(`declaration:${profileId}`, declaration);
}

export const NATIVE_DIAGRAM_PROFILE_PINS: readonly NativeProfilePin[] = Object.freeze([
  nativePin(GENERIC_V2.artifactDigest, GENERIC_V2_PIN, RECORD_GENERIC_V2.lifecycle),
  nativePin(ARCHIMATE_V2.artifactDigest, ARCHIMATE_V2_PIN, RECORD_ARCHIMATE_V2.lifecycle),
  nativePin(UML_V2.artifactDigest, UML_V2_PIN, RECORD_UML_V2.lifecycle),
  nativePin(ARCHI_V1.artifactDigest, ARCHI_V1_PIN, RECORD_ARCHI_V1.lifecycle),
  nativePin(BPMN_V2.artifactDigest, BPMN_V2_PIN, RECORD_BPMN_V2.lifecycle),
  nativePin(skeletonArtifact("generic@1", GENERIC_V1_DECLARATION), GENERIC_V1_PIN, RECORD_GENERIC_V1.lifecycle),
  nativePin(skeletonArtifact("archimate@1", ARCHIMATE_V1_DECLARATION), ARCHIMATE_V1_PIN, RECORD_ARCHIMATE_V1.lifecycle),
  nativePin(skeletonArtifact("uml@1", UML_V1_DECLARATION), UML_V1_PIN, RECORD_UML_V1.lifecycle),
]);

/** §4: one exact native pin — the historical pin kept verbatim beside its canonical public coordinate. */
export interface NativeExactPin extends NativeProfilePin {
  readonly namespace: string; readonly qualifiedRef: string; readonly coordinate: string; readonly policy: MetamodelPolicy;
}

const NATIVE_PIN_NAMESPACE = "engram";
// §4 lists the canonical targets for the two historical generations.
const NATIVE_ALIAS_TARGETS: Readonly<Record<string, string>> = Object.freeze({ "1": "0.1.0", "2": "0.2.0" });
const nativeAliases = buildAliases(NATIVE_DIAGRAM_PROFILE_PINS.map((pin) => ({
  family: pin.metamodel,
  namespace: NATIVE_PIN_NAMESPACE,
  legacy: pin.profileId,
  target: NATIVE_ALIAS_TARGETS[majorOf(pin.ref)]!,
  pin: { artifactId: pin.metamodel, version: pin.ref, digest: `sha256:${pin.artifactDigest}` },
})));
if (!nativeAliases.ok) throw new Error(`Invalid shipped native pin aliases: ${nativeAliases.code}`);
const nativeBindings = nativeAliases.registry.bindings;

// D-16: retiring a native stem also closes admission for custom derivatives.
const EXACT_PIN_POLICY: Readonly<Record<MetamodelLifecycle, MetamodelPolicy>> = Object.freeze({
  published: "refuse-modified", draft: "refuse-modified", deprecated: "refuse-non-native", superseded: "refuse-non-native",
});
/** The exact-pin table, derived from the governed pins above so content and artifact digests keep one source. */
export const NATIVE_EXACT_PINS: readonly NativeExactPin[] = Object.freeze(NATIVE_DIAGRAM_PROFILE_PINS.map((pin, index) => Object.freeze({
  ...pin, namespace: NATIVE_PIN_NAMESPACE, qualifiedRef: `${NATIVE_PIN_NAMESPACE}:${pin.profileId}`,
  coordinate: nativeBindings[index]!.coordinate, policy: EXACT_PIN_POLICY[pin.lifecycle],
})));

function exactPin0xy(pin: Pin, artifactDigest: Digest): NativeExactPin {
  const profileId = `${pin.id}@${pin.version}`;
  return Object.freeze({
    metamodel: pin.id, ref: pin.version, profileId, lifecycle: "draft", contentDigest: pin.contentDigest,
    artifactDigest, engramPackageVersion: pkg.version, namespace: NATIVE_PIN_NAMESPACE,
    qualifiedRef: `${NATIVE_PIN_NAMESPACE}:${profileId}`, coordinate: pin.version, policy: EXACT_PIN_POLICY.draft,
  });
}

export const NATIVE_EXACT_PINS_0XY = Object.freeze([
  exactPin0xy(GENERIC_0_3_0_PIN, GENERIC_0_3_0.artifactDigest),
  exactPin0xy(ARCHIMATE_0_3_0_PIN, ARCHIMATE_0_3_0.artifactDigest),
  exactPin0xy(UML_0_3_0_PIN, UML_0_3_0.artifactDigest),
  exactPin0xy(BPMN_BUNDLE_0_3_0.pin, BPMN_BUNDLE_0_3_0.profile.artifactDigest),
  exactPin0xy(ARCHI_0_2_0_PIN, ARCHI_0_2_0.artifactDigest),
  exactPin0xy(ARCHI_0_3_0_PIN, ARCHI_0_3_0.artifactDigest),
]);

const [erdFamily, erdVersion] = ERD_PROFILE_ID_0_1_0.split("@");
assertUniqueVersionCoordinates([
  ...[...NATIVE_EXACT_PINS, ...NATIVE_EXACT_PINS_0XY].map((pin) => ({
    owner: "engram", namespace: pin.namespace, family: pin.metamodel, version: pin.coordinate,
    contentDigest: pin.contentDigest, artifactDigest: pin.artifactDigest,
  })),
  { owner: "engram", namespace: NATIVE_PIN_NAMESPACE, family: erdFamily!, version: erdVersion! },
]);

export interface MatrixEncodingInput {
  readonly relationKey: Readonly<Record<string, string>>;
  readonly conceptNames: readonly string[];
  readonly rows: readonly string[];
}

export interface MatrixTuple {
  readonly relationType: string;
  readonly sourceType: string;
  readonly targetType: string;
}

export function expandMatrixEncoding(input: MatrixEncodingInput): MatrixTuple[] {
  const { relationKey, conceptNames, rows } = input;
  if (rows.length !== conceptNames.length) {
    throw new Error(`sheet-meta-field-invalid: matrix rows ${rows.length} != concepts ${conceptNames.length}`);
  }
  const typeId = (name: string): string =>
    name === "Relationship" ? "@relation" : name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
  const out: MatrixTuple[] = [];
  rows.forEach((row, i) => {
    const cells = row.split(" ");
    if (cells.length !== conceptNames.length) {
      throw new Error(`sheet-meta-field-invalid: matrix row ${i} has ${cells.length} cells != ${conceptNames.length}`);
    }
    cells.forEach((keys, j) => {
      if (keys === "-") return;
      if (keys === "") throw new Error(`sheet-meta-field-invalid: empty matrix cell at row ${i} col ${j}`);
      for (const k of keys) {
        const relationType = relationKey[k];
        if (typeof relationType !== "string" || relationType === "") throw new Error(`sheet-meta-field-invalid: unknown relation key letter: ${k}`);
        out.push({ relationType, sourceType: typeId(conceptNames[i]!), targetType: typeId(conceptNames[j]!) });
      }
    });
  });
  return out;
}
