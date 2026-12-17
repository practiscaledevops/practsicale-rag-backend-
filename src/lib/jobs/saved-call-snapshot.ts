import type {SupabaseClient} from '@supabase/supabase-js';
import {z} from 'zod';

export type SavedSnapshot=NonNullable<Awaited<ReturnType<typeof readSavedCallSnapshot>>>;
const doc=z.object({id:z.string().uuid(),data_source_id:z.string().uuid(),metadata:z.record(z.unknown())});
const shape=z.object({
 org:z.string().uuid(),
 docs:z.array(doc),
 reports:z.array(doc.extend({content_hash:z.string().nullable()})),
 chunks:z.array(z.object({id:z.string().uuid(),document_id:z.string().uuid(),parent_id:z.string().uuid().nullable(),content:z.string(),metadata:z.record(z.unknown())})),
});
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export async function readSavedCallSnapshot(db:SupabaseClient,org:string,ids:string[],signal:AbortSignal){
 signal.throwIfAborted();
 if(typeof db.rpc!=='function'||!uuid.test(org)||!ids.every(id=>uuid.test(id)))return null;
 if(!ids.length||ids.length>20||new Set(ids).size!==ids.length)throw Error('Invalid selected calls');
 const {data,error}=await db.rpc('read_saved_call_evidence',{p_org_id:org,p_call_ids:ids}).abortSignal(signal);
 // A rolling deployment may not have the new function yet. Permission failures,
 // timeouts and malformed responses must never fall through to another reader.
 if(error?.code==='PGRST202')return null;
 if(error)throw Error('Current Scoring report read unavailable');
 const batch=shape.parse(data);
 const sources=new Set(batch.docs.map(d=>d.data_source_id));
 const reportIds=new Set(batch.reports.map(r=>r.id));
 if(batch.org!==org||batch.docs.some(d=>!ids.includes(d.id))||
    new Set(batch.docs.map(d=>d.id)).size!==batch.docs.length||
    reportIds.size!==batch.reports.length||batch.reports.some(r=>!sources.has(r.data_source_id))||
    batch.chunks.some(c=>!reportIds.has(c.document_id))||new Set(batch.chunks.map(c=>c.id)).size!==batch.chunks.length)
   throw Error('Unexpected Scoring snapshot identities');
 return {org,docs:{data:batch.docs},candidates:{data:batch.reports},allowed:sources,chunks:batch.chunks};
}
