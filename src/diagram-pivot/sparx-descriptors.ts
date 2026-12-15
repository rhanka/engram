// engram.sparx-bridge/0.1 — the oef and xmi codec descriptors (lot SH1).
// Registration stays an explicit call, as with carrier-json: importing this
// module registers nothing in the default registry. Both are file codecs, so
// neither declares a create capability (port.ts: absent for a file codec).
// Both declare repeats: each format draws one element more than once, and a
// repeat is refused only by a codec declaring false.
import { CODEC_PORT_CONTRACT } from "./codes.js";
import type { CodecDescriptor } from "./port.js";
import { registerDescriptors } from "./registry.js";
import type { CodecRegistry, RegistryResult } from "./registry.js";

// OEF 3.1 (archimate@2): bare-file full holds only on the declared subset of
// plan section OEF — rank 0 and deterministically derived identifiers. A
// request outside that subset is classified partial or refused per request
// (O3); this descriptor never widens that rule.
export const OEF_DESCRIPTOR: CodecDescriptor = Object.freeze({
  id: "oef", name: "Open Exchange Format", version: "0.1.0",
  contract: CODEC_PORT_CONTRACT, directions: Object.freeze(["import", "export"] as const),
  needsShapes: false, pivot: "full", graphical: "native", repeats: true,
});

// XMI 2.5.1 over UML 2.5.1: the fidelity class is none until the M7
// tool-written gate passes (plan section XMI), then partial. SH1 declares
// the intent only; no import or export exists yet for either profile.
export const XMI_DESCRIPTOR: CodecDescriptor = Object.freeze({
  id: "xmi", name: "XMI", version: "0.1.0",
  contract: CODEC_PORT_CONTRACT, directions: Object.freeze(["import", "export"] as const),
  needsShapes: false, pivot: "none", graphical: "native", repeats: true,
});

export const SPARX_DESCRIPTORS: readonly CodecDescriptor[] = Object.freeze([OEF_DESCRIPTOR, XMI_DESCRIPTOR]);

// Registers both sparx descriptors in `registry`, in list order; the first
// refusal stops registration and is returned closed.
export function registerSparxCodecs(registry: CodecRegistry): RegistryResult {
  return registerDescriptors(registry, SPARX_DESCRIPTORS);
}
