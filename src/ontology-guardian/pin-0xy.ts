import { isEngram0xyVersion } from "../sheet-ontology/format-version.js";
import { isDigest, type Pin } from "./types.js";

/** Checks a pin within the caller's selected family and namespace. */
export function pinProblem0xy(value: unknown, expected: Pin): string | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return "pin not an object";
  if (Object.keys(value).sort().join(",") !== "contentDigest,id,version") return "pin fields malformed";
  const pin = value as Pin;
  if (!isEngram0xyVersion(pin.version) || pin.version !== expected.version) return "pin version mismatch";
  if (pin.id !== expected.id) return "pin family mismatch";
  if (!isDigest(pin.contentDigest) || pin.contentDigest !== expected.contentDigest) return "pin digest mismatch";
  return null;
}
