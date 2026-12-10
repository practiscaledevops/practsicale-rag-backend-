import {expect,it} from 'vitest';
import {buildRepairUpdates,repairInput,validateRepairCandidates,type RepairCandidate} from '@/lib/scoring-embedding-repair';
const row:RepairCandidate={id:'row',data_source_id:'source',content:'Full source content',context:'Verified source context',model:'text-embedding-3-large',embedding_version:1,fingerprint:'a'.repeat(32)};
const vector=()=>Array(1024).fill(0.01);
it('embeds exact complete context and content and retains the database CAS fingerprint',()=>{
 expect(repairInput(row)).toBe('Verified source context\n\nFull source content');
 expect(repairInput({...row,context:null})).toBe(row.content);
 expect(buildRepairUpdates([row],[vector()])).toEqual([{id:'row',data_source_id:'source',fingerprint:row.fingerprint,embedding:vector()}]);
});
it('rejects missing, zero, malformed, nonfinite and partial vectors before any write',()=>{
 for(const vectors of [[],[null],[Array(1024).fill(0)],[Array(1023).fill(1)],[[Infinity,...Array(1023).fill(1)]],[[NaN,...Array(1023).fill(1)]]])expect(()=>buildRepairUpdates([row],vectors)).toThrow();
});
it('rejects another model/version, absent fingerprint and duplicate or unbounded batches before provider work',()=>{
 for(const rows of [[{...row,model:'other'}],[{...row,embedding_version:2}],[{...row,fingerprint:''}],[row,row],Array.from({length:101},(_,i)=>({...row,id:String(i)})),[]])expect(()=>validateRepairCandidates(rows)).toThrow();
});
