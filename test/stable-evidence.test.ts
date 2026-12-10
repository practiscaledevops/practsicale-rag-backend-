import {it,expect} from 'vitest';
import {stableEvidenceJson} from '@/lib/jobs/stable-evidence';
it('preserves JSON values across recursive JSONB object-key reordering',()=>{
 const a={version:2,semantic:{catalog:[{label:'Risk',id:'one',members:['b','a']}],mapping:{b:'one',a:'one'}},missing:undefined};
 const b={semantic:{mapping:{a:'one',b:'one'},catalog:[{members:['b','a'],id:'one',label:'Risk'}]},version:2};
 expect(stableEvidenceJson(a)).toBe(stableEvidenceJson(b));
 expect(stableEvidenceJson({...b,version:3})).not.toBe(stableEvidenceJson(a));
 expect(stableEvidenceJson([1,2])).not.toBe(stableEvidenceJson([2,1]));
});
