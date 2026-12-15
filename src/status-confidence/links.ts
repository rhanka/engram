// Lot SC6: the link validator — buildLink (never throws) and the locator JCS boundary (§SC6, erratum E2/E3).
import { isRecord } from "../profile-validate.js";
import { SUBJECT_TYPES, decodeSubjectSegment, subjectKeyOf, type SubjectType } from "./annotation.js";
import { ok, refusal, refuse, type Result } from "./diagnostics.js";
import { LINK_RELS, computeLinkId, linkLocatorOf, type Link, type LinkLocator, type LinkRel, type LinkValidationContext } from "./link-id.js";
import { scanJsonDuplicateKeys } from "./vocabulary-parse.js";

const RELS = new Set<string>(LINK_RELS);
const KINDS = new Set<string>(["internal", "external"]);
const TOKEN_KEYS = ["token", "secret", "api_key", "apikey", "auth"];
type Rec = Record<string, unknown>;
const malformed = (path: string, detail: string): Result<never> => refusal("SC_LINK_MALFORMED", path, detail);

/**
 * The `locator_jcs` boundary SC8 re-parses: text runs the §0 duplicate-key scan first, mapped to
 * SC_LINK_DUPLICATE_KEY (erratum E2); an object goes through the locator boundary. Malformed input refuses.
 */
export function parseLinkLocatorJcs(i: unknown): Result<LinkLocator> {
  try {
    if (typeof i !== "string") return linkLocatorOf(i);
    const scanned = scanJsonDuplicateKeys(i);
    if (!scanned.ok) {
      const first = scanned.diagnostics[0]!;
      return refusal<LinkLocator>(first.code === "SC_VOCAB_DUPLICATE_KEY" ? "SC_LINK_DUPLICATE_KEY" : "SC_LINK_MALFORMED", first.path, first.detail);
    }
    let parsed: unknown;
    try { parsed = JSON.parse(i); } catch { return malformed("locator", "not readable JSON text"); }
    return linkLocatorOf(parsed);
  } catch { return malformed("locator", "a locator is a plain object"); }
}

/** §0: a cyclic value is malformed — a link build carries plain, acyclic data, a record no reader may walk. */
function acyclic(root: unknown): boolean {
  const path = new Set<object>();
  const done = new WeakSet<object>();
  const walk = (value: unknown): boolean => {
    if (typeof value !== "object" || value === null) return true;
    if (path.has(value)) return false;
    if (done.has(value)) return true;
    path.add(value);
    const plain = Object.keys(value).every((key) => walk((value as Rec)[key]));
    path.delete(value);
    if (plain) done.add(value);
    return plain;
  };
  return walk(root);
}

/** Internal targets normalise once through SC2 `subjectKeyOf` (E3 encoding): decoded segments rebuild identically. */
function normaliseInternal(target: string): Result<string> {
  const bad = (): Result<string> => malformed("link.target", "an internal target is a subject key");
  const segments = target.split("/");
  if (segments.length === 5 && segments[0] === "view" && segments[2] === "occurrence" && (segments[3] === "entity" || segments[3] === "relation")) {
    const viewId = decodeSubjectSegment(segments[1]!);
    const occId = decodeSubjectSegment(segments[4]!);
    if (viewId === null || viewId === "" || occId === null || occId === "") return bad();
    const parent = subjectKeyOf("view", viewId);
    if (!parent.ok) return bad();
    const key = subjectKeyOf("occurrence", occId, { parent: parent.value, kind: segments[3] as "entity" | "relation", id: occId });
    return key.ok ? ok(key.value) : bad();
  }
  const slash = target.indexOf("/");
  if (slash < 0) return bad();
  const type = target.slice(0, slash);
  if (!(SUBJECT_TYPES as readonly string[]).includes(type) || type === "occurrence") return bad();
  const id = decodeSubjectSegment(target.slice(slash + 1));
  if (id === null || id === "") return bad();
  const key = subjectKeyOf(type as SubjectType, id);
  return key.ok ? ok(key.value) : bad();
}

/** External targets: HTTPS only, allow-listed host, no userinfo, no token-like query key (§SC6). */
function normaliseExternal(target: string, allowedHosts: readonly string[]): Result<string> {
  let url: URL;
  try { url = new URL(target); } catch { return malformed("link.target", "an external target must be a URL"); }
  if (url.protocol !== "https:") return refusal("SC_LINK_SCHEME", "link.target", "an external link is HTTPS only");
  if (url.username !== "" || url.password !== "") return refusal("SC_LINK_USERINFO", "link.target", "an external link carries no userinfo");
  if (!allowedHosts.some((allowed) => allowed.toLowerCase() === url.hostname.toLowerCase())) return refusal("SC_LINK_HOST", "link.target", "the host is not in the allow-list");
  for (const key of url.searchParams.keys()) {
    if (TOKEN_KEYS.some((token) => key.toLowerCase().includes(token))) return refusal("SC_LINK_TOKEN_QUERY", "link.target", "a token-like query key is refused");
  }
  return ok(url.href);
}

