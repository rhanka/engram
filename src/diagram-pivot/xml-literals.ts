// H3 (Google Sheets add-on host): the served bundle may hold no comment-like
// text — `//`, `/*`, `<!--`, `-->` — string literals included. This lot-local
// copy of the comment-safe helpers keeps src/diagram-pivot self-contained (the
// codec purity rule admits only the canonical twin from outside the lot). The
// characters come from calls, the one form esbuild does not fold back into a
// literal, so the emitted text stays free of the forbidden sequences while the
// runtime values are unchanged.

/** One forward slash, produced by a call so the minifier cannot fold `//`. */
function fwdSlash(): string {
  return String.fromCharCode(0x2f);
}

/** An `http:` URI whose two slashes come from calls: `httpUri("www.w3.org/2000/xmlns/")`. */
export function httpUri(rest: string): string {
  return "http:" + fwdSlash() + fwdSlash() + rest;
}

/** The two hyphens of an XML comment delimiter, built by a call so `<!--` and `-->` never appear as text. */
export function hyphenPair(): string {
  return String.fromCharCode(0x2d, 0x2d);
}
