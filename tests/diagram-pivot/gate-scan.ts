// The static import scanner of the gate's purity test (P8, REVIEW-P8-fixr1 M4).
// One pattern per import form a source can use — `import x from`, `import "x"`,
// `export ... from`, `import("x")`, `require("x")` — so no specifier escapes it,
// and one denied table naming the design system, the host surfaces and the
// network clients (NOTE-diagram-pivot.r2.md §6 P8 import guard).
export const DENIED: readonly RegExp[] = [
  /^node:/,
  /^@sentropic\//,
  /^@h2a\//,
  /^h2a/,
  /dossier/,
  /^https?:/,
  /^(?:undici|axios|ws|node-fetch|got)$/,
];

/** Stateless: `.test` on a global pattern would carry `lastIndex` between calls. */
export const DENIED_PATTERN = new RegExp(DENIED.map((one) => one.source).join("|"));

/** Every module specifier a source names, whatever form it imports it in. */
const FORMS: readonly RegExp[] = [
  /\bfrom\s*["']([^"']+)["']/g,
  // A side-effect import starts a statement: the word alone can sit in a string.
  /(?:^|[;\n])\s*import\s*["']([^"']+)["']/g,
  /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
  /(?:^|[^.\w$])require\s*\(\s*["']([^"']+)["']\s*\)/g,
];

export function specifiers(text: string): readonly string[] {
  const found = FORMS.flatMap((form) => [...text.matchAll(form)].map((match) => match[1]!));
  return [...new Set(found)];
}

/** A comment names no module: a denied specifier in prose is not an import. */
export function withoutComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");
}

export function denied(specifier: string): boolean {
  return DENIED_PATTERN.test(specifier);
}

/** A bare specifier is denied too: the lot reaches nothing but its own files. */
export function relative(specifier: string): boolean {
  return specifier.startsWith("./") || specifier.startsWith("../");
}

export function requiresModule(text: string): boolean {
  return /(?:^|[^.\w$])require\s*\(/.test(text);
}
