
import {it,expect,vi} from 'vitest';
import {completedResearchReference,readCompletedResearch} from '@/lib/jobs/research-followup';
const id='b67c0cf0-1530-4a16-bef1-b945bf3fc402',history=[{role:'assistant',content:'Finished draft. [Completed research job: '+id+']'}];
it('resolves an edit to saved job evidence but does not substitute it for fresh data requests',()=>{expect(completedResearchReference('Rewrite it as a warmer voice note',history)).toBe(id);expect(completedResearchReference('Use the latest calls instead',history)).toBeNull();expect(completedResearchReference('What does GHL say?',history)).toBeNull();});
const scope={sourceTypes:[],dataSourceIds:[],collectionIds:[]};
const row={type:'call_research',status:'completed',params:{apiKeyId:'key',requesterEmail:'verified',scope},result:{deliverable:'Verified draft',researchContext:{coverage:{complete:true}}},finished_at:'2026-12-09'};
function db(data:any){const q:any={select:()=>q,eq:()=>q,maybeSingle:async()=>({data,error:null})};return {from:()=>q} as any;}
it('loads server-stored context under the same organization, key and source identity',async()=>{expect(await readCompletedResearch(db(row),'org','key','verified',id,scope)).toHaveProperty('completedDraft','Verified draft');});
it.each([{key:'other',email:'verified',scope},{key:'key',email:'other',scope},{key:'key',email:'verified',scope:{...scope,sourceTypes:['transcript']}}])('denies changed identity or scope rather than leaking historical evidence: %j',async x=>{await expect(readCompletedResearch(db(row),'org',x.key,x.email,id,x.scope)).rejects.toThrow();});
