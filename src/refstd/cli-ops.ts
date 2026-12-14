// Local CLI operations (bind, check, gap) for reference-standard@1 registrations (lot R8).
import { readFileSync } from "node:fs";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { sortDiagnostics, type EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import { issueReferenceReceipt, type ReferenceReceipt } from "./check.js";
import { REFSTD_PROFILE_ID, makeRefstdDiagnostic } from "./codes.js";
import { computeGap, type GapOrganisationInput } from "./gap.js";
import { loadAndVerifyRegistration, resolveInsideRegistration, writeInsideRegistration } from "./registration.js";
import { parseLayerRows, parseNodeRows, parseRelationRows, parseStandardRows } from "./rows.js";
import { REFSTD_RULES_PIN } from "./rules.js";
import {
  DEFAULT_GAP_FILE,
  DEFAULT_ORG_FILE,
  DEFAULT_RECEIPT_FILE,
  type RefstdBindCliOptions,
  type RefstdCheckCliOptions,
  type RefstdCliResult,
  type RefstdGapCliOptions,
} from "./cli-types.js";

export * from "./cli-types.js";

function parseRefTables(files: { readonly standardsCsv: string; readonly layersCsv: string; readonly nodesCsv: string; readonly relationsCsv: string }) {
  const [s, l, n, r] = [
    parseStandardRows(files.standardsCsv),
    parseLayerRows(files.layersCsv),
    parseNodeRows(files.nodesCsv),
    parseRelationRows(files.relationsCsv),
  ];
  const diags = [...s.diagnostics, ...l.diagnostics, ...n.diagnostics, ...r.diagnostics];
  if (diags.length > 0) return { ok: false as const, diagnostics: sortDiagnostics(diags) };
  return { ok: true as const, standards: s.rows, layers: l.rows, nodes: n.rows, relations: r.rows };
}

function readContainedJson(regDir: string, relPath: string, label: string): { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly diagnostics: readonly EngramDiagnostic[] } {
  const res = resolveInsideRegistration(regDir, relPath);
  if (!res.ok) return res;
  try {
    return { ok: true, value: JSON.parse(readFileSync(res.targetPath, "utf8")) as unknown };
  } catch (err) {
    return { ok: false, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", label, err instanceof Error ? err.message : `Invalid JSON in "${relPath}".`)] };
  }
}

export function bindRegistration(opts: RefstdBindCliOptions): RefstdCliResult {
  try {
    const reg = loadAndVerifyRegistration(opts?.registrationDir, { profilePath: opts?.profilePath });
    if (!reg.ok) return { ok: false, command: "bind", exitCode: 1, diagnostics: reg.diagnostics };
    return {
      ok: true, command: "bind", exitCode: 0, registrationDir: reg.registrationDir,
      manifest: reg.manifest, profileHash: reg.boundProfile.profile_hash, boundProfile: reg.boundProfile,
    };
  } catch (err) {
    return { ok: false, command: "bind", exitCode: 1, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, err instanceof Error ? err.message : "Bind failed.")] };
  }
}

export function checkRegistration(opts: RefstdCheckCliOptions): RefstdCliResult {
  try {
    const reg = loadAndVerifyRegistration(opts?.registrationDir, { profilePath: opts?.profilePath });
    if (!reg.ok) return { ok: false, command: "check", exitCode: 1, diagnostics: reg.diagnostics };
    const parsed = parseRefTables(reg.files);
    if (!parsed.ok) return { ok: false, command: "check", exitCode: 1, diagnostics: parsed.diagnostics };
    const issued = issueReferenceReceipt({
      standards: parsed.standards, layers: parsed.layers, nodes: parsed.nodes, relations: parsed.relations,
      rulesPin: REFSTD_RULES_PIN, ...(opts.sliceNodeIds !== undefined ? { sliceNodeIds: opts.sliceNodeIds } : {}),
    });
    if (!issued.ok) return { ok: false, command: "check", exitCode: 1, diagnostics: issued.diagnostics };
    let outputPath: string | undefined;
    if (opts.write !== false) {
      const wrote = writeInsideRegistration(reg.registrationDir, opts.outPath ?? DEFAULT_RECEIPT_FILE, canonicalBytes(issued.receipt));
      if (!wrote.ok) return { ok: false, command: "check", exitCode: 1, diagnostics: wrote.diagnostics };
      outputPath = wrote.path;
    }
    return {
      ok: true, command: "check", exitCode: 0, registrationDir: reg.registrationDir,
      profileHash: reg.boundProfile.profile_hash, receipt: issued.receipt, ...(outputPath !== undefined ? { outputPath } : {}),
    };
  } catch (err) {
    return { ok: false, command: "check", exitCode: 1, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, err instanceof Error ? err.message : "Check failed.")] };
  }
}