function checkContext(raw: unknown): Result<LinkValidationContext> {
  if (!isRecord(raw)) return malformed("ctx", "a validation context is required");
  if (typeof raw.ontology !== "string" || raw.ontology === "") return malformed("ctx.ontology", "the ontology is a non-empty string");
  if (typeof raw.registry !== "string" || raw.registry === "") return malformed("ctx.registry", "the registry is a non-empty string");
  if (raw.prefix !== undefined && typeof raw.prefix !== "string") return malformed("ctx.prefix", "the prefix is a string");
  if (!Array.isArray(raw.allowedHosts) || raw.allowedHosts.some((h) => typeof h !== "string" || h === "")) return malformed("ctx.allowedHosts", "allowed hosts are non-empty strings");
  const prefix = typeof raw.prefix === "string" && raw.prefix !== "" ? raw.prefix : "link-";
  return ok(Object.freeze({ ontology: raw.ontology, registry: raw.registry, prefix, allowedHosts: Object.freeze([...raw.allowedHosts]) }));
}

function buildChecked(i: unknown): Result<Link> {
  if (!isRecord(i) || !acyclic(i)) return malformed("link", "a link build carries plain, acyclic data");
  const checkedCtx = checkContext(i.ctx);
  if (!checkedCtx.ok) return refuse<Link>(...checkedCtx.diagnostics);
  const ctx = checkedCtx.value;
  if (!isRecord(i.link)) return malformed("link", "a link must be a plain object");
  const raw: Rec = i.link;
  if (typeof raw.sourceId !== "string" || raw.sourceId === "") return refusal("SC_LINK_SOURCE_MISSING", "link.sourceId", "a link carries its source association");
  if (typeof raw.rel !== "string" || !RELS.has(raw.rel)) return refusal("SC_LINK_REL_UNKNOWN", "link.rel", "a relation outside the closed set");
  const rel = raw.rel as LinkRel;
  if (rel === "source" && (typeof i.citationId !== "string" || i.citationId === "")) return refusal("SC_LINK_SOURCE_ID_REQUIRED", "citationId", "a source link carries its citation id");
  if (rel !== "source" && i.citationId !== undefined) return refusal("SC_LINK_CITATION_ID_FORBIDDEN", "citationId", "only a source link carries a citation id");
  if (typeof raw.kind !== "string" || !KINDS.has(raw.kind)) return malformed("link.kind", "a link kind is internal or external");
  if (typeof raw.target !== "string" || raw.target === "") return malformed("link.target", "a link target is a non-empty string");
  const target = raw.kind === "internal" ? normaliseInternal(raw.target) : normaliseExternal(raw.target, ctx.allowedHosts);
  if (!target.ok) return refuse<Link>(...target.diagnostics);
  if (typeof raw.label !== "string") return malformed("link.label", "a link label is a string");
  let locator: LinkLocator | undefined;
  if (raw.locator !== undefined) {
    const checked = linkLocatorOf(raw.locator);
    if (!checked.ok) return refuse<Link>(...checked.diagnostics);
    if (Object.keys(checked.value).length > 0) locator = checked.value;
  }
  let id = i.citationId as string;
  if (rel !== "source") {
    const generated = computeLinkId({ ontology: ctx.ontology, registry: ctx.registry, prefix: ctx.prefix, sourceId: raw.sourceId, rel, target: target.value, locator });
    if (!generated.ok) return refuse<Link>(...generated.diagnostics);
    id = generated.value;
  }
  if (raw.id !== undefined && raw.id !== id) return refusal("SC_LINK_ID_MISMATCH", "link.id", "the supplied id disagrees with the generated id");
  const link: Link = { kind: raw.kind as Link["kind"], sourceId: raw.sourceId, target: target.value, label: raw.label, rel, ...(locator ? { locator } : {}), id };
  return ok(Object.freeze(link));
}

/** §SC6: validates one link against the shared context and mints its id; malformed input refuses, never throws. */
export function buildLink(i: { ctx: LinkValidationContext; citationId?: string; link: Omit<Link, "id"> }): Result<Link> {
  try { return buildChecked(i); } catch { return malformed("link", "a link must be plain data"); }
}
