// Neutral ArchiMate M1 fixture corpus (EG0, finding N4).
// Separate manifest ref: the M1 pair must NOT enter LOT_CORPUS_FIXTURES,
// so engram:diagram-lot-corpus/1 and the four entries that cite it
// (generic@2, archimate@2, uml@2, diagram-presentation@1) stay
// byte-identical. Single source of truth: the JSON manifest is the only
// place that states the ref (it carries both the engram corpus shape
// {corpus, fixtures} and the DS M1.1 loader shape {fixture, profile,
// files}, so the three shipped files swap byte-for-byte into the DS
// synthetic stand-in). The ref below is derived from manifest.corpus the
// way src/bpmn-profile/bundle.ts:33 derives its corpusRef — never a
// duplicated literal — and the digest is the SHA-256 of the manifest's
// canonical bytes.
import { canonicalBytes, sha256Hex } from "./canonical.js";
import type { Digest } from "./types.js";
import manifest from "../../tests/fixtures/pinned-sources/archimate-m1/manifest.json" with {
  type: "json",
};

export interface ArchimateM1CorpusFixturePin {
  readonly path: string;
  readonly sha256: Digest;
}

export const ARCHIMATE_M1_CORPUS_REF = manifest.corpus as `engram:${string}`;
export const ARCHIMATE_M1_CORPUS_FIXTURES: readonly ArchimateM1CorpusFixturePin[] =
  manifest.fixtures;
export const ARCHIMATE_M1_CORPUS_DIGEST: Digest = sha256Hex(canonicalBytes(manifest));