export function gapRegistration(opts: RefstdGapCliOptions): RefstdCliResult {
  try {
    const reg = loadAndVerifyRegistration(opts?.registrationDir, { profilePath: opts?.profilePath });
    if (!reg.ok) return { ok: false, command: "gap", exitCode: 1, diagnostics: reg.diagnostics };
    if (reg.files.mappingsCsv === undefined) {
      return { ok: false, command: "gap", exitCode: 1, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", "mappings", "registration.yaml must declare files.mappings for gap.")] };
    }
    const parsed = parseRefTables(reg.files);
    if (!parsed.ok) return { ok: false, command: "gap", exitCode: 1, diagnostics: parsed.diagnostics };
    let orgInput: GapOrganisationInput;
    if (opts.organisation !== undefined) {
      orgInput = opts.organisation;
    } else {
      const orgRead = readContainedJson(reg.registrationDir, opts.orgPath ?? DEFAULT_ORG_FILE, "organisation");
      if (!orgRead.ok) return { ok: false, command: "gap", exitCode: 1, diagnostics: orgRead.diagnostics };
      orgInput = orgRead.value as GapOrganisationInput;
    }
    let receipt: ReferenceReceipt;
    if (opts.receiptPath !== undefined) {
      const recRead = readContainedJson(reg.registrationDir, opts.receiptPath, "receipt");
      if (!recRead.ok) return { ok: false, command: "gap", exitCode: 1, diagnostics: recRead.diagnostics };
      receipt = recRead.value as ReferenceReceipt;
    } else {
      const issued = issueReferenceReceipt({ standards: parsed.standards, layers: parsed.layers, nodes: parsed.nodes, relations: parsed.relations, rulesPin: REFSTD_RULES_PIN });
      if (!issued.ok) return { ok: false, command: "gap", exitCode: 1, diagnostics: issued.diagnostics };
      receipt = issued.receipt;
    }
    const gapRes = computeGap(
      { standards: parsed.standards, layers: parsed.layers, nodes: parsed.nodes, relations: parsed.relations, receipt },
      orgInput, reg.files.mappingsCsv,
      {
        ...(opts.reviewedAbsentRefIds ? { reviewedAbsentRefIds: opts.reviewedAbsentRefIds } : {}),
        ...(opts.reviewedRefIds ? { reviewedRefIds: opts.reviewedRefIds } : {}),
        ...(opts.reviewedRefLayerIds ? { reviewedRefLayerIds: opts.reviewedRefLayerIds } : {}),
      },
    );
    if (!gapRes.ok) return { ok: false, command: "gap", exitCode: 1, diagnostics: gapRes.diagnostics };
    let outputPath: string | undefined;
    if (opts.write !== false) {
      const wrote = writeInsideRegistration(reg.registrationDir, opts.outPath ?? DEFAULT_GAP_FILE, gapRes.canonicalBytes);
      if (!wrote.ok) return { ok: false, command: "gap", exitCode: 1, diagnostics: wrote.diagnostics };
      outputPath = wrote.path;
    }
    return {
      ok: true, command: "gap", exitCode: 0, registrationDir: reg.registrationDir,
      profileHash: reg.boundProfile.profile_hash, gap: gapRes.gap, canonicalBytes: gapRes.canonicalBytes,
      ...(outputPath !== undefined ? { outputPath } : {}),
    };
  } catch (err) {
    return { ok: false, command: "gap", exitCode: 1, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, err instanceof Error ? err.message : "Gap failed.")] };
  }
}
