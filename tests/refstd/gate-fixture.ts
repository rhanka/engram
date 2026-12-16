import { createHash, generateKeyPairSync } from "node:crypto";
import { canonicalizeJcs as jcs } from "../../src/refstd/signed.js";
import { ACTS_BY_KIND, CLEARANCE_FORMAT, computeSourceManifest, type ArtefactNodeInput, type ClosureNodeInput } from "../../src/refstd/closure.js";
import { CLAIM_ROLES, COMPAT_FORMAT } from "../../src/refstd/compat.js";
import type { AdmissionInput } from "../../src/refstd/gate.js";
import { fakeOracle } from "../../src/refstd/oracle.js";
import { BINDINGS, RECEIPT_FORMAT, requiredRoles, sign, signRatification, type ReceiptKind } from "../../src/refstd/receipt.js";
import { recordDigest } from "../../src/refstd/record.js";
import { signMessage } from "../../src/refstd/signed.js";

export const hash = (text: string) => createHash("sha256").update(text).digest("hex");
export const digest = (value: unknown) => hash(jcs(value));
const owner = generateKeyPairSync("ed25519");
const pub = owner.publicKey.export({ format: "der", type: "spki" }).toString("base64");
export const kinds = Object.keys(BINDINGS) as ReceiptKind[];
const verifier = { name: "verify-a", version: "1", package_digest: hash("package"), configuration_digest: hash("configuration") };
const issuersCsv = `issuer,key,kinds\nowner-a,${pub},${kinds.join(";")}\n`;
const verifiersCsv = ["kind,name,version,package_digest,configuration_digest",
  ...kinds.map((kind) => `${kind},${verifier.name},1,${verifier.package_digest},${verifier.configuration_digest}`)].join("\n") + "\n";
const unwrap = <T>(result: { ok: true; value: T } | { ok: false }): T => {
  if (!result.ok) throw new Error("Fixture rejected");
  return result.value;
};
const trust = {
  issuersCsv, verifiersCsv, ownerPublicKey: owner.publicKey, oracleFamily: "family-x", oraclePublicKey: owner.publicKey,
  ratifications: [jcs(unwrap(signRatification("issuers", hash(issuersCsv), owner.privateKey))),
    jcs(unwrap(signRatification("verifiers", hash(verifiersCsv), owner.privateKey)))],
};
export const identity = { standard: "std-a", release: "rel-1", scope: "family-x" };
const basePins = Object.fromEntries(CLAIM_ROLES.map((role) => [role, hash(role)])) as Record<string, string>;
const listPin = { id: "list-a", contentDigest: hash("list-a") };
const recordPin = unwrap(recordDigest([]));
const bound = 1;
const criteria = 0;
const corpusXml = "<a>1</a>";
const mutationXml = "<a>2</a>";
const oracle = fakeOracle({ validator: "validator-a", privateKey: owner.privateKey, rules: [{ candidate: corpusXml, verdict: "valid" }, { candidate: mutationXml, verdict: "invalid" }] });
const verdictOf = (candidate: string): string => (oracle.check({ family: identity.scope, candidate, pin: recordPin }) as { readonly receipt: string }).receipt;
const corpus = [{ xml: corpusXml, receipt: verdictOf(corpusXml) }];
const mutations = [{ xml: mutationXml, receipt: verdictOf(mutationXml) }];
export const scopedPins: AdmissionInput["claim"]["pins"] = { ...basePins, "code-lists": digest([listPin]),
  bridge: digest({ standard: identity.standard, release: identity.release, rows: [] }),
  "schema-closure": recordPin, corpus: digest({ bound, criteria, corpus }), mutations: digest(mutations) };
