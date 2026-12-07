// E5d1 (spec §2.5.2, §6.3): union Git-anchor immutability & complete-pair SHA-256 verifier,
// exercised on disposable Git repos with an isolated environment (no CI variables leak in).
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

const SCRIPT = resolve("scripts/check-validator-contract-immutability.mjs");
const GATE = ["scripts/check-validator-contract-immutability.mjs", ".github/workflows/validator-contract-immutability.yml"] as const;
const D = "tests/fixtures/citation-validator/validator-contract";
const env = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
let repo = "";
const git = (...a: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.invalid", ...a], { cwd: repo, env }).toString().trim();
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const put = (files: Record<string, string | null>) => {
  for (const [p, c] of Object.entries(files)) {
    if (c === null) rmSync(join(repo, p));
    else mkdirSync(dirname(join(repo, p)), { recursive: true }), writeFileSync(join(repo, p), c);
  }
  git("add", "-A"), git("commit", "-qm", "c", "--allow-empty");
  return git("rev-parse", "HEAD");
};
type PairKey<N extends number> = `${typeof D}.v${N}.json` | `${typeof D}.v${N}.json.sha256`;
const pair = <N extends number>(n: N, body = "synthetic") => {
  const json = JSON.stringify({ schema: `sentropic.validator-contract/${n}`, body });
  return { [`${D}.v${n}.json`]: json, [`${D}.v${n}.json.sha256`]: `${sha(json)}\n` } as Record<PairKey<N>, string>;
};
const run = (args: string[], extra: Record<string, string> = {}) =>
  spawnSync(process.execPath, [SCRIPT, ...args, "--candidate", "HEAD"], { cwd: repo, env: { ...env, ...extra }, encoding: "utf8" });
const expectRun = (r: ReturnType<typeof run>, reason: RegExp | null) =>
  reason ? expect([r.status, r.stderr]).toEqual([1, expect.stringMatching(reason)]) : expect([r.status, r.stderr]).toEqual([0, ""]);
const anchorAt = (b: string) => ["--anchor", b];

beforeEach(() => { repo = mkdtempSync(join(tmpdir(), "vc-immutability-")); git("init", "-q", "-b", "work"); });
afterEach(() => rmSync(repo, { recursive: true, force: true }));

it.each<[string, () => string[], RegExp | null]>([
  ["accepts the initial v1", () => { const b = put({ README: "r" }); put(pair(1)); return anchorAt(b); }, null],
  ["accepts v2 alongside v1", () => { const b = put(pair(1)); put(pair(2)); return anchorAt(b); }, null],
  ["accepts v3 when origin/main has v1+v2 and an older v0.29.0 tag has only v1", () => {
    put(pair(1)), git("tag", "v0.29.0"), git("update-ref", "refs/remotes/origin/main", put(pair(2))), put(pair(3));
    return [];
  }, null],
  ["rejects a coordinated v1 .json+.sha256+literal tamper", () => {
    const b = put(pair(1)), t = pair(1, "tampered");
    return put({ ...t, "tests/pin.ts": sha(t[`${D}.v1.json`]) }), anchorAt(b);
  }, /v1\.json is missing or differs/],
  ["rejects deleting v1", () => { const b = put(pair(1)); put({ [`${D}.v1.json`]: null, [`${D}.v1.json.sha256`]: null }); return anchorAt(b); }, /v1\.json is missing or differs/],
  ["rejects an orphaned .sha256", () => { const b = put({ README: "r" }); put({ [`${D}.v1.json.sha256`]: pair(1)[`${D}.v1.json.sha256`] }); return anchorAt(b); }, /incomplete v1 pair/],
  ["rejects an orphaned .json", () => { const b = put({ README: "r" }); put({ [`${D}.v1.json`]: pair(1)[`${D}.v1.json`] }); return anchorAt(b); }, /incomplete v1 pair/],
  ["rejects an incorrect successor SHA-256", () => { const b = put(pair(1)); put({ ...pair(2), [`${D}.v2.json.sha256`]: `${"0".repeat(64)}\n` }); return anchorAt(b); }, /v2 sidecar/],
  ["rejects a non-monotonic v3 over union {1}", () => { const b = put(pair(1)); put(pair(3)); return anchorAt(b); }, /v3 is not the next version after v1/],
  ["rejects candidate modification of the gate script", () => { const b = put({ [GATE[0]]: "a", [GATE[1]]: "b" }); put({ [GATE[0]]: "process.exit(0)" }); return anchorAt(b); }, /modifies or deletes gate file scripts/],
  ["rejects candidate deletion of the gate workflow", () => { const b = put({ [GATE[0]]: "a", [GATE[1]]: "b" }); put({ [GATE[1]]: null }); return anchorAt(b); }, /modifies or deletes gate file \.github/],
  ["accepts v3 when a tag carries v2 that the base anchor lacks", () => { const b = put(pair(1)); put(pair(2)); git("tag", "v0.30.0"); put(pair(3)); return anchorAt(b); }, null],
  ["rejects v1 matching the base but differing from a tag", () => { const b = put(pair(1)); put({ ...pair(1, "diverging") }); git("tag", "v0.31.0"); put(pair(1)); return anchorAt(b); }, /is missing or differs from anchor/],
  ["rejects a wrong schema string on a new version", () => { const b = put(pair(1)); const j = JSON.stringify({ schema: "sentropic.validator-contract/1", body: "synthetic" }); put({ [`${D}.v2.json`]: j, [`${D}.v2.json.sha256`]: `${sha(j)}\n` }); return anchorAt(b); }, /schema must be sentropic\.validator-contract\/2/],
  ["rejects an anchor carrying an orphaned .sha256", () => { const b = put({ [`${D}.v2.json.sha256`]: pair(2)[`${D}.v2.json.sha256`] }); put(pair(1)); return anchorAt(b); }, /incomplete v2 pair/],
  ["rejects an unknown fixture filename", () => { const b = put({ README: "r" }); put({ ...pair(1), [`${D}.v1.json.bak`]: "x" }); return anchorAt(b); }, /unexpected fixture file/],
  ["rejects a validator-contract file in a subdirectory", () => { const b = put({ README: "r" }); put({ ...pair(1), [`${dirname(D)}/sub/validator-contract.v2.json`]: "x" }); return anchorAt(b); }, /unexpected fixture file/],
])("%s", (_name, setup, reason) => expectRun(run(setup()), reason));

it("fails closed on an unresolved mandatory CI anchor or tag ref", () => {
  git("update-ref", "refs/remotes/origin/main", put(pair(1)));
  expectRun(run([], { GITHUB_EVENT_NAME: "pull_request", PR_BASE_SHA: git("rev-parse", "HEAD") }), null);
  expectRun(spawnSync(process.execPath, [SCRIPT], { cwd: repo, env, encoding: "utf8" }), null);
  expectRun(run([], { GITHUB_EVENT_NAME: "pull_request", PR_BASE_SHA: "" }), /anchor variable is unset or empty/);
  expectRun(run([], { GITHUB_EVENT_NAME: "pull_request_target", PR_BASE_SHA: "f".repeat(40) }), /cannot resolve anchor f{40}/);
  expectRun(run([], { GITHUB_EVENT_NAME: "push" }), /anchor variable is unset or empty/);
  git("tag", "v9.9.9", "HEAD^{tree}");
  expectRun(run([]), /cannot resolve anchor refs\/tags\/v9\.9\.9/);
});

// E5d2 (spec §2.5.2 item 2.1, §6.3): protected workflow + typescript-ci step run the trusted base-anchor blob.
type Step = { run?: string; env?: Record<string, string> };
const workflow = (f: string) => readFileSync(resolve(".github/workflows", f), "utf8");
const verifierStep = (steps: Step[]) => steps.find((s) => s.run?.includes(GATE[0])) as Step;
const ciSteps = () => ({
  // `!` is type-only (noUncheckedIndexedAccess): a workflow without a job still throws the same TypeError on `.steps`.
  dedicated: verifierStep(Object.values<{ steps: Step[] }>(parseYaml(workflow("validator-contract-immutability.yml")).jobs)[0]!.steps),
  typescriptCi: verifierStep(parseYaml(workflow("typescript-ci.yml")).jobs.test.steps),
});
const runStep = (step: Step, extra: Record<string, string>) =>
  spawnSync("bash", ["-c", step.run ?? "exit 99"], { cwd: repo, env: { ...env, RUNNER_TEMP: join(repo, ".git"), ...extra }, encoding: "utf8" });

it("wires the protected workflow and the typescript-ci step read-only and fail-closed", () => {
  const text = workflow("validator-contract-immutability.yml"), y = parseYaml(text), { dedicated, typescriptCi } = ciSteps();
  expect([y.permissions, Object.keys(y.on).sort()]).toEqual([{ contents: "read" }, ["pull_request_target", "push"]]);
  expect(text).not.toMatch(/secrets\.|\bnpm\b|\bnpx\b|\bref:|head\.ref/);
  // `!` is type-only, same rationale as in ciSteps().
  const steps: Step[] = Object.values<{ steps: Step[] }>(y.jobs)[0]!.steps, at = steps.findIndex((s) => s.run?.startsWith("git fetch"));
  expect([at >= 0 && at < steps.findIndex((s) => s.run?.includes(GATE[0])), steps[at]]).toEqual([true, expect.objectContaining({ if: "github.event_name == 'pull_request_target'", env: { PR_HEAD_SHA: "${{ github.event.pull_request.head.sha }}" },
    run: 'git fetch --no-tags origin "$PR_HEAD_SHA" "+refs/heads/${GITHUB_BASE_REF}:refs/remotes/origin/${GITHUB_BASE_REF}" "+refs/tags/v*:refs/tags/v*"' })]);
  for (const s of [dedicated, typescriptCi]) {
    expect(s.run).toMatch(/^set -euo pipefail\n/);
    expect(s.env).toMatchObject({ PR_BASE_SHA: "${{ github.event.pull_request.base.sha }}", PUSH_BEFORE: "${{ github.event.before }}" });
    expectRun(runStep(s, { GITHUB_EVENT_NAME: "push" }), /PUSH_BEFORE is unset/);
  }
  expect([dedicated.env?.PR_HEAD_SHA, typescriptCi.env?.PR_HEAD_SHA]).toEqual(["${{ github.event.pull_request.head.sha }}", undefined]);
}, 120_000); // spawns bash/git/node chains: explicit per-test timeout so workstation load cannot flake it

it.each<[string, Record<string, string>, RegExp | null]>([
  ["accepts a valid v2", pair(2), null],
  ["rejects v1 fixture tampering", pair(1, "tampered"), /v1\.json is missing or differs/],
  ["rejects replacing the script with process.exit(0)", { ...pair(1, "tampered"), [GATE[0]]: "process.exit(0)" }, /gate file scripts/],
  ["rejects replacing the workflow with process.exit(0)", { [GATE[1]]: "process.exit(0)" }, /gate file \.github/],
])("CI steps execute the trusted base-anchor blob: %s", (_name, change, reason) => {
  const { dedicated, typescriptCi } = ciSteps();
  const base = put({ [GATE[0]]: readFileSync(SCRIPT, "utf8"), [GATE[1]]: "on: {}\n", ...pair(1) });
  git("update-ref", "refs/remotes/origin/main", base);
  const cand = put(change);
  expectRun(runStep(typescriptCi, { GITHUB_EVENT_NAME: "pull_request", GITHUB_BASE_REF: "main", PR_BASE_SHA: base }), reason);
  expectRun(runStep(typescriptCi, { GITHUB_EVENT_NAME: "push", PUSH_BEFORE: base }), reason);
  expectRun(runStep(dedicated, { GITHUB_EVENT_NAME: "push", PUSH_BEFORE: base }), reason);
  git("checkout", "-q", base); // pull_request_target checks out the protected base branch, never the PR
  expectRun(runStep(dedicated, { GITHUB_EVENT_NAME: "pull_request_target", GITHUB_BASE_REF: "main", PR_BASE_SHA: base, PR_HEAD_SHA: cand }), reason);
}, 120_000);
