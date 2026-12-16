import {it,expect,vi} from 'vitest';
import {seriesSource,selectedSeriesSource} from '@/lib/jobs/series-source';
const id='e293fffa-232a-4531-b174-d5a5476779bb';
const query='From those same 30 calls, write 10 YouTube scripts of 7 minutes each.';
const history=[{role:'assistant',content:'old draft\n[Completed research job: '+id+']'},{role:'user',content:query},{role:'assistant',content:'This request runs in the saved background workflow.'}];
it('binds only explicit same-call series requests to previous research',()=>{
 expect(seriesSource(query,history)).toBe(id);
 expect(seriesSource('Write 10 YouTube scripts from these calls',history.slice(0,1))).toBe(id);
 for(const other of ['Write one script about these calls','Use the latest calls instead. Write 10 scripts.','From these calls, write 10 scripts using only high ticket calls','From those same calls, write 10 scripts based on new calls instead.'])expect(seriesSource(other,history.slice(0,1))).toBeUndefined();
 expect(seriesSource(query,[])).toBeUndefined();
});
it('requires current owner, exact thread and complete saved Scoring membership',async()=>{
 const owner={orgId:'org',keyId:'key',email:'email',userId:'user',conversationId:'thread'};
 const selectedCalls=Array.from({length:30},(_,index)=>({documentId:String(index),card:{}}));
 const params={scope:{sourceTypes:[],collectionIds:[],dataSourceIds:[]},selectedCalls,selectedCallCount:30};
 const db:any={from:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),abortSignal:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockResolvedValue({data:{params}})};
 const read=()=>selectedSeriesSource(db,id,owner,query,AbortSignal.timeout(1000));
 expect((await read()).calls).toEqual(selectedCalls);
 for(const value of [id,'org','completed','call_research','thread','user','key','email','saved_scoring'])expect(db.eq).toHaveBeenCalledWith(expect.any(String),value);
 db.maybeSingle.mockResolvedValueOnce({data:null});
 await expect(read()).rejects.toThrow();
 selectedCalls.pop();await expect(read()).rejects.toThrow();
});