const claim: AdmissionInput["claim"] = { format: COMPAT_FORMAT, ...identity, pins: scopedPins };
export const source: ClosureNodeInput = {
  id: "source-a", kind: "source", locator: "https://example.invalid/a", sha256: hash("source-a"),
  access: "anonymous", termsDigest: hash("terms"), licence: "lic-a",
  hold: "tenant", holdDecider: "owner-a", holdBasis: "unknown", process: "tenant",
  processDecider: "owner-a", publish: "yes", publishDecider: "owner-a",
};
export const registry: ArtefactNodeInput = { id: "registry-a", kind: "registry", ...identity, contentDigest: scopedPins.registry, deps: [source.id] };
export const list: ArtefactNodeInput = { ...listPin, kind: "code-list", ...identity, deps: [source.id] };
export const claimNode: ArtefactNodeInput = {
  id: "claim-a", kind: "claim", ...identity, contentDigest: digest(claim), deps: [registry.id, list.id],
};
export const nodes = [claimNode, list, registry, source];
const licences = ["lic-a"];
const jurisdictions = ["jur-a"];
export function clearance(node: ArtefactNodeInput, opinion = true, nodeSet: readonly ClosureNodeInput[] = nodes) {
  const manifest = computeSourceManifest(node.id, nodeSet, licences);
  if (!manifest.ok || node.kind === "core") throw new Error("Fixture closure refused");
  const unsigned = {
    format: CLEARANCE_FORMAT, kind: node.kind, artefact: node.id, ...identity,
    content_digest: node.contentDigest, source_manifest_digest: manifest.digest,
    acts: ACTS_BY_KIND[node.kind], jurisdictions, counsel: "counsel-a", valid_until: "2030-01-01",
    issuer: "owner-a", publish: manifest.sources.map(({ sha256, termsDigest }) => ({ source: sha256, terms_digest: termsDigest })),
    ...(opinion ? { opinion_digest: hash("opinion") } : {}),
  };
  const signed = signMessage(CLEARANCE_FORMAT, unsigned, owner.privateKey);
  if (!signed.ok) throw new Error("Fixture clearance refused");
  return jcs({ ...unsigned, signature: signed.signature });
}
export function fixture({
  root = claimNode, clearances = [clearance(registry), clearance(list), clearance(claimNode)], nodeSet = nodes,
}: { root?: ArtefactNodeInput; clearances?: string[]; nodeSet?: readonly ClosureNodeInput[] } = {}): AdmissionInput {
  const manifest = computeSourceManifest(root.id, nodeSet, licences);
  if (!manifest.ok) throw new Error("Fixture manifest refused");
  const provenance = { records: [], context: { lineages: [], sourceLedger: [] } };
  const exposure = { requests: [], ledger: { families: [], ledger: [], sources: [] } };
  const similarity = {
    text: { core: [], reference: [], limits: { maxWordRun: 3 } },
    structure: { core: [], edges: [], limits: { maxRareTokenOverlap: 0, maxEdgeOverlap: 0 } },
  };
  const secondExtraction: AdmissionInput["secondExtraction"] = [];
  const second = recordDigest(secondExtraction);
  if (!second.ok) throw new Error("Fixture records refused");
  const inputs: Record<string, string> = {
    ...scopedPins, artefact: root.contentDigest, "sources-ledger": digest(nodeSet.filter(({ kind }) => kind === "source")), "source-manifest": manifest.digest,
    "closure-manifest": digest(root === registry ? [registry] : [claimNode, list, registry]),
    clearances: digest([...clearances].sort()), provenance: digest(provenance), "exposure-ledger": digest(exposure.ledger.ledger),
    families: digest(exposure.ledger.families), "session-manifest": digest([]),
    limits: digest({ text: similarity.text.limits, structure: similarity.structure.limits }), "second-extraction": second.value,
  };
  const annexes = Object.fromEntries(kinds.map((kind) => [kind, `annex-${kind}`])) as Record<ReceiptKind, string>;
  const receipts = Object.fromEntries(kinds.map((kind) => [kind, receipt(kind, inputs, annexes[kind])]));
  return {
    root: root.id, nodes: nodeSet, destination: "engine", claim, trust, receipts, annexes, provenance, exposure,
    acceptance: [], similarity, secondExtraction,
    closure: { allowlistedLicences: licences, clearances, trustedIssuers: [{ issuer: "owner-a", key: pub, kinds: ["clearance"] }], requiredJurisdictions: jurisdictions, now: "2026-01-01" },
    evidence: { current: scopedPins, records: [], bridgeRows: [], carried: [], corpus, mutations, wording: [], bound, criteria },
    engineSources: [{ path: "engine.ts", text: "export const codec = 'xml';" }],
  };
}
export function receipt(kind: ReceiptKind, inputs: Record<string, string>, annex: string, verdict: "pass" | "fail" = "pass") {
  return jcs(unwrap(sign({
    format: RECEIPT_FORMAT, kind, issuer: "owner-a", verifier,
    inputs: requiredRoles(kind).map((role) => ({ role, digest: inputs[role] })),
    result: { verdict, counts: {} }, annex_digest: hash(annex),
  }, owner.privateKey)));
}
