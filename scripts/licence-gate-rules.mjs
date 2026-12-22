// Runtime H1-H5 tripwire rules for scripts/check-ontology-licence-gate.mjs (Node 20+, zero deps).
import { createHash } from "node:crypto";

export const MAX_DEFAULT_SECTOR_ENUM = 24;
export const MAX_DEFAULT_SECTOR_PROSE_CHARS = 240;

/** Opaque SHA-256 digests of lowercased restricted sector-standard and notice markers. */
export const RESTRICTED_MARKER_HASHES = new Set([
  "21c0616c3d91452094bee5c8f4175cc7a8fed8c3e376415e6f188aa359f5a011",
  "52e7b06f576033a2519a1a60ffbfebdca6b4cbbb40824d03b537d300b202c442",
  "18506bbb5daa5173705cbb0176eb7330ca3ec067772668c8dd39778a5c55a147",
  "efb4407597ed3dba7b606ae69a7569ae54f1d54c61c47779dba406071a3855b1",
  "ea0b888cdcef5e32f00293c6f1db9ce420ca582fa99937efb1285ad61ffe439e",
  "2dbf9640a42c64e0012c55205e2158a6d895645a1f6934972c619f70b637cf4d",
  "853a723e68f88005bd7486787999fd560a8c939940c437c2ccd26eb5151b816e",
  "92c6772aba5edea5d94a585718f892c3315ee396ac9662fa653a63c242eb2682",
  "daa69b627a04584348c2dca6af7211f89fbdd499fbb7bc3266add8b20934a695",
  "ee5c79b2ae51cc77f1016a69e1c0026e998fe3b98f16bdf7faf3cf7b355c839f",
]);

/** Opaque SHA-256 digests of allowlisted format-only references on scalar descriptions. */
export const ALLOWED_FORMAT_REF_HASHES = new Set([
  "9c905cb7474a8fcfec63953240de29b67baf855d73c3004d0508ff3cb1f0a7e5",
  "8cebea0cba2745cf4771708ff5ceb71e5492181dd3948afb6f1af542340bc215",
  "7c75e63719a9e1e405bd4cfba41cfa1cc07b6cf3e1d6b55e8068ed1fb173961c",
]);

