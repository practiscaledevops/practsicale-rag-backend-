import {resolveCallTaskContinuity} from '../src/lib/call-task-continuity';
import {it,expect} from 'vitest';
import {parseCallReviewFilter,resolveReviewFilterWithHistory,applyCallReviewFilter} from '../src/lib/call-review';
import {ticketSummary} from '../src/lib/call-filter-intent';
import {readRecordingRoster} from '../src/lib/connectors/latest-recording-snapshot';
const prompt='Analyze last 10 calls from low ticket & High Ticket calls from HomeCare niche, and take out the concerns for not closing';
const options={referenceDate:'2026-12-17',knownConsultants:['Kate Melody','Care','Mel']};
it('keeps the requested count across both tiers, with no stale person or CRM inference',()=>{
 const f=resolveReviewFilterWithHistory(prompt,[{role:'user',content:'Review the last 4 calls by Kate Melody'},{role:'assistant',content:'Done.'}],options);
 expect(f).toMatchObject({latest:true,latestCount:10,practiceType:'Home Care',ticketCategory:'both'});
 expect(f.consultants).toBeUndefined();
 expect(f.crmStatus).toBeUndefined();
 const same=resolveReviewFilterWithHistory('Write scripts using those calls',[{role:'user',content:prompt},{role:'assistant',content:'Concerns'}],options);
 expect(same).toMatchObject({latest:true,latestCount:10,practiceType:'Home Care',ticketCategory:'both'});
});
it.each(['HT/LT','LT & HT','high and low ticket','Low-Ticket or High Ticket'])('parses %s before the call noun',tiers=>{
 const f=parseCallReviewFilter('Analyze the last 10 '+tiers+' calls from AssistedLiving niche',options);
 expect(f).toMatchObject({latestCount:10,ticketCategory:'both',practiceType:'Assisted Living'});
 expect(f.consultants).toBeUndefined();
});
it('resolves short switches to both ticket categories without losing count and practice',()=>{
 const old=[{role:'user' as const,content:'Analyze the last 10 LT Home Care calls for concerns'},{role:'assistant' as const,content:'Concerns'}];
 const change=resolveCallTaskContinuity('HT & LT',old,{...options,timeZone:'Asia/Karachi'});
 expect(change?.filter).toMatchObject({latestCount:10,ticketCategory:'both',practiceType:'Home Care'});
});
it('preserves explicit consultant, ticket and outcome',()=>{
 expect(parseCallReviewFilter('Analyze last 10 not closed low ticket calls by Kate Melody from HomeCare')).toMatchObject({ticketCategory:'low_ticket',consultants:['Kate Melody'],crmStatus:'not_closed'});
});
it('uses the same classified-only union on the snapshot and query paths',async()=>{
 const f=parseCallReviewFilter(prompt);
 const rows=['low_ticket',null,'high_ticket','other'].map((ticket_category,i)=>({document_id:'00000000-0000-0000-0000-00000000000'+i,org_id:'org',metadata:{practice_type:'Home Care',ticket_category},clocks:[]}));
 const rpc=(_:string,args:any)=>{expect(args.p_filters.ticket_category).toBeNull();return {abortSignal:async()=>({data:{complete:true,rows}})}};
 const roster=await readRecordingRoster({rpc} as any,'org',f);
 expect(roster?.rows.map(r=>r.document_id)).toEqual([rows[0].document_id,rows[2].document_id]);
 let categories:string[]=[];
 const builder:any={eq:()=>builder,ilike:()=>builder,in:(key:string,values:string[])=>{expect(key).toBe('metadata->>ticket_category');categories=values;return builder}};
 applyCallReviewFilter(builder,'org',f,'Asia/Karachi');
 expect(categories).toEqual(['low_ticket','high_ticket']);
 expect(ticketSummary([{closingType:'Low Ticket'},{closingType:'High Ticket'},{closingType:'Low Ticket'}])).toBe('3 calls · 1 high ticket · 2 low ticket');
});
