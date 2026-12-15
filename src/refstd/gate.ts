import { createHash } from "node:crypto";
import { canonicalizeJcs } from "../../engram-memory/dist/canonical-json.js";
import { closureOf, type ArtefactNodeInput, type ClosureContext, type ClosureNodeInput } from "./closure.js";
import { checkClaim, type CompatClaim, type CompatEvidence, type CompatSummary, type CompatTrust } from "./compat.js";
import { eligible, type EligibilityRequest, type ExposureLedger } from "./exposure.js";
import { acceptCoreElement, type AcceptanceInput } from "./lineage.js";
import { checkProvenance, type ProvenanceContext, type ProvenanceRecord } from "./provenance.js";
import { BINDINGS, verify, type ReceiptKind, type SignedReceipt } from "./receipt.js";
import { compareCodePoints } from "./record-path.js";
import { sameRecords } from "./rederive.js";
import { edTrustRoot, refuse, type Refusal } from "./signed.js";
import { checkStructSimilarity, type CoreStructElement, type SimStructLimits, type StructEdge } from "./sim-struct.js";
import { checkReceiptNoText, checkTextSimilarity, type SimTextLimits, type TextEntry } from "./sim-text.js";

export interface AdmissionInput {
  readonly root: string;
  readonly destination: "engine" | "catalogue";
  readonly nodes: readonly ClosureNodeInput[];
  readonly closure: ClosureContext;
  readonly claim: CompatClaim;
  readonly evidence: CompatEvidence;
  readonly trust: CompatTrust;
  readonly receipts: Readonly<Partial<Record<ReceiptKind, string>>>;
  readonly annexes: Readonly<Record<ReceiptKind, string>>;
  readonly provenance: { readonly records: readonly ProvenanceRecord[]; readonly context: ProvenanceContext };
  readonly exposure: { readonly requests: readonly EligibilityRequest[]; readonly ledger: ExposureLedger };
  readonly acceptance: readonly AcceptanceInput[];
  readonly similarity: {
    readonly text: { readonly core: readonly TextEntry[]; readonly reference: readonly TextEntry[]; readonly limits: SimTextLimits };
    readonly structure: { readonly core: readonly CoreStructElement[]; readonly edges: readonly StructEdge[]; readonly limits: SimStructLimits };
  };
  readonly secondExtraction: CompatEvidence["records"];
  /** Current engine source texts to check against the external IDs in the supplied manifest. */
  readonly engineSources: readonly { readonly path: string; readonly text: string }[];
}
export type AdmissionResult =
  | { readonly ok: true; readonly root: string; readonly compatibility: CompatSummary }
  | (Refusal & { readonly node?: string | null; readonly kind?: ReceiptKind });

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const digest = (value: unknown) => hash(canonicalizeJcs(value));
const malformed = () => refuse("refstd-gate-invalid", "admission inputs cannot be checked");
const kinds = Object.keys(BINDINGS) as ReceiptKind[];

