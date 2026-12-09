/** Retry transient provider failures only; never auth, credit, budget or rate limits. */
export function transientModelError(error:unknown):boolean {
 if(!error||typeof error!=='object')return false;
 const e=error as {statusCode?:number;type?:string;code?:string;responseBody?:string;name?:string};
 if(e.statusCode===429||e.statusCode===401||e.name==='AbortError'||e.name==='TimeoutError'||e.code==='insufficient_quota'||e.code==='credit_balance_exhausted')return false;
 if([500,502,503,504,529].includes(e.statusCode??0))return true;
 if(e.type==='server_error'||e.type==='overloaded_error'||e.type==='service_unavailable_error'||e.code==='server_is_overloaded'||e.code==='internal_server_error')return true;
 if(e.responseBody){try{const body=JSON.parse(e.responseBody);return body.error?.type==='server_error'||body.error?.type==='overloaded_error'||body.error?.type==='service_unavailable_error'||body.error?.code==='server_is_overloaded';}catch{}}
 return false;
}
