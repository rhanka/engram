import { canonicalBytes as json, parseCanonicalJsonObject } from "../ontology-guardian/canonical.js";
import { readExtJudgeVerdictsBytes } from "./judge-ext-bytes.js";
import { projectRegisteredSeat } from "./judge-ext-identity.js";
import { parseExtJudgeRunManifest } from "./judge-ext-manifest.js";
import { EXT_JUDGE_RUN_MANIFEST_SCHEMA as schema, type ExtJudgeRunManifest, type ExtCacheProvenanceEntry } from "./judge-ext-manifest-types.js";
import type { ExtJudgeVerdictRecord } from "./judge-ext-record.js";
import type { Digest } from "./judge-ext-types.js";
import { checkKeys } from "./judge-verify-closed-base.js";
type R<T> = {ok:true,value:T} | {ok:false,code:string,reason:string};
export type ExtScope = Readonly<{partition:string,claimLevel:string,budgetScopeId:string,diagnostic:boolean}>;
export type ExtRecord = Readonly<{record:ExtJudgeVerdictRecord,sourceManifestDigest:Digest}>;
export type ExtEvidence = Readonly<{manifest:ExtJudgeRunManifest,rows:readonly Readonly<{scope:ExtScope,entry:ExtRecord,fileSha256:Digest}>[]}>;
// L14bg supplies this frozen pair only after independent recursive verification. Binding alone does not establish trust.
export type VerifiedExtOrigin = Readonly<{provenance:ExtCacheProvenanceEntry,evidence:ExtEvidence}>;
export type ExtIndex = Readonly<Record<string,never>>;
const issued = new WeakSet<ExtEvidence>(), stores = new WeakMap<ExtIndex,Map<string,ExtRecord>>();
const fail = (reason:string) => Object.freeze({ok:false as const,code:"INVALID_JUDGE_EXT_"+reason,reason});
const ok = <T>(value:T) => Object.freeze({ok:true as const,value:Object.freeze(value)});
const freeze = (v:unknown):void => { if (v && typeof v==="object") { Object.values(Object.freeze(v)).forEach(freeze); } };
// Files are canonical LF-terminated strings in manifest group/file order. Registration supplies seats and two string inventories.
export function bindExtEvidence(bundle:unknown,registered:unknown):R<ExtEvidence> { try {
    const input = parseCanonicalJsonObject(json({bundle,registered}));
    if (!input.ok) { return fail("ORIGIN"); }
    const strings = (x:unknown):x is string[]=>Array.isArray(x) && x.every(y=>typeof y==="string");
    const {manifest,files} = checkKeys(input.value.bundle,["manifest","files"],[],"bundle");
    const {seats,currencies,roundLabels} = checkKeys(input.value.registered,["seats","currencies","roundLabels"],[],"registry");
    if (!Array.isArray(files) || !Array.isArray(seats) || !strings(currencies) || !strings(roundLabels)) { return fail("ORIGIN"); }
    const {schema:version,partition,claimLevel} = checkKeys(manifest,["schema"],Object.keys(Object(manifest)),"manifest");
    if (version!==schema) { return fail("VERSION"); }
    if (partition==="discovery" || claimLevel==="discovery" || partition==="test") { return fail("CUSTODY"); }
    const parsed = parseExtJudgeRunManifest(manifest), codec = {currencies:new Set<string>(currencies),roundLabels:new Set<string>(roundLabels)};
    if (!parsed.ok) { return fail(parsed.reason.includes("IDENTITY")?"IDENTITY":"ORIGIN"); }
    const m = parsed.manifest, rows:ExtEvidence["rows"][number][] = [], bs = [...m.primarySeats,m.tieBreakerSeat], evidence = {manifest:m,rows};
    const projections = seats.map((s:unknown)=>projectRegisteredSeat(s));
    const unique = (id:unknown)=>projections.filter(p=>p.ok && json(p.identity)===json(id)).length===1;
    if (!bs.every(s=>unique(s.identity)) || json(m.tieBreaker)!==json(m.tieBreakerSeat.identity) || projections.some(p=>!p.ok)) { return fail("IDENTITY"); }
    for (const {budgetScopeId,primaryJudges,tieBreaker,files:pins} of m.evidenceGroups) {
      if (!primaryJudges.every(unique) || (tieBreaker && !unique(tieBreaker))) { return fail("IDENTITY"); }
      if (!m.budgetScopes.some(s=>s.budgetScopeId===budgetScopeId)) { return fail("ORIGIN"); }
      for (const pin of pins) {
        const raw:unknown = files.shift(), f = typeof raw==="string" && readExtJudgeVerdictsBytes(raw,codec);
        if (!f || !f.ok) { return fail(f && f.reason.includes("schema")?"VERSION":"ORIGIN"); }
        if (json([primaryJudges,tieBreaker??null])!==json([f.file.primaryJudges,f.file.tieBreaker??null])) { return fail("IDENTITY"); }
        if (pin.fileSha256!==f.fileSha256 || pin.semanticDigest!==f.file.judgeDigest) { return fail("ORIGIN"); }
        const scope = {partition:m.partition,claimLevel:m.claimLevel,budgetScopeId,diagnostic:pin.population==="diagnostic"};
        for (const record of f.file.records) { rows.push({scope,fileSha256:pin.fileSha256,entry:{record,sourceManifestDigest:m.manifestDigest}}); } } }
    if (files.length) { return fail("ORIGIN"); }
    freeze(evidence);
    issued.add(evidence);
    return ok(evidence);
  } catch { return fail("ORIGIN"); } }
export function indexExtOrigins(origins:readonly VerifiedExtOrigin[]):R<ExtIndex> { try {
    const map = new Map<string,ExtRecord>(), index = Object.freeze({}), count = origins.length;
    if (!Array.isArray(origins) || Reflect.ownKeys(origins).length!==count+1) { return fail("ORIGIN"); }
    for (let i=0;i<count;i++) {
      const slot = Object.getOwnPropertyDescriptor(origins,i), origin:VerifiedExtOrigin = slot?.value;
      if (!slot?.enumerable || !Object.isFrozen(origin) || Reflect.ownKeys(origin).length!==2 || Object.keys(origin).length!==2) { return fail("ORIGIN"); }
      const {evidence,provenance:p} = Object.getOwnPropertyDescriptors(origin), e = evidence.value, provenance = p.value, pin = json(provenance);
      if (!e || !issued.has(e) || !Object.isFrozen(provenance)) { return fail("ORIGIN"); }
      const {partition,claimLevel,manifestDigest,evidenceGroups} = e.manifest;
      if (!evidenceGroups.some(g=>g.files.some(({fileSha256})=>pin===json({partition,claimLevel,manifestDigest,fileSha256})))) { return fail("ORIGIN"); }
      if (partition==="eval-sealed") { return fail("CUSTODY"); }
      for (const {scope,entry,fileSha256} of e.rows) {
        if (pin!==json({partition,claimLevel,manifestDigest,fileSha256})) { continue; }
        const k = json([scope,entry.record.judgeKey]), old = map.get(k);
        if (old && json(old)!==json(entry)) { return fail("CONFLICT"); }
        map.set(k,entry); } }
    stores.set(index,map);
    return ok(index);
  } catch { return fail("ORIGIN"); } }
export function lookupExtEvidence(index:ExtIndex,scope:ExtScope,key:Digest):ExtRecord|null {
  try { return stores.get(index)?.get(json([scope,key]))??null; } catch { return null; } }