export const REFSTD_META_CONCEPTS = ["Standard", "Layer", "GlossaryTerm", "Capability", "Process", "InformationClass", "DataEntity", "DataAttribute", "ProductElement", "Component", "MessageObject"];
const DIST_NOTICE_ALLOWLIST = [/^dist\/THIRD_PARTY_NOTICES\.(?:txt|md)$/, /^dist\/vendor\/[a-zA-Z0-9._-]+\/(?:LICENSE|LICENSE\.txt|NOTICE|NOTICE\.txt)$/];
const FORBIDDEN_WIRE_EXT = [".xsd", ".wsdl", ".dtd", ".edi", ".avro"];
const FORBIDDEN_WIRE_KEYS = new Set(["xmlNamespace", "xsdType", "ediSegment", "fixTag"]);
const CODE_PATTERNS = [/^[A-Z]{2,6}[0-9]{2,6}$/, /^\d+(?:\.\d+){2,}$/];
const CLAUSE_RE = /\b(?:Section|Clause|Subclause|Annex)\s+\d+(?:\.\d+)+/i;
const FMT_TOKEN_RE = /\b[A-Z]{2,4}\s+\d{3,5}\b/g;
const HOST_PATH_RE = /[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:\/[a-z0-9._-]+)*/g;
const WORD_RE = /[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?/g;
const INSURANCE_SLUG_RE = /^(?:insurance|insurance-[a-z0-9-]+|[a-z0-9-]+-insurance)$/;
const REFSTD_OBJ_KEYS = new Set(["instances", "rows", "records", "seedData", "seed_data"]);
const REFSTD_ARR_KEYS = new Set(["instances", "rows", "records", "seedData", "seed_data", "standards", "entries"]);
const REFSTD_DIST_SEED_RE = /(?:instances|rows|seedData|standardRows)\s*[:=]\s*\[\s*\{/i;

export const sha256Hex = (data) => createHash("sha256").update(data).digest("hex");
export const isPlaceholder = (v) => /^<[^>]+>$/.test(v.trim());
export const isSectorSlug = (slug, extra) => slug === "reference-standard" || slug === "refstd" || INSURANCE_SLUG_RE.test(slug) || (extra?.has(slug) ?? false);
const pathSlug = (rel) => { const p = rel.split("/"); return p.length >= 2 ? { area: p[0], slug: p[1] } : null; };
const isDistExempt = (rel, sectorSlugs) => rel.startsWith("dist/") && !(pathSlug(rel) && isSectorSlug(pathSlug(rel).slug, sectorSlugs)) && DIST_NOTICE_ALLOWLIST.some((r) => r.test(rel));

function hasException(exceptions, { ontologyId, codes, target, requireSigned }) {
  return (exceptions ?? []).some((ex) => ex.ontologyId === ontologyId && typeof ex.reason === "string" && ex.reason.trim().length > 0
    && typeof ex.approvedBy === "string" && ex.approvedBy.trim().length > 0 && (!requireSigned || !isPlaceholder(ex.approvedBy))
    && codes.some((c) => ex.heuristic === c || (target !== undefined && ex.heuristic === `${c}:${target}`)));
}

function candidateHashes(text) {
  const lower = text.toLowerCase(), hashes = new Set();
  for (const m of lower.matchAll(HOST_PATH_RE)) {
    const raw = m[0], i = raw.indexOf("/"), host = (i >= 0 ? raw.slice(0, i) : raw).replace(/:\d+$/, "");
    const seg = i >= 0 ? raw.slice(i + 1).split("/")[0] ?? "" : "", labels = host.split(".");
    const parent = labels.length > 2 ? labels.slice(-2).join(".") : host;
    hashes.add(sha256Hex(raw)); hashes.add(sha256Hex(host)); hashes.add(sha256Hex(parent));
    if (seg) { hashes.add(sha256Hex(`${host}/${seg}`)); hashes.add(sha256Hex(`${parent}/${seg}`)); }
  }
  const words = [...lower.matchAll(WORD_RE)].map((m) => m[0]);
  for (let i = 0; i < words.length; i++) {
    hashes.add(sha256Hex(words[i]));
    if (i + 1 < words.length) hashes.add(sha256Hex(`${words[i]} ${words[i + 1]}`));
    if (i + 2 < words.length) hashes.add(sha256Hex(`${words[i]} ${words[i + 1]} ${words[i + 2]}`));
  }
  return hashes;
}

export function checkContentAndStructureRules(files, sectorSlugs, provBySlug, excBySlug, opts = {}) {
  const findings = [], requireSigned = opts.requireSignedAttestation ?? false;
  const maxEnum = opts.maxSectorEnum ?? MAX_DEFAULT_SECTOR_ENUM, maxChars = opts.maxSectorProseChars ?? MAX_DEFAULT_SECTOR_PROSE_CHARS;
  const markers = new Set([...RESTRICTED_MARKER_HASHES, ...(opts.extraMarkerHashes ?? [])]);
  const allowFmt = new Set([...ALLOWED_FORMAT_REF_HASHES, ...(opts.extraAllowedFormatRefHashes ?? [])]);
  for (const file of files) {
    const info = pathSlug(file.path);
    const inH1 = file.path.startsWith("registry/") || (info && (info.area === "profiles" || info.area === "src" || info.area === "dist") && isSectorSlug(info.slug, sectorSlugs));
    if (inH1 && !isDistExempt(file.path, sectorSlugs)) {
      const hit = [...candidateHashes(Buffer.from(file.bytes).toString("utf8"))].find((d) => markers.has(d));
      if (hit) findings.push({ code: "LIC_RESTRICTED_MARKER", heuristic: "H1", path: file.path, message: `Restricted marker digest match (${hit.slice(0, 12)}...)` });
    }
    if (file.path.startsWith("profiles/") && FORBIDDEN_WIRE_EXT.some((e) => file.path.toLowerCase().endsWith(e))) {
      findings.push({ code: "LIC_WIRE_SCHEMA_FORBIDDEN", heuristic: "H5", path: file.path, message: "Forbidden wire-schema file extension" });
    }
    if (file.parsed === undefined) continue;
    const isSecProf = info && info.area === "profiles" && isSectorSlug(info.slug, sectorSlugs);
    const visit = (node, kp) => {
      if (Array.isArray(node)) return void node.forEach((v, i) => visit(v, `${kp}[${i}]`));
      if (node === null || typeof node !== "object") return;
      for (const [k, v] of Object.entries(node)) {
        const next = kp ? `${kp}.${k}` : k;
        if (file.path.startsWith("profiles/") && FORBIDDEN_WIRE_KEYS.has(k)) findings.push({ code: "LIC_WIRE_SCHEMA_FORBIDDEN", heuristic: "H5", path: file.path, message: `Forbidden wire-marshalling key "${next}"` });
        if (isSecProf && (k === "description" || k === "summary") && typeof v === "string") {
          const clean = v.replace(FMT_TOKEN_RE, (tok) => (allowFmt.has(sha256Hex(tok.toLowerCase().replace(/\s+/g, " "))) ? "" : tok));
          const len = Array.from(v).length, hasClause = CLAUSE_RE.test(clean);
          if ((len > maxChars || hasClause) && !hasException(excBySlug.get(info.slug), { ontologyId: `sentropic.engram.${info.slug}`, codes: ["H4", "LIC_PROSE_LENGTH_OR_CITATION"], target: next, requireSigned })) {
            findings.push({ code: "LIC_PROSE_LENGTH_OR_CITATION", heuristic: "H4", path: file.path, message: `Field "${next}" violates sector prose policy (len=${len}/${maxChars}, clause=${hasClause})` });
          }
        }
        if (isSecProf && k === "enums" && v && typeof v === "object" && !Array.isArray(v)) {
          for (const [id, def] of Object.entries(v)) {
            const vals = Array.isArray(def) ? def : def?.values;
            if (!Array.isArray(vals)) continue;
            const bad = vals.length > maxEnum || vals.some((s) => typeof s === "string" && CODE_PATTERNS.some((r) => r.test(s)));
            if (bad && !hasException(excBySlug.get(info.slug), { ontologyId: `sentropic.engram.${info.slug}`, codes: ["H3", "LIC_CODELIST_SUSPECT"], target: id, requireSigned })) {
              findings.push({ code: "LIC_CODELIST_SUSPECT", heuristic: "H3", path: file.path, message: `Enum "${id}" flagged (count=${vals.length}/${maxEnum})` });
            }
          }
        } else if (isSecProf && (k === "enum" || k === "statuses") && Array.isArray(v)) {
          const bad = v.length > maxEnum || v.some((s) => typeof s === "string" && CODE_PATTERNS.some((r) => r.test(s)));
          if (bad && !hasException(excBySlug.get(info.slug), { ontologyId: `sentropic.engram.${info.slug}`, codes: ["H3", "LIC_CODELIST_SUSPECT"], target: next, requireSigned })) {
            findings.push({ code: "LIC_CODELIST_SUSPECT", heuristic: "H3", path: file.path, message: `Enum "${next}" flagged (count=${v.length}/${maxEnum})` });
          }
        }
        if (file.path.startsWith("profiles/reference-standard/") || file.path.startsWith("dist/refstd/")) {
          if (Array.isArray(v) && REFSTD_ARR_KEYS.has(k) && v.length > 0) findings.push({ code: "LIC_REFSTD_NON_EMPTY", heuristic: "H2", path: file.path, message: `Populated array "${next}" forbidden` });
          else if (v && typeof v === "object" && !Array.isArray(v) && REFSTD_OBJ_KEYS.has(k) && Object.keys(v).length > 0) findings.push({ code: "LIC_REFSTD_NON_EMPTY", heuristic: "H2", path: file.path, message: `Populated object "${next}" forbidden` });
        }
        visit(v, next);
      }
    };
    visit(file.parsed, "");
  }
  const refP = files.filter((f) => f.path.startsWith("profiles/reference-standard/"));
  const refD = files.filter((f) => f.path.startsWith("dist/refstd/"));
  const refS = files.filter((f) => f.path.startsWith("src/refstd/"));
  if (refP.length > 0 || refD.length > 0 || refS.length > 0) {
    const main = refP.find((f) => f.path.endsWith("/profile.yaml") || f.path.endsWith("/profile.yml"));
    if (main?.parsed && typeof main.parsed === "object") {
      const actual = main.parsed.node_types && typeof main.parsed.node_types === "object" ? Object.keys(main.parsed.node_types) : [];
      if (actual.some((k) => !REFSTD_META_CONCEPTS.includes(k)) || REFSTD_META_CONCEPTS.some((k) => !actual.includes(k))) {
        findings.push({ code: "LIC_REFSTD_NON_EMPTY", heuristic: "H2", path: main.path, message: "reference-standard concepts mismatch" });
      }
    }
    for (const f of refD) if (f.parsed === undefined && /\.(?:js|mjs|cjs|ts)$/.test(f.path) && REFSTD_DIST_SEED_RE.test(Buffer.from(f.bytes).toString("utf8"))) {
      findings.push({ code: "LIC_REFSTD_NON_EMPTY", heuristic: "H2", path: f.path, message: "Populated row seed literal detected in dist/refstd" });
    }
    const audit = provBySlug.get("reference-standard")?.codeAudit;
    if (!audit || audit.auditedPaths.length === 0 || audit.moduleCount < refS.length || !audit.auditor?.trim() || !audit.auditedAt?.trim() || !audit.finding?.trim() || (requireSigned && (isPlaceholder(audit.auditor) || isPlaceholder(audit.auditedAt)))) {
      findings.push({ code: "LIC_REFSTD_NON_EMPTY", heuristic: "H2", path: "registry/provenance/reference-standard/", message: "reference-standard requires a valid codeAudit block covering src/refstd" });
    }
  }
  return findings;
}
