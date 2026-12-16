import {parallelCompletedGuidance} from '@/lib/jobs/completed-research-sources';
import {it,expect,vi} from 'vitest';
import {completedResearchSources,completedGuidanceFor,scopedCompletedEvidence} from '@/lib/jobs/completed-research-sources';
import {knowledgeScopeDef} from '@/lib/knowledge-scopes';
import {validateCitations} from '@/lib/faithfulness';
const call='11111111-1111-4111-8111-111111111111',guide='22222222-2222-4222-8222-222222222222';
const scope={sourceTypes:[],dataSourceIds:[],collectionIds:[]};
const evidence=(focused=true)=>({fullSavedResearchJobId:'saved-job',completedDraft:'Historical draft',projectionCoverage:{followupMode:focused?'focused_edit':'bounded_analysis'},guidance:[{id:guide,content:'Whole original guidance, including late caveat.'}],guidanceWarning:'Original applicability warning.',research:{coverage:{basis:'saved_scoring_reports',complete:true},focusConcerns:[{label:'Source concern',count:6,evidence:[{chunkId:call,callId:'transcript-doc',quote:'Whole saved source QA interpretation.'}]}]}});
const row=(id:string,type='call_score')=>({id,org_id:'org',document_id:'actual-doc-'+id,data_source_id:'source-'+type,source_type:type,object_id:type==='document'?'object':null,intelligence_class:type==='document'?'playbook':'business_reality',documents:{id:'actual-doc-'+id,org_id:'org',source_type:type,data_source_id:'source-'+type}});
function database(options:{rows?:any[];active?:boolean;objectStatus?:string;error?:boolean}={}){
 const calls:any[]=[];
 const rows=options.rows??[row(call),row(guide,'document')];
 const data:any={chunks:rows,data_sources:['call_score','document'].map(type=>({id:'source-'+type,org_id:'org',source_type:type,is_active:options.active!==false})),knowledge_objects:[{id:'object',org_id:'org',status:options.objectStatus??'active',internal_validation:'validated',effective_from:null,effective_until:null}]};
 return {calls,db:{rpc:(name:string,args:any)=>{calls.push({name,args});return {abortSignal:async()=>({data:rows.map(r=>({...r,source_record:data.data_sources.find((x:any)=>x.id===r.data_source_id),object_record:data.knowledge_objects.find((x:any)=>x.id===r.object_id)})),error:options.error?{message:'unavailable'}:null})};}} as any};
}
it('registers real current-scoped source IDs and uses whole historical guidance without fresh search for edits',async()=>{
 const {db,calls}=database(),saved=evidence();const resolved=await completedResearchSources(db,'org',scope,knowledgeScopeDef('all'),saved,AbortSignal.timeout(5000));
 const fresh=vi.fn();const context=await completedGuidanceFor(resolved,fresh);
 expect(fresh).not.toHaveBeenCalled();expect(context.chunks.map(c=>c.id)).toEqual([call,guide]);
 expect(context.chunks.find(c=>c.id===guide)?.content).toContain('including late caveat.');
 expect(context.chunks[0].document_id).toBe('actual-doc-'+call);expect(context.chunks[0].document_id).not.toBe('transcript-doc');
 expect(context.chunks[0].metadata.evidence_basis).toBe('completed_job_snapshot');
 expect(validateCitations('Source ['+call+'] and guidance ['+guide+'] and [fake-id]',context.chunks.map(c=>c.id))).toEqual({valid:[call,guide],fabricated:['fake-id']});
 expect(calls).toEqual([{name:'read_research_references',args:{p_org_id:'org',p_ids:[call,guide],p_source_types:[],p_data_source_ids:[],p_collections:[]}}]);
});
it('keeps fresh guidance for substantive analysis while registering saved focus evidence',async()=>{
 const {db}=database();const resolved=await completedResearchSources(db,'org',scope,knowledgeScopeDef('all'),evidence(false),AbortSignal.timeout(5000));
 const fresh=vi.fn().mockResolvedValue({chunks:[{id:'fresh',content:'Current teaching'}],warning:'Fresh warning'});
 const context=await completedGuidanceFor(resolved,fresh);expect(fresh).toHaveBeenCalledOnce();expect(context.chunks.map(c=>c.id)).toEqual(['fresh',call]);expect(context.warning).toContain('Fresh warning');
});
it('fails closed for revoked, missing, wrong-org or inactive Scoring references before generation',async()=>{
 for(const options of [{active:false},{rows:[]},{rows:[{...row(call),org_id:'another-org'}]},{error:true}]){
  const {db}=database(options);await expect(completedResearchSources(db,'org',scope,knowledgeScopeDef('all'),evidence(),AbortSignal.timeout(5000))).rejects.toThrow(/Saved call/);
 }
});
it('omits ineligible guidance from both registered chunks and nested saved evidence, preserving historical caveats',async()=>{
 const {db}=database({objectStatus:'rejected'}),saved=evidence();const resolved=await completedResearchSources(db,'org',scope,knowledgeScopeDef('all'),saved,AbortSignal.timeout(5000));
 expect(resolved.chunks.map(c=>c.id)).toEqual([call]);expect(resolved.warning).toContain('omitted');
 const safe=scopedCompletedEvidence(saved,resolved.chunks);expect(safe.guidance).toEqual([]);expect(safe.completedDraft).toBe('Historical draft');expect(safe).toHaveProperty('snapshotPolicyNote');expect(JSON.stringify(safe)).not.toContain('including late caveat.');
});
it('applies current type, source and collection scope within the bounded lookup and refuses missing references',async()=>{
 const {db,calls}=database({rows:[]});await expect(completedResearchSources(db,'org',{sourceTypes:['call_score'],dataSourceIds:['source-call_score'],collectionIds:['collection']},knowledgeScopeDef('all'),evidence(),AbortSignal.timeout(5000))).rejects.toThrow();
 expect(calls[0].args).toMatchObject({p_org_id:'org',p_source_types:['call_score'],p_data_source_ids:['source-call_score'],p_collections:['collection']});
 expect(calls[0].args.p_ids.length).toBeLessThanOrEqual(16);
});
it('does no source query for a legacy snapshot without explicit saved reference IDs',async()=>{
 const {db,calls}=database();const resolved=await completedResearchSources(db,'org',scope,knowledgeScopeDef('all'),{fullSavedResearchJobId:'legacy',research:{}},AbortSignal.timeout(5000));
 const fresh=vi.fn().mockResolvedValue({chunks:[]});await completedGuidanceFor(resolved,fresh);expect(calls).toHaveLength(0);expect(fresh).toHaveBeenCalledOnce();
});

