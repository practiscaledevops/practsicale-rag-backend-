import {createHash} from 'node:crypto';
import {databaseFetch} from '@/lib/database-transport';
import {inFlightRead} from './inflight-read';
import { z } from "zod";

const payroll = "https://zxifguiyvzrafrqskeyq.supabase.co";
/** Validates the actual chatbot session, then checks the source account each time.
 * Never accepts email, role or permissions supplied in the chat body. */
type Permission = "dashboard.view" | "pipeline.view" | "employees.view" | "teams.view" | "reporting.view" | "fines_bonuses.view" | "pay_rules.view" | "attendance.view";
class SourceAccessError extends Error {constructor(readonly code:string,denied=false){super(denied?'Source access denied':'Source access unavailable');this.name='SourceAccessError';}}
// Each caller still verifies the account and the requested permissions.
// Only identical HTTP reads in the same session overlap. No stored grants.
function sessionRead(session:string,target:string,headers:Record<string,string>,signal:AbortSignal,stage:string){
 const key=createHash('sha256').update(JSON.stringify([session,target,headers,stage])).digest('hex');
 return inFlightRead('session-read:'+key,signal,()=>readCurrent(target,headers,stage));
}
// A timed-out GET can be retried once within the caller's deadline. Denials,
 // invalid profiles and missing roles always fail closed without a retry.
async function readCurrent(target:string,headers:Record<string,string>,stage:string){
 const first=AbortSignal.timeout(8500);
 try{return await read(target,headers,first,stage);}
 catch(error){
  if(!first.aborted||error instanceof SourceAccessError)throw error;
  return read(target,headers,AbortSignal.timeout(10500),stage);
 }
}
async function read(target:string,headers:Record<string,string>,signal:AbortSignal,stage='source_read'){
 const response=await databaseFetch(target,{headers,signal,cache:'no-store',redirect:'error'});
 if(!response.ok)throw new SourceAccessError(stage+'_http_'+response.status);return response.json();
}
/** Identity only. Use solely when the source gateway rechecks its own permissions. */
async function verifiedSource(token:string|null,signal:AbortSignal){
 const url=process.env.CHATBOT_AUTH_URL,anon=process.env.CHATBOT_AUTH_PUBLISHABLE_KEY;
 if(!token)throw new SourceAccessError('source_token_missing');if(token.length>12000)throw new SourceAccessError('source_token_invalid');if(!url||!anon||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url))throw new SourceAccessError('source_auth_config');
 const deadline=AbortSignal.any([signal,AbortSignal.timeout(20000)]);
 const headers={apikey:anon,Authorization:'Bearer '+token};
 const user=z.object({id:z.string().uuid(),email:z.string().email(),email_confirmed_at:z.string().min(1)}).parse(await inFlightRead('source-user:'+createHash('sha256').update(JSON.stringify([url,anon,token])).digest('hex'),deadline,()=>readCurrent(url+'/auth/v1/user',headers,'source_user')));
 const aliases=z.record(z.string().uuid(),z.string().email()).parse(JSON.parse(process.env.SOURCE_ACCOUNT_ALIASES??'{}'));
 return {email:(aliases[user.id]??user.email).trim().toLowerCase(),user,headers,url};
}
async function activeProfile(identity:Awaited<ReturnType<typeof verifiedSource>>,deadline:AbortSignal,adminOnly=false,share=false){
 const {user,headers,url}=identity;
 const columns=adminOnly?'is_active,role':'is_active';
 const profileRead=share?sessionRead.bind(null,headers.Authorization):read;
 const [profile]=z.array(z.object({is_active:z.boolean(),role:z.string().optional()})).length(1).parse(await profileRead(url+'/rest/v1/profiles?select='+columns+'&id=eq.'+user.id,headers,deadline,'source_profile'));
 if(!profile.is_active)throw new SourceAccessError('source_profile_inactive',true);if(adminOnly&&profile.role!=='admin'&&profile.role!=='super_admin')throw new SourceAccessError('source_profile_role',true);
}
export async function requireSourceIdentity(token:string|null,signal:AbortSignal){
 const identity=await verifiedSource(token,signal);await activeProfile(identity,signal);return identity.email;
}
export async function requireSourcePermissionIdentity(token:string|null,permission:Permission|Permission[],signal:AbortSignal,options?:{adminOnly:boolean}):Promise<{email:string;userId:string}>{
 const key=process.env.PAYROLL_REPORTS_SERVER_KEY;if(!key)throw new SourceAccessError('payroll_key_missing');
 const deadline=AbortSignal.any([signal,AbortSignal.timeout(20000)]);
 const identity=await verifiedSource(token,deadline),sourceEmail=identity.email;
 const headers={apikey:key,...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{})};
 const query=new URLSearchParams({select:'role,role_id,active,admin_roles!admin_users_role_id_fkey(permissions)',email:'eq.'+sourceEmail,limit:'2'});
 const [,accountData]=await Promise.all([activeProfile(identity,deadline,options?.adminOnly,true),sessionRead(identity.headers.Authorization,payroll+'/rest/v1/admin_users?'+query,headers,deadline,'payroll_grants')]);
 const accounts=z.array(z.object({role:z.string().nullable(),role_id:z.string().uuid().nullable(),active:z.boolean(),admin_roles:z.object({permissions:z.array(z.string())}).nullable()})).length(1).parse(accountData);
 const account=accounts[0];if(!account.active)throw new SourceAccessError('payroll_account_inactive',true);
 if(account.role_id){
 const roles=z.array(z.object({permissions:z.array(z.string())})).length(1).parse(account.admin_roles?[account.admin_roles]:[]);
 if(roles[0].permissions.includes('*')||(Array.isArray(permission)?permission:[permission]).every(p=>roles[0].permissions.includes(p)))return {email:sourceEmail,userId:identity.user.id};
 }else if(account.role==='admin')return {email:sourceEmail,userId:identity.user.id};
 throw new SourceAccessError('payroll_permission_denied',true);
}

