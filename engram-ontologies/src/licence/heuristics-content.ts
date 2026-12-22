/** Content-level MIT provenance tripwire rules (H1 restricted markers, H4 sector prose). */
import { createHash } from "node:crypto";
import type { HeuristicExceptionV1 } from "../provenance-types.js";

export const MAX_DEFAULT_SECTOR_PROSE_CHARS = 240;

/** Opaque SHA-256 digests of lowercased restricted sector-standard and notice markers. */
export const RESTRICTED_MARKER_HASHES: ReadonlySet<string> = new Set([
  "21c0616c3d91452094bee5c8f4175cc7a8fed8c3e376415e6f188aa359f5a011",
  "52e7b06f576033a2519a1a60ffbfebdca6b4cbbb40824d03b537d300b202c442",
  "18506bbb5daa5173705cbb0176eb7330ca3ec067772668c8dd39778a5c55a147",
  "efb4407597ed3dba7b606ae69a7569ae54f1d54c61c47779dba406071a3855b1",
  "ea0b888cdcef5e32f00293c6f1db9ce420ca582fa99937efb1285ad61ffe439e",
  "2dbf9640a42c64e0012c55205e2158a6d895645a1f6934972c619f70b637cf4d",
  "853a723e68f88005bd7486787999fd560a8c939940c437c2ccd26eb5151b816e",
  "92c6772aba5edea5d94a585718f892c3315ee396ac9662fa653a63c242eb2682",
  "daa69b627a04584348c2dca6af7211f89fbdd499fbb7bc3266add8b20934a695",
  "ee5c79b2ae51cc77f1016a69e1c0026e998fe3b98f16bdf7faf3cf7b355c839f",
]);

/** Opaque SHA-256 digests of allowlisted format-only references on scalar descriptions. */
export const ALLOWED_FORMAT_REF_HASHES: ReadonlySet<string> = new Set([
  "9c905cb7474a8fcfec63953240de29b67baf855d73c3004d0508ff3cb1f0a7e5",
  "8cebea0cba2745cf4771708ff5ceb71e5492181dd3948afb6f1af542340bc215",
  "7c75e63719a9e1e405bd4cfba41cfa1cc07b6cf3e1d6b55e8068ed1fb173961c",
]);

export const DEFAULT_DIST_NOTICE_ALLOWLIST: readonly RegExp[] = Object.freeze([
  /^dist\/THIRD_PARTY_NOTICES\.(?:txt|md)$/,
  /^dist\/vendor\/[a-zA-Z0-9._-]+\/(?:LICENSE|LICENSE\.txt|NOTICE|NOTICE\.txt)$/,
]);

export type LicenceFindingCode =
  | "LIC_RESTRICTED_MARKER" | "LIC_REFSTD_NON_EMPTY" | "LIC_CODELIST_SUSPECT"
  | "LIC_PROSE_LENGTH_OR_CITATION" | "LIC_WIRE_SCHEMA_FORBIDDEN" | "LIC_PROVENANCE_MISSING";

export interface LicenceFinding {
  readonly code: LicenceFindingCode;
  readonly heuristic: "H1" | "H2" | "H3" | "H4" | "H5" | "H6";
  readonly path: string;
  readonly message: string;
}

export interface GateFile { readonly path: string; readonly bytes: Uint8Array; readonly parsed?: unknown; }

export interface GateOptions {
  readonly sectorSlugs?: readonly string[];
  readonly maxSectorEnum?: number;
  readonly maxSectorProseChars?: number;
  readonly extraMarkerHashes?: ReadonlySet<string>;
  readonly extraAllowedFormatRefHashes?: ReadonlySet<string>;
  readonly distNoticeAllowlist?: readonly RegExp[];
  readonly requireSignedAttestation?: boolean;
}

