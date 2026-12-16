// engram.sparx-bridge/0.1 — schema validation of an OEF export (lot O4, r1).
// Design: PLAN-sparx-codec-lots-wonder.r2 section O4 and section 3.1, with the
// round-1 review ruling: a self-authored or synthetic XSD never earns the
// actual-schema `passed` state. A mounted synthetic schema set is therefore
// reported as `passed-synthetic`, explicitly separate from actual acceptance.
// The actual `passed` state requires an externally acquired pinned schema
// set: the mounted files must digest to the pinned schema digest frozen in
// the inventory pins, and an independent validation record (outcome pass, no
// failures, the same pinned digest, and an exportDigest covering this exact
// export's SHA-256) must cover the run. Until the pinned
// digest is measured and recorded, actual acceptance stays `draft` and no
// synthetic pass is ever borrowed for it. The inventory-only check in
// oef-write.ts remains the weaker internal check. The interpreter refuses
// incomplete validation instead of degrading permissively: unresolved types,
// group/all/restriction constructs it does not interpret, duplicate or
// cross-namespace declarations, a root namespace outside the target
// namespace, an xsi:type that is unresolved or not derived from the declared
// type, and content under a builtin or empty type all fault. Inherited
// constraints are merged through the extension base chain before checking.
import { digestOfPreimage, sha256Hex } from "../../ontology-guardian/canonical.js"; import { isRecord } from "../check-internal.js";
import { readXml, type XmlElement } from "../xml-read.js"; import { OEF_INVENTORY_PINS } from "./oef-inventory.js";
export interface OefSchemaMount { readonly directory: string; readonly files: Readonly<Record<string, Uint8Array>>; readonly actual?: boolean; readonly record?: unknown }
export type OefSchemaValidation = | { readonly status: "passed"; readonly files: number }
| { readonly status: "passed-synthetic"; readonly files: number }
| { readonly status: "draft"; readonly reason: "missing-validation-record" | "missing-schema-directory" | "unpinned-schema-set" | "missing-actual-record" } | { readonly status: "failed"; readonly faults: readonly string[] };
const XS = "http://www.w3.org/2001/XMLSchema", XMLNS = "http://www.w3.org/2000/xmlns/", XML = "http://www.w3.org/XML/1998/namespace", XSI = "http://www.w3.org/2001/XMLSchema-instance";
const BUILTINS = new Set(["string", "normalizedString", "token", "language", "NMTOKEN", "Name", "NCName", "QName", "ID", "IDREF", "IDREFS", "ENTITY", "ENTITIES", "anyURI", "boolean", "decimal", "integer", "nonPositiveInteger", "negativeInteger", "long", "int", "short", "byte", "nonNegativeInteger", "unsignedLong", "unsignedInt", "unsignedShort", "unsignedByte", "positiveInteger", "double", "float", "dateTime", "date", "time", "duration", "hexBinary", "base64Binary", "anyType", "anySimpleType"]);
const NON_ENUM_FACETS = new Set(["length", "minLength", "maxLength", "pattern", "minInclusive", "maxInclusive", "minExclusive", "maxExclusive", "totalDigits", "fractionDigits", "whiteSpace"]);
const local = (name: string): string => name.slice(name.indexOf(":") + 1);
const attr = (node: XmlElement, name: string): string | undefined => node.attributes.find((a) => a.namespaceURI === null && local(a.name) === name)?.value; const elKids = (node: XmlElement): XmlElement[] => node.children.filter((c): c is XmlElement => typeof c !== "string");
const xsKids = (node: XmlElement, name: string): XmlElement[] => elKids(node).filter((c) => c.namespaceURI === XS && local(c.name) === name); const occurs = (node: XmlElement): { min: number; max: number } => { const min = Number(attr(node, "minOccurs") ?? "1"), raw = attr(node, "maxOccurs") ?? "1", max = Number(raw); return { min: Number.isFinite(min) ? min : 1, max: raw === "unbounded" ? Infinity : Number.isFinite(max) ? max : 1 }; };
interface AttrDecl { readonly name: string; readonly required: boolean; readonly enumType?: string; readonly ref?: string } interface Particle { readonly kind: "element" | "any"; readonly name?: string; readonly type?: string; readonly ref?: boolean; readonly alts?: readonly Particle[]; readonly min: number; readonly max: number }
interface TypeDecl { readonly particles: readonly Particle[]; readonly attributes: readonly AttrDecl[]; readonly anyAttribute: boolean; readonly base?: string } interface Schema { targetNs: string | null; targetNsSeen: boolean; globals: Map<string, string>; types: Map<string, TypeDecl>; enums: Map<string, readonly string[]>; attrGlobals: Set<string>; inline: number }
const newSchema = (): Schema => ({ targetNs: null, targetNsSeen: false, globals: new Map(), types: new Map(), enums: new Map(), attrGlobals: new Set(), inline: 0 }); function registerInline(node: XmlElement, schema: Schema, fresh: () => string, faults: string[]): string {
const name = fresh(); if (local(node.name) === "simpleType") { const restr = xsKids(node, "restriction")[0]; if (restr !== undefined && elKids(restr).some((k) => NON_ENUM_FACETS.has(local(k.name)))) faults.push("schema: a simpleType facet other than enumeration is not interpreted"); schema.enums.set(name, restr === undefined ? [] : xsKids(restr, "enumeration").map((e) => attr(e, "value") ?? "")); }
else schema.types.set(name, parseType(node, schema, fresh, faults)); return name;
} function parseAttrs(node: XmlElement, schema: Schema, fresh: () => string, into: AttrDecl[], faults: string[]): boolean {
let anyAttribute = false; for (const child of elKids(node)) {
const name = local(child.name); if (child.namespaceURI !== XS) continue;
if (name === "anyAttribute") anyAttribute = true; else if (name === "attributeGroup") faults.push("schema: an attributeGroup reference is not interpreted"); else if (name === "attribute") {
const inline = xsKids(child, "simpleType")[0]; into.push({ name: attr(child, "name") ?? local(attr(child, "ref") ?? ""), required: attr(child, "use") === "required", ...(attr(child, "ref") !== undefined && attr(child, "name") === undefined ? { ref: local(attr(child, "ref")!) } : {}), ...(attr(child, "type") !== undefined ? { enumType: local(attr(child, "type")!) } : inline !== undefined ? { enumType: registerInline(inline, schema, fresh, faults) } : {}) });
} else if (name !== "element" && name !== "complexType" && name !== "simpleType") anyAttribute = parseAttrs(child, schema, fresh, into, faults) || anyAttribute; }
return anyAttribute; }
function parseType(node: XmlElement, schema: Schema, fresh: () => string, faults: string[]): TypeDecl { const cc = xsKids(node, "complexContent")[0], ccKids = cc === undefined ? [] : elKids(cc), ext = ccKids.find((k) => local(k.name) === "extension"), restr = ccKids.find((k) => local(k.name) === "restriction");
let base: string | undefined; if (ext !== undefined) { const raw = attr(ext, "base"); if (raw === undefined) faults.push("schema: a complexContent extension without a base is not interpreted"); else base = local(raw); } if (restr !== undefined) faults.push("schema: a complexContent restriction is not interpreted"); if (xsKids(node, "all").length > 0) faults.push("schema: xs:all content is not interpreted");
const group = [...xsKids(node, "sequence"), ...xsKids(node, "choice"), ...xsKids(node, "all"), ...ccKids.flatMap((e) => [...xsKids(e, "sequence"), ...xsKids(e, "choice")])][0];
const attributes: AttrDecl[] = [], anyAttribute = parseAttrs(node, schema, fresh, attributes, faults); return { particles: group === undefined ? [] : particlesOf([group], schema, fresh, faults), attributes, anyAttribute, ...(base === undefined ? {} : { base }) };
} function particlesOf(nodes: readonly XmlElement[], schema: Schema, fresh: () => string, faults: string[]): Particle[] {
const out: Particle[] = []; for (const node of nodes) {
const name = local(node.name), { min, max } = occurs(node); if (name === "sequence" || name === "all") out.push(...particlesOf(elKids(node), schema, fresh, faults));
else if (name === "choice") out.push({ kind: "element", alts: particlesOf(elKids(node), schema, fresh, faults), min, max }); else if (name === "any") out.push({ kind: "any", min, max });
else if (name === "group") { faults.push("schema: a group reference is not interpreted"); out.push({ kind: "any", min: 0, max: Infinity }); }
else if (name === "element") { const inline = xsKids(node, "complexType")[0] ?? xsKids(node, "simpleType")[0], type = attr(node, "type") !== undefined ? local(attr(node, "type")!) : inline !== undefined ? registerInline(inline, schema, fresh, faults) : "";
out.push({ kind: "element", name: attr(node, "name") ?? local(attr(node, "ref") ?? ""), type, ...(attr(node, "name") === undefined && attr(node, "ref") !== undefined ? { ref: true } : {}), min, max }); }
} return out;
} function parseSchema(bytes: Uint8Array, into: Schema, faults: string[]): void {
const read = readXml(bytes); if (read.status === "refused") { faults.push("schema: unreadable XML"); return; }
const root = read.root; if (root.namespaceURI !== XS || local(root.name) !== "schema") { faults.push("schema: root is not an XSD schema"); return; }
const tn = attr(root, "targetNamespace") ?? null; if (into.targetNsSeen && tn !== into.targetNs) faults.push("schema: inconsistent targetNamespace across schema files"); else { into.targetNs = tn; into.targetNsSeen = true; } const fresh = (): string => `inline:${into.inline++}`;
for (const t of xsKids(root, "attribute")) { const n = attr(t, "name"); if (n !== undefined) into.attrGlobals.add(n); }
for (const t of xsKids(root, "simpleType")) { const n = attr(t, "name"); if (n === undefined) continue; if (into.enums.has(n)) faults.push(`schema: duplicate declaration ${n}`); else { const restr = xsKids(t, "restriction")[0]; if (restr !== undefined && elKids(restr).some((k) => NON_ENUM_FACETS.has(local(k.name)))) faults.push("schema: a simpleType facet other than enumeration is not interpreted"); into.enums.set(n, restr === undefined ? [] : xsKids(restr, "enumeration").map((e) => attr(e, "value") ?? "")); } }
for (const t of xsKids(root, "complexType")) { const n = attr(t, "name"); if (n === undefined) continue; if (into.types.has(n)) faults.push(`schema: duplicate declaration ${n}`); else into.types.set(n, parseType(t, into, fresh, faults)); }
for (const e of xsKids(root, "element")) { const name = attr(e, "name"); if (name === undefined) continue; if (into.globals.has(name)) { faults.push(`schema: duplicate declaration ${name}`); continue; }
const inline = xsKids(e, "complexType")[0] ?? xsKids(e, "simpleType")[0]; into.globals.set(name, attr(e, "type") !== undefined ? local(attr(e, "type")!) : inline !== undefined ? registerInline(inline, into, fresh, faults) : "");
} }
const knownType = (schema: Schema, t: string): boolean => BUILTINS.has(t) || schema.types.has(t) || schema.enums.has(t);
function checkRefs(schema: Schema, faults: string[]): void {
const walkParts = (parts: readonly Particle[], owner: string): void => { for (const p of parts) { if (p.alts !== undefined) { walkParts(p.alts, owner); continue; } if (p.kind !== "element") continue;
if ((p.name ?? "") === "") faults.push(`schema: ${owner} has a particle without a name`); if (p.ref === true && !(p.name !== undefined && schema.globals.has(p.name))) faults.push(`schema: ${owner} references undeclared element ${p.name ?? ""}`); if (p.type === undefined || p.type === "" || !knownType(schema, p.type)) faults.push(`schema: ${owner} particle ${p.name ?? ""} has unresolved type ${p.type ?? "(none)"}`); } };
for (const [name, t] of schema.globals) if (t === "" || !knownType(schema, t)) faults.push(`schema: element ${name} has unresolved type ${t === "" ? "(none)" : t}`);
for (const [name, d] of schema.types) { if (d.base !== undefined && !schema.types.has(d.base)) faults.push(`schema: complexType ${name} extends unresolved base ${d.base}`);
const seen = new Set<string>(); let cur: string | undefined = name; while (cur !== undefined) { if (seen.has(cur)) { faults.push(`schema: complexType ${name} has a cyclic base`); break; } seen.add(cur); cur = schema.types.get(cur)?.base; }
walkParts(d.particles, `complexType ${name}`); for (const a of d.attributes) { if (a.ref !== undefined && !schema.attrGlobals.has(a.name)) faults.push(`schema: complexType ${name} references undeclared attribute ${a.name}`); if (a.enumType !== undefined && !knownType(schema, a.enumType)) faults.push(`schema: complexType ${name} attribute ${a.name} has unresolved type ${a.enumType}`); } }
} const effectiveOf = (schema: Schema, typeName: string): TypeDecl | undefined => {
const chain: TypeDecl[] = [], seen = new Set<string>(); let cur: string | undefined = typeName;
while (cur !== undefined) { if (seen.has(cur)) return undefined; seen.add(cur); const d = schema.types.get(cur); if (d === undefined) return undefined; chain.unshift(d); cur = d.base; }
const byName = new Map<string, AttrDecl>(); for (const d of chain) for (const a of d.attributes) byName.set(a.name, a);
return { particles: chain.flatMap((d) => d.particles), attributes: [...byName.values()], anyAttribute: chain.some((d) => d.anyAttribute) }; };
const derivesFrom = (schema: Schema, sub: string, sup: string): boolean => { const seen = new Set<string>(); let cur: string | undefined = sub; while (cur !== undefined && !seen.has(cur)) { if (cur === sup) return true; seen.add(cur); cur = schema.types.get(cur)?.base; } return false; };
const matches = (kid: XmlElement, p: Particle, schema: Schema): boolean => p.kind === "any" || (p.alts !== undefined ? p.alts.some((a) => matches(kid, a, schema)) : local(kid.name) === p.name && (schema.targetNs === null || kid.namespaceURI === schema.targetNs));
function matchFrom(parts: readonly Particle[], pi: number, kids: readonly XmlElement[], ki: number, schema: Schema): boolean { if (pi === parts.length) return ki === kids.length;
const p = parts[pi]!; if (p.kind === "any") { for (let c = p.min; c <= Math.min(p.max, kids.length - ki); c += 1) if (matchFrom(parts, pi + 1, kids, ki + c, schema)) return true; return false; }
let run = 0; while (ki + run < kids.length && run < p.max && matches(kids[ki + run]!, p, schema)) run += 1;
for (let c = run; c >= p.min; c -= 1) if (matchFrom(parts, pi + 1, kids, ki + c, schema)) return true; return false;
} const childType = (kid: XmlElement, parts: readonly Particle[], schema: Schema): string | undefined => {
for (const p of parts) { if (!matches(kid, p, schema)) continue; if (p.alts !== undefined) return childType(kid, p.alts, schema); return p.kind === "any" ? "anyType" : p.type ?? ""; } return undefined;
}; function validateElement(node: XmlElement, typeName: string | undefined, schema: Schema, path: string, faults: string[]): void {
if (faults.length >= 20) return; if (typeName === undefined) { faults.push(`${path}: element is not admitted by the schema type`); return; }
if (typeName === "") { faults.push(`${path}: element type is unresolved`); return; }
const xsi = node.attributes.find((a) => a.namespaceURI === XSI && local(a.name) === "type")?.value; let effectiveType = typeName;
if (xsi !== undefined) { const xt = local(xsi); if (!knownType(schema, xt)) faults.push(`${path}/@xsi:type: unresolved type ${xt}`); else if (xt !== typeName && !derivesFrom(schema, xt, typeName)) faults.push(`${path}/@xsi:type: type ${xt} is not derived from ${typeName}`); else effectiveType = xt; }
const kids = elKids(node);
if (BUILTINS.has(effectiveType)) { if (effectiveType !== "anyType" && kids.length > 0) faults.push(`${path}: content does not match the schema type`);
for (const a of node.attributes) if (a.namespaceURI !== null && a.namespaceURI !== XML && a.namespaceURI !== XSI && a.namespaceURI !== XMLNS) faults.push(`${path}/@${a.name}: attribute is not declared by the schema`); return; }
const decl = effectiveOf(schema, effectiveType); if (decl === undefined) { faults.push(`${path}: unresolved type ${effectiveType}`); return; }
if (decl.particles.length > 0 && !matchFrom(decl.particles, 0, kids, 0, schema)) faults.push(`${path}: content does not match the schema sequence`); if (decl.particles.length === 0 && kids.length > 0) faults.push(`${path}: content does not match the schema sequence`);
if (node.children.some((c) => typeof c === "string" && c.trim() !== "")) faults.push(`${path}: text is not admitted by the schema type`); const present = new Map<string, string>(); for (const a of node.attributes) { if (a.namespaceURI !== null) continue; present.set(local(a.name), a.value); }
for (const d of decl.attributes) { const value = present.get(d.name);
if (value === undefined) { if (d.required) faults.push(`${path}/@${d.name}: required attribute is missing`); continue; } const allowed = d.enumType === undefined ? undefined : schema.enums.get(d.enumType);
if (allowed !== undefined && !allowed.includes(value)) faults.push(`${path}/@${d.name}: value is outside the schema enumeration`); }
if (!decl.anyAttribute) for (const a of node.attributes) if (a.namespaceURI === null && !decl.attributes.some((d) => d.name === local(a.name))) faults.push(`${path}/@${a.name}: attribute is not declared by the schema`);
for (const a of node.attributes) if (a.namespaceURI !== null && a.namespaceURI !== XML && a.namespaceURI !== XSI && a.namespaceURI !== XMLNS) faults.push(`${path}/@${a.name}: attribute is not declared by the schema`); const counts = new Map<string, number>();
for (const kid of kids) { const at = counts.get(local(kid.name)) ?? 0; counts.set(local(kid.name), at + 1); validateElement(kid, childType(kid, decl.particles, schema), schema, `${path}/${local(kid.name)}[${at}]`, faults); } }
const failed = (faults: readonly string[]): OefSchemaValidation => Object.freeze({ status: "failed" as const, faults: Object.freeze([...faults]) }); const draft = (reason: "missing-validation-record" | "missing-schema-directory" | "unpinned-schema-set" | "missing-actual-record"): OefSchemaValidation => Object.freeze({ status: "draft" as const, reason });
/** The independent record an actual-schema pass stands on: outcome pass, no failures, pinned digest, and coverage of this exact export's digest. */
const digestValue = (v: unknown): string | undefined => typeof v === "string" ? v : isRecord(v) ? (v.algorithm !== undefined && v.algorithm !== "sha256" ? undefined : typeof v.value === "string" ? v.value : typeof v.digest === "string" ? v.digest : typeof v.sha256 === "string" ? v.sha256 : typeof v.exportDigest === "string" ? v.exportDigest : typeof v.export === "string" ? v.export : undefined) : undefined; const recordCovers = (record: unknown, exportDigest: string): boolean => { if (!isRecord(record)) return false; return [record.exportDigest, record.exportDigests, record.exports, record.coveredExports, record.coveredDigests, record.digest, record.export].some((f) => (Array.isArray(f) ? f : f === undefined ? [] : [f]).some((one) => digestValue(one) === exportDigest)); }; function recordOk(record: unknown, pin: string, exportDigest: string): boolean { if (!isRecord(record) || record.outcome !== "pass" || record.failed !== 0) return false; const d = record.schemaDigest; if (isRecord(d) && d.algorithm !== "sha256") return false; const value = isRecord(d) ? d.value : d; return value === pin && recordCovers(record, exportDigest); }
function validateInner(bytes: Uint8Array, mount: OefSchemaMount | undefined | null): OefSchemaValidation {
if (mount === undefined || mount === null) return draft("missing-validation-record");
if (!isRecord(mount) || typeof mount.directory !== "string" || mount.directory.trim() === "" || !isRecord(mount.files)) return failed(["schema: malformed schema mount"]); const names = Object.keys(mount.files).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
if (names.length === 0) return draft("missing-schema-directory"); if (names.some((n) => !(mount.files[n] instanceof Uint8Array))) return failed(["schema: malformed schema mount"]);
const schema = newSchema(), faults: string[] = []; for (const name of names) parseSchema(mount.files[name]!, schema, faults); checkRefs(schema, faults);
if (!(bytes instanceof Uint8Array)) return failed([...faults, "export: unreadable XML"]); const read = readXml(bytes);
if (read.status === "refused") return failed([...faults, "export: unreadable XML"]); const root = read.root, rootType = schema.globals.get(local(root.name));
if (rootType === undefined) faults.push(`${local(root.name)}: no schema element declaration`); else { if (schema.targetNs !== null && root.namespaceURI !== schema.targetNs) faults.push(`${local(root.name)}: element namespace does not match the schema targetNamespace`); validateElement(root, rootType, schema, local(root.name), faults); }
if (faults.length > 0) return failed(faults); if (mount.actual !== true) return Object.freeze({ status: "passed-synthetic" as const, files: names.length });
const pin = OEF_INVENTORY_PINS.schemaDigest.value, exportDigest = sha256Hex(new TextDecoder().decode(bytes)); if (mount.record !== undefined && mount.record !== null && !recordCovers(mount.record, exportDigest)) return draft("missing-actual-record"); if (pin === null) return draft("unpinned-schema-set");
const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""); if (digestOfPreimage(names.map((n) => [n, hex(mount.files[n]!)])) !== pin) return draft("unpinned-schema-set");
if (!recordOk(mount.record, pin, exportDigest)) return draft("missing-actual-record"); return Object.freeze({ status: "passed" as const, files: names.length }); }
/** Validates exported bytes against a mounted schema directory's files. Never
* throws: a malformed mount or unreadable export is a failed validation, an
* unmounted or unpinned actual set is an honest draft — never a pass borrowed
* from the inventory-only check or from a synthetic schema. */ export function validateOefAgainstSchemas(bytes: Uint8Array, mount?: OefSchemaMount): OefSchemaValidation {
try { return validateInner(bytes, mount); } catch { return failed(["schema: validation could not run"]); } }
