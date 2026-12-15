// Local CLI operations (bind, check, gap) for reference-standard@1 registrations (lot R8).
import { readFileSync } from "node:fs";
import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { sortDiagnostics, type EngramDiagnostic } from "../ontology-guardian/diagnostics.js";
import { issueReferenceReceipt, type ReferenceReceipt } from "./check.js";
import { REFSTD_PROFILE_ID, makeRefstdDiagnostic } from "./codes.js";
import { computeGap, type GapOrganisationInput } from "./gap.js";
import { clonePlain, loadAndVerifyRegistration, resolveInsideRegistration, snapshotClosedOpts, snapshotStringArray, writeInsideRegistration } from "./registration.js";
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
  const [s, l, n, r] = [parseStandardRows(files.standardsCsv), parseLayerRows(files.layersCsv), parseNodeRows(files.nodesCsv), parseRelationRows(files.relationsCsv)];
  const diags = [...s.diagnostics, ...l.diagnostics, ...n.diagnostics, ...r.diagnostics];
  if (diags.length > 0) return { ok: false as const, diagnostics: sortDiagnostics(diags) };
  return { ok: true as const, standards: s.rows, layers: l.rows, nodes: n.rows, relations: r.rows };
}

function readContainedJson(regDir: string, relPath: string, label: string): { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly diagnostics: readonly EngramDiagnostic[] } {
  const res = resolveInsideRegistration(regDir, relPath); if (!res.ok) return res;
  try { return { ok: true, value: JSON.parse(readFileSync(res.targetPath, "utf8")) as unknown }; }
  catch (err) { return { ok: false, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", label, err instanceof Error ? err.message : `Invalid JSON in "${relPath}".`)] }; }
}

const invalidOpts = (command: "bind" | "check" | "gap", message: string): RefstdCliResult => ({ ok: false, command, exitCode: 1, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, message)] });

export function bindRegistration(opts: RefstdBindCliOptions): RefstdCliResult {
  try {
    const snap = snapshotClosedOpts(opts, ["registrationDir", "profilePath"]);
    if (snap === null) return invalidOpts("bind", "Invalid bind options.");
    const reg = loadAndVerifyRegistration(snap.registrationDir as string, { profilePath: snap.profilePath as string | undefined });
    if (!reg.ok) return { ok: false, command: "bind", exitCode: 1, diagnostics: reg.diagnostics };
    return clonePlain({ ok: true, command: "bind", exitCode: 0, registrationDir: reg.registrationDir, manifest: reg.manifest, profileHash: reg.boundProfile.profile_hash, boundProfile: reg.boundProfile });
  } catch (err) {
    return { ok: false, command: "bind", exitCode: 1, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, err instanceof Error ? err.message : "Bind failed.")] };
  }
}

export function checkRegistration(opts: RefstdCheckCliOptions): RefstdCliResult {
  try {
    const snap = snapshotClosedOpts(opts, ["registrationDir", "profilePath", "outPath", "write", "sliceNodeIds"]);
    const sliceNodeIds = snap?.sliceNodeIds === undefined ? undefined : snapshotStringArray(snap.sliceNodeIds);
    if (snap === null || (snap.sliceNodeIds !== undefined && sliceNodeIds === null) || (snap.write !== undefined && typeof snap.write !== "boolean") || (snap.outPath !== undefined && typeof snap.outPath !== "string")) {
      return invalidOpts("check", "Invalid check options.");
    }
    const writeOpt = snap.write as boolean | undefined; const outPath = snap.outPath as string | undefined;
    const reg = loadAndVerifyRegistration(snap.registrationDir as string, { profilePath: snap.profilePath as string | undefined });
    if (!reg.ok) return { ok: false, command: "check", exitCode: 1, diagnostics: reg.diagnostics };
    const parsed = parseRefTables(reg.files);
    if (!parsed.ok) return { ok: false, command: "check", exitCode: 1, diagnostics: parsed.diagnostics };
    const issued = issueReferenceReceipt({
      standards: parsed.standards, layers: parsed.layers, nodes: parsed.nodes, relations: parsed.relations,
      rulesPin: REFSTD_RULES_PIN, ...(sliceNodeIds ? { sliceNodeIds } : {}),
    });
    if (!issued.ok) return { ok: false, command: "check", exitCode: 1, diagnostics: issued.diagnostics };
    let outputPath: string | undefined;
    if (writeOpt !== false) {
      const wrote = writeInsideRegistration(reg.registrationDir, outPath ?? DEFAULT_RECEIPT_FILE, canonicalBytes(issued.receipt));
      if (!wrote.ok) return { ok: false, command: "check", exitCode: 1, diagnostics: wrote.diagnostics };
      outputPath = wrote.path;
    }
    return clonePlain({
      ok: true, command: "check", exitCode: 0, registrationDir: reg.registrationDir,
      profileHash: reg.boundProfile.profile_hash, receipt: issued.receipt, ...(outputPath !== undefined ? { outputPath } : {}),
    });
  } catch (err) {
    return { ok: false, command: "check", exitCode: 1, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, err instanceof Error ? err.message : "Check failed.")] };
  }
}

