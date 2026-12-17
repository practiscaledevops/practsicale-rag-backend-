import {it,expect} from 'vitest';
import {outlineScripts,objectionScope,clipPractice} from '@/lib/concern-follow-up';
const ids=[0,1].map(i=>'00000000-0000-0000-0000-00000000000'+i);
const reports=[{callId:'c',reportId:'r',metadata:{},selectedCall:{date:'2026-12-15'},sections:ids.map(id=>({id,heading:'Root cause'}))}];
const chunks=ids.map(id=>({id,document_id:'r',source_type:'call_score' as const,content:'Some evidence'}));
const list={role:'assistant',content:'- Timing: Buyer asked for time. ['+ids[0]+']\n- Trust: Buyer wants proof. ['+ids[1]+']'};
const brief='Now make the scripts on these concerns. following best copywriting frameworks.';
it('builds a current signed-report outline only when the whole previous list can be matched',()=>{
 expect(outlineScripts(brief,[list],reports,chunks)).toHaveLength(2);
 expect(outlineScripts(brief,[list],reports,chunks.slice(1))).toBeUndefined();
 expect(outlineScripts(brief,[list,{role:'assistant',content:'Unavailable'}],reports,chunks)).toBeUndefined();
 expect(outlineScripts(brief,[{...list,role:'user'}],reports,chunks)).toBeUndefined();
 for(const edit of ['Only the first two','three variations','2 minutes each','combine these','Top concerns','focus on funding'])
   expect(outlineScripts(brief+' '+edit,[list],reports,chunks)).toBeUndefined();
});
it('recognizes numbered Markdown headings while still checking every citation',()=>{
 const content='- **1. Funds / cash flow.** Buyer asked for time. ['+ids[0]+']\n- **2. Trust & timing.** Buyer wants proof. ['+ids[1]+']';
 expect(outlineScripts(brief,[{...list,content}],reports,chunks)?.[0]).toContain('Funds / cash flow (check current');
 expect(outlineScripts(brief,[{...list,content:content+' [11111111-1111-1111-1111-111111111111]'}],reports,chunks)).toBeUndefined();
});
it('uses the current signed practice, never a niche mentioned as a style reference',()=>{
 expect(clipPractice('Write scripts on these concerns of NEMT unclosed calls, like you wrote for Home Care.','NEMT')).toBe('NEMT');
 expect(clipPractice(brief,'Home Care')).toBe('Home Care');
 expect(clipPractice(brief)).toBeUndefined();
 expect(clipPractice(brief,'Home Health')).toBeUndefined();
 expect(clipPractice(brief+' Use only call notes.','NEMT')).toBeUndefined();
});
it('preserves full and explicitly specified frameworks',()=>{
 expect(objectionScope(brief,false)).toContain('worked example');
 expect(objectionScope(brief,true)).toBe('');
 expect(objectionScope(brief+' Full VSL',false)).toBe('');
});
