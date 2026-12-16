// @ts-check
// The command line of the loader (see sparx.mjs for the commands and options).
import { existsSync, readFileSync } from "node:fs";
import { fromBundle } from "./lib/from-bundle.mjs";
import { fromViews } from "./lib/from-views.mjs";
import { generate, loadPrerequisite, publish } from "./lib/generation.mjs";
import { normalize } from "./lib/model.mjs";
import { assertSafeOutput } from "./lib/output.mjs";
import { effectiveReferences } from "./lib/plan.mjs";

/**
 * Run one command of the loader.
 * @param {string[]} argv the arguments after the script name
 * @returns {number} the exit code
 */
export function main(argv) {
  const [command, source, ...rest] = argv;
  const opt = (flag) => (rest.includes(flag) ? rest[rest.indexOf(flag) + 1] : undefined);
  // A list option may be given as E1,E2 or repeated (--reference E1 --reference E2): every occurrence counts.
  const list = (flag) => rest.flatMap((a, i) => (a === flag ? String(rest[i + 1] ?? "").split(",") : [])).filter(Boolean);
  if (!["bundle", "emit", "views", "model"].includes(command) || !source || (command !== "model" && !opt("--out"))) {
    console.error("usage: sparx.mjs bundle <entryDir> | emit <model.json> | views <viewsDir> | model <entryDir>  --out DIR (not for model) [--name N] [--layouts DIR] [--layout-scale N] [--entry E] [--provenance FILE] [--reference E] [--note-view D] [--root-notes TEXT] [--log-file] [--erd-style entity|table]");
    return 2;
  }
  const notes = opt("--root-notes") === undefined ? {} : { notes: opt("--root-notes") };
  const views = command === "views" ? fromViews(source, { layouts: opt("--layouts"), scale: opt("--layout-scale") === undefined ? 1 : Number(opt("--layout-scale")), ...notes }) : null;
  const input = views ? views.model : command === "emit" ? JSON.parse(readFileSync(source, "utf8")) : fromBundle(source, notes);
  if (command === "model") { console.log(JSON.stringify(input, null, 2)); return 0; }
  const erdStyle = opt("--erd-style") ?? "entity";
  if (!["entity", "table"].includes(erdStyle)) { console.error(`unknown --erd-style ${erdStyle}`); return 2; }
  // Every input, down to each file the views adapter read (views and resolved layout files): the output directory may
  // not lie inside one, and no destination may be one.
  const inputs = [source, ...(opt("--provenance") ? [opt("--provenance")] : []), ...(views && opt("--layouts") && existsSync(opt("--layouts")) ? [opt("--layouts")] : []), ...(views ? views.files : [])];
  const out = assertSafeOutput(opt("--out"), inputs);
  const fingerprint = opt("--provenance") ? String(JSON.parse(readFileSync(opt("--provenance"), "utf8")).fingerprint ?? "") : undefined;

  // One effective reference list (model + CLI). The artefacts of each referenced entry come from the output directory:
  // its builder and XMI for the rehearsal, its model for the fingerprint this model is built against.
  const declared = effectiveReferences(normalize(input).model, list("--reference").map((entry) => ({ entry, fingerprint: "" })));
  const prerequisites = [], references = [];
  for (const r of declared) {
    const loaded = loadPrerequisite(out, r.entry);
    if (r.fingerprint && r.fingerprint !== loaded.fingerprint) throw new Error(`reference ${r.entry}: the model declares ${r.fingerprint} but ${out} holds ${loaded.fingerprint}`);
    references.push({ entry: r.entry, fingerprint: loaded.fingerprint });
    prerequisites.push(loaded);
  }

  const g = generate(input, { name: opt("--name"), entry: opt("--entry"), fingerprint, erdStyle, references, noteViews: list("--note-view"), logFile: rest.includes("--log-file"), prerequisites });
  const e = g.plan.expect;
  console.log(`${g.plan.entry} @ ${g.plan.fingerprint}`);
  const of = (list, n) => list.filter((x) => x.ref && x.owner === n.entry).length;
  for (const n of g.plan.needs) console.log(`requires ${n.entry} @ ${n.fingerprint} imported first: ${of(g.plan.elements, n)} elements and ${of(g.plan.connectors, n)} connectors referenced, not re-created`);
  console.log(`${e.elements} elements, ${e.attributes} attributes, ${e.connectors} connectors, ${e.noteLinks} note links, ${e.diagrams} diagram(s), ${e.diagramObjects} diagram objects, ${e.tags} engram_id tagged values`);
  for (const w of [...(views ? views.warnings : []), ...g.warnings]) console.log(`  warning: ${w}`);
  for (const r of g.results) console.log(`  ${r.ok ? "ok  " : "FAIL"} ${r.check}${r.detail ? ` - ${r.detail}` : ""}`);
  if (!g.results.every((r) => r.ok)) { console.error("verification failed: nothing was written"); return 1; }
  // The paths of the prerequisite artefacts were captured by loadPrerequisite() and travel with g: publish() protects them.
  for (const line of publish(g, out, inputs)) console.log(`  wrote ${line}`);
  return 0;
}
