import {CreditRecovery} from './credit-recovery';
import {currentConfigurationRead} from '@/lib/configuration-database';
import {z} from 'zod';
import {supabaseAdmin} from '@/lib/supabase';
import {inFlightRead} from '@/lib/connectors/inflight-read';
import {mergeSettings} from '@/lib/settings';
import {defaultPromptFor} from '@/lib/prompts';
import {withPromptContract} from '@/lib/prompt-contracts';
import {resolveSnapshotProviderKey} from '@/lib/secrets';
import {modelWithProviderKey,resolveModelId} from '@/lib/llm';
const schema=z.object({settings:z.object({data:z.unknown(),updated_at:z.string().nullable()}).nullable(),prompt:z.object({content:z.string()}).nullable(),credentials:z.record(z.string().nullable())});
/** One current service-only DB snapshot. No fulfilled settings/prompts or
 * credentials are cached; permissions are checked independently before entry. */
export async function loadChatSetup(orgId:string,effectiveTier?:string,signal:AbortSignal=new AbortController().signal,allowed:readonly string[]=[]){
 const requested=effectiveTier?resolveModelId(effectiveTier):null;
 const claude=allowed.includes('claude-sonnet-4-6'),sol=allowed.includes('gpt-6.1-sol');
 const providers=!claude&&requested&&!requested.startsWith('claude')?['openai']:['openai','anthropic'];
 const raw=await inFlightRead(JSON.stringify(['chat-setup',orgId,providers]),signal,async()=>{
  const args={p_org_id:orgId,p_use_case:'chat',p_providers:providers};
  // Keep retries inside the shared read. A hundred waiters must never
  // schedule a hundred recoveries, repeat generation, or reuse stale grants.
  const data=await currentConfigurationRead('current_chat_setup',args,
    attempt=>supabaseAdmin().rpc('current_chat_setup',args).abortSignal(attempt)
  ).catch(()=>{throw new Error('Current chat configuration unavailable');});
  return schema.parse(data);
 });
 if(Object.keys(raw.credentials).some(provider=>!providers.includes(provider)))throw new Error('Unexpected credential scope');
 const settings=mergeSettings(raw.settings?.data);
 const modelId=resolveModelId(effectiveTier??settings.generation.defaultTier);
 const openaiKey=resolveSnapshotProviderKey('openai',raw.credentials.openai),anthropicKey=providers.includes('anthropic')?resolveSnapshotProviderKey('anthropic',raw.credentials.anthropic):undefined;
 const primaryKey=modelId.startsWith('claude')?anthropicKey:openaiKey;
 const recovery=allowed.length?new CreditRecovery({
  ...(claude&&anthropicKey?{anthropic:()=>modelWithProviderKey('claude-sonnet-4-6',anthropicKey)}:{}),
  ...(sol&&openaiKey?{openai:()=>modelWithProviderKey('gpt-6.1-sol',openaiKey)}:{}),
 }):undefined;
 const resolvedModel=modelWithProviderKey(modelId,primaryKey,'writer');
 const resolvedVerifierModel=!openaiKey||allowed.length&&!sol
   ?modelWithProviderKey(modelId,primaryKey,'reviewer')
   :modelWithProviderKey('gpt-6.1-sol',openaiKey,'reviewer');
 return {settings,recovery,groundingPrompt:withPromptContract('chat',raw.prompt?.content?.trim()?raw.prompt.content:defaultPromptFor('chat')),resolvedModel,resolvedVerifierModel};
}
