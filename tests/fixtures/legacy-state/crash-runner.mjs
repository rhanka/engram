import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";

const [modulePath, root, stopAt = "0", raceTarget, platform, raceKind, userDirectory] = process.argv.slice(2);
const nativePlatform = process.platform;
if (platform === "darwin" || platform.startsWith("win32")) {
  Object.defineProperty(process, "platform", { value: platform.startsWith("win32") ? "win32" : platform });
}

function fail(code) {
  throw Object.assign(new Error(`injected ${code}`), { code });
}
const steps = [];
function checkpoint(name) {
  steps.push(name);
  if (steps.length !== Number(stopAt)) return;
  if (nativePlatform === "win32") process.exit(73);
  process.kill(process.pid, "SIGKILL");
}

for (const name of ["mkdtempSync", "mkdirSync", "writeFileSync", "chmodSync", "fchmodSync", "fsyncSync", "renameSync", "linkSync", "unlinkSync"]) {
  const operation = fs[name];
  fs[name] = (...args) => {
    if (name === "fsyncSync" && ["darwin", "directory-eio"].includes(platform) && fs.fstatSync(args[0]).isDirectory()) {
      fail(platform === "darwin" ? "EINVAL" : "EIO");
    }
    if (name === "fsyncSync" && platform === "win32-file-eio") fail("EIO");
    if (name === "unlinkSync" && platform === "win32-readonly" && !(fs.lstatSync(args[0]).mode & 0o222)) {
      fail("EPERM");
    }
    if (name === "renameSync" && args[1] === raceTarget && raceKind === "nonempty") {
      fs.mkdirSync(raceTarget);
      fs.writeFileSync(join(raceTarget, "other-process"), "concurrent bytes");
    }
    if (name === "linkSync" && args[1] === raceTarget && raceKind === "file") {
      fs.writeFileSync(raceTarget, "concurrent bytes");
    }
    const result = operation(...args);
    if (stopAt === "readonly" && name === "chmodSync" && basename(args[0]) === "readonly" && args[1] !== 0o700) {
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
  if (platform === "unreadable-opencode" && path === join(root, ".config", "opencode", "opencode.json")) fail("EACCES");
  const result = open(path, flags, ...args);
  if (flags === "wx") checkpoint("exclusive open");
  return result;
};
const lstat = fs.lstatSync;
fs.lstatSync = (path, ...args) => {
  const stat = lstat(path, ...args);
  if (stat && platform === "unreadable" && basename(path) === "00-unreadable") {
    stat.mode = typeof stat.mode === "bigint" ? stat.mode & ~0o444n : stat.mode & ~0o444;
  }
  return stat;
};
syncBuiltinESMExports();

try {
  const { migrateLegacyState } = await import(pathToFileURL(modulePath).href);
  const result = migrateLegacyState({ root, apply: true, userDirectory: userDirectory || undefined });
  console.log(JSON.stringify({ steps, result }));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