export async function requireSourcePermission(token:string|null,permission:Permission|Permission[],signal:AbortSignal,options?:{adminOnly:boolean}){
 return (await requireSourcePermissionIdentity(token,permission,signal,options)).email;
}

/** Background work uses only the source email verified and saved server-side at job creation. */
export async function requireWorkerSourcePermission(email:string,permission:Permission,signal:AbortSignal){
 const key=process.env.PAYROLL_REPORTS_SERVER_KEY;if(!key)throw new SourceAccessError('payroll_key_missing');
 const sourceEmail=z.string().email().parse(email).toLowerCase();
 const q=new URLSearchParams({select:'role,role_id,active,admin_roles!admin_users_role_id_fkey(permissions)',email:'eq.'+sourceEmail,limit:'2'});
 const accounts=z.array(z.object({role:z.string().nullable(),role_id:z.string().nullable(),active:z.boolean(),admin_roles:z.object({permissions:z.array(z.string())}).nullable()})).length(1).parse(await read(payroll+'/rest/v1/admin_users?'+q,{apikey:key,...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{})},signal));
 const a=accounts[0];if(!a.active||!(a.role_id?(a.admin_roles?.permissions.includes('*')||a.admin_roles?.permissions.includes(permission)):a.role==='admin'))throw Error('Source access denied');
}

/** One current grant snapshot per request, never reused by a later request.
 * Domain permission decisions remain separate, so a denied report does not
 * hide another authorized report. The source gateway also checks each read. */
export async function requireSourceReportGrants(token:string|null,signal:AbortSignal){
 const key=process.env.PAYROLL_REPORTS_SERVER_KEY;if(!key)throw new SourceAccessError('payroll_key_missing');
 const deadline=AbortSignal.any([signal,AbortSignal.timeout(20000)]);
 const identity=await verifiedSource(token,deadline);
 const query=new URLSearchParams({select:'role,role_id,active,admin_roles!admin_users_role_id_fkey(permissions)',email:'eq.'+identity.email,limit:'2'});
 const headers={apikey:key,...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{})};
 const [,data]=await Promise.all([activeProfile(identity,deadline,false,true),sessionRead(identity.headers.Authorization,payroll+'/rest/v1/admin_users?'+query,headers,deadline,'payroll_grants')]);
 const [account]=z.array(z.object({role:z.string().nullable(),role_id:z.string().uuid().nullable(),active:z.boolean(),admin_roles:z.object({permissions:z.array(z.string())}).nullable()})).length(1).parse(data);
 if(!account.active)throw Error('Source access denied');
 return {email:identity.email,permissions:account.role_id?(account.admin_roles?.permissions??[]):account.role==='admin'?['*']:[]};
}
