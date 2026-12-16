import {inFlightRead} from '../connectors/inflight-read';
import {abortableModelWork,withModelRequest,currentModelRequestSignal} from '@/lib/model-runtime';
import {requireRunningJob} from './job-stop';
/** Current status only; no grants or source data are cached by this monitor. */
export async function withActiveProviderStop<T>(job:{id:string;org_id:string},work:()=>Promise<T>,options:{signal?:AbortSignal;check?:(signal:AbortSignal)=>Promise<void>;intervalMs?:number;readTimeoutMs?:number}={}):Promise<T>{
 const controller=new AbortController(),readController=new AbortController();
 const inherited=currentModelRequestSignal(); const signals=[controller.signal,...(options.signal?[options.signal]:[]),...(inherited?[inherited]:[])]; const signal=AbortSignal.any(signals);
 // Parallel script writers often poll the same job simultaneously. Only
 // share the outstanding status read. Each waiter keeps its own abort path.
 const statusReadMs=options.readTimeoutMs??8000;
 const check=options.check??((waiter:AbortSignal)=>inFlightRead(
  JSON.stringify(['job-status',job.org_id,job.id]),waiter,
  ()=>requireRunningJob(job,AbortSignal.timeout(statusReadMs))));
 const read=()=>{const deadline=AbortSignal.any([signal,readController.signal,AbortSignal.timeout(statusReadMs)]);return abortableModelWork(check(deadline),deadline);};
 let timer:ReturnType<typeof setTimeout>|undefined,disposed=false;
 const poll=async()=>{try{await read();}catch(error){if(!disposed)controller.abort(error);return;}if(!disposed)timer=setTimeout(()=>void poll(),options.intervalMs??2000);};
 try{signal.throwIfAborted();await read();signal.throwIfAborted();timer=setTimeout(()=>void poll(),options.intervalMs??2000);return await withModelRequest(signal,()=>abortableModelWork(Promise.resolve().then(()=>{signal.throwIfAborted();return work();}),signal));}
 finally{disposed=true;if(timer)clearTimeout(timer);readController.abort();}
}
