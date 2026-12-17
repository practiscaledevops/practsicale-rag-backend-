import {catalogHint} from './catalog-method';
/** A pasted Brain catalog is a set of pointers. Its summaries, badges,
 * dates and example text are not user-supplied roster filters or evidence. */
const heading=/^[ \t]*((?:[A-Z]{2,8}-){1,2}\d{3,6})[ \t]+[^\r\n]{3,260}$/gm;
const refPattern=/\b(?:[A-Z]{2,8}-){1,2}\d{3,6}\b/gi;
export function splitSourceBrief(text:string){
 const body=text.replace(/\r\n/g,'\n');
 const lines=[...body.matchAll(heading)];
 const refs:string[]=[];
 let task='',offset=0;
 for(let i=0;i<lines.length;i++){
  const start=lines[i].index!,end=lines[i+1]?.index??body.length;
  const card=body.slice(start,Math.min(start+3200,end));
  const footer=/^[ \t]*(?:Playbook|Platform Intelligence|Business Reality|Organizational Learning)[ \t]*\n(?:[^\n]{0,180}\n){0,6}?[ \t]*Active[ \t]*(?:\n[ \t]*(?:\d+\s*(?:s|m|h|d|w|min|hours?|minutes?|days?) ago|just now)[ \t]*)?(?=\n|$)/im.exec(card);
  if(!footer)continue;
  refs.push(lines[i][1]);
  task+=body.slice(offset,start)+'\n';
  offset=start+footer.index+footer[0].length;
 }
 return {task:refs.length?(task+body.slice(offset)).trim():text,refs:[...new Set(refs)]};
}

