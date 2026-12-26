import { sign, verify, type KeyObject } from "node:crypto";

import { canonicalizeJcs } from "./canonical-json.js";

function signedMessage(format: string, unsigned: unknown): Buffer {
  return Buffer.from(`${format}\n${canonicalizeJcs(unsigned)}`, "utf8");
}

export function signMessage(format: string, unsigned: unknown, key: KeyObject): string {
  return sign(null, signedMessage(format, unsigned), key).toString("base64");
}

/** Verify the existing format-prefixed JCS signed-record message. */
export function verifyMessage(format: string, unsigned: unknown, key: KeyObject, signatureB64: string): boolean {
  try {
    return verify(null, signedMessage(format, unsigned), key, Buffer.from(signatureB64, "base64"));
  } catch {
    return false;
  }
}
