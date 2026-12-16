// engram.drawio/0.1.0 — the draw.io codec descriptor (lot C1, r5 §4.1).
// Class `full`: carrier, ranks and ledger ride in the file, in the metadata
// node of the `<mxfile>`; G1 to G3 fix the pivot class. Graphical stays
// `unverified` until a G4 build-time record exists (r4 §7.4).
import type { PivotCarrier } from "../carrier.js";
import { CODEC_PORT_CONTRACT } from "../codes.js";
import type { Observation } from "../observation.js";
import type { CodecDescriptor, Diags } from "../port.js";
import type { InflateRaw } from "../zip-read.js";

export const DRAWIO_FORMAT = "engram.drawio/0.1.0" as const;
export const DRAWIO_ID = "drawio" as const;
/** The metadata node holding the sealed carrier, a child of `<mxfile>`. */
export const DRAWIO_CARRIER_NODE = "engram-carrier" as const;
/** Per-cell attributes: the occurrence key, its record ref, its written id. */
export const DRAWIO_KEY_ATTRIBUTE = "engram-key" as const;
export const DRAWIO_REF_ATTRIBUTE = "engram-ref" as const;
export const DRAWIO_TAG_ATTRIBUTE = "engram-tag" as const;

export const DRAWIO_DESCRIPTOR: CodecDescriptor = Object.freeze({
  id: DRAWIO_ID, name: "draw.io", version: "0.1.0",
  contract: CODEC_PORT_CONTRACT, directions: Object.freeze(["import", "export"] as const),
  needsShapes: false, pivot: "full", graphical: "unverified", repeats: false,
});
/** The `R` ids this codec proves: a drawn record's label (R06), record
 * identity stable across the round trip (R11), canonical file bytes (R27). */
export const DRAWIO_ONTOLOGY: readonly string[] = Object.freeze(["R06", "R11", "R27"]);

export interface DrawioReadOptions {
  /** The host's raw-inflate port; a deflated diagram needs it (zip pattern). */
  readonly inflateRaw?: InflateRaw;
}

export type DrawioExtract =
  | { readonly status: "ok"; readonly sectionId: string; readonly carrier: PivotCarrier; readonly observation: Observation; readonly cellKeys: readonly string[] }
  | { readonly status: "refused" | "unverified"; readonly diagnostics: Diags };
export type DrawioFailedExtract = Extract<DrawioExtract, { readonly status: "refused" | "unverified" }>;
export type { InflateRaw };
