import {supabaseAdmin} from '@/lib/supabase';
import type {ManifestConnector} from '@/lib/capability-manifest';
/** One current org/key-scoped relationship read. No connector secrets, no
 * fulfilled grant cache; a failure can only omit connector capabilities. */
export async function grantedManifestConnectors(orgId:string,keyId:string,signal?:AbortSignal,db=supabaseAdmin()):Promise<ManifestConnector[]>{
 const deadline=AbortSignal.any([AbortSignal.timeout(2500),...(signal?[signal]:[])]);
 try{
  const {data,error}=await db.from('connector_grants')
   .select('connector:connectors!inner(id,org_id,slug,name,kind,is_active)')
   .eq('org_id',orgId).eq('api_key_id',keyId).eq('connector.org_id',orgId).abortSignal(deadline);
  if(error||!Array.isArray(data))return[];
  const out:ManifestConnector[]=[];
  for(const grant of data){
   const rows=Array.isArray(grant.connector)?grant.connector:[grant.connector];
   for(const row of rows)if(row&&row.org_id===orgId&&row.is_active!==false&&typeof row.id==='string')
    out.push({slug:row.slug||row.id,name:row.name??'',kind:row.kind??'http_api'});
  }
  return [...new Map(out.map(c=>[c.slug,c])).values()];
 }catch{return[];}
}
