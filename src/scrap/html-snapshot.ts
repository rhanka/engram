import { parse, parseFragment, type DefaultTreeAdapterTypes as T } from "parse5";
export interface HtmlSnapshotProjection { sanitizedHtml: string; plainText: string; jsonLdBlocks: string[]; truncated: false }

const HTML_NS = "http://www.w3.org/1999/xhtml", SCOPES = new Set(["row", "col", "rowgroup", "colgroup"]), DIRS = new Set(["ltr", "rtl", "auto"]);
const TAG_GROUP = new Map([
  "html head body frameset form", "address article aside blockquote br caption dd div dl dt footer h1 h2 h3 h4 h5 h6 header li main nav ol p pre section table tbody td tfoot th thead tr ul",
  "b code em i small span strong a", "center details dialog dir fieldset figcaption figure hgroup legend listing menu noembed noframes plaintext search summary xmp",
  "title noscript button option optgroup select textarea output", "hr input img area datalist svg math iframe frame object embed video audio picture canvas",
  "script style template meta link base source track param wbr",
].flatMap((s, i) => s.split(" ").map((t) => [t, i + 1] as const)));
const asciiLower = (s: string): string => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const escText = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const isElem = (n: T.ChildNode): n is T.Element => "tagName" in n, groupOf = (tag: string): number => TAG_GROUP.get(tag) ?? 0;

function serializeAttrs(tag: string, attrs: T.Element["attrs"]): string {
  const parts = tag === "a" ? [' data-inert-link="true"'] : [], isCell = tag === "td" || tag === "th";
  for (const { name, value } of attrs) {
    if (name === "data-inert-link") continue;
    const v = value.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, ""), lo = asciiLower(v), kept = name === "colspan" && isCell && /^[1-9][0-9]{0,2}$/.test(v) ? v
      : name === "rowspan" && isCell && /^(?:0|[1-9][0-9]{0,3})$/.test(v) ? v
      : name === "scope" && tag === "th" && SCOPES.has(lo) ? lo
      : name === "headers" && isCell && v.length <= 256 && /^[A-Za-z0-9_.:-]+(?:\s+[A-Za-z0-9_.:-]+)*$/.test(v) ? v.replace(/\s+/g, " ")
      : name === "dir" && DIRS.has(lo) ? lo : name === "lang" && v.length <= 35 && /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/.test(v) ? v : null;
    if (kept !== null) parts.push(` ${name}="${escText(kept).replace(/"/g, "&quot;")}"`);
  }
  return parts.join("");
}

function firstInlineTextChar(node: T.Element): string | null {
  for (const c of node.childNodes) {
    if ("value" in c && c.value.length > 0) return c.value[0]!;
    const g = isElem(c) ? groupOf(c.tagName) : 7;
    if (g === 2 || g === 4) return ""; // block/<br> stop ("") vs empty inline (null), kept across nesting
    if (g < 5) { const ch = firstInlineTextChar(c as T.Element); if (ch !== null) return ch; }
  }
  return null;
}

export function projectHtmlSnapshot(rawBytes: Uint8Array): HtmlSnapshotProjection {
  const decoded = new TextDecoder("utf-8", { fatal: false, ignoreBOM: false }).decode(rawBytes);
  const doc = parse(decoded, { scriptingEnabled: true, sourceCodeLocationInfo: true });
  const scripts: Array<{ offset: number; body: string }> = [], plain: string[] = [], out: string[] = [];
  const collectJsonLd = (node: T.ParentNode): void => {
    for (const c of node.childNodes) if (isElem(c)) {
      if (c.tagName === "script" && c.namespaceURI === HTML_NS) {
        const type = c.attrs.find((a) => a.name === "type")?.value, loc = c.sourceCodeLocation;
        if (type && asciiLower((type.split(";", 1)[0] ?? "").trim()) === "application/ld+json" && loc?.startTag)
          scripts.push({ offset: loc.startOffset, body: decoded.slice(loc.startTag.endOffset, loc.endTag ? loc.endTag.startOffset : decoded.length) });
      } else if (!(c.tagName === "template" && c.namespaceURI === HTML_NS)) collectJsonLd(c);
    }
  };
  const walkPlain = (node: T.ParentNode, reparse: boolean): void => {
    for (const c of node.childNodes) {
      if ("value" in c) { plain.push(c.value); continue; }
      const g = isElem(c) ? groupOf(c.tagName) : 7;
      if (g >= 6) { if (g === 6) plain.push(" "); continue; }
      const el = c as T.Element, bounded = g === 1 || g === 2 || g === 4 || g === 5;
      if (bounded) plain.push(" ");
      if (el.tagName === "noscript" && reparse) walkPlain(parseFragment(el.childNodes.map((n) => ("value" in n ? n.value : "")).join(""), { scriptingEnabled: false }), false);
      else walkPlain(el, reparse);
      if (bounded) plain.push(" ");
    }
  };
  let seen = false, pending = false, endedWs = false;
  const reset = (): void => { pending = seen = endedWs = false; }, flush = (ch: string): void => { if (pending) { if (!endedWs && !/^[\t\n\f\r ]/.test(ch)) { out.push(" "); endedWs = true; } pending = false; } };
  const walkHtml = (node: T.ParentNode): void => {
    for (const c of node.childNodes) {
      if ("value" in c) { if (c.value) { flush(c.value); out.push(escText(c.value)); seen = true; endedWs = /[\t\n\f\r ]$/.test(c.value); } continue; }
      const t = isElem(c) ? c.tagName : "", g = isElem(c) ? groupOf(t) : 7, el = c as T.Element;
      if (g === 7) continue;
      if (g === 1 || g === 5 || g === 6) { if (seen) pending = true; if (g === 1) { walkHtml(el); if (seen) pending = true; } }
      else if (g === 4) { reset(); out.push("<div>"); walkHtml(el); reset(); out.push("</div>"); }
      else if (g === 2) { reset(); out.push(`<${t}${serializeAttrs(t, el.attrs)}>`); if (t !== "br") { walkHtml(el); reset(); out.push(`</${t}>`); } }
      else if (g === 3) {
        if (pending) { const ch = firstInlineTextChar(el); if (ch) flush(ch); }
        const tag = t === "a" ? "span" : t; out.push(`<${tag}${serializeAttrs(t, el.attrs)}>`); walkHtml(el); out.push(`</${tag}>`);
      } else walkHtml(el);
    }
  };
  collectJsonLd(doc); scripts.sort((a, b) => a.offset - b.offset); walkPlain(doc, true);
  const body = doc.childNodes.find((n): n is T.Element => isElem(n) && n.tagName === "html")?.childNodes.find((n): n is T.Element => isElem(n) && n.tagName === "body");
  if (body) walkHtml(body);
  return { sanitizedHtml: out.join(""), plainText: plain.join("").replace(/\s+/g, " ").trim(), jsonLdBlocks: scripts.map((s) => s.body), truncated: false };
}
