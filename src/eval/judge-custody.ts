// EM-J2b (SPEC s5.2, s9.3): budget/custody authority — the capability mint kept from EM-J2a and
// the sealed-recipient custody check. The separate open cache store lives in
// `judge-custody-cache.ts` (split by responsibility) and is re-exported here.
import { isDigest } from "../ontology-guardian/types.js";
import { makerOfSeat } from "./maker-map.js";
import { strictRecord } from "./judge-budget.js";
import { byString, fail } from "./judge-run-closed.js";
import type { JudgeSeat, Sha256Hex } from "./judge-types.js";
import type { JudgeTrio } from "./judge-trio.js";

export {
  createOpenCacheStore,
  isOpenCacheStore,
  lookupOpenCacheEntry,
  type OpenCacheEntry,
  type OpenCacheStore,
} from "./judge-custody-cache.js";

const CAPABILITY_SEAL: unique symbol = Symbol("engram.eval.budget-custody-capability");
const CAPABILITY_VALUE = "engram.eval.budget-custody/v1";
const ISSUER_VALUE = "engram.eval.budget-custody-issuer/v1";
const issuedCapabilities = new WeakSet<object>();
const ISSUANCE_REQUIRED: readonly string[] = ["issuer", "budgetDigest", "custodyDigest"];
/** EM-J2b (A-M11) capability: the seal is a module-private symbol, so only this module mints one. */
export type BudgetCustodyCapability = { readonly [CAPABILITY_SEAL]: typeof CAPABILITY_VALUE };
/** The L06 custody record exchanged for a capability: real budget and custody digests, nothing else. */
export interface BudgetCustodyIssuance {
  readonly issuer: typeof ISSUER_VALUE;
  readonly budgetDigest: Sha256Hex;
  readonly custodyDigest: Sha256Hex;
}

/** M1: the sole issuance path, closed by the same strict record every other parser uses. EM-J2b
 * owns the authority behind these digests, so a copied, inherited or accessor-minted record is not
 * an issuance. */
export function issueBudgetCustodyCapability(issuance: BudgetCustodyIssuance): BudgetCustodyCapability {
  const record = strictRecord(issuance, ISSUANCE_REQUIRED, [], "capability issuance");
  if (record.issuer !== ISSUER_VALUE) {
    fail("issuance issuer must be the EM-J2b budget/custody issuer");
  }
  if (!isDigest(record.budgetDigest) || !isDigest(record.custodyDigest)) {
    fail("issuance digests must be 64-hex");
  }
  const capability: BudgetCustodyCapability = Object.freeze({ [CAPABILITY_SEAL]: CAPABILITY_VALUE });
  issuedCapabilities.add(capability);
  return capability;
}

/** B2: runtime boundary — a seal copy, a prototype delegation or a plain cast is not an issued capability. */
export function isIssuedBudgetCustodyCapability(value: unknown): value is BudgetCustodyCapability {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  if (!issuedCapabilities.has(value) || !Object.isFrozen(value)) {
    return false;
  }
  return (value as BudgetCustodyCapability)[CAPABILITY_SEAL] === CAPABILITY_VALUE;
}

const trimmedText = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0 && value === value.trim();
const makerOf = (seat: JudgeSeat): string => {
  const maker = makerOfSeat(seat);
  if (maker === null) {
    fail("sealed recipient seat is unmapped in the maker map");
  }
  return maker.maker;
};

/** SPEC s9.3: sealed text may go only to the two primary makers; the third maker never receives it. */
export function assertPrimaryMakersAllowlisted(trio: JudgeTrio, allowlist: readonly string[]): void {
  if (!Array.isArray(allowlist) || allowlist.length !== 2) {
    fail("sealedMakerAllowlist must hold exactly the two primary makers");
  }
  for (const maker of allowlist) {
    if (!trimmedText(maker)) {
      fail("sealedMakerAllowlist entries must be trimmed maker ids");
    }
  }
  if (!(allowlist[0]! < allowlist[1]!)) {
    fail("sealedMakerAllowlist must be sorted unique");
  }
  const makerA = makerOf(trio.primaryA);
  const makerB = makerOf(trio.primaryB);
  const tieMaker = makerOf(trio.tieBreaker);
  if (makerA === makerB) {
    fail("primary seats must come from two distinct makers");
  }
  const expected = [makerA, makerB].sort(byString);
  if (allowlist[0] !== expected[0] || allowlist[1] !== expected[1]) {
    fail("sealedMakerAllowlist must be exactly the two primary makers");
  }
  if (tieMaker === makerA || tieMaker === makerB) {
    fail("tie-breaker maker must not be a sealed recipient");
  }
}
