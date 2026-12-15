import {expect,it} from "vitest";
import {canonicalBytes as json,digestOfPreimage as hash,sha256Hex} from "../src/ontology-guardian/canonical.js";
import {bindExtEvidence as bind,indexExtOrigins as index,lookupExtEvidence as lookup} from "../src/eval/judge-ext-run-evidence.js";
import {extJudgeKey} from "../src/eval/judge-ext-key.js";
import {CLASS_REASON_ROWS as rows} from "../src/eval/judge-ext-reasons.js";
import {parseJudgeRunManifest} from "../src/eval/judge-manifest.js";
const d="a".repeat(64), claimLevel="selection",budgetScopeId="s",scope={partition:"dev",claimLevel,budgetScopeId,diagnostic:false};
const unit={kind:"class",sourceSha256:d,cardDigest:d,tx_locus_id:"C1#T2",eventType:"x",itemDigest:d,excerptDigest:d,cardExcerptDigest:d} as const;
const ids=["a","b","c"].map(model=>({model,promptDigest:d,rubricVersion:"r"})),judge=ids[0]!,primaryJudges=ids.slice(0,2),judgeKey=extJudgeKey(unit,judge);
const seats=ids.map(identity=>({...identity,modelVersion:null,promptId:"p"})),bs=ids.map(x=>({identity:x,provider:"p",seatId:x.model,maker:x.model}));
const build=(i=2,reg=seats,patch={},partition:"dev"|"eval-sealed"|"discovery"="dev")=>{
 const record={unit,judge,judgeKey,runRef:"run",...rows[i]},body={primaryJudges,records:[record]},semanticDigest=hash(body);
 const raw=json({...body,schema:"engram.eval.judge-verdicts/v1.1",judgeDigest:semanticDigest})+"\n",fileSha256=sha256Hex(raw);
 const m={schema:"engram.eval.judge-run-manifest/v1.1",partition,claimLevel,primaryJudges,primarySeats:bs.slice(0,2),tieBreaker:ids[2],
 tieBreakerSeat:bs[2],cardDigest:d,stubDigest:null,datasetDigest:d,extractionRunDigest:d,sourceBundleDigest:d,judgeConfigId:"c",judgeConfigDigest:d,
 tieBreakPartitions:["dev"],makerMapVersion:"v",makerMapDigest:d,tuningRecordDigest:d,testSelectionDigest:null,slateId:null,slateDigest:null,
 receiptDigest:null,runAttemptId:null,sealedMakerAllowlist:[],eligibleUnitsDigest:d,judgeableUnitCount:1,residualJudgeUnitCount:1,auditJudgeUnitCount:0,
 diagnosticJudgeUnitCount:0,tieBreakBudget:{maxTieBreakRate:0.5},primaryCompletedUnits:0,disagreementUnits:0,booleanDisagreementUnits:0,
 categoryOnlyDisagreementUnits:0,booleanTieBreakKeyCount:0,categoryTieBreakKeyCount:0,categoryOnlyTieBreakKeyCount:0,uniqueTieBreakKeys:0,K_max:0,
 cachedTieBreakHits:0,attemptedLiveTieBreakCalls:0,uncalledDisagreements:0,tieBreakCapStopped:false,inputCacheProvenance:[],unresolvedLedger:{},
 keyLedger:{primary:[],tieBreak:[]},evidenceGroups:[{budgetScopeId,primaryJudges,files:[{population:"residual",semanticDigest,fileSha256}]}],
 obligationMappings:[{unitId:"u",population:"residual",judgeKey}],budgetScopes:[{budgetScopeId,headlineCount:1,uniqueHeadlineJudgeKeyCount:1,kMax:0}],
 deterministicRegistry:{deterministicUnresolvedDigest:d,deterministicUnresolvedSha256:d},...patch},manifestDigest=hash(m),manifest={...m,manifestDigest};
 const provenance=Object.freeze({partition,claimLevel,manifestDigest,fileSha256}),result=bind({manifest,files:[raw]},{seats:reg,currencies:[],roundLabels:[]});
 return {result,record,manifest,origin:result.ok?Object.freeze({provenance,evidence:result.value}):null}; };
const a=build(),b=build(3),reject=(r:unknown,c:string)=>expect(r).toMatchObject({ok:false,code:"INVALID_JUDGE_EXT_"+c});
it.each([seats.map(s=>({...s,rubricVersion:"x"})),seats.concat(seats[0]!)].map(reg=>({reg})))("identity %#",({reg})=>reject(build(2,reg).result,"IDENTITY"));
it("forged provenance",()=>reject(index([Object.freeze({...a.origin!,provenance:Object.freeze({...a.origin!.provenance,manifestDigest:d})})]),"ORIGIN"));
it("different categories",()=>reject(index([a.origin!,b.origin!]),"CONFLICT"));
it("sealed",()=>reject(index([build(2,seats,{testSelectionDigest:d,slateId:d,slateDigest:d,receiptDigest:d,runAttemptId:d},"eval-sealed").origin!]),"CUSTODY"));
it("discovery",()=>reject(build(2,seats,{},"discovery").result,"CUSTODY"));
it("v1 refused",()=>reject(build(2,seats,{schema:"engram.eval.judge-run-manifest/v1"}).result,"VERSION"));
it("reverse isolation",()=>expect(()=>parseJudgeRunManifest(a.manifest)).toThrow());
it("round trip",()=>{ const r=index([a.origin!]);
 expect(r.ok&&lookup(r.value,scope,judgeKey)).toStrictEqual({record:a.record,sourceManifestDigest:a.manifest.manifestDigest}); });
