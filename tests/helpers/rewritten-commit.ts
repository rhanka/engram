import { spawnSync } from "node:child_process";

/** The first history of this repository was rewritten. Former commit id -> the same commit in the current history. */
const REWRITTEN: Readonly<Record<string, string>> = {
  "453b95b55d3d1f8d89cf181a3ea53ed16d8e7260": "c75df0234eac14d8d1394c1bea487c587a61a983",
  "b5711337ef30c94230d50ee0056f73885cb55187": "71bde454a9a9d9918b5d39ce270c282ae12d4031",
};

/** The id to use in this clone: the former commit while HEAD descends from it, otherwise its rewritten counterpart. A converted clone may still hold the former objects. */
export function commitInThisHistory(former: string, cwd: string): string {
  const { status } = spawnSync("git", ["merge-base", "--is-ancestor", former, "HEAD"], { cwd, stdio: "ignore", env: { ...process.env, GIT_NO_LAZY_FETCH: "1" } });
  return status === 0 ? former : REWRITTEN[former] ?? former;
}
