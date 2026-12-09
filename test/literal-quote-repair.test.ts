
import {it,expect} from 'vitest';
import {recoverLiteralQuote} from '@/lib/jobs/historical/quote-repair';
it('restores one bounded, unique source span rather than accepting a model-created spliced quote',()=>expect(recoverLiteralQuote('I need more clients ... I need referrals','I need more clients, and specifically, I need referrals.')).toBe('I need more clients, and specifically, I need referrals'));
it('does not accept paraphrases, fabricated fragments or ambiguous matches',()=>{expect(recoverLiteralQuote('I need sales ... I need referrals','I need more clients and I need referrals')).toBeNull();expect(recoverLiteralQuote('I need more clients ... I need referrals','I need more clients and I need referrals. I need more clients and I need referrals')).toBeNull();});
it('repairs reordered metadata fields only when every key and value exactly equals source JSON',()=>{expect(recoverLiteralQuote('"b":2,"a":1','{"a":1,"c":3,"b":2}',true)).toBe('{"a":1,"c":3,"b":2}');expect(recoverLiteralQuote('"a":9','{"a":1}',true)).toBeNull();expect(recoverLiteralQuote('"missing":1','{"a":1}',true)).toBeNull();});
it('never promotes a metadata-only reconstruction to transcript evidence',()=>expect(recoverLiteralQuote('"b":2,"a":1','{"a":1,"b":2}',false)).toBeNull());

import {retainLiteralEvidence,validateEvidence} from '@/lib/jobs/historical/schema';
it('retains a supported item beside a fabricated quotation while keeping the strict validator unchanged',()=>{
 const good={chunkId:'c',quote:'What is the total price?',timestamp:null,interpretation:'Asks about price',confidence:'high'};
 const bad={...good,quote:'You promised me ten patients.'};
 const value={clientStated:[good,bad],consultantReported:[],reasons:[],executionFailures:[],successfulBehaviors:[],reportingAccuracy:'unverifiable',reportingEvidence:[],qualification:'undetermined',willing:'undetermined',financiallyAble:'undetermined',paymentAttempt:'undetermined',offerVersion:null};
 const chunks=[{id:'c',content:good.quote,metadata:{}}];
 expect(()=>validateEvidence(value,chunks)).toThrow();const kept=retainLiteralEvidence(value,chunks);
 expect(kept.finding.clientStated).toEqual([good]);expect(kept.warnings[0]).toContain('1 unsupported');
});
