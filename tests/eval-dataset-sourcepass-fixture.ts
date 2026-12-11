// Shared fixtures for the L11a2 source-pass tests: a block that parses, its replay binding, the
// manifest seal that carries a pass list, and the exact error-code extractor NOTE D-L11b §5 asks
// for (`code`, not the message). Helper module, not a test file.
import { parseDatasetManifest, parseGoldProvenance } from "../src/eval/dataset.js";
import type { DatasetManifest, GoldProvenance, SourcePassBlock } from "../src/eval/dataset.js";
import { digest, fixture, seal } from "./eval-dataset-fixture.js";

export type Rec = Record<string, unknown>;
export interface Refusal {
  readonly code: string;
  readonly message: string;
}

export function identity(over: Rec = {}): Rec {
  return Object.assign({ model: "arbiter-model", modelVersion: "2", effort: "max" }, over);
}

export function replay(over: Rec = {}): Rec {
  const base: Rec = {
    predecessorDatasetDigest: digest("1"),
    successorCardDigest: digest("2"),
    selectionRuleDigest: digest("3"),
  };
  return Object.assign(base, over);
}

export function passBlock(over: Rec = {}): Rec {
  const base: Rec = {
    arbitration: { arbiterIdentity: identity(), disagreementTotal: 1 },
    passItemsDigest: digest("a"),
    disagreementItemsDigest: digest("b"),
    sourcePassManifestDigest: digest("7"),
  };
  return Object.assign(base, over);
}

export function gold(sourcePasses: unknown): Rec {
  return { sourcePasses };
}

export function parseGold(value: unknown): GoldProvenance {
  return parseGoldProvenance(value);
}

export function withBlocks(sourcePasses: Rec[]) {
  return seal({ ...fixture(), goldProvenance: { sourcePasses: sourcePasses as unknown as SourcePassBlock[] } });
}

export function parseBlocks(sourcePasses: Rec[]): () => DatasetManifest {
  return () => parseDatasetManifest(withBlocks(sourcePasses));
}

export function refusalOf(fn: () => unknown): Refusal {
  try {
    fn();
  } catch (error) {
    const failure = error as { code?: string; message?: string };
    return { code: String(failure.code), message: String(failure.message) };
  }
  return { code: "no-throw", message: "" };
}

export function codeOf(fn: () => unknown): string {
  return refusalOf(fn).code;
}
