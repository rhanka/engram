#!/usr/bin/env node
// engram has moved to @sentropic/engram.
// This shim re-runs the new package's CLI with the same arguments, so existing
// `engram`-installed `engram` commands keep working during migration.
const { spawnSync } = require("node:child_process");
const { dirname, join } = require("node:path");

// Resolve the installed @sentropic/engram and run its CLI (dist/cli.js sits
// next to the resolved main entry dist/index.cjs).
const entry = require.resolve("@sentropic/engram");
const cli = join(dirname(entry), "cli.js");

const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], { stdio: "inherit" });
if (result.error) {
  console.error("engram: failed to launch @sentropic/engram CLI:", result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 0);
