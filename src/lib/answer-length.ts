/** Global answer ceilings only. Per-item instructions stay with the writer. */
export function answerWordLimit(task:string):number|null {
 let limit:number|null=null;
 const matches=task.matchAll(/\b(under|fewer than|within|at most|no more than|max(?:imum)?(?: of)?)\s+(\d{1,4})\s+words?\b/gi);
 for(const m of matches){
  const prefix=task.slice(0,m.index).split(/[.!?;\n]/).at(-1)?.slice(-200)??'';
  const each=[...prefix.matchAll(/\b(?:each|every|per)\b/gi)].at(-1)?.index??-1;
  const whole=[...prefix.matchAll(/\b(?:entire|whole|complete|overall)\s+(?:answer|response|reply|output)\b|\b(?:answer|response|reply|output)\s+(?:overall|total)\b/gi)].at(-1)?.index??-1;
  const suffix=task.slice((m.index??0)+m[0].length);
  if((each>=0&&each>whole)||/^\s*(?:each\b|per\s+(?:hook|script|item|video|email|title|bullet|section|paragraph)\b)/i.test(suffix))continue;
  limit=Math.max(1,Number(m[2])-(/^(under|fewer than)$/i.test(m[1])?1:0));
 }
 return limit;
}
export const answerWords=(text:string)=>text.trim()?text.trim().split(/\s+/).length:0;