export function sourceRefs(task:string){
 // Do not treat unit numbers, transaction identifiers, or instructions to skip
 // a document as a mandate to retrieve it.
 const normalized=task.replace(/[\u2010-\u2014\u2212]/g,'-');
 const refs=new Set<string>();
 for(const m of normalized.matchAll(refPattern)){
  const pre=normalized.slice(Math.max(0,m.index!-75),m.index);
  if(/\b(?:ignore|skip|without|except|exclude|don't use|do not use|not)\s+(?:(?:source|code|framework|playbook)\s+)*$/i.test(pre))continue;
  if(/^(?:ISO|ID|USD|INV|ORD|CASE|TICKET|CALL|ZIP|GPT|QA|FY|TXN|NPI|SSN|TEL|EMP|CLIENT|REPORT|PAYROLL|ERROR|HTTP|ROOM|MODEL|ORDER|TASK|JOB|CRM|ISBN|REFUND)-/i.test(m[0]))continue;
  if(!/^[A-Z]/.test(m[0])&&!/\b(?:source|code|ref|use|using|playbook|framework|explain|review|from|apply|follow)\b/i.test(pre)&&!/^[a-z]{2,5}-\d{3}$/i.test(m[0]))continue;
  refs.add(m[0].toUpperCase());
 }
 return [...refs];
}

export const processIntent=(task:string)=>(
 /\b(?:(?:practi(?:ce)?scale|afra|our|home[ -]?care|nemt)(?:['’]s)?\s+(?:(?:home[ -]?care|nemt|referral|sales)\s+)?process|process videos?|how (?:we|practiscale) work|referral (?:videos?|training))\b/i.test(task)
 ||/\b(?:ref+e+r+a+ls?|referrers?)\b/i.test(task)
 &&/\b(?:practic?scale|afra|our|we|process|system|partners?|providers?|generate|get|build|work|works|nemt|introductions?)\b/i.test(task))
 &&!/\b(?:employee|staff|affiliate|hiring|loyalty|coupon|recruitment|payroll|salary|commission|bonus|referral code)\b/i.test(task);

export function shortEdit(text:string){
 return /^(?:(?:ab|please|now)[ ,]+)?(?:(?:more |less )?(?:warm|formal|direct|friendly|conversational|professional|punchy|concise)|shorter|longer|punchier|warmer|simpler|tighter|in (?:english|roman urdu|urdu)|(?:isko|isi ko|usko) (?:aur )?[\w ]{1,45}(?:likho|karo|kero|banao))(?:[, ]+please)?[. !?]*$/i.test(text.trim());
}
function sourceEdit(text:string){
 if(shortEdit(text))return true;
 return /^(?:please\s+)?(?:now\s+)?(?:rewrite|polish|shorten|expand|edit|change|rework|translate|revise|make|turn|adapt|use|write|and|keep|give|continue|based on|from|using|convert|transform|clarify|explain|can you|could you)\b/i.test(text.trim())
   &&/\b(?:these|those|same|that|them|it|this|above|previous|earlier|opening|hook|shorter|longer|both sources|script\s*#?\s*\d+)\b/i.test(text)
   &&!/\b(?:new topic|different (?:document|source|framework)|instead|forget|ignore|without (?:using )?(?:the |these |those )?(?:sources?|playbooks?|documents?|frameworks?)|skip|do not use|don't use|payroll|GHL)\b/i.test(text);
}

export function sourceBrief(raw:string,history:readonly {role:string;content:string}[]=[]){
 const {task,refs:cards}=splitSourceBrief(raw);
 const direct=sourceRefs(task);
 let refs=[...new Set([...direct,...cards])];
 let process=processIntent(task),prior='';
 // A change of audience can add the niche-specific process, without using
 // an unrelated old topic as a source.
 if(!refs.length&&!process&&/^(?:and |what |how )?(?:about|for|does (?:this|that|it) work for)\s+(?:an? )?(?:nemt|home[ -]?care)\b/i.test(task.trim())){
  const last=history.filter(t=>t.role==='user').at(-1);
  if(last){
   const earlier=splitSourceBrief(last.content);
   if(processIntent(earlier.task)){process=true;prior=earlier.task;}
  }
 }
 if(!refs.length&&!catalogHint(task)&&sourceEdit(task)){
  // Follow only consecutive user edits. A derived email or script may itself
  // mention referrals, but it does not supersede the explicit source set.
  for(const t of history.filter(t=>t.role==='user').slice(-12).reverse()){
   const old=splitSourceBrief(t.content);
   refs=[...new Set([...sourceRefs(old.task),...old.refs])];
   const method=processIntent(old.task);
   process=process||method;
   if(refs.length){prior=old.task;break;}
   if((method||catalogHint(old.task)||/\bmaster\s*class\b/i.test(old.task))&&!prior)prior=old.task;
   if(!sourceEdit(old.task))break;
  }
 }
 return {task,refs,direct,process,prior};
}

export const sourceRetry='Retry the same sources';
export const sourceTimeout='The authorized company guidance is temporarily unavailable. Your question and source scope are preserved.';
export const sourceProblem='I couldn’t verify the requested sources in this search scope.';
export function resumeBrief<T extends {role:string;content:string}>(turns:T[]){
 const out=turns.slice();
 for(let i=2;i<out.length;i++){
  const a=out[i-1],u=out[i],original=out[i-2];
  if(u.role!=='user'||a.role!=='assistant'||original.role!=='user'||![sourceProblem,sourceTimeout].some(marker=>a.content.trim().startsWith(marker)))continue;
  const answer=u.content.trim();
  if(answer===sourceRetry){out[i]={...u,content:original.content};continue;}
  const correction=/^(?:use\s+)?((?:[a-z]{2,8}-){1,2}\d{3,6})[.!]?$/i.exec(answer)?.[1]?.toUpperCase();
  if(!correction||!sourceRefs(correction).length)continue;
  const old=splitSourceBrief(original.content);
  const refs=sourceRefs(old.task);
  if(refs.length!==1||old.refs.length)continue;
  const content=old.task.replace(/[\u2010-\u2014\u2212]/g,'-').replace(new RegExp('\\b'+refs[0]+'\\b','gi'),correction);
  out[i]={...u,content};
 }
 return out;
}
