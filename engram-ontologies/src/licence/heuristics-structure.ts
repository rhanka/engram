/** Structural MIT provenance tripwire rules (H2 refstd empty grid, H3 code lists, H5 wire schemas). */
import type { HeuristicExceptionV1, ProvenanceRecordV1 } from "../provenance-types.js";
import {
  hasValidException, isPlaceholder, isSectorSlug, pathSlug,
  type GateFile, type GateOptions, type LicenceFinding,
} from "./heuristics-content.js";

export const MAX_DEFAULT_SECTOR_ENUM = 24;
export const REFSTD_META_CONCEPTS: readonly string[] = Object.freeze([
  "Standard", "Layer", "GlossaryTerm", "Capability", "Process", "InformationClass",
  "DataEntity", "DataAttribute", "ProductElement", "Component", "MessageObject",
]);
export const FORBIDDEN_WIRE_EXTENSIONS: readonly string[] = Object.freeze([".xsd", ".wsdl", ".dtd", ".edi", ".avro"]);
export const FORBIDDEN_WIRE_KEYS: ReadonlySet<string> = new Set(["xmlNamespace", "xsdType", "ediSegment", "fixTag"]);

const CODE_PATTERNS: readonly RegExp[] = [/^[A-Z]{2,6}[0-9]{2,6}$/, /^\d+(?:\.\d+){2,}$/];
const REFSTD_OBJECT_ROW_KEYS = new Set(["instances", "rows", "records", "seedData", "seed_data"]);
const REFSTD_ARRAY_ROW_KEYS = new Set(["instances", "rows", "records", "seedData", "seed_data", "standards", "entries"]);
const REFSTD_DIST_SEED_RE = /(?:instances|rows|seedData|standardRows)\s*[:=]\s*\[\s*\{/i;

function scanRefstdRows(node: unknown, file: string, kp: string, findings: LicenceFinding[]): void {
  if (Array.isArray(node)) return void node.forEach((v, i) => scanRefstdRows(v, file, `${kp}[${i}]`, findings));
  if (node === null || typeof node !== "object") return;
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    const next = kp ? `${kp}.${k}` : k;
    if (Array.isArray(v) && REFSTD_ARRAY_ROW_KEYS.has(k) && v.length > 0) {
      findings.push({ code: "LIC_REFSTD_NON_EMPTY", heuristic: "H2", path: file, message: `Populated array "${next}" (${v.length} items) forbidden in reference-standard` });
    } else if (v !== null && typeof v === "object" && !Array.isArray(v) && REFSTD_OBJECT_ROW_KEYS.has(k) && Object.keys(v).length > 0) {
      findings.push({ code: "LIC_REFSTD_NON_EMPTY", heuristic: "H2", path: file, message: `Populated object "${next}" forbidden in reference-standard` });
    } else scanRefstdRows(v, file, next, findings);
  }
}

export function checkRefstdEmptyGrid(
  files: readonly GateFile[], provenanceBySlug: ReadonlyMap<string, ProvenanceRecordV1>, requireSigned = false,
): LicenceFinding[] {
  const refProfileFiles = files.filter((f) => f.path.startsWith("profiles/reference-standard/"));
  const refDistFiles = files.filter((f) => f.path.startsWith("dist/refstd/"));
  const refSrcFiles = files.filter((f) => f.path.startsWith("src/refstd/"));
  if (refProfileFiles.length === 0 && refDistFiles.length === 0 && refSrcFiles.length === 0) return [];
  const findings: LicenceFinding[] = [], expected = new Set(REFSTD_META_CONCEPTS);
  const mainProfile = refProfileFiles.find((f) => f.path.endsWith("/profile.yaml") || f.path.endsWith("/profile.yml"));
  if (mainProfile?.parsed && typeof mainProfile.parsed === "object") {
    const rawTypes = (mainProfile.parsed as { node_types?: unknown }).node_types;
    const actual = rawTypes && typeof rawTypes === "object" && !Array.isArray(rawTypes) ? Object.keys(rawTypes) : [];
    const extras = actual.filter((k) => !expected.has(k)), missing = REFSTD_META_CONCEPTS.filter((k) => !actual.includes(k));
    if (extras.length > 0 || missing.length > 0) {
      findings.push({ code: "LIC_REFSTD_NON_EMPTY", heuristic: "H2", path: mainProfile.path, message: `reference-standard concepts mismatch (extras=[${extras.join(",")}], missing=[${missing.join(",")}])` });
    }
  }
  for (const file of [...refProfileFiles, ...refDistFiles]) {
    if (file.parsed !== undefined) scanRefstdRows(file.parsed, file.path, "", findings);
    else if (/\.(?:js|mjs|cjs|ts)$/.test(file.path) && REFSTD_DIST_SEED_RE.test(Buffer.from(file.bytes).toString("utf8"))) {
      findings.push({ code: "LIC_REFSTD_NON_EMPTY", heuristic: "H2", path: file.path, message: "Populated row seed literal detected in dist/refstd" });
    }
  }
  const audit = provenanceBySlug.get("reference-standard")?.codeAudit;
  const auditBad = !audit || audit.auditedPaths.length === 0 || audit.moduleCount < refSrcFiles.length
    || !audit.auditor.trim() || !audit.auditedAt.trim() || !audit.finding.trim()
    || (requireSigned && (isPlaceholder(audit.auditor) || isPlaceholder(audit.auditedAt)));
  if (auditBad) findings.push({ code: "LIC_REFSTD_NON_EMPTY", heuristic: "H2", path: "registry/provenance/reference-standard/", message: "reference-standard requires a valid codeAudit block covering src/refstd" });
  return findings;
}

export function checkSectorCodeLists(
  files: readonly GateFile[], sectorSlugs: ReadonlySet<string>,
  exceptionsBySlug: ReadonlyMap<string, readonly HeuristicExceptionV1[]>, opts: GateOptions = {},
): LicenceFinding[] {
  const maxEnum = opts.maxSectorEnum ?? MAX_DEFAULT_SECTOR_ENUM, requireSigned = opts.requireSignedAttestation ?? false;
  const findings: LicenceFinding[] = [];
  const checkEnum = (file: string, slug: string, enumId: string, values: unknown[]): void => {
    const codeLike = values.some((v) => typeof v === "string" && CODE_PATTERNS.some((re) => re.test(v)));
    if ((values.length > maxEnum || codeLike) && !hasValidException(exceptionsBySlug.get(slug), { ontologyId: `sentropic.engram.${slug}`, heuristicCodes: ["H3", "LIC_CODELIST_SUSPECT"], target: enumId, requireSigned })) {
      findings.push({ code: "LIC_CODELIST_SUSPECT", heuristic: "H3", path: file, message: `Enum "${enumId}" flagged (count=${values.length}/${maxEnum}, codeLike=${codeLike})` });
    }
  };
  const visit = (node: unknown, file: string, slug: string, kp: string): void => {
    if (Array.isArray(node)) return void node.forEach((v, i) => visit(v, file, slug, `${kp}[${i}]`));
    if (node === null || typeof node !== "object") return;
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const next = kp ? `${kp}.${k}` : k;
      if (k === "enums" && v !== null && typeof v === "object" && !Array.isArray(v)) {
        for (const [enumId, def] of Object.entries(v as Record<string, unknown>)) {
          const vals = Array.isArray(def) ? def : (def as { values?: unknown })?.values;
          if (Array.isArray(vals)) checkEnum(file, slug, enumId, vals);
        }
      } else if ((k === "enum" || k === "statuses") && Array.isArray(v)) checkEnum(file, slug, next, v);
      else visit(v, file, slug, next);
    }
  };
  for (const file of files) {
    const info = pathSlug(file.path);
    if (info && info.area === "profiles" && isSectorSlug(info.slug, sectorSlugs) && file.parsed !== undefined) visit(file.parsed, file.path, info.slug, "");
  }
  return findings;
}

export function checkWireSchemas(files: readonly GateFile[]): LicenceFinding[] {
  const findings: LicenceFinding[] = [];
  const visit = (node: unknown, file: string, kp: string): void => {
    if (Array.isArray(node)) return void node.forEach((v, i) => visit(v, file, `${kp}[${i}]`));
    if (node === null || typeof node !== "object") return;
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const next = kp ? `${kp}.${k}` : k;
      if (FORBIDDEN_WIRE_KEYS.has(k)) findings.push({ code: "LIC_WIRE_SCHEMA_FORBIDDEN", heuristic: "H5", path: file, message: `Forbidden wire-marshalling key "${next}"` });
      visit(v, file, next);
    }
  };
  for (const file of files) {
    if (!file.path.startsWith("profiles/")) continue;
    if (FORBIDDEN_WIRE_EXTENSIONS.some((ext) => file.path.toLowerCase().endsWith(ext))) {
      findings.push({ code: "LIC_WIRE_SCHEMA_FORBIDDEN", heuristic: "H5", path: file.path, message: "Forbidden wire-schema file extension" });
    }
    if (file.parsed !== undefined) visit(file.parsed, file.path, "");
  }
  return findings;
}
