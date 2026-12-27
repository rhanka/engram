import fs from "node:fs";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import { pathToFileURL } from "node:url";

const [modulePath, root, stopAt = "0", raceTarget] = process.argv.slice(2);
const steps = [];
function checkpoint(name) {
  steps.push(name);
  if (steps.length === Number(stopAt)) process.kill(process.pid, "SIGKILL");
}

for (const name of ["mkdtempSync", "mkdirSync", "writeFileSync", "fchmodSync", "fsyncSync", "renameSync", "linkSync", "unlinkSync"]) {
  const operation = fs[name];
  fs[name] = (...args) => {
    const result = operation(...args);
    if (stopAt === "readonly" && name === "fchmodSync" && args[1] === 0o555) {
      throw new Error("injected failure after staging a read-only directory");
    }
    checkpoint(name);
    return result;
  };
}
const open = fs.openSync;
fs.openSync = (path, flags, ...args) => {
  const result = open(path, flags, ...args);
  if (flags === "wx") checkpoint("exclusive open");
  return result;
};
const spawn = childProcess.spawnSync;
childProcess.spawnSync = (command, args, options) => {
  const moving = command === "perl" && args.includes("--");
  if (moving && args.at(-1) === raceTarget) fs.mkdirSync(raceTarget);
  const result = spawn(command, args, options);
  if (moving && result.status === 0) checkpoint("exclusive rename");
  return result;
};
syncBuiltinESMExports();

try {
  const { migrateLegacyState } = await import(pathToFileURL(modulePath).href);
  const result = migrateLegacyState({ root, apply: true });
  console.log(JSON.stringify({ steps, result }));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