it('preserves legacy/raw transcript focus when its active Scoring source holds dual transcript and scorecard documents',async()=>{
 const transcript={...row(call,'transcript'),data_source_id:'source-call_score',documents:{id:'actual-doc-'+call,org_id:'org',source_type:'transcript',data_source_id:'source-call_score'}};
 const {db}=database({rows:[transcript,row(guide,'document')]});const saved=evidence();saved.research.coverage={complete:true} as any;
 const resolved=await completedResearchSources(db,'org',scope,knowledgeScopeDef('all'),saved,AbortSignal.timeout(5000));
 expect(resolved.chunks.map(c=>c.id)).toEqual([call,guide]);expect(resolved.chunks[0].source_type).toBe('transcript');expect(resolved.chunks[0].document_id).toBe('actual-doc-'+call);expect(resolved.chunks[0].content).toContain('Historical transcript excerpt');expect(resolved.chunks[0].content).not.toContain('Existing Scoring QA judgment');
 expect(validateCitations('Transcript ['+call+']',resolved.chunks.map(c=>c.id))).toEqual({valid:[call],fabricated:[]});
});
it('does not convert raw transcript evidence to scorecard evidence or allow a forged source relationship',async()=>{
 const saved=evidence();saved.research.coverage={complete:true} as any;
 const scoreOnly=database();await expect(completedResearchSources(scoreOnly.db,'org',scope,knowledgeScopeDef('all'),saved,AbortSignal.timeout(5000))).rejects.toThrow('Saved call');
 const forged={...row(call,'transcript'),data_source_id:'source-document',documents:{id:'actual-doc-'+call,org_id:'org',source_type:'transcript',data_source_id:'source-document'}};
 const wrong=database({rows:[forged]});await expect(completedResearchSources(wrong.db,'org',scope,knowledgeScopeDef('all'),saved,AbortSignal.timeout(5000))).rejects.toThrow('Saved call');
 const savedMode=evidence();const transcriptOnly=database({rows:[{...forged,data_source_id:'source-call_score',documents:{...forged.documents,data_source_id:'source-call_score'}}]});await expect(completedResearchSources(transcriptOnly.db,'org',scope,knowledgeScopeDef('all'),savedMode,AbortSignal.timeout(5000))).rejects.toThrow('Saved call');
});


it('overlaps substantive scoped guidance with source eligibility without releasing either early',async()=>{let allow!:(value:any)=>void;const gate=new Promise<any>(resolve=>{allow=resolve;});const fresh=vi.fn(async()=>({chunks:[{id:'fresh',content:'Current authorized guidance'}] as any}));let released=false;const pending=parallelCompletedGuidance(gate,false,fresh).then(value=>{released=true;return value;});await Promise.resolve();expect(fresh).toHaveBeenCalledOnce();expect(released).toBe(false);allow({chunks:[],focused:false});expect((await pending).guidance.chunks[0].id).toBe('fresh');});
it('does no fresh read for focused edits and propagates revoked eligibility despite an early guidance result',async()=>{const fresh=vi.fn(async()=>({chunks:[]}));await parallelCompletedGuidance(Promise.resolve({chunks:[],focused:true}),true,fresh);expect(fresh).not.toHaveBeenCalled();await expect(parallelCompletedGuidance(Promise.reject(Error('Source revoked')),false,fresh)).rejects.toThrow('Source revoked');expect(fresh).toHaveBeenCalledOnce();});
it('preserves a fresh guidance failure instead of publishing unchecked or stale guidance',async()=>{await expect(parallelCompletedGuidance(Promise.resolve({chunks:[],focused:false}),false,async()=>{throw Error('Current guidance unavailable');})).rejects.toThrow('Current guidance unavailable');});
