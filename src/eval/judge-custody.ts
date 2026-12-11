// EM-J2a (SPEC §5.1, §10): the budget/custody capability mint — the sole issuance path for a
// capability `createJudgeRunCore` accepts, kept here (its L06 home) so `judge-run.ts` exports
// only `createJudgeRunCore`. EM-J2b owns the real budget/custody authority behind these digests:
// this lot validates only the closed issuance shape and the 64-hex digests.
import { isDigest } from "../ontology-guardian/types.js";
import { fail } from "./judge-run-closed.js";
import type { Sha256Hex } from "./judge-types.js";

const CAPABILITY_SEAL: unique symbol = Symbol("engram.eval.budget-custody-capability");
const CAPABILITY_VALUE = "engram.eval.budget-custody/v1";
const ISSUER_VALUE = "engram.eval.budget-custody-issuer/v1";
const issuedCapabilities = new WeakSet<object>();
/** EM-J2b (A-M11) capability: the seal is a module-private symbol, so only this module mints one. */
export type BudgetCustodyCapability = { readonly [CAPABILITY_SEAL]: typeof CAPABILITY_VALUE };
/** The L06 custody record exchanged for a capability: real budget and custody digests, nothing else. */
export interface BudgetCustodyIssuance {
  readonly issuer: typeof ISSUER_VALUE;
  readonly budgetDigest: Sha256Hex;
  readonly custodyDigest: Sha256Hex;
}

/** B2: the sole issuance path. EM-J2b owns the authority behind these digests. */
export function issueBudgetCustodyCapability(issuance: BudgetCustodyIssuance): BudgetCustodyCapability {
  if (typeof issuance !== "object" || issuance === null) fail("capability issuance must be an object");
  const record = issuance as unknown as Record<string, unknown>;
  if (!Object.keys(record).every((key) => key === "issuer" || key === "budgetDigest" || key === "custodyDigest")) fail("issuance must be closed");
  if (record.issuer !== ISSUER_VALUE) fail("issuance issuer must be the EM-J2b budget/custody issuer");
  if (!isDigest(record.budgetDigest) || !isDigest(record.custodyDigest)) fail("issuance digests must be 64-hex");
  const capability: BudgetCustodyCapability = Object.freeze({ [CAPABILITY_SEAL]: CAPABILITY_VALUE });
  issuedCapabilities.add(capability);
  return capability;
}

/** B2: runtime boundary — a seal copy, a prototype delegation or a plain cast is not an issued capability. */
export function isIssuedBudgetCustodyCapability(value: unknown): value is BudgetCustodyCapability {
  if (typeof value !== "object" || value === null) return false;
  if (!issuedCapabilities.has(value) || !Object.isFrozen(value)) return false;
  return (value as BudgetCustodyCapability)[CAPABILITY_SEAL] === CAPABILITY_VALUE;
}
