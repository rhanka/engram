import {types} from "node:util";
import {canonicalBytes as json,parseCanonicalJsonObject as parse} from "../ontology-guardian/canonical.js";
import {readExtJudgeVerdictsBytes as read} from "./judge-ext-bytes.js";
import {EXT_JUDGE_VERDICTS_SCHEMA as verdict} from "./judge-ext.js";
import {projectRegisteredSeat as project} from "./judge-ext-identity.js";
import {parseExtJudgeRunManifest} from "./judge-ext-manifest.js";
import {EXT_JUDGE_RUN_MANIFEST_SCHEMA as schema,type ExtJudgeRunManifest} from "./judge-ext-manifest-types.js";
import type {ExtJudgeVerdictRecord} from "./judge-ext-record.js";
import type {Digest} from "./judge-ext-types.js";
import {checkKeys} from "./judge-verify-closed-base.js";
type R<T> = {ok:true,value:T} | {ok:false,code:string,reason:string};
export type ExtScope = Readonly<{partition:string,claimLevel:string,budgetScopeId:string,diagnostic:boolean}>;
export type ExtRecord = Readonly<{record:ExtJudgeVerdictRecord,sourceManifestDigest:Digest}>;
export type ExtEvidence = Readonly<{manifest:ExtJudgeRunManifest,rows:readonly Readonly<{scope:ExtScope,entry:ExtRecord,fileSha256:Digest}>[]}>;
export const ExtIndex = Symbol("ExtIndex");
export interface ExtIndex { readonly [ExtIndex]:true, readonly lookup:(scope:ExtScope,key:Digest)=>ExtRecord|null }
const fail = (reason:string) => Object.freeze({ok:false as const,code:"INVALID_JUDGE_EXT_"+reason,reason});
function freeze<T>(v:T):T {
  if (v && typeof v==="object") { Object.values(Object.freeze(v)).forEach(freeze); }
  return v;
}
const safe = (v:unknown):boolean => !v || typeof v!=="object" || (!types.isProxy(v) &&
  Reflect.ownKeys(v).every(k=>safe(Object.getOwnPropertyDescriptor(v,k)?.value)));
const strings = (x:unknown):x is string[]=>Array.isArray(x) && x.every(y=>typeof y==="string");
export function bindExtEvidence(bundle:unknown,registered:unknown):R<ExtEvidence> {
 try {
  if (!safe(bundle) || !safe(registered)) { return fail("ORIGIN"); }
  const input = parse(json({bundle,registered}));
  if (!input.ok) { return fail("ORIGIN"); }
  const {manifest,files} = checkKeys(input.value.bundle,["manifest","files"],[],"bundle");
  const {seats,currencies,roundLabels} = checkKeys(input.value.registered,["seats","currencies","roundLabels"],[],"registry");
  if (!Array.isArray(files) || !Array.isArray(seats) || !strings(currencies) || !strings(roundLabels)) { return fail("ORIGIN"); }
  const h = checkKeys(manifest,["schema"],Object.keys(Object(manifest)),"manifest");
  if (h.schema!==schema) { return fail("VERSION"); }
  if (h.partition==="discovery" || h.claimLevel==="discovery" || h.partition==="test") { return fail("CUSTODY"); }
  const seat = checkKeys(h.tieBreakerSeat,["identity"],["provider","maker","seatId"],"third seat");
  if (json(h.tieBreaker)!==json(seat.identity)) { return fail("IDENTITY"); }
  const parsed = parseExtJudgeRunManifest(h), projections = seats.map(project);
  if (!parsed.ok) { return fail(parsed.reason.includes("INVALID_JUDGE_EXT_IDENTITY")?"IDENTITY":"ORIGIN"); }
  const m = parsed.manifest, rows:ExtEvidence["rows"][number][] = [];
  const unique = (id:unknown)=>projections.filter(p=>p.ok && json(p.identity)===json(id)).length===1;
  if (projections.some(p=>!p.ok) || ![...m.primarySeats,m.tieBreakerSeat].every(s=>unique(s.identity))) { return fail("IDENTITY"); }
  const expected = new Set(m.obligationMappings.map(o=>json([o.population,o.judgeKey])));
  if (expected.size!==m.obligationMappings.length) { return fail("ORIGIN"); }
  for (const {budgetScopeId,primaryJudges,tieBreaker,files:pins} of m.evidenceGroups) {
    if (!primaryJudges.every(unique) || (tieBreaker && !unique(tieBreaker))) { return fail("IDENTITY"); }
    if (!m.budgetScopes.some(s=>s.budgetScopeId===budgetScopeId)) { return fail("ORIGIN"); }
    for (const {population,fileSha256,semanticDigest} of pins) {
      const raw:unknown = files.shift();
      if (typeof raw!=="string" || !raw.endsWith("\n")) { return fail("ORIGIN"); }
      const body = parse(raw.slice(0,-1));
      if (body.ok && body.value.schema!==verdict) { return fail("VERSION"); }
      const f = read(raw,{currencies:new Set(currencies),roundLabels:new Set(roundLabels)});
      if (!f.ok || fileSha256!==f.fileSha256 || semanticDigest!==f.file.judgeDigest) { return fail("ORIGIN"); }
      if (json([primaryJudges,tieBreaker??null])!==json([f.file.primaryJudges,f.file.tieBreaker??null])) { return fail("IDENTITY"); }
      const scope = {partition:m.partition,claimLevel:m.claimLevel,budgetScopeId,diagnostic:population==="diagnostic"};
      if (!f.file.records.length || m.evidenceGroups.filter(g=>g.files.some(p=>p.population===population)).length!==1) { return fail("ORIGIN"); }
      for (const record of f.file.records) {
        if (!expected.delete(json([population,record.judgeKey]))) { return fail("ORIGIN"); }
        rows.push({scope,fileSha256,entry:{record,sourceManifestDigest:m.manifestDigest}});
      }
    } }
  if (files.length || expected.size) { return fail("ORIGIN"); }
  return Object.freeze({ok:true as const,value:freeze({manifest:m,rows})});
 } catch { return fail("ORIGIN"); }
}
export function lookupExtEvidence(index:ExtIndex,scope:ExtScope,key:Digest):ExtRecord|null {
  try { return index[ExtIndex]===true ? index.lookup(scope,key)??null : null; }
  catch { return null; }
}
