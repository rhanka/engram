// One canonical entry identity, shared by the reader and the writer (pure, browser-safe).
// Policy: NFC, Unicode simple case fold, "/" separators and one trailing slash folded
// away; "", ".", "..", absolute paths, drive letters, backslashes, empty components and
// NUL refuse. A duplicate under this identity refuses in both directions.
const DRIVE_PREFIX = /^[A-Za-z]:/;

/** The folds a one-code-point lowercase does not reach (Greek final sigma). */
const SIMPLE_FOLDS = new Map<string, string>([["\u03c2", "\u03c3"]]);

/** Unicode simple case fold: one code point in, one code point out, so nothing expands. */
export function simpleCaseFold(value: string): string {
  let out = "";
  for (const char of value) {
    const special = SIMPLE_FOLDS.get(char);
    if (special !== undefined) {
      out += special;
      continue;
    }
    const lower = char.toLowerCase();
    out += [...lower].length === 1 ? lower : char;
  }
  return out;
}

/** The identity both directions compare; null refuses the name outright. */
export function canonicalEntryIdentity(name: string): string | null {
  if (
    name.length === 0
    || name.includes("\0")
    || name.includes("\\")
    || name.startsWith("/")
    || DRIVE_PREFIX.test(name)
  ) {
    return null;
  }
  const body = name.endsWith("/") ? name.slice(0, -1) : name;
  const segments = body.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) return null;
  return segments.map((segment) => simpleCaseFold(segment.normalize("NFC"))).join("/").normalize("NFC");
}
