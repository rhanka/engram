import { invalid } from "./diagram-pivot/check-internal.js";
import { sparxIntegrityReport } from "./diagram-pivot/sparx-carrier-verify.js";
import { verifySparxPath } from "./sparx-verify-read.js";

const args = process.argv.slice(2);
const report = args.length === 1 && args[0]
  ? verifySparxPath(args[0])
  : sparxIntegrityReport("refused", [invalid("file", "Usage: node engram-sparx-verify.mjs <exported-file>")]);
process.stdout.write(report.text + "\n");
process.exitCode = report.exitCode;
