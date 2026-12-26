import { verify, type KeyObject } from "node:crypto";

import { canonicalizeJcs } from "./canonical-json.js";

/** Verify the existing format-prefixed JCS signed-record message. */
export function verifyMessage(format: string, unsigned: unknown, key: KeyObject, signatureB64: string): boolean {
  try {
    const message = Buffer.from(`${format}\n${canonicalizeJcs(unsigned)}`, "utf8");
    return verify(null, message, key, Buffer.from(signatureB64, "base64"));
  } catch {
    return false;
  }
}
