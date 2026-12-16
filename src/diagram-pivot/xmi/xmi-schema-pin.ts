// XMI schema pinning. The descriptor digest pins the self-authored target descriptor
// (versions, namespaces, profile set) and says nothing about the XSD bytes themselves.
// Schema-byte evidence is a separate record, verified out of band: while it is absent
// the admission keeps the standing draft, and no path may present the descriptor digest
// as schema authentication.
import { invalid, isRecord, refuse } from "../check-internal.js";
import type { Refused } from "../port.js";

export type XmiSchemaStanding = "draft" | "confirmed";
export type XmiSchemaByteEvidence =
  | { readonly status: "absent" }
  | { readonly status: "externally-verified"; readonly digest: string; readonly verifier: string; readonly acquired: string };
/** What admission reports: the descriptor pin, the separate byte evidence, and the standing it buys. */
export interface XmiSchemaPin {
  /** Digest of the target descriptor only. It authenticates no schema bytes. */
  readonly descriptorDigest: string;
  /** Distinct record: `{ status: "absent" }` until schema bytes are acquired and verified. */
  readonly schemaBytes: XmiSchemaByteEvidence;
  /** `draft` while byte evidence is absent; `confirmed` only with externally verified bytes. */
  readonly standing: XmiSchemaStanding;
}

/** The schema bytes are not acquired: only the descriptor is pinned, so the draft stands. */
export const XMI_SCHEMA_BYTE_EVIDENCE: XmiSchemaByteEvidence = Object.freeze({ status: "absent" });

export const isRealDigest = (value: unknown): value is string =>
  typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value) && new Set(value.slice(7)).size > 2;

const VERIFIED_FIELDS = ["verifier", "acquired"] as const;

/** Refuses malformed byte evidence and any attempt to reuse the descriptor digest as authentication. */
export function checkSchemaByteEvidence(descriptorDigest: unknown, evidence: unknown): Refused | undefined {
  if (!isRecord(evidence)) return refuse([invalid("schemaByteEvidence", "schema-byte evidence must be a record")]);
  if (evidence.status === "absent") {
    const claimed = Object.keys(evidence).filter((key) => key !== "status");
    return claimed.length === 0 ? undefined
      : refuse([invalid("schemaByteEvidence", `absent schema-byte evidence carries no ${claimed.join(", ")}: a descriptor digest is not schema authentication`)]);
  }
  if (evidence.status !== "externally-verified") return refuse([invalid("schemaByteEvidence.status", "status must be absent or externally-verified")]);
  if (!isRealDigest(evidence.digest)) return refuse([invalid("schemaByteEvidence.digest", "externally verified schema-byte evidence needs a real sha256 digest")]);
  if (evidence.digest === descriptorDigest) return refuse([invalid("schemaByteEvidence.digest", "the descriptor digest cannot stand in for schema-byte evidence")]);
  const unproven = VERIFIED_FIELDS.filter((field) => typeof evidence[field] !== "string" || (evidence[field] as string).trim() === "");
  return unproven.length === 0 ? undefined
    : refuse([invalid("schemaByteEvidence", `externally verified schema-byte evidence needs ${unproven.join(", ")}`)]);
}

/** Projects the pinned descriptor and the separate byte evidence into the admission output. */
export const schemaPinOf = (descriptorDigest: string, schemaBytes: XmiSchemaByteEvidence): XmiSchemaPin =>
  Object.freeze({ descriptorDigest, schemaBytes, standing: schemaBytes.status === "externally-verified" ? "confirmed" : "draft" });
