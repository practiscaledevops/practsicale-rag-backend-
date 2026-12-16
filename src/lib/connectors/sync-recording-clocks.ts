import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { validCallDate } from '@/lib/call-dates';
import { type CallRecord } from './scoring-call-time';
import { RECORDING_CLOCK_POLICY, recordingSourceFingerprint, validIndexedRecording } from './recording-clock-cache';

// This endpoint is the existing authenticated Scoring feed. Its clock queue
// advances separately from report.updated_at. Never forward credentials to
// another origin and never download a report body on this maintenance path.
const ENDPOINT = 'https://scoring.practicescalingsystems.com/api/public/reports';
const instant = z.string().datetime({offset:true}).refine(s=>!!validCallDate(s.slice(0,10)) && Number.isFinite(Date.parse(s)));
const fact = z.object({
  report_id:z.string().uuid(), status:z.literal('verified'), started_at:instant,
  recording_url:z.string().regex(/^https:\/\/fathom\.video\/(?:share\/[A-Za-z0-9_-]+|calls\/[1-9]\d*)$/),
  recording_id:z.string().regex(/^[1-9]\d*$/), checked_at:instant, source_updated_at:instant,
}).strict();
const pageSchema = z.object({ok:z.literal(true),recording_times_version:z.literal(1),data:z.array(fact).max(500)});
type Fact = z.infer<typeof fact>;
type Source = {id:string;org_id:string;endpoint_url:string;auth_secret_ref:string;auth_type:string};
type Document = {id:string;metadata:Record<string,unknown>};

// Date.parse alone would conflate two PostgreSQL edits in one millisecond.
const revisionKey=(value:string)=>Date.parse(value)+'/'+((value.match(/\.(\d+)/)?.[1]??'').padEnd(6,'0').slice(3));
export function clockForDocument(row:CallRecord, raw:unknown) {
  const result=fact.safeParse(raw);
  if(!result.success) return null;
  const f=result.data, rev=row.metadata.source_updated_at;
  if(row.metadata.source_record_id!==f.report_id || typeof rev!=='string'|| !instant.safeParse(rev).success ||
    revisionKey(rev)!==revisionKey(f.source_updated_at) || Date.parse(f.started_at)>Date.parse(f.checked_at)+60_000 ||
    Date.parse(f.checked_at)>Date.now()+60_000) return null;
  const value={url:f.recording_url,startedAt:f.started_at,recordingId:f.recording_id};
  if(!validIndexedRecording(row,value)) return null;
  return {document_id:row.document_id,source_fingerprint:recordingSourceFingerprint(row),policy_version:RECORDING_CLOCK_POLICY,
    recording_started_at:f.started_at,recording_url:f.recording_url,recording_id:f.recording_id,verified_at:f.checked_at};
}

async function readPage(url:URL,key:string,signal:AbortSignal){
  for(let attempt=0;;attempt++){
    let res:Response;
    try {
      res=await fetch(url,{headers:{'x-api-key':key},cache:'no-store',redirect:'error',
        signal:AbortSignal.any([signal,AbortSignal.timeout(20_000)])});
    } catch {
      signal.throwIfAborted();
      if(attempt===0)continue;
      throw Error('Scoring clock feed unavailable');
    }
    if(res.ok)return res;
    await res.body?.cancel().catch(()=>{});
    if(attempt===0&&[502,503,504].includes(res.status))continue;
    throw Error('Scoring clock feed returned '+res.status);
  }
}

async function readClocks(key:string,signal:AbortSignal,checkedSince?:string){
  const facts=new Map<string,Fact>();
  for(let offset=0;offset<100_000;offset+=500){
    const url=new URL(ENDPOINT);
    url.searchParams.set('recording_times_only','true');
    url.searchParams.set('limit','500');
    url.searchParams.set('offset',String(offset));
    if(checkedSince)url.searchParams.set('checked_since',checkedSince);
    const res=await readPage(url,key,signal);
    const page=pageSchema.safeParse(await res.json());
    if(!page.success)throw Error('Scoring clock feed schema unavailable');
    for(const f of page.data.data){
      if(facts.has(f.report_id))throw Error('Clock feed changed during paging');
      facts.set(f.report_id,f);
    }
    if(page.data.data.length<500)return facts;
  }
  throw Error('Clock feed exhausted its page limit');
}

export async function syncRecordingClocks(db:SupabaseClient,opts:{signal:AbortSignal;checkedSince?:string;dryRun?:boolean}){
  const {signal,checkedSince}=opts;
  const sources=await db.from('data_sources').select('id,org_id,endpoint_url,auth_type,auth_secret_ref')
    .eq('is_active',true).eq('kind','pull_http').eq('source_type','call_score').eq('endpoint_url',ENDPOINT).abortSignal(signal);
  if(sources.error)throw Error('Cannot check Scoring source access');
  const stats={sources:0,verified:0,matched:0,skipped:0,inserted:0};
  for(const source of (sources.data??[]) as Source[]){
    if(source.endpoint_url!==ENDPOINT||source.auth_type!=='api_key'||source.auth_secret_ref!=='SCORING_API_KEY')continue;
    const key=process.env.SCORING_API_KEY;
    if(!key)throw Error('Scoring connector is unavailable');
    const facts=await readClocks(key,signal,checkedSince);
    stats.sources++;stats.verified+=facts.size;
    if(!facts.size)continue;
    const ids=[...facts.keys()];
    const small=ids.length<=75;
    const seen=new Set<string>();
    let last:string|undefined;
    for(;;){
      signal.throwIfAborted();
      let q=db.from('documents').select('id,metadata').eq('org_id',source.org_id)
        .eq('data_source_id',source.id).eq('source_type','transcript');
      if(small)q=q.in('metadata->>source_record_id',ids);
      if(last)q=q.gt('id',last);
      const page=await q.order('id').limit(500).abortSignal(signal);
      if(page.error||!page.data)throw Error('Scoring document check failed');
      const batch=[];
      for(const doc of page.data as Document[]){
        const id=doc.metadata?.source_record_id;
        if(typeof id!=='string'||!facts.has(id))continue;
        if(seen.has(id))throw Error('Ambiguous transcript source identity');
        seen.add(id);
        const clock=clockForDocument({document_id:doc.id,metadata:doc.metadata},facts.get(id));
        if(clock)batch.push({...clock,org_id:source.org_id});
      }
      stats.matched+=batch.length;
      if(batch.length&&!opts.dryRun){
        const saved=await db.from('scoring_recording_times').upsert(batch,
          {onConflict:'org_id,document_id,source_fingerprint',ignoreDuplicates:true}).select('document_id').abortSignal(signal);
        if(saved.error)throw Error('Scoring clock insert failed');
        stats.inserted+=saved.data?.length??0;
      }
      if(page.data.length<500)break;
      const cursor=page.data.at(-1)?.id;
      if(!cursor||cursor===last)throw Error('Scoring document cursor stalled');
      last=cursor;
    }
  }
  stats.skipped=stats.verified-stats.matched;
  return stats;
}
