export type GatewayOperation='resolve_chat_access_batch'|'reserve_provider_usage'|'claim_source_read'|'finish_source_read'|'source_flight'|'usage_finalize'|'current_chat_setup'|'provider_secret'|'hybrid_search_lane'|'current_settings'|'current_active_prompt'|'current_active_prompts'|'hybrid_search_scoped';
type Query={sql:string;values:unknown[]};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function operationQuery(op:unknown,a:Record<string,unknown>):Query|null{
 switch(op){
  case 'hybrid_search_scoped':{
   if(a.p_classes!==undefined||a.p_domains!==undefined||a.p_object_ids!==undefined)return null;
   const lane=operationQuery('hybrid_search_lane',{...a,p_classes:[],p_domains:[],p_object_ids:[]});if(!lane)return null;
   return {sql:'select coalesce(jsonb_agg(to_jsonb(r)-\'ordinality\' order by r.ordinality),\'[]\'::jsonb) as value from public.hybrid_search_scoped($1::uuid,$2::text,$3::extensions.vector,array(select jsonb_array_elements_text($4::text::jsonb)),array(select jsonb_array_elements_text($5::text::jsonb)::uuid),array(select jsonb_array_elements_text($6::text::jsonb)::uuid),$7::integer,$8::double precision,$9::double precision,$10::integer) with ordinality r',values:[...lane.values.slice(0,6),...lane.values.slice(9)]};
  }
  case 'current_settings':
   if(!uuid(a.p_org_id))return null;
   return {sql:'select jsonb_build_object(\'data\',data,\'updated_at\',updated_at) as value from public.app_settings where org_id=$1::uuid limit 1',values:[a.p_org_id]};
  case 'current_active_prompt':
   if(!uuid(a.p_org_id)||typeof a.p_use_case!=='string'||!/^[a-z][a-z0-9_]{0,79}$/.test(a.p_use_case))return null;
   return {sql:'select jsonb_build_object(\'content\',content) as value from public.prompts where org_id=$1::uuid and use_case=$2::text and is_active=true order by version desc limit 1',values:[a.p_org_id,a.p_use_case]};
  case 'current_active_prompts':
   if(!uuid(a.p_org_id)||!Array.isArray(a.p_use_cases)||a.p_use_cases.length<1||a.p_use_cases.length>64||!a.p_use_cases.every(v=>typeof v==='string'&&/^[a-z][a-z0-9_]{0,79}$/.test(v)))return null;
   return {sql:'select coalesce(jsonb_agg(to_jsonb(p) order by p.version desc),\'[]\'::jsonb) as value from (select use_case,content,version from public.prompts where org_id=$1::uuid and use_case=any(array(select jsonb_array_elements_text($2::text::jsonb))) and is_active=true order by version desc) p',values:[a.p_org_id,JSON.stringify(a.p_use_cases)]};
  case 'provider_secret':
   if(typeof a.p_provider!=='string'||!['openai','anthropic','cohere','exa'].includes(a.p_provider))return null;
   return {sql:'select jsonb_build_object(\'ciphertext\',ciphertext) as value from public.provider_secrets where provider=$1::text limit 1',values:[a.p_provider]};
  case 'hybrid_search_lane':{
   const strings=(v:unknown,max:number,itemMax:number)=>Array.isArray(v)&&v.length<=max&&v.every(item=>typeof item==='string'&&item.length<=itemMax);
   const ids=(v:unknown)=>Array.isArray(v)&&v.length<=10000&&v.every(uuid);
   const weight=(v:unknown)=>v===undefined||typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=100;
   if(!uuid(a.p_org_id)||typeof a.query_text!=='string'||a.query_text.length>24000||!Array.isArray(a.query_embedding)||a.query_embedding.length!==1024||!a.query_embedding.every(v=>typeof v==='number'&&Number.isFinite(v))||!strings(a.p_source_types,64,128)||!ids(a.p_data_source_ids)||!ids(a.p_collection_ids)||!strings(a.p_classes,64,128)||!strings(a.p_domains,128,256)||!ids(a.p_object_ids)||!Number.isSafeInteger(a.match_count)||Number(a.match_count)<1||Number(a.match_count)>200||!weight(a.full_text_weight)||!weight(a.semantic_weight)||(a.rrf_k!==undefined&&(!Number.isSafeInteger(a.rrf_k)||Number(a.rrf_k)<1||Number(a.rrf_k)>10000)))return null;
   return {sql:'select coalesce(jsonb_agg(to_jsonb(r) order by r.rrf_score desc),\'[]\'::jsonb) as value from public.hybrid_search_lane($1::uuid,$2::text,$3::extensions.vector,array(select jsonb_array_elements_text($4::text::jsonb)),array(select jsonb_array_elements_text($5::text::jsonb)::uuid),array(select jsonb_array_elements_text($6::text::jsonb)::uuid),array(select jsonb_array_elements_text($7::text::jsonb)),array(select jsonb_array_elements_text($8::text::jsonb)),array(select jsonb_array_elements_text($9::text::jsonb)::uuid),$10::integer,$11::double precision,$12::double precision,$13::integer) r',values:[a.p_org_id,a.query_text,JSON.stringify(a.query_embedding),JSON.stringify(a.p_source_types),JSON.stringify(a.p_data_source_ids),JSON.stringify(a.p_collection_ids),JSON.stringify(a.p_classes),JSON.stringify(a.p_domains),JSON.stringify(a.p_object_ids),a.match_count,a.full_text_weight??1,a.semantic_weight??1,a.rrf_k??50]};
  }
  case 'current_chat_setup':
   if(!uuid(a.p_org_id)||a.p_use_case!=='chat'||!Array.isArray(a.p_providers)||a.p_providers.length<1||a.p_providers.length>2||!a.p_providers.every(provider=>provider==='openai'||provider==='anthropic')||new Set(a.p_providers).size!==a.p_providers.length)return null;
   return {sql:'select public.current_chat_setup($1::uuid,$2::text,array(select jsonb_array_elements_text($3::text::jsonb))) as value',values:[a.p_org_id,a.p_use_case,JSON.stringify(a.p_providers)]};
  case 'resolve_chat_access_batch':
   if(typeof a.p_prefix!=='string'||a.p_prefix.length>80||!hash(a.p_hash)||!Array.isArray(a.p_request_ids)||!a.p_request_ids.length||a.p_request_ids.length>32||!a.p_request_ids.every(uuid)||new Set(a.p_request_ids).size!==a.p_request_ids.length)return null;
   return {sql:'select public.resolve_chat_access_batch($1::text,$2::text,array(select jsonb_array_elements_text($3::text::jsonb)::uuid)) as value',values:[a.p_prefix,a.p_hash,JSON.stringify(a.p_request_ids)]};
  case 'reserve_provider_usage':
   if(!uuid(a.p_id)||typeof a.p_provider!=='string'||a.p_provider.length>100||typeof a.p_model!=='string'||a.p_model.length>200||typeof a.p_reserved!=='number'||!Number.isFinite(a.p_reserved)||a.p_reserved<0||(a.p_cap!==null&&(typeof a.p_cap!=='number'||!Number.isFinite(a.p_cap)||a.p_cap<0)))return null;
   return {sql:'select public.reserve_provider_usage($1::uuid,$2::text,$3::text,$4::numeric,$5::numeric) as value',values:[a.p_id,a.p_provider,a.p_model,a.p_reserved,a.p_cap]};
  case 'claim_source_read':
   if(!uuid(a.p_id)||!hash(a.p_key))return null;
   return {sql:'select public.claim_source_read($1::text,$2::uuid) as value',values:[a.p_key,a.p_id]};
  case 'finish_source_read':
   if(!uuid(a.p_id)||!hash(a.p_key)||JSON.stringify(a.p_result??null).length>524288)return null;
   return {sql:'select public.finish_source_read($1::text,$2::uuid,$3::text::jsonb,$4::text) as value',values:[a.p_key,a.p_id,a.p_result==null?null:JSON.stringify(a.p_result),a.p_result==null?'source_unavailable':null]};
  case 'source_flight':
   if(!uuid(a.p_id)||!hash(a.p_key))return null;
   return {sql:'select jsonb_build_object(\'state\',state,\'result\',result) as value from public.source_read_flights where id=$1::uuid and read_key=$2::text and expires_at>clock_timestamp()',values:[a.p_id,a.p_key]};
  case 'usage_finalize':
   if(!uuid(a.p_id)||!Number.isSafeInteger(a.p_input)||Number(a.p_input)<0||!Number.isSafeInteger(a.p_output)||Number(a.p_output)<0||typeof a.p_cost!=='number'||!Number.isFinite(a.p_cost)||a.p_cost<0)return null;
   return {sql:'update public.provider_usage_ledger set input_tokens=$2::bigint,output_tokens=$3::bigint,estimated_usd=$4::numeric where id=$1::uuid returning true as value',values:[a.p_id,a.p_input,a.p_output,a.p_cost]};
  default:return null;
 }
}
async function sameSecret(provided:string,expected:string){
 if(!expected||provided.length>4096)return false;
 const bytes=new TextEncoder();const [a,b]=await Promise.all([crypto.subtle.digest('SHA-256',bytes.encode(provided)),crypto.subtle.digest('SHA-256',bytes.encode(expected))]);
 const left=new Uint8Array(a),right=new Uint8Array(b);let delta=0;for(let i=0;i<left.length;i++)delta|=left[i]^right[i];return delta===0;
}
export function createGatewayHandler(secret:string,execute:(query:Query)=>Promise<unknown>){
 return async(req:Request)=>{
  if(req.method!=='POST')return Response.json({error:'Method not allowed'},{status:405});
  const auth=req.headers.get('authorization')??'';
  if(!await sameSecret(auth.startsWith('Bearer ')?auth.slice(7):'',secret))return Response.json({error:'Server authentication required'},{status:401});
  try{
   const text=await req.text();if(text.length>1048576)return Response.json({error:'Request too large'},{status:413});
   const body=JSON.parse(text);if(!body||typeof body.args!=='object'||!body.args||Array.isArray(body.args))return Response.json({error:'Invalid operation'},{status:400});
   const query=operationQuery(body.operation,body.args);if(!query)return Response.json({error:'Invalid operation'},{status:400});
   const data=await execute(query);return Response.json({data,error:null},{headers:{'Cache-Control':'no-store'}});
  }catch(error){
   // Never return SQL parameters, database URLs, tokens or driver error text.
   const raw=(error as {code?:unknown})?.code;const code=typeof raw==='string'&&/^[A-Z0-9_]{1,30}$/.test(raw)?raw:'GATEWAY_UNAVAILABLE';console.warn('[brain-runtime]',code);return Response.json({data:null,error:{code,message:'Database operation temporarily unavailable'}},{status:503});
  }
 };
}
