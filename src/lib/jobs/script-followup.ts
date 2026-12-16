/** Select one verified artifact for an explicit edit. Never match an ordinal
 * as a request to generate N new drafts, or silently collapse a comparison. */
export function scriptOrdinal(task:string){
 const hits=[...task.matchAll(/\bscript\s*(?:number\s*|#\s*)?(\d{1,3})\b/gi)];
 if(hits.length!==1||/\b(?:calls?|transcripts?|compare|between|other scripts?|all scripts?|both|another series|earlier series|older series|first series|payroll|scoring|ghl|crm|reports?|sources?|playbooks?|new series)\b|\bscript\s*(?:number\s*|#\s*)?\d+\s*(?:and|or|,|to|[-–])\s*#?\d+/i.test(task))return;
 if(!/\b(?:quote|repeat|read|show|rewrite|shorten|revise|edit|improve|change|turn|adapt|summari[sz]e|make|give|translate|extract|hook|title|thumbnail|opening|closing|explain)\b/i.test(task))return;
 const n=Number(hits[0][1]);return n>0?n:undefined;
}
export function scriptSlice(task:string,text:string){
 const n=scriptOrdinal(task);
 if(!n)return;
 const all=[...text.matchAll(/^## Script (\d+) [—–-] ([^\r\n]+)\r?$/gm)];
 if(all.length<2||all.some((h,i)=>Number(h[1])!==i+1)||!all[n-1])return;
 return text.slice(all[n-1].index,all[n]?.index).trim();
}
export function exactScriptMetadata(task:string,completedDraft:unknown){
 if(typeof completedDraft!=='string')return;
 const n=scriptOrdinal(task);
 if(!n)return;
 const q=task.toLowerCase().trim().replace(/[?.!]+$/,'').replace(/\s+/g,' ');
 if(!/^(?:please )?(?:give me|show me|show|repeat|what (?:are|were)) (?:only |just )?(?:the )?(?:exact |original )?(?:youtube )?title and (?:the )?thumbnail(?: text)? (?:of|for|from) script (?:number |#)?\d+(?: only)?$/.test(q))return;
 const first=completedDraft.match(/^## Script (\d+) [—–-] ([^\r\n]+)\r?\n\s*\**thumbnail(?: text)?\**:\**[ \t]*([^\r\n]+)\r?\n/i);
 if(first&&Number(first[1])===n)return '**Title**  \n'+first[2].trim()+'\n\n**Thumbnail**  \n'+first[3].trim();
}
