import { PROFILE_BUNDLE_SCHEMA_0_1_0, isRecord, parseStrictIJson, type Digest, type Pin } from "../authoring/index.js";
import { FRAGRANCE_CONTEXT_VERSION, FRAGRANCE_JSON_LD_VERSION } from "./context.js";
import { FRAGRANCE_ASSERTION_PREFIX, FRAGRANCE_ENTITY_PREFIX, FRAGRANCE_TERM_PREFIX } from "./namespaces.js";

/** Exact canonical bundle format (semver F4); no historical spelling is accepted here. */
export const FRAGRANCE_BUNDLE_FORMAT = PROFILE_BUNDLE_SCHEMA_0_1_0;
const REQUIRED_ARTEFACTS = ["profile.yaml", "context.jsonld", "bundle.json", "semantics.json"] as const;
const ADMISSION_ARTEFACTS = ["admission/head.json", "admission/reviewers.json"] as const;
export type FragranceArtefactPath = typeof REQUIRED_ARTEFACTS[number] | typeof ADMISSION_ARTEFACTS[number];

export interface FragranceArtefactBinding {
  readonly path: FragranceArtefactPath;
  readonly sha256: Digest;
}

export interface FragranceReleaseManifest {
  readonly profile: string;
  readonly release: string;
  readonly domainRelease: string;
  readonly domainVersionScheme: string;
  readonly directory: string;
  readonly nativePin: Pin;
  readonly bundleDigest: Digest;
  readonly adapter: {
    readonly bundleFormat: string;
    readonly contextVersion: string;
    readonly jsonLdVersion: string;
  };
  readonly namespaces: {
    readonly term: string;
    readonly entity: string;
    readonly assertion: string;
  };
  readonly artefacts: readonly FragranceArtefactBinding[];
}

export type FragranceManifestParse =
  | { readonly ok: true; readonly manifest: FragranceReleaseManifest }
  | { readonly ok: false; readonly detail: string };

const DIGEST = /^[0-9a-f]{64}$/;

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isDigest(value: unknown): value is Digest {
  return typeof value === "string" && DIGEST.test(value);
}

function artefacts(value: unknown, release: string): FragranceArtefactBinding[] | string {
  if (!Array.isArray(value)) return "manifest must declare artefacts [{path, sha256}]";
  const required = release === "fragrance@0.2.0" ? [...REQUIRED_ARTEFACTS, ...ADMISSION_ARTEFACTS] : REQUIRED_ARTEFACTS;
  const bindings: FragranceArtefactBinding[] = [];
  const seen = new Set<FragranceArtefactPath>();
  for (const item of value) {
    if (!isRecord(item) || !isText(item.path) || !isDigest(item.sha256)) return "invalid artefact binding";
    const path = required.find((candidate) => candidate === item.path);
    if (path === undefined) return `unknown artefact ${item.path}`;
    if (seen.has(path)) return `duplicate artefact binding for ${path}`;
    seen.add(path);
    bindings.push({ path, sha256: item.sha256 });
  }
  const missing = required.find((path) => !seen.has(path));
  return missing === undefined ? bindings : `missing artefact binding for ${missing}`;
}

