
import {it,expect,vi} from 'vitest';
import {completedResearchReference,readCompletedResearch} from '@/lib/jobs/research-followup';
const id='b67c0cf0-1530-4a16-bef1-b945bf3fc402',history=[{role:'assistant',content:'Finished draft. [Completed research job: '+id+']'}];
it('resolves an edit to saved job evidence but does not substitute it for fresh data requests',()=>{expect(completedResearchReference('Rewrite it as a warmer voice note',history)).toBe(id);expect(completedResearchReference('Use the latest calls instead',history)).toBeNull();expect(completedResearchReference('What does GHL say?',history)).toBeNull();});
const scope={sourceTypes:[],dataSourceIds:[],collectionIds:[]};
const row={type:'call_research',status:'completed',params:{apiKeyId:'key',requesterEmail:'verified',scope},result:{deliverable:'Verified draft',researchContext:{coverage:{complete:true}}},finished_at:'2026-12-09'};
function db(data:any){let columns='';const q:any={select:(value:string)=>{columns=value;return q;},eq:()=>q,abortSignal:()=>q,maybeSingle:async()=>({data:columns.includes('researchContext:')?{scope:data.params?.scope,researchContext:data.result?.researchContext,semanticConcerns:data.result?.semanticConcerns}:{type:data.type,status:data.status,finished_at:data.finished_at,apiKeyId:data.params?.apiKeyId,requesterEmail:data.params?.requesterEmail,scope:data.params?.scope,deliverable:data.result?.deliverable,synthesisEvidence:data.result?.synthesisEvidence,request:data.result?.request,selectionLimitation:data.result?.selectionLimitation},error:null})};return {from:()=>q} as any;}
it('loads server-stored context under the same organization, key and source identity',async()=>{expect(await readCompletedResearch(db(row),'org','key','verified',id,scope)).toHaveProperty('completedDraft','Verified draft');});
it.each([{key:'other',email:'verified',scope},{key:'key',email:'other',scope},{key:'key',email:'verified',scope:{...scope,sourceTypes:['transcript']}}])('denies changed identity or scope rather than leaking historical evidence: %j',async x=>{await expect(readCompletedResearch(db(row),'org',x.key,x.email,id,x.scope)).rejects.toThrow();});

it('preserves saved canonical concern counts, memberships and source qualifications for edits',async()=>{
 const semantic={groups:[{id:'canonical',label:'Unclear service scope',count:2,denominator:5,callIds:['a','b'],verifiedSemanticJudgment:true}],coverage:{rawGroups:3,processedGroups:3,verifiedGroups:2,separateFallbackGroups:1,complete:true},definition:'Bounded candidates do not prove global semantic equivalence.',receipts:[{warning:'One uncertain concern was retained separately.'}]};
 const context={coverage:{complete:true},statistics:{department:{eligibleCalls:5}},limitations:['These are call records, not unique opportunities.']};
 const stored={...row,result:{...row.result,researchContext:context,semanticConcerns:semantic,selectionLimitation:'Verified recording times only.'}};
 const answer=await readCompletedResearch(db(stored),'org','key','verified',id,scope);
 expect(answer.research.semanticConcerns).toEqual(semantic);
 expect(answer.research.statistics).toEqual(context.statistics);
 expect(answer.research.limitations).toEqual(context.limitations);
 expect(answer.selectionLimitation).toBe('Verified recording times only.');
 expect(answer.note).toContain('not a fresh call or CRM query');
 expect(stored.result.researchContext).toEqual(context);
});
it('does not invent semantic classifications for an older saved result',async()=>{
 const answer=await readCompletedResearch(db(row),'org','key','verified',id,scope);
 expect(answer.research.semanticConcerns).toBeNull();
 expect(answer.research.coverage).toEqual({complete:true});
});

