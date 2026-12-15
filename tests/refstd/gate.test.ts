import { createHash, generateKeyPairSync } from "node:crypto";
import { expect, it } from "vitest";
import { canonicalizeJcs as jcs } from "../../engram-memory/canonical-json.js";
import { ACTS_BY_KIND, CLEARANCE_FORMAT, computeSourceManifest, type ArtefactNodeInput, type ClosureNodeInput } from "../../src/refstd/closure.js";
import { CLAIM_ROLES, COMPAT_FORMAT } from "../../src/refstd/compat.js";
import { admit, type AdmissionInput } from "../../src/refstd/gate.js";
import { BINDINGS, RECEIPT_FORMAT, requiredRoles, sign, signRatification, type ReceiptKind } from "../../src/refstd/receipt.js";
import { recordDigest } from "../../src/refstd/record.js";
import { signMessage } from "../../src/refstd/signed.js";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const digest = (value: unknown) => hash(jcs(value));
const owner = generateKeyPairSync("ed25519");
const pub = owner.publicKey.export({ format: "der", type: "spki" }).toString("base64");
const kinds = Object.keys(BINDINGS) as ReceiptKind[];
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
const identity = { standard: "std-a", release: "rel-1", scope: "family-x" };
const pins = Object.fromEntries(CLAIM_ROLES.map((role) => [role, hash(role)])) as AdmissionInput["claim"]["pins"];
const listPin = { id: "list-a", contentDigest: hash("list-a") };
const scopedPins = { ...pins, "code-lists": digest([listPin]) };
const claim: AdmissionInput["claim"] = { format: COMPAT_FORMAT, ...identity, pins: scopedPins };
const source: ClosureNodeInput = {
  id: "source-a", kind: "source", locator: "https://example.invalid/a", sha256: hash("source-a"),
  access: "anonymous", termsDigest: hash("terms"), licence: "lic-a",
  hold: "tenant", holdDecider: "owner-a", holdBasis: "unknown", process: "tenant",
  processDecider: "owner-a", publish: "yes", publishDecider: "owner-a",
};
const registry: ArtefactNodeInput = { id: "registry-a", kind: "registry", ...identity, contentDigest: pins.registry, deps: [source.id] };
const list: ArtefactNodeInput = { ...listPin, kind: "code-list", ...identity, deps: [source.id] };
const claimNode: ArtefactNodeInput = {
  id: "claim-a", kind: "claim", ...identity, contentDigest: digest(claim), deps: [registry.id, list.id],
};
const nodes = [claimNode, list, registry, source];
const licences = ["lic-a"];
const jurisdictions = ["jur-a"];
function clearance(node: ArtefactNodeInput, opinion = true) {
  const manifest = computeSourceManifest(node.id, nodes, licences);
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
function fixture({
  root = claimNode, clearances = [clearance(registry), clearance(list), clearance(claimNode)],
}: { root?: ArtefactNodeInput; clearances?: string[] } = {}): AdmissionInput {
  const manifest = computeSourceManifest(root.id, nodes, licences);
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
    ...scopedPins, artefact: root.contentDigest, "sources-ledger": digest([source]), "source-manifest": manifest.digest,
    "closure-manifest": digest(root === registry ? [registry] : [claimNode, list, registry]),
    clearances: digest([...clearances].sort()), provenance: digest(provenance), "exposure-ledger": digest(exposure.ledger.ledger),
    families: digest(exposure.ledger.families), "session-manifest": digest([]),
    limits: digest({ text: similarity.text.limits, structure: similarity.structure.limits }), "second-extraction": second.value,
  };
  const annexes = Object.fromEntries(kinds.map((kind) => [kind, `annex-${kind}`])) as Record<ReceiptKind, string>;
  const receipts = Object.fromEntries(kinds.map((kind) => [kind, receipt(kind, inputs, annexes[kind])]));
  return {
    root: root.id, nodes, destination: "engine", claim, trust, receipts, annexes, provenance, exposure,
    acceptance: [], similarity, secondExtraction,
    closure: { allowlistedLicences: licences, clearances, trustedIssuers: [{ issuer: "owner-a", key: pub, kinds: ["clearance"] }], requiredJurisdictions: jurisdictions, now: "2026-01-01" },
    evidence: { current: scopedPins, records: [], bridgeRows: [], carried: [], corpus: [], mutations: [], wording: [], bound: 1, criteria: 0 },
    engineSources: [{ path: "engine.ts", text: "export const codec = 'xml';" }],
  };
}
function receipt(kind: ReceiptKind, inputs: Record<string, string>, annex: string, verdict: "pass" | "fail" = "pass") {
  return jcs(unwrap(sign({
    format: RECEIPT_FORMAT, kind, issuer: "owner-a", verifier,
    inputs: requiredRoles(kind).map((role) => ({ role, digest: inputs[role] })),
    result: { verdict, counts: {} }, annex_digest: hash(annex),
  }, owner.privateKey)));
}

