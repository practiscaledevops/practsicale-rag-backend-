import {describe,it,expect} from 'vitest';
import {conversationWork} from '@/lib/conversation-work';

describe('conversation and company evidence',()=>{
 const history = [{role:'user',content:'Brainstorm three names for a fictional cafe'}, {role:'assistant',content:'1. A\n2. Night Coffee\n3. C'}];
 it('can use a proposal without treating a name as a missing company fact',()=>{
   expect(conversationWork(history[0].content,[])).toEqual({general:true,draft:''});
   const next=conversationWork('Use the second name. Write a friendly invitation',history);
   expect(next.general).toBe(true);
   expect(next.draft).toContain('Night Coffee');
   expect(conversationWork('Ab isi invitation ko Roman Urdu mein likho',history).general).toBe(true);
 });
 it.each(['How much revenue did we close?', 'Write based on our calls', 'Write using GRO-001', 'Draft an email with actual client quotes','Write the latest payroll report','Use the second consultant from scoring','Write a caption for PractiScale'])('keeps records on the source path for %s',q=>{
   expect(conversationWork(q,history).general).toBe(false);
 });
 it('does not lose a cited source on a short edit',()=>{
   const next=conversationWork('Make this shorter',[...history,{role:'assistant',content:'Claim [abc01234]'}]);
   expect(next.general).toBe(false);
   expect(next.draft).toContain('abc01234');
 });
 it('keeps history out of new factual questions and limits draft size',()=>{
   expect(conversationWork('Who performed best?',history).draft).toBe('');
   expect(conversationWork('Rewrite it',[...history,{role:'assistant',content:'A'.repeat(60000)}]).draft.length).toBeLessThan(4200);
 });
});
