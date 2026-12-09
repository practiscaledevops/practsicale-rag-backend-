import {getModel} from '@/lib/llm';
import {getProviderKey} from '@/lib/secrets';
type ResolvedModel=Awaited<ReturnType<typeof getModel>>;
/** One request-local verifier resolution. The user-selected writer is unchanged.
 * All configured writers share an independent factual-audit policy; source definitions do not vary with the selected writer.
 * An independently configured stronger judge checks identical evidence instead.
 * Anthropic-only installations retain their selected model; no new entitlement
 * or credential is assumed, and every failed verdict still withholds the answer. */
export async function resolveVerificationModel(selectedId:string,selectedModel:ResolvedModel):Promise<ResolvedModel>{
 if(selectedModel.modelId==='gpt-6.1-sol')return selectedModel;
 try{
  if(await getProviderKey('openai'))return await getModel('gpt-6.1-sol');
 }catch{/* Credential metadata unavailable: retain the existing configured judge. */}
 return selectedModel;
}
