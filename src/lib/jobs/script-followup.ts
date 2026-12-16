/** Select one verified artifact for an explicit edit. Never match an ordinal
 * as a request to generate N new drafts, or silently collapse a comparison. */
export function scriptOrdinal(task:string){
 const hits=[...task.matchAll(/\bscript\s*(?:number\s*|#\s*)?(\d+)\b/gi)];
 if(hits.length!==1||/\b(?:calls?|transcripts?|compare|between|other scripts?|all scripts?|both|another series|earlier series|older series|first series|payroll|scoring|ghl|crm|reports?|sources?|playbooks?|new series)\b|\bscript\s*(?:number\s*|#\s*)?\d+\s*(?:and|or|,|to|[-–])\s*#?\d+/i.test(task))return;
 if(!/\b(?:quote|repeat|read|show|rewrite|shorten|revise|edit|improve|change|turn|adapt|summari[sz]e|make|give|translate|extract|hook|title|thumbnail|opening|closing|explain)\b/i.test(task))return;
 const n=Number(hits[0][1]);return Number.isSafeInteger(n)&&n>0?n:undefined;
}
export function scriptSlice(task:string,text:string){
 const n=scriptOrdinal(task);
 if(!n)return;
 const all=[...text.matchAll(/^## Script (\d+) [—–-] ([^\r\n]+)\r?$/gm)];
 if(!all.length||all.some((h,i)=>Number(h[1])!==i+1)||!all[n-1])return;
 return text.slice(all[n-1].index,all[n]?.index).trim();
}
export function exactScriptMetadata(task:string,completedDraft:unknown){
 if(typeof completedDraft!=='string')return;
 const n=scriptOrdinal(task);
 if(!n)return;
 const q=task.toLowerCase().trim().replace(/[?.!]+$/,'').replace(/\s+/g,' ');
 const lookup=/^(?:please )?(?:give me|show me|show|repeat|what (?:is|was)) (?:only |just )?(?:the )?(?:exact |original )?(?:youtube )?(title|thumbnail(?: text)?) (?:of|for|from) script (?:number |#)?\d+(?: only)?$/.exec(q);
 if(lookup){
  const header=completedDraft.match(/^## Script (\d+) [—–-] ([^\r\n]+)\r?\n/);
  if(!header||Number(header[1])!==n)return;
  if(lookup[1]==='title')return header[2].trim();
  return completedDraft.slice(header[0].length).match(/^\s*\**thumbnail(?: text)?\**:\**[ \t]*([^\r\n]+)\r?\n/i)?.[1].trim();
 }
 if(!/^(?:please )?(?:give me|show me|show|repeat|what (?:are|were)) (?:only |just )?(?:the )?(?:exact |original )?(?:youtube )?title and (?:the )?thumbnail(?: text)? (?:of|for|from) script (?:number |#)?\d+(?: only)?$/.test(q))return;
 const first=completedDraft.match(/^## Script (\d+) [—–-] ([^\r\n]+)\r?\n\s*\**thumbnail(?: text)?\**:\**[ \t]*([^\r\n]+)\r?\n/i);
 if(first&&Number(first[1])===n)return '**Title**  \n'+first[2].trim()+'\n\n**Thumbnail**  \n'+first[3].trim();
}

/** Narrow copy edit, not factual analysis: retain complete opening and its next
 * paragraph as the same-point check. Never truncate a sentence or paragraph. */
export function scriptOpeningProjection(task:string,body:string){
 if(!scriptOrdinal(task)||!/\b(?:rewrite|revise|edit|make|change)\b/i.test(task)||!/\b(?:opening|first)\s+hook\b|\bopening\b/i.test(task)||!/\b(?:only|just)\b/i.test(task))return;
 if(/\b(?:quote|verbatim|exact|full|entire|whole|compare|analysis|analy[sz]e|audit|facts?|check|proof|sources?|calls?|transcripts?|scores?|rates?|phases?|statistics?|all scripts?|closing|conclusion)\b/i.test(task))return;
 const clean=body.trim().replace(/^## Script \d+ [—–-] [^\r\n]+\r?\n+/,'').replace(/^\**thumbnail(?: text)?\**:\**[^\r\n]*\r?\n+/i,'').trim();
 const paragraphs=clean.split(/\r?\n\s*\r?\n/).map(p=>p.trim()).filter(Boolean);
 if(paragraphs.length<3)return;
 const opening=paragraphs[0],context=paragraphs[1];
 // Unknown labels, timing directions and instruction blocks need the full draft.
 if([opening,context].some(p=>p.length>2400||/^\s*(?:#|\[|<|\*\*|\d+:\d+|(?:hook|opening|scene|internal|evidence|source)\s*:)/i.test(p)||!/[.!?]["'”’)]?$/.test(p)))return;
 return {opening,context,retainedText:opening+'\n\n'+context,omittedParagraphs:paragraphs.length-2,originalChars:body.length,retainedChars:opening.length+context.length};
}

/** An exact list request is a read of verified output. Do not summarize
 * hundreds of pages again or pay for a new generation to copy headings. */
export function wantsScriptTitles(task:string){
 return /^(?:please )?(?:give me|show me|show|list|repeat|what are) (?:only |just )?(?:all (?:the )?|the )?(?:exact |original )?(?:script titles|titles (?:of|for|from) (?:all |these |those |the )*scripts)(?: only)?$/i.test(task.toLowerCase().trim().replace(/[?.!]+$/,'').replace(/\s+/g,' '));
}
export function savedScriptTitles(text:string){
 const all=[...text.matchAll(/^## Script (\d+) [—–-] ([^\r\n]+)\r?$/gm)];
 if(!all.length||all.some((h,i)=>Number(h[1])!==i+1))return;
 const list=all.map(h=>h[1]+'. '+h[2].trim()).join('\n');
 if(list.length<90000)return list;
}