it('uses compact verified focus for a rewrite without duplicating the full raw corpus',async()=>{
 const focused={coverage:{complete:true,analyzedCalls:51},focusConcerns:[{id:'price',count:10,denominator:51,evidence:[{quote:'Only if approved.'}]}],focusRanking:{maximumCallCount:10,tiedLeaderCount:2,uniqueLeader:false},rankingSummary:{totalCanonicalGroups:242},statistics:{department:{eligibleCalls:51}},semanticCoverage:{separateFallbackGroups:2},semanticWarningSummary:{warnings:['Bounded candidates do not prove global equivalence.']},qualifications:['Do not claim a unique leader in a tie.'],canonicalRanking:{rows:Array(200).fill(['other',1])},fullCountDistribution:[{calls:1,groups:200}]};
 const synthesis={callEvidence:focused,guidance:[{id:'guide',content:'Full teaching and its caveat.'}],guidanceWarning:'One whole guidance chunk omitted.',projectionCoverage:{rankingComplete:true,allSourceAnalysisRetainedInJob:true}};
 const saved={...row,result:{...row.result,researchContext:{hugeRaw:'RAW_ONLY_MARKER'.repeat(40000)},semanticConcerns:{hugeCanonical:'RAW_ONLY_MARKER'.repeat(40000)},synthesisEvidence:synthesis}};
 const answer=await readCompletedResearch(db(saved),'org','key','verified',id,scope,'Rewrite it as a 100-word voice note.');
 expect(answer.completedDraft).toBe('Verified draft');
 for(const field of ['focusConcerns','focusRanking','rankingSummary','coverage','statistics','semanticCoverage','semanticWarningSummary','qualifications'])expect(answer.research[field]).toEqual(focused[field as keyof typeof focused]);
 expect(answer.research).not.toHaveProperty('canonicalRanking');
 expect(answer.research).not.toHaveProperty('fullCountDistribution');
 expect(answer.guidance).toEqual(synthesis.guidance);
 expect(answer.guidanceWarning).toBe(synthesis.guidanceWarning);
 expect(answer.projectionCoverage).toMatchObject({followupMode:'focused_edit'});
 expect(answer.fullSavedResearchJobId).toBe(id);
 expect(answer.projectionNote).toContain('omitted from this rewrite context');
 expect(JSON.stringify(answer)).not.toContain('RAW_ONLY_MARKER');
 expect(JSON.stringify(answer).length).toBeLessThan(10000);
 expect(saved.result.synthesisEvidence).toEqual(synthesis);
});
it('retains the saved bounded rankings for a general analysis follow-up',async()=>{
 const synthesis={callEvidence:{coverage:{complete:true},canonicalRanking:{rows:[['price',10]]},qualifications:['Counts are descriptive.']},guidance:[],projectionCoverage:{rankingComplete:true}};
 const saved={...row,result:{...row.result,researchContext:{unneeded:'RAW_ONLY_MARKER'},synthesisEvidence:synthesis}};
 const answer=await readCompletedResearch(db(saved),'org','key','verified',id,scope,'Analyze all canonical rankings and compare the concerns.');
 expect(answer.research).toEqual(synthesis.callEvidence);
 expect(answer.projectionCoverage).toMatchObject({followupMode:'bounded_analysis'});
 expect(JSON.stringify(answer)).not.toContain('RAW_ONLY_MARKER');
});

it('focuses short coaching and analysis without old full output while preserving scope and role counts',async()=>{
 const sourceRoleRankings={closingBlockers:{retainedRoleCalls:48,selectedDenominator:200,roleDenominator:48,groups:[{count:30,sourceMemberIds:['a'],selectedDenominator:200,roleDenominator:48}]}};
 const synthesis={callEvidence:{coverage:{complete:true,selectedCalls:200},focusConcerns:[{count:30,denominator:200}],qualifications:['Scoring judgments, not verified buyer beliefs.'],sourceRoleRankings,sourceSelectionStats:{selectedUndatedRecords:2,indexedUndatedRecords:70},statistics:{consultants:Array(30).fill('UNRELATED_STAT')},canonicalRanking:{rows:Array(56).fill('FULL_MATRIX')}},guidance:[{id:'g',content:'Saved guidance with full caveat.'}],projectionCoverage:{version:2}};
 for(const latest of ['Give coaching on the same leading concern under 180 words.','Analyze this same leading concern under 200 words.']){const answer=await readCompletedResearch(db({...row,result:{...row.result,synthesisEvidence:synthesis}}),'org','key','verified',id,scope,latest);expect(answer.completedDraft).toBeUndefined();expect(answer.research.sourceRoleRankings).toEqual(sourceRoleRankings);expect(answer.research.sourceSelectionStats).toEqual(synthesis.callEvidence.sourceSelectionStats);expect(answer.research.qualifications).toEqual(synthesis.callEvidence.qualifications);expect(answer.guidance).toEqual(synthesis.guidance);expect(JSON.stringify(answer)).not.toContain('FULL_MATRIX');expect(JSON.stringify(answer)).not.toContain('UNRELATED_STAT');expect(answer.projectionCoverage?.followupMode).toBe('focused_edit');}
 const broad=await readCompletedResearch(db({...row,result:{...row.result,synthesisEvidence:synthesis}}),'org','key','verified',id,scope,'Analyze all canonical rankings under 200 words.');expect(broad.research.canonicalRanking).toEqual(synthesis.callEvidence.canonicalRanking);
 expect(completedResearchReference('Use Payroll instead to coach Team Mike',history)).toBeNull();
});

