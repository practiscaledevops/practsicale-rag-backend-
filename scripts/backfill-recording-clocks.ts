/**
 * Controlled recording-clock backfill. No LLM calls, source mutations or GHL.
 * npx tsx scripts/backfill-recording-clocks.ts --org UUID --checkpoint PATH
 * Optional --max-records 300 --concurrency 4 --restart (rescan unresolved rows).
 * Successful facts are immutable; unknown/error records stay unknown.
 */
import {readFileSync,writeFileSync,existsSync,renameSync} from 'node:fs';
import {resolve} from 'node:path';
import {createClient} from '@supabase/supabase-js';
import {z} from 'zod';
import type {CallRecord} from '../src/lib/connectors/scoring-call-time';

async function main(){
const args=process.argv.slice(2);
function option(name:string){const index=args.indexOf('--'+name);return index<0?undefined:args[index+1];}
const orgId=z.string().uuid().parse(option('org')),checkpoint=resolve(z.string().min(1).parse(option('checkpoint')));
const maxRecords=Number(option('max-records')??300),concurrency=Number(option('concurrency')??4);
if(!Number.isInteger(maxRecords)||maxRecords<1||maxRecords>10000||!Number.isInteger(concurrency)||concurrency<1||concurrency>8)throw Error('Use max-records 1–10000 and concurrency 1–8');
const stateSchema=z.object({version:z.literal(1),orgId:z.string().uuid(),afterId:z.string().uuid().nullable(),scanned:z.number().int().nonnegative(),verified:z.number().int().nonnegative(),unresolvedIds:z.array(z.string().uuid()),unresolvedFingerprints:z.record(z.string().uuid(),z.string().regex(/^[a-f0-9]{64}$/)).default({}),updatedAt:z.string(),pendingIds:z.array(z.string().uuid()).optional(),retryAfter:z.string().optional()});
let state:z.infer<typeof stateSchema>={version:1 as const,orgId,afterId:null as string|null,scanned:0,verified:0,unresolvedIds:[] as string[],unresolvedFingerprints:{},updatedAt:new Date().toISOString()};
if(existsSync(checkpoint)&&!args.includes('--restart')){state=stateSchema.parse(JSON.parse(readFileSync(checkpoint,'utf8')));if(state.orgId!==orgId)throw Error('Checkpoint belongs to another organization');}
const envFile=option('env-file')??'.env.local';if(existsSync(envFile))process.loadEnvFile(envFile);
const {warmRecordingClock}=await import('../src/lib/connectors/scoring-call-time');
const {preloadRecordingClocks,recordingSourceKey,recordingSourceFingerprint}=await import('../src/lib/connectors/recording-clock-cache');
const {recordedCallDate}=await import('../src/lib/call-dates');
let rpcRequests=0,blockedUntil=state.retryAfter?Date.parse(state.retryAfter):0,rateLimited=0;
const nativeFetch=globalThis.fetch;globalThis.fetch=async(input,init)=>{
 const url=typeof input==='string'?input:input instanceof URL?input.href:input.url;let isClock=false;try{isClock=new URL(url).hostname==='fathom.video';}catch{}
 if(isClock&&Date.now()<blockedUntil)throw Error('Recording source rate-limited');
 const response=await nativeFetch(input,init);if(isClock&&response.status===429){const raw=response.headers.get('retry-after'),seconds=raw?Number(raw):NaN;const until=Number.isFinite(seconds)?Date.now()+Math.max(0,seconds)*1000:raw&&Number.isFinite(Date.parse(raw))?Date.parse(raw):Date.now()+60000;blockedUntil=Math.max(Date.now()+1000,until);rateLimited++;}return response;
};
function save(){const temporary=checkpoint+'.tmp';writeFileSync(temporary,JSON.stringify(state,null,2));renameSync(temporary,checkpoint);}
const db=createClient(z.string().url().parse(process.env.NEXT_PUBLIC_SUPABASE_URL??process.env.SUPABASE_URL),z.string().min(20).parse(process.env.SUPABASE_SERVICE_ROLE_KEY),{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:async(input,init)=>{if(String(input).includes('/rpc/preload_scoring_recording_times'))rpcRequests++;return fetch(input,init);}}});
if(args.includes('--preload-proof')){
 const started=Date.now();const result=await db.from('documents').select('id,metadata').eq('org_id',orgId).eq('source_type','transcript').order('id').range(0,999).abortSignal(AbortSignal.timeout(15000));
 if(result.error)throw Error('Preload source page unavailable');const rows=(result.data??[]).map(row=>({document_id:row.id,metadata:row.metadata??{}}));const cache=new Map();const loaded=await preloadRecordingClocks(db,orgId,rows,cache,AbortSignal.timeout(30000));
 const proof={rows:rows.length,rpcRequests,loaded,elapsedMs:Date.now()-started,method:'Exact-key POST RPC in pages of at most 250. No source/model calls.'};writeFileSync(checkpoint+'.preload.json',JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));return;
}
if(args.includes('--latest-first')&&!state.pendingIds){
 if(state.scanned)throw Error('Use a separate checkpoint for latest-first priority');
 const snapshot:{id:string;metadata:Record<string,unknown>}[]=[];let complete=false;for(let offset=0;offset<20000;offset+=500){const result=await db.from('documents').select('id,metadata').eq('org_id',orgId).eq('source_type','transcript').order('id').range(offset,offset+499).abortSignal(AbortSignal.timeout(15000));if(result.error)throw Error('Latest priority snapshot unavailable');snapshot.push(...(result.data??[]));if((result.data??[]).length<500){complete=true;break;}}
 if(!complete)throw Error('Latest priority snapshot limit reached');
 state.pendingIds=snapshot.sort((a,b)=>(recordedCallDate(b.metadata)??'').localeCompare(recordedCallDate(a.metadata)??'')||String(b.metadata.source_created_at??'').localeCompare(String(a.metadata.source_created_at??''))||b.id.localeCompare(a.id)).map(row=>row.id);save();
}
const knownUnresolved=new Map<string,string>();const knownFile=option('known-unresolved');if(knownFile){const prior=z.object({orgId:z.string().uuid(),unresolvedFingerprints:z.record(z.string().uuid(),z.string().regex(/^[a-f0-9]{64}$/)).default({})}).passthrough().parse(JSON.parse(readFileSync(knownFile,'utf8')));if(prior.orgId!==orgId)throw Error('Unresolved history belongs to another organization');for(const [id,fingerprint] of Object.entries(prior.unresolvedFingerprints))knownUnresolved.set(id,fingerprint);}
let processed=0,complete=false,previouslyUnresolvedSkipped=0;
while(processed<maxRecords){
 if(blockedUntil>Date.now()){state.retryAfter=new Date(blockedUntil).toISOString();save();break;}
 const size=Math.min(100,maxRecords-processed);
 if(state.pendingIds&&state.pendingIds.length===0){complete=true;break;}
 let query=db.from('documents').select('id,metadata').eq('org_id',orgId).eq('source_type','transcript').order('id',{ascending:true}).limit(size);
 if(state.pendingIds)query=query.in('id',state.pendingIds.slice(0,size));else if(state.afterId)query=query.gt('id',state.afterId);
 const result=await query.abortSignal(AbortSignal.timeout(15000));if(result.error)throw Error('Document page unavailable; checkpoint retained');
 let rows:CallRecord[]=(result.data??[]).map(row=>({document_id:row.id,metadata:row.metadata??{}}));
 if(!rows.length){complete=true;break;}
 const cache=new Map();await preloadRecordingClocks(db,orgId,rows,cache,AbortSignal.timeout(15000));
 const outcomes=new Map<string,boolean>();
 for(let offset=0;offset<rows.length;offset+=concurrency){if(blockedUntil>Date.now())break;await Promise.all(rows.slice(offset,offset+concurrency).map(async row=>{
  if(cache.get(row.document_id)?.key===recordingSourceKey(row)&&cache.get(row.document_id)?.value){outcomes.set(row.document_id,true);return;}
  if(knownUnresolved.get(row.document_id)===recordingSourceFingerprint(row)){outcomes.set(row.document_id,false);previouslyUnresolvedSkipped++;return;}
  try{outcomes.set(row.document_id,await warmRecordingClock(db,orgId,row,AbortSignal.timeout(6000)));}catch{outcomes.set(row.document_id,false);}
 }));}
 rows=rows.filter(row=>outcomes.has(row.document_id));
 if(!rows.length){if(blockedUntil>Date.now()){state.retryAfter=new Date(blockedUntil).toISOString();save();}break;}
 for(const row of rows){state.scanned++;if(outcomes.get(row.document_id)){state.verified++;state.unresolvedIds=state.unresolvedIds.filter(id=>id!==row.document_id);delete state.unresolvedFingerprints[row.document_id];}else{if(!state.unresolvedIds.includes(row.document_id))state.unresolvedIds.push(row.document_id);state.unresolvedFingerprints[row.document_id]=recordingSourceFingerprint(row);}}
 if(state.pendingIds){const consumed=new Set(rows.map(row=>row.document_id));state.pendingIds=state.pendingIds.filter(id=>!consumed.has(id));}
 state.afterId=rows.at(-1)!.document_id;state.updatedAt=new Date().toISOString();processed+=rows.length;
 if(blockedUntil>Date.now())state.retryAfter=new Date(blockedUntil).toISOString();else delete state.retryAfter;save();
 console.log(JSON.stringify({phase:'clock-backfill',previouslyUnresolvedSkipped,processed,scanned:state.scanned,verified:state.verified,unresolved:state.unresolvedIds.length,checkpointSaved:true}));
 if(!state.pendingIds&&rows.length<size&&blockedUntil<=Date.now()){complete=true;break;}
}
console.log(JSON.stringify({complete,previouslyUnresolvedSkipped,rateLimited,retryAfter:state.retryAfter,remaining:state.pendingIds?.length,processed,scanned:state.scanned,verified:state.verified,unresolved:state.unresolvedIds.length,note:'Unknown clock records are excluded from verified-time rankings. Use --restart to retry unresolved records; cached successes do not refetch Fathom.'}));

}
main().catch(error=>{console.error('Recording clock backfill stopped: '+(error instanceof Error?error.name:'unknown')+'. Checkpoint retained; no unknown timestamp stored.');process.exitCode=1;});
