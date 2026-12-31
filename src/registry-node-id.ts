import { normalizeIdPart } from "./node-id.js";

export function registrySeedNodeId(registryId: string, recordId: string): string {
  return `registry_${normalizeIdPart(registryId)}_${normalizeIdPart(recordId)}`;
}
