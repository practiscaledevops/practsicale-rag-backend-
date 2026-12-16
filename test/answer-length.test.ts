import {it,expect} from 'vitest';
import {answerWordLimit,answerWords,spokenWordLimit,spokenLimitIssues} from '@/lib/answer-length';
it('honors strict and inclusive ceilings',()=>{expect(answerWordLimit('under 70 words')).toBe(69);expect(answerWordLimit('at most 140 words')).toBe(140);expect(answerWordLimit('a full report')).toBe(null);});
it('counts headings and citations as part of the delivered answer',()=>{expect(answerWords('Subject: Update\n\nHello team [Payroll]')).toBe(5);expect(answerWords(' ')).toBe(0);});

it('uses the latest explicit global cap in a scope-preserving follow-up',()=>{expect(answerWordLimit('Prior request: under 180 words. Follow-up requested: Under 80 words.')).toBe(79);expect(answerWordLimit('Under 20 words. Follow-up requested: For the same person and period, show totals under 180 words.')).toBe(179);});
it('keeps each-item constraints separate from the whole answer ceiling',()=>{expect(answerWordLimit('Write three hooks. Keep each hook under 20 words.')).toBeNull();expect(answerWordLimit('Write ten scripts, each under 500 words.')).toBeNull();expect(answerWordLimit('Write three hooks under 20 words per hook.')).toBeNull();expect(answerWordLimit('Keep each hook under 20 words. Entire answer under 100 words.')).toBe(99);expect(answerWordLimit('Entire answer under 100 words; each hook under 20 words.')).toBe(99);expect(answerWordLimit('Each hook under 20 words and entire answer under 100 words.')).toBe(99);});

it('honors compact word limits from real saved-research follow-ups without treating per-item caps as global',()=>{expect(answerWordLimit('Anonymize prospects. Under 180words.')).toBe(179);expect(answerWordLimit('Under180words')).toBe(179);expect(answerWordLimit('At most100words for that same audience.')).toBe(100);expect(answerWordLimit('Each hook under20words')).toBeNull();expect(answerWordLimit('understand 180words')).toBeNull();expect(answerWordLimit('Prior cap under180words. Follow-up requested: At most80words.')).toBe(80);});

it('keeps production notes outside a spoken-only word ceiling and enforces a simultaneous global ceiling',()=>{
 const q='Write a VSL. Keep the spoken part under 170 words. Include the required notes.';
 expect(answerWordLimit(q)).toBeNull();
 expect(spokenWordLimit(q)).toBe(169);
 expect(answerWordLimit(q+' Entire reply at most 500 words.')).toBe(500);
 expect(spokenWordLimit('Keep it under 120 words for the spoken script')).toBe(119);
 const reply='### Strategy\nThree options to cover\n### Spoken script\nHello there\n### Production notes\nMore words go here.';
 expect(spokenLimitIssues(reply,2)).toEqual([]);
 expect(spokenLimitIssues(reply,1)).toHaveLength(1);
 expect(spokenLimitIssues('Just some notes',2)).toHaveLength(1);
});
