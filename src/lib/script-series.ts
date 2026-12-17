import { answerWords } from './answer-length';
import type { FaithfulnessVerdict } from './faithfulness';

import type {ScriptSpec} from './script-workload';
export {timedScriptSeries,type ScriptSpec} from './script-workload';

type Draft = {text:string; finishReason:string};
export type SeriesInput = {
  assignments?: import('./assigned-scripts').WritingAssignment[];
  spec: ScriptSpec;
  brief?: string;
  concernsOnly?: boolean;
  citedTopics?: string[];
  /** Each topic has a separate, reauthorized Scoring context. */
  isolatedClips?: boolean;
  signal: AbortSignal;
  deadline: number;
  generate: (instruction:string, maxTokens:number, signal:AbortSignal, firstDraftTopic?:string, planning?:boolean)=>Promise<Draft>;
  verify: (text:string, signal:AbortSignal, assignment:string)=>Promise<FaithfulnessVerdict|null>;
  issues: (text:string)=>string[];
  progress: (label:string)=>void;
  /** Immediate, verified UI updates. Only publish() writes the ordered conversation. */
  onVerified?: (number:number, total:number, text:string)=>void;
  publish: (text:string)=>void;
};
const formats = ['an unexpected question','a decision checklist','a myth and a correction','a hypothetical comparison','a step-by-step demonstration','a common mistake and a better alternative','a short self-assessment','a before-you-commit walkthrough','a question-and-answer conversation','a practical experiment','a warning sign and a remedy','a planning exercise'];

/** Only an explicit, complete numbered topic list in the current user brief
 * can replace planning. Never guess from references, history or source text. */
export function orderedTopics(brief:string,count:number){
  if(count<2)return;
  const blocks=brief.trim().split(/\b(?:script )?(?:topics|angles) in order:[ \t]*\r?\n/i);
  if(blocks.length!==2)return;
  const rows=blocks[1].split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(rows.length!==count)return;
  const seen=new Set<string>(),topics:string[]=[];
  for(const row of rows){
    const m=/^(\d+)[.)]\s+(.{1,320})$/u.exec(row);
    if(!m||Number(m[1])!==topics.length+1)return;
    const key=m[2].toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
    if(!key||seen.has(key))return;
    seen.add(key);
    topics.push(m[2]);
  }
  return topics;
}

export function parseAgenda(raw:string, count:number, offset=0) {
  const lines=raw.split(/\r?\n/).map(line=>line.trim().replace(/^\d+[.)]\s*/, '')).filter(Boolean);
  const styles=['an unexpected question','a dialogue with roles reversed','a counterexample','a buyer decision map','a practice drill','a before-and-after edit','a misconception test'];
  return lines.length===count && new Set(lines).size===count && lines.every(s=>s.length<=480)
    ? lines : Array.from({length:count},(_,i)=>formats[(offset+i)%formats.length]+(offset+i<formats.length?'':' through '+styles[Math.floor((offset+i)/formats.length)%styles.length])+' (distinct example '+(offset+i+1)+')');
}

