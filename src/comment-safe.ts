// H3 (Google Sheets add-on host): the served bundle may hold no comment-like
// text anywhere — `//`, `/*`, `<!--`, `-->` — because HtmlService strips it,
// string literals included. Two adjacent slashes inside a URI or a JSON-pointer
// escape therefore cannot be written as source text: esbuild folds both string
// literals and imported constants back into `"https://…"` and `/\//g`, so the
// slash is taken from this call instead. A call is the one form the minifier
// cannot see through (esbuild 0.27: literals and const bindings fold, calls do
// not), which keeps the emitted module free of the forbidden sequences while
// the runtime value stays exactly one forward slash.
export function fwdSlash(): string {
  return String.fromCharCode(0x2f);
}

/** An `http:` URI whose two slashes come from `fwdSlash()`: `httpUri("www.w3.org/2000/xmlns/")`. */
export function httpUri(rest: string): string {
  return "http:" + fwdSlash() + fwdSlash() + rest;
}
