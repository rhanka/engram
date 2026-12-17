import type { By } from "./contracts.js";

// Pivot identifiers can also be names inherited from Object.prototype.
export function own<T>(record: By<T> | undefined, key: string): T | undefined {
  return record && Object.hasOwn(record, key) ? record[key] : undefined;
}
