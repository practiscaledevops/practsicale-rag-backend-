import {criticalDatabaseCall} from '@/lib/critical-database';
import {z} from 'zod';
import {supabaseAdmin} from '@/lib/supabase';
import {configurationRead} from '@/lib/configuration-read';
import {inFlightRead} from '@/lib/connectors/inflight-read';
import {mergeSettings} from '@/lib/settings';
import {defaultPromptFor} from '@/lib/prompts';
import {withPromptContract} from '@/lib/prompt-contracts';
import {resolveSnapshotProviderKey} from '@/lib/secrets';
import {modelWithProviderKey,resolveModelId} from '@/lib/llm';
const schema=z.object({settings:z.object({data:z.unknown(),updated_at:z.string().nullable()}).nullable(),prompt:z.object({content:z.string()}).nullable(),credentials:z.record(z.string().nullable())});
/** One current service-only DB snapshot. No fulfilled settings/prompts or
 * credentials are cached; permissions are checked independently before entry. */
export async function loadChatSetup(orgId:string,effectiveTier?:string,signal:AbortSignal=new AbortController().signal){
 const requested=effectiveTier?resolveModelId(effectiveTier):null;
 const providers=requested&&!requested.startsWith('claude')?['openai']:['openai','anthropic'];
 const raw=await inFlightRead(JSON.stringify(['chat-setup',orgId,providers]),signal,()=>configurationRead(8000,async signal=>{
  const args={p_org_id:orgId,p_use_case:'chat',p_providers:providers};
  const {data,error}=await criticalDatabaseCall('current_chat_setup',args,signal,()=>supabaseAdmin().rpc('current_chat_setup',args).abortSignal(signal));
  if(error)throw new Error('Current chat configuration unavailable');return schema.parse(data);
 }));
 if(Object.keys(raw.credentials).some(provider=>!providers.includes(provider)))throw new Error('Unexpected credential scope');
 const settings=mergeSettings(raw.settings?.data);
 const modelId=resolveModelId(effectiveTier??settings.generation.defaultTier);
 const openaiKey=resolveSnapshotProviderKey('openai',raw.credentials.openai),anthropicKey=providers.includes('anthropic')?resolveSnapshotProviderKey('anthropic',raw.credentials.anthropic):undefined;
 const resolvedModel=modelWithProviderKey(modelId,modelId.startsWith('claude')?anthropicKey:openaiKey);
 const resolvedVerifierModel=modelId==='gpt-6.1-sol'||!openaiKey?resolvedModel:modelWithProviderKey('gpt-6.1-sol',openaiKey);
 return {settings,groundingPrompt:withPromptContract('chat',raw.prompt?.content?.trim()?raw.prompt.content:defaultPromptFor('chat')),resolvedModel,resolvedVerifierModel};
}
