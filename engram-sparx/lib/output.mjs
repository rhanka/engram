// @ts-check
// The output directory of the loader: where it may write (assertSafeOutput) and how one file is written in full.
import { closeSync, existsSync, lstatSync, openSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";

/** Canonical path of a directory that may not exist yet: the real path of its deepest existing ancestor + the rest. */
function canonical(path) {
  let head = resolve(path), rest = [];
  while (!existsSync(head)) { rest.unshift(basename(head)); head = dirname(head); }
  return join(realpathSync(head), ...rest);
}
/** @type {(child: string, parent: string) => boolean} whether a canonical path is the other one or inside it */
export const inside = (child, parent) => child === parent || child.startsWith(parent + sep);

/** @type {(path: string) => import("node:fs").Stats | undefined} lstat without following links, undefined when absent */
export const lstat = (path) => lstatSync(path, { throwIfNoEntry: false });

/**
 * Refuse an output directory that could touch an input: a symbolic link, inside an engram entry or an ontologies
 * tree (a directory "ontologies" next to a catalog.yaml), or inside an input. Returns its canonical path. Creates nothing.
 * @param {string} out
 * @param {string[]} [inputs]
 * @returns {string} the canonical path of the output directory
 */
export function assertSafeOutput(out, inputs = []) {
  if (lstat(out)?.isSymbolicLink()) throw new Error(`--out ${out} is a symbolic link`);
  const target = canonical(out);
  if (lstat(target) && !lstat(target).isDirectory()) throw new Error(`--out ${out} is not a directory`);
  for (let dir = target; ; dir = dirname(dir)) {
    if (existsSync(join(dir, "entry.yaml")) || existsSync(join(dir, "bundle", "relations.csv")) || existsSync(join(dir, "PROVENANCE.json")))
      throw new Error(`--out ${out} is inside the engram entry ${dir}: the loader never writes into a bundle`);
    if (basename(dir) === "ontologies" && existsSync(join(dirname(dir), "catalog.yaml"))) throw new Error(`--out ${out} is inside the ontologies tree ${dir}`);
    if (dirname(dir) === dir) break;
  }
  for (const input of inputs) {
    const real = realpathSync(input);
    if (inside(target, real)) throw new Error(`--out ${out} is inside the input ${input}`);
  }
  return target;
}

/**
 * Write every byte to a file created exclusively (a short write is continued, a write of nothing is an error).
 * @param {string} path
 * @param {Buffer} bytes
 * @param {(fd: number, bytes: Buffer, offset: number, length: number) => number} write
 * @param {(fd: number) => void} sync
 * @returns {void}
 */
export function writeAll(path, bytes, write, sync) {
  const fd = openSync(path, "wx", 0o644);
  try {
    for (let done = 0; done < bytes.length; ) {
      const n = write(fd, bytes, done, bytes.length - done);
      if (!Number.isInteger(n) || n <= 0 || n > bytes.length - done) throw new Error(`short write on ${path}: ${done} of ${bytes.length} bytes written`);
      done += n;
    }
    sync(fd);
  } finally { closeSync(fd); }
  if (lstatSync(path).size !== bytes.length) throw new Error(`${path} holds ${lstatSync(path).size} bytes, ${bytes.length} expected`);
}
