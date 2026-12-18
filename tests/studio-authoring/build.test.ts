import { expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { context, add, ext } from "./sample.js";

it("delivers a standalone module, typed surface, notices and verified bytes", async () => {
  const root = ".tmp/studio-authoring-v1/";
  execFileSync("nice", ["-n","19",process.execPath, "scripts/build-studio-authoring.mjs"]);
  const hashes = JSON.parse(readFileSync(root + "manifest.json", "utf8"));
  expect(Object.keys(hashes)).toEqual(expect.arrayContaining(["index.mjs", "index.d.mts", "LICENSE",
    "ontology-authoring-v1.json", "fixtures/scene.json", "fixtures/neutral.json", "fixtures/vectors.json"]));
  for (const [path, digest] of Object.entries(hashes))
    expect(createHash("sha256").update(readFileSync(root + path)).digest("hex")).toBe(digest);
  expect(readFileSync(root + "index.mjs","utf8")).not.toMatch(/import\s|require\(|document\.|window\.|node:/);
  const mod = await import(/* @vite-ignore */ pathToFileURL(root + "index.mjs").href);
  const pack = mod.extension(hashes["ontology-authoring-v1.json"], hashes["index.mjs"]);
  expect(pack.id).toBe(ext);
  const result = pack.decode(add, { ...context(), extensions: [] });
  expect(result).toBeInstanceOf(mod.OntologyRefusal);
  expect(result.code).toBe("invalid_input");
  expect(result.diagnostics).toEqual([{ opIndex: 2, severity: "error", code: "extension-mismatch", refs: [],
    path: "extensions", message: "Ontology check failed (extension-mismatch) at extensions.",
    recovery: "Refresh the binding and correct the indicated field before retrying." }]);
});
it("refuses a drifted declaration before emitting the build", async () => {
  const { verifyAsset } = await import("../../src/studio-authoring/index.js");
  const { LinkedRefusal } = await import("../../src/retrieval/linked/index.js");
  const result = (() => {
    try { return verifyAsset("altered", "f45601dd4e5862aba44027f42a6de04c720742ecd4ea158a9ab1b0076a06ea88"); }
    catch (e) { return e; }
  })();
  expect(result).toBeInstanceOf(LinkedRefusal);
  expect(result.code).toBe("integrity_failure");
});