it.each(kinds)("refuses a missing %s receipt", (kind) => {
  const input = fixture();
  const receipts = { ...input.receipts };
  delete receipts[kind];
  expect(admit({ ...input, receipts })).toMatchObject({ ok: false, code: "refstd-gate-receipt-missing", kind });
});
it("refuses a clearance signed without an opinion digest", () => {
  const input = fixture({ root: registry, clearances: [clearance(registry, false)] });
  expect(admit(input)).toMatchObject({ ok: false, code: "refstd-closure-refused", node: registry.id });
});
it("refuses an uncleared code list even with a cleared registry and claim", () => {
  const input = fixture({ clearances: [clearance(registry), clearance(claimNode)] });
  expect(admit(input)).toMatchObject({ ok: false, code: "refstd-closure-refused", node: list.id });
});
it("refuses a signed receipt for a former source-manifest digest", () => {
  const input = fixture();
  const stale = receipt("L1", { artefact: claimNode.contentDigest, "sources-ledger": digest([source]), "source-manifest": hash("former") }, input.annexes.L1);
  expect(admit({ ...input, receipts: { ...input.receipts, L1: stale } })).toMatchObject({ ok: false, code: "refstd-receipt-input-mismatch", kind: "L1" });
});
it("refuses an external standard id embedded in engine sources", () => {
  const engineSources = [{ path: "engine.ts", text: `const standard = "${identity.standard}";` }];
  expect(admit({ ...fixture(), engineSources })).toMatchObject({ ok: false, code: "refstd-gate-external-id", node: "engine.ts" });
});
it("refuses a registry record with process permission alone", () => {
  const input = fixture({ root: registry, clearances: [] });
  expect(admit({ ...input, nodes: nodes.map((node) => node.kind === "source" ? { ...node, publish: "no" } : node) }))
    .toMatchObject({ ok: false, code: "refstd-closure-refused", node: registry.id });
});

it("admits a complete signed claim and its cleared registry", () => {
  expect(admit(fixture())).toMatchObject({ ok: true, root: claimNode.id });
  expect(admit(fixture({ root: registry }))).toMatchObject({ ok: true, root: registry.id });
});
it("refuses a claim that leaves a pinned code list outside its closure", () => {
  const input = fixture();
  const reduced = { ...claimNode, deps: [registry.id] };
  expect(admit({ ...input, nodes: [reduced, list, registry, source] }))
    .toMatchObject({ ok: false, code: "refstd-gate-claim-mismatch" });
});
it("refuses a signed negative verdict", () => {
  const input = fixture();
  const negative = receipt("G1", scopedPins, input.annexes.G1, "fail");
  expect(admit({ ...input, receipts: { ...input.receipts, G1: negative } }))
    .toMatchObject({ ok: false, code: "refstd-gate-receipt-refused", kind: "G1" });
});
it("returns a closed result on hostile input", () => {
  expect(admit(new Proxy(fixture(), {}))).toMatchObject({ ok: false, code: "refstd-gate-invalid" });
});
it("holds catalogue admission pending G0 licence closure", () => {
  expect(admit({ ...fixture(), destination: "catalogue" })).toMatchObject({ ok: false, code: "refstd-gate-catalogue-pending" });
});
