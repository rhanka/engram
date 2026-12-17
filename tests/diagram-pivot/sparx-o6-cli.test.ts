import { spawnSync } from "node:child_process";
import { buildSync } from "esbuild";
import { expect, it } from "vitest";
import { runOefFile } from "../../scripts/sparx-o6-input.js";

const file = "tests/diagram-pivot/fixtures/oef/sparx-o6-foreign.oef";
const bundle = buildSync({
  entryPoints: ["scripts/sparx-o6.ts"], platform: "node", format: "esm", write: false, bundle: true, logLevel: "silent",
}).outputFiles[0]!.text;

function invoke(args: string[], exit: number) {
  const run = spawnSync(process.execPath, ["--input-type=module", "-", ...args], { encoding: "utf8", input: bundle });
  expect(run.stderr).toBe("");
  expect(run.status).toBe(exit);
  expect(run.stdout).toMatch(/^[^\r\n]+\n$/);
  return JSON.parse(run.stdout);
}

it("sparx-o6-cli emits one allowlisted line with literal totals and no file data", () => {
  const counts = { elements: 2, relationships: 1, views: 2, nodes: 3, connections: 1, repeatedOccurrences: 2, boxes: 3, waypoints: 2 };
  expect(invoke([file], 0)).toStrictEqual({
    source: counts, roundTrip: counts,
    equal: { elements: true, relationships: true, views: true, nodes: true, connections: true, repeatedOccurrences: true, boxes: true, waypoints: true },
    boxes: { preserved: 3, total: 3 }, waypoints: { preserved: 2, total: 2 }, refusal: null,
  });
});

it.each([
  ["arity", [file, "ALPHA"], "codec-input-invalid"],
  ["missing", [file + ".BETA"], "codec-input-missing"],
  ["namespace", ["tests/diagram-pivot/fixtures/xmi/archimate/coverage/r05/model.xmi"], "graph-codec-out-of-scope"],
] as const)("sparx-o6-cli-%s exits with a refusal code alone", (_, args, refusal) => {
  expect(runOefFile(args)).toMatchObject({ status: "refused", diagnostics: [{ kind: "refused", code: refusal }] });
  expect(invoke([...args], 1)).toStrictEqual({ refusal });
});

it("sparx-o6-cli-no-repeat retains counts and refuses a single-view witness", () => {
  const args = ["tests/diagram-pivot/fixtures/oef/coverage/r05/model.oef"];
  const refusal = "codec-projection-incomplete";
  expect(runOefFile(args)).toMatchObject({ status: "refused",
    diagnostics: [{ kind: "refused", code: refusal, path: "repeatedOccurrences" }] });
  const counts = { elements: 3, relationships: 2, views: 1, nodes: 3, connections: 1, repeatedOccurrences: 0, boxes: 3, waypoints: 0 };
  expect(invoke(args, 1)).toStrictEqual({
    source: counts, roundTrip: counts,
    equal: { elements: true, relationships: true, views: true, nodes: true, connections: true, repeatedOccurrences: true, boxes: true, waypoints: true },
    boxes: { preserved: 3, total: 3 }, waypoints: { preserved: 0, total: 0 }, refusal,
  });
});
