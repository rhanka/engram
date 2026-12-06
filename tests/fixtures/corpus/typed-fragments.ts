// P09 typed fixture (GC:188): the eleven typed inputs P09 projects and P11 reads read-only.
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { canonicalBytes } from "../../../src/ontology-guardian/canonical.js";
import { DERIVATION, PRODUCER, snapshotFragment, type FragmentCoveredRange, type FragmentPayload, type VersionedFragment } from "../../../src/corpus/fragment-input.js";
import { digestFor } from "../../../src/corpus/identity.js";

export const SCOPES = ["engram", "graphlm"] as const;
const file = import.meta.filename;
const corpusDir = realpathSync(resolve(join(file, "..")));
const sha256 = (value: string | Buffer) => `sha256:${createHash("sha256").update(value).digest("hex")}`;
const pin = (value: unknown) => sha256(canonicalBytes(value));
const profileOf = (config: string) => digestFor("engram-corpus/extraction-profile/v1", { config_digest: config });
export const TYPED_FIXTURE_SHA256 = sha256(readFileSync(file));
/** The payload as JSON, so both routes build one snapshot: P08 text and the P09 plan use the same admitted bytes. */
const TYPED_PAYLOAD = JSON.parse(readFileSync(resolve(corpusDir, "typed-payload.json"), "utf8")) as FragmentPayload;
/** Raw bytes of one fixture input; a path outside the fixture tree, an alias or invalid UTF-8 is refused. */
export function typedSourceBytes(scope: string, path: string): Buffer {
  if (!(SCOPES as readonly string[]).includes(scope)) throw new Error(`unknown-fixture-scope:${scope}`);
  if (path === "" || path.startsWith("/") || path.includes("\\")) throw new Error(`fixture-path-invalid:${path}`);
  const target = resolve(corpusDir, path);
  const rel = relative(corpusDir, target);
  if (isAbsolute(rel) || rel.split("/").includes("..")) throw new Error(`fixture-path-escape:${path}`);
  if (!lstatSync(target).isFile() || realpathSync(target) !== target) throw new Error(`fixture-path-alias:${path}`);
  const bytes = readFileSync(target);
  if (!statSync(target).isFile() || bytes.includes(0)) throw new Error(`fixture-not-text:${path}`);
  return Buffer.from(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}
/** The four typed sources of the two scopes, as (scope, path) pairs in fixture order. */
export const TYPED_SOURCES = [["engram", "typed/engram/a.ts"], ["engram", "typed/engram/b.ts"], ["graphlm", "typed/graphlm/g.ts"], ["graphlm", "typed/graphlm/big.ts"]] as const;
export const TYPED_PATH = { engram: "typed/engram/a.ts", other: "typed/engram/b.ts", graphlm: "typed/graphlm/g.ts", emoji: "typed/engram/emoji.ts", big: "typed/graphlm/big.ts" };
export const IDS = {
  ast: { engram: "typed-engram-a", other: "typed-engram-b", graphlm: "typed-graphlm", emoji: "typed-emoji", big: "typed-big" },
  semantic: { engram: "typed-semantic-engram", graphlm: "typed-semantic-graphlm" },
  mappings: { alias: "typed-alias", redirect: "typed-redirect", unlinked: "typed-unlinked" },
  mentions: { resolved: "typed-mention-resolved", ambiguous: "typed-mention-ambiguous" },
};
const AST = [["engram", "engram", TYPED_PATH.engram], ["other", "engram", TYPED_PATH.other],
  ["graphlm", "graphlm", TYPED_PATH.graphlm], ["emoji", "engram", TYPED_PATH.emoji], ["big", "graphlm", TYPED_PATH.big]] as const;
const SEMANTIC = [["engram", "engram", "typed/semantic/engram.json"], ["graphlm", "graphlm", "typed/semantic/graphlm.json"]] as const;
/** One frozen fragment through P08: its origin names the admitted source, so its input digest is that source s raw SHA-256. */
const tinyBytes = readFileSync(resolve(corpusDir, "tiny/src/entry.ts"));
/** The tiny fixture fragments, filed under their own scope: a fragment of another scope is never admitted. */
export const TINY_FRAGMENT: VersionedFragment = snapshotFragment({ fragment_id: "typed-tiny", origin: "tiny:src/entry.ts", mode: "ast", sourceBytes: tinyBytes,
  extraction: TYPED_PAYLOAD, diagnostics: [], coveredRanges: [{ sourceRef: "tiny:src/entry.ts", startUtf8: 0, endUtf8: tinyBytes.length }],
  pins: { extractor: pin(["tiny"]), grammar: pin(["grammar"]), model: null, prompt: null, config: pin(["tiny"]), profile: profileOf(pin(["tiny"])) } });
function snapshot(fragment_id: string, scope: string, mode: "ast" | "semantic", path: string): VersionedFragment {
  const bytes = typedSourceBytes(scope, path);
  const covered: FragmentCoveredRange[] = [{ sourceRef: `${scope}:${path}`, startUtf8: 0, endUtf8: bytes.length }];
  const config = pin([fragment_id, mode, path]);
  const pins = { extractor: pin([fragment_id, "extractor"]), grammar: pin(["grammar"]), model: null, prompt: null, config, profile: profileOf(config) };
  return snapshotFragment({ fragment_id, origin: `${scope}:${path}`, mode, sourceBytes: bytes, extraction: TYPED_PAYLOAD, diagnostics: [], coveredRanges: covered, pins });
}
export const FRAGMENTS = {
  ast: AST.map(([key, scope, path]) => snapshot(IDS.ast[key], scope, "ast", path)),
  semantic: SEMANTIC.map(([key, scope, path]) => snapshot(IDS.semantic[key], scope, "semantic", path)),
};
const firstIn = (scope: string) => [...FRAGMENTS.ast, ...FRAGMENTS.semantic].find((f) => f.origin.startsWith(`${scope}:`))!;
const mapping = (id: string, scope: string, kind: "alias" | "redirect" | "unlinked", canonical_id: string | null) => ({ mapping_id: id, scope_ref: scope, kind,
  producer_entity_id: `${kind === "unlinked" ? "semantic" : kind}:dispatch`, surface: kind === "unlinked" ? "dispatch" : "dispatch", canonical_id, mapping_version: "typed-v1", fragment_id: firstIn(scope).fragment_id });
/** Three mappings: an alias whose canonical entity sorts into the other shard, a redirect, and an unlinked row with a null canonical_id. */
export const MAPPINGS = [mapping(IDS.mappings.alias, "engram", "alias", "graphlm-dispatch"), mapping(IDS.mappings.redirect, "engram", "redirect", "graphlm-dispatch"),
  mapping(IDS.mappings.unlinked, "graphlm", "unlinked", null)] as const;
/** Two mentions: one resolved candidate set, and one that keeps its ambiguous candidate set. */
const evidenceOf = (label: string) => sha256(`typed-evidence:${label}`);
export const MENTIONS = [{ mention_id: IDS.mentions.resolved, scope_ref: "engram", status: "resolved", candidates: ["dispatch"], evidence_id: evidenceOf("resolved"), fragment_id: firstIn("engram").fragment_id },
  { mention_id: IDS.mentions.ambiguous, scope_ref: "graphlm", status: "ambiguous", candidates: ["Blue", "graphlm-dispatch"].sort(), evidence_id: evidenceOf("ambiguous"), fragment_id: firstIn("graphlm").fragment_id }] as const;
/** P11's two hyperedges and four members, authored here; P11 projects them and edits nothing. */
export const MANIFEST = { producer: PRODUCER, derivation: DERIVATION, fixture_sha256: TYPED_FIXTURE_SHA256, scopes: SCOPES, mappings: MAPPINGS, mentions: MENTIONS,
  hyperedges: [{ hyperedge_id: "ast-call", scope_ref: "engram", kind: "ast", membership_semantics: "ordered-with-roles", fragment_id: FRAGMENTS.ast[0]!.fragment_id,
    members: [{ member_id: "dispatch", role: "caller", ordinal: 0 }, { member_id: "blue", role: "callee", ordinal: 1 }] },
  { hyperedge_id: "semantic-binding", scope_ref: "graphlm", kind: "semantic", membership_semantics: "unordered", fragment_id: FRAGMENTS.semantic[1]!.fragment_id,
    members: [{ member_id: "dispatch", role: null, ordinal: null }, { member_id: "graphlm-dispatch", role: null, ordinal: null }] }] };
/** The scoped entity table of the fixture: the canonical entities every mapping target and candidate joins. */
export const ENTITIES = [{ scope_ref: "engram", entity_id: "Blue", display_name: "Blue" }, { scope_ref: "engram", entity_id: "dispatch", display_name: "dispatch" },
  { scope_ref: "engram", entity_id: "graphlm-dispatch", display_name: "graphlm-dispatch" }, { scope_ref: "graphlm", entity_id: "Blue", display_name: "Blue" },
  { scope_ref: "graphlm", entity_id: "dispatch", display_name: "dispatch" }, { scope_ref: "graphlm", entity_id: "graphlm-dispatch", display_name: "graphlm-dispatch" }] as const;
export const mappingsOf = () => [...MAPPINGS];
export const mentionsOf = () => [...MENTIONS];
export const typedScopeBytes = (scope: string) => ({ engram: [TYPED_PATH.engram, TYPED_PATH.other, TYPED_PATH.emoji], graphlm: [TYPED_PATH.graphlm, TYPED_PATH.big] })[scope]!.map((path) => typedSourceBytes(scope, path));
export const typedFragmentFor = (scope: string, path: string) => [...FRAGMENTS.ast, ...FRAGMENTS.semantic].find((f) => f.origin === `${scope}:${path}`)!;
