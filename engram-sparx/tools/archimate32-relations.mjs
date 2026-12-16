#!/usr/bin/env node
// @ts-check
// Derives lib/archimate32-relations.json, the ArchiMate 3.2 relationship table of the element and relationship types
// this loader supports, from Archi's relationship matrix, pinned to one commit and checked by its SHA-256.
//   curl -fsSL -o <dir>/relationships.xml \
//     https://raw.githubusercontent.com/archimatetool/archi/2e3c4235acce74aeeedba8026b7c721d16b0cf84/com.archimatetool.model/model/relationships.xml
//   node scripts/sparx/tools/archimate32-relations.mjs <dir>/relationships.xml            writes the table
//   node scripts/sparx/tools/archimate32-relations.mjs <dir>/relationships.xml --check    compares, writes nothing
// A file of other bytes than the pinned ones is refused: another Archi version means a new pin, decided on purpose.
// Only the derived facts for the 29 x 29 element types and the 11 relationship types below are kept, not Archi's file.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { SaxesParser } from "saxes";

export const SOURCE = {
  project: "Archi (archimatetool/archi)",
  tag: "release_5.12.1",
  commit: "2e3c4235acce74aeeedba8026b7c721d16b0cf84",
  path: "com.archimatetool.model/model/relationships.xml",
  url: "https://raw.githubusercontent.com/archimatetool/archi/2e3c4235acce74aeeedba8026b7c721d16b0cf84/com.archimatetool.model/model/relationships.xml",
  sha256: "82cc8d11b174f3edf700fc8d6e3e061d4d9d8e65e5ec0f3c323d94f98a2681e7",
  keysPath: "com.archimatetool.model/model/relationships-keys.xml",
  keysSha256: "19d86924efc3364d26c162fe4e6643f37fd9493a0effc80ce5e2aa648fb6803e",
  matrixVersion: "3.2",
  licence: "MIT (com.archimatetool.model/LICENSE.txt at that commit: Copyright (c) 2013-2026 Phillip Beauvoir, Jean-Baptiste Sarrodie, The Open Group; permission notice included by reference to that file)",
  kept: "only the derived fact table below (which relationship Archi's ArchiMate 3.2 matrix allows between two of the supported element types); not Archi's file",
  normative: "Archi's matrix implements Appendix B of the ArchiMate 3.2 specification; it is not checked here against the normative text (README, Assumed)",
};
export const ELEMENTS = ["BusinessObject", "DataObject", "Contract", "Grouping", "ApplicationComponent", "ApplicationFunction", "Gap", "Principle", "Constraint", "Assessment",
  "ApplicationInterface", "Plateau", "WorkPackage", "Deliverable", "ImplementationEvent",
  // added for the V8 view sets (2026-12-15), EXPERIMENTAL: not created nor read back on EA 17.1
  "BusinessProcess", "BusinessRole", "BusinessActor", "BusinessFunction", "BusinessService", "BusinessInterface", "BusinessCollaboration",
  "Capability", "ValueStream", "Value", "Driver", "Stakeholder", "Goal", "Outcome"];
export const RELATIONS = ["Association", "Composition", "Aggregation", "Specialization", "Realization", "Flow", "Access", "Serving", "Triggering", "Assignment", "Influence"];
// Archi's key letters (relationships-keys.xml, keysPath, pinned by keysSha256).
// The test "independent derivation" reads them from that file instead, and compares.
const LETTER = { Association: "o", Composition: "c", Aggregation: "g", Specialization: "s", Realization: "r", Flow: "f", Access: "a", Serving: "v", Triggering: "t", Assignment: "i", Influence: "n" };

/**
 * The relationship table derived from the bytes of Archi's relationships.xml.
 * @param {Buffer | string} bytes
 * @returns {any}
 */
export function derive(bytes) {
  const sha = createHash("sha256").update(bytes).digest("hex");
  if (sha !== SOURCE.sha256) throw new Error(`relationships.xml has SHA-256 ${sha}, the pinned file ${SOURCE.url} has ${SOURCE.sha256}`);
  const letters = new Map(); // "source>target" -> letters
  let version = null, source = null, error = null;
  const parser = new SaxesParser();
  parser.on("error", (e) => { error ??= e; });
  parser.on("opentag", (n) => {
    if (n.name === "relationships") version = n.attributes.version;
    if (n.name === "source") source = n.attributes.concept;
    if (n.name === "target") {
      const key = `${source}>${n.attributes.concept}`;
      if (letters.has(key)) error ??= new Error(`${key} is given twice`);
      letters.set(key, String(n.attributes.relations ?? ""));
    }
  });
  parser.on("closetag", (n) => { if (n.name === "source") source = null; });
  parser.write(bytes.toString("utf8")).close();
  if (error) throw error;
  if (version !== SOURCE.matrixVersion) throw new Error(`relationships.xml is version ${version}, ${SOURCE.matrixVersion} expected`);
  const allowed = {};
  for (const s of ELEMENTS) {
    allowed[s] = {};
    for (const t of ELEMENTS) {
      const got = letters.get(`${s}>${t}`);
      if (got === undefined) throw new Error(`relationships.xml has no entry for ${s} -> ${t}`);
      allowed[s][t] = RELATIONS.filter((r) => got.includes(LETTER[r]));
    }
  }
  return { format: "engram-sparx-archimate-relations/1", source: SOURCE, elements: ELEMENTS, relations: RELATIONS, allowed };
}

/** @type {(table: any) => string} the table as written to lib/archimate32-relations.json */
export const render = (table) => JSON.stringify(table, null, 2) + "\n";
const OUT = new URL("../lib/archimate32-relations.json", import.meta.url);

if (process.argv[1] && new URL(`file://${process.argv[1]}`).href === import.meta.url) {
  const [file, flag] = process.argv.slice(2);
  if (!file) { console.error("usage: archimate32-relations.mjs <relationships.xml> [--check]"); process.exit(2); }
  const text = render(derive(readFileSync(file)));
  if (flag === "--check") {
    const same = readFileSync(OUT, "utf8") === text;
    console.log(same ? "lib/archimate32-relations.json is the derivation of the pinned file" : "lib/archimate32-relations.json DIFFERS from the derivation of the pinned file");
    process.exit(same ? 0 : 1);
  }
  writeFileSync(OUT, text);
  console.log(`wrote ${OUT.pathname}`);
}
