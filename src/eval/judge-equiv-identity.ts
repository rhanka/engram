import { fail, snapRecord } from "./judge-equiv-closed.js";
import { isWellFormed } from "./judge-text.js";
import { parseExtJudgeIdentity } from "./judge-ext-identity.js";
import type { ExtJudgeIdentity } from "./judge-ext-types.js";

const IDENTITY = "INVALID_JUDGE_EXT_IDENTITY" as const;

export function readJudge(raw: unknown): ExtJudgeIdentity {
  const parsed = parseExtJudgeIdentity(snapRecord(raw, ["model", "promptDigest", "rubricVersion"], ["modelVersion"], IDENTITY));
  if (!parsed.ok) { fail(IDENTITY); }
  const { model, rubricVersion, modelVersion } = parsed.identity;
  if (!isWellFormed(model) || !isWellFormed(rubricVersion) || (modelVersion !== undefined && !isWellFormed(modelVersion))) {
    fail(IDENTITY);
  }
  return parsed.identity;
}
