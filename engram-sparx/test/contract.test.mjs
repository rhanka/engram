// node --test scripts/sparx/test/contract.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { RUNTIME } from "../lib/emit-builder.mjs";
import { ARCHIMATE_CONNECTORS, MEASURED_ELEMENTS } from "../lib/ea-mock-types.mjs";
import { ARCHIMATE_RELATIONS } from "../lib/model.mjs";
import { runtimeTable } from "./helpers-2.mjs";

// The measured EA 17.1 table is a contract artefact; the runtime embeds it, the mock stores it.
const contract = JSON.parse(readFileSync(new URL("../contracts/ea-17.1-fr.json", import.meta.url), "utf8"));
const strip = (rows) => Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, { base: v.base, metaType: v.metaType }]));
const short = (rows) => Object.fromEntries(Object.entries(rows).map(([k, v]) => [k.replace("ArchiMate3::ArchiMate_", ""), v.base]));

test("contract ea-17.1-fr: the runtime's measured tables are exactly the contract's, entry for entry and in order", () => {
  assert.deepEqual(Object.entries(runtimeTable("MEASURED_ELEMENT")), Object.entries(strip(contract.elements)));
  assert.deepEqual(Object.entries(runtimeTable("MEASURED_CONNECTOR")), Object.entries(strip(contract.connectors)));
});

test("contract ea-17.1-fr: every ArchiMate type of the loader is measured; the EA mock stores the contract's bases", () => {
  assert.deepEqual(Object.keys(short(contract.elements)).sort(), [...ARCHIMATE_RELATIONS.elements].sort());
  assert.deepEqual(short(contract.elements), MEASURED_ELEMENTS);
  assert.deepEqual(short(contract.connectors), ARCHIMATE_CONNECTORS);
  for (const [k, v] of Object.entries({ ...contract.elements, ...contract.connectors })) assert.equal(v.metaType, k.replace("ArchiMate3::ArchiMate_", ""), k);
});

test("contract ea-17.1-fr: keyed by EA version and locale, with the runs that measured it", () => {
  assert.equal(contract.contract, "engram-sparx/ea-measured-types/1");
  assert.deepEqual([contract.ea.version, contract.ea.locale], ["17.1", "fr"]);
  const runs = contract.provenance.runs.map((r) => r.id);
  assert.deepEqual(runs.slice(-2), ["V8", "V8b"]);
  assert.deepEqual(contract.provenance.runs.at(-1).counts, { sets: 24, resultOk: 24, verifyOk: 24, errors: 0, warnings: 0 });
  // The runs were made under the former prefix; the renamed runtime is not re-proven yet, and the contract says so.
  assert.match(contract.provenance.runtimeStatus.proven, /^proven on EA 17\.1 under its former prefix at source commit 4ed1f3d/);
  assert.match(contract.provenance.runtimeStatus.reproof, /^pending: /);
  // Measured behaviours of EA 17.1 that the runtime relies on: V8c, the model root handed over when nothing is selected.
  assert.deepEqual(contract.provenance.behaviours.map((b) => [b.id, b.run]), [["model-root-selection", "V8c"]]);
  for (const v of Object.values({ ...contract.elements, ...contract.connectors })) assert.match(v.firstMeasured, /2026-12-1[2-5]/);
});
