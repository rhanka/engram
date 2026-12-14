// One canonical entry identity, shared by the reader and the writer (pure, browser-safe).
// Policy: NFC, Unicode simple case fold, "/" separators and one trailing slash folded
// away; "", ".", "..", absolute paths, drive letters, backslashes, empty components and
// NUL refuse. A duplicate under this identity refuses in both directions.
const DRIVE_PREFIX = /^[A-Za-z]:/;

/** True when `value` holds exactly one code point. */
function isOnePoint(value: string): boolean {
  const [first, ...rest] = value;
  return first !== undefined && rest.length === 0;
}

/** Unicode simple case fold: one code point in, at most one out, so nothing expands.
 * A code point folds through upper-then-lower when that lands on one code point
 * (U+017F LONG S→s, U+212A KELVIN→k, U+212B ANGSTROM→å, ς→σ), else through its own
 * lowercase, else it keeps itself: full folding is never applied, so ß never equals
 * ss. Two consequences, deliberate and documented: U+1E9E ẞ folds to ß, and Turkish
 * dotless U+0131 ı folds to i (so ı collides with i, while U+0130 İ keeps itself
 * because both of its lowercase forms are two code points). */
export function simpleCaseFold(value: string): string {
  let out = "";
  for (const char of value) {
    const paired = char.toUpperCase().toLowerCase();
    const own = char.toLowerCase();
    out += isOnePoint(paired) ? paired : isOnePoint(own) ? own : char;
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