it.each(['Explain the mean score in this same analysis under 180 words.','Compare the phases in this same report under 180 words.','Analyze the exact wording of this previous answer under 180 words.','Quote the previous answer verbatim under 180 words.','Explain every concern in this same analysis under 180 words.'])('retains statistics and known wording when a short follow-up needs them: %s',async latest=>{
 const synthesis={callEvidence:{coverage:{complete:true},statistics:{department:{meanScore:30.22},phases:[{name:'discovery',mean:4}]},canonicalRanking:{rows:[['other',3]]}},guidance:[],projectionCoverage:{version:2}};
 const answer=await readCompletedResearch(db({...row,result:{...row.result,synthesisEvidence:synthesis}}),'org','key','verified',id,scope,latest);expect(answer.completedDraft).toBe('Verified draft');expect(answer.research.statistics).toEqual(synthesis.callEvidence.statistics);expect(answer.research.canonicalRanking).toEqual(synthesis.callEvidence.canonicalRanking);expect(answer.projectionCoverage?.followupMode).toBe('bounded_analysis');
});

it.each(['Using the completed 200-call saved Scoring analysis, what is the strongest recurring closing blocker, how common is it, and what can we safely conclude? Keep it under 130 words.','Does that mean 62.5% of all 200 prospects objected to the price? Correct me in at most 80 words.','Using that same saved analysis, write a 60-second public-facing video script.'])('uses bounded focus for the browser task while retaining source denominators: %s',async task=>{
 const synthesis={callEvidence:{coverage:{selectedCalls:200},sourceRoleRankings:{closingBlockers:{roleDenominator:48,selectedDenominator:200,groups:[{count:30}]}},sourceReportJudgments:{basis:'Saved QA'},qualifications:['Not buyer psychology'],canonicalRanking:{rows:Array(200).fill(['unrelated huge inventory',1])},statistics:{fullScores:'x'.repeat(15000)}},projectionCoverage:{version:2,basis:'saved_scoring_reports'}};
 const out=await readCompletedResearch(db({...row,result:{...row.result,synthesisEvidence:synthesis}}),'org','key','verified',id,scope,task);
 expect(out.research.sourceRoleRankings).toEqual(synthesis.callEvidence.sourceRoleRankings);expect(out.research.qualifications).toEqual(['Not buyer psychology']);expect(out.research).not.toHaveProperty('canonicalRanking');expect(out.projectionCoverage?.followupMode).toBe('focused_edit');
 if(!task.includes('video script'))expect(out.completedDraft).toBeUndefined();
});

it('does not load broad inventories for writing with an explicitly negated new-call filter',async()=>{
 const synthesis={callEvidence:{coverage:{selectedCalls:200},focusConcerns:[{count:30}],sourceRoleRankings:{closingBlockers:{roleDenominator:48}},canonicalRanking:{unrelated:Array(100).fill('large inventory')}},projectionCoverage:{version:2,basis:'saved_scoring_reports'}};
 const out=await readCompletedResearch(db({...row,result:{...row.result,synthesisEvidence:synthesis}}),'org','key','verified',id,scope,'Using that same saved Scoring analysis, write a 60-second public-facing video for home-care agency owners. This is the audience, not a new call filter.');
 expect(out.research).not.toHaveProperty('canonicalRanking');expect(out.research.sourceRoleRankings).toEqual(synthesis.callEvidence.sourceRoleRankings);expect(out.completedDraft).toBe('Verified draft');
});


