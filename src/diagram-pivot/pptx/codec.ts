import { CODEC_PORT_CONTRACT } from "../codes.js";
import type { CodecDescriptor, ThemePin } from "../port.js";
import type { InflateRaw } from "../zip-read.js";
import { changes } from "./changes.js";
import { makeDeckRequest } from "./deck-request.js";
import { makeExtract, makeImportFile } from "./extract.js";
import { PPTX_STATE } from "./prior.js";
import { readVariantShapes, registry } from "./provider.js";
import type { Project } from "./read-custom.js";
import { makeEncode } from "./verify.js";

export const PPTX_ID = PPTX_STATE.codec;
export const PPTX_ONTOLOGY = Object.freeze(["R06", "R11", "R27"] as const);

// Candidate for the package G1–G3 gate. Registration is always explicit.
export const PPTX_DESCRIPTOR: CodecDescriptor = Object.freeze({
  id: PPTX_ID, name: "PowerPoint", version: PPTX_STATE.version, contract: CODEC_PORT_CONTRACT,
  directions: Object.freeze(["import", "export"] as const),
  needsShapes: true, pivot: "full", graphical: "unverified", repeats: false,
});

export const PPTX_THEME_PINS: readonly ThemePin[] = Object.freeze(registry.map(({ pin }) => {
  const { id, version, contentDigest } = pin;
  return Object.freeze({ id, version, contentDigest });
}));

/** Both directions verify against the same projection and sealed custom part reader. */
export function makePptx(project: Project) {
  const extract = makeExtract(project);
  const encode = makeEncode(extract, PPTX_DESCRIPTOR.pivot, "deck.pptx");
  return {
    exportDeck: makeDeckRequest(project, readVariantShapes, registry, encode),
    importer: (inflateRaw?: InflateRaw) => makeImportFile(extract, changes, inflateRaw),
  };
}
