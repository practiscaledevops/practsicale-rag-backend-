/** Non-content frames keep a verified-answer stream alive while providers work. */
export function dataStreamHeartbeat(body:ReadableStream<Uint8Array>,signal?:AbortSignal,intervalMs=10000):ReadableStream<Uint8Array>{
 const reader=body.getReader(),frame=new TextEncoder().encode('2:[{"type":"heartbeat"}]\n');
 let closed=false,timer:ReturnType<typeof setInterval>|undefined,onAbort:(()=>void)|undefined;
 const cleanup=()=>{if(timer)clearInterval(timer);timer=undefined;if(onAbort)signal?.removeEventListener('abort',onAbort);};
 return new ReadableStream<Uint8Array>({
  start(controller){
   onAbort=()=>{if(closed)return;closed=true;cleanup();controller.error(signal?.reason??new Error('Request aborted'));void reader.cancel(signal?.reason).catch(()=>{});};
   signal?.addEventListener('abort',onAbort,{once:true});
   if(signal?.aborted){onAbort();return;}
   timer=setInterval(()=>{if(!closed)controller.enqueue(frame);},intervalMs);
   void(async()=>{try{while(!closed){const next=await reader.read();if(closed)break;if(next.done){closed=true;cleanup();controller.close();break;}controller.enqueue(next.value);}}catch(error){if(!closed){closed=true;cleanup();controller.error(error);}}finally{cleanup();reader.releaseLock();}})();
  },
  cancel(reason){closed=true;cleanup();return reader.cancel(reason);},
 });
}
