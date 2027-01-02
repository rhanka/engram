// D1 — the BPMN semantic XML reader (semver note r2 §3 "BPMN (§6)", §6 row D1): a namespace-aware parse,
// the pinned `bpmn@2` descriptor bound to its bytes, NX-1..NX-4 then N-1..N-7, typed references, closed
// refusals and never a throw. DI is refused on purpose (the E lots admit it); only the pinned declarations
// and the `xsi:type` naming an element's own type survive NX, so S-3 refuses every other attribute, exactly
// as NX-1 and NX-4 require.
import { readXml, type XmlElement } from "../diagram-pivot/xml-read.js";
import { loadBpmnDescriptor } from "./descriptor.js";
import { completeDescriptorDefaults } from "./xml-defaults.js";
import { normalizeXmlTree } from "./nx.js";
import { getTreeIndex } from "./tree-index.js";
import { validateBpmnTree } from "./tree-normal-form.js";
import { buildBpmnTree } from "./xml-build.js";
import { PINNED_DESCRIPTOR_SHA256, hasPinnedIdentity, isPinnedBytesImage } from "./xml-pinned.js";
import { referenceTypeMismatch } from "./xml-refs.js";
import { BPMN_PROFILE_ID, BPMN_PROFILE_ID_0_3_0 } from "./pins-constants.js";
import { Refusal, stop, type BpmnXmlReadOptions, type BpmnXmlReadResult } from "./xml-refusal.js";

export type { BpmnXmlReadOptions, BpmnXmlReadResult, BpmnXmlRefusalCode } from "./xml-refusal.js";

function readBpmnCore(load: () => XmlElement, options?: BpmnXmlReadOptions): BpmnXmlReadResult {
  try {
    const profileId = options?.profileId === undefined ? BPMN_PROFILE_ID : options.profileId;
    if (profileId !== BPMN_PROFILE_ID && profileId !== BPMN_PROFILE_ID_0_3_0) {
      stop("descriptor-mismatch", "$", "unknown BPMN profile");
    }
    const suppliedDescriptor = options?.descriptor, descriptorBytes = options?.descriptorBytes, sha256Hex = options?.sha256Hex;
    const descriptor = suppliedDescriptor ?? loadBpmnDescriptor();
    if (!hasPinnedIdentity(descriptor)) stop("descriptor-mismatch", "$", `the reader admits the pinned ${profileId} descriptor only`);
    const supplied = suppliedDescriptor !== undefined || descriptorBytes !== undefined;
    if (supplied && sha256Hex?.(descriptorBytes ?? "") !== PINNED_DESCRIPTOR_SHA256) {
      stop("descriptor-digest-mismatch", "$", "a supplied descriptor must carry its pinned bytes");
    }
    if (supplied && !isPinnedBytesImage(descriptor, descriptorBytes ?? "")) {
      stop("descriptor-mismatch", "$", "a supplied descriptor must be the image of its pinned bytes");
    }
    const index = getTreeIndex({ profileId }), tree = normalizeXmlTree(buildBpmnTree(load(), descriptor.uri, index)) as Record<string, unknown>;
    if (options?.completeDefaults === true) completeDescriptorDefaults(tree, index);
    const mismatch = referenceTypeMismatch(tree, index);
    if (mismatch !== undefined) stop("reference-type-mismatch", mismatch.path, mismatch.message);
    const [finding] = validateBpmnTree(tree, { index }).findings;
    return finding === undefined ? { ok: true, tree } : { ok: false, code: "invalid-tree", path: finding.path, message: finding.message, rule: finding.code };
  } catch (error) {
    // Classification itself is guarded: an untrusted throw may not carry a usable prototype chain.
    try { if (error instanceof Refusal) return error.result; } catch { /* fall through to the closed refusal */ }
    return { ok: false, code: "internal-error", path: "$", message: "unexpected BPMN XML reader failure" };
  }
}

/** Reads an already-parsed BPMN Definitions element; the DI reader strips its root DI declarations first. */
export function readBpmnXmlElement(root: XmlElement, options?: BpmnXmlReadOptions): BpmnXmlReadResult {
  return readBpmnCore(() => root, options);
}

/** Reads BPMN semantic XML into the normalized tree that the profile tables, M-A and the lowerer consume. */
export function readBpmnXml(bytes: Uint8Array, options?: BpmnXmlReadOptions): BpmnXmlReadResult {
  return readBpmnCore(() => {
    const parsed = readXml(bytes);
    if (parsed.status === "refused") {
      const first = parsed.diagnostics[0]!;
      stop(first.code === "codec-read-forbidden" ? "external-entity" : "malformed-xml", first.path ?? "xml", first.message);
    }
    return parsed.root;
  }, options);
}
