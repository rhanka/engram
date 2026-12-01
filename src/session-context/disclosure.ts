import { createHash } from "node:crypto";
import type { SessionContextBindingV1 } from "@sentropic/mcp-platform/memory";
import type { MemoryErrorCode, Result } from "../../engram-memory/dist/contracts/index.js";
import { assertDigest } from "../../engram-memory/dist/validation.js";
import {
  PII_CATEGORY_RULES_V1,
  createConfidentialityDenyListV1,
  evaluateEgressBoundaryV1,
  screenForDenyListV1,
  validateConfidentialityDenyListV1,
  type ConfidentialityDenyListV1,
  type PiiArmorExpectedPolicyV1,
  type PiiArmorRedactionReceiptV1,
  type PiiArmorStampV1,
} from "../../engram-memory/dist/index.js";
import {
  isValidWorktreeId,
  type SessionContextItemRefV1,
  type Sha256Digest,
} from "../session-front-contracts.js";
import { MAX_SELECTOR_REF_BYTES } from "./gate.js";
import { SESSION_CONTEXT_SLICE_ORDER, type SessionContextSliceV1 } from "./view.js";

declare const DISCLOSURE_ADMITTED: unique symbol;

export type AdmittedDisclosureValue<Kind extends string, Shape> = Shape & {
  readonly [DISCLOSURE_ADMITTED]: Kind;
};

export type SessionDisclosureTransportV1 = "journal_ingest" | "mcp_search";
export type SessionDisclosureReaderKindV1 = "main_model" | "shadow" | "dreaming";
export type SessionDisclosureReaderClassV1 =
  | "local"
  | "external_authorized"
  | "external_unauthorized";

export interface SessionReaderClassificationV1 {
  readonly readerClass: SessionDisclosureReaderClassV1;
  readonly hasReaderFact: boolean;
  readonly isLocal: boolean;
  readonly contentAuthorized: boolean;
  readonly readerModelRef?: string;
}

export type AdmittedSessionBinding = AdmittedDisclosureValue<"binding", SessionContextBindingV1>;

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

export class DisclosureEntryRefusal {
  constructor(
    readonly code: MemoryErrorCode,
    readonly message: string,
  ) {}
}

export function disclosureFailure(
  code: MemoryErrorCode,
  message: string,
): Result<never> {
  return { ok: false, error: { operation: "capture", code, message, retryable: false } };
}

export function enterDisclosure<T>(read: () => T): Result<T> {
  try {
    return { ok: true, value: read() };
  } catch (thrown) {
    if (thrown instanceof DisclosureEntryRefusal) {
      return disclosureFailure(thrown.code, thrown.message);
    }
    return disclosureFailure("INVALID_SCHEMA", "Session disclosure input is not readable.");
  }
}

export function sha256Text(text: string): Sha256Digest {
  return `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}` as Sha256Digest;
}

export function isWellFormedUnicode(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const unit = value.charCodeAt(index);
    if (unit >= 0xdc00 && unit <= 0xdfff) return false;
    if (unit >= 0xd800 && unit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      index += 1;
    }
  }
  return true;
}

export function readClosedObjectOnce(
  raw: unknown,
  label: string,
  allowedKeys: ReadonlySet<string>,
  apartKeys?: ReadonlySet<string>,
): {
  readonly fields: Readonly<Record<string, unknown>>;
  readonly apart: ReadonlyMap<string, unknown>;
} {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label} must be a plain object.`);
  }
  const proto = Reflect.getPrototypeOf(raw);
  if (proto !== Object.prototype && proto !== null) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label} must be a plain object.`);
  }
  const ownKeys = Reflect.ownKeys(raw);
  if (ownKeys.length > allowedKeys.size) {
    throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label} contains an unexpected key.`);
  }
  const fields: Record<string, unknown> = Object.create(null);
  const apart = new Map<string, unknown>();
  for (const rawKey of ownKeys) {
    if (typeof rawKey !== "string" || !isWellFormedUnicode(rawKey)) {
      throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label} contains an invalid key.`);
    }
    const key = rawKey.normalize("NFC");
    if (rawKey === "__proto__" || key === "__proto__" || key !== rawKey) {
      throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label} contains a forbidden key.`);
    }
    if (!allowedKeys.has(key) || Object.hasOwn(fields, key) || apart.has(key)) {
      throw new DisclosureEntryRefusal("INVALID_SCHEMA", `${label}.${key} is not allowed.`);
    }
    const desc = Reflect.getOwnPropertyDescriptor(raw, rawKey);
    if (desc === undefined || desc.enumerable !== true || !("value" in desc)) {
      throw new DisclosureEntryRefusal(
        "INVALID_SCHEMA",
        `${label}.${key} must be an enumerable data property.`,
      );
    }
    if (apartKeys !== undefined && apartKeys.has(key)) apart.set(key, desc.value);
    else fields[key] = desc.value;
  }
  return { fields, apart };
}
