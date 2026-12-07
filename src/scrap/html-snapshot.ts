import { parse, parseFragment, type DefaultTreeAdapterTypes as T } from "parse5";
export interface HtmlSnapshotProjection { sanitizedHtml: string; plainText: string; jsonLdBlocks: string[]; truncated: boolean }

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

function parseDoc(rawBytes: Uint8Array) {
  const decoded = new TextDecoder("utf-8", { fatal: false, ignoreBOM: false }).decode(rawBytes);
  const doc = parse(decoded, { scriptingEnabled: true, sourceCodeLocationInfo: true });
  const scripts: Array<{ offset: number; body: string }> = [];
  const collectJsonLd = (node: T.ParentNode): void => {
    for (const c of node.childNodes) if (isElem(c)) {
      if (c.tagName === "script" && c.namespaceURI === HTML_NS) {
        const type = c.attrs.find((a) => a.name === "type")?.value, loc = c.sourceCodeLocation;
        if (type && asciiLower((type.split(";", 1)[0] ?? "").trim()) === "application/ld+json" && loc?.startTag)
          scripts.push({ offset: loc.startOffset, body: decoded.slice(loc.startTag.endOffset, loc.endTag ? loc.endTag.startOffset : decoded.length) });
      } else if (!(c.tagName === "template" && c.namespaceURI === HTML_NS)) collectJsonLd(c);
    }
  };
  collectJsonLd(doc); scripts.sort((a, b) => a.offset - b.offset);
  const html = doc.childNodes.find((n): n is T.Element => isElem(n) && n.tagName === "html");
  const body = html?.childNodes.find((n): n is T.Element => isElem(n) && n.tagName === "body");
  return { doc, html, body, jsonLdBlocks: scripts.map((s) => s.body) };
}
function renderProjection(doc: T.ParentNode, body: T.Element | undefined, jsonLdBlocks: string[], truncated: boolean): HtmlSnapshotProjection {
  const plain: string[] = [], out: string[] = [];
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
  walkPlain(doc, true);
  if (body) walkHtml(body);
  return { sanitizedHtml: out.join(""), plainText: plain.join("").replace(/\s+/g, " ").trim(), jsonLdBlocks: [...jsonLdBlocks], truncated };
}
export function projectHtmlSnapshot(rawBytes: Uint8Array): HtmlSnapshotProjection & { truncated: false } {
  const { doc, body, jsonLdBlocks } = parseDoc(rawBytes);
  return renderProjection(doc, body, jsonLdBlocks, false) as HtmlSnapshotProjection & { truncated: false };
}
const ENCODER = new TextEncoder(), utf8 = (s: string): number => ENCODER.encode(s).byteLength;
/** Combined UTF-8 byte length of the HTML projection's three body fields (§3.1 item 4.2). */
export const projectionUtf8Bytes = (p: Pick<HtmlSnapshotProjection, "sanitizedHtml" | "plainText" | "jsonLdBlocks">): number =>
  utf8(p.sanitizedHtml) + utf8(p.plainText) + p.jsonLdBlocks.reduce((n, b) => n + utf8(b), 0);
type Leaf = { path: number[]; scalars: string[] | null; start: number; end: number };
function pruneBody(el: T.Element, leaf: Leaf, k: number, depth = 0): T.Element {
  const idx = leaf.path[depth]!, c = el.childNodes[idx]!;
  const last = depth + 1 < leaf.path.length ? pruneBody(c as T.Element, leaf, k, depth + 1)
    : leaf.scalars === null ? c
    : k - leaf.start === leaf.scalars.length ? c : { ...(c as T.TextNode), value: leaf.scalars.slice(0, k - leaf.start).join("") };
  return { ...el, childNodes: [...el.childNodes.slice(0, idx), last] };
}
/** Deterministic `<body>` leaf-unit prefixer preserving `<head>`, `jsonLdBlocks[]`, and zero-text boundaries (§3.1 item 4.5). */
export function createHtmlSnapshotPrefixer(rawBytes: Uint8Array): { unitCount: number; full: HtmlSnapshotProjection; prefixAt: (k: number) => HtmlSnapshotProjection } {
  const { doc, html, body, jsonLdBlocks } = parseDoc(rawBytes);
  const full = renderProjection(doc, body, jsonLdBlocks, false), leaves: Leaf[] = [];
  let unitCount = 0;
  const collect = (node: T.ParentNode, path: number[]): void => node.childNodes.forEach((c, idx) => {
    if ("value" in c) { if (c.value.length > 0) { const scalars = Array.from(c.value); leaves.push({ path: [...path, idx], scalars, start: unitCount, end: unitCount += scalars.length }); } return; }
    if (!isElem(c) || groupOf(c.tagName) >= 6) return; // skip void/stripped/embedded subtrees
    if (c.tagName === "noscript") { if (c.childNodes.some((n) => "value" in n && n.value.length > 0)) leaves.push({ path: [...path, idx], scalars: null, start: unitCount, end: ++unitCount }); return; }
    collect(c, [...path, idx]);
  });
  if (body) collect(body, []);
  const findLeaf = (k: number): Leaf => { let lo = 0, hi = leaves.length - 1; while (lo < hi) { const mid = Math.floor((lo + hi) / 2); if (leaves[mid]!.end < k) lo = mid + 1; else hi = mid; } return leaves[lo]!; };
  const prefixAt = (k: number): HtmlSnapshotProjection => {
    if (!Number.isInteger(k) || k < 0 || k > unitCount) throw new RangeError(`html-snapshot: prefix ${k} outside 0..${unitCount}`);
    if (!body) return full;
    const prunedBody = k === 0 ? { ...body, childNodes: [] } : pruneBody(body, findLeaf(k), k);
    const prunedHtml = { ...html!, childNodes: html!.childNodes.map((n) => (n === body ? prunedBody : n)) };
    const res = renderProjection({ ...doc, childNodes: doc.childNodes.map((n) => (n === html ? prunedHtml : n)) }, prunedBody, jsonLdBlocks, false);
    return { ...res, truncated: res.sanitizedHtml !== full.sanitizedHtml || res.plainText !== full.plainText };
  };
  return { unitCount, full, prefixAt };
}
/** Conservative deterministic bisection bracketing `f(0) <= maxSnapshotBytes < f(U)` without assuming monotonicity (§3.1 item 4.5). */
export function searchHtmlSnapshotPrefix(rawBytes: Uint8Array, maxSnapshotBytes: number): HtmlSnapshotProjection | null {
  const { unitCount, full, prefixAt } = createHtmlSnapshotPrefixer(rawBytes), jsonLdBytes = full.jsonLdBlocks.reduce((n, b) => n + utf8(b), 0);
  if (!(maxSnapshotBytes > jsonLdBytes)) return null;
  if (projectionUtf8Bytes(full) <= maxSnapshotBytes) return full;
  const p0 = prefixAt(0), pU = unitCount === 0 ? p0 : prefixAt(unitCount);
  if (projectionUtf8Bytes(p0) > maxSnapshotBytes) return null;
  if (projectionUtf8Bytes(pU) <= maxSnapshotBytes) return pU;
  let lo = 0, hi = unitCount, best = p0;
  while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2), cand = prefixAt(mid); if (projectionUtf8Bytes(cand) <= maxSnapshotBytes) { lo = mid; best = cand; } else hi = mid; }
  return best;
}
