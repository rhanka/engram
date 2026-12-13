// fragrance@0.1.0 release manifest (design note r3 §5.1).
// The manifest is the release's explicit identity: exact domain release, exact
// native pin, bundle digest, adapter versions, namespaces and the SHA-256 of
// every published artefact. Directory majors are lookup keys only.
import type { Digest } from "../ontology-guardian/types.js";
import { FRAGRANCE_CONTEXT_VERSION } from "./context.js";
import { FRAGRANCE_ASSERTION_PREFIX, FRAGRANCE_ENTITY_PREFIX, FRAGRANCE_TERM_PREFIX } from "./namespaces.js";

export const FRAGRANCE_BUNDLE_FORMAT = "engram.profile-bundle/v1";

export interface FragranceArtefactBinding {
  readonly path: string;
  readonly sha256: Digest;
}

export interface FragranceReleaseManifest {
  readonly profile: string;
  readonly release: string;
  readonly domainRelease: string;
  readonly domainVersionScheme: string;
  readonly directory: string;
  readonly nativePin: { readonly id: string; readonly version: string };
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isDigest(value: unknown): value is Digest {
  return typeof value === "string" && DIGEST.test(value);
}

function artefacts(value: unknown): readonly FragranceArtefactBinding[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const bindings: FragranceArtefactBinding[] = [];
  for (const item of value) {
    if (!isRecord(item) || !isText(item.path) || !isDigest(item.sha256)) return null;
    bindings.push({ path: item.path, sha256: item.sha256 });
  }
  return bindings;
}

export function parseFragranceManifest(raw: string): FragranceManifestParse {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, detail: "manifest is not valid JSON" };
  }
  if (!isRecord(parsed)) return { ok: false, detail: "manifest must be a JSON object" };
  const { profile, release, domainRelease, domainVersionScheme, directory, nativePin } = parsed;
  if (!isText(profile) || !isText(release) || !isText(domainRelease)) {
    return { ok: false, detail: "manifest must declare profile, release and domainRelease" };
  }
  if (!isText(domainVersionScheme) || !isText(directory)) {
    return { ok: false, detail: "manifest must declare domainVersionScheme and directory" };
  }
  if (!isRecord(nativePin) || !isText(nativePin.id) || !isText(nativePin.version)) {
    return { ok: false, detail: "manifest must declare nativePin {id, version}" };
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
  const bindings = artefacts(parsed.artefacts);
  if (bindings === null) {
    return { ok: false, detail: "manifest must declare artefacts [{path, sha256}]" };
  }
  return {
    ok: true,
    manifest: {
      profile,
      release,
      domainRelease,
      domainVersionScheme,
      directory,
      nativePin: { id: nativePin.id, version: nativePin.version },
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

/** Explicit release identity check: the manifest must describe exactly this release. */
export function checkFragranceManifest(
  manifest: FragranceReleaseManifest,
  expected: { readonly ref: string; readonly id: string; readonly version: string; readonly major: string },
): string | null {
  if (manifest.profile !== expected.id) return `declares profile ${manifest.profile}`;
  if (manifest.directory !== expected.major) return `declares directory ${manifest.directory}`;
  if (manifest.release !== expected.ref || manifest.domainRelease !== expected.version) {
    return `publishes ${manifest.release}, not ${expected.id}@${expected.version}`;
  }
  const namespaces = { term: FRAGRANCE_TERM_PREFIX, entity: FRAGRANCE_ENTITY_PREFIX, assertion: FRAGRANCE_ASSERTION_PREFIX };
  if (JSON.stringify(manifest.namespaces) !== JSON.stringify(namespaces)) return "declares unsupported namespaces";
  if (manifest.adapter.bundleFormat !== FRAGRANCE_BUNDLE_FORMAT) {
    return `declares adapter ${manifest.adapter.bundleFormat}`;
  }
  if (manifest.adapter.contextVersion !== FRAGRANCE_CONTEXT_VERSION) {
    return `declares context version ${manifest.adapter.contextVersion}`;
  }
  return null;
}
