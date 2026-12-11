import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import * as esm from "@sentropic/engram/sheet-ontology";

const require = createRequire(import.meta.url);
const cjs = require("@sentropic/engram/sheet-ontology");
const tsc = require.resolve("typescript/bin/tsc");
const consumers = ["consumer.mts", "consumer.cts"].map((file) => fileURLToPath(new URL(file, import.meta.url)));
const result = spawnSync(process.execPath, [tsc, "--ignoreConfig", "--noEmit", "--strict", "--skipLibCheck",
  "--module", "node16", ...consumers], { encoding: "utf8" });
if (result.error) throw result.error;
if (result.status !== 0) throw new Error(result.stdout + result.stderr);
console.log(JSON.stringify([Object.keys(esm).sort(), Object.keys(cjs).sort()]));
