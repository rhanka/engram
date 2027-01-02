import { archiBootstrapMismatch, archiBootstrapRecord0xy } from "../lineage-registry/archi-bootstrap.js";
import { createLineageRegistryStore, ARCHI_V1_BOOTSTRAP_RECORD } from "../lineage-registry/store.js";
import { ARCHI_BOOTSTRAP_KEY_0_2_0, ARCHI_V1_BOOTSTRAP_KEY, type LineageRegistryStoredRow } from "../lineage-registry/ports.js";
import { isRecord } from "../sheet-ontology/metamodel-rows.js";

function serialRow({ pinnedRawBytes, ...columns }: LineageRegistryStoredRow) {
  return { ...columns, pinnedRawBytes: Array.from(pinnedRawBytes) };
}

export async function migrateRegistryRows(rows: readonly unknown[]): Promise<readonly unknown[]> {
  const old = ARCHI_V1_BOOTSTRAP_RECORD;
  const tokens = [old.templateDigestSha256, old.rawSha256, old.pinsDigest, old.bundleDigest, "archi@1"].map(token => token.replace(/^sha256:/, ""));
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const key = ({ lineage, templateId, templateVersion }: Partial<LineageRegistryStoredRow>) =>
    JSON.stringify([lineage, templateId, templateVersion]);
  const legacy = key(ARCHI_V1_BOOTSTRAP_KEY), current = key(ARCHI_BOOTSTRAP_KEY_0_2_0);
  const seen = new Set<string>();
  const detached: unknown[] = [];
  let legacyRow: unknown = old;
  function dependsOnArchi(value: unknown): boolean {
    if (typeof value === "string") {
      if (tokens.some(token => value.includes(token))) return true;
      if (/^\s*[\[{]/.test(value)) {
        try { return dependsOnArchi(JSON.parse(value)); } catch { return false; }
      }
    }
    if (Array.isArray(value)) return value.some(dependsOnArchi);
    return isRecord(value) && ((value.id === "archi" && ["1", "1.0.0"].includes(String(value.version)))
      || (value.lineage === "archi" && value.templateVersion === "1.0.0")
      || Object.values(value).some(dependsOnArchi));
  }
  const converted = rows.map((row, index) => {
    if (!isRecord(row) || !Array.isArray(row.pinnedRawBytes) ||
        !row.pinnedRawBytes.every(byte => Number.isInteger(byte) && byte >= 0 && byte <= 255))
      throw new Error(`Unreadable registry bytes at /rows/${index}`);
    const coordinate = key(row);
    if (seen.has(coordinate)) throw new Error(`Duplicate registry coordinate ${coordinate}`);
    seen.add(coordinate);
    const bytes = Uint8Array.from(row.pinnedRawBytes);
    const name = `/rows/${index} ${coordinate}`;
    if (coordinate !== legacy && coordinate !== current &&
        (dependsOnArchi(row) || dependsOnArchi(decoder.decode(bytes))))
      throw new Error(`${name}: Archi dependent requires reissue`);
    if (row.writerMandate !== null && row.writerMandate !== undefined)
      throw new Error(`${name}: proof-reissue-required for delegated registry row`);
    const snapshot = { ...row, pinnedRawBytes: bytes };
    if (coordinate === legacy) {
      legacyRow = snapshot;
      return serialRow(archiBootstrapRecord0xy());
    }
    if (coordinate === current) {
      const difference = archiBootstrapMismatch(snapshot, archiBootstrapRecord0xy());
      if (difference !== undefined) throw new Error(`${name}: ${difference} differs from the locked row`);
    } else detached.push(snapshot);
    return row;
  });
  if (!seen.has(legacy) && !seen.has(current)) throw new Error("Registry copy is missing the locked Archi row");
  if (seen.has(legacy) && seen.has(current)) throw new Error("Current registry coordinate is already occupied");
  const store = createLineageRegistryStore({ storage: {
    getRow: () => legacyRow,
    listRows: () => [legacyRow, ...detached],
    putRow() { throw new Error("Registry copy is read-only"); },
  } });
  const admitted = await store.listTemplates();
  if (!admitted.ok) throw new Error(`/rows: ${admitted.diagnostics[0]?.message ?? "unverified registry copy"}`);
  return converted;
}
