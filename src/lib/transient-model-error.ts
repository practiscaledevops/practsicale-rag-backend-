/** Retry transient provider failures only; never auth, credit, budget or rate limits. */
export function transientModelError(error:unknown):boolean {
 if(!error||typeof error!=='object')return false;
 const e=error as {statusCode?:number;type?:string;code?:string;responseBody?:string};
 if([500,502,503,504,529].includes(e.statusCode??0))return true;
 if(e.type==='server_error'||e.type==='overloaded_error'||e.code==='internal_server_error')return true;
 if(e.responseBody){try{const body=JSON.parse(e.responseBody);return body.error?.type==='server_error'||body.error?.type==='overloaded_error';}catch{}}
 return false;
}
