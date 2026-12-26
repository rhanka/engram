import { generateKeyPairSync } from "node:crypto";
import { chmodSync, existsSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Command } from "commander";
import { afterEach, expect, it, vi } from "vitest";

import { registerFragranceAdmissionCommands } from "../src/fragrance/proposal-admission-cli.js";
import { dryRunFragranceBatch } from "../src/fragrance/proposal-admission.js";
import { root, setup, snapshotBytes } from "./helpers/fragrance-admission.js";

vi.mock("node:fs", { spy: true });
const { existsSync: realExists } = await vi.importActual<typeof import("node:fs")>("node:fs");
const attest = ["--attest-clean-room", "--attest-public-evidence", "--attest-privacy"];
const initialExitCode = process.exitCode;

afterEach(() => {
  process.exitCode = initialExitCode;
  vi.restoreAllMocks();
  vi.mocked(existsSync).mockImplementation(realExists);
});

function fixture() {
  const { options, decisionsPath, privateKey, first, second, proposalFile } = setup();
  const keyPath = join(dirname(decisionsPath), "reviewer.pem");
  writeFileSync(keyPath, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const program = new Command().exitOverride();
  registerFragranceAdmissionCommands(program, fileURLToPath(new URL("../../", root)));
  const trust = ["--trusted-reviewers", options.trustPath];
  const base = ["--head", options.headPath];
  function sign(flags: string[], { trustArgs = trust, key = keyPath, proposals = options.proposalPaths } = {}) {
    return program.parseAsync(["fragrance-proposal-sign", ...base,
      "--reviewer-id", "reviewer", "--key", key, "--out", decisionsPath,
      ...trustArgs, ...flags, ...proposals], { from: "user" });
  }
  function admit() {
    return program.parseAsync(["fragrance-proposal-admit", ...base, ...trust,
      "--decisions", decisionsPath, ...options.proposalPaths], { from: "user" });
  }
  return { options, keyPath, decisionsPath, sign, admit, log, error, first, second, proposalFile };
}

function simulateExternalKeyDirectory() {
  // The task's temporary directory is inside the checkout. Hide Git markers
  // while testing external keys, leaving real files and permissions in place.
  vi.mocked(existsSync).mockImplementation((path) =>
    typeof path === "string" && basename(path) === ".git" ? false : realExists(path));
}

it.each([true, false])("signs and admits the ordered batch (explicit trust list: %s)", async (explicit) => {
  const { options, sign, admit, log, error, decisionsPath } = fixture();
  simulateExternalKeyDirectory();
  const candidate = dryRunFragranceBatch(options);
  if (candidate.kind !== "candidate") throw new Error("expected a fresh candidate");
  await sign(attest, explicit ? {} : { trustArgs: [] });
  expect(error).not.toHaveBeenCalled();
  const approvals = JSON.parse(readFileSync(decisionsPath, "utf8"));
  expect(approvals.map((approval: { proposalDigest: string }) => approval.proposalDigest))
    .toEqual(candidate.candidate.proposals.map(({ proposalDigest }) => proposalDigest));
  expect(approvals.every((approval: { candidateDigest: string }) => approval.candidateDigest === candidate.candidateDigest)).toBe(true);
  const summary = log.mock.calls.flat().join("\n");
  expect(summary).toContain(candidate.candidateDigest);
  expect(summary).toContain(candidate.candidate.baseRevision);
  expect(summary).toContain("proposeSourceRelease=1");
  expect(summary.indexOf(options.proposalPaths[0]!)).toBeGreaterThanOrEqual(0);
  expect(summary.indexOf(options.proposalPaths[1]!)).toBeGreaterThan(summary.indexOf(options.proposalPaths[0]!));
  expect(readFileSync(options.headPath, "utf8")).toBe(snapshotBytes);
  await admit();
  expect(error).not.toHaveBeenCalled();
  expect(JSON.parse(readFileSync(options.headPath, "utf8")).journal[0].approvals).toEqual(approvals);
});

it.each(attest)("prints a dry run and signs nothing without %s", async (missing) => {
  const { log, error, sign, decisionsPath, first, proposalFile } = fixture();
  const term = proposalFile({ ...first, changes: [{ op: "addConcept", termId: "SyntheticTerm", termKind: "class",
    partition: "L1", definition: "Synthetic term.", externalFacts: [] }] });
  await sign(attest.filter((flag) => flag !== missing), { proposals: [term] });
  expect(error).not.toHaveBeenCalled();
  const summary = log.mock.calls.flat().join("\n");
  for (const value of [...attest, "no rights over sources", "addConcept=1", "SyntheticTerm", first.proposalId]) {
    expect(summary).toContain(value);
  }
  expect(existsSync(decisionsPath)).toBe(false);
});

it("refuses a private key that does not match the registered reviewer", async () => {
  const { keyPath, sign, error, decisionsPath } = fixture();
  simulateExternalKeyDirectory();
  writeFileSync(keyPath, generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }));
  await sign(attest);
  expect(error).toHaveBeenCalledWith(expect.stringMatching(/does not match.*reviewer/));
  expect(existsSync(decisionsPath)).toBe(false);
});

it("preserves existing approvals at the output path", async () => {
  const { sign, error, decisionsPath } = fixture();
  simulateExternalKeyDirectory();
  writeFileSync(decisionsPath, "existing approvals");
  await sign(attest);
  expect(error).toHaveBeenCalledWith(expect.stringMatching(/output file already exists/));
  expect(readFileSync(decisionsPath, "utf8")).toBe("existing approvals");
});

it.each([0o640, 0o604])("refuses group or other read bits (%i)", async (mode) => {
  const { keyPath, sign, error, decisionsPath } = fixture();
  simulateExternalKeyDirectory();
  chmodSync(keyPath, mode);
  await sign(attest);
  expect(error).toHaveBeenCalledWith(expect.stringMatching(/readable by group or others/));
  expect(existsSync(decisionsPath)).toBe(false);
});

it.each([false, true])("refuses an in-repository key (symlink: %s)", async (symlink) => {
  const { sign, keyPath, error, decisionsPath } = fixture();
  const link = `${keyPath}.link`;
  if (symlink) symlinkSync(keyPath, link);
  await sign(attest, { key: symlink ? link : keyPath });
  expect(error).toHaveBeenCalledWith(expect.stringMatching(/outside.*repository/));
  expect(existsSync(decisionsPath)).toBe(false);
});

it("summarizes a candidate refusal without writing approvals", async () => {
  const { sign, log, first, second, options, proposalFile, decisionsPath } = fixture();
  const stale = proposalFile({ ...second, baseRevision: "0".repeat(64) });
  await sign(attest, { proposals: [options.proposalPaths[0]!, stale] });
  const summary = log.mock.calls.flat().join("\n");
  for (const value of ["Refusal", "stale base", first.proposalId, second.proposalId, first.baseRevision]) {
    expect(summary).toContain(value);
  }
  expect(existsSync(decisionsPath)).toBe(false);
});
