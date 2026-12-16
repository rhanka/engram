import type { KeyObject } from "node:crypto";
import { copyList, hasFields, ownFields } from "./codec-types.js";
import { MAPPING_BASIS_VALUES, MAPPING_MATCH_VALUES, type MappingRow } from "./mapping-types.js";
import { digestOf, keepCandidate, verifyVerdict, type Consumer } from "./oracle.js";
import { indexRecords, type DeclarationRecord } from "./record.js";
import { requiredRoles, verify } from "./receipt.js";
import { IDENT, isHex64, isRecord, refuse, type Refusal } from "./signed.js";
import { carriedAnnexFault, evidenceBindFault, identityFault } from "./compat-bind.js";

export const COMPAT_FORMAT = "engram.refstd-compat/1";
export const CLAIM_ROLES = Object.freeze(["bridge", "code-lists", "codec-tables", "core", "corpus", "mutations", "registry", "reviews", "schema-closure"] as const);
export type ClaimRole = (typeof CLAIM_ROLES)[number];
export interface CompatClaim { format: typeof COMPAT_FORMAT; standard: string; release: string; scope: string; pins: Readonly<Record<ClaimRole, string>> }
export interface CarriedEntry { path: string; review: string; annexDigest: string }
export interface MessageEntry { xml: string; receipt: string }
export interface CompatEvidence { current: Readonly<Record<ClaimRole, string>>; records: readonly DeclarationRecord[]; bridgeRows: readonly MappingRow[]; carried: readonly CarriedEntry[]; corpus: readonly MessageEntry[]; mutations: readonly MessageEntry[]; wording: readonly string[]; bound: number; criteria: number }
export interface CompatTrust { issuersCsv: string; verifiersCsv: string; ratifications: readonly string[]; ownerPublicKey: KeyObject | string; oracleFamily: string; oraclePublicKey: KeyObject | string }
export interface CompatSummary { standard: string; release: string; scope: string; declarations: string; behaviour: string; wording: readonly string[]; records: number; corpus: number; mutations: number; criteria: number; bound: number }
export type ClaimOutcome = { ok: true; value: CompatClaim } | Refusal;
export type CheckOutcome = { ok: true; value: CompatSummary } | Refusal;
const ROW_KEYS = ["id", "org_ref", "reference_ref", "reference_standard", "reference_version", "match", "basis", "note"] as const;
const bad = (reason: string): Refusal => refuse("refstd-compat-malformed", reason);
function fieldsOf(v: unknown): Record<string, unknown> | null { try { return ownFields(v); } catch { return null; } }
function readPins(v: unknown): { ok: true; value: Record<ClaimRole, string> } | Refusal {
  const f = fieldsOf(v);
  if (!f || !hasFields(f, [...CLAIM_ROLES])) return bad("pins are not the closed claim role set");
  const out = {} as Record<ClaimRole, string>;
  for (const role of CLAIM_ROLES) { const digest = f[role]; if (!isHex64(digest)) return bad(`pin ${role} is not sha256`); out[role] = digest; }
  return { ok: true, value: out };
}
function readClaim(v: unknown): ClaimOutcome {
  const f = fieldsOf(v);
  if (!f || !hasFields(f, ["format", "standard", "release", "scope", "pins"])) return bad("claim is not the closed set");
  const { format, standard, release, scope } = f;
  if (format !== COMPAT_FORMAT) return bad("claim format is not " + COMPAT_FORMAT);
  if (typeof standard !== "string" || !IDENT.test(standard) || typeof release !== "string" || !IDENT.test(release) || typeof scope !== "string" || !IDENT.test(scope)) return bad("claim standard, release or scope is malformed");
  const pins = readPins(f.pins); if (!pins.ok) return pins;
  return { ok: true, value: Object.freeze({ format: COMPAT_FORMAT, standard, release, scope, pins: Object.freeze(pins.value) }) };
}
export function buildClaim(input: unknown): ClaimOutcome { try { return readClaim(input); } catch { return bad("claim cannot be read"); } }
function snapRow(v: unknown): MappingRow | null {
  const f = fieldsOf(v);
  if (!f || !hasFields(f, [...ROW_KEYS]) || !ROW_KEYS.every((k) => typeof f[k] === "string") || !(MAPPING_MATCH_VALUES as readonly string[]).includes(f["match"] as string) || !(MAPPING_BASIS_VALUES as readonly string[]).includes(f["basis"] as string)) return null;
  return f as unknown as MappingRow;
}
function snapCarried(v: unknown): CarriedEntry | null {
  const f = fieldsOf(v);
  return f && hasFields(f, ["path", "review", "annexDigest"]) && typeof f["path"] === "string" && f["path"] !== "" && typeof f["review"] === "string" && isHex64(f["annexDigest"]) ? { path: f["path"] as string, review: f["review"] as string, annexDigest: f["annexDigest"] as string } : null;
}
function snapMessage(v: unknown): MessageEntry | null {
  const f = fieldsOf(v);
  return f && hasFields(f, ["xml", "receipt"]) && typeof f["xml"] === "string" && typeof f["receipt"] === "string" ? { xml: f["xml"] as string, receipt: f["receipt"] as string } : null;
}
function snapList<T>(v: unknown, snap: (item: unknown) => T | null): T[] | null {
  try { const list = copyList(v as readonly unknown[], snap); return list.some((item) => item === null) ? null : (list as T[]); } catch { return null; }
}
interface EvSnap { current: Record<ClaimRole, string>; records: DeclarationRecord[]; bridgeRows: MappingRow[]; carried: CarriedEntry[]; corpus: MessageEntry[]; mutations: MessageEntry[]; wording: string[]; bound: number; criteria: number }
function snapEvidence(v: unknown): EvSnap | Refusal {
  const f = fieldsOf(v);
  if (!f || !hasFields(f, ["current", "records", "bridgeRows", "carried", "corpus", "mutations", "wording", "bound", "criteria"])) return bad("evidence is not the closed set");
  const current = readPins(f.current);
  if (!current.ok) return current;
  if (typeof f.bound !== "number" || !Number.isSafeInteger(f.bound) || f.bound < 1 || typeof f.criteria !== "number" || !Number.isSafeInteger(f.criteria) || f.criteria < 0) return bad("bound or criteria is malformed");
  const records = snapList(f.records, (item) => (isRecord(item) ? (item as unknown as DeclarationRecord) : null));
  const bridgeRows = snapList(f.bridgeRows, snapRow);
  const carried = snapList(f.carried, snapCarried);
  const corpus = snapList(f.corpus, snapMessage);
  const mutations = snapList(f.mutations, snapMessage);
  const wording = snapList(f.wording, (item) => (typeof item === "string" ? item : null));
  if (!records || !bridgeRows || !carried || !corpus || !mutations || !wording) return bad("evidence lists are malformed");
  return { current: current.value, records, bridgeRows, carried, corpus, mutations, wording, bound: f.bound, criteria: f.criteria };
}
function snapTrust(v: unknown): CompatTrust | Refusal {
  const f = fieldsOf(v);
  if (!f || !hasFields(f, ["issuersCsv", "verifiersCsv", "ratifications", "ownerPublicKey", "oracleFamily", "oraclePublicKey"])) return bad("trust context is not the closed set");
  if (typeof f.issuersCsv !== "string" || typeof f.verifiersCsv !== "string" || typeof f.oracleFamily !== "string" || !IDENT.test(f.oracleFamily)) return bad("trust context is malformed");
  const ratifications = snapList(f.ratifications, (item) => (typeof item === "string" ? item : null));
  if (!ratifications) return bad("ratifications are malformed");
  return { issuersCsv: f.issuersCsv, verifiersCsv: f.verifiersCsv, ratifications, ownerPublicKey: f.ownerPublicKey as KeyObject | string, oracleFamily: f.oracleFamily, oraclePublicKey: f.oraclePublicKey as KeyObject | string };
}
function checkMessages(entries: MessageEntry[], consumer: Consumer, trust: CompatTrust, pin: string): Refusal | null {
  for (const m of entries) {
    if (m.receipt === "") return refuse("refstd-compat-no-receipt", `${consumer} entry ${digestOf(m.xml)} has no validity receipt`);
    const kept = keepCandidate(consumer, verifyVerdict(m.receipt, { family: trust.oracleFamily, candidate: m.xml, pin }, trust.oraclePublicKey));
    if (!kept.ok) return refuse(consumer === "corpus" ? "refstd-compat-message-invalid" : "refstd-compat-mutation-accepted", `${consumer} entry refused: ${kept.code}`);
  }
  return null;
}
export function checkClaim(claimRaw: unknown, evidenceRaw: unknown, trustRaw: unknown): CheckOutcome {
  try {
    const claim = readClaim(claimRaw);
    if (!claim.ok) return claim;
    const ev = snapEvidence(evidenceRaw);
    if (!("current" in ev)) return ev;
    const trust = snapTrust(trustRaw);
    if (!("issuersCsv" in trust)) return trust;
    for (const role of CLAIM_ROLES) { if (ev.current[role] !== claim.value.pins[role]) return refuse("refstd-compat-stale", `role ${role} digest changed since the claim pin`); }
    const idFault = identityFault(claim.value, ev.bridgeRows, trust.oracleFamily, claim.value.pins);
    if (idFault) return idFault;
    const indexed = indexRecords(ev.records);
    if (!indexed.ok) return refuse(indexed.code, indexed.message);
    const paths = new Set(indexed.value.byPath.keys());
    const disposed = new Set<string>();
    const mark = (p: string): Refusal | null => (!paths.has(p) ? refuse("refstd-compat-record-unknown", `disposition names unknown record ${p}`) : disposed.has(p) ? refuse("refstd-compat-record-twice", `record ${p} is disposed twice`) : (disposed.add(p), null));
    for (const r of ev.bridgeRows) { if (r.reference_ref !== "") { const fault = mark(r.reference_ref); if (fault) return fault; } }
    for (const c of ev.carried) { const fault = mark(c.path); if (fault) return fault; }
    for (const p of paths) { if (!disposed.has(p)) return refuse("refstd-compat-record-undisposed", `record ${p} is not disposed`); }
    const g2Inputs = Object.fromEntries(requiredRoles("G2").map((role) => [role, claim.value.pins[role as ClaimRole]])) as Record<string, string>;
    for (const c of ev.carried) {
      if (c.review === "") return refuse("refstd-compat-carried-unreviewed", `carried record ${c.path} has no review receipt`);
      const v = verify(c.review, { issuersCsv: trust.issuersCsv, verifiersCsv: trust.verifiersCsv, ratifications: trust.ratifications, expectedInputs: g2Inputs, expectedAnnexDigest: c.annexDigest, ownerPublicKey: trust.ownerPublicKey });
      if (!v.ok) return refuse("refstd-compat-carried-unreviewed", `carried record ${c.path} review refused: ${v.code}`);
      const annexFault = carriedAnnexFault(ev.carried, c);
      if (annexFault) return annexFault;
    }
    const pin = claim.value.pins["schema-closure"];
    const corpusFault = checkMessages(ev.corpus, "corpus", trust, pin); if (corpusFault) return corpusFault;
    const mutationFault = checkMessages(ev.mutations, "mutations", trust, pin); if (mutationFault) return mutationFault;
    const bindFault = evidenceBindFault(claim.value.pins, { ...ev, standard: claim.value.standard, release: claim.value.release });
    if (bindFault) return bindFault;
    for (const w of ev.wording) { if (/%|(?<![A-Za-z])percent(?:age|s)?(?![A-Za-z])|(?<![A-Za-z])per[\s-]+cent(?:s)?(?![A-Za-z])|lossless\s+for\s+every/i.test(w)) return refuse("refstd-compat-wording-refused", `refused wording: ${w}`); }
    const n = paths.size;
    const declarations = `Declarations: ${n} of ${n} recorded and disposed`;
    const behaviour = `behaviour: ${ev.corpus.length} of ${ev.corpus.length} corpus messages, ${ev.criteria} criteria, bound ${ev.bound}`;
    return { ok: true, value: Object.freeze({ standard: claim.value.standard, release: claim.value.release, scope: claim.value.scope, declarations, behaviour, wording: Object.freeze([declarations, behaviour, ...ev.wording]), records: n, corpus: ev.corpus.length, mutations: ev.mutations.length, criteria: ev.criteria, bound: ev.bound }) };
  } catch { return bad("compat check cannot be completed"); }
}
