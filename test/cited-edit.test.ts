import {afterEach,expect,it,vi} from 'vitest';
import {editReferences} from '@/lib/cited-edit';
import {previousShowRate,sealShowRate} from '@/lib/connectors/payroll-edit';
import type {LivePayrollReport} from '@/lib/connectors/payroll-live';
const id='372bdeb8-14d5-43a5-ac3a-9eb273dae0c8';
it('uses explicit edits of cited replies and leaves fresh questions to retrieval',()=>{
 const resolve=(content:string,citation=id)=>editReferences([{role:'assistant',content:'Advice ['+citation+']'},{role:'user',content}]);
 expect(resolve('Turn the same advice into a script.')).toEqual([id]);
 expect(resolve('Rewrite that.','draft')).toBeUndefined();
 for(const text of ['Make it shorter and compare the latest calls','Find a new document','Make it about the current payroll','Turn it into a report','Explain a different topic'])expect(resolve(text)).toBeUndefined();
});
afterEach(()=>{vi.unstubAllEnvs();vi.useRealTimers()});
it('only reuses a historical aggregate with matching grant, answer, time, user, scope, thread and dates',()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-17T08:00:00Z'));
 vi.stubEnv('PAYROLL_BRIDGE_KEY','test-only-key');
 const b={org:'abc',token:'session',email:'qa@example.invalid',keyId:'key',thread:'thread',answer:'Team A 12 reviewed show-ups of 20 elapsed meetings',scope:{},zone:'Asia/Karachi'};
 const plan={reports:['performance' as const],from:'2026-11-01',through:'2026-11-30'};
 const raw:LivePayrollReport={report:'performance',from:plan.from,through:plan.through,date_basis:'dashboard',fetched_at:new Date().toISOString(),source:'Sales Payroll',complete:true,warnings:[],data:{teams:[{label:'Team A',showed:12,happened:20,show_rate:0.6,other:'private'}],metric_definitions:{happened:'elapsed'},sales:['unrelated']}};
 const receipt=sealShowRate(raw,b)!;
 expect(receipt).toBeTruthy();
 const edit='Turn that into a message for the team leader. Keep the same November counts and percentage.';
 const read=(overrides={},text=edit,proof=receipt,dates=plan)=>previousShowRate(proof,{...b,...overrides},dates,text,'Team A show rate');
 expect(read()?.data).toMatchObject({teams:[{showed:12,happened:20}]});
 expect(JSON.stringify(read())).not.toMatch(/private|unrelated/);
 for(const field of Object.keys(b))expect(read({[field]:'changed'})).toBeUndefined();
 for(const extra of ['Refresh the data','Add closings','Compare the other team','Now for Team B','Check the latest figures'])expect(read({},edit+' '+extra)).toBeUndefined();
 expect(read({},edit,'bogus'+receipt)).toBeUndefined();
 expect(read({},edit,receipt,{...plan,from:'2026-11-03'})).toBeUndefined();
 expect(sealShowRate({...raw,through:'2026-12-17'},b)).toBeUndefined();
 vi.advanceTimersByTime(900001);
 expect(read()).toBeUndefined();
});

import {planCompanyRequest} from '@/lib/request-plan';
import {parseCallReviewFilter} from '@/lib/call-review';
it('resolves a specific latest selection referred to in the same request and ends names at sentence boundaries',()=>{
 const q="Using only saved Call Scoring reports for the latest 3 company-wide calls, give one concise coaching tip supported by those calls. List the calls by prospect. No assumptions about why someone didn't close. Under 140 words.";
 expect(planCompanyRequest(q)).toMatchObject({latestCount:3,clarification:undefined});
 expect(parseCallReviewFilter(q).consultants).toBeUndefined();
 expect(planCompanyRequest('Coach me on those calls').clarification).toBeTruthy();
 expect(parseCallReviewFilter('latest 3 calls by Kate Melody. No assumptions.').consultants).toEqual(['Kate Melody']);
});

import {requestedSelectionSize,continuesCallSelection,transformsSelectedAnswer} from '@/lib/call-selection-reference';
it('recognizes written counts and keeps follow-up edits on the selected calls',()=>{
 const next='Using those same three calls, turn the coaching point into a short role-play script. No names in the script. Under 85 words.';
 expect(continuesCallSelection(next)).toBe(true);
 expect(requestedSelectionSize(next)).toBe(3);
 expect(requestedSelectionSize('Those 4 calls in 50 words')).toBe(4);
 expect(requestedSelectionSize('Those calls in 50 words')).toBeUndefined();
 expect(transformsSelectedAnswer('Make that same script warmer. Keep its original point, maximum 45 words.',[{role:'user',content:next}])).toBe(true);
});
