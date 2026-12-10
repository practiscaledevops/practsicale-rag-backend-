export class ConfigurationUnavailableError extends Error {readonly code='CONFIGURATION_UNAVAILABLE';constructor(){super('Current configuration is temporarily unavailable');this.name='ConfigurationUnavailableError';}}
/** Hard completion deadline even when a query implementation ignores abort. */
export async function configurationRead<T>(milliseconds:number,work:(signal:AbortSignal)=>PromiseLike<T>):Promise<T>{
 const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
 const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{const error=new DOMException('Configuration lookup deadline','TimeoutError');controller.abort(error);reject(error);},milliseconds);});
 try{return await Promise.race([Promise.resolve().then(()=>work(controller.signal)),deadline]);}finally{clearTimeout(timer);}
}
