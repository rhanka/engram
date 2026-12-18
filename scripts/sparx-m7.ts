// Bundle with the repository's esbuild, then run with node and one XMI path.
import { readFileSync, statSync } from "node:fs";
import { checkLimit } from "../src/diagram-pivot/bounds.js";
import { runXmiM7 } from "../src/diagram-pivot/tool-written-m7.js";

const refused = (code: string) => ({ status: "refused" as const, code });

function run(args: string[]) {
  if (args.length !== 1) return refused("codec-input-missing");
  const file = args[0]!;
  const stat = statSync(file);
  if (!stat.isFile()) return refused("codec-input-invalid");
  const limit = checkLimit("file.bytes", stat.size);
  if (limit.status === "refused") return refused(limit.diagnostics[0]!.code);
  const result = runXmiM7(readFileSync(file));
  // Diagnostics may contain arbitrary input. Only these aggregates and the
  // closed diagnostic code cross the CLI boundary.
  const verdict = result.status === "ok" ? { status: result.status } : refused(result.diagnostics[0]!.code);
  if (!("source" in result)) return verdict;
  const { source, roundTrip, equal, boxes, waypoints, renamedClasses } = result;
  return { ...verdict, source, roundTrip, equal, boxes, waypoints, renamedClasses };
}

let report: ReturnType<typeof run>;
try {
  report = run(process.argv.slice(2));
} catch {
  report = refused("codec-read-malformed");
}
process.stdout.write(JSON.stringify(report) + "\n");
process.exitCode = report.status === "ok" ? 0 : 1;
