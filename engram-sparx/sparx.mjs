#!/usr/bin/env node
// @ts-check
// engram-sparx loader CLI. See README.md.
//   node scripts/sparx/sparx.mjs bundle <entryDir> [options]      engram bundle -> model -> .js + .xmi
//   node scripts/sparx/sparx.mjs emit <model.json> [options]      any engram-sparx-model/1 file
//   node scripts/sparx/sparx.mjs views <viewsDir> [options]       ArchiMate views (one JSON per view) -> one model
//   node scripts/sparx/sparx.mjs model <entryDir>                 print the engram-sparx-model/1 JSON
// Options: --name N (output file name)  --entry E (the model's own engram entry)  --provenance PROVENANCE.json
//   --reference E[,E2] (entries imported beforehand; the set <out>/<E>.set.json, .model.json, .js, .xmi must exist)
//   --note-view DIAGRAM[,D2] (note-centred layout for these diagrams)  --out DIR (required)  --erd-style entity|table
//   --root-notes TEXT (bundle, views: the root package notes, {id} replaced by the entry or set name)
//   --layouts DIR (views: <DIR>/<view id>.layout.json places the diagram objects)  --layout-scale N (default 1)
//   --log-file (the builder also writes its report to a new file in the user's temp folder; off by default)
// Writes <N>.model.json, <N>.js, <N>.xmi and their manifest <N>.set.json into DIR (the caller chooses it: no default),
// only when every check passes. The files are replaced one after the other, not as a transaction: outputs are
// disposable and regenerable, and a set its manifest does not describe is refused where it is consumed
// (loadPrerequisite, verify). See README, Output rules.
// The loader is in lib/generation.mjs (generate, publish, prerequisites), lib/output.mjs (the output directory) and
// cli.mjs (the command line); this module re-exports them and runs the command line.
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { main } from "./cli.mjs";

export { main } from "./cli.mjs";
export { generate, inMemoryPrerequisite, loadPrerequisite, publish } from "./lib/generation.mjs";
export { assertSafeOutput } from "./lib/output.mjs";

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(`error: ${e.message}`); process.exitCode = 1; }
}
