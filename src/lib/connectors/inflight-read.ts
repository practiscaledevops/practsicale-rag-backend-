const pending=new Map<string,Promise<unknown>>();
/** Share only currently running identical reads. No fulfilled data is retained.
 * Caller authorization runs before this helper; keys must include all source
 * identity/filter/credential dimensions. A cancelled waiter cannot cancel peers.
 * Per-process optimization only, not a distributed cache or capacity guarantee. */
export function inFlightRead<T>(key:string,signal:AbortSignal,work:()=>Promise<T>):Promise<T>{
 signal.throwIfAborted();
 let read=pending.get(key) as Promise<T>|undefined;
 if(!read){
  read=Promise.resolve().then(work);
  if(pending.size<128){
   pending.set(key,read);const current=read;
   void read.finally(()=>{if(pending.get(key)===current)pending.delete(key);}).catch(()=>{});
  }
 }
 return new Promise<T>((resolve,reject)=>{
  const cleanup=()=>signal.removeEventListener('abort',abort);
  const abort=()=>{cleanup();reject(signal.reason??new Error('Read cancelled'));};
  signal.addEventListener('abort',abort,{once:true});
  read!.then(value=>{cleanup();resolve(structuredClone(value));},error=>{cleanup();reject(error);});
  if(signal.aborted)abort();
 });
}
