import { readFileSync } from "node:fs";
import { posix } from "node:path";

const cgroupMount = "/sys/fs/cgroup";

export function cgroupAvailableBytes(readFile = (path: string) => readFileSync(path, "utf8")): number {
  const readOptional = (path: string) => {
    try {
      return readFile(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return undefined;
    }
  };
  const membership = readFile("/proc/self/cgroup");
  if (/^\d+:[^:]+:/m.test(membership)) return Infinity; // v1 or hybrid
  const group = /^0::(\/.*)$/m.exec(membership)?.[1];
  if (!group) return Infinity;

  const unescape = (path: string) => path.replace(/\\([0-7]{3})/g, (_, octal) => String.fromCharCode(parseInt(octal, 8)));
  const mounts: Array<{ root: string; mount: string }> = [];
  for (const line of (readOptional("/proc/self/mountinfo") ?? "").split("\n")) {
    const [before, after] = line.split(" - ");
    if (!after?.startsWith("cgroup2 ")) continue;
    const [, , , root, mount] = before!.split(" ");
    if (root && mount) mounts.push({ root: posix.resolve(unescape(root)), mount: posix.resolve(unescape(mount)) });
  }
  if (mounts.length === 0) mounts.push({ root: "/", mount: cgroupMount });

  let available = Infinity;
  const visible = mounts.filter(({ root }) => root === "/" || group === root || group.startsWith(root + "/"));
  for (const { root, mount } of visible.length ? visible : mounts) {
    // A cgroup namespace reports membership relative to its own root.
    const relative = posix.relative(visible.length ? root : "/", group);
    if (relative === ".." || relative.startsWith("../")) throw new Error("Cannot resolve the current cgroup");
    let dir = posix.join(mount, relative);
    for (;;) {
      const max = readOptional(posix.join(dir, "memory.max"))?.trim();
      if (max !== undefined && max !== "max") {
        const current = readFile(posix.join(dir, "memory.current")).trim();
        const stat = readFile(posix.join(dir, "memory.stat"));
        const file = /^inactive_file (\d+)$/m.exec(stat)?.[1];
        const slab = /^slab_reclaimable (\d+)$/m.exec(stat)?.[1];
        if (!/^\d{1,20}$/.test(max) || !/^\d{1,20}$/.test(current) || file === undefined) {
          throw new Error("Cannot read cgroup v2 memory headroom");
        }
        const used = Math.max(0, Number(current) - Number(file) - Number(slab ?? 0));
        available = Math.min(available, Math.max(0, Number(max) - used));
      }
      if (dir === mount) break;
      dir = posix.dirname(dir);
    }
  }
  return available;
}
