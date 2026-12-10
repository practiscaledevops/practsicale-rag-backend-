/** Global answer ceilings only. Per-item instructions stay with the writer. */
export function answerWordLimit(task:string):number|null {
 task=task.replace(/\b(answer|response|reply|output)(?=\d)/gi,'$1 ');
 let limit:number|null=null;
 const candidates:RegExpMatchArray[]=[];
 for(const m of task.matchAll(/\b(under|fewer than|less than|within|at most|no more than|max(?:imum)?(?: of)?)\s*(\d{1,4})\s*words?\b/gi))candidates.push(m);
 for(const m of task.matchAll(/\b(\d{1,4})\s*words?\s*(max(?:imum)?|at most|or (?:less|fewer))\b/gi)){
  const normalized=[m[0],m[2],m[1]] as RegExpMatchArray;normalized.index=m.index;candidates.push(normalized);
 }
 candidates.sort((a,b)=>(a.index??0)-(b.index??0));
 for(const m of candidates){
  const prefix=task.slice(0,m.index).split(/[.!?;\n]/).at(-1)?.slice(-200)??'';
  const each=[...prefix.matchAll(/\b(?:each|every|per)\b/gi)].at(-1)?.index??-1;
  const whole=[...prefix.matchAll(/\b(?:entire|whole|complete|overall)\s+(?:answer|response|reply|output)\b|\b(?:answer|response|reply|output)\s+(?:overall|total)\b/gi)].at(-1)?.index??-1;
  const suffix=task.slice((m.index??0)+m[0].length);
  if((each>=0&&each>whole)||/^\s*(?:each\b|per\s+(?:hook|script|item|video|email|title|bullet|section|paragraph)\b)/i.test(suffix))continue;
  limit=Math.max(1,Number(m[2])-(/^(under|fewer than|less than)$/i.test(m[1])?1:0));
 }
 return limit;
}
export const answerWords=(text:string)=>text.trim()?text.trim().split(/\s+/).length:0;
