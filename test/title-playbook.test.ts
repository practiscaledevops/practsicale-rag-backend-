import {createHash} from 'node:crypto';import {it,expect,vi} from 'vitest';
import {explicitPlaybookTitle,loadTitlePlaybook} from '@/lib/title-playbook';
const title='VSL Structure for Pre-Selling Prospects Before Sales Calls',query='From our '+title+' playbook, what should the opening do? Give two concrete points in under 70 words and cite the document.',scope={sourceTypes:['document'],dataSourceIds:[],collectionIds:[]};
function fixture(change:Record<string,any>={}){
 const markdown=change.body??'# Opening\nName the audience and its concern.',object:any={id:'object',org_id:'org',ref:'CON-011',name:title,intelligence_class:'playbook',domain:'marketing',status:'active',internal_validation:'unvalidated',effective_from:'2026-01-01',effective_until:null,document_id:'doc',compiled_markdown:markdown,version:1,...change};const hash=createHash('sha256').update(markdown).digest('hex'),doc={id:'doc',org_id:'org',object_id:'object',source_type:'document',data_source_id:null,content_hash:hash,updated_at:'stamp'},chunks:any[]=[{id:'parent',document_id:'doc',object_id:'object',source_type:'document',parent_id:null,content:markdown,metadata:{is_parent:true}},{id:'child',document_id:'doc',object_id:'object',source_type:'document',parent_id:'parent',content:'excerpt',metadata:{}},{id:'summary',document_id:'doc',object_id:'object',source_type:'document',parent_id:null,content:'Short summary',metadata:{is_summary:true}}];const reads:any[]=[];
 if(change.staleSection)chunks[0].content='Outdated';
 if(change.wrongVersion)chunks[0].metadata.object_version=2;
 const db={from(table:string){const filters:any[]=[];const q:any={select:()=>q,in:(...args:any[])=>{filters.push(args);return q;},eq:(...args:any[])=>{filters.push(args);return q;},ilike:(...args:any[])=>{filters.push(args);return q;},limit:()=>q,order:()=>q,maybeSingle:()=>q,abortSignal:()=>q,then(resolve:any,reject:any){reads.push({table,filters});const sections=change.orphan?[{...chunks[1],parent_id:'missing'}]:change.oversized?Array.from({length:201},()=>chunks[0]):chunks;const entry={...object,doc:{...doc,...(change.doc??{}),sections}};const data=change.duplicate?[entry,{...entry,id:'other'}]:[entry];return Promise.resolve({data,error:null}).then(resolve,reject);}};return q;}};
 return{db,reads};
}
it('recognizes the exact production title including Sales Calls and neutral quotation variants',()=>{expect(explicitPlaybookTitle(query)).toBe(title);expect(explicitPlaybookTitle('From our "'+title+'" playbook, explain its opening.')).toBe(title);expect(explicitPlaybookTitle('What should a sales call opening do?')).toBeNull();expect(explicitPlaybookTitle('From our Sales% Library playbook, give two points.')).toBeNull();expect(explicitPlaybookTitle(query+' Compare with Payroll revenue.')).toBeNull();});
it('loads only the current exact indexed source and original complete parent sections with citation IDs',async()=>{
 const f=fixture(),out=await loadTitlePlaybook(f.db as any,'org',query,scope);expect(out?.object.ref).toBe('CON-011');expect(out?.chunks.map(c=>c.id)).toEqual(['parent']);expect(out?.context).toContain('[parent]');expect(out?.context).toContain('Source teaching; not verified PractiScale results');expect(f.reads.every(r=>r.filters.some((p:any[])=>p[0]==='org_id'&&p[1]==='org'))).toBe(true);expect(f.reads).toHaveLength(1);expect(f.reads[0].filters).toContainEqual(['doc.sections.org_id','org']);
});
it.each([{duplicate:true},{staleSection:true},{wrongVersion:true},{status:'draft'},{internal_validation:'rejected'},{effective_from:'2999-01-01'},{doc:{content_hash:'stale'}},{doc:{data_source_id:'external-source'}},{doc:{object_id:'other'}},{orphan:true},{oversized:true},{doc:{id:'different-index'}}])('returns ordinary-pipeline fallback for ambiguous/ineligible/incomplete source %j',async change=>{const f=fixture(change);expect(await loadTitlePlaybook(f.db as any,'org',query,scope)).toBeNull();});
it.each([{sourceTypes:['transcript'],dataSourceIds:[],collectionIds:[]},{...scope,dataSourceIds:['restricted']},{...scope,collectionIds:['restricted']}])('does not use shortcut for narrowed or non-document source boundaries %j',async restricted=>{const f=fixture();expect(await loadTitlePlaybook(f.db as any,'org',query,restricted)).toBeNull();expect(f.reads).toEqual([]);});
it('leaves unrelated titles and financial mixed-source requests on normal retrieval without probing the index',async()=>{const f=fixture();expect(await loadTitlePlaybook(f.db as any,'org','Coach our team on discovery',scope)).toBeNull();expect(await loadTitlePlaybook(f.db as any,'org',query+' Compare Payroll earnings.',scope)).toBeNull();expect(f.reads).toEqual([]);});

it('opens only the uniquely named indexed document with the right source classification',async()=>{
 const q='Using the company document “'+title+'”, give a useful tip.';
 const db=()=>fixture({intelligence_class:'business_reality'}).db as any;
 const out=await loadTitlePlaybook(db(),'org',q,scope,true);
 expect(out?.chunks[0].documentDate).toBe('stamp');expect(out?.chunks[0].metadata.evidence_class).toBe('business_reality');
 expect(await loadTitlePlaybook(db(),'org',q,scope,false)).toBeNull();
 expect(await loadTitlePlaybook(db(),'org',q+' Compare with payroll.',scope,true)).toBeNull();
 expect(await loadTitlePlaybook(db(),'org',q,{...scope,collectionIds:['limit']},true)).toBeNull();
});

it('supports older redacted ISO dates only if the whole indexed digest and all sections still match',async()=>{
 const text='# Opening\nThe version dated 2026-09-09.';
 const stored=text.replace('2026-09-09','[PHONE]');
 const f=fixture({body:stored,compiled_markdown:text});
 const out=await loadTitlePlaybook(f.db as any,'org',query,scope);
 expect(out?.context).toContain('[PHONE]');expect(out?.context).not.toContain('2026-09-09');
 const changed=fixture({body:stored,compiled_markdown:text+' New instruction.'});
 expect(await loadTitlePlaybook(changed.db as any,'org',query,scope)).toBeNull();
});
