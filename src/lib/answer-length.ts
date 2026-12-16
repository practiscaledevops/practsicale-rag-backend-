/** Global answer ceilings only. Per-item instructions stay with the writer. */
export const answerWordLimit=(task:string)=>sectionLimit(task,false);
export const spokenWordLimit=(task:string)=>sectionLimit(task,true);
function sectionLimit(task:string,spoken:boolean):number|null {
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
  const forSpoken=/\b(?:spoken (?:part|script|words|copy|section|portion|text)|voice[ -]?over(?: script)?|narration)\s*(?:only|to|is|must be|should be|:|at)?\s*$/i.test(prefix)||/^\s+(?:for|in) (?:the )?(?:spoken (?:part|script|copy|section|portion)|voice[ -]?over|narration)\b/i.test(suffix);
  if(forSpoken!==spoken)continue;
  if((each>=0&&each>whole)||/^\s*(?:each\b|per\s+(?:hook|script|item|video|email|title|bullet|section|paragraph)\b)/i.test(suffix))continue;
  limit=Math.max(1,Number(m[2])-(/^(under|fewer than|less than)$/i.test(m[1])?1:0));
 }
 return limit;
}
export function spokenLimitIssues(answer:string,limit:number|null){
 if(!limit)return [];
 const sections=answer.split(/^### Spoken script\s*$/mi);
 if(sections.length!==2)return ['Put the spoken copy once under the exact heading ### Spoken script. Use a new Markdown heading before any following notes.'];
 const spoken=sections[1].split(/^#{1,6} /m)[0].trim();
 return !spoken||answerWords(spoken)>limit?['Write a complete spoken script under ### Spoken script with at most '+limit+' words. Exclude notes from the spoken section.']:[];
}
export const answerWords=(text:string)=>text.trim()?text.trim().split(/\s+/).length:0;
