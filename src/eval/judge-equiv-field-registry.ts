import { canonicalBytes } from "../ontology-guardian/canonical.js";
import { fail, indexUnresolved, snapArray, snapRecord } from "./judge-equiv-closed.js";
import type { DeterministicUnresolvedRow } from "./judge-ext-registry-types.js";
import type { Digest } from "./judge-ext-types.js";

const UNRESOLVED = "INVALID_DETERMINISTIC_UNRESOLVED" as const;
const ROW_KEYS = ["schema", "cardDigest", "sourceSha256", "unitId", "code", "loci", "kind", "endpointIds"] as const;

export function fieldUnresolvedIndex(raw: unknown, cardDigest: Digest) {
  const rows = snapArray(raw, UNRESOLVED).map((rawRow) => {
    const row = snapRecord(rawRow, ROW_KEYS, ["fieldPath", "relatedClassUnitIds"], UNRESOLVED);
    row.loci = snapArray(row.loci, UNRESOLVED);
    row.endpointIds = snapArray(row.endpointIds, UNRESOLVED);
    if (Object.hasOwn(row, "relatedClassUnitIds")) {
      row.relatedClassUnitIds = snapArray(row.relatedClassUnitIds, UNRESOLVED);
    }
    return row;
  });
  const index = indexUnresolved(rows, cardDigest);
  try {
    canonicalBytes(rows);
  } catch {
    fail(UNRESOLVED);
  }
  return index;
}

export function matchFieldUnresolved(
  index: ReadonlyMap<string, DeterministicUnresolvedRow>, unitId: string, sourceSha256: Digest,
  kind: "event-pair" | "field-value", path: string,
) {
  const row = index.get(unitId);
  if (row && (row.sourceSha256 !== sourceSha256 || row.kind !== kind || (row.kind === "field-value" && row.fieldPath !== path))) {
    fail(UNRESOLVED, { conflicts: [unitId] });
  }
  return row;
}
