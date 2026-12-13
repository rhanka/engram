// H2/H3: the browser build substitutes this module for ./node-crypto.js (see
// `sheetBrowserSubstitutions` in tsup.config.ts). No ambient port exists in a
// page, so the shared modules' Node defaults — `crypto = NODE_SHEET_CRYPTO_PORT`
// in metamodel-rows.ts — must refuse closedly rather than silently hash with
// whatever the host happens to expose. Every call the browser entry makes is
// bound to the port the host supplied to `createSheetOntologyBrowser`.
import type { SheetCryptoPort } from "./types.js";

export const NODE_SHEET_CRYPTO_PORT: SheetCryptoPort = Object.freeze({
  sha256Hex: (): string => {
    throw new Error(
      "sheet-crypto-port-missing: the browser entry requires a synchronous sha256Hex port (H2); "
      + "construct the API with createSheetOntologyBrowser({ sha256Hex })",
    );
  },
});
