#!/usr/bin/env node
// E5d1 (spec §2.5.2 item 2): union Git-anchor immutability & complete-pair SHA-256 verifier for
// tests/fixtures/citation-validator/validator-contract.v<N>.json (+ .sha256). Reads Git objects only.
// Usage: check-validator-contract-immutability.mjs [--candidate <ref>] [--anchor <ref>]...
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

const DIR = "tests/fixtures/citation-validator/";
const GATE = ["scripts/check-validator-contract-immutability.mjs", ".github/workflows/validator-contract-immutability.yml"];
const fail = (msg) => { console.error(`validator-contract immutability: ${msg}`); process.exit(1); };
const git = (...a) => execFileSync("git", a, { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_NO_LAZY_FETCH: "1", LC_ALL: "C" } });
const blob = (ref, p) => { try { return git("cat-file", "blob", `${ref}:${p}`); } catch (e) { return /does not exist in|exists on disk, but not in/.test(e.stderr) ? null : fail(`cannot read ${ref}:${p}`); } };
const rev = (ref) => {
  if (!ref) fail("mandatory anchor variable is unset or empty");
  try { return git("rev-parse", "--verify", "--quiet", `${ref}^{commit}`).toString().trim(); } catch { return fail(`cannot resolve anchor ${ref}`); }
};

let candidate = "HEAD";
const explicit = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i += 2) {
  if (!["--candidate", "--anchor"].includes(argv[i]) || !argv[i + 1]) fail(`bad arguments: ${argv.join(" ")}`);
  if (argv[i] === "--candidate") candidate = argv[i + 1]; else explicit.push(argv[i + 1]);
}
const { GITHUB_EVENT_NAME: ev = "", GITHUB_BASE_REF, PR_BASE_SHA, PUSH_BEFORE } = process.env;
// Branch base anchors (§2.5.2 item 2.2): explicit test anchors, else PR / push / local defaults.
const bases = (explicit.length ? explicit
  : ev.startsWith("pull_request") ? [PR_BASE_SHA, `origin/${GITHUB_BASE_REF || "main"}`]
  : ev === "push" ? [/^0+$/.test(PUSH_BEFORE ?? "") ? "origin/main" : PUSH_BEFORE]
  : ["origin/main"]).map(rev);
const anchors = [...bases, ...git("for-each-ref", "--format=%(refname)", "refs/tags/v*").toString().split("\n").filter(Boolean).map(rev)];
const cand = rev(candidate);
const path = (n, ext = "") => `${DIR}validator-contract.v${n}.json${ext}`;

const versions = (ref) => {
  const seen = new Map();
  for (const p of git("ls-tree", "-r", "--full-tree", "--name-only", ref, DIR).toString().split("\n")) {
    const name = p.slice(DIR.length);
    if (!p.startsWith(DIR) || !name.slice(name.lastIndexOf("/") + 1).startsWith("validator-contract.")) continue;
    const m = /^validator-contract\.v([1-9]\d*)\.json(\.sha256)?$/.exec(name);
    if (!m) fail(`unexpected fixture file ${p} on ${ref}`);
    seen.set(Number(m[1]), (seen.get(Number(m[1])) ?? 0) | (m[2] ? 2 : 1));
  }
  for (const [n, bits] of seen) if (bits !== 3) fail(`incomplete v${n} pair on ${ref}`);
  return seen.keys();
};

for (const a of bases) for (const g of GATE) {
  if (blob(a, g) && !blob(cand, g)?.equals(blob(a, g))) fail(`candidate modifies or deletes gate file ${g} (base ${a})`);
}
const existing = new Set();
for (const a of anchors) for (const n of versions(a)) {
  existing.add(n);
  for (const ext of ["", ".sha256"]) if (!blob(cand, path(n, ext))?.equals(blob(a, path(n, ext)))) fail(`${path(n, ext)} is missing or differs from anchor ${a}`);
}
const maxExistingN = existing.size === 0 ? 0 : Math.max(...existing);
for (const n of versions(cand)) {
  if (!existing.has(n) && n !== maxExistingN + 1) fail(`v${n} is not the next version after v${maxExistingN}`);
  const raw = blob(cand, path(n));
  const schema = (() => { try { return JSON.parse(raw.toString("utf8")).schema; } catch { return null; } })();
  if (schema !== `sentropic.validator-contract/${n}`) fail(`${path(n)} schema must be sentropic.validator-contract/${n}`);
  if (blob(cand, path(n, ".sha256")).toString("latin1") !== `${createHash("sha256").update(raw).digest("hex")}\n`) fail(`v${n} sidecar is not the 65-byte sha256Hex(rawJsonBytes) + LF`);
}
console.log(`validator-contract immutability: OK (${anchors.length} anchors, versions [${[...existing].sort((x, y) => x - y)}], candidate ${cand})`);
