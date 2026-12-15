import { createHash, generateKeyPairSync, sign as edSign, type KeyObject } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalizeJcs } from "../../engram-memory/canonical-json.js";
import { ACTS_BY_KIND, CLEARANCE_FORMAT, checkClearance, closureOf, computeSourceManifest, type ClosureContext, type ClosureNodeInput } from "../../src/refstd/closure.js";
import { sourceManifestLine, type SourceRecord } from "../../src/refstd/sources.js";
type AnyNode = Record<string, any>;
const dg = (s: string): string => createHash("sha256").update(s).digest("hex");
const LICENCES = ["lic-a"], JURS = ["jur-a", "jur-b"], NOW = "2026-01-01", TERMS = dg("terms-1"), TERMS2 = dg("terms-2");
const iss = generateKeyPairSync("ed25519"), rogue = generateKeyPairSync("ed25519");
const PUB = iss.publicKey.export({ format: "der", type: "spki" }).toString("base64");
const TRUSTED = [{ issuer: "issuer-a", key: PUB, kinds: ["clearance"] }];
const srcNode = (id: string, over: AnyNode = {}): AnyNode => ({ id, kind: "source", locator: `https://example.invalid/${id}`, sha256: dg("sha-" + id), access: "anonymous", termsDigest: TERMS, hold: "tenant", holdDecider: "owner-1", process: "tenant", processDecider: "owner-1", publish: "no", ...over });
const artNode = (id: string, kind: string, deps: string[], over: AnyNode = {}): AnyNode => ({ id, kind, standard: "std-alpha", release: "rel-1", scope: "scope-a", contentDigest: dg("content-" + id), deps, ...over });
function coreNode(over: AnyNode = {}): AnyNode { const cd = dg("content-core-1"); return { id: "core-1", kind: "core", standard: "core-std", release: "rel-1", scope: "scope-a", contentDigest: cd, deps: [], acceptanceDigest: cd, ...over }; }
const baseNodes = (): ClosureNodeInput[] => [srcNode("src-1", { licence: "lic-a", publish: "yes", publishDecider: "owner-1", holdBasis: "unknown" }), srcNode("src-2", { licence: "lic-a", publish: "yes", publishDecider: "owner-1", holdBasis: "unknown" }), artNode("reg-1", "registry", ["src-1"]), artNode("code-1", "code-list", ["src-2"]), coreNode(), artNode("bridge-1", "bridge", ["reg-1", "code-1", "core-1"])] as ClosureNodeInput[];
const replaceNode = (nodes: ClosureNodeInput[], id: string, over: AnyNode): ClosureNodeInput[] => nodes.map((n) => (n.id === id ? ({ ...(n as AnyNode), ...over } as ClosureNodeInput) : n));
function forge(unsigned: Record<string, unknown>, key: KeyObject = iss.privateKey): string { const body = canonicalizeJcs(unsigned); const signature = edSign(null, Buffer.from(`${CLEARANCE_FORMAT}\n${body}`, "utf8"), key).toString("base64"); return canonicalizeJcs({ ...unsigned, signature }); }
function clearanceFor(node: AnyNode, nodes: ClosureNodeInput[], over: AnyNode = {}): string {
  const man = computeSourceManifest(node.id, nodes, LICENCES); if (!man.ok) throw new Error("manifest refused: " + man.reason);
  let grants = man.sources.map((s) => ({ source: s.sha256, terms_digest: s.termsDigest }));
  if (over.grantSources) grants = grants.filter((g) => over.grantSources.includes(g.source));
  if (over.grantTerms) grants = grants.map((g) => (over.grantTerms[g.source] ? { ...g, terms_digest: over.grantTerms[g.source] } : g));
  if (over.extraGrant) grants = [...grants, over.extraGrant]; if (over.grants) grants = over.grants;
  grants = [...grants].sort((a, b) => (a.source < b.source ? -1 : 1)); if (over.reverseGrants) grants.reverse();
  return forge({ format: CLEARANCE_FORMAT, kind: over.kind ?? node.kind, artefact: over.artefact ?? node.id, standard: over.standard ?? node.standard, release: over.release ?? node.release, scope: over.scope ?? node.scope, content_digest: over.content_digest ?? node.contentDigest, source_manifest_digest: over.source_manifest_digest ?? man.digest, acts: over.acts ?? [...ACTS_BY_KIND[node.kind as keyof typeof ACTS_BY_KIND]], jurisdictions: over.jurisdictions ?? [...JURS], counsel: "counsel-a", opinion_digest: dg("opinion-a"), valid_until: over.valid_until ?? "2030-01-01", issuer: over.issuer ?? "issuer-a", publish: grants }, over.key);
}
const clearancesFor = (nodes: ClosureNodeInput[], overById: Record<string, AnyNode> = {}): string[] => nodes.filter((n) => n.kind !== "core" && n.kind !== "source").map((n) => clearanceFor(n as AnyNode, nodes, overById[n.id] ?? {}));
const ctxWith = (clearances: string[], over: Partial<ClosureContext> = {}): ClosureContext => ({ allowlistedLicences: LICENCES, clearances, trustedIssuers: TRUSTED, requiredJurisdictions: JURS, now: NOW, ...over });
const run = (nodes: ClosureNodeInput[], clearances: string[], over: Partial<ClosureContext> = {}) => closureOf("bridge-1", nodes, ctxWith(clearances, over));
const expectRefused = (res: ReturnType<typeof closureOf>, node: string): void => { expect(res).toMatchObject({ ok: false, code: "refstd-closure-refused", node }); };
describe("N0 closure: admission", () => {
  it("admits a bridge when registry, code list and bridge are cleared and core is accepted", () => {
    const nodes = baseNodes(), res = run(nodes, clearancesFor(nodes)); expect(res.ok).toBe(true); if (!res.ok) return;
    expect(res.nodes.map((n) => n.id)).toEqual(["bridge-1", "code-1", "core-1", "reg-1", "src-1", "src-2"]);
    expect(res.nodes.find((n) => n.id === "bridge-1")).toMatchObject({ open: false, via: "clearance" });
    expect(res.nodes.find((n) => n.id === "src-1")).toMatchObject({ open: false, via: "granted" });
    const lines = nodes.filter((n) => n.kind === "source").map((n) => sourceManifestLine(n as unknown as SourceRecord)).sort();
    expect(res.sourceManifestDigest).toBe(createHash("sha256").update(lines.join("\n") + "\n").digest("hex"));
  });
  it("admits an open chain without clearances when the source is open and core is accepted", () => {
    const nodes = [srcNode("src-1", { licence: "lic-a", publish: "yes", publishDecider: "owner-1", hold: "forge", process: "forge" }), artNode("reg-1", "registry", ["src-1"]), coreNode(), artNode("bridge-1", "bridge", ["reg-1", "core-1"])] as ClosureNodeInput[];
    const res = run(nodes, []); expect(res.ok).toBe(true); if (res.ok) expect(res.nodes.find((n) => n.id === "bridge-1")).toMatchObject({ open: true, via: "open" });
  });
  it("refuses a listed licence with ledger publish = no even when every clearance grants it", () => {
    const nodes = replaceNode(baseNodes(), "src-1", { licence: "lic-a", publish: "no" }), res = run(nodes, clearancesFor(nodes));
    expectRefused(res, "src-1"); if (!res.ok) expect(res.reason).toMatch(/publish/);
  });
});
describe("N0 closure: clearance identity and expiry", () => {
  it("refuses a clearance signed for another bridge sharing the six identity fields", () => {
    const nodes = [...baseNodes(), artNode("bridge-2", "bridge", ["reg-1", "code-1", "core-1"], { contentDigest: dg("content-bridge-1") })] as ClosureNodeInput[];
    const [regC, codeC, bridgeC, bridge2C] = clearancesFor(nodes);
    expectRefused(run(nodes, [regC!, codeC!, bridge2C!]), "bridge-1"); expect(run(nodes, [regC!, codeC!, bridgeC!, bridge2C!]).ok).toBe(true);
  });
  it("refuses a registry clearance used for its bridge, another release, scope or content", () => {
    const nodes = baseNodes(), good = clearancesFor(nodes), bridge = nodes.find((n) => n.id === "bridge-1") as AnyNode;
    expectRefused(run(nodes, [good[0]!, good[1]!, good[0]!]), "bridge-1");
    for (const over of [{ release: "rel-2" }, { scope: "scope-b" }, { content_digest: dg("content-other") }, { kind: "registry", acts: ["A1", "A2", "A3"] }]) expectRefused(run(nodes, [good[0]!, good[1]!, clearanceFor(bridge, nodes, over)]), "bridge-1");
  });
  it("refuses valid_until passed and admits on valid_until itself", () => {
    const nodes = baseNodes(), good = clearancesFor(nodes), bridge = nodes.find((n) => n.id === "bridge-1") as AnyNode;
    const res = run(nodes, [good[0]!, good[1]!, clearanceFor(bridge, nodes, { valid_until: "2025-12-31" })]); expectRefused(res, "bridge-1");
    if (!res.ok) expect(res.reason).toMatch(/expired|valid_until/);
    expect(run(nodes, [good[0]!, good[1]!, clearanceFor(bridge, nodes, { valid_until: NOW })]).ok).toBe(true);
  });
  it("refuses a terms digest changed after clearance", () => {
    const nodes = baseNodes(), res = run(replaceNode(nodes, "src-1", { termsDigest: TERMS2 }), clearancesFor(nodes)); expectRefused(res, "reg-1");
    if (!res.ok) expect(res.reason).toMatch(/source_manifest_digest/);
  });
  it("refuses an A3 clearance used for a claim and a claim clearance lacking A4", () => {
    const nodes = [...baseNodes(), artNode("claim-1", "claim", ["bridge-1"])] as ClosureNodeInput[]; const [regC, codeC, bridgeC] = clearancesFor(nodes);
    expectRefused(closureOf("claim-1", nodes, ctxWith([regC!, codeC!, bridgeC!, bridgeC!])), "claim-1");
    const weak = clearanceFor(nodes.find((n) => n.id === "claim-1") as AnyNode, nodes, { acts: ["A3"] }); const res = closureOf("claim-1", nodes, ctxWith([regC!, codeC!, bridgeC!, weak]));
    expectRefused(res, "claim-1"); if (!res.ok) expect(res.reason).toMatch(/A4/);
  });
});
describe("N0 closure: acts, jurisdictions, issuers and grants", () => {
  it("refuses a registry clearance lacking A1 or A2 while the bridge holds A3", () => {
    const nodes = baseNodes(), res = run(nodes, clearancesFor(nodes, { "reg-1": { acts: ["A3"] } })); expectRefused(res, "reg-1");
    if (!res.ok) expect(res.reason).toMatch(/A1/); expectRefused(run(nodes, clearancesFor(nodes, { "code-1": { acts: ["A1", "A3"] } })), "code-1");
  });
  it("refuses a region, a wildcard or a missing jurisdiction", () => {
    const nodes = baseNodes(); for (const jurisdictions of [["EU"], ["*"], ["jur-a"]]) expectRefused(run(nodes, clearancesFor(nodes, { "reg-1": { jurisdictions } })), "reg-1");
  });
  it("refuses a key not listed for clearance and a signature by another key", () => {
    const nodes = baseNodes(), unlisted = run(nodes, clearancesFor(nodes), { trustedIssuers: [{ issuer: "issuer-a", key: PUB, kinds: ["L1"] }] });
    expectRefused(unlisted, "reg-1"); if (!unlisted.ok) expect(unlisted.reason).toMatch(/issuer/);
    expectRefused(run(nodes, clearancesFor(nodes, { "reg-1": { key: rogue.privateKey } })), "reg-1");
  });
  it("refuses a grant outside the manifest, on a former terms digest, or unsorted", () => {
    const nodes = baseNodes();
    expectRefused(run(nodes, clearancesFor(nodes, { "bridge-1": { extraGrant: { source: dg("sha-outside"), terms_digest: TERMS } } })), "bridge-1");
    expectRefused(run(nodes, clearancesFor(nodes, { "reg-1": { grantTerms: { [dg("sha-src-1")]: dg("terms-old") } } })), "reg-1");
    expectRefused(run(nodes, clearancesFor(nodes, { "bridge-1": { reverseGrants: true } })), "bridge-1");
  });
  it("refuses a source granted by the registry clearance but not by the bridge clearance", () => {
    const nodes = baseNodes(), res = run(nodes, clearancesFor(nodes, { "bridge-1": { grantSources: [dg("sha-src-2")] } })); expectRefused(res, "src-1");
    if (!res.ok) expect(res.reason).toMatch(/grant/);
  });
});
describe("N0 closure: source and dependency refusals", () => {
  it("refuses a bridge whose registry omits a grant for a source", () => {
    expectRefused(run(baseNodes(), clearancesFor(baseNodes(), { "reg-1": { grants: [] }, "bridge-1": { grants: [] } })), "src-1");
    expectRefused(run(baseNodes(), clearancesFor(baseNodes(), { "reg-1": { grants: [] } })), "src-1");
  });
  it("refuses while the registry reaches a source with process = no or hold = nowhere", () => {
    const nodes = baseNodes();
    for (const over of [{ process: "no", processDecider: undefined }, { hold: "nowhere", holdDecider: undefined, process: "no", processDecider: undefined }]) { const changed = replaceNode(nodes, "src-1", over); expectRefused(run(changed, clearancesFor(changed)), "src-1"); }
  });
  it("refuses while a code list in the closure is uncleared and not open", () => {
    const nodes = baseNodes(), [regC, , bridgeC] = clearancesFor(nodes); expectRefused(run(nodes, [regC!, bridgeC!]), "code-1");
  });
  it("refuses open written in a manifest because open is computed", () => {
    const nodes = baseNodes(); for (const id of ["reg-1", "src-1"]) expect(run(replaceNode(nodes, id, { open: true }), clearancesFor(nodes))).toMatchObject({ ok: false, code: "refstd-closure-invalid", node: id });
  });
});
describe("N0 closure: closed results", () => {
  it("checkClearance verifies a valid clearance and refuses tampering without throwing", () => {
    const nodes = baseNodes(), reg = nodes.find((n) => n.id === "reg-1") as AnyNode, man = computeSourceManifest("reg-1", nodes, LICENCES); if (!man.ok) throw new Error("manifest refused");
    const ctx = { trustedIssuers: TRUSTED, requiredJurisdictions: JURS, now: NOW, expected: { artefact: "reg-1", kind: "registry" as const, standard: "std-alpha", release: "rel-1", scope: "scope-a", content_digest: reg.contentDigest, source_manifest_digest: man.digest }, manifestSources: man.sources.map((s) => ({ source: s.sha256, terms_digest: s.termsDigest })) };
    const bytes = clearanceFor(reg, nodes), parsed = JSON.parse(bytes) as Record<string, unknown>; delete parsed.signature;
    expect(checkClearance(bytes, ctx).ok).toBe(true);
    expect(checkClearance(forge(parsed, rogue.privateKey), ctx)).toMatchObject({ ok: false, code: "refstd-clearance-signature-invalid" });
    expect(checkClearance(bytes.replace('":', '": '), ctx)).toMatchObject({ ok: false, code: "refstd-clearance-noncanonical-bytes" });
    for (const bad of ["junk", "", 47, null, undefined]) expect(checkClearance(bad as never, ctx).ok).toBe(false);
  });
  it("closureOf never throws on malformed manifests, cycles or unknown dependencies", () => {
    const nodes = baseNodes(); for (const bad of [null, undefined, 47, "x", []]) expect(closureOf("bridge-1", bad as never, ctxWith([])).ok).toBe(false);
    expect(closureOf("bridge-1", nodes, null as never).ok).toBe(false);
    expect(run(replaceNode(nodes, "reg-1", { deps: ["bridge-1"] }), [])).toMatchObject({ ok: false });
    expect(run(replaceNode(nodes, "reg-1", { deps: ["ghost-1"] }), [])).toMatchObject({ ok: false, node: "ghost-1" });
    expect(run([nodes[0]!, nodes[0]!], [])).toMatchObject({ ok: false });
  });
});
describe("N0 closure r3: unconditional ledger denial", () => {
  it("r3_refuses_fully_granted_publish_no_for_listed_unlisted_empty_and_absent_licence", () => {
    for (const over of [{ licence: "lic-a" }, { licence: "lic-x" }, { licence: "" }, { licence: undefined }]) { const nodes = replaceNode(baseNodes(), "src-1", { ...over, publish: "no" }); const res = run(nodes, clearancesFor(nodes)); expectRefused(res, "src-1"); if (!res.ok) expect(res.reason).toMatch(/publish/); }
  });
  it("r3_admits_fully_granted_publish_yes_source_that_is_not_open", () => {
    const yes = { licence: "lic-a", publish: "yes", publishDecider: "owner-1", holdBasis: "unknown" }; let nodes = replaceNode(baseNodes(), "src-1", yes); nodes = replaceNode(nodes, "src-2", yes);
    expect(run(nodes, clearancesFor(nodes)).ok).toBe(true);
  });
  it("r3_preserves_registry_grant_isolation_for_publish_yes_source", () => {
    const nodes = baseNodes(), res = run(nodes, clearancesFor(nodes, { "reg-1": { grants: [] } })); expectRefused(res, "src-1"); if (!res.ok) expect(res.reason).toMatch(/grant/);
  });
});