it('reduces strict saved hook rewrite context while retaining permissions, source qualifications and same-point evidence',async()=>{const opening='A clear next step can make a difficult decision easier.',caveat='This is a planning exercise, not a guarantee of clients or revenue.';const deliverable=Array.from({length:10},(_,i)=>'## Script '+(i+1)+' — Title '+(i+1)+'\n\nThumbnail: Plan first\n\n'+[opening,caveat,...Array(8).fill('UNRELATED_BODY '+('Read the details carefully. '.repeat(20)))].join('\n\n')).join('\n\n');const roles={closingBlockers:{selectedDenominator:200,roleDenominator:48,groups:[{count:30}]}};const synthesis={callEvidence:{coverage:{selectedCalls:200},focusConcerns:[{count:30,evidence:[{chunkId:'authorized-ref',quote:'Source caveat retained.'}]}],qualifications:['Saved QA judgment, not proven buyer beliefs'],sourceRoleRankings:roles,statistics:{huge:'UNRELATED_STAT'.repeat(1000)},rankingSummary:{huge:'UNRELATED_RANK'.repeat(200)}},guidance:[{id:'guidance-ref',content:'Current eligibility must still be checked.'}],projectionCoverage:{version:2}};const out=await readCompletedResearch(db({...row,result:{...row.result,deliverable,synthesisEvidence:synthesis}}),'org','key','verified',id,scope,'Rewrite only the opening hook for script 10 in a warmer, conversational tone. Keep the same point, under 40 words. Return only the hook.');expect(out.completedDraft).toContain(opening);expect(out.completedDraft).toContain(caveat);expect(out.completedDraft).not.toContain('UNRELATED_BODY');expect(out.research.focusConcerns).toEqual(synthesis.callEvidence.focusConcerns);expect(out.research.sourceRoleRankings).toEqual(roles);expect(out.research.qualifications).toEqual(synthesis.callEvidence.qualifications);expect(out.guidance).toEqual(synthesis.guidance);expect(JSON.stringify(out)).not.toContain('UNRELATED_STAT');expect(out.scriptOpeningProjection?.omittedParagraphs).toBe(8);expect(out.copyEditConstraint).toContain('do not introduce new factual claims');expect(out.focusedScriptNumber).toBe(10);});


it('overlaps current grant and bounded owner-key job read but releases no evidence until grant resolves',async()=>{let authorize!:(value:string)=>void;const grant=new Promise<string>(resolve=>{authorize=resolve;});const database=db(row),read=vi.spyOn(database,'from');let released=false;const result=readCompletedResearch(database,'org','key',grant,id,scope).then(value=>{released=true;return value;});await Promise.resolve();expect(read).toHaveBeenCalledOnce();expect(released).toBe(false);authorize('verified');expect((await result).completedDraft).toBe('Verified draft');});
it('never releases preloaded snapshot when the concurrent current grant denies or actor differs',async()=>{let deny!:(reason:Error)=>void;const grant=new Promise<string>((_resolve,reject)=>{deny=reject;});const result=readCompletedResearch(db(row),'org','key',grant,id,scope);const rejection=expect(result).rejects.toThrow('denied');deny(Error('denied'));await rejection;await expect(readCompletedResearch(db(row),'org','key',Promise.resolve('another-actor'),id,scope)).rejects.toThrow('outside your current access');});
it('does not release a preloaded draft after request cancellation while waiting on current grants',async()=>{let authorize!:(value:string)=>void;const grant=new Promise<string>(resolve=>{authorize=resolve;}),controller=new AbortController();const result=readCompletedResearch(db(row),'org','key',grant,id,scope,undefined,controller.signal);const rejection=expect(result).rejects.toThrow();controller.abort(Error('cancelled'));authorize('verified');await rejection;});


it('uses latest same-script hook copy after current saved ownership checks and never restores the full job',async()=>{const deliverable=Array.from({length:13},(_,i)=>'## Script '+(i+1)+' — Title '+(i+1)+'\n\nOriginal opening.\n\nOriginal caveat.\n\nFULL_JOB_BODY_'+i).join('\n\n');const synthesis={callEvidence:{coverage:{complete:true},statistics:{unused:'UNRELATED_STATS'},qualifications:['Saved QA limitations retained']},projectionCoverage:{version:2}};const saved={...row,result:{...row.result,deliverable,synthesisEvidence:synthesis}},task='Rewrite only the opening hook of script 13 in a direct tone. Return only the hook.';const out=await readCompletedResearch(db(saved),'org','key','verified',id,scope,task,AbortSignal.timeout(1000),{number:13,task,copy:'Latest warmer hook with its caveat.'});expect(out.focusedScriptNumber).toBe(13);expect(out.continuedScriptNumber).toBe(13);expect(out.completedDraft).toContain('Latest warmer hook with its caveat.');expect(out.completedDraft).not.toContain('Original opening');expect(JSON.stringify(out)).not.toContain('FULL_JOB_BODY');expect(out.research).not.toHaveProperty('statistics');expect(out.research.qualifications).toEqual(['Saved QA limitations retained']);expect(out.copyEditConstraint).toContain('not the original');await expect(readCompletedResearch(db(saved),'org','key','wrong-owner',id,scope,task,AbortSignal.timeout(1000),{number:13,task,copy:'Latest hook.'})).rejects.toThrow();await expect(readCompletedResearch(db(saved),'org','key','verified',id,scope,task.replace('13','14'),AbortSignal.timeout(1000),{number:14,task,copy:'Missing script hook.'})).rejects.toThrow('unavailable');});
