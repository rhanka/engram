// EM-J3b/L08b (SPEC s1 rule 4, s10, s11; NOTE-D-L08 s2/s3): the
// `engram judge run` handler for J-CITE on the open partitions. Partition
// custody runs before any file read: test refuses (test requires EM-T2),
// eval-sealed refuses (sealed requires EM-J3c), eval-open refuses until
// EM-M1c2. The claim level is stamped from the partition (config split),
// the capability is minted from the config digests, the open cache store
// from the config entries, and the port comes from deps.port, else the
// production llm-mesh port (judge-mesh-port.ts), whose trio preflight
// refuses coded before any write. A non-discovery tie-break cap-stop flips
// only the exit code: the immutable evidence files are already written.
import { readFileSync } from "node:fs";
import type { CiteBundleInput } from "./judge-bundle.js";
import { runJudgeCite, type JudgeCiteInput, type JudgeCiteResult } from "./judge-cite.js";
import { assertBindingForm, claimLevelOf, loadJudgeCiteCliConfig } from "./judge-cite-cli-config.js";
import { failCli } from "./judge-cite-cli-port.js";
import { createOpenCacheStore, issueBudgetCustodyCapability, type OpenCacheStore } from "./judge-custody.js";
import { createJudgeMeshPort } from "./judge-mesh-port.js";
import type { MakerOfSeat } from "./judge-mesh-resolve.js";
import type { JudgeMeshDeps, LoadJudgeMeshRuntime } from "./judge-mesh-runtime.js";
import type { JudgeClaimLevel, JudgePartition } from "./judge-manifest.js";
import type { ExecutionPort } from "./judge-run-closed.js";
import type { Sha256Hex } from "./judge-types.js";

export interface JudgeCiteCliOptions {
  readonly partition: string;
  readonly bundlePath: string;
  readonly payloadPath?: string;
  readonly configPath: string;
  readonly outDir: string;
  readonly runRef: string;
}
export interface JudgeCiteCliDeps {
  readonly port?: ExecutionPort;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly meshDeps?: JudgeMeshDeps;
  readonly loadJudgeMeshRuntime?: LoadJudgeMeshRuntime;
  readonly makerOfSeat?: MakerOfSeat;
}
export interface JudgeCiteCliOutcome {
  readonly exitCode: 0 | 1;
  readonly partition: JudgePartition;
  readonly claimLevel: JudgeClaimLevel;
  readonly primaryFilePath: string;
  readonly auditPrimaryFilePath: string | null;
  readonly tieBreakFilePath: string;
  readonly manifestFilePath: string;
  readonly tieBreakCapStopped: boolean;
  readonly cachedTieBreakHits: number;
  readonly attemptedLiveTieBreakCalls: number;
  readonly citeResult: JudgeCiteResult;
}

const trimmedText = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0 && value === value.trim();

/** SPEC s11 custody, before any source read: only discovery and dev may proceed. */
function refusePartition(partition: unknown): JudgePartition {
  if (partition === "test") {
    failCli("TEST_REQUIRES_EM_T2", "test requires EM-T2 (partition test refused until L33)");
  }
  if (partition === "eval-sealed") {
    failCli("EVAL_SEALED_REFUSED", "sealed requires EM-J3c (partition eval-sealed refused until EM-J3c)");
  }
  if (partition === "eval-open") {
    failCli("EVAL_OPEN_REFUSED", "eval-open requires EM-M1c2 (partition eval-open refused until L27a)");
  }
  if (partition !== "discovery" && partition !== "dev") {
    failCli("JUDGE_PARTITION_REFUSED", "partition must be one of discovery|dev");
  }
  return partition as JudgePartition;
}

function requireOption(value: unknown, field: string): string {
  if (!trimmedText(value)) {
    failCli("JUDGE_OPTION_INVALID", `${field} must be trimmed non-empty`);
  }
  return value as string;
}

function readJsonFile(path: string): unknown {
  return JSON.parse(readFileSync(path, "utf8")) as unknown;
}

/** Run one CLI J-CITE pass: refuse first, read inputs, preflight, judge, stamp the exit code. */
export async function runJudgeCiteCli(options: JudgeCiteCliOptions, deps?: JudgeCiteCliDeps): Promise<JudgeCiteCliOutcome> {
  const partition = refusePartition(options.partition);
  const claimLevel = claimLevelOf(partition);
  const bundlePath = requireOption(options.bundlePath, "bundlePath");
  const configPath = requireOption(options.configPath, "configPath");
  const outDir = requireOption(options.outDir, "outDir");
  const runRef = requireOption(options.runRef, "runRef");
  const payloadPath = options.payloadPath === undefined ? undefined : requireOption(options.payloadPath, "payloadPath");
  const manifest = readJsonFile(bundlePath);
  const bundle: CiteBundleInput = payloadPath === undefined
    ? { manifest }
    : { manifest, payload: readJsonFile(payloadPath) };
  const config = loadJudgeCiteCliConfig(readJsonFile(configPath));
  assertBindingForm(claimLevel, config.binding);
  const capability = issueBudgetCustodyCapability({
    issuer: "engram.eval.budget-custody-issuer/v1",
    budgetDigest: config.budgetDigest as Sha256Hex,
    custodyDigest: config.custodyDigest as Sha256Hex,
  });
  const cacheStore: OpenCacheStore = createOpenCacheStore(config.cacheEntries ?? []);
  let port: ExecutionPort;
  if (deps?.port !== undefined) {
    port = deps.port;
  } else {
    const meshPort = createJudgeMeshPort({
      env: deps?.env,
      meshDeps: deps?.meshDeps,
      loadJudgeMeshRuntime: deps?.loadJudgeMeshRuntime,
      makerOfSeat: deps?.makerOfSeat,
    });
    await meshPort.preflight([config.trio.primaryA, config.trio.primaryB, config.trio.tieBreaker]);
    port = meshPort;
  }
  const input: JudgeCiteInput = {
    bundle,
    capability,
    partition,
    claimLevel,
    trio: config.trio,
    port,
    tieBreakBudget: config.tieBreakBudget,
    tieBreakPartitions: config.tieBreakPartitions,
    sealedMakerAllowlist: config.sealedMakerAllowlist,
    cacheStore,
    runRef,
    outDir,
    binding: config.binding,
    ...(config.auditUnitIds === undefined ? {} : { auditUnitIds: config.auditUnitIds }),
    ...(config.inputCacheProvenance === undefined ? {} : { inputCacheProvenance: config.inputCacheProvenance }),
  };
  const citeResult = await runJudgeCite(input);
  const exitCode: 0 | 1 = citeResult.result.tieBreakCapStopped && partition !== "discovery" ? 1 : 0;
  return {
    exitCode,
    partition,
    claimLevel,
    primaryFilePath: citeResult.primaryFilePath,
    auditPrimaryFilePath: citeResult.auditPrimaryFilePath,
    tieBreakFilePath: citeResult.tieBreakFilePath,
    manifestFilePath: citeResult.manifestFilePath,
    tieBreakCapStopped: citeResult.result.tieBreakCapStopped,
    cachedTieBreakHits: citeResult.result.cachedTieBreakHits,
    attemptedLiveTieBreakCalls: citeResult.result.attemptedLiveTieBreakCalls,
    citeResult,
  };
}
