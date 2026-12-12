// L08b fixr3 (REVIEW-L08b r3 B1): the deterministic HTML snapshot projection.
// A frozen html snapshot may carry only `sanitizedHtml` (a legacy but valid
// payload body), so the judge would otherwise lose its source context and fall
// back to a placeholder. This module projects such a body to the visible text a
// reader would see: comments, script and style bodies, tags and entity escapes
// removed, block boundaries and <br> kept as newlines, horizontal whitespace
// collapsed per line and blank lines dropped. Tag scanning is quote-aware, so
// `<p title="a > b"></p>` yields no text at all — the caller then refuses the
// snapshot instead of judging an empty excerpt — and named and numeric entities
// decode to their character. Pure and dependency-free, so one snapshot always
// yields the same excerpt window.
/** Elements whose content is markup, never text. */
const RAW_TEXT_TAGS = new Set(["script", "style"]);
/** Elements that end a text line, as a reader sees the block boundary. */
const BLOCK_TAGS = new Set([
  "p", "div", "li", "ul", "ol", "dl", "dd", "dt", "tr", "td", "th", "table", "thead", "tbody", "tfoot",
  "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "section", "article", "header", "footer", "main",
  "nav", "figure", "figcaption", "pre", "aside",
]);
/** A tag opens with `<`, an optional `/`, then a letter, `!` or `?`; a bare `<` is text. */
const TAG_START_RE = /^<[/!?]?[a-zA-Z]/;
const TAG_NAME_RE = /^<\/?\s*([a-zA-Z][a-zA-Z0-9]*)/;
const ENTITY_RE = /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g;
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ",
  ndash: "-", mdash: "-", hellip: "...", laquo: "\u00ab", raquo: "\u00bb",
  lsquo: "'", rsquo: "'", ldquo: "\"", rdquo: "\"", middot: "\u00b7", bull: "\u2022",
  eacute: "\u00e9", egrave: "\u00e8", ecirc: "\u00ea", agrave: "\u00e0", aacute: "\u00e1",
  acirc: "\u00e2", ccedil: "\u00e7", ugrave: "\u00f9", ucirc: "\u00fb", icirc: "\u00ee",
  ocirc: "\u00f4", ntilde: "\u00f1", aelig: "\u00e6", oelig: "\u0153", szlig: "\u00df",
  Eacute: "\u00c9", Agrave: "\u00c0", Ccedil: "\u00c7", deg: "\u00b0", euro: "\u20ac",
  times: "\u00d7", plusmn: "\u00b1", frac12: "\u00bd", sup2: "\u00b2", sup3: "\u00b3",
  copy: "\u00a9", reg: "\u00ae", trade: "\u2122",
};

/** One entity reference as text; an unknown or out-of-range code point stays verbatim. */
function entityText(body: string): string {
  if (body.startsWith("#")) {
    const hex = body.startsWith("#x") || body.startsWith("#X");
    const code = Number.parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
    return Number.isInteger(code) && code >= 0 && code <= 0x10ffff && code !== 0
      ? String.fromCodePoint(code)
      : `&${body};`;
  }
  return NAMED_ENTITIES[body] ?? `&${body};`;
}

const decodeEntities = (chunk: string): string => chunk.replace(ENTITY_RE, (whole: string, body: string) => entityText(body));

/** Index just past the `>` that closes the tag opening at `start`, quoted attribute values included. */
function tagEnd(html: string, start: number): number {
  let quote = "";
  for (let at = start + 1; at < html.length; at += 1) {
    const char = html[at]!;
    if (quote !== "") {
      if (char === quote) quote = "";
    } else if (char === "\"" || char === "'") {
      quote = char;
    } else if (char === ">") {
      return at + 1;
    }
  }
  return html.length;
}

/** Project one sanitized html snapshot body to the plain text the excerpt window is taken from. */
export function htmlSnapshotText(html: string): string {
  const lower = html.toLowerCase();
  let text = "";
  let at = 0;
  while (at < html.length) {
    const open = html.indexOf("<", at);
    if (open < 0) {
      text += decodeEntities(html.slice(at));
      break;
    }
    text += decodeEntities(html.slice(at, open));
    if (html.startsWith("<!--", open)) {
      const close = html.indexOf("-->", open + 4);
      at = close < 0 ? html.length : close + 3;
      continue;
    }
    const end = tagEnd(html, open);
    const raw = html.slice(open, end);
    if (!TAG_START_RE.test(raw)) {
      text += "<";
      at = open + 1;
      continue;
    }
    const name = (TAG_NAME_RE.exec(raw)?.[1] ?? "").toLowerCase();
    const closing = raw.startsWith("</");
    at = end;
    if (RAW_TEXT_TAGS.has(name) && !closing) {
      const close = lower.indexOf(`</${name}`, at);
      at = close < 0 ? html.length : tagEnd(html, close);
      continue;
    }
    if (name === "br" || name === "hr" || (closing && BLOCK_TAGS.has(name))) {
      text += "\n";
    }
  }
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t\f\v\u00a0]+/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n");
}
