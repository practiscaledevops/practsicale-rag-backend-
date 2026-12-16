import {expect,it} from 'vitest';
import {concernBrief} from '@/lib/concern-brief';
it('preserves buyer wording and limitations and removes only explicitly hypothetical lines from the generation brief',()=>{
 const id='11111111-1111-4111-8111-111111111111';
 const card={date:'2026-12-15',startedAt:'2026-12-15T13:00:00Z',practice:'NEMT',consultant:'Consultant',prospect:'Buyer',outcome:'Not Closed',time:'18:00:00',score:null,band:null,duration:null};
 const chunk={id,document_id:'qa',metadata:{},parent_id:null,source_type:'call_score' as const,content:'- **Buyer said:** It depends on insurance.\n*Consultant should have asked:* Why no trips?\n- **Say this next time:** You have no clients.\n**Why it mattered:** No decision yet.'};
 const b=concernBrief({reports:[{reportId:'qa',callId:'c',metadata:{},selectedCall:card,sections:[{id,heading:'## MISSED OPPORTUNITIES'}]}],cards:[card],chunks:[chunk],zone:'Asia/Karachi',pinned:true,task:'Client concerns',projection:{},basis:'Saved QA'})!;
 expect(b.context).toContain('It depends on insurance.');expect(b.context).toContain('No decision yet.');
 expect(b.context).not.toContain('Why no trips?');expect(b.context).not.toContain('You have no clients.');
 expect(chunk.content).toContain('Why no trips?');expect(b.expand('[S1]')).toBe('['+id+']');
});
