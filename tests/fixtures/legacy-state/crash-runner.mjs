import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [modulePath, root, stopAt = "0", raceTarget, platform, raceKind] = process.argv.slice(2);
if (platform === "darwin" || platform.startsWith("win32")) {
  Object.defineProperty(process, "platform", { value: platform.startsWith("win32") ? "win32" : platform });
}

function fail(code) {
  throw Object.assign(new Error(`injected ${code}`), { code });
}
const steps = [];
function checkpoint(name) {
  steps.push(name);
  if (steps.length === Number(stopAt)) process.kill(process.pid, "SIGKILL");
}

for (const name of ["mkdtempSync", "mkdirSync", "writeFileSync", "chmodSync", "fchmodSync", "fsyncSync", "renameSync", "linkSync", "unlinkSync"]) {
  const operation = fs[name];
  fs[name] = (...args) => {
    if (name === "fsyncSync" && platform && fs.fstatSync(args[0]).isDirectory()) {
      fail(platform === "darwin" ? "EINVAL" : "EIO");
    }
    if (name === "fsyncSync" && platform === "win32-file-eio") fail("EIO");
    if (name === "renameSync" && args[1] === raceTarget && raceKind === "nonempty") {
      fs.mkdirSync(raceTarget);
      fs.writeFileSync(join(raceTarget, "other-process"), "concurrent bytes");
    }
    if (name === "linkSync" && args[1] === raceTarget && raceKind === "file") {
      fs.writeFileSync(raceTarget, "concurrent bytes");
    }
    const result = operation(...args);
    if (stopAt === "readonly" && name === "chmodSync" && args[1] === 0o555) {
      throw new Error("injected failure after staging a read-only directory");
    }
    if (raceTarget && !raceKind && name === "renameSync" && args[0] === join(root, ".graphify")) {
      fs.mkdirSync(raceTarget);
    }
    checkpoint(name);
    return result;
  };
}
const open = fs.openSync;
fs.openSync = (path, flags, ...args) => {
  if (platform.startsWith("win32") && fs.lstatSync(path, { throwIfNoEntry: false })?.isDirectory()) fail("EPERM");
  const result = open(path, flags, ...args);
  if (flags === "wx") checkpoint("exclusive open");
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
