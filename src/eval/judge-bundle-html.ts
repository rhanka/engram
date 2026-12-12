// L08b fixr2 (REVIEW-L08b r2 B1): the deterministic HTML snapshot projection.
// A frozen html snapshot may carry only `sanitizedHtml` (a legacy but valid
// payload body), so the judge would otherwise lose its source context and fall
// back to a placeholder. This module projects such a body to text: comments,
// script and style bodies, tags and entity escapes removed, block boundaries
// and <br> kept as newlines, horizontal whitespace collapsed per line and blank
// lines dropped. Pure and dependency-free, so one snapshot always yields the
// same excerpt window.
const COMMENT_RE = /<!--[\s\S]*?-->/g;
const SCRIPT_STYLE_RE = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const LINE_BREAK_RE = /<br\b[^>]*>/gi;
const BLOCK_BOUNDARY_RE = new RegExp(
  "<\\/(?:p|div|li|ul|ol|tr|td|th|h[1-6]|blockquote|section|article|header|footer|main|nav|table"
    + "|thead|tbody|figure|figcaption|dd|dt)\\s*>",
  "gi",
);
const TAG_RE = /<[^>]*>/g;
const ENTITY_RE = /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g;
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ",
  ndash: "-", mdash: "-", hellip: "...", laquo: "\u00ab", raquo: "\u00bb",
  lsquo: "'", rsquo: "'", ldquo: "\"", rdquo: "\"",
};

/** One entity reference as text; an unknown or out-of-range code point stays verbatim. */
function entityText(body: string): string {
  if (body.startsWith("#")) {
    const hex = body.startsWith("#x") || body.startsWith("#X");
    const code = Number.parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
    return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : `&${body};`;
  }
  return NAMED_ENTITIES[body] ?? `&${body};`;
}

/** Project one sanitized html snapshot body to the plain text the excerpt window is taken from. */
export function htmlSnapshotText(html: string): string {
  return html
    .replace(COMMENT_RE, " ")
    .replace(SCRIPT_STYLE_RE, " ")
    .replace(LINE_BREAK_RE, "\n")
    .replace(BLOCK_BOUNDARY_RE, "\n")
    .replace(TAG_RE, "")
    .replace(ENTITY_RE, (whole: string, body: string) => entityText(body))
    .split("\n")
    .map((line) => line.replace(/[ \t\f\v\u00a0]+/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n");
}