/** Recomputes local evidence and verifies every receipt before returning an admission. */
export function admit(raw: AdmissionInput): AdmissionResult {
  try {
    const input = structuredClone(raw);
    const { claim, closure, nodes, provenance, exposure, similarity, evidence, trust } = input;
    if (input.destination === "catalogue") return refuse("refstd-gate-catalogue-pending", "catalogue admission requires G0 licence closure");
    if (input.destination !== "engine") return malformed();
    const closed = closureOf(input.root, nodes, closure);
    if (!closed.ok) return closed;
    const ownerKey = edTrustRoot(trust.ownerPublicKey)?.export({ format: "der", type: "spki" }).toString("base64");
    if (!ownerKey || closure.trustedIssuers.some((row) => row.kinds.includes("clearance") && row.key !== ownerKey))
      return refuse("refstd-gate-clearance-owner", "clearance trust must use the owner's key");
    const reachable = new Set(closed.nodes.map(({ id }) => id));
    const sorted = [...nodes].sort((a, b) => compareCodePoints(a.id, b.id));
    const artefacts = sorted.filter((node): node is ArtefactNodeInput => node.kind !== "source" && reachable.has(node.id));
    const root = artefacts.find((node) => node.id === input.root);
    if (!root || root.standard !== claim.standard || root.release !== claim.release || root.scope !== claim.scope
      || (root.kind === "claim" && root.contentDigest !== digest(claim))
      || (root.kind === "registry" && root.contentDigest !== claim.pins.registry)) {
      return refuse("refstd-gate-claim-mismatch", "claim does not name the admitted artefact");
    }
    const lists = artefacts.filter(({ kind }) => kind === "code-list").map(({ id, contentDigest }) => ({ id, contentDigest }));
    const scopedLists = sorted.filter((node): node is ArtefactNodeInput => node.kind === "code-list" && node.standard === claim.standard && node.release === claim.release && node.scope === claim.scope).map(({ id, contentDigest }) => ({ id, contentDigest }));
    const uncovered = root.kind === "registry" ? scopedLists.find(({ id }) => !closureOf(id, nodes, closure).ok) : undefined;
    if (((root.kind === "claim" && digest(lists) !== claim.pins["code-lists"]) || (root.kind === "registry" && digest(scopedLists) !== claim.pins["code-lists"]) || uncovered
      || (root.kind === "claim" && !artefacts.some(({ kind, contentDigest }) => kind === "registry" && contentDigest === claim.pins.registry))))
      return refuse("refstd-gate-claim-mismatch", "claim registry or code-list pins do not match its closure");
    const external = new Set(nodes.flatMap((node) => node.kind === "source" || node.kind === "core" ? [] : [node.standard]));
    if (input.engineSources.length === 0) return malformed();
    for (const { path, text } of input.engineSources) {
      if (typeof path !== "string" || !path || typeof text !== "string") return malformed();
      const id = text.match(/[A-Za-z0-9_.-]+/g)?.find((token) => external.has(token) || external.has(token.replace(/^\.+|\.+$/g, "")));
      if (id) return { ...refuse("refstd-gate-external-id", `engine source embeds external id ${id}`), node: path };
    }
    const requiredElements = [...(provenance.context.requiredElements ?? []), ...evidence.bridgeRows.map(({ id }) => id),
      ...similarity.structure.core.map(({ id }) => id)];
    const origin = checkProvenance(provenance.records, { ...provenance.context, requiredElements });
    if (origin.status === "refused") return refuse(origin.code, origin.message);
    for (const request of exposure.requests) {
      const result = eligible(request, exposure.ledger);
      if (result.status === "refused") return refuse(result.code, result.message);
    }
    const accepted = new Set<string>();
    for (const item of input.acceptance) {
      const result = acceptCoreElement(item);
      if (result.status === "refused") return refuse(result.code, result.message);
      accepted.add(item.lotDigest);
    }
    const unaccepted = artefacts.find(({ kind, contentDigest }) => kind === "core" && !accepted.has(contentDigest));
    if (unaccepted) return { ...refuse("refstd-gate-acceptance-missing", "core has no checked acceptance evidence"), node: unaccepted.id };
    const { text, structure } = similarity;
    const prose = checkTextSimilarity(text.core, text.reference, text.limits);
    if (!prose.ok) return refuse(prose.code, prose.message);
    const shape = checkStructSimilarity(structure.core, structure.edges, evidence.records, structure.limits);
    if (!shape.ok) return refuse(shape.code, shape.message);
    const rederived = sameRecords(evidence.records, input.secondExtraction);
    if (!rederived.ok) return refuse(rederived.code, rederived.message);
    const expectedInputs = {
      ...claim.pins, artefact: root.contentDigest, "source-manifest": closed.sourceManifestDigest,
      "sources-ledger": digest(sorted.filter((node) => node.kind === "source")), "closure-manifest": digest(artefacts),
      clearances: digest([...closure.clearances].sort()), provenance: digest(provenance),
      "exposure-ledger": digest(exposure.ledger.ledger), families: digest(exposure.ledger.families),
      "session-manifest": digest(exposure.requests.flatMap(({ session }) => session ? [session] : [])),
      limits: digest({ text: text.limits, structure: structure.limits }),
      "second-extraction": rederived.value.receipt.inputDigests.extractionB,
    };
    for (const kind of kinds) {
      const bytes = Object.hasOwn(input.receipts, kind) ? input.receipts[kind] : undefined;
      if (bytes === undefined) return { ...refuse("refstd-gate-receipt-missing", `missing ${kind} receipt`), kind };
      const result = verify(bytes, { ...trust, expectedInputs, expectedAnnexDigest: hash(input.annexes[kind]) });
      if (!result.ok) return { ...result, kind };
      const signed = JSON.parse(bytes) as SignedReceipt;
      if (result.kind !== kind || signed.result.verdict !== "pass")
        return { ...refuse("refstd-gate-receipt-refused", `expected a passing ${kind} receipt`), kind };
      const noText = checkReceiptNoText(signed, text.reference.map((entry) => entry.text));
      if (!noText.ok) return { ...refuse(noText.code, noText.message), kind };
    }
    const compatible = checkClaim(claim, evidence, trust);
    return compatible.ok ? { ok: true, root: input.root, compatibility: compatible.value } : compatible;
  } catch { return malformed(); }
}
