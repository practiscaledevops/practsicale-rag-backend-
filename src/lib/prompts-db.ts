import {currentConfigurationRead} from '@/lib/configuration-database';
import {inFlightRead} from '@/lib/connectors/inflight-read';
import {withPromptContract} from '@/lib/prompt-contracts';
// Server-only: load the ACTIVE prompt for a use-case from the DB, falling back
// to the built-in default. This is what wires the Prompt Studio to the runtime —
// editing/activating a version here changes the pipeline's behaviour live.
//
// Kept separate from prompts.ts (which is client-safe) because it touches the
// service-role client.

import { supabaseAdmin } from "@/lib/supabase";
import { defaultPromptFor } from "@/lib/prompts";

/**
 * Return the active prompt content for (org, useCase). Falls back to the
 * built-in default only when no active version exists; unavailable reads stop the
 * pipeline never breaks because a prompt row is missing.
 */
async function readActivePrompt(orgId:string,useCase:string):Promise<string>{
 const data=await currentConfigurationRead<{content?:string}>('current_active_prompt',{p_org_id:orgId,p_use_case:useCase},signal=>supabaseAdmin().from('prompts').select('content').eq('org_id',orgId).eq('use_case',useCase).eq('is_active',true).order('version',{ascending:false}).limit(1).abortSignal(signal).maybeSingle());
 const content=data?.content;return withPromptContract(useCase,content?.trim()?content:defaultPromptFor(useCase));
}

/**
 * Load several active prompts at once (one query). Returns a map keyed by
 * use_case; any missing use-case falls back to its built-in default.
 */
export async function getActivePrompts(orgId:string,useCases:string[]):Promise<Record<string,string>>{
 const out:Record<string,string>={};for(const uc of useCases)out[uc]=defaultPromptFor(uc);
 if(!useCases.length)return out;
 const data=await currentConfigurationRead<{use_case:string;content:string;version:number}[]>('current_active_prompts',{p_org_id:orgId,p_use_cases:useCases},signal=>supabaseAdmin().from('prompts').select('use_case, content, version').eq('org_id',orgId).eq('is_active',true).in('use_case',useCases).order('version',{ascending:false}).abortSignal(signal));
 for(const row of data??[])if(row.content?.trim()&&out[row.use_case]===defaultPromptFor(row.use_case))out[row.use_case]=row.content;
 return Object.fromEntries(Object.entries(out).map(([useCase,content])=>[useCase,withPromptContract(useCase,content)]));
}

/** New reads after settlement still consult the active Prompt Studio version. */
export function getActivePrompt(orgId:string,useCase:string):Promise<string>{return inFlightRead(JSON.stringify(['prompt',orgId,useCase]),new AbortController().signal,()=>readActivePrompt(orgId,useCase));}