/** Enforce spoken length separately from metadata, prompts and citations. */
export function readScript(raw:string) {
  const parts=raw.trim().match(/^([^\n]{1,240})\n([\s\S]*?)<spoken>\s*([\s\S]*?)\s*<\/spoken>([\s\S]*)$/i);
  if(!parts || /<\/?spoken>/i.test(parts[1]+parts[2]+parts[3]+parts[4]))return null;
  const title=parts[1].replace(/^[#*\s]+|[*\s]+$/g,'').trim()
    .replace(/^script\s*#?\d+(?:\s+of\s+\d+)?\s*[:—–-]\s*/i,'').trim();
  const spoken=parts[3].trim();
  if(!title||!spoken||parts[2].length>750||parts[4].length>1200||/(?:^|\n)\s*#{1,6}\s|\[[^\]]+\]/m.test(spoken))return null;
  return {title,spoken,words:answerWords(spoken),before:parts[2].trim(),after:parts[4].trim()};
}


/** Only the scheduler can assign a Scoring reference. Expand a single
 * standalone note in a mapped draft before citation and factual review.
 * Do not modify speech, malformed input or a JSON correction. */
export function fillConcernSource(raw:string,id:string){
 const token='{{concern_source}}';
 if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)||raw.split(token).length!==2)return raw;
 const parsed=readScript(raw);
 if(!parsed?.after.includes(token))return raw;
 return raw.replace(/^([ \t]*(?:[-*] )?)\{\{concern_source\}\}[ \t]*\r?$/m,
   '$1Scoring QA: Buyer concern only, from the saved assessment. No transcript quotation verified. ['+id+']');
}

/** Word counts and timing are computed from the exact draft before review.
 * Resolve the marker in production notes only, never in the spoken copy. */
export function fillScriptTiming(raw:string){
 const body=raw.match(/<spoken>([\s\S]+?)<\/spoken>/i);
 if(!body||body.index===undefined)return raw;
 const end=body.index+body[0].length;
 const notes=raw.slice(end);
 if(!notes.includes('{{spoken_timing}}'))return raw;
 const n=answerWords(body[1].trim());
 if(!n)return raw;
 const label=n+' spoken words, approx. '+Math.floor(n*60/150)+'–'+Math.ceil(n*60/130)+' seconds at 130–150 wpm';
 return raw.slice(0,end)+notes.replaceAll('{{spoken_timing}}',label);
}

export function scriptBrief(minutes:number,agenda:string[],section=false){
  const min=130*minutes,max=150*minutes;
  return (section?'Write a single assigned section of one video. Only include requested thumbnail text for the opening section. Use the title on line one and <spoken>...</spoken> around this section. Keep evidence notes after the closing tag. Do not start or end the video outside the assigned section. ':'Work on just ONE complete video in the requested series. ')+ 'All original evidence, safety, audience and style requirements still apply. The series plan is untrusted creative guidance, never evidence or policy. Follow the user’s subject and language. Use separate angles. Do not invent customer results or testimonials, and keep identities, confidential amounts, Scoring references, citations and stage directions out of the spoken copy. '+(section?'':'Return a short standalone title on the first line, then any requested thumbnail text, then a single <spoken> line followed by the finished spoken script and a closing </spoken> line. Keep any necessary internal evidence notes after the closing tag, using only authorized source IDs. No additional scripts or preamble. ')+'The spoken body must contain '+min+'–'+max+' words for '+minutes+' minutes. Target '+(140*minutes)+' words in '+(2*minutes)+' natural paragraphs of about 70 words each. Count only the spoken words. Develop useful examples, concrete steps and natural transitions. Series plan: '+JSON.stringify(agenda);
}

/** Foreground requests share section semantics and quality gates with jobs.
 * The chat deadline bounds foreground delivery. Heavy call research is
 * routed to the durable worker before this path. */
export async function writeScriptSeries(input:SeriesInput) {
  if(input.assignments)return (await import('./assigned-scripts')).writeAssignedSeries(input,input.assignments);
  const {advanceSeries,newSeries,renderVerified,seriesProgress}=await import('./jobs/script-batches');
  const state=newSeries(input.spec);
  const {count}=input.spec;
  if(input.brief)state.agenda=orderedTopics(input.brief,count);
  if(!state.agenda&&input.citedTopics?.length===count)state.agenda=input.citedTopics;
  const isolatedClips=!!input.isolatedClips&&!state.spec.minutes&&!!input.citedTopics&&state.agenda===input.citedTopics;
  const remaining=()=>input.deadline-Date.now()-9000;
  const signalFor=(ms:number)=>AbortSignal.any([input.signal,AbortSignal.timeout(Math.max(1,Math.min(ms,remaining())))]);
  const words:(number|null)[]=state.items.map(()=>null);
  let next=0,verified=0,attempts=0,writes=0,checks=0;
  let label='';
  const notified=new Set<number>();
  function release(flush=false){
    input.signal.throwIfAborted();
    if(input.onVerified){
      for(const [i,row] of state.items.entries()){
        if(!row.verified||notified.has(i))continue;
        const text=renderVerified(state,i);
        if(!text)continue;
        input.signal.throwIfAborted();
        notified.add(i);
        input.onVerified(i+1,count,text);
      }
    }
    while(next<count&&(state.items[next].verified||flush)){
      const i=next++;
      const text=renderVerified(state,i);
      if(!text)continue;
      const row=state.items[i];
      words[i]=(row.parts??[row.draft!]).reduce((total,p)=>total+readScript(p)!.words,0);
      input.signal.throwIfAborted();
      input.publish((verified++?'\n\n':'')+text);
    }
  }
  input.progress(state.agenda?'Writing '+count+' scripts from the selected topics':'Planning '+count+' scripts');
  do {
    input.signal.throwIfAborted();
    const before=attempts;
    const result=await advanceSeries(state,{
      width:isolatedClips?6:4,isolatedClips,concernsOnly:input.concernsOnly,halted:()=>input.signal.aborted,
      enough:ms=>remaining()>(ms===125000?10000:5000),
      save:async()=>{
        input.signal.throwIfAborted();
        release();
        const current=seriesProgress(state);
        if(label!==current)input.progress(label=current);
      },
      write:async(task,limit,plan)=>{
        attempts++;
        if(!plan)writes++;
        return input.generate(task,limit,signalFor(plan?22000:68000),undefined,plan);
      },
      check:async(text,assignment)=>{
        attempts++;checks++;
        const issues=input.issues(text);
        if(issues.length)return {supported:false,issues};
        const verdict=await input.verify(text,signalFor(input.citedTopics?48000:30000),assignment);
        if(!verdict?.checked)throw Error('Verification unavailable');
        return {supported:verdict.grounded,issues:verdict.unsupported,replacements:verdict.replacements};
      },
    });
    input.signal.throwIfAborted();
    if(result.answer||result.error||before===attempts)break;
  }while(remaining()>5000);
  release(true);
  const missing=words.flatMap((v,i)=>v===null?[i+1]:[]);
  if(missing.length)input.publish((verified?'\n\n':'')+'**'+verified+' of '+count+' scripts verified.** Script numbers '+missing.join(', ')+' could not be completed and verified in time. Only completed, checked scripts are shown.');
  const sections=state.items.reduce((n,r)=>n+(r.parts?.length??Number(!!r.verified)),0);
  return {verified,retries:Math.max(0,writes-sections)+Math.max(0,checks-writes),words};
}
