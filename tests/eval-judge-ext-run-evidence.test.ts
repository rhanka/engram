import {expect,it} from "vitest";
import {canonicalBytes as json,digestOfPreimage as hash,sha256Hex} from "../src/ontology-guardian/canonical.js";
import {bindExtEvidence as bind,ExtIndex,lookupExtEvidence as lookup} from "../src/eval/judge-ext-run-evidence.js";
import {extJudgeKey} from "../src/eval/judge-ext-key.js";
import {CLASS_REASON_ROWS as rows} from "../src/eval/judge-ext-reasons.js";
import {parseJudgeRunManifest as legacy} from "../src/eval/judge-manifest.js";
const d="a".repeat(64),budgetScopeId="s",population="residual",schema="engram.eval.judge-run-manifest/v1.1",sign=(m:object)=>({...m,manifestDigest:hash(m)});
const unit={kind:"class",sourceSha256:d,cardDigest:d,tx_locus_id:"C1#T2",eventType:"x",itemDigest:d,excerptDigest:d,cardExcerptDigest:d} as const;
const ids=["a","b","c"].map(model=>({model,promptDigest:d,rubricVersion:"r"})),judge=ids[0]!,judgeKey=extJudgeKey(unit,judge),primaryJudges=ids.slice(0,2);
const seats=ids.map(identity=>({...identity,modelVersion:null,promptId:"p"})),reg={seats,currencies:[],roundLabels:[]},map={population,judgeKey,unitId:"u"};
const read=process.getBuiltinModule("fs").readFileSync,role=(a:object[],b=a.map((identity,i)=>({identity,seatId:String(i),provider:"p",maker:String(i)})))=>({
 primaryJudges:a.slice(0,2),primarySeats:b.slice(0,2),tieBreaker:a[2],tieBreakerSeat:b[2]}),base={partition:"dev",claimLevel:"selection",cardDigest:d,
stubDigest:null,datasetDigest:d,extractionRunDigest:d,sourceBundleDigest:d,judgeConfigId:"c",judgeConfigDigest:d,tieBreakPartitions:["dev"],makerMapVersion:"v",
 makerMapDigest:d,tuningRecordDigest:d,testSelectionDigest:null,slateId:null,slateDigest:null,receiptDigest:null,runAttemptId:null,sealedMakerAllowlist:[],
 eligibleUnitsDigest:d,judgeableUnitCount:1,residualJudgeUnitCount:1,auditJudgeUnitCount:0,tieBreakBudget:{maxTieBreakRate:0.5},primaryCompletedUnits:0,
 disagreementUnits:0,uniqueTieBreakKeys:0,K_max:0,cachedTieBreakHits:0,attemptedLiveTieBreakCalls:0,uncalledDisagreements:0,tieBreakCapStopped:false,
 inputCacheProvenance:[],unresolvedLedger:{},keyLedger:{primary:[],tieBreak:[]}},v1={...base,...role(ids.map(({model,promptDigest})=>({
 model,promptDigest,modelVersion:null}))),primaryJudgeFileDigest:d,primaryJudgeFileSha256:d,auditPrimaryJudgeFileDigest:null,auditPrimaryJudgeFileSha256:null,
 tieBreakFileDigest:d,tieBreakFileSha256:d,schema:"engram.eval.judge-run-manifest/v1"},record={unit,judge,judgeKey,runRef:"run",...rows[2]};
const b=(patch={},extra={},pin={},records=[record],body={primaryJudges,records},semanticDigest=hash(body),raw=json({...body,
schema:"engram.eval.judge-verdicts/v1.1",judgeDigest:semanticDigest,...extra})+"\n")=>({files:[raw],manifest:sign({...base,schema,
 ...role(ids), diagnosticJudgeUnitCount:0,booleanDisagreementUnits:0,categoryOnlyDisagreementUnits:0,booleanTieBreakKeyCount:0,categoryTieBreakKeyCount:0,
 categoryOnlyTieBreakKeyCount:0,evidenceGroups:[{budgetScopeId,primaryJudges,files:[{population,semanticDigest,fileSha256:sha256Hex(raw),...pin}]}],
 obligationMappings:[map],budgetScopes:[{budgetScopeId,headlineCount:1,uniqueHeadlineJudgeKeyCount:1,kMax:0}],deterministicRegistry:{
 deterministicUnresolvedDigest:d,deterministicUnresolvedSha256:d},...patch})}),a=b(),r=bind(a,reg),hit=r.ok?r.value.rows[0]:undefined,n={i:0};
const o=(...xs:unknown[])=>xs.map(x=>["ORIGIN",bind(x,reg)] as const),m=(...keys:string[])=>b({obligationMappings:keys.map((judgeKey,i)=>({
 population,judgeKey,unitId:String(i)}))}),v=(x:object)=>legacy(sign(x)),cases=[...o(m(),m(judgeKey,d),m(d),m(judgeKey,judgeKey),b({},{},{},[record,record]),
 b({},{extra:1}),b({},{},{semanticDigest:d}),b({},{},{fileSha256:d}),new Proxy(a,{ownKeys:t=>++n.i%2?Object.keys(t):[...Object.keys(t),Symbol()]})),
 ["IDENTITY",bind(b({tieBreaker:{...ids[2],promptDigest:"b".repeat(64)}}),reg)],...[seats.concat(seats[0]!),seats.map(s=>({...s,rubricVersion:"x"}))]
 .map(seats=>["IDENTITY",bind(a,{...reg,seats})] as const),["VERSION",bind(b({schema:v1.schema}),reg)],["VERSION",bind(b({},{schema:
 "engram.eval.judge-verdicts/v1"}),reg)],...[{partition:"discovery"},{claimLevel:"discovery"}].map(p=>["CUSTODY",bind(b(p),reg)] as const)] as const;
it.each(cases.map(([c,x])=>({c,x})))("$c %#",({c,x})=>expect(x).toMatchObject({ok:false,code:"INVALID_JUDGE_EXT_"+c}));
it("reverse",()=>expect(v(v1) && (()=>v({...v1,schema}))).toThrow());
it("bind",()=>expect(hit&&lookup({[ExtIndex]:true,lookup:()=>hit.entry},hit.scope,judgeKey)).toEqual({record,sourceManifestDigest:a.manifest.manifestDigest}));
it.each(["src/eval/judge-ext-run-evidence.ts","tests/eval-judge-ext-run-evidence.test.ts"])("style %#",p=>expect(read(p,"utf8")).not.toMatch(/\x3b.*\x3b/));
