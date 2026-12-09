
import {it,expect} from 'vitest';
import {recoverLiteralQuote} from '@/lib/jobs/historical/quote-repair';
it('restores one bounded, unique source span rather than accepting a model-created spliced quote',()=>expect(recoverLiteralQuote('I need more clients ... I need referrals','I need more clients, and specifically, I need referrals.')).toBe('I need more clients, and specifically, I need referrals'));
it('does not accept paraphrases, fabricated fragments or ambiguous matches',()=>{expect(recoverLiteralQuote('I need sales ... I need referrals','I need more clients and I need referrals')).toBeNull();expect(recoverLiteralQuote('I need more clients ... I need referrals','I need more clients and I need referrals. I need more clients and I need referrals')).toBeNull();});
it('repairs reordered metadata fields only when every key and value exactly equals source JSON',()=>{expect(recoverLiteralQuote('"b":2,"a":1','{"a":1,"c":3,"b":2}',true)).toBe('{"a":1,"c":3,"b":2}');expect(recoverLiteralQuote('"a":9','{"a":1}',true)).toBeNull();expect(recoverLiteralQuote('"missing":1','{"a":1}',true)).toBeNull();});
it('never promotes a metadata-only reconstruction to transcript evidence',()=>expect(recoverLiteralQuote('"b":2,"a":1','{"a":1,"b":2}',false)).toBeNull());
