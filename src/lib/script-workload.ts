export type ScriptSpec = { count: number; minutes: number };
const small = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const cardinal = new RegExp('\\b(?:('+tens.join('|')+')(?: ('+small.slice(1,10).join('|')+'))?|('+small.join('|')+'))\\b','g');
const digitize = (s:string) => s.replace(cardinal,(_,ten,unit,single)=>String(single?small.indexOf(single):(2+tens.indexOf(ten))*10+(unit?small.indexOf(unit):0)));

/** Schedule by the requested output. Never allocate from an unchecked numeric
 * literal. Ranges, combined lengths and ordinal edits have different semantics. */
export function scriptWorkload(request:string,allowUntimed=true):ScriptSpec|null {
  const raw=request.toLowerCase().replace(/\b\d{4}-\d{2}-\d{2}\b/g,'[date]');
  if(/\b(?:find|retrieve|search for|quote)\s+|\b(?:saved|existing|previously written)\s+(?:video\s+)?scripts?\b/.test(raw)&&!/\b(?:write|generate|compose|create|draft)\b/.test(raw))return null;
  if(/\b\d+\s*(?:[-–—]|to)\s*\d+\b|\b\d+[.,]\d+\s*(?:min|hour|hr|script)|(?:^|\s)-\d/.test(raw))return null;
  const task = digitize(raw.replace(/[‐‑–—-]/g,' '))
    .replace(/(\bscripts?\s+(?:of\s+)?)(\d+)\s+\2(?=\s*min(?:ute)?s?\b)/g,'$1$2');
  if (/\b(?:do not|don't|no need to|instead of|avoid|without)\s+(?:writing|generating|write|generate|creating|create)\b|\b(?:total|combined|altogether|in all|per minute|wpm|words?|seconds?|secs?)\b|\b(?:ideas?|outlines?|topics?|hooks?)\s+only\b/.test(task)) return null;
  if(!/\b(?:write|give|make|produce|draft|generate|create|prepare|develop|compose|turn|convert|transform|likho|banao|likh do|bana do|likh kar do|likh k do)\b/.test(task)||/scripts?\s+(?:ideas?|outlines?|topics?|hooks?)\b/.test(task))return null;
  const item = /\b(\d+)\s+(?:(?:distinct|unique|complete|different|separate|full|length|ready to record|short|youtube|video|ad|sales|vsl|reel|long|form|educational|original|detailed|engaging|\d+\s*(?:min(?:ute)?s?|hours?|hrs?))\s+){0,10}scripts?\b/.exec(task);
  if(item&&/[.,]\s*$/.test(task.slice(0,item.index))&&/\d[.,]$/.test(task.slice(0,item.index)))return null;
  const duration = [...task.matchAll(/\b(\d+)\s*(min(?:ute)?s?|hours?|hrs?)\b/g)];
  if(duration.length>1||(!duration.length&&!allowUntimed))return null;
  const minutes=duration.length?Number(duration[0][1])*(duration[0][2].startsWith('h')?60:1):0;
  // A single long film may say "a 20 minute video script" or "20 minute script".
  const count=item?Number(item[1]):/\bscript\b/.test(task)&&!/\bscripts\b|\bscript\s*(?:#|number\s*)?\d/.test(task)?1:0;
  if(!Number.isSafeInteger(count)||!Number.isSafeInteger(minutes)||count<1||duration.length&&minutes<1)return null;
  if(!minutes)return count>=2&&!/\b(?:hrs?|hours?|minutes?|mins?)\b/.test(task)?{count,minutes}:null;
  if(count===1)return minutes>8?{count,minutes}:null;
  return count*minutes>=8?{count,minutes}:null;
}

// For an objection rewrite the user can specify the agenda size instead of
// repeating it in front of "scripts". Explicit script counts take precedence.
export function causeSeries(brief:string):ScriptSpec|null{
 const task=digitize(brief.toLowerCase().replace(/[‐‑–—-]/g,' '));
 if(!/\bscripts\b/.test(task)||/\b(?:one|1|single|only|combined|total|minutes?|seconds?|mins?|words?|hours?|each of the scripts)\b/.test(task)
    ||/\b\d+\s+(?:\w+\s+){0,4}scripts?\b/.test(task))return null;
 const matches=[...task.matchAll(/\bscripts\s+(?:based on|around|addressing|covering|for|about)\s+(?:the\s+)?(\d+)\s+(?:(?:main|key|primary|top|distinct|major)\s+)?(?:root causes|objections|concerns|pain points)\b/g)];
 if(matches.length!==1)return null;
 const count=Number(matches[0][1]);
 return Number.isSafeInteger(count)&&count>=2?{count,minutes:0}:null;
}

export function timedScriptSeries(request:string){return scriptWorkload(request,false);}

/** Estimate serialized delivery size before reserving provider work. The
 * persisted answer is also returned in a single job response. Leave room
 * for JSON escaping, evidence, task details and multibyte text. */
export function scriptCapacityIssue({count,minutes}:ScriptSpec) {
  const projectedBytes=count*(1200+(minutes||4)*150*9);
  if(!Number.isSafeInteger(count)||count<1||!Number.isSafeInteger(minutes)||minutes<0||projectedBytes>3*1024*1024)
    return 'The estimated script text exceeds the size of a single saved response. Please split this series into separate requests. No scripts have been generated.';
}
