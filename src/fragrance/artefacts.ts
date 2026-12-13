import { isUtf8 } from "node:buffer";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { contextDigest } from "./context.js";
import type { FragranceArtefactBinding, FragranceArtefactPath } from "./manifest.js";
import type { FragranceReleaseRefusal } from "./release.js";

export function readFragranceFile(path: string):
  | { ok: true; bytes: Buffer }
  | { ok: false; missing: boolean; detail: string } {
  try {
    return { ok: true, bytes: readFileSync(path) };
  } catch (error) {
    const failure = error as NodeJS.ErrnoException;
    return { ok: false, missing: failure.code === "ENOENT", detail: `cannot read ${path}: ${failure.code ?? failure.message}` };
  }
}

export function readFragranceArtefacts(directory: string, bindings: readonly FragranceArtefactBinding[]):
  | { ok: true; artefacts: ReadonlyMap<FragranceArtefactPath, Buffer> }
  | FragranceReleaseRefusal {
  const artefacts = new Map<FragranceArtefactPath, Buffer>();
  for (const { path, sha256 } of bindings) {
    const read = readFragranceFile(join(directory, path));
    if (!read.ok) return { ok: false, refusal: "invalid_manifest", detail: read.detail };
    // The context verifier checks the raw bytes against its own manifest binding.
    if (path !== "context.jsonld") {
      const digest = contextDigest(read.bytes);
      if (digest !== sha256) {
        return { ok: false, refusal: "digest_mismatch", detail: `${path} digest ${digest} does not match the manifest ${sha256}` };
      }
    }
    if ((path === "profile.yaml" || path === "bundle.json") && !isUtf8(read.bytes)) {
      return { ok: false, refusal: "invalid_profile", detail: `${path}: invalid UTF-8` };
    }
    artefacts.set(path, read.bytes);
  }
  return { ok: true, artefacts };
}
