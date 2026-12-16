import {describe,it,expect,vi} from 'vitest';
import {savedGroupingStep,savedJudgmentId} from '@/lib/jobs/saved-scoring-grouping';
import {validatedMapping,findVerifiedMapping} from '@/lib/jobs/verified-scoring-groups';

const raw=[1,2].map(i=>({category:'Source QA judgment',reason:'Saved reason '+i,kind:'source_report_judgment',callIds:['call'+i],proposedActions:[],evidence:[]}));
const make=()=>savedGroupingStep(raw,undefined,{beforeProvider:async()=>{},save:async()=>{},classify:async()=>({groups:[{existingId:null,label:'Grouping',meaning:'Same issue',memberIds:raw.map(savedJudgmentId)}]}),verify:async()=>({accepted:true,rejectedMemberIds:[],issues:[]})});
describe('reusing reviewed source judgments',()=>{
 it('requires an identical ordered source snapshot and complete verified membership',async()=>{
  const s=await make();
  const found=validatedMapping(raw,{...s,draft:'prior copy'});
  expect(found?.groups).toEqual(s.groups);
  expect(found).not.toHaveProperty('draft');
  expect(validatedMapping([...raw].reverse(),s)).toBeUndefined();
  expect(validatedMapping(raw.map(r=>({...r,reason:'Changed'})),s)).toBeUndefined();
  for(const change of [{pending:{}},{cursor:1},{groups:[]},{fallbackIds:[savedJudgmentId(raw[0])]},{receipts:[]},
    {groups:[{...s.groups[0],verified:false}]},{groups:[{...s.groups[0],memberIds:[savedJudgmentId(raw[0]),savedJudgmentId(raw[0])]}]}]){
   expect(validatedMapping(raw,{...s,...change})).toBeUndefined();
  }
 });
 it('limits the lookup to a completed job of the same org, user, key and source version',async()=>{
  const s=await make(),db:any={from:vi.fn(()=>db),select:()=>db,eq:vi.fn(()=>db),order:()=>db,limit:()=>db,abortSignal:async()=>({data:[{mapping:s}]})};
  const job:any={org_id:'org',params:{apiKeyId:'key',requesterUserId:'user',requesterEmail:'u@example.com'}};
  expect((await findVerifiedMapping(db,job,raw,'fp',2))?.cursor).toBe(2);
  for(const [k,v] of Object.entries({'jobs.org_id':'org','jobs.status':'completed','jobs.params->>apiKeyId':'key','jobs.params->>requesterUserId':'user','result->>sourceFingerprint':'fp','result->>projectionVersion':'2'}))expect(db.eq).toHaveBeenCalledWith(k,v);
  db.abortSignal=async()=>{throw Error('timeout')};
  expect(await findVerifiedMapping(db,job,raw,'fp',2)).toBeUndefined();
  expect(await findVerifiedMapping(db,{...job,params:{}},raw,'fp',2)).toBeUndefined();
  expect(db.from).toHaveBeenCalledTimes(2);
 });
});
