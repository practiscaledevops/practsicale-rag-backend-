import {it,expect} from 'vitest';
import {transformsSelectedAnswer} from '@/lib/call-selection-reference';
const chain=['Analyze the last 3 NEMT calls using saved Scoring reports. Give the main client concerns with evidence in under 100 words.','For these same calls, check Sales Payroll transcript coverage.','Coach the consultants on those same calls. Give two replacement questions and explain why, under 90 words.'];
const turns=(xs:string[])=>xs.map(content=>({role:'user',content}));
const script='Turn that into a 45-word video script for NEMT operators. No names, no unsupported promises. Just the script.';
it('supports multi-step signed call edits through an additive Payroll check',()=>{
 expect(transformsSelectedAnswer(script,turns([...chain,script]))).toBe(true);
 expect(transformsSelectedAnswer('Rewrite it as two LinkedIn posts',turns([...chain,script]))).toBe(true);
 expect(transformsSelectedAnswer('Isko roman urdu mein likho',turns([chain[0]]))).toBe(true);
});
it('does not inherit an old topic or let an assistant establish membership',()=>{
 for(const q of ['What is the attendance policy?','Get my payroll','Suggest new marketing topics'])expect(transformsSelectedAnswer(script,turns([...chain,q]))).toBe(false);
 expect(transformsSelectedAnswer(script,[{role:'assistant',content:chain[0]}])).toBe(false);
 expect(transformsSelectedAnswer('Turn that into a script using the latest 5 new calls',turns(chain))).toBe(false);
});
