import {it,expect} from 'vitest';
import {researchEvidence} from '@/lib/jobs/research-evidence';
import type {CallAnalysis} from '@/lib/jobs/historical/report';
import type {SegmentResult} from '@/lib/jobs/historical/schema';
const empty:SegmentResult={clientStated:[],consultantReported:[],reasons:[],executionFailures:[],successfulBehaviors:[],reportingAccuracy:'unverifiable',reportingEvidence:[],qualification:'undetermined',willing:'undetermined',financiallyAble:'undetermined',paymentAttempt:'undetermined',offerVersion:null};
const reason=(name='Price concern')=>({category:'Price',reason:name,quote:'What is the total price?',chunkId:'source:0',timestamp:null,interpretation:'The client asks about the total price.',confidence:'high' as const,primary:false,party:'prospect' as const,preventability:'undetermined' as const,action:'Explain the scope.'});
const call=(id:string,outcome='CLOSED',name='Kate',reasons=[reason()]):CallAnalysis=>({documentId:id,card:{date:'2026-12-01',time:null,consultant:name,prospect:'PRIVATE CLIENT NAME',practice:'Home Care',score:60,band:'Needs Coaching',outcome:'Closed',originalOutcome:outcome,closingType:'Low Ticket',duration:30},metadata:{},segments:[{index:0,finding:{...empty,reasons}},{index:1,finding:{...empty,reasons}}],segmentCount:2,missingTranscript:false,fingerprint:id});
it('retains server-calculated statistics, original-outcome comparisons and consultant call metadata',()=>{
 const result=researchEvidence([call('a'),call('b','FOLLOW_UP','David')],['a','b']);
 expect(result.context.statistics.department).toMatchObject({eligibleCalls:2,closedCalls:1,pendingFollowUps:1});
 expect(result.context.statistics.consultants.map(row=>row.label)).toEqual(['David','Kate']);
 expect(result.context.comparisons.closedCallIds).toEqual(['a']);
 expect(result.context.concernGroups[0]).toMatchObject({count:2,closedCallIds:['a'],pendingCallIds:['b'],nonClosedCallIds:['b']});
 expect(result.context.callMetadata[1]).toMatchObject({consultant:'David',originalOutcome:'FOLLOW_UP',currentCrmStatus:'Closed'});
 expect(JSON.stringify(result.context.callMetadata)).not.toContain('PRIVATE CLIENT NAME');
});
it('does not merge distinct reasons merely because their category is the same',()=>{
 const result=researchEvidence([call('a','CLOSED','Kate',[reason('Budget not available'),reason('Scope is unclear')])],['a']);
 expect(result.context.concernGroups).toHaveLength(2);
 expect(result.context.concernGroups.map(row=>row.reason)).toEqual(['Budget not available','Scope is unclear']);
 expect(result.context.concernGroups.every(row=>row.count===1)).toBe(true);
});
it('retains rare groups beyond the former top-30 limit without losing counts',()=>{
 const calls=Array.from({length:55},(_,i)=>call('c'+i,'NOT_CLOSED','Kate',[reason('Concern '+i)]));
 const result=researchEvidence(calls,calls.map(c=>c.documentId));
 expect(result.context.concernGroups).toHaveLength(55);
 expect(result.context.omittedGroups).toBe(0);
 expect(result.context.concernGroups.every(row=>row.count===1&&row.denominator===55)).toBe(true);
 expect(result.context.evidenceCoverage.quoteCharacters).toBeLessThanOrEqual(36000);
});
it('bounds quotes separately from the full inventory and excludes incomplete calls',()=>{
 const calls=Array.from({length:120},(_,i)=>call('c'+i,'NOT_CLOSED','Kate',[{...reason('Concern '+i),quote:'Evidence '.repeat(180)}]));
 calls.push({...call('partial'),segments:[{index:0,error:'provider interrupted'}]});
 const result=researchEvidence(calls,calls.map(c=>c.documentId));
 expect(result.context.coverage.complete).toBe(false);
 expect(result.context.concernGroups).toHaveLength(120);
 expect(result.context.evidenceCoverage.representativeQuotes).toBeLessThanOrEqual(96);
 expect(result.context.evidenceCoverage.quoteCharacters).toBeLessThanOrEqual(36000);
 expect(result.context.callMetadata).toHaveLength(120);
 expect(result.context.statistics.department.denominator).toBe(120);
});
it('includes execution recommendations with once-per-call counts rather than duplicated segments',()=>{
 const c=call('a','NOT_CLOSED');for(const segment of c.segments)segment.finding!.executionFailures=[reason('Did not explain scope')];
 const result=researchEvidence([c],['a']);
 expect(result.context.executionInventory).toEqual([{category:'Price',reason:'Did not explain scope',count:1,callIds:['a'],consultants:['Kate'],proposedActions:['Explain the scope.']}]);
});
it('does not compare different categories solely because they share a reason string',()=>{
 const closed=call('closed'),pending=call('pending','FOLLOW_UP','David',[{...reason(),category:'Different category'}]);
 const result=researchEvidence([closed,pending],['closed','pending']);
 expect(result.context.comparisons.sharedReasons).toHaveLength(1);
 expect(result.context.comparisons.sharedReasons[0]).toMatchObject({category:'Different category',closedCallIds:[],closedCount:0,nonClosedCount:1});
});

