/** Stream large research reports rather than buffering a capped serverless response. */
export function jsonStreamResponse(value:unknown){
 const bytes=new TextEncoder().encode(JSON.stringify(value));let offset=0;
 return new Response(new ReadableStream<Uint8Array>({pull(controller){if(offset>=bytes.length){controller.close();return;}const end=Math.min(offset+65536,bytes.length);controller.enqueue(bytes.subarray(offset,end));offset=end;}}),{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
}
