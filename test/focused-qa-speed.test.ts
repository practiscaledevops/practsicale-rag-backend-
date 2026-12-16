import {it,expect} from 'vitest';
import {expandEvidenceCitations} from '@/lib/expand-evidence-citations';
import {projectScoringSections} from '@/lib/scoring-section-projection';
const ids=['1abc3def-aabb-4dde-8000-000000000000','1abc3def-aabb-4dde-8000-000000000001','aabbccdd-1234-4def-abcd-0123456789af'];
it('restores only a unique short citation and leaves invalid, ambiguous and linked labels intact',()=>{
 const text='[1abc3def] [aabbccdd] [00000000] [aabbccdd](url) ['+ids[2]+']';
 expect(expandEvidenceCitations(text,[...ids,ids[2]])).toBe('[1abc3def] ['+ids[2]+'] [00000000] [aabbccdd](url) ['+ids[2]+']');
});
const sections=['QA SUMMARY','BUYING SIGNALS OBSERVED','CALL CONTROL: 2/5','PHASE SCORECARD SUMMARY','MISSED OPPORTUNITIES','ALL FIXES','TOP 3 STRENGTHS','PHASE SCORECARD'].map((heading,i)=>({id:String(i),heading:'## '+heading,content:'An entire report section with a qualifier. '+i,hash:String(i)}));
it.each(['Pain points of my last 10 calls','High ticket concerns','Consolidated pain points'])('retains the complete buyer evidence for every supported report variation in %s',q=>{
 const p=projectScoringSections(Array.from({length:10},()=>({sections})),q);
 expect(p.coverage.selectedCalls).toBe(10);
 for(const row of p.included)expect(row).toEqual(sections.slice(0,5));
});
it.each(['Every pain point','Give all client pain points','Full scorecard','Audit concerns'])('keeps full coverage on explicit requests: %s',task=>{
 expect(projectScoringSections([{sections}],'List concerns',task).included[0]).toEqual(sections);
});