export function gapRegistration(opts: RefstdGapCliOptions): RefstdCliResult {
  try {
    const snap = snapshotClosedOpts(opts, ["registrationDir", "profilePath", "orgPath", "organisation", "receiptPath", "outPath", "write", "reviewedAbsentRefIds", "reviewedRefIds", "reviewedRefLayerIds"]);
    let arrBad = false;
    const arrOf = (v: unknown): string[] | undefined => { if (v === undefined) return undefined; const a = snapshotStringArray(v); if (a === null) arrBad = true; return a ?? undefined; };
    const reviewedAbsent = snap === null ? undefined : arrOf(snap.reviewedAbsentRefIds);
    const reviewedRefs = snap === null ? undefined : arrOf(snap.reviewedRefIds);
    const reviewedLayers = snap === null ? undefined : arrOf(snap.reviewedRefLayerIds);
    if (snap === null || arrBad
      || (snap.write !== undefined && typeof snap.write !== "boolean") || (snap.outPath !== undefined && typeof snap.outPath !== "string")
      || (snap.orgPath !== undefined && typeof snap.orgPath !== "string") || (snap.receiptPath !== undefined && typeof snap.receiptPath !== "string")) {
      return invalidOpts("gap", "Invalid gap options.");
    }
    let orgClone: GapOrganisationInput | undefined;
    if (snap.organisation !== undefined) { try { orgClone = structuredClone(snap.organisation) as GapOrganisationInput; } catch { return invalidOpts("gap", "Invalid gap options."); } }
    const writeOpt = snap.write as boolean | undefined; const outPath = snap.outPath as string | undefined;
    const reg = loadAndVerifyRegistration(snap.registrationDir as string, { profilePath: snap.profilePath as string | undefined });
    if (!reg.ok) return { ok: false, command: "gap", exitCode: 1, diagnostics: reg.diagnostics };
    if (reg.files.mappingsCsv === undefined) {
      return { ok: false, command: "gap", exitCode: 1, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", "mappings", "registration.yaml must declare files.mappings for gap.")] };
    }
    const parsed = parseRefTables(reg.files);
    if (!parsed.ok) return { ok: false, command: "gap", exitCode: 1, diagnostics: parsed.diagnostics };
    let orgInput: GapOrganisationInput;
    if (orgClone !== undefined) {
      orgInput = orgClone;
    } else {
      const orgRead = readContainedJson(reg.registrationDir, (snap.orgPath as string | undefined) ?? DEFAULT_ORG_FILE, "organisation");
      if (!orgRead.ok) return { ok: false, command: "gap", exitCode: 1, diagnostics: orgRead.diagnostics };
      orgInput = orgRead.value as GapOrganisationInput;
    }
    let receipt: ReferenceReceipt;
    if (snap.receiptPath !== undefined) {
      const recRead = readContainedJson(reg.registrationDir, snap.receiptPath as string, "receipt");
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
        ...(reviewedAbsent !== undefined ? { reviewedAbsentRefIds: reviewedAbsent } : {}),
        ...(reviewedRefs !== undefined ? { reviewedRefIds: reviewedRefs } : {}),
        ...(reviewedLayers !== undefined ? { reviewedRefLayerIds: reviewedLayers } : {}),
      },
    );
    if (!gapRes.ok) return { ok: false, command: "gap", exitCode: 1, diagnostics: gapRes.diagnostics };
    let outputPath: string | undefined;
    if (writeOpt !== false) {
      const wrote = writeInsideRegistration(reg.registrationDir, outPath ?? DEFAULT_GAP_FILE, gapRes.canonicalBytes);
      if (!wrote.ok) return { ok: false, command: "gap", exitCode: 1, diagnostics: wrote.diagnostics };
      outputPath = wrote.path;
    }
    return clonePlain({
      ok: true, command: "gap", exitCode: 0, registrationDir: reg.registrationDir,
      profileHash: reg.boundProfile.profile_hash, gap: gapRes.gap, canonicalBytes: gapRes.canonicalBytes,
      ...(outputPath !== undefined ? { outputPath } : {}),
    });
  } catch (err) {
    return { ok: false, command: "gap", exitCode: 1, diagnostics: [makeRefstdDiagnostic("refstd-input-invalid", REFSTD_PROFILE_ID, err instanceof Error ? err.message : "Gap failed.")] };
  }
}
