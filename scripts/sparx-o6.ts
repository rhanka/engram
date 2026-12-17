import { runOefFile } from "./sparx-o6-input.js";

const result = runOefFile(process.argv.slice(2));
const refusal = result.status === "refused" ? (result.diagnostics[0]?.code ?? "codec-input-invalid") : null;
process.exitCode = refusal === null ? 0 : 1;
process.stdout.write(JSON.stringify({ ...result.counts, refusal }) + "\n");
