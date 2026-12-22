/** Provenance closure (H6) and unified G-LIC-7 runner for @sentropic/engram-ontologies. */
import type { OntologyCatalogueV1 } from "../catalogue-types.js";
import type { HeuristicExceptionV1, ProvenanceRecordV1 } from "../provenance-types.js";
import { validateAgainstSchema, type JsonSchemaObject } from "../schema-validator.js";
import {
  checkRestrictedMarkers, checkSectorProse, isPlaceholder, isSectorSlug, sha256Hex,
  type GateFile, type GateOptions, type LicenceFinding,
} from "./heuristics-content.js";
import { checkRefstdEmptyGrid, checkSectorCodeLists, checkWireSchemas } from "./heuristics-structure.js";

export const ALLOWED_SECTOR_SOURCE_BASES: ReadonlySet<string> = new Set([
  "free-regime/engram-authored",
  "public-legislation-or-regulator-open-text/engram-structured",
]);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const extractProvenanceSchema = (catalogueSchema: JsonSchemaObject): JsonSchemaObject => {
  const defs = (catalogueSchema.$defs ?? {}) as Record<string, JsonSchemaObject>;
  return { $defs: defs, ...defs.provenanceRecord };
};

export interface ProvenanceValidationOptions {
  readonly path?: string;
  readonly expectedOntologyId?: string;
  readonly expectedOntologyVersion?: string;
  readonly isSector?: boolean;
  readonly requireCodeAudit?: boolean;
  readonly minModuleCount?: number;
  readonly requireSignedAttestation?: boolean;
}

export function validateProvenanceRecord(
  record: unknown, catalogueSchema: JsonSchemaObject, opts: ProvenanceValidationOptions = {},
): LicenceFinding[] {
  const path = opts.path ?? "provenance.v1.json", findings: LicenceFinding[] = [];
  const push = (message: string): void => void findings.push({ code: "LIC_PROVENANCE_MISSING", heuristic: "H6", path, message });
  const schemaRes = validateAgainstSchema(extractProvenanceSchema(catalogueSchema), record);
  if (!schemaRes.ok) { for (const err of schemaRes.errors) push(`Provenance schema invalid: ${err}`); return findings; }
  const prov = record as ProvenanceRecordV1, signed = opts.requireSignedAttestation ?? false;
  if (opts.expectedOntologyId && prov.ontologyId !== opts.expectedOntologyId) push(`ontologyId "${prov.ontologyId}" != "${opts.expectedOntologyId}"`);
  if (opts.expectedOntologyVersion && prov.ontologyVersion !== opts.expectedOntologyVersion) push(`ontologyVersion "${prov.ontologyVersion}" != "${opts.expectedOntologyVersion}"`);
  if (!prov.attester.trim() || (signed && isPlaceholder(prov.attester))) push("Missing or placeholder attester");
  const dateOk = signed ? (!isPlaceholder(prov.attestedAt) && ISO_DATE_RE.test(prov.attestedAt)) : (isPlaceholder(prov.attestedAt) || ISO_DATE_RE.test(prov.attestedAt));
  if (!prov.attestedAt.trim() || !dateOk) push("Missing, unsigned, or invalid attestedAt date");
  if (opts.isSector) {
    if (!ALLOWED_SECTOR_SOURCE_BASES.has(prov.sourceBasis)) push(`Forbidden sourceBasis "${prov.sourceBasis}" for sector ontology`);
    const cr = prov.cleanRoomAttestation;
    if (!cr.noVerbatimStandardDefinitions || !cr.noLicensedCodeLists || !cr.noLicensedMessageSchemas || !cr.emptyMetamodelOrCleanRoomDomain) {
      push("All cleanRoomAttestation flags must be true for sector ontology");
    }
  }
  const minMods = opts.minModuleCount ?? 0;
  if (opts.requireCodeAudit || (minMods > 0 && !prov.codeAudit)) {
    const a = prov.codeAudit;
    if (!a) push("Missing required codeAudit block");
    else if (a.moduleCount < minMods || !a.auditor.trim() || !a.auditedAt.trim() || !a.finding.trim() || (signed && (isPlaceholder(a.auditor) || isPlaceholder(a.auditedAt) || !ISO_DATE_RE.test(a.auditedAt)))) {
      push("Incomplete or unsigned codeAudit");
    }
  }
  return findings;
}