const CLAUSE_RE = /\b(?:Section|Clause|Subclause|Annex)\s+\d+(?:\.\d+)+/i;
const FMT_TOKEN_RE = /\b[A-Z]{2,4}\s+\d{3,5}\b/g;
const HOST_PATH_RE = /[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:\/[a-z0-9._-]+)*/g;
const WORD_RE = /[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?/g;
const PLACEHOLDER_RE = /^<[^>]+>$/;
const INSURANCE_SLUG_RE = /^(?:insurance|insurance-[a-z0-9-]+|[a-z0-9-]+-insurance)$/;

export const sha256Hex = (value: string | Uint8Array): string => createHash("sha256").update(value).digest("hex");
export const isPlaceholder = (value: string): boolean => PLACEHOLDER_RE.test(value.trim());
export const isSectorSlug = (slug: string, extra?: ReadonlySet<string>): boolean =>
  slug === "reference-standard" || slug === "refstd" || INSURANCE_SLUG_RE.test(slug) || (extra?.has(slug) ?? false);
export const pathSlug = (relPath: string): { area: string; slug: string } | null => {
  const parts = relPath.split("/");
  return parts.length >= 2 ? { area: parts[0]!, slug: parts[1]! } : null;
};

export function isDistNoticeExempt(relPath: string, sectorSlugs: ReadonlySet<string>, allowlist = DEFAULT_DIST_NOTICE_ALLOWLIST): boolean {
  const info = pathSlug(relPath);
  return relPath.startsWith("dist/") && !(info && isSectorSlug(info.slug, sectorSlugs)) && allowlist.some((re) => re.test(relPath));
}

export function hasValidException(
  exceptions: readonly HeuristicExceptionV1[] | undefined,
  opts: { ontologyId: string; heuristicCodes: readonly string[]; target?: string; requireSigned: boolean },
): boolean {
  return (exceptions ?? []).some((ex) => ex.ontologyId === opts.ontologyId
    && typeof ex.reason === "string" && ex.reason.trim().length > 0
    && typeof ex.approvedBy === "string" && ex.approvedBy.trim().length > 0
    && (!opts.requireSigned || !isPlaceholder(ex.approvedBy))
    && opts.heuristicCodes.some((code) => ex.heuristic === code || (opts.target !== undefined && ex.heuristic === `${code}:${opts.target}`)));
}

function collectCandidateHashes(text: string): Set<string> {
  const lower = text.toLowerCase(), hashes = new Set<string>();
  for (const m of lower.matchAll(HOST_PATH_RE)) {
    const raw = m[0], idx = raw.indexOf("/");
    const host = (idx >= 0 ? raw.slice(0, idx) : raw).replace(/:\d+$/, "");
    const firstSeg = idx >= 0 ? raw.slice(idx + 1).split("/")[0] ?? "" : "";
    const labels = host.split("."), parent = labels.length > 2 ? labels.slice(-2).join(".") : host;
    hashes.add(sha256Hex(raw)); hashes.add(sha256Hex(host)); hashes.add(sha256Hex(parent));
    if (firstSeg) { hashes.add(sha256Hex(`${host}/${firstSeg}`)); hashes.add(sha256Hex(`${parent}/${firstSeg}`)); }
  }
  const words = [...lower.matchAll(WORD_RE)].map((m) => m[0]);
  for (let i = 0; i < words.length; i++) {
    hashes.add(sha256Hex(words[i]!));
    if (i + 1 < words.length) hashes.add(sha256Hex(`${words[i]} ${words[i + 1]}`));
    if (i + 2 < words.length) hashes.add(sha256Hex(`${words[i]} ${words[i + 1]} ${words[i + 2]}`));
  }
  return hashes;
}

export function checkRestrictedMarkers(files: readonly GateFile[], sectorSlugs: ReadonlySet<string>, opts: GateOptions = {}): LicenceFinding[] {
  const markerSet = new Set<string>([...RESTRICTED_MARKER_HASHES, ...(opts.extraMarkerHashes ?? [])]);
  const findings: LicenceFinding[] = [];
  for (const file of files) {
    const info = pathSlug(file.path);
    const inScope = file.path.startsWith("registry/") || (info !== null && (info.area === "profiles" || info.area === "src" || info.area === "dist") && isSectorSlug(info.slug, sectorSlugs));
    if (!inScope || isDistNoticeExempt(file.path, sectorSlugs, opts.distNoticeAllowlist)) continue;
    const matched = [...collectCandidateHashes(Buffer.from(file.bytes).toString("utf8"))].find((d) => markerSet.has(d));
    if (matched) findings.push({ code: "LIC_RESTRICTED_MARKER", heuristic: "H1", path: file.path, message: `Restricted marker digest match (${matched.slice(0, 12)}...)` });
  }
  return findings;
}

export function checkSectorProse(
  files: readonly GateFile[], sectorSlugs: ReadonlySet<string>,
  exceptionsBySlug: ReadonlyMap<string, readonly HeuristicExceptionV1[]>, opts: GateOptions = {},
): LicenceFinding[] {
  const maxChars = opts.maxSectorProseChars ?? MAX_DEFAULT_SECTOR_PROSE_CHARS;
  const allowFmt = new Set<string>([...ALLOWED_FORMAT_REF_HASHES, ...(opts.extraAllowedFormatRefHashes ?? [])]);
  const requireSigned = opts.requireSignedAttestation ?? false, findings: LicenceFinding[] = [];
  const visit = (node: unknown, file: string, slug: string, kp: string): void => {
    if (Array.isArray(node)) return void node.forEach((v, i) => visit(v, file, slug, `${kp}[${i}]`));
    if (node === null || typeof node !== "object") return;
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const next = kp ? `${kp}.${k}` : k;
      if ((k === "description" || k === "summary") && typeof v === "string") {
        const sanitized = v.replace(FMT_TOKEN_RE, (tok) => (allowFmt.has(sha256Hex(tok.toLowerCase().replace(/\s+/g, " "))) ? "" : tok));
        const len = Array.from(v).length, hasClause = CLAUSE_RE.test(sanitized);
        if ((len > maxChars || hasClause) && !hasValidException(exceptionsBySlug.get(slug), { ontologyId: `sentropic.engram.${slug}`, heuristicCodes: ["H4", "LIC_PROSE_LENGTH_OR_CITATION"], target: next, requireSigned })) {
          findings.push({ code: "LIC_PROSE_LENGTH_OR_CITATION", heuristic: "H4", path: file, message: `Field "${next}" violates sector prose policy (len=${len}/${maxChars}, clause=${hasClause})` });
        }
      } else visit(v, file, slug, next);
    }
  };
  for (const file of files) {
    const info = pathSlug(file.path);
    if (info && info.area === "profiles" && isSectorSlug(info.slug, sectorSlugs) && file.parsed !== undefined) visit(file.parsed, file.path, info.slug, "");
  }
  return findings;
}
