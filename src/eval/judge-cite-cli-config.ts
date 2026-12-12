// EM-J3b split (SPEC s11): the closed `engram judge run` config file plus
// the claim-level derivation the CLI owns. The config carries everything a
// J-CITE pass needs except the bundle, the port, the capability and the
// cache store (the handler builds those); deep field validation stays with
// the downstream closed validators (capability issuer, cache store factory,
// runJudgeCite), so this loader closes only the top-level key set.
// Claim rule (SPEC s1 rule 5, s5.2 manifest): partition discovery stamps
// claimLevel discovery under a stub-form binding (stubDigest, datasetDigest
// null); partition dev stamps claimLevel selection under a card-form
// binding (cardDigest + datasetDigest). The form is checked here, before
// any port call, because the manifest parser would only refuse it after
// the run has already spent egress.
import { isDigest } from "../ontology-guardian/types.js";
import { closedPlainRecord } from "./judge-bundle-closed.js";
import type { JudgeCiteBinding } from "./judge-cite-binding.js";
import { failCli } from "./judge-cite-cli-port.js";
import type { OpenCacheEntry } from "./judge-custody-cache.js";
import type { CacheProvenanceEntry, JudgeClaimLevel, JudgePartition, TieBreakBudget } from "./judge-manifest.js";
import type { JudgeTrio } from "./judge-trio.js";

export interface JudgeCiteCliConfig {
  readonly trio: JudgeTrio;
  readonly tieBreakBudget: TieBreakBudget;
  readonly tieBreakPartitions: readonly JudgePartition[];
  readonly sealedMakerAllowlist: readonly string[];
  readonly binding: JudgeCiteBinding;
  readonly budgetDigest: string;
  readonly custodyDigest: string;
  readonly auditUnitIds?: readonly string[];
  readonly inputCacheProvenance?: readonly CacheProvenanceEntry[];
  readonly cacheEntries?: readonly OpenCacheEntry[];
}

const CONFIG_REQUIRED: readonly string[] = [
  "trio", "tieBreakBudget", "tieBreakPartitions", "sealedMakerAllowlist", "binding", "budgetDigest", "custodyDigest",
];
const CONFIG_OPTIONAL: readonly string[] = ["auditUnitIds", "inputCacheProvenance", "cacheEntries"];

/** The CLI stamps the claim level from the partition; callers never choose it. */
export function claimLevelOf(partition: JudgePartition): JudgeClaimLevel {
  if (partition === "discovery") {
    return "discovery";
  }
  return "selection";
}

function bindingField(binding: unknown, field: string): unknown {
  if (typeof binding !== "object" || binding === null || Array.isArray(binding)) {
    return undefined;
  }
  if (Object.getPrototypeOf(binding) !== Object.prototype) {
    return undefined;
  }
  return (binding as Record<string, unknown>)[field];
}

/** Refuse a binding whose digest form contradicts the stamped claim level, before any egress. */
export function assertBindingForm(claimLevel: JudgeClaimLevel, binding: unknown): void {
  if (claimLevel === "discovery") {
    const stubOk = isDigest(bindingField(binding, "stubDigest"));
    const cardNull = bindingField(binding, "cardDigest") === null;
    const datasetNull = bindingField(binding, "datasetDigest") === null;
    if (!stubOk || !cardNull || !datasetNull) {
      failCli("JUDGE_BINDING_CLAIM_MISMATCH", "discovery claim needs stubDigest and null cardDigest/datasetDigest in binding");
    }
    return;
  }
  const cardOk = isDigest(bindingField(binding, "cardDigest"));
  const stubNull = bindingField(binding, "stubDigest") === null;
  const datasetOk = isDigest(bindingField(binding, "datasetDigest"));
  if (!cardOk || !stubNull || !datasetOk) {
    failCli("JUDGE_BINDING_CLAIM_MISMATCH", "selection claim needs cardDigest and datasetDigest and null stubDigest in binding");
  }
}

/** Close the config key set; every field is then re-validated downstream before dispatch. */
export function loadJudgeCiteCliConfig(value: unknown): JudgeCiteCliConfig {
  const record = closedPlainRecord(value, CONFIG_REQUIRED, CONFIG_OPTIONAL, "judge-cite cli config");
  const base: JudgeCiteCliConfig = {
    trio: record.trio as JudgeTrio,
    tieBreakBudget: record.tieBreakBudget as TieBreakBudget,
    tieBreakPartitions: record.tieBreakPartitions as readonly JudgePartition[],
    sealedMakerAllowlist: record.sealedMakerAllowlist as readonly string[],
    binding: record.binding as JudgeCiteBinding,
    budgetDigest: record.budgetDigest as string,
    custodyDigest: record.custodyDigest as string,
  };
  if (record.auditUnitIds === undefined && record.inputCacheProvenance === undefined && record.cacheEntries === undefined) {
    return base;
  }
  return {
    ...base,
    ...(record.auditUnitIds === undefined ? {} : { auditUnitIds: record.auditUnitIds as readonly string[] }),
    ...(record.inputCacheProvenance === undefined ? {} : { inputCacheProvenance: record.inputCacheProvenance as readonly CacheProvenanceEntry[] }),
    ...(record.cacheEntries === undefined ? {} : { cacheEntries: record.cacheEntries as readonly OpenCacheEntry[] }),
  };
}