export function checkTarballProvenanceAndInventory(
  files: readonly GateFile[], catalogueSchema: JsonSchemaObject, sectorSlugs: Set<string>, opts: GateOptions = {},
): { findings: LicenceFinding[]; provenanceBySlug: Map<string, ProvenanceRecordV1>; exceptionsBySlug: Map<string, readonly HeuristicExceptionV1[]> } {
  const findings: LicenceFinding[] = [], provenanceBySlug = new Map<string, ProvenanceRecordV1>();
  const exceptionsBySlug = new Map<string, readonly HeuristicExceptionV1[]>(), byPath = new Map(files.map((f) => [f.path, f]));
  const profilePaths = new Set(files.filter((f) => f.path.startsWith("profiles/")).map((f) => f.path));
  const catFile = byPath.get("registry/catalogue.v1.json");
  if (!catFile) {
    if (profilePaths.size > 0) findings.push({ code: "LIC_PROVENANCE_MISSING", heuristic: "H6", path: "registry/catalogue.v1.json", message: "Missing catalogue manifest for profile files" });
    return { findings, provenanceBySlug, exceptionsBySlug };
  }
  const cat = (catFile.parsed ?? JSON.parse(Buffer.from(catFile.bytes).toString("utf8"))) as OntologyCatalogueV1, indexed = new Set<string>();
  for (const ont of cat.ontologies ?? []) for (const ed of ont.editions ?? []) {
    const slug = ont.pinId;
    for (const ref of ed.files ?? []) {
      if (!ref.path.startsWith("profiles/")) continue;
      indexed.add(ref.path);
      const f = byPath.get(ref.path);
      if (!f || sha256Hex(f.bytes) !== ref.sha256) findings.push({ code: "LIC_PROVENANCE_MISSING", heuristic: "H6", path: ref.path, message: !f ? "Indexed profile file missing from tarball" : "Profile file sha256 mismatch against catalogue" });
    }
    const provFile = byPath.get(ed.provenanceRef.path);
    if (!provFile) { findings.push({ code: "LIC_PROVENANCE_MISSING", heuristic: "H6", path: ed.provenanceRef.path, message: "Missing provenance file" }); continue; }
    if (sha256Hex(provFile.bytes) !== ed.provenanceRef.sha256) findings.push({ code: "LIC_PROVENANCE_MISSING", heuristic: "H6", path: ed.provenanceRef.path, message: "Provenance sha256 mismatch against catalogue" });
    const provDoc = provFile.parsed ?? JSON.parse(Buffer.from(provFile.bytes).toString("utf8"));
    const srcSlug = slug === "reference-standard" ? "refstd" : slug, srcCount = files.filter((f) => f.path.startsWith(`src/${srcSlug}/`)).length;
    const sector = isSectorSlug(slug, sectorSlugs) || (provDoc as ProvenanceRecordV1)?.sourceBasis === "public-legislation-or-regulator-open-text/engram-structured";
    if (sector) sectorSlugs.add(slug);
    findings.push(...validateProvenanceRecord(provDoc, catalogueSchema, {
      path: ed.provenanceRef.path, expectedOntologyId: ed.id, expectedOntologyVersion: ed.ontologyVersion,
      isSector: sector, requireCodeAudit: srcCount > 0 || (slug === "reference-standard" && files.some((f) => f.path.startsWith("dist/refstd/"))),
      minModuleCount: srcCount, requireSignedAttestation: (opts.requireSignedAttestation ?? false) || (sector && ed.lifecycle === "published"),
    }));
    if (provDoc && typeof provDoc === "object") { provenanceBySlug.set(slug, provDoc as ProvenanceRecordV1); exceptionsBySlug.set(slug, (provDoc as ProvenanceRecordV1).heuristicExceptions ?? []); }
  }
  for (const rel of profilePaths) if (!indexed.has(rel)) findings.push({ code: "LIC_PROVENANCE_MISSING", heuristic: "H6", path: rel, message: "Unindexed profile file under profiles/" });
  return { findings, provenanceBySlug, exceptionsBySlug };
}

export function runLicenceGate(input: {
  readonly files: readonly GateFile[]; readonly catalogueSchema: JsonSchemaObject; readonly options?: GateOptions;
}): { readonly ok: boolean; readonly findings: readonly LicenceFinding[] } {
  const opts = input.options ?? {}, sectorSlugs = new Set<string>(opts.sectorSlugs ?? []);
  const h6 = checkTarballProvenanceAndInventory(input.files, input.catalogueSchema, sectorSlugs, opts);
  const findings: LicenceFinding[] = [
    ...h6.findings,
    ...checkRestrictedMarkers(input.files, sectorSlugs, opts),
    ...checkRefstdEmptyGrid(input.files, h6.provenanceBySlug, opts.requireSignedAttestation ?? false),
    ...checkSectorCodeLists(input.files, sectorSlugs, h6.exceptionsBySlug, opts),
    ...checkSectorProse(input.files, sectorSlugs, h6.exceptionsBySlug, opts),
    ...checkWireSchemas(input.files),
  ];
  return { ok: findings.length === 0, findings };
}
