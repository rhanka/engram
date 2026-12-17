import { readFileSync } from "node:fs";
import { invalid, missing, refuse } from "../src/diagram-pivot/check-internal.js";
import { runOefO6 } from "../src/diagram-pivot/oef/oef-ea-gate.js";

export function runOefFile(args: readonly string[]) {
  if (args.length !== 1) return { ...refuse([invalid("file", "expected one file")]), counts: {} };
  let bytes: Uint8Array;
  try {
    bytes = readFileSync(args[0]!);
  } catch {
    return { ...refuse([missing("file", "cannot read the file")]), counts: {} };
  }
  return runOefO6(bytes);
}
