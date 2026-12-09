import {getModel} from '@/lib/llm';
import {getProviderKey} from '@/lib/secrets';
type ResolvedModel=Awaited<ReturnType<typeof getModel>>;
/** One request-local verifier resolution. The user-selected writer is unchanged.
 * Live QA found these three writers rejecting supported arithmetic or advice when judging their own draft.
 * An independently configured stronger judge checks identical evidence instead.
 * Anthropic-only installations retain their selected model; no new entitlement
 * or credential is assumed, and every failed verdict still withholds the answer. */
export async function resolveVerificationModel(selectedId:string,selectedModel:ResolvedModel):Promise<ResolvedModel>{
 if(!['claude-haiku-4-5','gpt-4o-mini','gpt-4o'].includes(selectedId))return selectedModel;
 try{
  if(await getProviderKey('openai'))return await getModel('gpt-6.1-sol');
 }catch{/* Credential metadata unavailable: retain the existing configured judge. */}
 return selectedModel;
}
