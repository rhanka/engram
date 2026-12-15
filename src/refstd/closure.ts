import { createHash } from "node:crypto";
import { IDENT, edPublic, exactKeys, isB64, isHex64, isRecord, parseSigned, verifyMessage } from "./signed.js";
import { permissionOf, type SourcePermissionOk, type SourceRecord } from "./sources.js";
// Sector reference-standard engine, lot N0: recomputed closure and clearance admission (r4 section 1, erratum r4.1 section 2).
export const CLEARANCE_FORMAT = "engram.refstd-clearance/1";
export const CLEARANCE_KINDS = Object.freeze(["registry", "code-list", "bridge", "codec-table", "corpus", "claim"] as const);
export const ACTS_BY_KIND: Record<ClearanceKind, readonly string[]> = Object.freeze({ registry: ["A1", "A2", "A3"], "code-list": ["A1", "A2", "A3"], bridge: ["A3"], "codec-table": ["A3"], corpus: ["A1", "A3"], claim: ["A3", "A4"] });
export const CLEARANCE_REFUSAL_CODES = Object.freeze(["refstd-clearance-malformed", "refstd-clearance-duplicate-key", "refstd-clearance-noncanonical-bytes", "refstd-clearance-invalid", "refstd-clearance-mismatch", "refstd-clearance-expired", "refstd-clearance-acts", "refstd-clearance-jurisdictions", "refstd-clearance-grant", "refstd-clearance-issuer-unapproved", "refstd-clearance-signature-invalid"] as const);
export const CLOSURE_REFUSAL_CODES = Object.freeze(["refstd-closure-refused", "refstd-closure-invalid"] as const);
export type ClearanceKind = (typeof CLEARANCE_KINDS)[number]; export type ArtefactKind = ClearanceKind | "core"; export type ClearanceRefusalCode = (typeof CLEARANCE_REFUSAL_CODES)[number]; export type ClosureRefusalCode = (typeof CLOSURE_REFUSAL_CODES)[number];
export type SourceNodeInput = SourceRecord & { readonly id: string; readonly kind: "source" };
export interface ArtefactNodeInput { readonly id: string; readonly kind: ArtefactKind; readonly standard: string; readonly release: string; readonly scope: string; readonly contentDigest: string; readonly deps: readonly string[]; readonly acceptanceDigest?: string }
export type ClosureNodeInput = SourceNodeInput | ArtefactNodeInput;
export interface TrustedIssuer { readonly issuer: string; readonly key: string; readonly kinds: readonly string[] } export interface ExpectedClearance { readonly artefact: string; readonly kind: ClearanceKind; readonly standard: string; readonly release: string; readonly scope: string; readonly content_digest: string; readonly source_manifest_digest: string } export interface ManifestSourceRef { readonly source: string; readonly terms_digest: string }
export interface ClearanceContext { readonly trustedIssuers: readonly TrustedIssuer[]; readonly now: string; readonly requiredJurisdictions: readonly string[]; readonly expected?: ExpectedClearance; readonly manifestSources?: readonly ManifestSourceRef[] }
export interface PublishGrant { readonly source: string; readonly terms_digest: string }
export interface UnsignedClearance { format: typeof CLEARANCE_FORMAT; kind: ClearanceKind; artefact: string; standard: string; release: string; scope: string; content_digest: string; source_manifest_digest: string; acts: string[]; jurisdictions: string[]; counsel: string; opinion_digest: string; valid_until: string; issuer: string; publish: PublishGrant[] }
export type SignedClearance = UnsignedClearance & { signature: string };
export type ClearanceOutcome = { ok: true; clearance: SignedClearance } | { ok: false; code: ClearanceRefusalCode; reason: string };
export interface ClosureContext { readonly allowlistedLicences: readonly string[] | ReadonlySet<string>; readonly clearances: readonly string[]; readonly trustedIssuers: readonly TrustedIssuer[]; readonly requiredJurisdictions: readonly string[]; readonly now: string }
export interface ClosureNodeResult { readonly id: string; readonly kind: string; readonly open: boolean; readonly via: "open" | "clearance" | "granted" }
export type ClosureRefusal = { ok: false; code: ClosureRefusalCode; node: string | null; reason: string }; export type ClosureOutcome = { ok: true; root: string; nodes: ClosureNodeResult[]; sourceManifestDigest: string; sourceManifestLines: string[] } | ClosureRefusal; export type SourceManifestOutcome = { ok: true; sources: { id: string; sha256: string; termsDigest: string }[]; lines: string[]; digest: string } | ClosureRefusal;
const ALL_KINDS: readonly string[] = [...CLEARANCE_KINDS, "core", "source"];
const SOURCE_RECORD_FIELDS = ["locator", "sha256", "access", "termsDigest", "acceptor", "licence", "hold", "holdDecider", "holdBasis", "process", "processDecider", "processBasis", "publish", "publishDecider", "publishBasis"] as const;
const SOURCE_NODE_FIELDS = new Set<string>(["id", "kind", ...SOURCE_RECORD_FIELDS]);
const ARTEFACT_FIELDS = new Set<string>(["id", "kind", "standard", "release", "scope", "contentDigest", "deps"]);
const CORE_FIELDS = new Set<string>([...ARTEFACT_FIELDS, "acceptanceDigest"]);
const CLEARANCE_KEYS = ["format", "kind", "artefact", "standard", "release", "scope", "content_digest", "source_manifest_digest", "acts", "jurisdictions", "counsel", "opinion_digest", "valid_until", "issuer", "publish", "signature"];
const RECEIPT_TO_CLEARANCE: Readonly<Record<string, ClearanceRefusalCode>> = Object.freeze({ "refstd-receipt-malformed": "refstd-clearance-malformed", "refstd-receipt-duplicate-key": "refstd-clearance-duplicate-key", "refstd-receipt-noncanonical-bytes": "refstd-clearance-noncanonical-bytes" });
const isKnownText = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.trim() !== "unknown";
const validDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
const crefuse = (code: ClearanceRefusalCode, reason: string): ClearanceOutcome => ({ ok: false, code, reason });
const invalid = (node: string | null, reason: string): ClosureRefusal => ({ ok: false, code: "refstd-closure-invalid", node, reason });
const refused = (node: string, reason: string): ClosureRefusal => ({ ok: false, code: "refstd-closure-refused", node, reason });
const digestOfLines = (lines: readonly string[]): string => createHash("sha256").update(lines.length > 0 ? lines.join("\n") + "\n" : "").digest("hex");
function toLicenceSet(v: unknown): ReadonlySet<string> | null { if (v instanceof Set && [...v].every((x) => typeof x === "string")) return v as ReadonlySet<string>; if (Array.isArray(v) && v.every((x) => typeof x === "string")) return new Set(v); return null; }
function clearanceCtxProblem(ctx: unknown): string | null {
  if (!isRecord(ctx)) return "clearance context is required";
  if (!validDate(ctx.now)) return "now must be a YYYY-MM-DD date";
  const jurs = ctx.requiredJurisdictions;
  if (!Array.isArray(jurs) || jurs.some((j) => !isKnownText(j) || j === "*") || new Set(jurs).size !== jurs.length) return "requiredJurisdictions must be unique jurisdiction ids";
  const issuersBad = !Array.isArray(ctx.trustedIssuers) || ctx.trustedIssuers.some((r) => !isRecord(r) || typeof r.issuer !== "string" || !IDENT.test(r.issuer) || typeof r.key !== "string" || !Array.isArray(r.kinds) || r.kinds.some((k) => typeof k !== "string"));
  if (issuersBad) return "trustedIssuers must list issuer, key and kinds";
  if (ctx.expected !== undefined) { const e = ctx.expected; if (!isRecord(e) || !(CLEARANCE_KINDS as readonly string[]).includes(String(e.kind)) || !isKnownText(e.artefact) || e.artefact.includes("*") || !isKnownText(e.standard) || !isKnownText(e.release) || !isKnownText(e.scope) || !isHex64(e.content_digest) || !isHex64(e.source_manifest_digest)) return "expected clearance identity is malformed"; }
  if (ctx.manifestSources !== undefined) { const m = ctx.manifestSources; if (!Array.isArray(m) || m.some((x) => !isRecord(x) || !isHex64(x.source) || !isHex64(x.terms_digest)) || new Set(m.map((x) => (x as ManifestSourceRef).source)).size !== m.length) return "manifestSources must name each source once"; }
  return null;
}
function tokenListProblem(v: unknown, field: string): string | null { if (!Array.isArray(v) || v.length === 0 || v.some((x) => !isKnownText(x) || x === "*") || new Set(v).size !== v.length) return `${field} must be unique known tokens without wildcards`; return null; }
function clearanceShapeProblem(v: Record<string, unknown>): string | null {
  if (!exactKeys(v, CLEARANCE_KEYS)) return "clearance fields are not the closed set";
  if (v.format !== CLEARANCE_FORMAT) return "clearance format is not " + CLEARANCE_FORMAT;
  if (typeof v.kind !== "string" || !(CLEARANCE_KINDS as readonly string[]).includes(v.kind)) return "clearance kind is unknown";
  for (const f of ["artefact", "standard", "release", "scope", "counsel"]) if (!isKnownText(v[f]) || (v[f] as string).includes("*")) return `${f} is required`;
  if (typeof v.issuer !== "string" || !IDENT.test(v.issuer)) return "clearance issuer is malformed";
  for (const f of ["content_digest", "source_manifest_digest", "opinion_digest"]) if (!isHex64(v[f])) return `${f} is not sha256`;
  if (!validDate(v.valid_until)) return "valid_until must be a YYYY-MM-DD date";
  const acts = tokenListProblem(v.acts, "acts"), jurs = tokenListProblem(v.jurisdictions, "jurisdictions");
  if (acts) return acts; if (jurs) return jurs;
  if (!isB64(v.signature, 64)) return "clearance signature is not base64 Ed25519";
  if (!Array.isArray(v.publish)) return "publish grants must be an array";
  for (let i = 0; i < v.publish.length; i++) { const g = v.publish[i]; if (!isRecord(g) || !exactKeys(g, ["source", "terms_digest"]) || !isHex64(g.source) || !isHex64(g.terms_digest)) return "publish grant is not the closed set"; if (i > 0 && (v.publish[i - 1] as PublishGrant).source >= g.source) return "publish grants are not sorted by source"; }
  return null;
}
export function checkClearance(bytes: unknown, ctx: ClearanceContext): ClearanceOutcome {
  try {
    const problem = clearanceCtxProblem(ctx); if (problem) return crefuse("refstd-clearance-invalid", problem);
    if (typeof bytes !== "string") return crefuse("refstd-clearance-malformed", "clearance bytes must be a string");
    const parsed = parseSigned(bytes); if (!parsed.ok) return crefuse(RECEIPT_TO_CLEARANCE[parsed.code] ?? "refstd-clearance-malformed", parsed.reason);
    const shape = clearanceShapeProblem(parsed.value); if (shape) return crefuse("refstd-clearance-malformed", shape);
    const c = parsed.value as unknown as SignedClearance, e = ctx.expected;
    if (e) for (const f of ["kind", "artefact", "standard", "release", "scope", "content_digest", "source_manifest_digest"] as const) if (String(c[f]) !== String(e[f])) return crefuse("refstd-clearance-mismatch", `clearance ${f} does not name the expected node`);
    if (ctx.now > c.valid_until) return crefuse("refstd-clearance-expired", "clearance expired: valid_until has passed");
    const missingAct = ACTS_BY_KIND[c.kind].find((a) => !c.acts.includes(a)); if (missingAct) return crefuse("refstd-clearance-acts", `acts lacks ${missingAct} required for ${c.kind}`);
    const missingJur = ctx.requiredJurisdictions.find((j) => !c.jurisdictions.includes(j)); if (missingJur) return crefuse("refstd-clearance-jurisdictions", `jurisdictions lacks ${missingJur}`);
    if (ctx.manifestSources) { const terms = new Map(ctx.manifestSources.map((s) => [s.source, s.terms_digest])); for (const g of c.publish) { if (!terms.has(g.source)) return crefuse("refstd-clearance-grant", `publish grant for source ${g.source} is outside the source manifest`); if (terms.get(g.source) !== g.terms_digest) return crefuse("refstd-clearance-grant", `publish grant terms_digest for source ${g.source} is not the current terms digest`); } }
    const row = ctx.trustedIssuers.find((r) => r.issuer === c.issuer && r.kinds.includes("clearance")); if (!row) return crefuse("refstd-clearance-issuer-unapproved", `issuer ${c.issuer} is not listed for clearance`);
    const key = edPublic(row.key); if (key === null) return crefuse("refstd-clearance-issuer-unapproved", `issuer ${c.issuer} key is not Ed25519`);
    const { signature, ...unsigned } = c; if (!verifyMessage(CLEARANCE_FORMAT, unsigned, key, signature)) return crefuse("refstd-clearance-signature-invalid", "clearance signature does not verify");
    return { ok: true, clearance: c };
  } catch { return crefuse("refstd-clearance-malformed", "clearance cannot be checked"); }
}
interface Built { ok: true; byId: Map<string, Record<string, any>>; order: string[]; perms: Map<string, SourcePermissionOk>; denied: Set<string>; sourcesOf: (id: string) => Set<string>; isOpen: (id: string) => boolean; manifestOf: (id: string) => SourceManifestOutcome & { ok: true } }
function buildClosure(rootId: unknown, nodesRaw: unknown, licences: unknown): Built | ClosureRefusal {
  const lic = toLicenceSet(licences); if (!lic) return invalid(null, "allowlistedLicences must be a string set or array");
  if (!isKnownText(rootId)) return invalid(null, "root id is required");
  if (!Array.isArray(nodesRaw) || nodesRaw.length === 0) return invalid(null, "nodes must be a non-empty array");
  const byId = new Map<string, Record<string, any>>();
  for (const raw of nodesRaw) {
    if (!isRecord(raw)) return invalid(null, "each node must be a record");
    const id = raw.id; if (!isKnownText(id)) return invalid(null, "node id is required");
    if (Object.hasOwn(raw, "open")) return invalid(id, `open is computed, never declared: remove open from node ${id}`);
    if (typeof raw.kind !== "string" || !ALL_KINDS.includes(raw.kind)) return invalid(id, "node kind is unknown: " + String(raw.kind));
    if (byId.has(id)) return invalid(id, "duplicate node id: " + id);
    const allowed = raw.kind === "source" ? SOURCE_NODE_FIELDS : raw.kind === "core" ? CORE_FIELDS : ARTEFACT_FIELDS;
    for (const k of Object.keys(raw)) if (!allowed.has(k)) return invalid(id, `unknown field ${k} on node ${id}`);
    if (raw.kind !== "source") {
      for (const f of ["standard", "release", "scope"]) if (!isKnownText(raw[f])) return invalid(id, `${f} is required on node ${id}`);
      if (!isHex64(raw.contentDigest)) return invalid(id, `contentDigest must be 64 lowercase hex digits on node ${id}`);
      if (!Array.isArray(raw.deps) || raw.deps.some((d) => !isKnownText(d)) || new Set(raw.deps).size !== raw.deps.length) return invalid(id, `deps must be unique node ids on node ${id}`);
      if (raw.kind === "core" && raw.deps.length > 0) return invalid(id, `core lot ${id} depends on no source: deps must be empty`);
      if (raw.kind === "core" && raw.acceptanceDigest !== undefined && typeof raw.acceptanceDigest !== "string") return invalid(id, `acceptanceDigest must be a string on node ${id}`);
    }
    byId.set(id, raw);
  }
  if (!byId.has(rootId)) return invalid(rootId, "root node is unknown: " + rootId);
  const state = new Map<string, number>(), order: string[] = []; let failure: ClosureRefusal | null = null;
  const visit = (id: string): void => { if (failure) return; const cur = state.get(id) ?? 0; if (cur === 2) return; if (cur === 1) { failure = invalid(id, "dependency cycle at node " + id); return; } state.set(id, 1); const node = byId.get(id)!; for (const d of node.kind === "source" ? [] : (node.deps as string[])) { if (!byId.has(d)) { failure = invalid(d, `unknown dependency ${d} of node ${id}`); return; } visit(d); if (failure) return; } state.set(id, 2); order.push(id); };
  visit(rootId); if (failure) return failure;
  const perms = new Map<string, SourcePermissionOk>(), shaSeen = new Map<string, string>(), denied = new Set<string>();
  for (const id of order) { const node = byId.get(id)!; if (node.kind !== "source") continue; const rec: Record<string, unknown> = {}; for (const f of SOURCE_RECORD_FIELDS) if (node[f] !== undefined) rec[f] = node[f]; const p = permissionOf(rec as unknown as SourceRecord, { allowlistedLicences: lic }); if (p.status !== "ok") return invalid(id, `source ${id}: ${p.field}: ${p.message}`); if (shaSeen.has(p.sha256)) return invalid(id, `duplicate source sha256 on node ${id}`); shaSeen.set(p.sha256, id); perms.set(id, p); if (p.licence !== "" && lic.has(p.licence) && p.publish === "no") denied.add(id); }
  const sub = new Map<string, Set<string>>(), sourcesOf = (id: string): Set<string> => { let s = sub.get(id); if (s) return s; s = new Set<string>(); sub.set(id, s); const node = byId.get(id)!; if (node.kind === "source") s.add(id); else for (const d of node.deps as string[]) for (const x of sourcesOf(d)) s.add(x); return s; };
  const openMemo = new Map<string, boolean>(), isOpen = (id: string): boolean => { const memo = openMemo.get(id); if (memo !== undefined) return memo; const node = byId.get(id)!; const o = node.kind === "source" ? perms.get(id)!.open : node.kind === "core" ? node.acceptanceDigest === node.contentDigest : (node.deps as string[]).every(isOpen); openMemo.set(id, o); return o; };
  const manifestOf = (id: string): SourceManifestOutcome & { ok: true } => { const sources = [...sourcesOf(id)].map((sid) => ({ id: sid, sha256: perms.get(sid)!.sha256, termsDigest: perms.get(sid)!.termsDigest })).sort((a, b) => (a.sha256 < b.sha256 ? -1 : a.sha256 > b.sha256 ? 1 : a.id < b.id ? -1 : 1)); const lines = sources.map((s) => perms.get(s.id)!.manifestLine).sort(); return { ok: true, sources, lines, digest: digestOfLines(lines) }; };
  return { ok: true, byId, order, perms, denied, sourcesOf, isOpen, manifestOf };
}
export function computeSourceManifest(rootId: string, nodes: unknown, allowlistedLicences: readonly string[] | ReadonlySet<string>): SourceManifestOutcome { try { const b = buildClosure(rootId, nodes, allowlistedLicences); if (!b.ok) return b; return b.manifestOf(rootId); } catch { return invalid(null, "closure cannot be recomputed"); } }
export function closureOf(rootId: string, nodes: unknown, ctx: ClosureContext): ClosureOutcome {
  try {
    if (!isRecord(ctx)) return invalid(null, "closure context is required");
    const cp = clearanceCtxProblem(ctx); if (cp) return invalid(null, cp);
    if (!Array.isArray(ctx.clearances) || ctx.clearances.some((c) => typeof c !== "string")) return invalid(null, "clearances must be signed clearance bytes");
    const b = buildClosure(rootId, nodes, ctx.allowlistedLicences); if (!b.ok) return b;
    const matched = new Map<string, SignedClearance>(), artefactIds = b.order.filter((id) => b.byId.get(id)!.kind !== "source");
    for (const id of artefactIds) {
      if (b.isOpen(id)) continue;
      const node = b.byId.get(id)!; if (node.kind === "core") return refused(id, `core lot ${id} has no acceptance record naming its content digest`);
      const man = b.manifestOf(id), expected: ExpectedClearance = { artefact: id, kind: node.kind, standard: node.standard, release: node.release, scope: node.scope, content_digest: node.contentDigest, source_manifest_digest: man.digest };
      let firstFailure: ClearanceOutcome | null = null;
      for (const bytes of ctx.clearances) { const r = checkClearance(bytes, { trustedIssuers: ctx.trustedIssuers, requiredJurisdictions: ctx.requiredJurisdictions, now: ctx.now, expected, manifestSources: man.sources.map((s) => ({ source: s.sha256, terms_digest: s.termsDigest })) }); if (r.ok) { matched.set(id, r.clearance); break; } if (r.code !== "refstd-clearance-mismatch" && firstFailure === null) firstFailure = r; }
      if (!matched.has(id)) return refused(id, firstFailure ? firstFailure.reason : `no clearance names artefact, kind, standard, release, scope, content_digest and source_manifest_digest for node ${id}`);
    }
    for (const sid of b.order.filter((id) => b.byId.get(id)!.kind === "source")) {
      const perm = b.perms.get(sid)!; if (perm.hold === "nowhere" || perm.process === "no") return refused(sid, `source ${sid} grants no hold and process`);
      if (b.denied.has(sid)) return refused(sid, `source ${sid} names a listed licence whose ledger denies publication: no clearance publishes it`);
      if (perm.open) continue;
      const containing = artefactIds.filter((aid) => b.sourcesOf(aid).has(sid)); if (containing.length === 0) return refused(sid, `source ${sid} is not open and no clearance grants it`);
      for (const aid of containing) { const cl = matched.get(aid); if (!cl) continue; if (!cl.publish.some((g) => g.source === perm.sha256 && g.terms_digest === perm.termsDigest)) return refused(sid, `source ${sid} is not granted by the clearance of ${aid}`); }
    }
    const man = b.manifestOf(rootId);
    return { ok: true, root: rootId, nodes: b.order.slice().sort().map((id) => { const node = b.byId.get(id)!, open = b.isOpen(id); return { id, kind: node.kind, open, via: (node.kind === "source" ? (open ? "open" : "granted") : open ? "open" : "clearance") as ClosureNodeResult["via"] }; }), sourceManifestDigest: man.digest, sourceManifestLines: man.lines };
  } catch { return invalid(null, "closure cannot be checked"); }
}
