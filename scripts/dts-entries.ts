import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Options } from "tsup";

type RequiredEntry = "time-reference" | "extraction-batch" | "linked" | "linked-node" | "session-front-contracts";

// Rollup shares declaration chunks across all entries except time-reference.
// Splitting any of those entries into independent bundles changes published bytes.
// tsup 8 creates another TS program whenever consecutive input directories
// change. Give nested entries one directory of declaration-only re-exports
// so their overlapping source graphs are checked together.
export function declarationEntries(
  entries: Record<string, string> & Record<RequiredEntry, string>,
  external: string[],
) {
  const { "time-reference": timeReference, ...shared } = entries;
  const isolated: Options[] = [{
    entry: { "time-reference": timeReference },
    format: ["esm"],
    dts: { only: true, compilerOptions: { types: ["node"] } },
    target: "node20",
    external,
  }];

  mkdirSync(".metafiles", { recursive: true });
  const dir = mkdtempSync(".metafiles/dts-");
  process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
  const nested: Record<string, string> = {};
  for (const [name, source] of Object.entries(shared)) {
    if (!source.slice("src/".length).includes("/")) continue;
    const file = join(dir, basename(name) + ".ts");
    const from = `from "../../${source.replace(/\.ts$/, ".js")}";\n`;
    const defaultExport = name === "registry/manifest" ? `export { default } ${from}` : "";
    writeFileSync(file, `${defaultExport}export * ${from}`, { flag: "wx" });
    nested[name] = file;
    delete shared[name];
  }

  // Keep extraction-batch and the linked entries in their original TS
  // program to preserve the order of inferred unions in linked.d.ts.
  const { "extraction-batch": batch, linked, "linked-node": node, "session-front-contracts": front, ...first } = shared;
  const sharedDtsEntries = {
    ...first, ...nested, "extraction-batch": batch, linked, "linked-node": node, "session-front-contracts": front,
  };
  return { sharedDtsEntries, isolated };
}
