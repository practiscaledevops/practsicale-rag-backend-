import {it,expect,vi} from 'vitest';
const m=vi.hoisted(()=>({reads:vi.fn(),value:'custom-v1'}));
vi.mock('@/lib/supabase',()=>({supabaseAdmin:()=>({from:(table:string)=>{const b:any={select:()=>b,eq:()=>b,abortSignal:()=>b,order:()=>b,limit:()=>b,maybeSingle:async()=>{m.reads(table);await new Promise(r=>setTimeout(r,10));return{data:table==='prompts'?{content:m.value}:table==='app_settings'?{data:{},updated_at:'current'}:null,error:null};}};return b;}})}));
import {getActivePrompt} from '@/lib/prompts-db';import {loadSettings} from '@/lib/settings';import {getProviderKey,bustProviderCache} from '@/lib/secrets';
it('coalesces 100 prompt/settings/key reads without retaining completed prompt snapshots or sharing mutable settings',async()=>{
 bustProviderCache('openai');const all=await Promise.all(Array.from({length:100},()=>Promise.all([getActivePrompt('org-a','chat'),loadSettings('org-a'),getProviderKey('openai')])));for(const table of ['prompts','app_settings','provider_secrets'])expect(m.reads.mock.calls.filter(c=>c[0]===table)).toHaveLength(1);
 all[0][1].settings.features.groundOrRefuse=false;expect(all[1][1].settings.features.groundOrRefuse).toBe(true);
 m.value='custom-v2';expect(await getActivePrompt('org-a','chat')).toContain('custom-v2');expect(m.reads.mock.calls.filter(c=>c[0]==='prompts')).toHaveLength(2);
 await getActivePrompt('org-b','chat');expect(m.reads.mock.calls.filter(c=>c[0]==='prompts')).toHaveLength(3);
});
