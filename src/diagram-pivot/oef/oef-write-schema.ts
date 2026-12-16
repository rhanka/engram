// engram.sparx-bridge/0.1 — actual-schema validation of an OEF export (lot O4).
// Design: PLAN-sparx-codec-lots-wonder.r2 section O4 and section 3.1. Exported
// bytes are validated against the pinned schemas themselves, read through the
// shared bounded XML reader from a schema directory mounted by configuration
// (the host reads the directory and supplies its files; the pinned schemas are
// never committed and never fetched). With no mounted schema directory or no
// validation record the acceptance is honestly `draft` with an explicit
// missing-validation reason; the inventory-only check in oef-write.ts is the
// weaker internal check and never substitutes for this validation. The
// validator covers the XSD subset the exchange schemas use — global and local
// element declarations, sequences and choices with occurs, attributes with
// required use and enumeration facets, and any particles; constructs outside
// that subset (group references, all-groups, complex-content extensions)
// degrade to permissive, never to an invented fault.
import { readXml, type XmlElement } from "../xml-read.js"; export interface OefSchemaMount { readonly directory: string; readonly files: Readonly<Record<string, Uint8Array>> }
export type OefSchemaValidation = | { readonly status: "passed"; readonly files: number }
| { readonly status: "draft"; readonly reason: "missing-validation-record" | "missing-schema-directory" } | { readonly status: "failed"; readonly faults: readonly string[] };
const XS = "http://www.w3.org/2001/XMLSchema", XMLNS = "http://www.w3.org/2000/xmlns/", XML = "http://www.w3.org/XML/1998/namespace", XSI = "http://www.w3.org/2001/XMLSchema-instance"; const local = (name: string): string => name.slice(name.indexOf(":") + 1);
const attr = (node: XmlElement, name: string): string | undefined => node.attributes.find((a) => a.namespaceURI === null && local(a.name) === name)?.value; const elKids = (node: XmlElement): XmlElement[] => node.children.filter((c): c is XmlElement => typeof c !== "string");
const xsKids = (node: XmlElement, name: string): XmlElement[] => elKids(node).filter((c) => c.namespaceURI === XS && local(c.name) === name); const occurs = (node: XmlElement): { min: number; max: number } => { const min = Number(attr(node, "minOccurs") ?? "1"), raw = attr(node, "maxOccurs") ?? "1", max = Number(raw); return { min: Number.isFinite(min) ? min : 1, max: raw === "unbounded" ? Infinity : Number.isFinite(max) ? max : 1 }; };
interface AttrDecl { readonly name: string; readonly required: boolean; readonly enumType?: string } interface Particle { readonly kind: "element" | "any"; readonly name?: string; readonly type?: string; readonly alts?: readonly Particle[]; readonly min: number; readonly max: number }
interface TypeDecl { readonly particles: readonly Particle[]; readonly attributes: readonly AttrDecl[]; readonly anyAttribute: boolean } interface Schema { targetNs: string | null; globals: Map<string, string>; types: Map<string, TypeDecl>; enums: Map<string, readonly string[]> }
const newSchema = (): Schema => ({ targetNs: null, globals: new Map(), types: new Map(), enums: new Map() }); function registerInline(node: XmlElement, schema: Schema, fresh: () => string): string {
const name = fresh(); if (local(node.name) === "simpleType") schema.enums.set(name, xsKids(node, "restriction").flatMap((r) => xsKids(r, "enumeration").map((e) => attr(e, "value") ?? "")));
else schema.types.set(name, parseType(node, schema, fresh)); return name;
} function parseAttrs(node: XmlElement, schema: Schema, fresh: () => string, into: AttrDecl[]): boolean {
let anyAttribute = false; for (const child of elKids(node)) {
const name = local(child.name); if (child.namespaceURI !== XS) continue;
if (name === "anyAttribute") anyAttribute = true; else if (name === "attribute") {
const inline = xsKids(child, "simpleType")[0]; into.push({ name: attr(child, "name") ?? local(attr(child, "ref") ?? ""), required: attr(child, "use") === "required", ...(attr(child, "type") !== undefined ? { enumType: local(attr(child, "type")!) } : inline !== undefined ? { enumType: registerInline(inline, schema, fresh) } : {}) });
} else if (name !== "element" && name !== "complexType" && name !== "simpleType") anyAttribute = parseAttrs(child, schema, fresh, into) || anyAttribute; }
return anyAttribute; }
function parseType(node: XmlElement, schema: Schema, fresh: () => string): TypeDecl { const group = [...xsKids(node, "sequence"), ...xsKids(node, "choice"), ...xsKids(node, "all"), ...xsKids(node, "complexContent").flatMap((c) => elKids(c).flatMap((e) => [...xsKids(e, "sequence"), ...xsKids(e, "choice")]))][0];
const attributes: AttrDecl[] = [], anyAttribute = parseAttrs(node, schema, fresh, attributes); return { particles: group === undefined ? [] : particlesOf([group], schema, fresh), attributes, anyAttribute };
} function particlesOf(nodes: readonly XmlElement[], schema: Schema, fresh: () => string): Particle[] {
const out: Particle[] = []; for (const node of nodes) {
const name = local(node.name), { min, max } = occurs(node); if (name === "sequence" || name === "all") out.push(...particlesOf(elKids(node), schema, fresh));
else if (name === "choice") out.push({ kind: "element", alts: particlesOf(elKids(node), schema, fresh), min, max }); else if (name === "any" || name === "group") out.push({ kind: "any", min: name === "group" ? 0 : min, max: name === "group" ? Infinity : max });
else if (name === "element") { const inline = xsKids(node, "complexType")[0] ?? xsKids(node, "simpleType")[0], type = attr(node, "type") !== undefined ? local(attr(node, "type")!) : inline !== undefined ? registerInline(inline, schema, fresh) : "";
out.push({ kind: "element", name: attr(node, "name") ?? local(attr(node, "ref") ?? ""), type, min, max }); }
} return out;
} function parseSchema(bytes: Uint8Array, into: Schema, faults: string[]): void {
const read = readXml(bytes); if (read.status === "refused") { faults.push("schema: unreadable XML"); return; }
const root = read.root; if (root.namespaceURI !== XS || local(root.name) !== "schema") { faults.push("schema: root is not an XSD schema"); return; }
into.targetNs ??= attr(root, "targetNamespace") ?? null; let counter = 0; const fresh = (): string => `inline:${counter++}`;
for (const t of xsKids(root, "simpleType")) if (attr(t, "name") !== undefined && !into.enums.has(attr(t, "name")!)) into.enums.set(attr(t, "name")!, xsKids(t, "restriction").flatMap((r) => xsKids(r, "enumeration").map((e) => attr(e, "value") ?? ""))); for (const t of xsKids(root, "complexType")) if (attr(t, "name") !== undefined && !into.types.has(attr(t, "name")!)) into.types.set(attr(t, "name")!, parseType(t, into, fresh));
for (const e of xsKids(root, "element")) { const name = attr(e, "name"); if (name === undefined || into.globals.has(name)) continue;
const inline = xsKids(e, "complexType")[0] ?? xsKids(e, "simpleType")[0]; into.globals.set(name, attr(e, "type") !== undefined ? local(attr(e, "type")!) : inline !== undefined ? registerInline(inline, into, fresh) : "");
} }
const matches = (kid: XmlElement, p: Particle, schema: Schema): boolean => p.kind === "any" || (p.alts !== undefined ? p.alts.some((a) => matches(kid, a, schema)) : local(kid.name) === p.name && (schema.targetNs === null || kid.namespaceURI === schema.targetNs));
function matchFrom(parts: readonly Particle[], pi: number, kids: readonly XmlElement[], ki: number, schema: Schema): boolean { if (pi === parts.length) return ki === kids.length;
const p = parts[pi]!; if (p.kind === "any") { for (let c = p.min; c <= Math.min(p.max, kids.length - ki); c += 1) if (matchFrom(parts, pi + 1, kids, ki + c, schema)) return true; return false; }
let run = 0; while (ki + run < kids.length && run < p.max && matches(kids[ki + run]!, p, schema)) run += 1;
for (let c = run; c >= p.min; c -= 1) if (matchFrom(parts, pi + 1, kids, ki + c, schema)) return true; return false;
} const childType = (kid: XmlElement, parts: readonly Particle[], schema: Schema): string | undefined => {
for (const p of parts) { if (!matches(kid, p, schema)) continue; if (p.alts !== undefined) return childType(kid, p.alts, schema); return p.type ?? ""; } return undefined;
}; function validateElement(node: XmlElement, typeName: string | undefined, schema: Schema, path: string, faults: string[]): void {
if (faults.length >= 20 || typeName === undefined || typeName === "") return; const decl = schema.types.get(typeName);
if (decl === undefined) return; const kids = elKids(node);
if (decl.particles.length > 0 && !matchFrom(decl.particles, 0, kids, 0, schema)) faults.push(`${path}: content does not match the schema sequence`); if (decl.particles.length > 0 && node.children.some((c) => typeof c === "string" && c.trim() !== "")) faults.push(`${path}: text is not admitted by the schema type`);
const present = new Map<string, string>(); for (const a of node.attributes) { if (a.namespaceURI !== null) continue; present.set(local(a.name), a.value); }
for (const d of decl.attributes) { const value = present.get(d.name);
if (value === undefined) { if (d.required) faults.push(`${path}/@${d.name}: required attribute is missing`); continue; } const allowed = d.enumType === undefined ? undefined : schema.enums.get(d.enumType);
if (allowed !== undefined && !allowed.includes(value)) faults.push(`${path}/@${d.name}: value is outside the schema enumeration`); }
if (!decl.anyAttribute) for (const a of node.attributes) if (a.namespaceURI === null && !decl.attributes.some((d) => d.name === local(a.name))) faults.push(`${path}/@${a.name}: attribute is not declared by the schema`); const counts = new Map<string, number>();
for (const kid of kids) { const at = counts.get(local(kid.name)) ?? 0; counts.set(local(kid.name), at + 1); validateElement(kid, childType(kid, decl.particles, schema), schema, `${path}/${local(kid.name)}[${at}]`, faults); } }
/** Validates exported bytes against a mounted schema directory's files. No * mount, or an empty one, is draft — never a pass borrowed from the
* inventory-only check. */ export function validateOefAgainstSchemas(bytes: Uint8Array, mount?: OefSchemaMount): OefSchemaValidation {
if (mount === undefined) return Object.freeze({ status: "draft" as const, reason: "missing-validation-record" as const }); const names = Object.keys(mount.files).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
if (names.length === 0) return Object.freeze({ status: "draft" as const, reason: "missing-schema-directory" as const }); const schema = newSchema(), faults: string[] = [];
for (const name of names) parseSchema(mount.files[name]!, schema, faults); const read = readXml(bytes);
if (read.status === "refused") return Object.freeze({ status: "failed" as const, faults: Object.freeze([...faults, "export: unreadable XML"]) }); const root = read.root, rootType = schema.globals.get(local(root.name));
if (rootType === undefined) return Object.freeze({ status: "failed" as const, faults: Object.freeze([...faults, `${local(root.name)}: no schema element declaration`]) }); validateElement(root, rootType, schema, local(root.name), faults);
return faults.length > 0 ? Object.freeze({ status: "failed" as const, faults: Object.freeze(faults) }) : Object.freeze({ status: "passed" as const, files: names.length }); }
