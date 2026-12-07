// S3a: Node SheetCryptoPort (§3.1). The ONLY sheet-ontology module
// allowed a `node:*` import. Zero-Node hosts supply their own port.
import { createHash } from "node:crypto";
import type { SheetCryptoPort } from "./types.js";

export const NODE_SHEET_CRYPTO_PORT: SheetCryptoPort = {
  sha256Hex: (utf8Text: string) => createHash("sha256").update(utf8Text, "utf8").digest("hex"),
};