export function parseFragranceManifest(raw: string | Uint8Array): FragranceManifestParse {
  const json = parseStrictIJson(raw);
  if (!json.ok) return { ok: false, detail: `invalid manifest JSON: ${json.reason}` };
  const parsed = json.value;
  if (!isRecord(parsed)) return { ok: false, detail: "manifest must be a JSON object" };
  const { profile, release, domainRelease, domainVersionScheme, directory, nativePin } = parsed;
  if (!isText(profile) || !isText(release) || !isText(domainRelease)) {
    return { ok: false, detail: "manifest must declare profile, release and domainRelease" };
  }
  if (!isText(domainVersionScheme) || !isText(directory)) {
    return { ok: false, detail: "manifest must declare domainVersionScheme and directory" };
  }
  if (!isRecord(nativePin) || !isText(nativePin.id) || !isText(nativePin.version) ||
    !isDigest(nativePin.contentDigest) || Object.keys(nativePin).length !== 3) {
    return { ok: false, detail: "manifest must declare nativePin {id, version, contentDigest}" };
  }
  if (!isDigest(parsed.bundleDigest)) return { ok: false, detail: "manifest must declare bundleDigest" };
  const adapter = parsed.adapter;
  if (!isRecord(adapter) || !isText(adapter.bundleFormat) || !isText(adapter.contextVersion) ||
    !isText(adapter.jsonLdVersion)) {
    return { ok: false, detail: "manifest must declare adapter {bundleFormat, contextVersion, jsonLdVersion}" };
  }
  const namespaces = parsed.namespaces;
  if (!isRecord(namespaces) || !isText(namespaces.term) || !isText(namespaces.entity) ||
    !isText(namespaces.assertion)) {
    return { ok: false, detail: "manifest must declare namespaces {term, entity, assertion}" };
  }
  const bindings = artefacts(parsed.artefacts, release);
  if (typeof bindings === "string") return { ok: false, detail: bindings };
  return {
    ok: true,
    manifest: {
      profile,
      release,
      domainRelease,
      domainVersionScheme,
      directory,
      nativePin: { id: nativePin.id, version: nativePin.version, contentDigest: nativePin.contentDigest },
      bundleDigest: parsed.bundleDigest,
      adapter: {
        bundleFormat: adapter.bundleFormat,
        contextVersion: adapter.contextVersion,
        jsonLdVersion: adapter.jsonLdVersion,
      },
      namespaces: {
        term: namespaces.term,
        entity: namespaces.entity,
        assertion: namespaces.assertion,
      },
      artefacts: bindings,
    },
  };
}

/** The 0.2.0 domain release uses the exact version required by its canonical native format. */
export function nativeVersionOfDomainRelease(domainVersion: string): string {
  return domainVersion === "0.2.0" ? "0.1.0" : domainVersion;
}

/** Explicit release identity check: the manifest must describe exactly this release. */
export function checkFragranceManifest(
  manifest: FragranceReleaseManifest,
  expected: { readonly ref: string; readonly id: string; readonly version: string },
): string | null {
  if (manifest.profile !== expected.id) return `declares profile ${manifest.profile}`;
  if (manifest.directory !== expected.version) return `declares directory ${manifest.directory}`;
  if (manifest.release !== expected.ref || manifest.domainRelease !== expected.version) {
    return `publishes ${manifest.release}, not ${expected.id}@${expected.version}`;
  }
  if (manifest.domainVersionScheme !== "semver-0.x") return "declares unsupported domainVersionScheme";
  const nativeVersion = nativeVersionOfDomainRelease(expected.version);
  if (manifest.nativePin.id !== expected.id || manifest.nativePin.version !== nativeVersion) {
    return `must pin native profile ${expected.id}@${nativeVersion}`;
  }
  const namespaces = { term: FRAGRANCE_TERM_PREFIX, entity: FRAGRANCE_ENTITY_PREFIX, assertion: FRAGRANCE_ASSERTION_PREFIX };
  if (JSON.stringify(manifest.namespaces) !== JSON.stringify(namespaces)) return "declares unsupported namespaces";
  if (manifest.adapter.bundleFormat !== FRAGRANCE_BUNDLE_FORMAT) {
    return `declares adapter ${manifest.adapter.bundleFormat}`;
  }
  if (manifest.adapter.contextVersion !== FRAGRANCE_CONTEXT_VERSION) {
    return `declares context version ${manifest.adapter.contextVersion}`;
  }
  if (manifest.adapter.jsonLdVersion !== String(FRAGRANCE_JSON_LD_VERSION)) {
    return `declares unsupported JSON-LD version ${manifest.adapter.jsonLdVersion}`;
  }
  return null;
}
