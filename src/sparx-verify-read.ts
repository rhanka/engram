// Bounded Node I/O for both hosts. The diagram-pivot verifier only sees bytes.
import { readFileSync, statSync } from "node:fs";
import { checkLimit } from "./diagram-pivot/bounds.js";
import { invalid } from "./diagram-pivot/check-internal.js";
import { sparxIntegrityReport, type SparxVerifyReport } from "./diagram-pivot/sparx-carrier-verify.js";
import { verifySparxFile } from "./diagram-pivot/sparx-verify-file.js";

export function verifySparxPath(file: string): SparxVerifyReport {
  try {
    const stat = statSync(file);
    if (!stat.isFile()) return sparxIntegrityReport("refused", [invalid("file", "expected a regular file")]);
    const limit = checkLimit("file.bytes", stat.size);
    if (limit.status === "refused") return sparxIntegrityReport("refused", limit.diagnostics);
    return verifySparxFile(readFileSync(file));
  } catch {
    return sparxIntegrityReport("refused", [invalid("file", "the export could not be read")]);
  }
}
