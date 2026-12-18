import { LinkedRefusal } from "../retrieval/linked/refusal.js";
import type { CoreDigests } from "./mirror.js";

// Use only Core's primitives. Ingress checks (including duplicate JSON keys and
// bounded counters) precede this step. Preserve the exact accepted wire text.
export function studioIdentity({ canonicalBytes, sha256Hex }: CoreDigests) {
  function digest(value: unknown) {
    let text: string;
    try { text = canonicalBytes(value); }
    catch { throw new LinkedRefusal("invalid_input"); }
    return sha256Hex(text);
  }
  return {
    digest,
    wireDigest: (method: string, text: string) => digest([method, sha256Hex(text)]),
    scene(datasetId: string, modelId: string) {
      const documentId = "document:studio-" + digest([datasetId, modelId]);
      return { documentId, viewId: "view:scene-" + digest([documentId, "instance", 1]) };
    },
  };
}
