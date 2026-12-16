import type {LanguageModelV1} from 'ai';
import {costUsd} from './pricing';

export type ProviderRole='writer'|'reviewer'|'helper';
type Models=Partial<Record<'anthropic'|'openai',()=>LanguageModelV1>>;
const providerOf=(id:string)=>id.startsWith('claude-')?'anthropic':'openai';
export function creditRefusal(error:unknown):boolean{
 if(!error||typeof error!=='object')return false;
 const e=error as {message?:unknown;responseBody?:unknown;code?:unknown;statusCode?:number;type?:string;error?:unknown;data?:{error?:unknown}};
 if(e.statusCode!=null&&![400,402,403,429].includes(e.statusCode))return false;
 const nested=(e.data?.error??e.error) as {code?:unknown;message?:unknown}|undefined;
 const details=[e.message,e.responseBody,e.code,nested?.code,nested?.message,typeof e.error==='string'?e.error:undefined].filter(s=>typeof s==='string').join(' ');
 return /\b(?:insufficient_quota|credit_balance_exhausted|insufficient_credits|no credits remaining|exceeded your current quota|credit balance is too low|insufficient credit balance|insufficient credits|out of API credits|billing_hard_limit_reached)\b/i.test(details);
}

// Owned by one authorized chat request. Never cache permissions, provider
// health or messages across accounts. A failed provider cannot be revisited.
export class CreditRecovery{
 private blocked=new Set<string>();
 private changes=new Map<ProviderRole,string>();
 adjustmentUsd=0;
 constructor(private readonly available:Models){}
 exhausted(id:string){return this.blocked.has(providerOf(id));}
 canSwitch(id:string){
  const other=providerOf(id)==='openai'?'anthropic':'openai';
  return !!this.available[other]&&!this.blocked.has(other);
 }
 alternate(id:string){
  const source=providerOf(id);
  this.blocked.add(source);
  const other=source==='openai'?'anthropic':'openai';
  if(this.blocked.has(other))return;
  const model=this.available[other]?.();
  if(model&&providerOf(model.modelId)===other)return model;
 }
 record(role:ProviderRole,id:string,used:string){
  this.changes.set(role,used);
  return (usage:{promptTokens:number;completionTokens:number})=>{
   if(role==='writer'&&Number.isFinite(usage.promptTokens)&&Number.isFinite(usage.completionTokens))
    this.adjustmentUsd+=costUsd(used,usage.promptTokens,usage.completionTokens)-costUsd(id,usage.promptTokens,usage.completionTokens);
  };
 }
 model(role:ProviderRole){return this.changes.get(role);}
 receipt():Record<string,Record<string,string>>{return this.changes.size?{providerFallback:{reason:'credits',...Object.fromEntries(this.changes)}}:{};}
}

type StreamResult=Awaited<ReturnType<LanguageModelV1['doStream']>>;
// Some providers signal a request rejection as an error frame inside a
// successful HTTP response. Hold only metadata until the first content event.
// Once content is returned we never join part of another model to that stream.
export async function checkStreamStart(result:StreamResult,signal?:AbortSignal):Promise<StreamResult>{
 const reader=result.stream.getReader();
 type Frame=Awaited<ReturnType<typeof reader.read>>['value'];
 const head:NonNullable<Frame>[]=[];
 const cancel=()=>{void reader.cancel(signal?.reason).catch(()=>{});};
 signal?.addEventListener('abort',cancel,{once:true});
 try{
  while(head.length<8){
   signal?.throwIfAborted();
   const {done,value}=await reader.read();
   signal?.throwIfAborted();
   if(done)break;
   if(value.type==='error'&&creditRefusal(value.error))throw value.error;
   head.push(value);
   if(value.type!=='response-metadata'&&!(value.type==='text-delta'&&!value.textDelta))break;
  }
 }catch(error){cancel();throw error;}
 finally{signal?.removeEventListener('abort',cancel);}
 return {...result,stream:new ReadableStream({
  start(controller){for(const frame of head)controller.enqueue(frame);},
  async pull(controller){const {done,value}=await reader.read();if(done)controller.close();else controller.enqueue(value);},
  cancel:reason=>reader.cancel(reason),
 })};
}
