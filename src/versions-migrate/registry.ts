import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { ARCHI1_DECLARATION } from "../ontology-guardian/archi-profile.js";
import { archiBootstrapRecord0xy, legacyArchiBootstrapColumns } from "../lineage-registry/archi-bootstrap.js";
import { ARCHI_BOOTSTRAP_KEY_0_2_0, ARCHI_V1_BOOTSTRAP_KEY, type LineageRegistryStoredRow } from "../lineage-registry/ports.js";
import { isRecord } from "../sheet-ontology/metamodel-rows.js";

function serialRow({ pinnedRawBytes, ...columns }: LineageRegistryStoredRow) {
  return { ...columns, pinnedRawBytes: Array.from(pinnedRawBytes) };
}

export function migrateRegistryRows(rows: readonly unknown[]): readonly unknown[] {
  const old = serialRow({ ...legacyArchiBootstrapColumns(), pinnedRawBytes: new TextEncoder().encode(canonicalBytes(ARCHI1_DECLARATION)) });
  const current = serialRow(archiBootstrapRecord0xy());
  const expectedOld = canonicalBytes(old), expectedCurrent = canonicalBytes(current);
  const seen = new Set<string>();
  let moved = false;
  const converted = rows.map((row, index) => {
    if (!isRecord(row) || typeof row.lineage !== "string" || typeof row.templateId !== "string" || typeof row.templateVersion !== "string")
      throw new Error(`Unreadable registry coordinate at /rows/${index}`);
    const key = { lineage: row.lineage, templateId: row.templateId, templateVersion: row.templateVersion };
    const coordinate = canonicalBytes(key);
    if (seen.has(coordinate)) throw new Error(`Duplicate registry coordinate ${coordinate}`);
    seen.add(coordinate);
    if (coordinate === canonicalBytes(ARCHI_V1_BOOTSTRAP_KEY)) {
      if (canonicalBytes(row) !== expectedOld) throw new Error("Legacy Archi bootstrap columns or raw bytes differ from the locked row");
      moved = true;
      return current;
    }
    if (coordinate === canonicalBytes(ARCHI_BOOTSTRAP_KEY_0_2_0) && canonicalBytes(row) !== expectedCurrent)
      throw new Error("Current Archi bootstrap columns or raw bytes differ from the locked row");
    return row;
  });
  if (!moved) {
    if (!seen.has(canonicalBytes(ARCHI_BOOTSTRAP_KEY_0_2_0))) throw new Error("Registry copy is missing the locked Archi row");
    return rows;
  }
  if (seen.has(canonicalBytes(ARCHI_BOOTSTRAP_KEY_0_2_0))) throw new Error("Current registry coordinate is already occupied");
  for (const row of converted) {
    if (row === current) continue;
    const text = canonicalBytes(row);
    if ([old.templateDigestSha256, old.rawSha256, old.pinsDigest, old.bundleDigest, "archi@1", '"archi","version":"1.0.0"'].some(token => text.includes(token)))
      throw new Error("Registry copy contains an Archi dependent that requires reissue");
  }
  return converted;
}
